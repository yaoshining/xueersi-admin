import { expect, test } from '@playwright/test';

const connection = {
  status: 'connected',
  canRead: true,
  canWrite: false,
  sessionId: 'synthetic-session',
  child: { value: 'synthetic-child', label: '合成孩子' },
  device: { value: 'synthetic-device', label: '合成设备' },
};
const today = '2026-11-01';
const task = {
  id: 'reading',
  subject: 'chinese',
  content: '阅读合成短文，记录三个新词',
  status: 'pending',
  date: today,
  targetMinutes: 20,
  submissionRequirement: 'image',
};
const tasks = [
  { ...task, id: 'yesterday', date: '2026-10-31', content: '抄写第六课生字' },
  {
    ...task,
    id: 'yesterday-review',
    date: '2026-10-31',
    content: '复习前一天的生字',
  },
  task,
  {
    ...task,
    id: 'math',
    subject: 'math',
    content: '完成十道口算练习',
    targetMinutes: 15,
  },
  {
    ...task,
    id: 'english',
    subject: 'english',
    content: '朗读一段英文对话',
    targetMinutes: 10,
    submissionRequirement: 'audio',
    status: 'completed',
  },
  {
    ...task,
    id: 'tomorrow',
    date: '2026-11-02',
    content: '预习下一课',
    targetMinutes: null,
  },
];

test('三日看板跨月只读，刷新相邻日详情可回到原看板，失败不保留旧统计', async ({
  page,
  isMobile,
}, testInfo) => {
  await page.setViewportSize(
    isMobile ? { width: 375, height: 812 } : { width: 1440, height: 960 },
  );
  await page.clock.setFixedTime(new Date('2026-10-31T16:05:00Z'));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route('**/api/v1/connection', (r) =>
    r.fulfill({ json: connection }),
  );
  let fail = false;
  const reads: URLSearchParams[] = [];
  await page.route('**/api/v1/homework?*', (r) => {
    const query = new URL(r.request().url()).searchParams;
    reads.push(query);
    const start = query.get('date')!;
    const end = query.get('endDate') ?? start;
    return fail
      ? r.fulfill({ status: 503, json: {} })
      : r.fulfill({
          json: {
            mode: 'real',
            items: tasks.filter(
              (item) => item.date >= start && item.date <= end,
            ),
          },
        });
  });
  await page.goto('/?child=other');
  const daily = page.getByRole('button', { name: '日清单' });
  const board = page.getByRole('button', { name: '三日看板' });
  await expect(daily).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('目标时长共 35 分钟')).toBeVisible();
  expect(reads[0].has('endDate')).toBe(false);
  const action = page.getByRole('link', { name: '整理今天的作业' });
  if (isMobile) {
    const last = await page
      .getByRole('link', { name: '查看作业：朗读一段英文对话' })
      .boundingBox();
    expect(last!.y + last!.height).toBeLessThanOrEqual(
      (await action.boundingBox())!.y,
    );
  }
  await page.screenshot({
    path: testInfo.outputPath('daily.png'),
    fullPage: true,
  });
  await board.focus();
  await page.keyboard.press('Space');
  await expect(board).toHaveAttribute('aria-pressed', 'true');
  const days = page
    .getByRole('region', { name: '三日看板' })
    .getByRole('article');
  await expect(days).toHaveCount(3);
  await expect(days.first()).toContainText('昨天');
  await expect(days.first()).toContainText('有遗漏');
  await expect(days.nth(1)).toContainText('已完成 1 / 3');
  await expect(days.last()).toContainText('明天');
  await expect(days.last()).not.toContainText('遗漏');
  expect(Object.fromEntries(reads.at(-1)!)).toEqual({
    childId: connection.child.value,
    date: '2026-10-31',
    endDate: '2026-11-02',
  });
  expect(
    await days.evaluateAll(
      (els) => new Set(els.map((e) => e.getBoundingClientRect().left)).size,
    ),
  ).toBe(isMobile ? 1 : 3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('board.png'),
    fullPage: true,
  });
  if (isMobile) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = await days.last().getByRole('link').boundingBox();
    expect(last!.y + last!.height).toBeLessThanOrEqual(
      (await action.boundingBox())!.y,
    );
    const bar = await page
      .getByRole('navigation', { name: '移动主导航' })
      .boundingBox();
    const button = await action.boundingBox();
    expect(button!.y + button!.height).toBeLessThanOrEqual(bar!.y);
  }
  await days
    .first()
    .getByRole('link', { name: '查看作业：抄写第六课生字' })
    .click();
  await expect(page).toHaveURL(/date=2026-10-31/);
  await page.reload();
  const detail = page.getByRole('region', { name: '作业详情' });
  await expect(detail).toContainText('抄写第六课生字');
  const title = await detail
    .getByRole('heading', { name: '语文作业' })
    .boundingBox();
  const kicker = await detail.locator('.detail-kicker').boundingBox();
  expect(title!.y).toBeGreaterThanOrEqual(kicker!.y + kicker!.height);
  expect(Math.abs(title!.x - kicker!.x)).toBeLessThan(3);
  await expect(page.getByRole('button', { name: '删除这条作业' })).toHaveCount(
    0,
  );
  if (!isMobile) {
    await page
      .getByRole('link', { name: '查看作业：复习前一天的生字' })
      .click();
    await expect(detail).toContainText('复习前一天的生字');
  }
  await page.getByRole('link', { name: '返回作业列表' }).click();
  await expect(page).toHaveURL(/date=2026-11-01/);
  await expect(days.first()).toContainText('有遗漏');
  fail = true;
  await page.getByRole('button', { name: '刷新作业', exact: true }).click();
  await expect(
    page.getByText('真实作业读取失败', { exact: true }),
  ).toBeVisible();
  await expect(days).toHaveCount(0);
  await expect(page.getByText(task.content)).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(days.nth(1)).toContainText('已完成 1 / 3');
  await daily.click();
  await expect(page.getByText('目标时长共 35 分钟')).toBeVisible();
  await expect(page.getByText('抄写第六课生字')).toHaveCount(0);
});

