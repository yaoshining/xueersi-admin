import {
  test,
  expect,
  type Page,
  type Route,
  type Locator,
} from '@playwright/test';
const connection = {
  status: 'connected',
  canRead: true,
  canWrite: false,
  sessionId: 'synthetic-source-session',
  child: { value: 'synthetic-child', label: '合成孩子' },
  device: { value: 'synthetic-device', label: '合成设备' },
};
const item = {
  id: 'synthetic-completed',
  subject: 'math',
  content: '合成已完成作业',
  date: '2026-11-03',
  status: 'completed',
};
const target = {
  sessionId: 'synthetic-target-session',
  sourceChildId: connection.child.value,
  accountId: 'synthetic-account',
  accountLabel: '合成家长',
  studentId: 'synthetic-student',
  studentLabel: '合成学生',
  mode: 'synthetic',
};
const task = {
  id: 'synthetic-task',
  kind: 'clock',
  date: '2026-11-03',
  version: 'synthetic-v1',
  studentId: target.studentId,
  title: '合成图片录音任务',
  classLabel: '合成班级',
  state: 'open',
  expiresAt: Date.now() + 3600000,
  questions: [
    {
      id: 'synthetic-image',
      label: '图片题',
      kind: 'image',
      required: true,
      maxFiles: 2,
      maxBytes: 16777216,
      mimeTypes: ['image/png'],
    },
    {
      id: 'synthetic-audio',
      label: '录音题',
      kind: 'audio',
      required: true,
      maxFiles: 1,
      maxBytes: 16777216,
      mimeTypes: ['audio/mpeg'],
    },
  ],
};

