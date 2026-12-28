import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MifengConnectionSchema,
  MifengStudentsSchema,
  MifengTaskPageSchema,
  MifengTaskDetailSchema,
  MifengPreviewSchema,
  MifengRecordSchema,
  MifengRecordsSchema,
  type MifengContext,
  type MifengPreview,
  type MifengRecord,
  type MifengTaskSummary,
  type Homework,
  type HomeworkReport,
} from '@xueersi/contracts';
import { Button } from '@/components/ui/button';
import type { HomeworkContext } from './report-and-delete';

const base = '/api/v1/mifeng';
const taskKindText: Record<MifengTaskSummary['kind'], string> = {
  homework: '普通作业',
  clock: '打卡任务',
  smart: '智慧作业',
};
const resultText: Record<MifengRecord['status'], string> = {
  sending: '结果待核对，请勿重复提交。',
  unknown: '结果待核对，请到蜜蜂家校检查，请勿重复提交。',
  accepted: '蜜蜂家校已接受，尚未完成回读核对；请勿重复提交。',
  verified: '蜜蜂家校已提交，并已回读核对。',
  failed: '蜜蜂家校明确拒绝了本次提交，核对要求后可重新预览。',
};
async function read<T>(
  path: string,
  schema: { parse: (value: unknown) => T },
  signal: AbortSignal,
  sessionId?: string,
  timeoutMs = 8000,
) {
  const response = await fetch(base + path, {
    headers: sessionId ? { 'X-Mifeng-Session-Id': sessionId } : undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (!response.ok) throw Error('蜜蜂家校读取失败');
  return schema.parse(await response.json());
}
async function request(
  path: string,
  body: unknown,
  { signal, sessionId }: { signal?: AbortSignal; sessionId?: string } = {},
) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Local-Request': '1',
      ...(sessionId ? { 'X-Mifeng-Session-Id': sessionId } : {}),
    },
    body: JSON.stringify(body),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(95000)])
      : AbortSignal.timeout(95000),
  });
  if (!response.ok)
    throw Error(
      '无法完成操作。请刷新报告和目标任务，核对连接、题目要求及提交记录；不要重复提交待核对的任务。',
    );
  return response.json();
}
function cancelPreview(preview: MifengPreview | null) {
  if (preview)
    void fetch(`${base}/preview/${encodeURIComponent(preview.ticketId)}`, {
      method: 'DELETE',
      headers: { 'X-Local-Request': '1' },
    }).catch(() => {});
}

