import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ReadonlyTalAdapter } from '@xueersi/tal-adapter';
import type { openDraftStore } from '@xueersi/db';
import {
  MediaContentSchema,
  MifengContextSchema,
  MifengTaskSchema,
  MifengTaskDetailSchema,
  MifengTaskPageSchema,
  MifengListQuerySchema,
  MifengTaskQuerySchema,
  MifengPreviewRequestSchema,
  MifengConfirmSchema,
  MifengStudentsSchema,
  MifengSelectStudentSchema,
  type MifengContext,
  type MifengTask,
  type MifengPreviewRequest,
  type MifengPreview,
  type MifengRecord,
  type HomeworkReport,
} from '@xueersi/contracts';
import { decodeMedia, downloadMedia, type MediaReader } from './homework-media';
import type { MifengSourceContext, MifengTransport } from './mifeng-connector';

const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Store = ReturnType<typeof openDraftStore>;
class MifengError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function deny(code: string): never {
  throw new MifengError(code);
}
export const mifengSlot = (context: MifengContext, task: MifengTask) =>
  `mifeng:${hash([context.accountId, context.studentId])}:${hash([task.kind, task.id, task.date])}`;
type Ticket = {
  secretHash: string;
  preview: MifengPreview;
  snapshot: string;
  binding: string;
  slot: string;
};

export class MifengService {
  private tickets = new Map<string, Ticket>();
  private controllers = new Set<AbortController>();
  private confirming = 0;
  private closed = false;
  private selecting = false;
  private selectionEpoch = 0;
  private studentReadEpoch = 0;
  private selected?: { source: string; context: string; id: string };
  private choices?: { source: string; revision: string; ids: Set<string> };
  private usedSessions = new Set<string>();
  constructor(
    private store: Store,
    private source: ReadonlyTalAdapter,
    private target?: MifengTransport,
    private writes = false,
    private reader: MediaReader = downloadMedia,
    private now = Date.now,
  ) {}

