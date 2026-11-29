import * as React from 'react';
import * as MenubarPrimitive from '@radix-ui/react-menubar';
import { Check, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export const MenubarMenu = MenubarPrimitive.Menu;
export const MenubarGroup = MenubarPrimitive.Group;
export const MenubarPortal = MenubarPrimitive.Portal;
export const MenubarSub = MenubarPrimitive.Sub;
export const MenubarRadioGroup = MenubarPrimitive.RadioGroup;

export const Menubar = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Root>
>(({ className, ...props }, ref) => (
  <MenubarPrimitive.Root
    ref={ref}
    className={cn('flex items-center gap-0.5', className)}
    {...props}
  />
));
Menubar.displayName = MenubarPrimitive.Root.displayName;

export const MenubarTrigger = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <MenubarPrimitive.Trigger
    ref={ref}
    className={cn(
      'flex h-[var(--control-sm)] cursor-pointer select-none items-center rounded-sm px-2.5 text-[13px] font-medium text-fg-2 outline-none transition-colors',
      'hover:bg-chrome-hover hover:text-fg-1',
      'data-[state=open]:bg-chrome-active data-[state=open]:text-fg-1',
      'focus-visible:ring-2 focus-visible:ring-accent/60',
      className,
    )}
    {...props}
  />
));
MenubarTrigger.displayName = MenubarPrimitive.Trigger.displayName;

export const MenubarSubTrigger = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.SubTrigger> & {
    inset?: boolean;
  }
>(({ className, inset, children, ...props }, ref) => (
  <MenubarPrimitive.SubTrigger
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
  </MenubarPrimitive.SubTrigger>
));
MenubarSubTrigger.displayName = MenubarPrimitive.SubTrigger.displayName;

export const MenubarSubContent = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.SubContent>
>(({ className, alignOffset = -5, ...props }, ref) => (
  <MenubarPrimitive.Portal>
    <MenubarPrimitive.SubContent
      ref={ref}
      alignOffset={alignOffset}
      className={cn(
        'z-50 min-w-[180px] overflow-hidden rounded-md border border-line-strong bg-menu-bg p-1 text-fg-1 shadow-sm',
        className,
      )}
      {...props}
    />
  </MenubarPrimitive.Portal>
));
MenubarSubContent.displayName = MenubarPrimitive.SubContent.displayName;

export const MenubarContent = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Content>
>(
  (
    { className, align = 'start', alignOffset = -4, sideOffset = 6, onFocusOutside, ...props },
    ref,
  ) => (
    <MenubarPrimitive.Portal>
      <MenubarPrimitive.Content
        ref={ref}
        align={align}
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        onFocusOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (
            target?.closest('[data-radix-menubar-content]') ||
            target?.closest('[role="menubar"]')
          ) {
            event.preventDefault();
          }
          onFocusOutside?.(event);
        }}
        className={cn(
          'z-50 min-w-[216px] overflow-hidden rounded-md border border-line-strong bg-menu-bg p-1 text-fg-1 shadow-sm',
          className,
        )}
        {...props}
      />
    </MenubarPrimitive.Portal>
  ),
);
MenubarContent.displayName = MenubarPrimitive.Content.displayName;

export const MenubarItem = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Item> & {
    inset?: boolean;
    destructive?: boolean;
  }
>(({ className, inset, destructive, ...props }, ref) => (
  <MenubarPrimitive.Item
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
MenubarItem.displayName = MenubarPrimitive.Item.displayName;

export const MenubarCheckboxItem = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.CheckboxItem>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.CheckboxItem>
>(({ className, children, checked, ...props }, ref) => (
  <MenubarPrimitive.CheckboxItem
    ref={ref}
    checked={checked}
    className={cn(
      'relative flex h-[30px] cursor-pointer select-none items-center gap-2 rounded-sm pl-7 pr-2.5 text-[13px] text-fg-1 outline-none',
      'data-[highlighted]:bg-menu-highlight data-[highlighted]:text-fg-1',
      'data-[disabled]:pointer-events-none data-[disabled]:text-fg-disabled',
      className,
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <MenubarPrimitive.ItemIndicator>
        <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
      </MenubarPrimitive.ItemIndicator>
    </span>
    {children}
  </MenubarPrimitive.CheckboxItem>
));
MenubarCheckboxItem.displayName = MenubarPrimitive.CheckboxItem.displayName;

export const MenubarRadioItem = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <MenubarPrimitive.RadioItem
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
      <MenubarPrimitive.ItemIndicator>
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
      </MenubarPrimitive.ItemIndicator>
    </span>
    {children}
  </MenubarPrimitive.RadioItem>
));
MenubarRadioItem.displayName = MenubarPrimitive.RadioItem.displayName;

export const MenubarLabel = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Label> & {
    inset?: boolean;
  }
>(({ className, inset, ...props }, ref) => (
  <MenubarPrimitive.Label
    ref={ref}
    className={cn(
      'px-2.5 py-1.5 text-[12px] font-medium text-fg-3',
      inset && 'pl-7',
      className,
    )}
    {...props}
  />
));
MenubarLabel.displayName = MenubarPrimitive.Label.displayName;

export const MenubarSeparator = React.forwardRef<
  React.ComponentRef<typeof MenubarPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <MenubarPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-line', className)}
    {...props}
  />
));
MenubarSeparator.displayName = MenubarPrimitive.Separator.displayName;

export function MenubarShortcut({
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
