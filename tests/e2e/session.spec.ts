import { test, expect } from '@playwright/test';

const syntheticConnection = {
  status: 'connected',
  canRead: true,
  canWrite: true,
  sessionId: '00000000-0000-4000-8000-000000000001',
  child: { value: 'synthetic-child', label: '合成孩子' },
  device: { value: 'synthetic-device', label: '合成设备' },
};

test('删除会话跨导航保持互斥，清除失败可返回设置重试', async ({ page }) => {
  let calls = 0;
  let status: object = syntheticConnection;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/connection', (r) => r.fulfill({ json: status }));
  await page.route('**/api/v1/session', async (r) => {
    expect(r.request().postDataJSON()).toEqual({
      sessionId: syntheticConnection.sessionId,
    });
    if (++calls === 1) {
      await wait;
      status = {
        status: 'disconnected',
        canRead: false,
        canWrite: false,
        pendingRemovalId: syntheticConnection.sessionId,
      };
      return r.fulfill({
        status: 503,
        json: { error: { code: 'SESSION_CLEAR_FAILED' } },
      });
    }
    status = { status: 'disconnected', canRead: false, canWrite: false };
    return r.fulfill({ json: { ok: true } });
  });
  await page.goto('/settings');
  const remove = page.getByRole('button', { name: '断开并删除本机会话' });
  const family = page.getByRole('link', { name: '查看家庭与设备' });
  async function leaveAndReturn() {
    await family.click();
    await expect(page).toHaveURL(/\/family/);
    await page.goBack();
    await expect(
      page.getByRole('heading', { name: '设置', exact: true }),
    ).toBeVisible();
  }
  const removing = page.getByRole('button', { name: '正在删除会话…' });
  try {
    await remove.click();
    await expect(removing).toBeDisabled({ timeout: 2000 });
    await leaveAndReturn();
    await expect(removing).toBeDisabled({ timeout: 2000 });
  } finally {
    release();
  }
  const warning = page.getByText(/本机凭据尚未确认清除/);
  await expect(warning).toBeVisible();
  await leaveAndReturn();
  await expect(warning).toBeVisible();
  await page.reload();
  await expect(warning).toBeVisible();
  const retry = page.getByRole('button', { name: '重试清除本机凭据' });
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(warning).toHaveCount(0);
  expect(calls).toBe(2);
});

for (const edit of [false, true]) {
  test(`连接轮询失败与恢复不清空${edit ? '编辑' : '新建'}草稿`, async ({
    page,
  }) => {
    const draft = {
      id: 'synthetic-draft',
      childId: syntheticConnection.child.value,
      subject: 'chinese',
      date: '2026-11-01',
      content: '原合成草稿',
    };
    let fail = false;
    await page.clock.install();
    await page.route('**/api/v1/drafts', (r) =>
      r.fulfill({ json: { items: edit ? [draft] : [] } }),
    );
    await page.route('**/api/v1/connection', (r) =>
      r.fulfill(
        fail ? { status: 503, json: {} } : { json: syntheticConnection },
      ),
    );
    await page.goto(edit ? '/drafts/synthetic-draft/edit' : '/drafts/new');
    const editor = page.getByRole('textbox', { name: '作业内容' });
    await expect(editor).toHaveValue(edit ? draft.content : '');
    await editor.fill('尚未保存的合成内容');
    fail = true;
    await page.clock.fastForward(31_000);
    await expect(
      page.getByRole('combobox', { name: '当前孩子' }),
    ).toContainText('状态未知');
    await expect(editor).toHaveValue('尚未保存的合成内容', { timeout: 2000 });
    fail = false;
    await page.clock.fastForward(31_000);
    await expect(
      page.getByRole('combobox', { name: '当前孩子' }),
    ).toContainText('合成孩子');
    await expect(editor).toHaveValue('尚未保存的合成内容');
    await expect(
      page.getByRole('combobox', { name: '草稿孩子' }),
    ).toContainText('合成孩子');
  });
}
test('名称、保存方式和失效重新登录提示，断开清除凭据', async ({
  page,
}, testInfo) => {
  let disconnected = false;
  await page.route('**/api/v1/connection', (r) =>
    r.fulfill({
      json: disconnected
        ? {
            status: 'disconnected',
            canRead: false,
            canWrite: false,
            reason: 'session-expired',
          }
        : {
            status: 'connected',
            canRead: true,
            canWrite: false,
            sessionId: 'synthetic-local',
            persistence: 'encrypted',
            verification: 'verified',
            renewal: 'login-required',
            child: { value: 'synthetic-child', label: '小禾（测试）' },
            device: { value: 'synthetic-device', label: '学习机（测试型号）' },
          },
    }),
  );
  await page.route('**/api/v1/session', (r) => {
    if (r.request().method() === 'DELETE') {
      disconnected = true;
      return r.fulfill({ json: { ok: true } });
    }
    return r.abort();
  });
  await page.goto('/settings');
  await expect(page.getByRole('combobox', { name: '当前孩子' })).toContainText(
    '小禾（测试）',
  );
  await expect(
    page.getByRole('combobox', { name: '目标学习机' }),
  ).toContainText('学习机（测试型号）');
  await expect(
    page.getByText('本机加密保存 · 重启自动恢复', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('官方会话失效时需重新登录', { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('persistent-session.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: '断开并删除本机会话' }).click();
  await expect(
    page
      .getByText('登录已失效，请重新登录官网并连接本机', { exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: '断开并删除本机会话' }),
  ).toHaveCount(0);
});
for (const theme of ['light', 'dark']) {
  test(`Cookie 自动续期状态与官方拒绝后的登录提示 · ${theme}`, async ({
    page,
  }) => {
    await page.addInitScript(
      (t) => localStorage.setItem('xueban.theme.v1', t),
      theme,
    );
    let expired = false;
    await page.route('**/api/v1/connection', (r) =>
      r.fulfill({
        json: expired
          ? {
              status: 'disconnected',
              canRead: false,
              canWrite: false,
              reason: 'session-expired',
            }
          : {
              status: 'connected',
              canRead: true,
              canWrite: false,
              sessionId: 'synthetic-cookie-session',
              persistence: 'encrypted',
              verification: 'verified',
              renewal: 'automatic',
              child: { value: 'synthetic-child', label: '测试孩子' },
              device: { value: 'synthetic-device', label: '测试学习机' },
            },
      }),
    );
    await page.route('**/api/v1/homework?*', (r) => {
      expired = true;
      return r.fulfill({
        status: 401,
        json: { error: { code: 'SESSION_EXPIRED' } },
      });
    });
    await page.goto('/settings');
    await expect(
      page.getByText('使用时自动续期 · 失效后提示重新登录', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/令牌及已授权的续期 Cookie 加密保存在本机/),
    ).toBeVisible();
    await page.goto('/?date=2026-10-17');
    await expect(
      page
        .getByText('登录已失效，请重新登录官网并连接本机', { exact: true })
        .first(),
    ).toBeVisible();
  });
}
