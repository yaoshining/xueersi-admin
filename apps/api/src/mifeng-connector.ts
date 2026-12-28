import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { MifengContext, MifengTask } from '@xueersi/contracts';

/** 管理员提供的私有运输只接收目标上下文及作答字节，不接收源凭据/URL。 */
type TargetCall = { context: MifengContext; signal: AbortSignal };
/** 仅关联源会话的不透明引用，不能包含来源认证或媒体地址。 */
export type MifengSourceContext = {
  sessionId: string;
  childId: string;
  deviceId: string;
};
export interface MifengTransport {
  /** 只读能力独立于进程写入开关；声明后不能进行媒体上传或作答提交。 */
  readonly readOnly?: true;
  connection(): unknown;
  /** 两个选择方法须同时提供；旧模块可同时省略。 */
  students?(input: {
    source: MifengSourceContext;
    signal: AbortSignal;
  }): Promise<unknown>;
  selectStudent?(input: {
    studentRef: string;
    revision: string;
    source: MifengSourceContext;
    signal: AbortSignal;
  }): Promise<unknown>;
  listTasks(input: TargetCall & { cursor?: string }): Promise<unknown>;
  task(input: TargetCall & { taskId: string }): Promise<unknown>;
  upload(
    input: TargetCall & {
      task: MifengTask;
      questionId: string;
      kind: 'image' | 'audio';
      mimeType: string;
      bytes: Uint8Array;
      requestId: string;
    },
  ): Promise<{ ref: string }>;
  submit(
    input: TargetCall & {
      task: MifengTask;
      requestId: string;
      answers: { questionId: string; refs: string[] }[];
    },
  ): Promise<'accepted' | 'rejected'>;
  /** true 必须表示已按账号/学生/任务/日期及本次作答核对匹配，不能只检查任意“已提交”。 */
  verify(
    input: TargetCall & { task: MifengTask; requestId: string },
  ): Promise<boolean>;
  close?(): void;
}

export async function loadMifengConnector(
  modulePath?: string,
): Promise<MifengTransport | undefined> {
  if (!modulePath) return undefined;
  try {
    if (!isAbsolute(modulePath)) throw Error();
    const module = (await import(pathToFileURL(modulePath).href)) as {
      createMifengTransport?: () => MifengTransport;
    };
    if (typeof module.createMifengTransport !== 'function') throw Error();
    const transport = module.createMifengTransport();
    if (
      !['connection', 'listTasks', 'task', 'upload', 'submit', 'verify'].every(
        (key) => typeof transport[key as keyof MifengTransport] === 'function',
      )
    )
      throw Error();
    if (
      (transport.students !== undefined ||
        transport.selectStudent !== undefined) &&
      (typeof transport.students !== 'function' ||
        typeof transport.selectStudent !== 'function')
    )
      throw Error();
    return transport;
  } catch {
    throw Error('蜜蜂家校私有连接加载失败，请检查本机模块配置');
  }
}
