import * as React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant =
  | 'neutral'
  | 'accent'
  | 'amber'
  | 'crimson'
  | 'emerald'
  | 'outline';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-surface-2 text-fg-2 border-line',
  accent: 'bg-accent-soft text-accent border-accent/25',
  amber: 'bg-warning/12 text-warning border-warning/25',
  crimson: 'bg-cut/12 text-cut border-cut/25',
  emerald: 'bg-success/12 text-success border-success/25',
  outline: 'bg-transparent text-fg-2 border-line-strong',
};

export function Badge({
  className,
  variant = 'neutral',
  ...props
}: BadgeProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] leading-tight font-medium',
        variantClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
