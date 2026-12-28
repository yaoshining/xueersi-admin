import { expect, test, type Page } from '@playwright/test';

const date = '2026-10-21';
const connection = {
  status: 'connected',
  canRead: true,
  canWrite: true,
  sessionId: 'synthetic-session',
  child: { value: 'child-1', label: '合成孩子' },
  device: { value: 'device-1', label: '合成学习机' },
};
const draft = {
  id: 'morning',
  childId: connection.child.value,
  date,
  subject: 'chinese',
  content: '阅读一篇短文，记录三个新词',
  targetMinutes: 20,
  submissionRequirement: 'image',
};
const summary = {
  draft,
  child: connection.child.label,
  device: connection.device.label,
  typeLabel: '语文 · 其他',
};
const homework = {
  id: 'reading',
  date,
  subject: 'chinese',
  content: '合成月历阅读',
  status: 'pending',
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-21T06:00:00Z'));
  await page.route('**/api/v1/connection', (r) =>
    r.fulfill({ json: connection }),
  );
  await page.route('**/api/v1/drafts', (r) =>
    r.fulfill({
      json: {
        items: [
          draft,
          {
            ...draft,
            id: 'evening',
            subject: 'math',
            content: '完成十道口算练习',
            targetMinutes: 15,
          },
          {
            ...draft,
            id: 'demo',
            childId: 'demo-child-a',
            content: '示例草稿甲',
          },
        ],
      },
    }),
  );
});

async function checkPage(page: Page, name: string) {
  await expect(
    page.getByRole('navigation').locator('[aria-current=page]'),
  ).toHaveCount(1);
  await expect(page.getByRole('main').locator('h1')).toHaveCSS(
    'font-family',
    /Songti/,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    name,
  ).toBe(true);
  const controls = page.locator('main :is(button,[data-slot=button]):visible');
  const undersized = await controls.evaluateAll((nodes) =>
    nodes
      .map((el) => ({
        name: el.getAttribute('aria-label') ?? el.textContent,
        height: el.getBoundingClientRect().height,
      }))
      .filter((control) => control.height < 44),
  );
  expect(undersized, name).toEqual([]);
  await page.screenshot({ path: test.info().outputPath(name + '.png') });
  const nav = page.getByRole('navigation', { name: '移动主导航' });
  if (await nav.isVisible()) {
    await page.evaluate(() =>
      scrollTo(0, document.documentElement.scrollHeight),
    );
    const last = await page.getByRole('main').boundingBox();
    expect(last!.y + last!.height, name).toBeLessThanOrEqual(
      (await nav.boundingBox())!.y + 1,
    );
    await page.evaluate(() => scrollTo(0, 0));
  }
}

