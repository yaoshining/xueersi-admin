import { useRef, type ReactNode } from 'react';
import { gsap } from 'gsap';
import { useGSAP } from '@gsap/react';
import { BookOpen, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
gsap.registerPlugin(useGSAP);
export function MotionContent({
  children,
  identity,
}: {
  children: ReactNode;
  identity: string;
}) {
  const scope = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.fromTo(
          scope.current,
          { y: 6, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.22,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          },
        );
      });
      return () => mm.revert();
    },
    { scope, dependencies: [identity], revertOnUpdate: true },
  );
  return (
    <div ref={scope} data-motion-content className="motion-content">
      {children}
    </div>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true" />
      <strong>学伴</strong>
    </div>
  );
}
export function Choice({
  label,
  value,
  onChange,
  options,
  icon: Icon,
  prefix,
  disabled = false,
  id,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  icon?: LucideIcon;
  prefix?: ReactNode;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v);
      }}
      disabled={disabled}
    >
      <SelectTrigger id={id} aria-label={label} size="touch" className="w-full">
        {prefix}
        {Icon && <Icon aria-hidden="true" />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
export function StatusBadge({
  tone,
  children,
}: {
  tone: 'success' | 'warning' | 'error' | 'info';
  children: ReactNode;
}) {
  return (
    <Badge variant="secondary" className="status-badge" data-tone={tone}>
      {children}
    </Badge>
  );
}

export function StatePanel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Empty className="min-h-64">
      <EmptyHeader>
        <BookOpen className="size-10 text-primary" aria-hidden="true" />
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}