export function MifengSubmission({
  item,
  context,
  report,
}: {
  item: Homework;
  context: HomeworkContext;
  report?: HomeworkReport;
}) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [studentChoice, setStudentChoice] = useState('');
  const [selectionError, setSelectionError] = useState('');
  const client = useQueryClient();
  const operation = useRef(0);
  const selectionController = useRef<AbortController | null>(null);
  const connectionKey = [
    'mifeng-connection',
    context.sessionId,
    context.childId,
  ];
  const studentsKey = ['mifeng-students', context.sessionId, context.childId];
  useEffect(() => {
    setRefreshing(false);
    setSelectionError('');
    setStudentChoice('');
    return () => {
      operation.current++;
      selectionController.current?.abort();
    };
  }, [context.sessionId, context.childId]);
  const connection = useQuery({
    queryKey: connectionKey,
    queryFn: ({ signal }) =>
      read('/connection', MifengConnectionSchema, signal),
    enabled: open,
    retry: false,
    gcTime: 0,
  });
  const students = useQuery({
    queryKey: studentsKey,
    queryFn: ({ signal }) => read('/students', MifengStudentsSchema, signal),
    enabled: open,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    setStudentChoice(
      students.data?.supported ? (students.data.selectedId ?? '') : '',
    );
  }, [students.data]);
  const choices = students.data?.supported ? students.data : undefined;
  const currentStudent = choices?.items.find(
    (student) => student.id === choices.selectedId,
  );
  async function refresh() {
    const current = ++operation.current;
    selectionController.current?.abort();
    setRefreshing(true);
    setRevision((value) => value + 1);
    try {
      await Promise.all([
        connection.refetch({ throwOnError: true }),
        students.refetch({ throwOnError: true }),
      ]);
      if (current === operation.current) setSelectionError('');
    } catch {
      if (current === operation.current)
        setSelectionError('蜜蜂家校连接或学生身份读取失败，请刷新重试。');
    } finally {
      if (current === operation.current) setRefreshing(false);
    }
  }
  async function selectStudent() {
    if (!choices || !studentChoice || refreshing) return;
    const current = ++operation.current;
    const id = studentChoice;
    selectionController.current?.abort();
    const controller = new AbortController();
    selectionController.current = controller;
    setRefreshing(true);
    setSelectionError('');
    setRevision((value) => value + 1);
    await Promise.all([
      client.cancelQueries({ queryKey: connectionKey }),
      client.cancelQueries({ queryKey: studentsKey }),
    ]);
    try {
      const selected = MifengConnectionSchema.parse(
        await request(
          '/students/select',
          { id, revision: choices.revision },
          { signal: controller.signal },
        ),
      );
      if (current !== operation.current) return;
      if (selected.status !== 'connected') throw Error();
      client.setQueryData(connectionKey, selected);
      const updated = await students.refetch({ throwOnError: true });
      if (!updated.data?.supported || updated.data.selectedId !== id)
        throw Error();
    } catch {
      if (current !== operation.current) return;
      client.setQueryData(connectionKey, {
        status: 'disconnected',
        writesEnabled: false,
      });
      setSelectionError('学生身份切换失败，请刷新身份列表后重新选择。');
      await students.refetch().catch(() => {});
    } finally {
      if (current === operation.current) {
        setRefreshing(false);
        selectionController.current = null;
      }
    }
  }
  return (
    <section
      aria-label="提交到蜜蜂家校"
      className="rounded-xl border p-4 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">提交到蜜蜂家校</h3>
        <Button variant="outline" onClick={() => setOpen(true)} disabled={open}>
          选择蜜蜂家校任务
        </Button>
      </div>
      {open && choices && (
        <div className="flex flex-col gap-2 min-w-0">
          <label className="flex flex-col gap-2">
            蜜蜂家校学生身份
            <select
              aria-label="蜜蜂家校学生身份"
              className="rounded-md border bg-background px-3 py-2 w-full min-w-0"
              value={studentChoice}
              disabled={refreshing}
              onChange={(event) => setStudentChoice(event.target.value)}
            >
              <option value="">请选择学生身份</option>
              {choices.items.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.label} · {student.classLabel}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            disabled={
              refreshing ||
              !studentChoice ||
              (studentChoice === choices.selectedId && !selectionError)
            }
            onClick={() => void selectStudent()}
          >
            切换蜜蜂家校学生身份
          </Button>
          {studentChoice && studentChoice !== choices.selectedId && (
            <p role="status" className="text-sm text-muted-foreground">
              所选身份尚未切换，点击“切换蜜蜂家校学生身份”后读取对应任务。
            </p>
          )}
          {currentStudent ? (
            <p className="text-sm">
              当前学生：{currentStudent.label} · {currentStudent.classLabel}
            </p>
          ) : (
            <p role="status">
              {choices.items.length
                ? '请选择要关联的蜜蜂家校学生身份。'
                : '当前蜜蜂家校账号没有可选择的学生身份。'}
            </p>
          )}
        </div>
      )}
      {open && selectionError && <p role="alert">{selectionError}</p>}
      {open &&
        (connection.isPending || students.isPending || refreshing ? (
          <p role="status">正在检查蜜蜂家校连接…</p>
        ) : selectionError ||
          students.isError ||
          connection.isError ||
          connection.data.status === 'disconnected' ||
          (choices && !choices.selectedId) ? (
          <div className="flex flex-col gap-2">
            <p role="status">
              {students.isError
                ? '蜜蜂家校学生身份读取失败，请刷新连接。'
                : choices
                  ? '请先完成蜜蜂家校学生身份关联，再读取对应任务。'
                  : '蜜蜂家校尚未连接，请先由管理员配置独立连接；不会自动使用演示数据。'}
            </p>
            <Button variant="outline" onClick={() => void refresh()}>
              刷新蜜蜂家校连接
            </Button>
          </div>
        ) : (
          <Workspace
            key={`${revision}-${JSON.stringify(connection.data.context)}`}
            item={item}
            source={context}
            target={connection.data.context}
            writes={connection.data.writesEnabled}
            report={report}
            revision={revision}
            onRefresh={() => void refresh()}
          />
        ))}
    </section>
  );
}
function Workspace({
  item,
  source,
  target,
  writes,
  report,
  revision,
  onRefresh,
}: {
  item: Homework;
  source: HomeworkContext;
  target: MifengContext;
  writes: boolean;
  report?: HomeworkReport;
  revision: number;
  onRefresh: () => void;
}) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]),
    [pageIndex, setPageIndex] = useState(0);
  const [listRevision, setListRevision] = useState(0);
  const [taskId, setTaskId] = useState(''),
    [mapping, setMapping] = useState<Record<string, number[]>>({});
  const [preview, setPreview] = useState<MifengPreview | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [result, setResult] = useState<MifengRecord | null>(null);
  const previewRef = useRef<MifengPreview | null>(null);
  useEffect(() => {
    previewRef.current = preview;
  }, [preview]);
  useEffect(() => () => cancelPreview(previewRef.current), []);
  const viewKey = `${revision}-${JSON.stringify(target)}`;
  const tasks = useQuery({
    queryKey: [
      'mifeng-tasks',
      viewKey,
      listRevision,
      target.sessionId,
      source.sessionId,
      cursors[pageIndex],
    ],
    queryFn: async ({ signal }) => {
      const page = await read(
        '/tasks' +
          (cursors[pageIndex]
            ? `?${new URLSearchParams({ cursor: cursors[pageIndex]! })}`
            : ''),
        MifengTaskPageSchema,
        signal,
        target.sessionId,
        30000,
      );
      if (page.items.some((item) => item.studentId !== target.studentId))
        throw Error('蜜蜂家校学生身份已变化');
      return {
        ...page,
        items: page.items.filter((item) => item.state !== 'submitted'),
      };
    },
    retry: false,
    gcTime: 0,
  });
  const task = useQuery({
    queryKey: ['mifeng-task', viewKey, target.sessionId, taskId],
    queryFn: async ({ signal }) => {
      const detail = await read(
        `/task?${new URLSearchParams({ taskId })}`,
        MifengTaskDetailSchema,
        signal,
        target.sessionId,
        30000,
      );
      if (detail.studentId !== target.studentId || detail.id !== taskId)
        throw Error('蜜蜂家校学生身份或任务已变化');
      return detail;
    },
    enabled: !!taskId,
    retry: false,
    gcTime: 0,
  });
  const records = useQuery({
    queryKey: ['mifeng-records', viewKey, target.sessionId, source.sessionId],
    queryFn: ({ signal }) =>
      read('/records', MifengRecordsSchema, signal, target.sessionId),
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (
      tasks.isError ||
      (tasks.isSuccess &&
        taskId &&
        !tasks.data.items.some((item) => item.id === taskId))
    ) {
      cancelPreview(previewRef.current);
      setPreview(null);
      setTaskId('');
      setMapping({});
      setResult(null);
      setMessage('');
    }
  }, [tasks.isError, tasks.isSuccess, tasks.data, taskId]);
  function reset() {
    cancelPreview(preview);
    setPreview(null);
    setResult(null);
    setMessage('');
  }
  function select(id: string) {
    reset();
    setTaskId(id);
    setMapping({});
  }
  function move(index: number) {
    select('');
    setPageIndex(index);
  }
  function refreshTasks() {
    if (busy || tasks.isFetching) return;
    select('');
    setCursors([undefined]);
    setPageIndex(0);
    setListRevision((value) => value + 1);
  }
  async function prepare() {
    if (!task.data || busy) return;
    reset();
    setBusy(true);
    try {
      setPreview(
        MifengPreviewSchema.parse(
          await request(
            '/preview',
            {
              source: {
                childId: source.childId,
                sessionId: source.sessionId,
                id: item.id,
                date: item.date,
              },
              taskId,
              bindings: Object.entries(mapping)
                .filter(([, indexes]) => indexes.length > 0)
                .map(([questionId, indexes]) => ({ questionId, indexes })),
            },
            { sessionId: target.sessionId },
          ),
        ),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法生成预览');
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!preview || busy || !writes || !eligible) return;
    const p = preview;
    setPreview(null);
    setBusy(true);
    setMessage('');
    try {
      setResult(
        MifengRecordSchema.parse(
          await request(
            '/confirm',
            {
              ticketId: p.ticketId,
              secret: p.secret,
              confirmed: true,
            },
            { sessionId: target.sessionId },
          ),
        ),
      );
    } catch {
      setMessage(
        '无法确认提交结果，请先查看提交记录或到蜜蜂家校核对，请勿重复提交。',
      );
    } finally {
      setBusy(false);
      void records.refetch();
    }
  }
  const template =
    task.data && !('readOnly' in task.data) ? task.data : undefined;
  const eligible =
    !tasks.isError &&
    !tasks.isPending &&
    !task.isError &&
    !!template &&
    template.state === 'open' &&
    template.expiresAt > Date.now();
  const complete =
    !!template &&
    template.questions.every(
      (q) => !q.required || (mapping[q.id]?.length ?? 0) > 0,
    ) &&
    Object.values(mapping).some((indexes) => indexes.length > 0);
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          {target.accountLabel} · {target.studentLabel}
          {target.mode === 'synthetic' && ' · 合成验证连接'}
        </p>
        <Button variant="outline" disabled={busy} onClick={onRefresh}>
          刷新蜜蜂家校连接
        </Button>
      </div>
      {!writes && (
        <p role="status">当前仅供只读查看，不会上传或提交到蜜蜂家校。</p>
      )}
      {!report && (
        <p role="status">请先成功读取已完成作业的报告，再选择作答附件。</p>
      )}
      <section
        aria-label="蜜蜂家校已有任务"
        className="flex flex-col gap-3 min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <h4 className="font-medium">蜜蜂家校已有任务</h4>
            {!tasks.isPending && !tasks.isError && (
              <p className="text-sm text-muted-foreground">
                第 {pageIndex + 1} 页 · 本页 {tasks.data.items.length} 项
              </p>
            )}
          </div>
          <Button
            variant="outline"
            disabled={busy || tasks.isFetching}
            onClick={refreshTasks}
          >
            刷新任务列表
          </Button>
        </div>
        {tasks.isPending ? (
          <p role="status">正在读取任务列表…</p>
        ) : tasks.isError ? (
          <div className="flex flex-col items-start gap-2">
            <p role="alert">
              任务列表读取失败，请重试；连接失效时请刷新蜜蜂家校连接。
            </p>
            <Button
              variant="outline"
              disabled={busy || tasks.isFetching}
              onClick={refreshTasks}
            >
              重试任务列表
            </Button>
          </div>
        ) : (
          <>
            <ul
              aria-label="蜜蜂家校已有任务列表"
              className="flex flex-col gap-2 min-w-0"
            >
              {tasks.data.items.map((t) => (
                <li key={t.id} className="min-w-0">
                  <Button
                    aria-label={`查看任务：${t.title}`}
                    aria-pressed={taskId === t.id}
                    variant={taskId === t.id ? 'secondary' : 'outline'}
                    className="h-auto w-full flex-col items-start gap-2 whitespace-normal px-4 py-3 text-left"
                    disabled={busy}
                    onClick={() => select(t.id)}
                  >
                    <span className="font-medium break-words w-full">
                      {t.title}
                    </span>
                    <span className="text-sm text-muted-foreground break-words w-full">
                      {taskKindText[t.kind]} · {t.classLabel} · {t.date}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t.state === 'unverified'
                        ? '模板未确认 · 只读查看'
                        : t.state === 'submitted'
                          ? '已提交 · 只读查看'
                          : t.state === 'closed'
                            ? '已结束 · 只读查看'
                            : t.state === 'unsupported'
                              ? '题型暂不支持提交 · 可查看'
                              : 'expiresAt' in t && t.expiresAt <= Date.now()
                                ? '已过期 · 只读查看'
                                : '可查看任务要求'}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            {tasks.data.items.length === 0 && <p>暂无未提交任务。</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy || pageIndex === 0}
                onClick={() => move(pageIndex - 1)}
              >
                上一页任务
              </Button>
              <Button
                variant="outline"
                disabled={busy || !tasks.data.nextCursor}
                onClick={() => {
                  setCursors([
                    ...cursors.slice(0, pageIndex + 1),
                    tasks.data.nextCursor!,
                  ]);
                  move(pageIndex + 1);
                }}
              >
                下一页任务
              </Button>
            </div>
          </>
        )}
      </section>
      {taskId &&
        !tasks.isError &&
        !tasks.isPending &&
        (task.isPending ? (
          <p role="status">正在读取任务要求…</p>
        ) : task.isError ? (
          <p role="alert">任务详情读取失败，请重新选择。</p>
        ) : (
          <>
            <p className="text-sm">
              {taskKindText[task.data.kind]} · {task.data.date} ·{' '}
              {task.data.title}
            </p>
            {'readOnly' in task.data ? (
              <>
                {task.data.description && (
                  <p className="text-sm whitespace-pre-wrap break-words">
                    {task.data.description}
                  </p>
                )}
                <p role="status">模板未确认，仅供查看，不能预览或提交。</p>
              </>
            ) : !eligible ? (
              <p role="status">
                该任务已提交、关闭、过期或题型不支持，仅供查看。
              </p>
            ) : null}
            {template?.questions.map((q) => (
              <fieldset
                key={q.id}
                disabled={busy || !eligible}
                className="border rounded-lg p-3 flex flex-col gap-2 min-w-0"
              >
                <legend className="px-1">
                  {q.label}（{q.kind === 'image' ? '图片' : '录音'}，
                  {q.required ? '必填' : '选填'}，最多 {q.maxFiles} 个）
                </legend>
                <p className="text-xs text-muted-foreground break-all">
                  支持 {q.mimeTypes.join('、')}，单个最大{' '}
                  {Math.round(q.maxBytes / 1024 / 1024)} MiB
                </p>
                {(report?.attachments ?? []).map(
                  (file, index) =>
                    file.kind === q.kind &&
                    file.state === 'available' && (
                      <label
                        className="flex items-center gap-2 py-2"
                        key={index}
                      >
                        <input
                          type="checkbox"
                          aria-label={`${q.label}：${file.kind === 'image' ? '图片' : '录音'} ${index + 1}`}
                          checked={mapping[q.id]?.includes(index) ?? false}
                          disabled={
                            !mapping[q.id]?.includes(index) &&
                            (mapping[q.id]?.length ?? 0) >= q.maxFiles
                          }
                          onChange={(event) => {
                            reset();
                            setMapping({
                              ...mapping,
                              [q.id]: event.target.checked
                                ? [...(mapping[q.id] ?? []), index]
                                : mapping[q.id].filter((i) => i !== index),
                            });
                          }}
                        />
                        {file.kind === 'image' ? '图片' : '录音'} {index + 1}
                      </label>
                    ),
                )}
              </fieldset>
            ))}
          </>
        ))}
      {!preview && !result && (
        <Button
          disabled={busy || !eligible || !report || !complete}
          onClick={() => void prepare()}
        >
          {busy ? '正在核对…' : '预览提交到蜜蜂家校'}
        </Button>
      )}
      {preview && (
        <section
          aria-label="确认提交到蜜蜂家校"
          className="rounded-lg border p-4 flex flex-col gap-3"
        >
          <h4 className="font-medium">核对本次作答提交</h4>
          <p>
            {preview.summary.sourceChild} → {preview.summary.account} ·{' '}
            {preview.summary.student}
          </p>
          <p>
            {preview.summary.task.classLabel} · {preview.summary.task.title} ·{' '}
            {preview.summary.task.date}
          </p>
          <p className="text-sm">
            源作业日期：{preview.summary.source.date}
            。确认后将上传以下材料并提交到已选任务。
          </p>
          <ul className="list-disc pl-5">
            {preview.summary.bindings.map((b) => {
              const q = preview.summary.task.questions.find(
                (q) => q.id === b.questionId,
              )!;
              return (
                <li key={b.questionId}>
                  {q.label}：{q.kind === 'image' ? '图片' : '录音'}{' '}
                  {b.indexes.map((i) => i + 1).join('、')}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={reset}>
              取消蜜蜂家校提交
            </Button>
            <Button
              disabled={
                busy || !writes || !eligible || preview.expiresAt <= Date.now()
              }
              onClick={() => void confirm()}
            >
              确认上传并提交到蜜蜂家校
            </Button>
          </div>
        </section>
      )}
      {result && <p role="status">{resultText[result.status]}</p>}
      {message && <p role="alert">{message}</p>}
      <section
        aria-label="蜜蜂家校提交记录"
        className="border-t pt-3 flex flex-col gap-2"
      >
        <div className="flex flex-wrap justify-between gap-2">
          <h4>提交记录</h4>
          <Button
            variant="outline"
            disabled={busy || records.isFetching}
            onClick={() => void records.refetch()}
          >
            刷新提交记录
          </Button>
        </div>
        {records.isError ? (
          <p role="alert">提交记录读取失败，请刷新核对。</p>
        ) : (
          (records.data?.items ?? [])
            .filter(
              (r) =>
                r.summary.source.id === item.id &&
                r.summary.source.date === item.date,
            )
            .map((r) => (
              <p key={r.id} className="text-sm">
                {r.summary.task.title} · {r.summary.task.date}：
                {resultText[r.status]}
              </p>
            ))
        )}
      </section>
    </div>
  );
}