async function setup(
  page: Page,
  options: {
    theme: string;
    writes?: boolean;
    result?: string;
    connected?: boolean;
    paging?: boolean;
    taskView?: 'readonly' | 'submitted' | 'closed';
    taskKind?: 'homework' | 'clock' | 'smart';
    students?: boolean;
  },
) {
  await page.addInitScript(
    (t) => localStorage.setItem('xueban.theme.v1', t),
    options.theme,
  );
  await page.route('**/api/v1/connection', (r) =>
    r.fulfill({ json: connection }),
  );
  await page.route('**/api/v1/homework?*', (r) =>
    r.fulfill({ json: { mode: 'real', items: [item] } }),
  );
  await page.route('**/api/v1/homework/report?*', (r) =>
    r.fulfill({
      json: {
        attachments: [
          {
            kind: 'image',
            state: 'available',
            url: 'https://media.example.invalid/synthetic.png',
          },
          {
            kind: 'audio',
            state: 'available',
            url: 'https://media.example.invalid/synthetic.mp3',
          },
        ],
      },
    }),
  );
  await page.route('https://media.example.invalid/**', (r) =>
    r.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6Na0AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  let activeTarget = { ...target };
  let targetConnected = options.connected !== false;
  let selectedStudent = targetConnected ? 'synthetic-choice-a' : null;
  let studentRevision = 1;
  let selectionFailure = false;
  let selections = 0;
  const studentChoices = [
    {
      id: 'synthetic-choice-a',
      label: '合成同名学生',
      classLabel: '合成甲班',
    },
    {
      id: 'synthetic-choice-b',
      label: '合成同名学生',
      classLabel: '合成乙班',
    },
  ];
  const targetConnection = () =>
    targetConnected
      ? {
          status: 'connected',
          context: activeTarget,
          writesEnabled: options.writes ?? true,
        }
      : { status: 'disconnected', writesEnabled: false };
  await page.route('**/api/v1/mifeng/students', (r) =>
    r.fulfill({
      json: options.students
        ? {
            supported: true,
            revision: `synthetic-students-${studentRevision}`,
            items: studentChoices.map((student) => ({
              ...student,
              current: student.id === selectedStudent,
            })),
            selectedId: selectedStudent,
          }
        : { supported: false },
    }),
  );
  const selectStudentRoute = (r: Route) => {
    const body = r.request().postDataJSON();
    expect(Object.keys(body).sort()).toEqual(['id', 'revision']);
    expect(body.revision).toBe(`synthetic-students-${studentRevision}`);
    const choice = studentChoices.find((student) => student.id === body.id);
    expect(choice).toBeTruthy();
    selections++;
    studentRevision++;
    targetConnected = !selectionFailure;
    selectedStudent = selectionFailure ? null : body.id;
    if (selectionFailure)
      return r.fulfill({
        status: 409,
        json: { error: { code: 'SYNTHETIC_SELECTION_FAILED' } },
      });
    activeTarget = {
      ...target,
      sessionId: `synthetic-selected-session-${selections}`,
      studentId:
        body.id === 'synthetic-choice-a'
          ? target.studentId
          : 'synthetic-second-student',
      studentLabel: choice!.label,
    };
    return r.fulfill({ json: targetConnection() });
  };
  await page.route('**/api/v1/mifeng/students/select', selectStudentRoute);
  const detail = () =>
    options.taskView === 'readonly'
      ? {
          id: task.id,
          kind: options.taskKind ?? task.kind,
          date: task.date,
          studentId: activeTarget.studentId,
          title: task.title,
          classLabel: task.classLabel,
          state: 'unverified',
          readOnly: true,
          description: '合成只读说明：请先阅读老师的任务要求。',
        }
      : {
          ...task,
          kind: options.taskKind ?? task.kind,
          studentId: activeTarget.studentId,
          state: options.taskView ?? task.state,
        };
  const listed = () => {
    const d = detail();
    return options.taskView === 'readonly'
      ? {
          id: d.id,
          kind: d.kind,
          date: d.date,
          studentId: d.studentId,
          title: d.title,
          classLabel: d.classLabel,
          state: d.state,
        }
      : d;
  };
  await page.route('**/api/v1/mifeng/connection', (r) =>
    r.fulfill({
      json: targetConnection(),
    }),
  );
  const taskSessions: (string | undefined)[] = [];
  await page.route('**/api/v1/mifeng/tasks*', (r) => {
    const expectedSession = r.request().headers()['x-mifeng-session-id'];
    taskSessions.push(expectedSession);
    if (expectedSession && expectedSession !== activeTarget.sessionId)
      return r.fulfill({
        status: 503,
        json: { error: { code: 'MIFENG_CONTEXT_CHANGED' } },
      });
    return r.fulfill({
      json:
        options.paging && !new URL(r.request().url()).searchParams.has('cursor')
          ? { items: [], nextCursor: 'synthetic-next' }
          : { items: [listed()], nextCursor: null },
    });
  });
  await page.route('**/api/v1/mifeng/task?*', (r) =>
    r.fulfill({ json: detail() }),
  );
  let writes = 0,
    previews = 0,
    cancelled = 0;
  let record: unknown;
  await page.route('**/api/v1/mifeng/records', (r) =>
    r.fulfill({ json: { items: record ? [record] : [] } }),
  );
  await page.route('**/api/v1/mifeng/preview', (r) => {
    previews++;
    expect(r.request().headers()['x-mifeng-session-id']).toBe(
      activeTarget.sessionId,
    );
    const body = r.request().postDataJSON();
    expect(body.bindings).toEqual(
      expect.arrayContaining([
        { questionId: 'synthetic-image', indexes: [0] },
        { questionId: 'synthetic-audio', indexes: [1] },
      ]),
    );
    return r.fulfill({
      json: {
        ticketId: 'synthetic-ticket',
        secret: 'a'.repeat(64),
        expiresAt: Date.now() + 300000,
        summary: {
          source: body.source,
          sourceChild: '合成孩子',
          account: target.accountLabel,
          student: target.studentLabel,
          task,
          bindings: body.bindings,
        },
      },
    });
  });
  await page.route('**/api/v1/mifeng/preview/synthetic-ticket', (r) => {
    cancelled++;
    return r.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/v1/mifeng/confirm', (r) => {
    expect(r.request().headers()['x-mifeng-session-id']).toBe(
      activeTarget.sessionId,
    );
    expect(r.request().postDataJSON().confirmed).toBe(true);
    writes++;
    record = {
      id: 'synthetic-record',
      createdAt: Date.now(),
      status: options.result ?? 'verified',
      summary: {
        source: {
          ...Object.fromEntries(
            new URLSearchParams({
              childId: connection.child.value,
              sessionId: connection.sessionId,
              id: item.id,
              date: item.date,
            }),
          ),
        },
        sourceChild: '合成孩子',
        account: target.accountLabel,
        student: target.studentLabel,
        task,
        bindings: [
          { questionId: 'synthetic-image', indexes: [0] },
          { questionId: 'synthetic-audio', indexes: [1] },
        ],
      },
    };
    return r.fulfill({ json: record });
  });
  await page.goto('/homework/synthetic-completed?date=2026-11-03');
  const area = page.getByRole('region', {
    name: '提交到蜜蜂家校',
    exact: true,
  });
  await area.getByRole('button', { name: '选择蜜蜂家校任务' }).click();
  return {
    area,
    counts: () => ({ writes, previews, cancelled }),
    studentSelections: () => selections,
    taskSessions: () => taskSessions,
    shareStudentSelection: (other: Page) =>
      other.route('**/api/v1/mifeng/students/select', selectStudentRoute),
    failStudentSelection: (fail = true) => {
      selectionFailure = fail;
    },
    switchTarget: () => {
      activeTarget = {
        ...target,
        sessionId: 'synthetic-next-target-session',
        accountLabel: '另一合成家长',
        studentId: 'synthetic-next-student',
        studentLabel: '另一合成学生',
      };
    },
  };
}
function taskCards(area: Page | Locator) {
  return area.getByRole('list', { name: '蜜蜂家校已有任务列表' });
}
function taskCard(area: Page | Locator, title = task.title) {
  return taskCards(area).getByRole('button', {
    name: `查看任务：${title}`,
    exact: true,
  });
}
async function choose(page: Page) {
  await taskCard(page).click();
  await page
    .getByRole('checkbox', { name: '图片题：图片 1', exact: true })
    .check();
  await page
    .getByRole('checkbox', { name: '录音题：录音 2', exact: true })
    .check();
  await page
    .getByRole('button', { name: '预览提交到蜜蜂家校', exact: true })
    .click();
}
for (const theme of ['light', 'dark']) {
  test(`分页选择、图片录音映射、取消和明确确认 · ${theme}`, async ({
    page,
  }) => {
    const f = await setup(page, { theme, paging: true });
    await expect(f.area.getByText('暂无未提交任务。')).toBeVisible();
    await f.area.getByRole('button', { name: '下一页任务' }).click();
    await choose(page);
    const preview = page.getByRole('region', { name: '确认提交到蜜蜂家校' });
    await expect(preview).toContainText('图片题：图片 1');
    await expect(preview).toContainText('录音题：录音 2');
    expect(f.counts().writes).toBe(0);
    await preview.getByRole('button', { name: '取消蜜蜂家校提交' }).click();
    await expect(preview).toHaveCount(0);
    expect(f.counts().writes).toBe(0);
    await page
      .getByRole('button', { name: '预览提交到蜜蜂家校', exact: true })
      .click();
    await page
      .getByRole('checkbox', { name: '图片题：图片 1', exact: true })
      .uncheck();
    await expect(preview).toHaveCount(0);
    await page
      .getByRole('checkbox', { name: '图片题：图片 1', exact: true })
      .check();
    await page
      .getByRole('button', { name: '预览提交到蜜蜂家校', exact: true })
      .click();
    await preview
      .getByRole('button', { name: '确认上传并提交到蜜蜂家校' })
      .click();
    await expect(
      f.area
        .getByRole('status')
        .filter({ hasText: '蜜蜂家校已提交，并已回读核对。' }),
    ).toBeVisible();
    expect(f.counts().writes).toBe(1);
    expect(f.counts().previews).toBe(3);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
  test(`未连接和默认禁写提示 · ${theme}`, async ({ page }) => {
    const disconnected = await setup(page, { theme, connected: false });
    await expect(disconnected.area).toContainText('蜜蜂家校尚未连接');
    expect(disconnected.counts().writes).toBe(0);
    const readonly = await setup(page, { theme, writes: false });
    await choose(page);
    await expect(readonly.area).toContainText('当前仅供只读查看');
    await expect(
      page.getByRole('button', { name: '确认上传并提交到蜜蜂家校' }),
    ).toBeDisabled();
    expect(readonly.counts().writes).toBe(0);
  });
  for (const [result, text] of [
    ['accepted', '蜜蜂家校已接受，尚未完成回读核对'],
    ['unknown', '结果待核对，请到蜜蜂家校检查'],
  ] as const)
    test(`结果 ${result} 不误报核对成功 · ${theme}`, async ({ page }) => {
      const f = await setup(page, { theme, result });
      await choose(page);
      await page
        .getByRole('button', { name: '确认上传并提交到蜜蜂家校' })
        .click();
      await expect(
        f.area.getByRole('status').filter({ hasText: text }),
      ).toBeVisible();
      expect(f.counts().writes).toBe(1);
      await expect(
        page.getByRole('button', { name: '确认上传并提交到蜜蜂家校' }),
      ).toHaveCount(0);
    });
}

test('任务摘要分页及只读详情明确禁止预览', async ({ page }) => {
  const f = await setup(page, {
    theme: 'light',
    writes: false,
    taskView: 'readonly',
    paging: true,
  });
  await f.area.getByRole('button', { name: '下一页任务' }).click();
  const picker = taskCard(f.area);
  await expect(picker).toContainText('打卡任务');
  await expect(picker).toContainText('模板未确认');
  await picker.click();
  await expect(f.area).toContainText('合成只读说明：请先阅读老师的任务要求。');
  await expect(f.area).toContainText('模板未确认，仅供查看，不能预览或提交。');
  await expect(f.area.getByRole('checkbox')).toHaveCount(0);
  await expect(
    f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
  ).toBeDisabled();
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

test('智慧作业只读标签明确且不能分配或预览', async ({ page }) => {
  const f = await setup(page, {
    theme: 'light',
    writes: true,
    taskView: 'readonly',
    taskKind: 'smart',
  });
  const picker = taskCard(f.area);
  const option = picker;
  await expect(option).toContainText('智慧作业');
  await expect(option).toContainText('模板未确认');
  await picker.click();
  await expect(
    f.area.getByText('智慧作业 · 2026-11-03 · 合成图片录音任务', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(f.area).toContainText('合成只读说明：请先阅读老师的任务要求。');
  await expect(f.area).toContainText('模板未确认，仅供查看，不能预览或提交。');
  await expect(f.area.getByRole('checkbox')).toHaveCount(0);
  await expect(
    f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
  ).toBeDisabled();
  await expect(
    f.area.getByRole('region', { name: '确认提交到蜜蜂家校' }),
  ).toHaveCount(0);
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

for (const state of ['closed'] as const)
  test(`${state} 任务仍能只读查看`, async ({ page }) => {
    const kind = 'clock';
    const f = await setup(page, {
      theme: 'dark',
      taskView: state,
      taskKind: kind,
    });
    const picker = taskCard(f.area);
    await expect(picker).toBeEnabled();
    await picker.click();
    await expect(
      f.area.getByText(
        `${kind === 'clock' ? '打卡任务' : '普通作业'} · 2026-11-03 · 合成图片录音任务`,
      ),
    ).toBeVisible();
    await expect(
      f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
    ).toBeDisabled();
    for (const checkbox of await f.area.getByRole('checkbox').all())
      await expect(checkbox).toBeDisabled();
    expect(f.counts().writes).toBe(0);
    expect(f.counts().previews).toBe(0);
  });

test('已提交任务不显示，全部已提交时显示暂无未提交任务', async ({ page }) => {
  const f = await setup(page, {
    theme: 'dark',
    writes: false,
    taskView: 'submitted',
  });
  await expect(
    f.area.getByText('暂无未提交任务。', { exact: true }),
  ).toBeVisible();
  await expect(taskCards(f.area).getByRole('listitem')).toHaveCount(0);
  await expect(f.area).toContainText('第 1 页 · 本页 0 项');
  await expect(taskCard(f.area)).toHaveCount(0);
  await expect(
    f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
  ).toBeDisabled();
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

test('混合列表隐藏已提交，未知及已结束任务仍保留且数量正确', async ({
  page,
}) => {
  const f = await setup(page, {
    theme: 'light',
    writes: false,
    taskView: 'readonly',
  });
  await expect(taskCard(f.area)).toBeVisible();
  const unknown = {
    id: 'synthetic-unverified-task',
    kind: 'smart',
    date: task.date,
    studentId: task.studentId,
    title: '合成未知状态任务',
    classLabel: task.classLabel,
    state: 'unverified',
  };
  const closed = {
    ...task,
    id: 'synthetic-closed-task',
    title: '合成已结束任务',
    state: 'closed',
  };
  await page.route('**/api/v1/mifeng/tasks*', (r) =>
    r.fulfill({
      json: {
        items: [
          {
            ...task,
            id: 'synthetic-submitted-task',
            title: '合成不应显示的已提交任务',
            state: 'submitted',
          },
          unknown,
          closed,
        ],
        nextCursor: null,
      },
    }),
  );
  await f.area
    .getByRole('button', { name: '刷新任务列表', exact: true })
    .click();
  await expect(taskCard(f.area, unknown.title)).toBeVisible();
  await expect(taskCard(f.area, closed.title)).toBeVisible();
  await expect(taskCard(f.area, '合成不应显示的已提交任务')).toHaveCount(0);
  await expect(taskCards(f.area).getByRole('listitem')).toHaveCount(2);
  await expect(f.area).toContainText('第 1 页 · 本页 2 项');
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

test('已选任务后台变为已提交时清除旧详情附件和预览', async ({ page }) => {
  const f = await setup(page, { theme: 'light' });
  await choose(page);
  const preview = f.area.getByRole('region', { name: '确认提交到蜜蜂家校' });
  await expect(preview).toBeVisible();
  await page.route('**/api/v1/mifeng/tasks*', (r) =>
    r.fulfill({
      json: { items: [{ ...task, state: 'submitted' }], nextCursor: null },
    }),
  );
  await page.clock.install();
  await page.clock.fastForward(31_000);
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect(taskCards(f.area).getByRole('listitem')).toHaveCount(0);
  await expect(
    f.area.getByText('暂无未提交任务。', { exact: true }),
  ).toBeVisible();
  await expect(preview).toHaveCount(0);
  await expect(f.area.getByRole('checkbox')).toHaveCount(0);
  await expect(
    f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
  ).toBeDisabled();
  await expect.poll(() => f.counts().cancelled).toBe(1);
  expect(f.counts().writes).toBe(0);
});

test('刷新蜜蜂连接清除旧身份预览及任务选择', async ({ page }) => {
  const f = await setup(page, { theme: 'light' });
  await choose(page);
  await expect(
    f.area.getByRole('region', { name: '确认提交到蜜蜂家校' }),
  ).toBeVisible();
  f.switchTarget();
  await f.area.getByRole('button', { name: '刷新蜜蜂家校连接' }).click();
  await expect(f.area).toContainText('另一合成家长 · 另一合成学生');
  await expect(
    f.area.getByRole('region', { name: '确认提交到蜜蜂家校' }),
  ).toHaveCount(0);
  await expect(
    taskCards(f.area).getByRole('button', { pressed: true }),
  ).toHaveCount(0);
  await expect.poll(() => f.counts().cancelled).toBe(1);
  expect(f.counts().writes).toBe(0);
});

test('同身份刷新也清除旧模板与预览缓存', async ({ page }) => {
  const f = await setup(page, { theme: 'light' });
  await choose(page);
  const updated = {
    ...task,
    title: '合成更新后的任务',
    version: 'synthetic-v2',
  };
  await page.route('**/api/v1/mifeng/tasks*', (r) =>
    r.fulfill({ json: { items: [updated], nextCursor: null } }),
  );
  await page.route('**/api/v1/mifeng/task?*', (r) =>
    r.fulfill({ json: updated }),
  );
  await f.area.getByRole('button', { name: '刷新蜜蜂家校连接' }).click();
  await expect(
    f.area.getByRole('region', { name: '确认提交到蜜蜂家校' }),
  ).toHaveCount(0);
  const picker = taskCard(f.area, updated.title);
  await expect(
    taskCards(f.area).getByRole('button', { pressed: true }),
  ).toHaveCount(0);
  await picker.click();
  await expect(
    f.area.getByText('打卡任务 · 2026-11-03 · 合成更新后的任务'),
  ).toBeVisible();
  await expect(f.area.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect.poll(() => f.counts().cancelled).toBe(1);
  expect(f.counts().previews).toBe(1);
  expect(f.counts().writes).toBe(0);
});

test('切换学生后直接展示任务卡片、类型班级日期与本页数量', async ({ page }) => {
  const f = await setup(page, {
    theme: 'light',
    students: true,
    connected: false,
    writes: false,
    taskView: 'readonly',
  });
  const summaries = ['合成乙班真实只读任务甲', '合成乙班真实只读任务乙'].map(
    (title, index) => ({
      id: `synthetic-visible-${index}`,
      kind: index === 0 ? 'smart' : 'clock',
      date: task.date,
      studentId: 'synthetic-second-student',
      title,
      classLabel: '合成乙班',
      state: 'unverified',
    }),
  );
  await page.route('**/api/v1/mifeng/tasks*', (r) =>
    r.fulfill({ json: { items: summaries, nextCursor: null } }),
  );
  await f.area
    .getByRole('combobox', { name: '蜜蜂家校学生身份' })
    .selectOption('synthetic-choice-b');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  const list = f.area.getByRole('list', { name: '蜜蜂家校已有任务列表' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText('合成乙班真实只读任务甲');
  await expect(list).toContainText('合成乙班真实只读任务乙');
  await expect(list).toContainText('智慧作业');
  await expect(list).toContainText('打卡任务');
  await expect(list).toContainText('合成乙班');
  await expect(list).toContainText('2026-11-03');
  await expect(f.area).toContainText('第 1 页 · 本页 2 项');
  await expect(f.area).toContainText(
    '当前仅供只读查看，不会上传或提交到蜜蜂家校。',
  );
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

test('独立刷新任务列表回到首屏并清除旧详情附件和预览', async ({ page }) => {
  const f = await setup(page, { theme: 'light', paging: true });
  await f.area.getByRole('button', { name: '下一页任务' }).click();
  await expect(f.area).toContainText('第 2 页 · 本页 1 项');
  await choose(page);
  const preview = f.area.getByRole('region', { name: '确认提交到蜜蜂家校' });
  await expect(preview).toBeVisible();
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const updated = {
    ...task,
    id: 'synthetic-refreshed-task',
    title: '合成刷新后的首屏任务',
    version: 'synthetic-refreshed-version',
  };
  await page.route('**/api/v1/mifeng/tasks*', async (r) => {
    expect(new URL(r.request().url()).searchParams.has('cursor')).toBe(false);
    await released;
    await r.fulfill({ json: { items: [updated], nextCursor: null } });
  });
  await page.route('**/api/v1/mifeng/task?*', (r) =>
    r.fulfill({ json: updated }),
  );
  await f.area
    .getByRole('button', { name: '刷新任务列表', exact: true })
    .click();
  await expect(
    f.area.getByText('正在读取任务列表…', { exact: true }),
  ).toBeVisible();
  await expect(preview).toHaveCount(0);
  await expect(taskCards(f.area)).toHaveCount(0);
  await expect(f.area.getByRole('checkbox')).toHaveCount(0);
  await expect.poll(() => f.counts().cancelled).toBe(1);
  release();
  await expect(taskCard(f.area, updated.title)).toBeVisible();
  await expect(f.area).toContainText('第 1 页 · 本页 1 项');
  await expect(
    taskCards(f.area).getByRole('button', { pressed: true }),
  ).toHaveCount(0);
  await expect(
    f.area.getByRole('button', { name: '上一页任务' }),
  ).toBeDisabled();
  await taskCard(f.area, updated.title).click();
  await expect(
    f.area.getByText('打卡任务 · 2026-11-03 · 合成刷新后的首屏任务', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(f.area.getByRole('checkbox', { checked: true })).toHaveCount(0);
  expect(f.counts().previews).toBe(1);
  expect(f.counts().writes).toBe(0);
});

test('任务列表失败清旧内容、可独立重试并正确显示空页', async ({ page }) => {
  const f = await setup(page, {
    theme: 'dark',
    writes: false,
    taskView: 'readonly',
  });
  await taskCard(f.area).click();
  await expect(f.area).toContainText('合成只读说明：请先阅读老师的任务要求。');
  await page.route('**/api/v1/mifeng/tasks*', (r) =>
    r.fulfill({
      status: 503,
      json: { error: { code: 'SYNTHETIC_LIST_FAILED' } },
    }),
  );
  await f.area
    .getByRole('button', { name: '刷新任务列表', exact: true })
    .click();
  await expect(f.area.getByRole('alert')).toContainText('任务列表读取失败');
  await expect(taskCards(f.area)).toHaveCount(0);
  await expect(
    f.area.getByText('合成只读说明：请先阅读老师的任务要求。'),
  ).toHaveCount(0);
  await page.route('**/api/v1/mifeng/tasks*', (r) =>
    r.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await f.area
    .getByRole('button', { name: '重试任务列表', exact: true })
    .click();
  await expect(f.area).toContainText('暂无未提交任务。');
  await expect(f.area).toContainText('第 1 页 · 本页 0 项');
  await expect(f.area.getByRole('alert')).toHaveCount(0);
  await expect(
    f.area.getByRole('button', { name: '下一页任务' }),
  ).toBeDisabled();
  await expect(
    f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
  ).toBeDisabled();
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

test('任务与详情读取超过八秒时仍展示只读结果', async ({ page }) => {
  const f = await setup(page, {
    theme: 'light',
    students: true,
    connected: false,
    writes: false,
    taskView: 'readonly',
  });
  const summary = {
    id: 'synthetic-slow-task',
    kind: 'homework',
    date: task.date,
    studentId: 'synthetic-second-student',
    title: '合成缓慢核验后的任务',
    classLabel: '合成乙班',
    state: 'unverified',
  };
  await page.route('**/api/v1/mifeng/tasks*', async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 8200));
    await r.fulfill({ json: { items: [summary], nextCursor: null } });
  });
  await page.route('**/api/v1/mifeng/task?*', async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 8200));
    await r.fulfill({
      json: {
        ...summary,
        readOnly: true,
        description: '合成身份核验较慢的只读说明',
      },
    });
  });
  await f.area
    .getByRole('combobox', { name: '蜜蜂家校学生身份' })
    .selectOption('synthetic-choice-b');
  await expect(f.area).toContainText('所选身份尚未切换');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  await expect(taskCard(f.area, summary.title)).toBeVisible({ timeout: 15000 });
  await taskCard(f.area, summary.title).click();
  await expect(
    f.area.getByText('合成身份核验较慢的只读说明', { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(f.area.getByRole('alert')).toHaveCount(0);
  await expect(f.area.getByRole('checkbox')).toHaveCount(0);
  expect(f.counts()).toEqual({ writes: 0, previews: 0, cancelled: 0 });
});

test('未关联时可按姓名和班级选择蜜蜂家校学生身份', async ({ page }) => {
  const f = await setup(page, {
    theme: 'light',
    students: true,
    connected: false,
    writes: false,
    taskView: 'readonly',
  });
  const students = f.area.getByRole('combobox', {
    name: '蜜蜂家校学生身份',
  });
  await expect(students).toHaveValue('');
  await expect(students.locator('option')).toHaveText([
    '请选择学生身份',
    '合成同名学生 · 合成甲班',
    '合成同名学生 · 合成乙班',
  ]);
  await expect(taskCards(f.area)).toHaveCount(0);
  await students.selectOption('synthetic-choice-b');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  await expect(f.area).toContainText('当前学生：合成同名学生 · 合成乙班');
  await expect(
    taskCards(f.area).getByRole('button', { pressed: true }),
  ).toHaveCount(0);
  expect(f.studentSelections()).toBe(1);
  expect(f.counts().writes).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('切换蜜蜂学生身份清空旧预览、附件和任务选择', async ({ page }) => {
  const f = await setup(page, { theme: 'dark', students: true });
  await choose(page);
  const preview = f.area.getByRole('region', {
    name: '确认提交到蜜蜂家校',
  });
  await expect(preview).toBeVisible();
  await f.area
    .getByRole('combobox', { name: '蜜蜂家校学生身份' })
    .selectOption('synthetic-choice-b');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  await expect(f.area).toContainText('当前学生：合成同名学生 · 合成乙班');
  await expect(preview).toHaveCount(0);
  await expect(
    taskCards(f.area).getByRole('button', { pressed: true }),
  ).toHaveCount(0);
  await expect(f.area.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect.poll(() => f.counts().cancelled).toBe(1);
  expect(f.counts().writes).toBe(0);
});

test('蜜蜂学生切换失败不保留旧任务并可重新选择', async ({ page }) => {
  const f = await setup(page, { theme: 'light', students: true });
  await choose(page);
  f.failStudentSelection();
  const students = f.area.getByRole('combobox', {
    name: '蜜蜂家校学生身份',
  });
  await students.selectOption('synthetic-choice-b');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  await expect(f.area.getByRole('alert')).toContainText('学生身份切换失败');
  await expect(taskCards(f.area)).toHaveCount(0);
  await expect(
    f.area.getByRole('region', { name: '确认提交到蜜蜂家校' }),
  ).toHaveCount(0);
  await expect(students).toBeEnabled();
  f.failStudentSelection(false);
  await students.selectOption('synthetic-choice-b');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  await expect(f.area).toContainText('当前学生：合成同名学生 · 合成乙班');
  expect(f.studentSelections()).toBe(2);
  expect(f.counts().writes).toBe(0);
});

test('蜜蜂学生切换后迟到的旧详情不能回填', async ({ page }) => {
  const f = await setup(page, { theme: 'light', students: true });
  let started!: () => void;
  const detailStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  let release!: () => void;
  const detailReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish!: () => void;
  const detailFinished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/v1/mifeng/task?*', async (r) => {
    started();
    await detailReleased;
    await r.fulfill({
      json: {
        ...task,
        title: '不应显示的旧学生详情',
      },
    });
    finish();
  });
  await taskCard(f.area).click();
  await detailStarted;
  await f.area
    .getByRole('combobox', { name: '蜜蜂家校学生身份' })
    .selectOption('synthetic-choice-b');
  await f.area.getByRole('button', { name: '切换蜜蜂家校学生身份' }).click();
  await expect(f.area).toContainText('当前学生：合成同名学生 · 合成乙班');
  release();
  await detailFinished;
  await expect(
    taskCards(f.area).getByRole('button', { pressed: true }),
  ).toHaveCount(0);
  await expect(f.area.getByText('不应显示的旧学生详情')).toHaveCount(0);
  expect(f.counts().writes).toBe(0);
});

test('蜜蜂学生列表读取失败不能继续使用旧身份任务', async ({ page }) => {
  const f = await setup(page, { theme: 'light', students: true });
  await choose(page);
  await page.route('**/api/v1/mifeng/students', (r) =>
    r.fulfill({
      status: 503,
      json: { error: { code: 'SYNTHETIC_STUDENTS_UNAVAILABLE' } },
    }),
  );
  await f.area.getByRole('button', { name: '刷新蜜蜂家校连接' }).click();
  await expect(f.area).toContainText('蜜蜂家校学生身份读取失败，请刷新连接。');
  await expect(taskCards(f.area)).toHaveCount(0);
  await expect(
    f.area.getByRole('region', { name: '确认提交到蜜蜂家校' }),
  ).toHaveCount(0);
  expect(f.counts().writes).toBe(0);
});

test('另一页签切换蜜蜂学生后旧页签按旧会话读取被拒绝', async ({ page }) => {
  const f = await setup(page, {
    theme: 'light',
    students: true,
    writes: false,
    taskView: 'readonly',
    paging: true,
  });
  await expect(f.area.getByText('暂无未提交任务。')).toBeVisible();
  const other = await page.context().newPage();
  try {
    await f.shareStudentSelection(other);
    await other.goto('/');
    const status = await other.evaluate(async () => {
      const response = await fetch('/api/v1/mifeng/students/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Local-Request': '1' },
        body: JSON.stringify({
          id: 'synthetic-choice-b',
          revision: 'synthetic-students-1',
        }),
      });
      return response.status;
    });
    expect(status).toBe(200);
    await f.area.getByRole('button', { name: '下一页任务' }).click();
    await expect(f.area.getByRole('alert')).toContainText(
      '任务列表读取失败，请重试；连接失效时请刷新蜜蜂家校连接。',
    );
    await expect(taskCards(f.area)).toHaveCount(0);
    expect(f.taskSessions()).toEqual([target.sessionId, target.sessionId]);
    expect(f.counts().writes).toBe(0);
  } finally {
    await other.close();
  }
});

for (const response of ['list', 'detail'] as const)
  test(`任务${response}返回其他学生时不显示或用于预览`, async ({ page }) => {
    const f = await setup(page, { theme: 'light', students: true });
    const foreign = {
      ...task,
      studentId: 'synthetic-unrelated-student',
      title: '不应显示的其他学生任务',
    };
    if (response === 'list') {
      await page.route('**/api/v1/mifeng/tasks*', (r) =>
        r.fulfill({ json: { items: [foreign], nextCursor: null } }),
      );
      await f.area.getByRole('button', { name: '刷新蜜蜂家校连接' }).click();
    } else {
      await page.route('**/api/v1/mifeng/task?*', (r) =>
        r.fulfill({ json: foreign }),
      );
      await taskCard(f.area).click();
    }
    await expect(f.area.getByRole('alert')).toContainText(
      response === 'list'
        ? '任务列表读取失败，请重试；连接失效时请刷新蜜蜂家校连接。'
        : '任务详情读取失败，请重新选择。',
    );
    await expect(
      f.area.getByText('不应显示的其他学生任务', { exact: true }),
    ).toHaveCount(0);
    await expect(
      f.area.getByRole('button', { name: '预览提交到蜜蜂家校', exact: true }),
    ).toBeDisabled();
    expect(f.counts().previews).toBe(0);
    expect(f.counts().writes).toBe(0);
  });

for (const state of ['readonly', 'closed', 'error'] as const)
  test(`详情重读变为 ${state} 后旧预览不可确认`, async ({ page }) => {
    const f = await setup(page, { theme: 'light' });
    await choose(page);
    const confirm = f.area.getByRole('button', {
      name: '确认上传并提交到蜜蜂家校',
    });
    await expect(confirm).toBeEnabled();
    const detail =
      state === 'readonly'
        ? {
            id: task.id,
            kind: task.kind,
            date: task.date,
            studentId: task.studentId,
            title: task.title,
            classLabel: task.classLabel,
            state: 'unverified',
            readOnly: true,
          }
        : { ...task, state: 'closed' };
    let detailReads = 0;
    await page.route('**/api/v1/mifeng/task?*', (r) => {
      detailReads++;
      return state === 'error'
        ? r.fulfill({
            status: 503,
            json: { error: { code: 'SYNTHETIC_READ_FAILED' } },
          })
        : r.fulfill({ json: detail });
    });
    await page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 31000;
      window.dispatchEvent(new Event('offline'));
    });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => detailReads).toBe(1);
    await expect(f.area).toContainText(
      state === 'readonly'
        ? '模板未确认，仅供查看，不能预览或提交。'
        : state === 'error'
          ? '任务详情读取失败，请重新选择。'
          : '该任务已提交、关闭、过期或题型不支持，仅供查看。',
    );
    await expect(confirm).toBeDisabled();
    expect(f.counts().writes).toBe(0);
  });