  private supportsSelection() {
    const students = this.target?.students;
    const select = this.target?.selectStudent;
    if (students === undefined && select === undefined) return false;
    if (typeof students !== 'function' || typeof select !== 'function')
      deny('MIFENG_UNAVAILABLE');
    return true;
  }
  private sourceContext(): MifengSourceContext {
    const source = this.source.connection();
    if (source.status !== 'connected' || !source.canRead)
      deny('MIFENG_CONTEXT_CHANGED');
    return {
      sessionId: source.sessionId,
      childId: source.child.value,
      deviceId: source.device.value,
    };
  }
  private invalidateSelection() {
    this.selectionEpoch++;
    this.studentReadEpoch++;
    this.selected = undefined;
    this.choices = undefined;
    this.tickets.clear();
    this.controllers.forEach((controller) => controller.abort());
  }
  private state(expectedSession?: unknown) {
    if (this.closed || !this.target) deny('MIFENG_NOT_CONNECTED');
    if (this.selecting) deny('MIFENG_BUSY');
    const selectable = this.supportsSelection();
    if (selectable && !this.selected) deny('MIFENG_NOT_CONNECTED');
    const source = this.source.connection();
    let context: MifengContext;
    try {
      context = MifengContextSchema.parse(this.target.connection());
    } catch {
      if (selectable) this.invalidateSelection();
      deny('MIFENG_NOT_CONNECTED');
    }
    if (
      source.status !== 'connected' ||
      !source.canRead ||
      source.child.value !== context.sourceChildId
    ) {
      if (selectable) this.invalidateSelection();
      deny('MIFENG_CONTEXT_CHANGED');
    }
    if (selectable) {
      if (!this.selected) deny('MIFENG_NOT_CONNECTED');
      if (
        this.selected.source !== hash(this.sourceContext()) ||
        this.selected.context !== hash(context)
      ) {
        this.invalidateSelection();
        deny('MIFENG_CONTEXT_CHANGED');
      }
    }
    // 浏览器标签携带其正在显示的目标会话；旧标签不能读取新身份的数据。
    if (expectedSession !== undefined && expectedSession !== context.sessionId)
      deny('MIFENG_CONTEXT_CHANGED');
    return {
      context,
      source,
      binding: hash([
        source.sessionId,
        source.child.value,
        source.device.value,
        context,
        this.selectionEpoch,
      ]),
    };
  }
  connection() {
    try {
      return {
        status: 'connected' as const,
        context: this.state().context,
        writesEnabled: this.writes && this.target?.readOnly !== true,
      };
    } catch {
      return { status: 'disconnected' as const, writesEnabled: false as const };
    }
  }
  async students() {
    if (this.closed) deny('MIFENG_NOT_CONNECTED');
    if (!this.supportsSelection()) return { supported: false as const };
    if (this.selecting) deny('MIFENG_BUSY');
    let source: MifengSourceContext;
    try {
      source = this.sourceContext();
      if (this.selected && this.selected.source !== hash(source))
        this.invalidateSelection();
    } catch {
      this.invalidateSelection();
      deny('MIFENG_CONTEXT_CHANGED');
    }
    const epoch = this.selectionEpoch;
    const request = ++this.studentReadEpoch;
    try {
      return await this.run(async (signal) => {
        const list = MifengStudentsSchema.parse(
          await this.wait(this.target!.students!({ source, signal }), signal),
        );
        if (
          !list.supported ||
          this.selecting ||
          epoch !== this.selectionEpoch ||
          request !== this.studentReadEpoch ||
          hash(this.sourceContext()) !== hash(source)
        )
          deny('MIFENG_CONTEXT_CHANGED');
        if (this.selected) {
          this.state();
          if (list.selectedId !== this.selected.id)
            deny('MIFENG_CONTEXT_CHANGED');
        }
        this.choices = {
          source: hash(source),
          revision: list.revision,
          ids: new Set(list.items.map((item) => item.id)),
        };
        return this.selected
          ? list
          : {
              ...list,
              selectedId: null,
              items: list.items.map((item) => ({ ...item, current: false })),
            };
      });
    } catch (error) {
      // 旧世代失败不得在切换完成后清除新的选择。
      if (
        epoch === this.selectionEpoch &&
        request === this.studentReadEpoch &&
        !this.selecting
      )
        this.invalidateSelection();
      throw error;
    }
  }
  async selectStudent(raw: unknown) {
    if (this.closed || !this.target) deny('MIFENG_NOT_CONNECTED');
    if (!this.supportsSelection()) deny('MIFENG_SELECTION_UNSUPPORTED');
    if (this.selecting || this.confirming > 0) deny('MIFENG_BUSY');
    const choices = this.choices;
    this.selecting = true;
    this.invalidateSelection();
    const epoch = this.selectionEpoch;
    try {
      const input = MifengSelectStudentSchema.parse(raw);
      const source = this.sourceContext();
      if (
        !choices ||
        choices.source !== hash(source) ||
        choices.revision !== input.revision ||
        !choices.ids.has(input.id)
      )
        deny('MIFENG_STALE_STUDENTS');
      return await this.run(async (signal) => {
        const context = MifengContextSchema.parse(
          await this.wait(
            this.target!.selectStudent!({
              studentRef: input.id,
              revision: input.revision,
              source,
              signal,
            }),
            signal,
          ),
        );
        if (
          epoch !== this.selectionEpoch ||
          hash(this.sourceContext()) !== hash(source) ||
          context.sourceChildId !== source.childId ||
          this.usedSessions.has(context.sessionId) ||
          hash(MifengContextSchema.parse(this.target!.connection())) !==
            hash(context)
        )
          deny('MIFENG_CONTEXT_CHANGED');
        this.usedSessions.add(context.sessionId);
        this.selected = {
          source: hash(source),
          context: hash(context),
          id: input.id,
        };
        return {
          status: 'connected' as const,
          context,
          writesEnabled: this.writes && this.target?.readOnly !== true,
        };
      });
    } catch (error) {
      this.invalidateSelection();
      throw error;
    } finally {
      this.selecting = false;
    }
  }
  private stable(binding: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const state = this.state();
    if (state.binding !== binding) deny('MIFENG_CONTEXT_CHANGED');
    return state;
  }
  private async wait<T>(
    operation: Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    signal.throwIfAborted();
    let abort!: () => void;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          abort = () => reject(new MifengError('MIFENG_CANCELLED'));
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) abort();
        }),
      ]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  private async run<T>(operation: (signal: AbortSignal) => Promise<T>) {
    if (this.closed || this.controllers.size >= 32) deny('MIFENG_BUSY');
    const controller = new AbortController();
    this.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 90000);
    timeout.unref();
    try {
      return await operation(controller.signal);
    } finally {
      clearTimeout(timeout);
      this.controllers.delete(controller);
    }
  }
  async tasks(input: unknown, expectedSession?: unknown) {
    const query = MifengListQuerySchema.parse(input);
    return this.run(async (signal) => {
      const state = this.state(expectedSession);
      let cursor = query.cursor;
      const cursors = new Set(cursor ? [cursor] : []);
      const references = new Set<string>();
      for (let pageIndex = 0; pageIndex < 10; pageIndex++) {
        const page = MifengTaskPageSchema.parse(
          await this.wait(
            this.target!.listTasks({
              context: state.context,
              ...(cursor ? { cursor } : {}),
              signal,
            }),
            signal,
          ),
        );
        this.stable(state.binding, signal);
        // 先验证原页，不能用已提交过滤掩盖越权、重复引用或循环游标。
        for (const task of page.items) {
          if (
            task.studentId !== state.context.studentId ||
            references.has(task.id)
          )
            deny('MIFENG_TASK_UNAVAILABLE');
          references.add(task.id);
        }
        if (page.nextCursor && cursors.has(page.nextCursor))
          deny('MIFENG_TASK_UNAVAILABLE');
        const items = page.items.filter((task) => task.state !== 'submitted');
        if (items.length || !page.nextCursor) return { ...page, items };
        cursors.add(page.nextCursor);
        cursor = page.nextCursor;
      }
      deny('MIFENG_TASK_UNAVAILABLE');
    });
  }
  private async readDetail(
    id: string,
    context: MifengContext,
    signal: AbortSignal,
  ) {
    const task = MifengTaskDetailSchema.parse(
      await this.wait(
        this.target!.task({ context, taskId: id, signal }),
        signal,
      ),
    );
    if (task.id !== id || task.studentId !== context.studentId)
      deny('MIFENG_TASK_UNAVAILABLE');
    return task;
  }
  private async readTask(
    id: string,
    context: MifengContext,
    signal: AbortSignal,
  ) {
    const detail = await this.readDetail(id, context, signal);
    const task = MifengTaskSchema.safeParse(detail);
    if (!task.success) deny('MIFENG_TEMPLATE_UNVERIFIED');
    return task.data;
  }
  async task(input: unknown, expectedSession?: unknown) {
    const { taskId } = MifengTaskQuerySchema.parse(input);
    return this.run(async (signal) => {
      const state = this.state(expectedSession);
      const task = await this.readDetail(taskId, state.context, signal);
      this.stable(state.binding, signal);
      return task;
    });
  }
  private mappings(
    input: MifengPreviewRequest,
    task: MifengTask,
    report: HomeworkReport,
  ) {
    if (task.state !== 'open' || task.expiresAt <= this.now())
      deny('MIFENG_TASK_UNAVAILABLE');
    if (
      input.bindings.some(
        (b) => !task.questions.some((q) => q.id === b.questionId),
      )
    )
      deny('MIFENG_INVALID_MAPPING');
    for (const question of task.questions) {
      const binding = input.bindings.find((b) => b.questionId === question.id);
      if (
        (!binding && question.required) ||
        (binding && binding.indexes.length > question.maxFiles)
      )
        deny('MIFENG_INVALID_MAPPING');
      for (const index of binding?.indexes ?? []) {
        const attachment = report.attachments[index];
        if (
          !attachment ||
          attachment.state !== 'available' ||
          attachment.kind !== question.kind
        )
          deny('MIFENG_INVALID_MAPPING');
      }
    }
  }
  private async snapshot(input: MifengPreviewRequest, signal: AbortSignal) {
    const state = this.state(),
      source = input.source;
    if (
      source.childId !== state.source.child.value ||
      source.sessionId !== state.source.sessionId
    )
      deny('MIFENG_CONTEXT_CHANGED');
    const report = await this.wait(
      this.source.report({
        id: source.id,
        childId: source.childId,
        date: source.date,
      }),
      signal,
    );
    this.stable(state.binding, signal);
    const task = await this.readTask(input.taskId, state.context, signal);
    this.stable(state.binding, signal);
    this.mappings(input, task, report);
    return {
      ...state,
      task,
      report,
      snapshot: hash([task, report]),
      slot: mifengSlot(state.context, task),
    };
  }
  async preview(
    raw: unknown,
    expectedSession?: unknown,
  ): Promise<MifengPreview> {
    const input = MifengPreviewRequestSchema.parse(raw);
    if (expectedSession !== undefined) this.state(expectedSession);
    for (const [key, ticket] of this.tickets)
      if (ticket.preview.expiresAt <= this.now()) this.tickets.delete(key);
    if (this.tickets.size >= 100) deny('MIFENG_TOO_MANY_PREVIEWS');
    return this.run(async (signal) => {
      const state = await this.snapshot(input, signal);
      if (this.store.mifengBlocked(state.slot)) deny('MIFENG_DUPLICATE');
      const secret = randomBytes(32).toString('hex');
      const preview: MifengPreview = {
        ticketId: randomUUID(),
        secret,
        expiresAt: this.now() + 300000,
        summary: {
          source: input.source,
          sourceChild: state.source.child.label,
          account: state.context.accountLabel,
          student: state.context.studentLabel,
          task: state.task,
          bindings: input.bindings,
        },
      };
      // 并发只读预览完成时也检查上限，返回值与内部快照不共享可变引用。
      if (this.tickets.size >= 100) deny('MIFENG_TOO_MANY_PREVIEWS');
      this.tickets.set(preview.ticketId, {
        secretHash: hash(secret),
        preview: structuredClone(preview),
        snapshot: state.snapshot,
        binding: state.binding,
        slot: state.slot,
      });
      return preview;
    });
  }
  cancel(id: string) {
    this.tickets.delete(id);
  }
  records(expectedSession?: unknown) {
    const { context } = this.state(expectedSession);
    return {
      items: this.store.mifengRecords(
        context.sourceChildId,
        context.accountId,
        context.studentId,
      ),
    };
  }
  async confirm(
    raw: unknown,
    expectedSession?: unknown,
  ): Promise<MifengRecord> {
    const input = MifengConfirmSchema.parse(raw);
    if (expectedSession !== undefined) this.state(expectedSession);
    if (!this.writes || this.target?.readOnly === true)
      deny('MIFENG_WRITES_DISABLED');
    if (this.selecting || this.confirming >= 2) deny('MIFENG_BUSY');
    const ticket = this.tickets.get(input.ticketId);
    if (
      !ticket ||
      ticket.secretHash !== hash(input.secret) ||
      ticket.preview.expiresAt <= this.now()
    )
      deny('MIFENG_INVALID_CONFIRMATION');
    this.tickets.delete(input.ticketId); // 在任何 await 前消费票据。
    this.confirming++;
    try {
      return await this.run(async (signal) => {
        const p = ticket.preview.summary;
        const request = {
          source: p.source,
          taskId: p.task.id,
          bindings: p.bindings,
        };
        const state = await this.snapshot(request, signal);
        if (
          state.binding !== ticket.binding ||
          state.snapshot !== ticket.snapshot
        )
          deny('MIFENG_STALE_PREVIEW');
        if (this.store.mifengBlocked(ticket.slot)) deny('MIFENG_DUPLICATE');
        const indexes = [...new Set(p.bindings.flatMap((b) => b.indexes))];
        const media = new Map<
          number,
          { kind: 'image' | 'audio'; mimeType: string; bytes: Buffer }
        >();
        let total = 0;
        for (const index of indexes) {
          const file = state.report.attachments[index];
          if (file.state !== 'available' || file.kind === 'video')
            deny('MIFENG_MEDIA_UNAVAILABLE');
          const result = MediaContentSchema.parse(
            await this.wait(this.reader(file.url, file.kind, signal), signal),
          );
          this.stable(ticket.binding, signal);
          if (result.kind !== file.kind) deny('MIFENG_MEDIA_UNSUPPORTED');
          const bytes = Buffer.from(result.data, 'base64');
          const checked = decodeMedia(bytes, file.kind, result.mimeType);
          total +=
            bytes.length *
            p.bindings.filter((binding) => binding.indexes.includes(index))
              .length;
          if (total > 64 * 1024 * 1024) deny('MIFENG_MEDIA_TOO_LARGE');
          for (const binding of p.bindings.filter((b) =>
            b.indexes.includes(index),
          )) {
            const q = state.task.questions.find(
              (q) => q.id === binding.questionId,
            )!;
            if (
              bytes.length > q.maxBytes ||
              !q.mimeTypes.includes(checked.mimeType)
            )
              deny('MIFENG_MEDIA_UNSUPPORTED');
          }
          media.set(index, {
            bytes,
            kind: file.kind,
            mimeType: checked.mimeType,
          });
        }
        const current = await this.snapshot(request, signal);
        if (
          current.binding !== ticket.binding ||
          current.snapshot !== ticket.snapshot ||
          ticket.preview.expiresAt <= this.now()
        )
          deny('MIFENG_STALE_PREVIEW');
        const record: MifengRecord = {
          id: randomUUID(),
          createdAt: this.now(),
          status: 'sending',
          summary: p,
        };
        if (!this.store.claimMifeng(ticket.slot, record))
          deny('MIFENG_DUPLICATE');
        const check = async () => {
          this.stable(ticket.binding, signal);
          const task = await this.readTask(p.task.id, state.context, signal);
          this.stable(ticket.binding, signal);
          if (
            hash(task) !== hash(state.task) ||
            task.state !== 'open' ||
            task.expiresAt <= this.now()
          )
            deny('MIFENG_STALE_PREVIEW');
        };
        try {
          const answers: { questionId: string; refs: string[] }[] = [];
          for (const binding of p.bindings) {
            const refs: string[] = [];
            for (const index of binding.indexes) {
              await check();
              const result = await this.wait(
                this.target!.upload({
                  context: state.context,
                  task: state.task,
                  questionId: binding.questionId,
                  ...media.get(index)!,
                  requestId: record.id,
                  signal,
                }),
                signal,
              );
              this.stable(ticket.binding, signal);
              if (
                !result ||
                typeof result.ref !== 'string' ||
                !/^[A-Za-z0-9_-]{1,128}$/.test(result.ref)
              )
                deny('MIFENG_UPLOAD_FAILED');
              refs.push(result.ref);
            }
            answers.push({ questionId: binding.questionId, refs });
          }
          await check();
          const outcome = await this.wait(
            this.target!.submit({
              context: state.context,
              task: state.task,
              requestId: record.id,
              answers,
              signal,
            }),
            signal,
          );
          if (outcome !== 'accepted' && outcome !== 'rejected')
            deny('MIFENG_SUBMIT_UNKNOWN');
          record.status = outcome === 'rejected' ? 'failed' : 'accepted';
          this.store.finishMifeng(record.id, record.status);
          if (record.status === 'accepted') {
            try {
              this.stable(ticket.binding, signal);
              const verified = await this.wait(
                this.target!.verify({
                  context: state.context,
                  task: state.task,
                  requestId: record.id,
                  signal,
                }),
                signal,
              );
              this.stable(ticket.binding, signal);
              if (verified === true) record.status = 'verified';
            } catch {
              /* 已接受不能因回读失败改成失败并允许重发。 */
            }
          }
        } catch {
          record.status = 'unknown';
        } finally {
          for (const file of media.values()) file.bytes.fill(0);
        }
        this.store.finishMifeng(record.id, record.status);
        return record;
      });
    } finally {
      this.confirming--;
    }
  }
  close() {
    this.closed = true;
    this.invalidateSelection();
    this.usedSessions.clear();
    try {
      this.target?.close?.();
    } catch {
      /* 私有模块的清理异常不暴露到日志。 */
    }
  }
}

