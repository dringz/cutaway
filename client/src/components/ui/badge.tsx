import * as React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'neutral' | 'amber' | 'crimson' | 'emerald' | 'outline';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-[#1E1E22] text-[#9A9AA4] border-[#2A2A30]',
  amber: 'bg-[#F59E0B]/12 text-[#F59E0B] border-[#F59E0B]/30',
  crimson: 'bg-[#DC4C4C]/12 text-[#E87171] border-[#DC4C4C]/35',
  emerald: 'bg-[#22C55E]/12 text-[#4ADE80] border-[#22C55E]/30',
  outline: 'bg-transparent text-[#9A9AA4] border-[#2A2A30]',
};

export function Badge({ className, variant = 'neutral', ...props }: BadgeProps): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[11px] leading-none font-medium',
        variantClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
