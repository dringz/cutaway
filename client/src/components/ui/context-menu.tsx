import * as React from 'react';
import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import { Check, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export const ContextMenu = ContextMenuPrimitive.Root;
export const ContextMenuTrigger = ContextMenuPrimitive.Trigger;
export const ContextMenuGroup = ContextMenuPrimitive.Group;
export const ContextMenuPortal = ContextMenuPrimitive.Portal;
export const ContextMenuSub = ContextMenuPrimitive.Sub;
export const ContextMenuRadioGroup = ContextMenuPrimitive.RadioGroup;

export const ContextMenuSubTrigger = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubTrigger> & {
    inset?: boolean;
  }
>(({ className, inset, children, ...props }, ref) => (
  <ContextMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(
      'flex h-[30px] cursor-pointer select-none items-center gap-2 rounded-sm px-2.5 text-[13px] text-fg-1 outline-none',
      'data-[highlighted]:bg-menu-highlight data-[state=open]:bg-menu-highlight',
      'data-[disabled]:pointer-events-none data-[disabled]:text-fg-disabled',
      inset && 'pl-7',
      className,
    )}
    {...props}
  >
    {children}
    <ChevronRight className="ml-auto h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
  </ContextMenuPrimitive.SubTrigger>
));
ContextMenuSubTrigger.displayName = ContextMenuPrimitive.SubTrigger.displayName;

export const ContextMenuSubContent = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubContent>
>(({ className, alignOffset = -5, ...props }, ref) => (
  <ContextMenuPrimitive.Portal>
    <ContextMenuPrimitive.SubContent
      ref={ref}
      alignOffset={alignOffset}
      className={cn(
        'z-50 min-w-[180px] overflow-hidden rounded-md border border-line-strong bg-menu-bg p-1 text-fg-1 shadow-sm',
        className,
      )}
      {...props}
    />
  </ContextMenuPrimitive.Portal>
));
ContextMenuSubContent.displayName = ContextMenuPrimitive.SubContent.displayName;

export const ContextMenuContent = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Content>
>(({ className, ...props }, ref) => (
  <ContextMenuPrimitive.Portal>
    <ContextMenuPrimitive.Content
      ref={ref}
      className={cn(
        'z-50 min-w-[200px] overflow-hidden rounded-md border border-line-strong bg-menu-bg p-1 text-fg-1 shadow-sm',
        className,
      )}
      {...props}
    />
  </ContextMenuPrimitive.Portal>
));
ContextMenuContent.displayName = ContextMenuPrimitive.Content.displayName;

export const ContextMenuItem = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item> & {
    inset?: boolean;
    destructive?: boolean;
  }
>(({ className, inset, destructive, ...props }, ref) => (
  <ContextMenuPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex h-[30px] cursor-pointer select-none items-center gap-2 rounded-sm px-2.5 text-[13px] outline-none',
      destructive
        ? 'text-cut data-[highlighted]:bg-cut/18 data-[highlighted]:text-cut'
        : 'text-fg-1 data-[highlighted]:bg-menu-highlight data-[highlighted]:text-fg-1',
      'data-[disabled]:pointer-events-none data-[disabled]:text-fg-disabled',
      inset && 'pl-7',
      className,
    )}
    {...props}
  />
));
ContextMenuItem.displayName = ContextMenuPrimitive.Item.displayName;

export const ContextMenuCheckboxItem = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.CheckboxItem>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.CheckboxItem> & {
    /** Optional icon rendered in the standard icon slot when unchecked (replaces inset gutter). */
    icon?: React.ReactNode;
  }
>(({ className, children, checked, icon, ...props }, ref) => (
  <ContextMenuPrimitive.CheckboxItem
    ref={ref}
    checked={checked}
    className={cn(
      'relative flex h-[30px] cursor-pointer select-none items-center gap-2 rounded-sm text-[13px] text-fg-1 outline-none',
      icon ? 'px-2.5' : 'pl-7 pr-2.5',
      'data-[highlighted]:bg-menu-highlight data-[highlighted]:text-fg-1',
      'data-[disabled]:pointer-events-none data-[disabled]:text-fg-disabled',
      className,
    )}
    {...props}
  >
    {icon ? (
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
        {checked === true ? (
          <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
        ) : (
          icon
        )}
      </span>
    ) : (
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        <ContextMenuPrimitive.ItemIndicator>
          <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
        </ContextMenuPrimitive.ItemIndicator>
      </span>
    )}
    {children}
  </ContextMenuPrimitive.CheckboxItem>
));
ContextMenuCheckboxItem.displayName = ContextMenuPrimitive.CheckboxItem.displayName;

export const ContextMenuRadioItem = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <ContextMenuPrimitive.RadioItem
    ref={ref}
    className={cn(
      'relative flex h-[30px] cursor-pointer select-none items-center gap-2 rounded-sm pl-7 pr-2.5 text-[13px] text-fg-1 outline-none',
      'data-[highlighted]:bg-menu-highlight data-[highlighted]:text-fg-1',
      'data-[disabled]:pointer-events-none data-[disabled]:text-fg-disabled',
      className,
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <ContextMenuPrimitive.ItemIndicator>
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
      </ContextMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </ContextMenuPrimitive.RadioItem>
));
ContextMenuRadioItem.displayName = ContextMenuPrimitive.RadioItem.displayName;

export const ContextMenuLabel = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Label> & {
    inset?: boolean;
  }
>(({ className, inset, ...props }, ref) => (
  <ContextMenuPrimitive.Label
    ref={ref}
    className={cn(
      'px-2.5 py-1.5 text-[12px] font-medium text-fg-3',
      inset && 'pl-7',
      className,
    )}
    {...props}
  />
));
ContextMenuLabel.displayName = ContextMenuPrimitive.Label.displayName;

export const ContextMenuSeparator = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <ContextMenuPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-line', className)}
    {...props}
  />
));
ContextMenuSeparator.displayName = ContextMenuPrimitive.Separator.displayName;

export function ContextMenuShortcut({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>): React.JSX.Element {
  return (
    <span
      className={cn(
        'ml-auto pl-4 font-mono text-[11px] text-fg-3 tabular-nums',
        className,
      )}
      {...props}
    />
  );
}
