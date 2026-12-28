import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app';
import { ReadonlyTalAdapter } from '@xueersi/tal-adapter';
import type { MifengTransport } from './mifeng-connector';
import type { MediaReader } from './homework-media';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMifengConnector } from './mifeng-connector';
import { openDraftStore } from '@xueersi/db';
import { mifengSlot } from './mifeng';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function fixture(writes = true, databasePath?: string) {
  const attachments = [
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
  ];
  const source = new ReadonlyTalAdapter({
    pairingKey: 'synthetic-key',
    transport: async () => ({
      mode: 'real',
      items: [
        {
          id: 'synthetic-homework',
          subject: 'math',
          content: '合成作答',
          date: '2026-11-03',
          status: 'completed',
        },
      ],
    }),
    report: async () => ({ attachments }),
  });
  source.accept('synthetic-key', {
    token: 'synthetic-source-token',
    studentId: 'synthetic-student',
    sn: 'synthetic-device',
    deviceCode: 'synthetic-model',
  });
  await source.listHomework({
    childId: (source.connection() as { child: { value: string } }).child.value,
    date: '2026-11-03',
  });
  const connection = source.connection();
  if (connection.status !== 'connected') throw Error();
  const context = {
    sessionId: 'synthetic-target-session',
    sourceChildId: connection.child.value,
    accountId: 'synthetic-account',
    accountLabel: '合成家长',
    studentId: 'synthetic-target-student',
    studentLabel: '合成学生',
    mode: 'synthetic' as const,
  };
  const task = {
    id: 'synthetic-task',
    kind: 'clock' as const,
    date: '2026-11-03',
    version: 'synthetic-v1',
    studentId: context.studentId,
    title: '合成图片与录音任务',
    classLabel: '合成班级',
    state: 'open' as const,
    expiresAt: Date.now() + 3600000,
    questions: [
      {
        id: 'synthetic-image-question',
        label: '图片题',
        kind: 'image' as const,
        required: true,
        maxFiles: 3,
        maxBytes: 16777216,
        mimeTypes: ['image/png'],
      },
      {
        id: 'synthetic-audio-question',
        label: '录音题',
        kind: 'audio' as const,
        required: true,
        maxFiles: 2,
        maxBytes: 16777216,
        mimeTypes: ['audio/mpeg'],
      },
    ],
  };
  const upload = vi.fn<MifengTransport['upload']>(async () => ({
    ref: 'synthetic-upload-ref',
  }));
  const submit = vi.fn<MifengTransport['submit']>(async () => 'accepted');
  const verify = vi.fn<MifengTransport['verify']>(async () => true);
  const target: MifengTransport = {
    connection: () => context,
    listTasks: async () => ({ items: [task], nextCursor: null }),
    task: async () => task,
    upload,
    submit,
    verify,
  };
  const reader = vi.fn<MediaReader>(async (_url, kind) =>
    kind === 'image'
      ? {
          kind,
          mimeType: 'image/png' as const,
          byteLength: 8,
          data: 'iVBORw0KGgo=',
        }
      : { kind, mimeType: 'audio/mpeg' as const, byteLength: 3, data: 'SUQz' },
  );
  const app = await buildApp({
    adapter: source,
    mifeng: target,
    mifengWritesEnabled: writes,
    mediaReader: reader,
    databasePath,
  });
  apps.push(app);
  const headers = { host: 'localhost', 'x-local-request': '1' };
  const payload = {
    source: {
      childId: connection.child.value,
      sessionId: connection.sessionId,
      id: 'synthetic-homework',
      date: '2026-11-03',
    },
    taskId: task.id,
    bindings: [
      { questionId: task.questions[0].id, indexes: [0] },
      { questionId: task.questions[1].id, indexes: [1] },
    ],
  };
  const preview = () =>
    app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/preview',
      headers,
      payload,
    });
  const ticket = async () => {
    const p = await preview();
    expect(p.statusCode).toBe(200);
    return p.json();
  };
  const confirm = (p: { ticketId: string; secret: string }, patch = {}) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/confirm',
      headers,
      payload: {
        ticketId: p.ticketId,
        secret: p.secret,
        confirmed: true,
        ...patch,
      },
    });
  return {
    app,
    source,
    attachments,
    context,
    task,
    target,
    upload,
    submit,
    verify,
    reader,
    headers,
    payload,
    preview,
    ticket,
    confirm,
  };
}

function selectable(f: Awaited<ReturnType<typeof fixture>>) {
  let current: typeof f.context | undefined;
  let selectedId: string | null = null;
  let generation = 0;
  const items = [
    { id: 'synthetic-choice-a', label: '合成同名学生', classLabel: '合成一班' },
    { id: 'synthetic-choice-b', label: '合成同名学生', classLabel: '合成二班' },
  ];
  const students = vi.fn<NonNullable<MifengTransport['students']>>(
    async () => ({
      supported: true,
      revision: `synthetic-revision-${generation}`,
      selectedId,
      items: items.map((item) => ({
        ...item,
        current: item.id === selectedId,
      })),
    }),
  );
  const selectStudent = vi.fn<NonNullable<MifengTransport['selectStudent']>>(
    async (input) => {
      selectedId = input.studentRef;
      current = {
        ...f.context,
        sessionId: `synthetic-selected-${++generation}`,
        sourceChildId: input.source.childId,
        studentId: selectedId,
      };
      return current;
    },
  );
  f.target.connection = () => {
    if (!current) throw Error('synthetic-unbound');
    return current;
  };
  f.target.students = students;
  f.target.selectStudent = selectStudent;
  f.target.task = async () => ({ ...f.task, studentId: current!.studentId });
  f.target.listTasks = async () => ({
    items: [{ ...f.task, studentId: current!.studentId }],
    nextCursor: null,
  });
  const choices = () =>
    f.app.inject({ url: '/api/v1/mifeng/students', headers: f.headers });
  const choose = (
    id = items[0].id,
    revision = `synthetic-revision-${generation}`,
    patch = {},
  ) =>
    f.app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/students/select',
      headers: f.headers,
      payload: { id, revision, ...patch },
    });
  return { students, selectStudent, choices, choose, items };
}

