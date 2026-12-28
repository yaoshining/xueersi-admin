import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  History,
  LayoutGrid,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { Homework } from '@xueersi/contracts';
import { BookScene } from '@/components/workbench/book-scene';
import { StatePanel } from '@/components/workbench/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { businessToday, dateLabel, shiftDate, weekDates } from './model';
import type { HomeworkContext } from './report-and-delete';
import { DailyTasks, ThreeDayBoard } from './schedule-tasks';
import { TaskDetail } from './task-detail';

type ScheduleProps = {
  items: Homework[];
  date: string;
  dates: string[];
  setDate: (value: string) => void;
  setBoard: (value: boolean) => void;
  href: (path: string, change?: Record<string, string>) => string;
  back: string;
  taskId?: string;
  boardDate?: string;
  demo: boolean;
  setDemo: (value: boolean) => void;
  state: 'pending' | 'success' | 'error' | 'disconnected' | 'connection-error';
  retry: () => void;
  context?: HomeworkContext;
};

function ScheduleToolbar({
  date,
  setDate,
  setBoard,
  board,
  today,
}: Pick<ScheduleProps, 'date' | 'setDate' | 'setBoard'> & {
  board: boolean;
  today: string;
}) {
  return (
    <div className="calendar-panel">
      <div className="calendar-toolbar">
        <ToggleGroup
          aria-label="作业视图"
          className="view-switch"
          value={[board ? 'board' : 'daily']}
          onValueChange={(values) => {
            if (values[0]) setBoard(values[0] === 'board');
          }}
        >
          <ToggleGroupItem value="daily">
            <ClipboardCheck aria-hidden="true" />
            日清单
          </ToggleGroupItem>
          <ToggleGroupItem value="board">
            <LayoutGrid aria-hidden="true" />
            三日看板
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="week-controls">
          <Button
            variant="ghost"
            size="icon-touch"
            aria-label="上一周"
            onClick={() => setDate(shiftDate(date, -7))}
          >
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="touch" onClick={() => setDate(today)}>
            今天
          </Button>
          <Button
            variant="ghost"
            size="icon-touch"
            aria-label="下一周"
            onClick={() => setDate(shiftDate(date, 7))}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <ToggleGroup
        value={[date]}
        onValueChange={(values) => {
          if (values[0]) setDate(values[0]);
        }}
        className="week-strip"
        aria-label="作业日期"
      >
        {weekDates(date).map((day, i) => (
          <ToggleGroupItem
            key={day}
            value={day}
            aria-label={dateLabel(day)}
            aria-current={day === today ? 'date' : undefined}
          >
            <small>周{'一二三四五六日'[i]}</small>
            <span>{Number(day.slice(8))}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

export function Schedule({
  items,
  date,
  dates,
  setDate,
  setBoard,
  href,
  back,
  taskId,
  boardDate,
  demo,
  setDemo,
  state,
  retry,
  context,
}: ScheduleProps) {
  const [closed, setClosed] = useState(false);
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const today = businessToday();
  const board = dates.length === 3;
  const active = taskId
    ? items.find((item) => encodeURIComponent(item.id) === taskId)
    : board || closed
      ? undefined
      : (items.find((item) => item.status === 'pending') ?? items[0]);
  const taskLink = (item: Homework) =>
    href(`/homework/${encodeURIComponent(item.id)}`, {
      date: item.date,
      boardDate: board ? date : (boardDate ?? ''),
    });
  function close() {
    setClosed(true);
    if (taskId) navigate(back, { replace: true });
  }
  const unavailable = taskId && !active;
  function renderTasks() {
    if (state === 'pending')
      return (
        <div
          role="status"
          aria-label="正在加载作业"
          className="flex flex-col gap-4"
        >
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      );
    if (state === 'connection-error' || state === 'disconnected')
      return (
        <StatePanel
          title={
            state === 'connection-error'
              ? '暂时无法确认连接'
              : '先看看每天的安排'
          }
          description={
            state === 'connection-error'
              ? '请检查本机服务后重试，或先查看合成数据。'
              : '连接账号后，可在这里查看孩子的作业。也可以先用合成数据体验工作台。'
          }
        >
          {state === 'connection-error' && (
            <Button size="touch" onClick={retry}>
              重新检查连接
            </Button>
          )}
          <Button
            size="touch"
            variant={state === 'connection-error' ? 'outline' : 'default'}
            onClick={() => setDemo(true)}
          >
            查看演示作业
          </Button>
        </StatePanel>
      );
    if (state === 'error')
      return (
        <StatePanel
          title={demo ? '演示数据加载失败' : '真实作业读取失败'}
          description={
            demo
              ? '请确认本机服务已启动，然后重试。'
              : '请重试；若会话已失效，请在官网重新登录并交接本机服务。'
          }
        >
          <Button variant="outline" size="touch" onClick={retry}>
            重新加载
          </Button>
        </StatePanel>
      );
    if (unavailable)
      return (
        <StatePanel
          title="未找到这条作业"
          description="请返回列表重新选择日期与孩子。"
        />
      );
    if (board)
      return (
        <ThreeDayBoard
          dates={dates}
          items={items}
          today={today}
          taskLink={taskLink}
          draftLink={href('/drafts/new', { date: dates[2] })}
        />
      );
    if (!items.length)
      return (
        <StatePanel
          title="这一天还没有作业"
          description="换个日期或孩子看看，也可以整理一份新的草稿。"
        />
      );
    return (
      <>
        <DailyTasks items={items} active={active} taskLink={taskLink} />
        <footer className="schedule-sync">
          <span>
            {demo
              ? '合成示例 · 未向学习机发送作业'
              : '官方作业列表 · 以当前回读结果为准'}
          </span>
          <Button
            variant="outline"
            size="touch"
            render={<Link to={href('/sync')} />}
          >
            <History data-icon="inline-start" />
            查看记录
          </Button>
        </footer>
      </>
    );
  }
  const weekday = dateLabel(date).slice(-1);

  return (
    <div className="schedule">
      <header className="schedule-heading">
        <div className="schedule-title">
          <BookScene />
          <h1>作业安排</h1>
          <time dateTime={date}>
            <span className="date-year">{date.slice(0, 4)} 年 </span>
            {Number(date.slice(5, 7))} 月 {Number(date.slice(8))} 日
            <span className="weekday">周{weekday}</span>
          </time>
        </div>
        <div className="schedule-actions">
          <Button
            size="touch"
            render={<Link to={href('/drafts/new')} />}
            className="create-button"
          >
            <Plus data-icon="inline-start" />
            {date === today ? '整理今天的作业' : '整理当天的作业'}
          </Button>
          {context && (
            <Button
              size="icon-touch"
              variant="outline"
              aria-label="刷新作业"
              onClick={retry}
              disabled={state === 'pending'}
            >
              <RefreshCw />
            </Button>
          )}
        </div>
      </header>
      {notice && (
        <p role="status" className="schedule-notice">
          {notice}
        </p>
      )}
      <div className="schedule-columns" data-detail={!!active || undefined}>
        <div
          className={unavailable ? 'detail-unavailable' : 'schedule-primary'}
        >
          {unavailable ? (
            <Button variant="ghost" size="touch" render={<Link to={back} />}>
              <ArrowLeft data-icon="inline-start" />
              返回作业列表
            </Button>
          ) : (
            <ScheduleToolbar
              date={date}
              setDate={setDate}
              setBoard={setBoard}
              board={board}
              today={today}
            />
          )}
          {renderTasks()}
        </div>
        {active && (
          <TaskDetail
            item={active}
            context={context}
            demo={demo}
            back={taskId ? back : undefined}
            close={close}
            onDeleted={() => {
              setNotice('作业已删除，官方列表回读确认已移除。');
              close();
            }}
          />
        )}
      </div>
    </div>
  );
}
