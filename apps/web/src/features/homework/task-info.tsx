import { BookOpen, Calculator, CaseSensitive, NotebookPen } from 'lucide-react';
import type { Homework } from '@xueersi/contracts';
import { requirementOptions } from './model';

const icons = {
  chinese: BookOpen,
  math: Calculator,
  english: CaseSensitive,
  other: NotebookPen,
};

export function SubjectIcon({ subject }: { subject: Homework['subject'] }) {
  const Icon = icons[subject];
  return (
    <span className="subject-icon" data-subject={subject} aria-hidden="true">
      <Icon />
    </span>
  );
}

export function targetLabel(minutes: Homework['targetMinutes']) {
  if (minutes == null) return null;
  return minutes === 0 ? '不限' : `${minutes} 分钟`;
}

export function requirementLabel(value: Homework['submissionRequirement']) {
  return requirementOptions.find((option) => option.value === value)?.label;
}

export function taskOptions(item: Homework) {
  const requirement = requirementLabel(item.submissionRequirement);
  return [
    item.targetMinutes === 0 ? '时长不限' : targetLabel(item.targetMinutes),
    requirement === '不限' ? '形式不限' : requirement && `${requirement}提交`,
  ]
    .filter(Boolean)
    .join(' · ');
}
