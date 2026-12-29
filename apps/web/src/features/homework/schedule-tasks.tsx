import type { Homework } from '@xueersi/contracts';
import { ChevronRight, CircleCheck, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { daySummary, orderedDayTasks } from './calendar-model';
import { dateLabel, pendingTargetMinutes, shiftDate, subjects } from './model';
import { SubjectIcon, targetLabel, taskOptions } from './task-info';

type TaskListProps = {
  items: Homework[];
  taskLink: (item: Homework) => string;
};

export function DailyTasks({
  items,
  taskLink,
  active,
}: TaskListProps & { active?: Homework }) {
  const total = pendingTargetMinutes(items);
  return (
    <div className="task-groups">
      {(['pending', 'completed'] as const).map((status) => {
        const group = items.filter((item) => item.status === status);
        const done = status === 'completed';
        const label = done ? '已完成' : '待完成';
        return (
          <section
            key={status}
            className="task-group"
            aria-label={label + '作业'}
          >
            <header>
              <h2>
                {label}
                <Badge variant="secondary">{group.length}</Badge>
              </h2>
              {!done && total != null && <span>目标时长共 {total} 分钟</span>}
            </header>
            <ul>
              {group.map((item) => {
                const meta = [subjects[item.subject], taskOptions(item)]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <li key={item.id}>
                    <Link
                      className="task-row"
                      to={taskLink(item)}
                      aria-label={`查看作业：${item.content}`}
                      aria-description={meta + '，' + label}
                      aria-current={active?.id === item.id ? 'true' : undefined}
                      data-status={status}
                    >
                      <SubjectIcon subject={item.subject} />
                      <div className="task-row-content">
                        <p>{item.content}</p>
                        <small>{meta}</small>
                      </div>
                      {done ? (
                        <CircleCheck className="task-done" aria-hidden="true" />
                      ) : (
                        <ChevronRight aria-hidden="true" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function dayLabel(day: string, today: string) {
  if (day === today) return '今天';
  if (day === shiftDate(today, -1)) return '昨天';
  if (day === shiftDate(today, 1)) return '明天';
  return dateLabel(day).slice(-2);
}

export function ThreeDayBoard({
  items,
  taskLink,
  dates,
  today,
  draftLink,
}: TaskListProps & { dates: string[]; today: string; draftLink: string }) {
  return (
    <section className="three-day-board" aria-label="三日看板">
      {dates.map((day, index) => {
        const { state, completed, total } = daySummary(items, day, today);
        return (
          <article
            key={day}
            aria-label={dateLabel(day)}
            data-state={state}
            data-center={index === 1 || undefined}
          >
            <header>
              <h2>
                {dayLabel(day, today)}
                <time dateTime={day}>{day.slice(5).replace('-', '.')}</time>
              </h2>
              {total > 0 && (
                <span>
                  {state === 'missed' ? '有遗漏 · ' : '已完成 '}
                  {completed} / {total}
                </span>
              )}
            </header>
            {!total ? (
              <p className="board-empty">暂无作业</p>
            ) : (
              <ul>
                {orderedDayTasks(items, day).map((item) => {
                  const done = item.status === 'completed';
                  const status = done
                    ? '已完成'
                    : state === 'missed'
                      ? '有遗漏'
                      : '待完成';
                  const meta = taskOptions(item);
                  return (
                    <li key={item.id}>
                      <Link
                        to={taskLink(item)}
                        className="board-task"
                        data-status={item.status}
                        aria-label={`查看作业：${item.content}`}
                        aria-description={`${subjects[item.subject]}，${status} ${meta}`}
                      >
                        <SubjectIcon subject={item.subject} />
                        <span className="board-subject">
                          {subjects[item.subject]}
                        </span>
                        {!done &&
                          state !== 'missed' &&
                          !!item.targetMinutes && (
                            <span className="board-minutes">
                              {targetLabel(item.targetMinutes)}
                            </span>
                          )}
                        <span className="board-status">{status}</span>
                        <p>{item.content}</p>
                        {meta && <small>{meta}</small>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {index === 2 && (
              <Button
                variant="outline"
                size="touch"
                render={<Link to={draftLink} />}
              >
                <Plus data-icon="inline-start" />
                新建作业草稿
              </Button>
            )}
          </article>
        );
      })}
    </section>
  );
}
