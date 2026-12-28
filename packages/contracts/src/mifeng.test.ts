import { it, expect } from 'vitest';
import {
  MifengTaskSchema,
  MifengPreviewRequestSchema,
  MifengConnectionSchema,
  MifengTaskPageSchema,
  MifengTaskSummarySchema,
  MifengReadonlyTaskSchema,
  MifengTaskDetailSchema,
  MifengSummarySchema,
  MifengStudentsSchema,
  MifengSelectStudentSchema,
} from './mifeng';

const summary = {
  id: 'synthetic-readonly-task',
  kind: 'clock',
  date: '2026-11-04',
  studentId: 'synthetic-student',
  title: '合成只读任务',
  classLabel: '合成班级',
  state: 'unverified',
};

it('学生选择只含不透明引用、姓名和班级，当前标记与选中引用一致', () => {
  const choices = {
    supported: true,
    revision: 'synthetic-revision',
    items: [
      {
        id: 'synthetic-a',
        label: '合成同名学生',
        classLabel: '合成一班',
        current: true,
      },
      {
        id: 'synthetic-b',
        label: '合成同名学生',
        classLabel: '合成二班',
        current: false,
      },
    ],
    selectedId: 'synthetic-a',
  };
  expect(MifengStudentsSchema.safeParse(choices).success).toBe(true);
  expect(MifengStudentsSchema.safeParse({ supported: false }).success).toBe(
    true,
  );
  expect(
    MifengStudentsSchema.safeParse({
      supported: true,
      revision: 'synthetic-empty',
      items: [],
      selectedId: null,
    }).success,
  ).toBe(true);
  for (const patch of [
    { token: 'synthetic-secret' },
    { selectedId: 'synthetic-missing' },
    { selectedId: null },
    { items: [choices.items[0], choices.items[0]] },
    { items: [{ ...choices.items[0], roleId: 'synthetic-raw' }] },
    { items: [{ ...choices.items[0], current: false }] },
  ])
    expect(
      MifengStudentsSchema.safeParse({ ...choices, ...patch }).success,
    ).toBe(false);
  const selection = { id: 'synthetic-a', revision: 'synthetic-revision' };
  expect(MifengSelectStudentSchema.safeParse(selection).success).toBe(true);
  for (const patch of [
    { source: { childId: 'synthetic-source' } },
    { token: 'synthetic-secret' },
    { roleId: 'synthetic-raw' },
    { url: 'https://example.invalid' },
  ])
    expect(
      MifengSelectStudentSchema.safeParse({ ...selection, ...patch }).success,
    ).toBe(false);
});

it('列表摘要无需编造模板约束，只读详情明确标记且不能当作提交模板', () => {
  expect(MifengTaskSummarySchema.safeParse(summary).success).toBe(true);
  expect(
    MifengTaskPageSchema.safeParse({ items: [summary], nextCursor: null })
      .success,
  ).toBe(true);
  const detail = { ...summary, readOnly: true, description: '合成任务说明' };
  expect(MifengReadonlyTaskSchema.safeParse(detail).success).toBe(true);
  expect(MifengTaskDetailSchema.safeParse(detail).success).toBe(true);
  expect(MifengTaskSchema.safeParse(detail).success).toBe(false);
  for (const patch of [
    { token: 'synthetic-secret' },
    { description: 'x'.repeat(4001) },
    { readOnly: false },
    { questions: [] },
    { date: '2026-02-30' },
  ])
    expect(
      MifengTaskDetailSchema.safeParse({ ...detail, ...patch }).success,
    ).toBe(false);
  expect(
    MifengTaskSummarySchema.safeParse({ ...summary, version: 'invented' })
      .success,
  ).toBe(false);
});

it('智慧作业作为独立类型提供摘要和明确只读详情', () => {
  const smart = { ...summary, kind: 'smart' };
  const detail = { ...smart, readOnly: true, description: '合成智慧作业说明' };
  expect(MifengTaskSummarySchema.safeParse(smart).success).toBe(true);
  expect(
    MifengTaskPageSchema.safeParse({ items: [smart], nextCursor: null })
      .success,
  ).toBe(true);
  expect(MifengReadonlyTaskSchema.safeParse(detail).success).toBe(true);
  expect(MifengTaskDetailSchema.safeParse(detail).success).toBe(true);
  expect(
    MifengTaskDetailSchema.safeParse({ ...detail, readOnly: false }).success,
  ).toBe(false);
});

