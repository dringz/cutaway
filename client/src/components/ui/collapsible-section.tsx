import * as React from 'react';
import * as CollapsiblePrimitive from '@radix-ui/react-collapsible';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export const Collapsible = CollapsiblePrimitive.Root;
export const CollapsibleTrigger = CollapsiblePrimitive.CollapsibleTrigger;
export const CollapsibleContent = CollapsiblePrimitive.CollapsibleContent;

export interface CollapsibleSectionProps {
  title: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  indicator?: boolean;
  indicatorLabel?: string;
  trailing?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}

export function CollapsibleSection({
  title,
  open,
  defaultOpen = true,
  onOpenChange,
  indicator = false,
  indicatorLabel,
  trailing,
  className,
  contentClassName,
  children,
}: CollapsibleSectionProps): React.JSX.Element {
  return (
    <CollapsiblePrimitive.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
      className={cn('group/collapsible flex flex-col', className)}
    >
      <div className="flex items-center justify-between gap-2">
        <CollapsiblePrimitive.CollapsibleTrigger
          className={cn(
            'flex flex-1 min-w-0 items-center gap-1.5 rounded-sm py-1 text-left text-[13px] font-semibold text-fg-1',
            'cursor-pointer select-none transition-colors hover:text-fg-1/90',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
          )}
        >
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 text-fg-3 transition-transform duration-150 group-data-[state=open]/collapsible:rotate-90"
            strokeWidth={1.75}
          />
          <span className="truncate">{title}</span>
          {indicator &&
            (indicatorLabel ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    aria-label={indicatorLabel}
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                  />
                </TooltipTrigger>
                <TooltipContent side="top">{indicatorLabel}</TooltipContent>
              </Tooltip>
            ) : (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            ))}
        </CollapsiblePrimitive.CollapsibleTrigger>
        {trailing && <div className="flex shrink-0 items-center gap-1">{trailing}</div>}
      </div>
      <CollapsiblePrimitive.CollapsibleContent
        className={cn('pt-2', contentClassName)}
      >
        {children}
      </CollapsiblePrimitive.CollapsibleContent>
    </CollapsiblePrimitive.Root>
  );
}
