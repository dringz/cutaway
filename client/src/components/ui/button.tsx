import * as React from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'outline' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  default:
    'bg-[#1E1E22] text-[#ECECEF] border border-[#2A2A30] hover:bg-[#27272C] hover:border-[#383840]',
  primary:
    'bg-[#ECECEF] text-[#0E0E10] border border-[#ECECEF] hover:bg-[#DCDCE2] font-medium',
  ghost:
    'bg-transparent text-[#9A9AA4] border border-transparent hover:bg-[#222227] hover:text-[#ECECEF]',
  outline:
    'bg-transparent text-[#ECECEF] border border-[#2A2A30] hover:bg-[#1E1E22] hover:border-[#383840]',
  danger:
    'bg-[#DC4C4C]/15 text-[#F07171] border border-[#DC4C4C]/40 hover:bg-[#DC4C4C]/25 hover:text-[#FCA5A5]',
};

const sizeClasses: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-[11px] rounded-[4px] gap-1',
  sm: 'h-7 px-2.5 text-[12px] rounded-[4px] gap-1.5',
  md: 'h-8 px-3 text-[12px] rounded-[5px] gap-1.5',
  icon: 'h-7 w-7 p-0 rounded-[4px]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'sm', type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center whitespace-nowrap transition-colors duration-100 select-none cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]',
          'disabled:pointer-events-none disabled:opacity-40',
          variantClasses[variant],
          sizeClasses[size],
          className,
        )}
        {...props}
      />
    );
  },
);

Button.displayName = 'Button';
