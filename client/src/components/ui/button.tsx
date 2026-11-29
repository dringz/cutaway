import * as React from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'outline' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  default: 'bg-surface-2 text-fg-1 hover:bg-surface-3',
  primary: 'bg-accent text-white hover:bg-accent-hover font-medium',
  ghost: 'bg-transparent text-fg-2 hover:bg-surface-3 hover:text-fg-1',
  outline: 'bg-transparent text-fg-1 border border-line-strong hover:bg-surface-2/60',
  danger: 'bg-cut/14 text-cut hover:bg-cut/22',
};

const sizeClasses: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-[12px] rounded-sm gap-1',
  sm: 'h-[var(--control-sm)] px-2.5 text-[12px] rounded-sm gap-1.5',
  md: 'h-[var(--control-md)] px-3 text-[13px] rounded-md gap-1.5',
  icon: 'h-[var(--control-md)] w-[var(--control-md)] p-0 rounded-sm',
  'icon-sm': 'h-[var(--control-sm)] w-[var(--control-sm)] p-0 rounded-sm',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'sm', type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center whitespace-nowrap transition-colors duration-100 select-none cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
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