describe('蜜蜂家校学生身份选择（仅合成数据）', () => {
  it('私有模块选择能力必须成对，旧六方法模块仍可加载', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'synthetic-mifeng-selection-'));
    const methods =
      'connection(){return {}},async listTasks(){},async task(){},async upload(){},async submit(){},async verify(){}';
    try {
      const legacy = join(dir, 'legacy.mjs');
      writeFileSync(
        legacy,
        `export function createMifengTransport(){return {${methods}}}`,
      );
      expect(await loadMifengConnector(legacy)).toBeDefined();
      for (const [name, extra] of [
        ['students-only', ',async students(){}'],
        ['select-only', ',async selectStudent(){}'],
        ['invalid-pair', ',students:true,async selectStudent(){}'],
      ]) {
        const path = join(dir, `${name}.mjs`);
        writeFileSync(
          path,
          `export function createMifengTransport(){return {${methods}${extra}}}`,
        );
        await expect(loadMifengConnector(path)).rejects.toThrow(
          '蜜蜂家校私有连接加载失败',
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('旧模块不支持选择时保持原连接，未配置时不伪造学生身份', async () => {
    const f = await fixture();
    const result = await f.app.inject({
      url: '/api/v1/mifeng/students',
      headers: f.headers,
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ supported: false });
    const status = await f.app.inject({
      url: '/api/v1/mifeng/connection',
      headers: f.headers,
    });
    expect(status.json().status).toBe('connected');
  });
  it('初始无目标绑定也能列出同名学生，选中后才关联，运输只收到可信来源引用', async () => {
    const f = await fixture(false),
      s = selectable(f);
    const initial = await f.app.inject({
      url: '/api/v1/mifeng/connection',
      headers: f.headers,
    });
    expect(initial.json().status).toBe('disconnected');
    const list = await s.choices();
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      supported: true,
      selectedId: null,
      items: s.items.map((item) => ({ ...item, current: false })),
    });
    const selected = await s.choose();
    expect(selected.statusCode).toBe(200);
    expect(selected.json()).toMatchObject({
      status: 'connected',
      writesEnabled: false,
      context: {
        studentId: s.items[0].id,
        sourceChildId: f.payload.source.childId,
      },
    });
    const source = f.source.connection();
    if (source.status !== 'connected') throw Error();
    expect(s.selectStudent.mock.calls[0]?.[0]).toMatchObject({
      source: {
        sessionId: source.sessionId,
        childId: source.child.value,
        deviceId: source.device.value,
      },
    });
    expect(
      Object.keys(s.selectStudent.mock.calls[0]![0].source).sort(),
    ).toEqual(['childId', 'deviceId', 'sessionId']);
    expect(JSON.stringify(s.selectStudent.mock.calls)).not.toContain(
      'synthetic-source-token',
    );
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('拒绝伪造引用、过期版本和额外字段，不能回退旧上下文', async () => {
    for (const input of [
      { id: 'synthetic-not-owned', revision: 'synthetic-revision-1' },
      { id: 'synthetic-choice-b', revision: 'synthetic-old-revision' },
      {
        id: 'synthetic-choice-b',
        revision: 'synthetic-revision-1',
        token: 'synthetic-secret',
      },
    ]) {
      const f = await fixture(),
        s = selectable(f);
      await s.choices();
      expect((await s.choose()).statusCode).toBe(200);
      await s.choices();
      const result = await f.app.inject({
        method: 'POST',
        url: '/api/v1/mifeng/students/select',
        headers: f.headers,
        payload: input,
      });
      expect(result.statusCode).not.toBe(200);
      expect(s.selectStudent).toHaveBeenCalledTimes(1);
      const status = await f.app.inject({
        url: '/api/v1/mifeng/connection',
        headers: f.headers,
      });
      expect(status.json().status).toBe('disconnected');
    }
  });
  it('源重新登录即使孩子未变也失效，直到重新列出并选择', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    await s.choose();
    f.source.accept(f.source.issuePairing(), {
      token: 'synthetic-next-token',
      studentId: 'synthetic-student',
      sn: 'synthetic-device',
      deviceCode: 'synthetic-model',
    });
    const status = await f.app.inject({
      url: '/api/v1/mifeng/connection',
      headers: f.headers,
    });
    expect(status.json().status).toBe('disconnected');
    const tasks = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(tasks.statusCode).not.toBe(200);
    await s.choices();
    expect((await s.choose(s.items[1].id)).statusCode).toBe(200);
  });
  it('角色切换失败清除旧预览，错误不暴露私有内容，恢复需重新选择', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    await s.choose();
    const ticket = await f.ticket();
    await s.choices();
    s.selectStudent.mockRejectedValueOnce(Error('synthetic-private-upstream'));
    const result = await s.choose(s.items[1].id);
    expect(result.statusCode).not.toBe(200);
    expect(result.body).not.toContain('synthetic-private-upstream');
    expect((await f.confirm(ticket)).statusCode).not.toBe(200);
    expect(
      (
        await f.app.inject({
          url: '/api/v1/mifeng/connection',
          headers: f.headers,
        })
      ).json().status,
    ).toBe('disconnected');
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
  });
  it.each(['list', 'detail', 'preview'] as const)(
    '开始切换取消旧%s，在途结果不能进入新会话',
    async (kind) => {
      const f = await fixture(),
        s = selectable(f);
      await s.choices();
      await s.choose();
      await s.choices();
      let resolve!: (value: unknown) => void;
      let started!: () => void;
      const ready = new Promise<void>((r) => {
        started = r;
      });
      const held = new Promise<unknown>((r) => {
        resolve = r;
      });
      if (kind === 'list')
        f.target.listTasks = async () => {
          started();
          return held;
        };
      else
        f.target.task = async () => {
          started();
          return held;
        };
      const old =
        kind === 'preview'
          ? f.preview()
          : f.app.inject({
              url:
                kind === 'list'
                  ? '/api/v1/mifeng/tasks'
                  : `/api/v1/mifeng/task?taskId=${f.task.id}`,
              headers: f.headers,
            });
      const pending = Promise.resolve(old);
      await ready;
      const next = await s.choose(s.items[1].id);
      expect(next.statusCode).toBe(200);
      resolve(
        kind === 'list'
          ? {
              items: [{ ...f.task, studentId: s.items[0].id }],
              nextCursor: null,
            }
          : { ...f.task, studentId: s.items[0].id },
      );
      expect((await pending).statusCode).not.toBe(200);
      expect(f.upload).not.toHaveBeenCalled();
    },
  );
  it('切回同一学生必须新会话，不能复用历史会话的票据或关联', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    const first = (await s.choose()).json().context;
    const ticket = await f.ticket();
    await s.choices();
    await s.choose(s.items[1].id);
    await s.choices();
    s.selectStudent.mockImplementationOnce(async () => {
      f.target.connection = () => first;
      return first;
    });
    expect((await s.choose()).statusCode).not.toBe(200);
    expect((await f.confirm(ticket)).statusCode).not.toBe(200);
    expect(
      (
        await f.app.inject({
          url: '/api/v1/mifeng/connection',
          headers: f.headers,
        })
      ).json().status,
    ).toBe('disconnected');
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('选择与提交互斥，正在切换时拒绝旧确认及并发选择', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    await s.choose();
    const ticket = await f.ticket();
    await s.choices();
    let release!: () => void, started!: () => void;
    const ready = new Promise<void>((r) => {
      started = r;
    });
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const original = s.selectStudent.getMockImplementation()!;
    s.selectStudent.mockImplementationOnce(async (input) => {
      started();
      await gate;
      return original(input);
    });
    const pending = Promise.resolve(s.choose(s.items[1].id));
    await ready;
    expect((await f.confirm(ticket)).statusCode).not.toBe(200);
    expect((await s.choose()).statusCode).not.toBe(200);
    release();
    expect((await pending).statusCode).toBe(200);
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('已经开始确认时拒绝身份切换，不中途更换目标', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    await s.choose();
    const ticket = await f.ticket();
    await s.choices();
    let release!: () => void, started!: () => void;
    const ready = new Promise<void>((r) => {
      started = r;
    });
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const original = f.reader.getMockImplementation()!;
    f.reader.mockImplementationOnce(async (...input) => {
      started();
      await gate;
      return original(...input);
    });
    const pending = Promise.resolve(f.confirm(ticket));
    await ready;
    expect((await s.choose(s.items[1].id)).statusCode).not.toBe(200);
    expect(s.selectStudent).toHaveBeenCalledTimes(1);
    release();
    expect((await pending).json().status).toBe('verified');
  });
  it('切换完成前来源会话改变时拒绝结果，后续旧连接不能重新可用', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    await s.choose();
    await s.choices();
    let release!: () => void, started!: () => void;
    const ready = new Promise<void>((r) => {
      started = r;
    });
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const original = s.selectStudent.getMockImplementation()!;
    s.selectStudent.mockImplementationOnce(async (input) => {
      started();
      await gate;
      return original(input);
    });
    const pending = Promise.resolve(s.choose(s.items[1].id));
    await ready;
    f.source.accept(f.source.issuePairing(), {
      token: 'synthetic-next-token',
      studentId: 'synthetic-student',
      sn: 'synthetic-device',
      deviceCode: 'synthetic-model',
    });
    release();
    expect((await pending).statusCode).not.toBe(200);
    expect(
      (
        await f.app.inject({
          url: '/api/v1/mifeng/connection',
          headers: f.headers,
        })
      ).json().status,
    ).toBe('disconnected');
    expect(
      (await f.app.inject({ url: '/api/v1/mifeng/tasks', headers: f.headers }))
        .statusCode,
    ).not.toBe(200);
  });
  it('学生列表回读异常立即断开，不能恢复旧任务上下文', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    await s.choose();
    const original = f.target.connection;
    s.students.mockRejectedValueOnce(Error('synthetic-private-role-error'));
    const list = await s.choices();
    expect(list.statusCode).not.toBe(200);
    expect(list.body).not.toContain('synthetic-private-role-error');
    f.target.connection = original;
    expect(
      (
        await f.app.inject({
          url: '/api/v1/mifeng/connection',
          headers: f.headers,
        })
      ).json().status,
    ).toBe('disconnected');
  });
  it('初始未绑定时并发刷新连接不会取消正在获取的学生列表', async () => {
    const f = await fixture(),
      s = selectable(f);
    let release!: () => void, started!: () => void;
    const ready = new Promise<void>((r) => {
      started = r;
    });
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const original = s.students.getMockImplementation()!;
    s.students.mockImplementationOnce(async (input) => {
      started();
      await gate;
      return original(input);
    });
    const pending = Promise.resolve(s.choices());
    await ready;
    expect(
      (
        await f.app.inject({
          url: '/api/v1/mifeng/connection',
          headers: f.headers,
        })
      ).json().status,
    ).toBe('disconnected');
    release();
    expect((await pending).statusCode).toBe(200);
  });
  it.each([false, true])(
    '较旧学生列表响应不能覆盖或失效较新选择列表（源变化：%s）',
    async (sourceChanged) => {
      const f = await fixture(false),
        s = selectable(f);
      let release!: () => void, started!: () => void;
      const ready = new Promise<void>((r) => {
        started = r;
      });
      const gate = new Promise<void>((r) => {
        release = r;
      });
      const choices = (revision: string) => ({
        supported: true,
        revision,
        selectedId: null,
        items: s.items.map((item) => ({ ...item, current: false })),
      });
      s.students.mockImplementationOnce(async () => {
        started();
        await gate;
        return choices('synthetic-old-list');
      });
      const old = Promise.resolve(s.choices());
      await ready;
      if (sourceChanged)
        f.source.accept(f.source.issuePairing(), {
          token: 'synthetic-next-token',
          studentId: 'synthetic-student',
          sn: 'synthetic-device',
          deviceCode: 'synthetic-model',
        });
      s.students.mockResolvedValueOnce(choices('synthetic-new-list'));
      expect((await s.choices()).statusCode).toBe(200);
      release();
      expect((await old).statusCode).not.toBe(200);
      expect(
        (await s.choose(s.items[0].id, 'synthetic-new-list')).statusCode,
      ).toBe(200);
    },
  );
  it('旧浏览器标签的列表与详情会话不符时拒绝，切回同一学生也不能复用旧会话', async () => {
    const f = await fixture(false),
      s = selectable(f);
    await s.choices();
    const first = (await s.choose()).json().context;
    const endpoints = [
      '/api/v1/mifeng/tasks',
      `/api/v1/mifeng/task?taskId=${f.task.id}`,
      '/api/v1/mifeng/records',
    ];
    for (const student of [s.items[1].id, s.items[0].id]) {
      await s.choices();
      const current = (await s.choose(student)).json().context;
      expect(current.sessionId).not.toBe(first.sessionId);
      for (const url of endpoints) {
        const stale = await f.app.inject({
          url,
          headers: { ...f.headers, 'x-mifeng-session-id': first.sessionId },
        });
        expect(stale.statusCode).not.toBe(200);
        expect(stale.json()).toEqual({
          error: { code: 'MIFENG_CONTEXT_CHANGED' },
        });
        const valid = await f.app.inject({
          url,
          headers: { ...f.headers, 'x-mifeng-session-id': current.sessionId },
        });
        expect(valid.statusCode).toBe(200);
        const legacy = await f.app.inject({ url, headers: f.headers });
        expect(legacy.statusCode).toBe(200);
      }
      expect(
        (
          await f.app.inject({
            url: '/api/v1/mifeng/connection',
            headers: f.headers,
          })
        ).json().context.sessionId,
      ).toBe(current.sessionId);
    }
  });
  it('旧标签不能为新身份创建预览，旧确认头不能消费当前身份合法票据', async () => {
    const f = await fixture(),
      s = selectable(f);
    await s.choices();
    const first = (await s.choose()).json().context;
    await s.choices();
    const current = (await s.choose(s.items[1].id)).json().context;
    const oldHeaders = { ...f.headers, 'x-mifeng-session-id': first.sessionId };
    const currentHeaders = {
      ...f.headers,
      'x-mifeng-session-id': current.sessionId,
    };
    const stalePreview = await f.app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/preview',
      headers: oldHeaders,
      payload: f.payload,
    });
    expect(stalePreview.statusCode).not.toBe(200);
    expect(stalePreview.json().error.code).toBe('MIFENG_CONTEXT_CHANGED');
    const preview = await f.app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/preview',
      headers: currentHeaders,
      payload: f.payload,
    });
    expect(preview.statusCode).toBe(200);
    const { ticketId, secret } = preview.json();
    const payload = { ticketId, secret, confirmed: true };
    const staleConfirm = await f.app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/confirm',
      headers: oldHeaders,
      payload,
    });
    expect(staleConfirm.statusCode).not.toBe(200);
    expect(staleConfirm.json().error.code).toBe('MIFENG_CONTEXT_CHANGED');
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    const validConfirm = await f.app.inject({
      method: 'POST',
      url: '/api/v1/mifeng/confirm',
      headers: currentHeaders,
      payload,
    });
    expect(validConfirm.json().status).toBe('verified');
  });
});

