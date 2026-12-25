import { Check } from 'lucide-react';
import { DropdownMenu as RadixDropdownMenu } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export const DropdownMenu = RadixDropdownMenu.Root;
export const DropdownMenuTrigger = RadixDropdownMenu.Trigger;
export const DropdownMenuGroup = RadixDropdownMenu.Group;
export const DropdownMenuRadioGroup = RadixDropdownMenu.RadioGroup;

export type DropdownMenuContentProps = ComponentProps<typeof RadixDropdownMenu.Content>;

export function DropdownMenuContent({
  className,
  align = 'end',
  sideOffset = 6,
  ...props
}: DropdownMenuContentProps) {
  return (
    <RadixDropdownMenu.Portal>
      <RadixDropdownMenu.Content
        align={align}
        className={cn(
          'sudosos-popover z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-[12rem] origin-(--radix-dropdown-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-xl border border-border bg-card p-1 text-card-foreground shadow-lg',
          className,
        )}
        sideOffset={sideOffset}
        {...props}
      />
    </RadixDropdownMenu.Portal>
  );
}

const itemClassName =
  'relative flex min-h-10 w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-3 text-sm text-foreground outline-none data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0';

export type DropdownMenuItemProps = ComponentProps<typeof RadixDropdownMenu.Item>;

export function DropdownMenuItem({ className, ...props }: DropdownMenuItemProps) {
  return <RadixDropdownMenu.Item className={cn(itemClassName, className)} {...props} />;
}

export type DropdownMenuRadioItemProps = ComponentProps<typeof RadixDropdownMenu.RadioItem>;

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: DropdownMenuRadioItemProps) {
  return (
    <RadixDropdownMenu.RadioItem className={cn(itemClassName, 'pl-8', className)} {...props}>
      <span className="absolute left-2.5 flex size-4 items-center justify-center">
        <RadixDropdownMenu.ItemIndicator>
          <Check aria-hidden="true" className="text-accent-text" />
        </RadixDropdownMenu.ItemIndicator>
      </span>
      {children}
    </RadixDropdownMenu.RadioItem>
  );
}

export type DropdownMenuLabelProps = ComponentProps<typeof RadixDropdownMenu.Label>;

export function DropdownMenuLabel({ className, ...props }: DropdownMenuLabelProps) {
  return (
    <RadixDropdownMenu.Label
      className={cn(
        'px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

export type DropdownMenuSeparatorProps = ComponentProps<typeof RadixDropdownMenu.Separator>;

export function DropdownMenuSeparator({ className, ...props }: DropdownMenuSeparatorProps) {
  return (
    <RadixDropdownMenu.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />
  );
}