for (const theme of ['light', 'dark'] as const) {
  test(
    '全站导航与表单、月历、确认布局 · ' + theme,
    async ({ page, isMobile }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.setViewportSize(
        isMobile
          ? theme === 'light'
            ? { width: 375, height: 812 }
            : { width: 390, height: 900 }
          : { width: 1440, height: 960 },
      );
      const items = ['accepted', 'unknown', 'failed'].map((status, i) => ({
        id: 'record-' + i,
        createdAt: Date.now() - i * 3600000,
        status,
        summary: {
          ...summary,
          draft: {
            ...draft,
            id: 'past-' + i,
            content: ['朗读英文对话', '完成一道应用题', '整理错题'][i],
          },
        },
      }));
      await page.route('**/api/v1/sync/records', (r) =>
        r.fulfill({ json: { items } }),
      );
      await page.route('**/api/v1/sync/preview', (r) =>
        r.fulfill({
          json: {
            ticketId: 'preview',
            secret: 'synthetic',
            expiresAt: Date.now() + 300000,
            summary,
          },
        }),
      );
      const confirmRequests: string[] = [];
      await page.route('**/api/v1/sync/confirm', (r) => {
        confirmRequests.push(r.request().method());
        return r.abort();
      });
      await page.route('**/api/v1/homework?*', (r) =>
        r.fulfill({
          json: {
            mode: 'real',
            items: Array.from({ length: 15 }, (_, i) => ({
              ...homework,
              id: String(i),
              date:
                '2026-10-' + String(1 + Math.floor(i * 1.5)).padStart(2, '0'),
              status: i !== 12 && i < 14 ? 'completed' : 'pending',
            })),
          },
        }),
      );
      const nav = page.getByRole('navigation');
      const go = async (desktop: string, mobile: string) => {
        const link = nav.getByRole('link', {
          name: isMobile ? mobile : desktop,
          exact: true,
        });
        await link.click();
        await expect(link).toHaveAttribute('aria-current', 'page');
      };
      const capture = (name: string) => checkPage(page, name + '-' + theme);
      await page.goto('/calendar?date=' + date);
      await expect(page.getByRole('progressbar')).toBeVisible();
      await capture('calendar');
      await go('作业草稿', '草稿');
      await expect(
        page.getByText('待同步 · 本机草稿', { exact: true }),
      ).toHaveCount(2);
      await capture('drafts');
      await page.getByRole('link', { name: '编辑草稿' }).first().click();
      await expect(page.getByLabel('作业内容')).toHaveValue(draft.content);
      await capture('editor');
      const row = await page
        .locator('#draft-child,#draft-subject,#draft-date')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      expect.soft(row[0]).toEqual(row[1]);
      if (!isMobile) expect.soft(row[1]).toEqual(row[2]);
      await page.getByRole('link', { name: '返回草稿' }).click();
      await page.getByRole('link', { name: '同步到学习机' }).first().click();
      await page.getByRole('button', { name: '生成提交预览' }).click();
      await expect(
        page.getByRole('button', { name: '确认提交这条作业' }),
      ).toBeVisible();
      await capture('preview');
      await go('同步记录', '同步');
      // 预览页也有同步记录与选中的同步导航，等新页面标题挂载后再测量。
      await expect(page.locator('main h1')).toHaveText('同步记录');
      await expect(page.getByText(/结果不确定/)).toBeVisible();
      await capture('records');
      await go('会话操作', '会话');
      await expect(page.getByText('暂无待确认操作')).toBeVisible();
      await capture('assistant');
      await go('设置', '更多');
      await expect(
        page.getByRole('button', { name: '刷新连接状态' }),
      ).toBeVisible();
      await capture('settings');
      await page.getByRole('link', { name: '查看家庭与设备' }).click();
      await expect(page.getByRole('main')).toContainText(
        connection.device.label,
      );
      await capture('family');
      expect(confirmRequests).toEqual([]);
    },
  );
}

test('跨布局断点核对长名称、连续长文本与完整详情', async ({
  page,
  isMobile,
}) => {
  const widths = isMobile ? [375, 700, 701, 768] : [1023, 1024, 1260, 1261];
  const child = 'A'.repeat(80),
    device = '示例设备'.repeat(20);
  const content = 'x'.repeat(296) + '\n末行。';
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/connection', (r) =>
    r.fulfill({
      json: {
        ...connection,
        child: { ...connection.child, label: child },
        device: { ...connection.device, label: device },
      },
    }),
  );
  await page.route('**/api/v1/homework?*', (r) =>
    r.fulfill({ json: { mode: 'real', items: [{ ...homework, content }] } }),
  );
  await page.goto('/?view=board&date=' + date);
  const task = page.getByRole('link', { name: /查看作业：x/ });
  await expect(task).toBeVisible();
  async function checkWidths() {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 750 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
          message: page.url() + ' @ ' + width,
        })
        .toBeLessThanOrEqual(width);
    }
  }
  await checkWidths();
  await page.setViewportSize({ width: isMobile ? 375 : 1024, height: 750 });
  for (const [name, label] of [
    ['当前孩子', child],
    ['目标学习机', device],
  ]) {
    const select = page.getByRole('combobox', { name });
    await select.press('Space');
    const option = page.getByRole('option', { name: label });
    await expect(option).toBeVisible();
    expect
      .soft(
        await option.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().right <= innerWidth,
        ),
        name,
      )
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(select).toBeFocused();
  }
  await task.press('Enter');
  const copy = page
    .getByRole('region', { name: '作业详情' })
    .locator('.task-content');
  await expect(copy).toHaveText(content);
  expect(await copy.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(
    true,
  );
  await checkWidths();
  await page.goto('/calendar?date=' + date);
  await expect(task).toBeVisible();
  await checkWidths();
});