export function registerMifeng(
  app: FastifyInstance,
  store: Store,
  source: ReadonlyTalAdapter,
  target?: MifengTransport,
  writes = false,
  reader?: MediaReader,
) {
  const service = new MifengService(store, source, target, writes, reader);
  app.addHook('preClose', async () => service.close());
  const response = async (reply: FastifyReply, action: () => unknown) => {
    reply.header('Cache-Control', 'no-store');
    try {
      return await action();
    } catch (error) {
      return reply.code(503).send({
        error: {
          code:
            error instanceof MifengError ? error.code : 'MIFENG_UNAVAILABLE',
        },
      });
    }
  };
  app.get('/api/v1/mifeng/connection', async (_, reply) =>
    response(reply, () => service.connection()),
  );
  app.get('/api/v1/mifeng/students', async (_, reply) =>
    response(reply, () => service.students()),
  );
  app.post(
    '/api/v1/mifeng/students/select',
    { bodyLimit: 2048 },
    async (req, reply) =>
      response(reply, () => service.selectStudent(req.body)),
  );
  app.get('/api/v1/mifeng/tasks', async (req, reply) =>
    response(reply, () =>
      service.tasks(req.query, req.headers['x-mifeng-session-id']),
    ),
  );
  app.get('/api/v1/mifeng/task', async (req, reply) =>
    response(reply, () =>
      service.task(req.query, req.headers['x-mifeng-session-id']),
    ),
  );
  app.get('/api/v1/mifeng/records', async (req, reply) =>
    response(reply, () => service.records(req.headers['x-mifeng-session-id'])),
  );
  app.post('/api/v1/mifeng/preview', { bodyLimit: 16384 }, async (req, reply) =>
    response(reply, () =>
      service.preview(req.body, req.headers['x-mifeng-session-id']),
    ),
  );
  app.post('/api/v1/mifeng/confirm', { bodyLimit: 2048 }, async (req, reply) =>
    response(reply, () =>
      service.confirm(req.body, req.headers['x-mifeng-session-id']),
    ),
  );
  app.delete<{ Params: { id: string } }>(
    '/api/v1/mifeng/preview/:id',
    async (req, reply) =>
      response(reply, () => {
        service.cancel(req.params.id);
        return { ok: true };
      }),
  );
}
