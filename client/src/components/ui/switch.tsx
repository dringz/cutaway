import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      'peer inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full border border-[#383840] bg-[#1E1E22] transition-colors',
      'data-[state=checked]:border-[#F59E0B]/60 data-[state=checked]:bg-[#F59E0B]/25',
      'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]',
      'disabled:cursor-not-allowed disabled:opacity-40',
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        'pointer-events-none block h-2.5 w-2.5 rounded-full bg-[#9A9AA4] transition-transform',
        'translate-x-[2px] data-[state=checked]:translate-x-[14px] data-[state=checked]:bg-[#F59E0B]',
      )}
    />
  </SwitchPrimitive.Root>
));

Switch.displayName = SwitchPrimitive.Root.displayName;