test('长草稿不丢字、删除有危险色，键盘可核对并取消 300 字预览', async ({
  page,
  isMobile,
}) => {
  await page.setViewportSize(
    isMobile ? { width: 375, height: 812 } : { width: 1024, height: 768 },
  );
  await page.emulateMedia({
    colorScheme: isMobile ? 'dark' : 'light',
    reducedMotion: 'reduce',
  });
  const content = 'x'.repeat(296) + '\n末行。';
  const longDraft = { ...draft, content };
  await page.route('**/api/v1/drafts', (r) =>
    r.fulfill({ json: { items: [longDraft] } }),
  );
  await page.route('**/api/v1/sync/records', (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route('**/api/v1/sync/preview', (r) =>
    r.fulfill({
      json: {
        ticketId: 'preview',
        secret: 'synthetic',
        expiresAt: Date.now() + 300000,
        summary: { ...summary, draft: longDraft },
      },
    }),
  );
  let writes = 0;
  await page.route('**/api/v1/sync/confirm', (r) => {
    writes++;
    return r.abort();
  });
  await page.route('**/api/v1/sync/preview/preview', (r) =>
    r.fulfill({ json: { ok: true } }),
  );
  await page.goto('/drafts/morning/edit');
  const input = page.getByLabel('作业内容');
  await expect(input).toHaveValue(content);
  const full = 'X'.repeat(5000);
  await input.fill(full);
  await expect(input).toHaveValue(full);
  await expect(page.getByText('草稿 5000 / 5000 字')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('link', { name: '取消' }).press('Enter');
  const remove = page.getByRole('button', { name: '删除草稿' });
  await expect
    .soft(remove)
    .toHaveCSS('color', isMobile ? 'rgb(255, 156, 151)' : 'rgb(172, 53, 45)');
  await page.getByRole('link', { name: '同步到学习机' }).press('Enter');
  await page.getByRole('button', { name: '生成提交预览' }).press('Space');
  const copy = page.locator('.review-summary p').last();
  await expect(copy).toHaveText(content);
  expect(await copy.textContent()).toBe(content);
  expect(
    await copy.evaluate(
      (el) =>
        el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('link', { name: '查看作业草稿' }).focus();
  for (const name of ['确认提交这条作业', '取消本次提交']) {
    await page.keyboard.press('Tab');
    const control = page.getByRole('button', { name });
    await expect(control).toBeFocused();
    await expect(control).toHaveCSS('outline-style', 'solid');
    const rect = await control.boundingBox();
    const nav = isMobile
      ? await page.getByRole('navigation', { name: '移动主导航' }).boundingBox()
      : null;
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(
      nav?.y ?? page.viewportSize()!.height,
    );
  }
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: '生成提交预览' }),
  ).toBeVisible();
  expect(writes).toBe(0);
});

test('有真实连接时演示月历与作业同源，切换孩子后不混入旧数据', async ({
  page,
}) => {
  let reads = 0;
  await page.route('**/api/v1/homework?*', (r) => {
    reads++;
    return r.abort();
  });
  await page.route('**/api/v1/demo/homework', (r) =>
    r.fulfill({ json: { mode: 'demo', items: [homework] } }),
  );
  await page.goto('/calendar?demo=1&date=' + date);
  await expect(page.getByRole('progressbar')).toHaveAttribute('max', '1');
  await page
    .getByRole('link', { name: '查看作业：' + homework.content })
    .click();
  await expect(page.getByRole('region', { name: '作业详情' })).toContainText(
    homework.content,
  );
  await page.goto('/calendar?demo=1&date=' + date);
  await page.getByRole('combobox', { name: '当前孩子' }).click();
  await page.getByRole('option', { name: '示例孩子 B' }).click();
  await expect(page.getByText('本月暂无任务')).toBeVisible();
  expect(reads).toBe(0);
});

test('演示不展示真实上下文的草稿、设备授权和会话管理', async ({ page }) => {
  await page.goto('/drafts?demo=1');
  const main = page.getByRole('main');
  await expect(main).toContainText('示例草稿甲');
  await expect(main).not.toContainText(draft.content);
  await page.goto('/drafts/morning/edit?demo=1');
  await expect(main).toContainText('未找到此草稿');
  await page.goto('/family?demo=1');
  await expect(main).toContainText('合成示例');
  await expect(main).not.toContainText('已连接');
  await expect(main).not.toContainText(connection.device.label);
  await page.goto('/settings?demo=1');
  await expect(main).toContainText('退出演示');
  await expect(
    page.getByRole('button', { name: '断开并删除本机会话' }),
  ).toHaveCount(0);
});
