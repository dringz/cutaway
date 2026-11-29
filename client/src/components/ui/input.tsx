import * as React from 'react';
import { cn } from '@/lib/utils';

export const inputBaseClass =
  'rounded-md border border-line bg-surface-2/70 text-[12.5px] text-fg-1 placeholder:text-fg-3 transition-colors duration-100 focus:outline-none focus:border-accent disabled:cursor-not-allowed disabled:opacity-40';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(inputBaseClass, 'h-[var(--control-sm)] w-full px-2.5', className)}
      {...props}
    />
  ),
);

Input.displayName = 'Input';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(inputBaseClass, 'w-full px-2.5 py-2 resize-y', className)}
      {...props}
    />
  ),
);

Textarea.displayName = 'Textarea';