test('连接待定时不误报未连接，详情加载失败可原地重试并返回看板', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const ready = Promise.withResolvers<void>();
  await page.route('**/api/v1/connection', async (r) => {
    await ready.promise;
    await r.fulfill({ json: connection });
  });
  let fail = true;
  await page.route('**/api/v1/homework?*', (r) => {
    const isBoard = new URL(r.request().url()).searchParams.has('endDate');
    return !isBoard && fail
      ? r.fulfill({ status: 503, json: {} })
      : r.fulfill({ json: { mode: 'real', items: [tasks[0]] } });
  });
  await page.goto('/?date=' + today + '&view=board');
  await expect(
    page.getByText('正在读取连接状态', { exact: true }),
  ).toBeVisible();
  expect
    .soft(await page.getByRole('button', { name: '查看演示作业' }).isVisible())
    .toBe(false);
  expect
    .soft(await page.getByRole('banner').innerText())
    .not.toMatch(/未连接|请先连接/);
  ready.resolve();
  const row = page.getByRole('link', { name: '查看作业：' + tasks[0].content });
  await row.click();
  const retry = page.getByRole('button', { name: '重新加载' });
  await expect(page.getByText('真实作业读取失败', { exact: true })).toHaveCount(
    1,
  );
  await expect(retry).toBeVisible();
  await expect(page.getByText(tasks[0].content)).toHaveCount(0);
  const back = page.getByRole('link', { name: '返回作业列表' });
  await expect(back).toBeVisible();
  fail = false;
  await retry.press('Enter');
  await expect(page.getByRole('region', { name: '作业详情' })).toContainText(
    tasks[0].content,
  );
  await back.press('Enter');
  await expect(page.getByRole('region', { name: '三日看板' })).toBeVisible();
  await expect(row).toBeVisible();
  await expect(page).toHaveURL(/date=2026-11-01/);
});

test('未连接和显式演示看板按孩子隔离，无时长不显示合计', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/v1/homework?*', (r) => {
    reads++;
    return r.abort();
  });
  await page.goto('/?view=board');
  const board = page.getByRole('region', { name: '三日看板' });
  await page.getByRole('button', { name: '查看演示作业' }).click();
  await expect(board.getByRole('link', { name: /查看作业：/ })).toHaveCount(3);
  await expect(board.getByText('暂无作业', { exact: true })).toHaveCount(2);
  await page.getByRole('combobox', { name: '当前孩子' }).click();
  await page.getByRole('option', { name: '示例孩子 B' }).click();
  await expect(board.getByText('暂无作业', { exact: true })).toHaveCount(3);
  await expect(board.getByRole('link', { name: /查看作业：/ })).toHaveCount(0);
  await page.getByRole('button', { name: '退出演示' }).click();
  await expect(board).toHaveCount(0);
  await page.goto('/?demo=1');
  await expect(page.getByRole('region', { name: '待完成作业' })).toBeVisible();
  await expect(page.getByText(/目标时长共/)).toHaveCount(0);
  expect(reads).toBe(0);
});

test('主题切换同位置呈现林间或月光插画，桌面侧栏和手机页眉可选择授权上下文', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?demo=1');
  const art = page.locator('[data-book-scene] img');
  await expect(art).toHaveAttribute('src', /forest/);
  await expect(art).toBeVisible();
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    'rgb(249, 248, 241)',
  );
  const context = page.getByRole('banner');
  await expect(context).toBeVisible();
  const header = await context.boundingBox();
  if (isMobile) expect(header!.width).toBe(page.viewportSize()!.width);
  else expect(header!.width).toBe(232);
  const name = context.getByRole('combobox', { name: '当前孩子' });
  await expect(name).toBeVisible();
  const label = name.locator('[data-slot=select-value]');
  await expect(label).toHaveText('示例孩子 A');
  expect(await label.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  );
  await expect(
    context.getByRole('combobox', { name: '目标学习机' }),
  ).toBeVisible();
  const board = page.getByRole('button', { name: '三日看板' });
  await board.click();
  await expect(
    page.getByRole('region', { name: '三日看板' }).getByRole('article'),
  ).toHaveCount(3);
  const before = await board.boundingBox();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(art).toHaveAttribute('src', /moon/);
  await expect
    .poll(() => art.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    'rgb(20, 25, 47)',
  );
  await expect(board).toHaveAttribute('aria-pressed', 'true');
  expect(await board.boundingBox()).toEqual(before);
});
