import type { Homework } from '@xueersi/contracts';
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  Image,
  Mic,
  Paperclip,
  Video,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { dateLabel, subjects } from './model';
import { HomeworkActions, type HomeworkContext } from './report-and-delete';
import { SubjectIcon, requirementLabel, targetLabel } from './task-info';

export function TaskDetail({
  item,
  back,
  close,
  demo,
  context,
  onDeleted,
}: {
  item: Homework;
  back?: string;
  close: () => void;
  demo: boolean;
  context?: HomeworkContext;
  onDeleted: () => void;
}) {
  const subject = subjects[item.subject];
  const title =
    demo && item.id === 'demo-reading' ? '阅读作业' : `${subject}作业`;
  const requirementIcon = {
    image: Image,
    audio: Mic,
    video: Video,
    'audio-or-video': Video,
    none: Paperclip,
  };
  const fields = [
    { icon: Clock, label: '目标时长', value: targetLabel(item.targetMinutes) },
    {
      icon: requirementIcon[item.submissionRequirement ?? 'none'],
      label: '提交要求',
      value: requirementLabel(item.submissionRequirement),
    },
    { icon: CalendarDays, label: '作业日期', value: dateLabel(item.date) },
  ];
  return (
    <section aria-label="作业详情" className="detail-region">
      {back && (
        <div className="detail-navigation">
          <Button variant="ghost" size="touch" render={<Link to={back} />}>
            <ArrowLeft data-icon="inline-start" />
            返回作业列表
          </Button>
          <h1>作业详情</h1>
        </div>
      )}
      <Card className="task-detail-card">
        <CardHeader>
          <div className="detail-kicker">
            <SubjectIcon subject={item.subject} />
            {subject}
            <span data-status={item.status}>
              · {item.status === 'completed' ? '已完成' : '待完成'}
            </span>
          </div>
          <CardAction className="desktop-detail-close">
            <Button
              variant="ghost"
              size="icon-touch"
              aria-label="关闭详情"
              onClick={close}
            >
              <X />
            </Button>
          </CardAction>
          <CardTitle className="col-start-1">
            <h2>{title}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="detail-body">
          <p className="task-content">{item.content}</p>
          <dl className="task-facts">
            {fields.map(({ icon: Icon, label, value }) => (
              <div key={label}>
                <dt>
                  <Icon aria-hidden="true" />
                  {label}
                </dt>
                <dd>{value ?? '未提供或暂不支持'}</dd>
              </div>
            ))}
          </dl>
          {!demo && context && (
            <HomeworkActions
              key={`${context.sessionId}-${item.id}-${item.date}`}
              item={item}
              context={context}
              onDeleted={onDeleted}
            />
          )}
        </CardContent>
        <CardFooter>
          {demo
            ? '合成示例 · 由家长整理'
            : context?.canDelete
              ? '官方作业 · 操作需确认'
              : '官方作业 · 只读'}
        </CardFooter>
      </Card>
      {demo && back && (
        <p className="detail-mode">演示模式 · 全部内容均为合成数据</p>
      )}
    </section>
  );
}
