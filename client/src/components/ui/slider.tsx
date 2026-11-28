import * as React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '@/lib/utils';

export type SliderProps = React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>;

export const Slider = React.forwardRef<
  React.ComponentRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, ...props }, ref) => (
  <SliderPrimitive.Root
    ref={ref}
    className={cn(
      'relative flex w-full touch-none select-none items-center py-1.5 cursor-pointer',
      'data-[disabled]:opacity-40 data-[disabled]:pointer-events-none',
      className,
    )}
    {...props}
  >
    <SliderPrimitive.Track className="relative h-[3px] w-full grow overflow-hidden rounded-full bg-[#2A2A30]">
      <SliderPrimitive.Range className="absolute h-full bg-[#ECECEF]/80" />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb
      className={cn(
        'block h-3 w-3 rounded-[2px] border border-[#52525C] bg-[#ECECEF] shadow-sm transition-transform',
        'hover:scale-110 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]',
      )}
    />
  </SliderPrimitive.Root>
));

Slider.displayName = SliderPrimitive.Root.displayName;