describe('蜜蜂家校作答提交（仅合成数据）', () => {
  const readonlySummary = (f: Awaited<ReturnType<typeof fixture>>) => ({
    id: f.task.id,
    kind: f.task.kind,
    date: f.task.date,
    studentId: f.task.studentId,
    title: f.task.title,
    classLabel: f.task.classLabel,
    state: 'unverified',
  });
  it('智慧摘要与只读详情可读取，误开写入和旧合法票据也不能触发媒体或提交', async () => {
    const f = await fixture(true);
    const ticket = await f.ticket();
    const summary = { ...readonlySummary(f), kind: 'smart' };
    const detail = {
      ...summary,
      readOnly: true,
      description: '合成智慧作业只读说明',
    };
    f.target.listTasks = async () => ({ items: [summary], nextCursor: null });
    f.target.task = async () => detail;
    const list = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ items: [summary], nextCursor: null });
    const result = await f.app.inject({
      url: `/api/v1/mifeng/task?taskId=${summary.id}`,
      headers: f.headers,
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual(detail);
    for (const response of [await f.preview(), await f.confirm(ticket)]) {
      expect(response.statusCode).not.toBe(200);
      expect(response.json().error.code).toBe('MIFENG_TEMPLATE_UNVERIFIED');
    }
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.verify).not.toHaveBeenCalled();
  });
  it('智慧类型伪造完整模板时契约拒绝，不能借写开关生成预览', async () => {
    const f = await fixture(true);
    const forged = { ...f.task, kind: 'smart' };
    f.target.listTasks = async () => ({ items: [forged], nextCursor: null });
    f.target.task = async () => forged;
    const responses = [
      await f.app.inject({
        url: '/api/v1/mifeng/tasks',
        headers: f.headers,
      }),
      await f.app.inject({
        url: `/api/v1/mifeng/task?taskId=${f.task.id}`,
        headers: f.headers,
      }),
      await f.preview(),
    ];
    for (const response of responses) {
      expect(response.statusCode).not.toBe(200);
      expect(response.json().error.code).toBe('MIFENG_UNAVAILABLE');
    }
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('任务列表隐藏已提交项，保留未知、结束及不支持的任务', async () => {
    const f = await fixture(false);
    const unverified = readonlySummary(f);
    f.target.listTasks = async () => ({
      items: [
        { ...f.task, id: 'synthetic-submitted', state: 'submitted' },
        { ...f.task, id: 'synthetic-closed', state: 'closed' },
        { ...f.task, id: 'synthetic-unsupported', state: 'unsupported' },
        { ...unverified, id: 'synthetic-unverified' },
        f.task,
      ],
      nextCursor: null,
    });
    const result = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(result.statusCode).toBe(200);
    expect(
      result.json().items.map((item: { state: string }) => item.state),
    ).toEqual(['closed', 'unsupported', 'unverified', 'open']);
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('过滤后空页在同一会话跳过，返回下一非空页及其后续游标', async () => {
    const f = await fixture(false);
    const list = vi.fn<MifengTransport['listTasks']>(async ({ cursor }) => {
      if (cursor === 'synthetic-third')
        return { items: [f.task], nextCursor: 'synthetic-following' };
      if (cursor === 'synthetic-second')
        return {
          items: [
            { ...f.task, id: 'synthetic-done-second', state: 'submitted' },
          ],
          nextCursor: 'synthetic-third',
        };
      if (cursor === 'synthetic-first')
        return { items: [], nextCursor: 'synthetic-second' };
      return {
        items: [{ ...f.task, id: 'synthetic-done-first', state: 'submitted' }],
        nextCursor: 'synthetic-first',
      };
    });
    f.target.listTasks = list;
    const result = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({
      items: [f.task],
      nextCursor: 'synthetic-following',
    });
    expect(list.mock.calls.map(([input]) => input.cursor)).toEqual([
      undefined,
      'synthetic-first',
      'synthetic-second',
      'synthetic-third',
    ]);
    expect(new Set(list.mock.calls.map(([input]) => input.signal)).size).toBe(
      1,
    );
    expect(
      list.mock.calls.every(
        ([input]) => input.context.sessionId === f.context.sessionId,
      ),
    ).toBe(true);
  });
  it('所有任务已提交且没有后页时返回空的未提交列表', async () => {
    const f = await fixture(false);
    f.target.listTasks = async () => ({
      items: [{ ...f.task, state: 'submitted' }],
      nextCursor: null,
    });
    const result = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ items: [], nextCursor: null });
  });
  it.each(['self', 'cycle', 'limit'] as const)(
    '跳过已提交页时拒绝%s游标异常',
    async (kind) => {
      const f = await fixture(false);
      let count = 0;
      const list = vi.fn<MifengTransport['listTasks']>(async () => {
        count++;
        return {
          items: [
            { ...f.task, id: `synthetic-done-${count}`, state: 'submitted' },
          ],
          nextCursor:
            kind === 'self'
              ? 'synthetic-initial'
              : kind === 'cycle' && count === 3
                ? 'synthetic-cursor-1'
                : `synthetic-cursor-${count}`,
        };
      });
      f.target.listTasks = list;
      const result = await f.app.inject({
        url:
          '/api/v1/mifeng/tasks' +
          (kind === 'self' ? '?cursor=synthetic-initial' : ''),
        headers: f.headers,
      });
      expect(result.statusCode).not.toBe(200);
      expect(result.json().error.code).toBe('MIFENG_TASK_UNAVAILABLE');
      expect(list).toHaveBeenCalledTimes(
        kind === 'self' ? 1 : kind === 'cycle' ? 3 : 10,
      );
    },
  );
  it.each(['student', 'duplicate'] as const)(
    '已提交项仍须先通过%s校验',
    async (kind) => {
      const f = await fixture(false);
      const submitted = { ...f.task, state: 'submitted' };
      f.target.listTasks = async () => ({
        items:
          kind === 'student'
            ? [{ ...submitted, studentId: 'synthetic-other-student' }]
            : [submitted, submitted],
        nextCursor: null,
      });
      const result = await f.app.inject({
        url: '/api/v1/mifeng/tasks',
        headers: f.headers,
      });
      expect(result.json().error.code).toBe('MIFENG_TASK_UNAVAILABLE');
    },
  );
  it('跳过的已提交页与后页重复任务引用仍拒绝', async () => {
    const f = await fixture(false);
    f.target.listTasks = async ({ cursor }) => ({
      items: [{ ...f.task, state: cursor ? 'open' : 'submitted' }],
      nextCursor: cursor ? null : 'synthetic-next',
    });
    const result = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(result.json().error.code).toBe('MIFENG_TASK_UNAVAILABLE');
  });
  it('跳过已提交页期间身份改变不返回后页数据', async () => {
    const f = await fixture(false);
    const list = vi.fn<MifengTransport['listTasks']>(async ({ cursor }) => {
      if (cursor) {
        f.context.sessionId = 'synthetic-changed-target-session';
        return { items: [f.task], nextCursor: null };
      }
      return {
        items: [{ ...f.task, id: 'synthetic-done', state: 'submitted' }],
        nextCursor: 'synthetic-next',
      };
    });
    f.target.listTasks = list;
    const result = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(result.json().error.code).toBe('MIFENG_CONTEXT_CHANGED');
    expect(result.body).not.toContain(f.task.title);
    expect(list).toHaveBeenCalledTimes(2);
  });
  it('真实模式的合成只读上下文支持摘要分页、详情，未确认模板拒绝预览', async () => {
    const f = await fixture(true);
    Object.defineProperty(f.target, 'readOnly', { value: true });
    f.target.connection = () => ({ ...f.context, mode: 'real' });
    const summary = readonlySummary(f);
    const detail = { ...summary, readOnly: true, description: '合成详情说明' };
    const list = vi.fn<MifengTransport['listTasks']>(async ({ cursor }) => ({
      items: cursor ? [summary] : [],
      nextCursor: cursor ? null : 'synthetic-page-2',
    }));
    f.target.listTasks = list;
    f.target.task = async () => detail;
    const status = await f.app.inject({
      url: '/api/v1/mifeng/connection',
      headers: f.headers,
    });
    expect(status.json()).toMatchObject({
      status: 'connected',
      writesEnabled: false,
      context: { mode: 'real' },
    });
    const first = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ items: [summary], nextCursor: null });
    const next = await f.app.inject({
      url: '/api/v1/mifeng/tasks?cursor=synthetic-page-2',
      headers: f.headers,
    });
    expect(next.statusCode).toBe(200);
    expect(next.json()).toEqual({ items: [summary], nextCursor: null });
    expect(list.mock.calls[1][0].cursor).toBe('synthetic-page-2');
    const result = await f.app.inject({
      url: `/api/v1/mifeng/task?taskId=${summary.id}`,
      headers: f.headers,
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual(detail);
    const preview = await f.preview();
    expect(preview.statusCode).not.toBe(200);
    expect(preview.json().error.code).toBe('MIFENG_TEMPLATE_UNVERIFIED');
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('只读运输误开写入时，合法预览票据仍在媒体读取和目标写入前被拒绝', async () => {
    const f = await fixture(true);
    f.target.connection = () => ({ ...f.context, mode: 'real' });
    const p = await f.ticket();
    Object.defineProperty(f.target, 'readOnly', { value: true });
    const r = await f.confirm(p);
    expect(r.statusCode).not.toBe(200);
    expect(r.json().error.code).toBe('MIFENG_WRITES_DISABLED');
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
    expect(f.verify).not.toHaveBeenCalled();
  });
  it('只读摘要和详情保留归属、唯一引用及读取中身份稳定性检查', async () => {
    const f = await fixture(false);
    const summary = readonlySummary(f);
    f.target.listTasks = async () => ({ items: [summary], nextCursor: null });
    expect(
      (await f.app.inject({ url: '/api/v1/mifeng/tasks', headers: f.headers }))
        .statusCode,
    ).toBe(200);
    for (const items of [
      [{ ...summary, studentId: 'synthetic-other' }],
      [summary, summary],
    ]) {
      f.target.listTasks = async () => ({ items, nextCursor: null });
      const r = await f.app.inject({
        url: '/api/v1/mifeng/tasks',
        headers: f.headers,
      });
      expect(r.json().error.code).toBe('MIFENG_TASK_UNAVAILABLE');
    }
    const detail = { ...summary, readOnly: true };
    f.target.task = async () => detail;
    const url = `/api/v1/mifeng/task?taskId=${summary.id}`;
    expect((await f.app.inject({ url, headers: f.headers })).statusCode).toBe(
      200,
    );
    for (const patch of [
      { id: 'synthetic-other-task' },
      { studentId: 'synthetic-other' },
    ]) {
      f.target.task = async () => ({ ...detail, ...patch });
      expect(
        (await f.app.inject({ url, headers: f.headers })).json().error.code,
      ).toBe('MIFENG_TASK_UNAVAILABLE');
    }
    f.target.task = async () => {
      f.context.sessionId = 'synthetic-changed';
      return detail;
    };
    expect(
      (await f.app.inject({ url, headers: f.headers })).json().error.code,
    ).toBe('MIFENG_CONTEXT_CHANGED');
    f.target.listTasks = async () => {
      f.context.sessionId = 'synthetic-changed-again';
      return { items: [summary], nextCursor: null };
    };
    expect(
      (
        await f.app.inject({ url: '/api/v1/mifeng/tasks', headers: f.headers })
      ).json().error.code,
    ).toBe('MIFENG_CONTEXT_CHANGED');
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('只读查询期间认证失效不返回旧数据，并显示未连接', async () => {
    const f = await fixture(false);
    Object.defineProperty(f.target, 'readOnly', { value: true });
    let valid = true;
    f.target.connection = () => (valid ? { ...f.context, mode: 'real' } : null);
    const summary = readonlySummary(f);
    f.target.listTasks = async () => {
      valid = false;
      return { items: [summary], nextCursor: null };
    };
    const result = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(result.statusCode).not.toBe(200);
    expect(result.body).not.toContain(summary.title);
    const status = await f.app.inject({
      url: '/api/v1/mifeng/connection',
      headers: f.headers,
    });
    expect(status.json()).toEqual({
      status: 'disconnected',
      writesEnabled: false,
    });
    valid = true;
    f.target.task = async () => {
      valid = false;
      return { ...summary, readOnly: true, description: '合成私密说明' };
    };
    const detail = await f.app.inject({
      url: `/api/v1/mifeng/task?taskId=${summary.id}`,
      headers: f.headers,
    });
    expect(detail.statusCode).not.toBe(200);
    expect(detail.body).not.toContain('合成私密说明');
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('未配置独立连接时保持未连接，不加载默认真实模块', async () => {
    expect(await loadMifengConnector()).toBeUndefined();
    for (const path of [
      'https://example.invalid/module.js',
      './relative.js',
      '/synthetic-missing-module.js',
    ])
      await expect(loadMifengConnector(path)).rejects.toThrow(
        '蜜蜂家校私有连接加载失败',
      );
    const app = await buildApp();
    apps.push(app);
    expect(
      (
        await app.inject({
          url: '/api/v1/mifeng/connection',
          headers: { host: 'localhost' },
        })
      ).json(),
    ).toEqual({ status: 'disconnected', writesEnabled: false });
  });
  it('任务选择与预览只读；明确确认后图片录音按题目上传、提交并核对', async () => {
    const f = await fixture();
    const list = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(list.statusCode).toBe(200);
    const p = await f.preview();
    expect(p.statusCode).toBe(200);
    expect(f.reader).not.toHaveBeenCalled();
    expect(f.upload).not.toHaveBeenCalled();
    expect(p.body).not.toContain('synthetic-source-token');
    expect(p.body).not.toContain('https://');
    const result = await f.confirm(p.json());
    expect(result.statusCode).toBe(200);
    expect(result.json().status).toBe('verified');
    expect(f.upload).toHaveBeenCalledTimes(2);
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.submit.mock.calls[0]?.[0]).toMatchObject({
      answers: [
        { questionId: f.task.questions[0].id, refs: ['synthetic-upload-ref'] },
        { questionId: f.task.questions[1].id, refs: ['synthetic-upload-ref'] },
      ],
    });
    expect(JSON.stringify(f.upload.mock.calls)).not.toContain(
      'synthetic-source-token',
    );
    expect(JSON.stringify(f.upload.mock.calls)).not.toContain('https://');
  });
  it('默认禁写，即使运输已配置也不能上传', async () => {
    const f = await fixture(false);
    const p = await f.preview();
    expect(p.statusCode).toBe(200);
    expect((await f.confirm(p.json())).statusCode).not.toBe(200);
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('漏填、类型不符、重复附件、任意URL和其他孩子在预览阶段被拒绝', async () => {
    const f = await fixture();
    for (const patch of [
      { bindings: [f.payload.bindings[0]] },
      {
        bindings: [
          { ...f.payload.bindings[0], indexes: [1] },
          f.payload.bindings[1],
        ],
      },
      {
        bindings: [
          { ...f.payload.bindings[0], indexes: [0, 0] },
          f.payload.bindings[1],
        ],
      },
      { url: 'https://example.invalid' },
      { source: { ...f.payload.source, childId: 'synthetic-other-child' } },
    ])
      expect(
        (
          await f.app.inject({
            method: 'POST',
            url: '/api/v1/mifeng/preview',
            headers: f.headers,
            payload: { ...f.payload, ...patch },
          })
        ).statusCode,
      ).not.toBe(200);
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('拒绝跨站、缺少请求头和伪造确认；取消无写入', async () => {
    const f = await fixture();
    const p = await f.ticket();
    for (const headers of [
      { host: 'localhost' },
      { ...f.headers, origin: 'https://example.invalid' },
    ])
      expect(
        (
          await f.app.inject({
            method: 'POST',
            url: '/api/v1/mifeng/confirm',
            headers,
            payload: {
              ticketId: p.ticketId,
              secret: p.secret,
              confirmed: true,
            },
          })
        ).statusCode,
      ).toBe(403);
    expect((await f.confirm(p, { confirmed: false })).statusCode).not.toBe(200);
    await f.app.inject({
      method: 'DELETE',
      url: `/api/v1/mifeng/preview/${p.ticketId}`,
      headers: f.headers,
    });
    expect((await f.confirm(p)).statusCode).not.toBe(200);
    expect(f.upload).not.toHaveBeenCalled();
  });
  it.each(['template', 'report', 'source-session', 'target-session'])(
    '预览后%s变化拒绝旧票据',
    async (kind) => {
      const f = await fixture();
      const p = await f.ticket();
      if (kind === 'template') f.task.version = 'synthetic-v2';
      if (kind === 'report') f.attachments[0].url += '?synthetic-change=1';
      if (kind === 'source-session') f.source.disconnect();
      if (kind === 'target-session')
        f.context.sessionId = 'synthetic-next-session';
      expect((await f.confirm(p)).statusCode).not.toBe(200);
      expect(f.upload).not.toHaveBeenCalled();
    },
  );
  it('全部媒体完成校验后才能上传，第二个附件伪装时首个也不上传', async () => {
    const f = await fixture();
    const p = await f.ticket();
    f.reader.mockImplementation(async (_url, kind) => ({
      kind,
      mimeType: kind === 'image' ? 'image/png' : 'audio/mpeg',
      byteLength: 8,
      data: 'iVBORw0KGgo=',
    }));
    expect((await f.confirm(p)).statusCode).not.toBe(200);
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('上传部分失败保留unknown，换材料也不能重复发送；错误不泄漏', async () => {
    const f = await fixture();
    const p = await f.ticket();
    f.upload.mockRejectedValueOnce(Error('synthetic-secret-upstream-error'));
    const result = await f.confirm(p);
    expect(result.json().status).toBe('unknown');
    expect(result.body).not.toContain('synthetic-secret-upstream-error');
    expect(f.submit).not.toHaveBeenCalled();
    expect((await f.preview()).statusCode).not.toBe(200);
    expect(f.upload).toHaveBeenCalledTimes(1);
  });
  it('官方接受但回读失败保持accepted，不能当失败重发', async () => {
    const f = await fixture();
    const p = await f.ticket();
    f.verify.mockRejectedValueOnce(Error('synthetic-private'));
    expect((await f.confirm(p)).json().status).toBe('accepted');
    expect((await f.preview()).statusCode).not.toBe(200);
  });
  it('并发确认最多一次上传与提交', async () => {
    const f = await fixture();
    const p = await f.ticket();
    const results = await Promise.all([f.confirm(p), f.confirm(p)]);
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(f.upload).toHaveBeenCalledTimes(2);
    expect(f.submit).toHaveBeenCalledTimes(1);
  });
  it('两个有效预览并发确认也只占用一次目标位置', async () => {
    const f = await fixture();
    const first = await f.ticket(),
      second = await f.ticket();
    const results = await Promise.all([f.confirm(first), f.confirm(second)]);
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(f.upload).toHaveBeenCalledTimes(2);
    expect(f.submit).toHaveBeenCalledTimes(1);
  });
  it('sending占位在数据库重开后显示unknown，并保持原子防重', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'xueban-mifeng-crash-'));
    const path = join(dir, 'synthetic.sqlite');
    try {
      const f = await fixture(true, path);
      const p = await f.ticket();
      const store = openDraftStore(path);
      const slot = mifengSlot(f.context, f.task);
      const record = {
        id: 'synthetic-crash-record',
        createdAt: Date.now(),
        status: 'sending' as const,
        summary: p.summary,
      };
      expect(store.claimMifeng(slot, record)).toBe(true);
      expect(
        store.claimMifeng(slot, { ...record, id: 'synthetic-second-record' }),
      ).toBe(false);
      store.close();
      await f.app.close();
      const reopened = openDraftStore(path);
      try {
        expect(reopened.mifengBlocked(slot)).toBe(true);
        expect(
          reopened.mifengRecords(
            f.context.sourceChildId,
            f.context.accountId,
            f.context.studentId,
          )[0].status,
        ).toBe('unknown');
        expect(
          reopened.mifengRecords(
            'synthetic-other-child',
            f.context.accountId,
            f.context.studentId,
          ),
        ).toEqual([]);
        expect(
          reopened.mifengRecords(
            f.context.sourceChildId,
            'synthetic-other-account',
            f.context.studentId,
          ),
        ).toEqual([]);
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('任务分页透传游标，过滤越权学生；原始异常不会返回', async () => {
    const f = await fixture();
    const list = vi.fn<MifengTransport['listTasks']>(async () => ({
      items: [f.task],
      nextCursor: 'synthetic-next',
    }));
    f.target.listTasks = list;
    expect(
      (
        await f.app.inject({
          url: '/api/v1/mifeng/tasks?cursor=synthetic-page',
          headers: f.headers,
        })
      ).json().nextCursor,
    ).toBe('synthetic-next');
    expect(list.mock.calls[0][0].cursor).toBe('synthetic-page');
    list.mockResolvedValueOnce({
      items: [{ ...f.task, studentId: 'synthetic-other' }],
      nextCursor: null,
    });
    expect(
      (await f.app.inject({ url: '/api/v1/mifeng/tasks', headers: f.headers }))
        .statusCode,
    ).not.toBe(200);
    list.mockRejectedValueOnce(Error('synthetic-secret'));
    const r = await f.app.inject({
      url: '/api/v1/mifeng/tasks',
      headers: f.headers,
    });
    expect(r.body).not.toContain('synthetic-secret');
  });
  it.each(['closed', 'submitted', 'unsupported'] as const)(
    '不能预览%s任务',
    async (state) => {
      const f = await fixture();
      f.target.task = async () => ({ ...f.task, state });
      expect((await f.preview()).statusCode).not.toBe(200);
      expect(f.upload).not.toHaveBeenCalled();
    },
  );
  it('过期票据和任务不写入', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const f = await fixture();
      const p = await f.ticket();
      vi.setSystemTime(Date.now() + 300001);
      expect((await f.confirm(p)).statusCode).not.toBe(200);
      expect(f.upload).not.toHaveBeenCalled();
      f.task.expiresAt = Date.now() - 1;
      expect((await f.preview()).statusCode).not.toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
  it('目标限制或读取过程中会话变化在首个上传前停止', async () => {
    const f = await fixture();
    f.task.questions[0].maxBytes = 7;
    const p = await f.ticket();
    expect((await f.confirm(p)).statusCode).not.toBe(200);
    expect(f.upload).not.toHaveBeenCalled();
    f.task.questions[0].maxBytes = 16777216;
    const next = await f.ticket();
    const original = f.reader.getMockImplementation()!;
    f.reader.mockImplementation(async (...args) => {
      const result = await original(...args);
      f.context.sessionId = 'synthetic-changed';
      return result;
    });
    expect((await f.confirm(next)).statusCode).not.toBe(200);
    expect(f.upload).not.toHaveBeenCalled();
  });
  it('首个上传后切换目标立即停止，保留unknown且不提交', async () => {
    const f = await fixture();
    const p = await f.ticket();
    f.upload.mockImplementationOnce(async () => {
      f.context.sessionId = 'synthetic-changed';
      return { ref: 'synthetic-ref' };
    });
    expect((await f.confirm(p)).json().status).toBe('unknown');
    expect(f.upload).toHaveBeenCalledTimes(1);
    expect(f.submit).not.toHaveBeenCalled();
  });
  it('明确拒绝不自动重试，允许本人重新预览', async () => {
    const f = await fixture();
    const p = await f.ticket();
    f.submit.mockResolvedValueOnce('rejected');
    expect((await f.confirm(p)).json().status).toBe('failed');
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect((await f.preview()).statusCode).toBe(200);
  });
  it('unknown在数据库重开后继续阻止换源或换材料重发', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'xueban-mifeng-synthetic-'));
    const path = join(dir, 'synthetic.sqlite');
    try {
      const f = await fixture(true, path);
      const p = await f.ticket();
      f.upload.mockRejectedValueOnce(Error('synthetic-timeout'));
      expect((await f.confirm(p)).json().status).toBe('unknown');
      await f.app.close();
      const next = await fixture(true, path);
      expect((await next.preview()).statusCode).not.toBe(200);
      const records = (
        await next.app.inject({
          url: '/api/v1/mifeng/records',
          headers: next.headers,
        })
      ).json();
      expect(records.items[0].status).toBe('unknown');
      expect(JSON.stringify(records)).not.toContain('https://');
      await next.app.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('关闭服务取消在途上传，既不提交也不重试', async () => {
    const f = await fixture();
    const p = await f.ticket();
    f.upload.mockImplementationOnce(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(Error('synthetic-cancelled')),
            { once: true },
          );
        }),
    );
    const pending = f.confirm(p);
    await vi.waitFor(() => expect(f.upload).toHaveBeenCalledTimes(1));
    await f.app.close();
    expect((await pending).json().status).toBe('unknown');
    expect(f.submit).not.toHaveBeenCalled();
  });
});