it('智慧作业补齐题目和可写状态仍不能成为完整任务或提交快照', () => {
  const complete = {
    ...summary,
    kind: 'homework',
    state: 'open',
    version: 'synthetic-v1',
    expiresAt: 2000000000000,
    questions: [
      {
        id: 'synthetic-q',
        label: '合成题',
        kind: 'image',
        required: true,
        maxFiles: 1,
        maxBytes: 1000,
        mimeTypes: ['image/png'],
      },
    ],
  };
  expect(MifengTaskSchema.safeParse(complete).success).toBe(true);
  const smart = { ...complete, kind: 'smart' };
  expect(MifengTaskSchema.safeParse(smart).success).toBe(false);
  expect(MifengTaskDetailSchema.safeParse(smart).success).toBe(false);
  expect(
    MifengTaskPageSchema.safeParse({ items: [smart], nextCursor: null })
      .success,
  ).toBe(false);
  const snapshot = {
    source: {
      childId: 'synthetic-child',
      sessionId: 'synthetic-session',
      id: 'synthetic-homework',
      date: '2026-11-04',
    },
    sourceChild: '合成孩子',
    account: '合成账号',
    student: '合成学生',
    task: complete,
    bindings: [{ questionId: 'synthetic-q', indexes: [0] }],
  };
  expect(MifengSummarySchema.safeParse(snapshot).success).toBe(true);
  expect(
    MifengSummarySchema.safeParse({ ...snapshot, task: smart }).success,
  ).toBe(false);
});

it('公共任务契约拒绝未知字段、重复题目、非图片录音 MIME 与虚假日期', () => {
  const task = {
    id: 'synthetic-task',
    kind: 'clock',
    date: '2026-11-03',
    version: 'v1',
    studentId: 'synthetic-student',
    title: '合成任务',
    classLabel: '合成班级',
    state: 'open',
    expiresAt: 2000000000000,
    questions: [
      {
        id: 'synthetic-q',
        label: '合成题',
        kind: 'image',
        required: true,
        maxFiles: 2,
        maxBytes: 1000,
        mimeTypes: ['image/png'],
      },
    ],
  };
  expect(MifengTaskSchema.safeParse(task).success).toBe(true);
  for (const patch of [
    { token: 'synthetic-secret' },
    { date: '2026-02-30' },
    { questions: [] },
    { questions: [...task.questions, ...task.questions] },
    { questions: [{ ...task.questions[0], mimeTypes: ['image/svg+xml'] }] },
    { questions: [{ ...task.questions[0], mimeTypes: ['audio/mpeg'] }] },
  ])
    expect(MifengTaskSchema.safeParse({ ...task, ...patch }).success).toBe(
      false,
    );
  expect(
    MifengTaskSchema.safeParse({ ...task, state: 'unsupported', questions: [] })
      .success,
  ).toBe(true);
  expect(
    MifengConnectionSchema.safeParse({
      status: 'disconnected',
      writesEnabled: true,
    }).success,
  ).toBe(false);
});

it('浏览器只能提交来源引用与映射，不能提交上传地址、附件引用或重复映射', () => {
  const input = {
    source: {
      childId: 'synthetic-child',
      sessionId: 'synthetic-session',
      id: 'synthetic-homework',
      date: '2026-11-03',
    },
    taskId: 'synthetic-task',
    bindings: [{ questionId: 'synthetic-q', indexes: [0] }],
  };
  expect(MifengPreviewRequestSchema.safeParse(input).success).toBe(true);
  for (const patch of [
    { uploadUrl: 'https://example.invalid' },
    { bindings: [...input.bindings, ...input.bindings] },
    { bindings: [{ ...input.bindings[0], indexes: [0, 0] }] },
    { source: { ...input.source, url: 'https://example.invalid' } },
  ])
    expect(
      MifengPreviewRequestSchema.safeParse({ ...input, ...patch }).success,
    ).toBe(false);
});
