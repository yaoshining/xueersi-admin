import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  BusinessDateSchema,
  ConnectionSchema,
  HealthSchema,
  SuccessSchema,
} from '@xueersi/contracts';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatePanel } from '@/components/workbench/shared';
import { Workspace } from '@/components/workbench/workspace';
import { getJson, mutateJson } from '@/lib/api';
import { useAgentTools } from '../agent/use-agent';
import { AgentReview } from '../agent/review';
import { BatchSyncPage } from './batch-sync';
import { TaskCalendar } from './calendar';
import { DraftList, DraftEditor } from './drafts';
import { businessToday, children, scheduleDates } from './model';
import { Schedule } from './schedule';
import { FamilyPage, SettingsPage } from './settings';
import { SyncPage } from './sync';
import { useHomework } from './use-homework';

export function HomeworkPage() {
  const location = useLocation();
  const agent = useAgentTools();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = businessToday();
  const date = BusinessDateSchema.safeParse(params.get('date')).success
    ? params.get('date')!
    : today;
  const demo = params.get('demo') === '1';
  const taskMatch = /^\/homework\/([^/]+)$/.exec(location.pathname);
  const editMatch = /^\/drafts\/([^/]+)\/edit$/.exec(location.pathname);
  const detail = !!taskMatch;
  const isSchedule = location.pathname === '/' || detail;
  const board = location.pathname === '/' && params.get('view') === 'board';
  const dates = scheduleDates(date, board);
  const start = dates[0],
    end = dates[dates.length - 1];
  const boardDate = detail
    ? BusinessDateSchema.safeParse(params.get('boardDate')).data
    : undefined;
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => getJson('/api/v1/health', HealthSchema),
  });
  const connection = useQuery({
    queryKey: ['connection'],
    queryFn: () => getJson('/api/v1/connection', ConnectionSchema),
    refetchInterval: 30000,
  });
  const connected =
    !connection.isError && connection.data?.status === 'connected'
      ? connection.data
      : null;
  const connectionPlaceholder = connection.isPending
    ? '读取中…'
    : connection.isError
      ? '状态未知'
      : undefined;
  const device = demo
    ? { value: 'example-t6', label: '示例 T6' }
    : (connected?.device ?? {
        value: 'unconnected-device',
        label: connectionPlaceholder ?? '请先连接学习机',
      });
  const childOptions = demo
    ? children
    : connected
      ? [connected.child]
      : [{ value: 'unconnected', label: connectionPlaceholder ?? '未连接' }];
  const current =
    childOptions.find((item) => item.value === params.get('child')) ??
    childOptions[0];
  const child = current.value;
  const homework = useHomework({
    child,
    date: start,
    endDate: end,
    sessionId: connected?.sessionId,
    demo,
    enabled: isSchedule,
  });
  const refetchConnection = connection.refetch;
  const pendingRemovalId =
    !connection.isError && connection.data?.status === 'disconnected'
      ? connection.data.pendingRemovalId
      : undefined;
  const removalInFlight = useRef(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState(false);
  async function disconnect() {
    const sessionId = pendingRemovalId ?? connected?.sessionId;
    if (demo || !sessionId || removalInFlight.current) return;
    removalInFlight.current = true;
    setDisconnecting(true);
    setDisconnectError(false);
    try {
      await mutateJson('/api/v1/session', 'DELETE', SuccessSchema, {
        sessionId,
      });
      await queryClient.cancelQueries({ queryKey: ['real-homework'] });
      queryClient.removeQueries({ queryKey: ['real-homework'] });
    } catch {
      setDisconnectError(true);
    } finally {
      await refetchConnection();
      removalInFlight.current = false;
      setDisconnecting(false);
    }
  }
  useEffect(() => {
    if (!demo && isSchedule && homework.isError) void refetchConnection();
  }, [
    demo,
    isSchedule,
    homework.errorUpdatedAt,
    homework.isError,
    refetchConnection,
  ]);
  useEffect(() => {
    if (connection.data?.status === 'disconnected')
      queryClient.removeQueries({ queryKey: ['real-homework'] });
  }, [connection.data?.status, queryClient]);
  const expired =
    connection.data?.status === 'disconnected' &&
    connection.data.reason === 'session-expired';
  function query(change: Record<string, string> = {}) {
    const next = new URLSearchParams(params);
    next.set('date', date);
    next.set('child', child);
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }
  function href(path: string, change: Record<string, string> = {}) {
    return `${path}?${query({ draft: '', boardDate: '', view: '', ...change })}`;
  }
  function updateFilters(change: Record<string, string>) {
    if (detail) navigate(href('/', change));
    else setParams(query(change));
  }
  const setDemo = (value: boolean) =>
    updateFilters({
      demo: value ? '1' : '',
      child: value ? children[0].value : (connected?.child.value ?? ''),
    });
  const mode = connection.isPending
    ? '正在读取连接状态'
    : connection.isError
      ? '连接状态读取失败'
      : connected
        ? connected.canWrite
          ? '真实账号 · 提交需确认'
          : '真实作业 · 只读'
        : expired
          ? '登录已失效，请重新登录官网并连接本机'
          : '尚未连接学而思账号';
  function renderPage() {
    if (isSchedule)
      return (
        <Schedule
          key={demo ? child : connected?.sessionId}
          dates={dates}
          back={href('/', boardDate ? { view: 'board', date: boardDate } : {})}
          setBoard={(value) => updateFilters({ view: value ? 'board' : '' })}
          context={
            !demo && connected
              ? {
                  childId: child,
                  sessionId: connected.sessionId,
                  canDelete: connected.canWrite,
                }
              : undefined
          }
          items={homework.isSuccess ? homework.data : []}
          date={date}
          setDate={(value) => updateFilters({ date: value })}
          href={href}
          taskId={taskMatch?.[1]}
          boardDate={boardDate}
          demo={demo}
          setDemo={setDemo}
          state={
            demo || connected
              ? homework.status
              : connection.isPending
                ? 'pending'
                : connection.isError
                  ? 'connection-error'
                  : 'disconnected'
          }
          retry={() =>
            void (demo || connected ? homework.refetch() : refetchConnection())
          }
        />
      );
    if (location.pathname === '/assistant')
      return (
        <AgentReview
          controller={agent.controller}
          status={agent.status}
          demo={demo}
        />
      );
    if (
      !demo &&
      connection.isPending &&
      (location.pathname.startsWith('/drafts') ||
        ['/calendar', '/family', '/settings'].includes(location.pathname))
    )
      return <p role="status">正在读取连接状态…</p>;
    if (location.pathname === '/calendar')
      return (
        <TaskCalendar
          date={date}
          setDate={(value) => updateFilters({ date: value })}
          child={child}
          sessionId={connected?.sessionId}
          demo={demo}
        />
      );
    const draftChild = demo ? child : connected?.child.value;
    if (location.pathname === '/drafts')
      return (
        <DraftList
          key={`${child}:${demo}:${connected?.sessionId}`}
          href={href}
          child={draftChild}
          childLabel={connected?.child.label}
          demo={demo}
        />
      );
    if (location.pathname === '/drafts/new' || editMatch) {
      // Cached identity is only for the local form, not authorization.
      const editorContext = demo
        ? current
        : connection.data?.status === 'connected'
          ? connection.data.child
          : undefined;
      const editorChild = editorContext ?? current;
      return (
        <DraftEditor
          key={`${location.pathname}:${demo}:${editorChild.value}`}
          href={href}
          id={editMatch?.[1]}
          date={date}
          child={editorChild.value}
          childOptions={demo ? childOptions : [editorChild]}
          draftChild={editorContext?.value}
        />
      );
    }
    if (location.pathname === '/sync/batch')
      return <BatchSyncPage key={location.search} href={href} demo={demo} />;
    if (location.pathname === '/sync')
      return <SyncPage key={location.search} href={href} demo={demo} />;
    if (location.pathname === '/family')
      return (
        <FamilyPage
          connected={connected}
          mode={mode}
          demo={demo}
          childLabel={current.label}
          deviceLabel={device.label}
        />
      );
    if (location.pathname === '/settings')
      return (
        <SettingsPage
          connected={connected}
          mode={mode}
          demo={demo}
          expired={expired}
          refresh={refetchConnection}
          familyLink={href('/family')}
          pendingRemoval={!!pendingRemovalId}
          disconnectError={disconnectError}
          disconnecting={disconnecting}
          disconnect={disconnect}
        />
      );
    return (
      <StatePanel title="页面不存在" description="这个地址没有对应的页面。">
        <Button variant="outline" size="touch" render={<Link to={href('/')} />}>
          <ArrowLeft data-icon="inline-start" />
          返回作业首页
        </Button>
      </StatePanel>
    );
  }
  return (
    <Workspace
      href={href}
      detail={detail}
      child={child}
      childOptions={childOptions}
      device={device}
      onChildChange={(value) => updateFilters({ child: value })}
      mode={mode}
      connected={!!connected}
      demo={demo}
      exitDemo={() => setDemo(false)}
      health={health.status}
    >
      {renderPage()}
    </Workspace>
  );
}
