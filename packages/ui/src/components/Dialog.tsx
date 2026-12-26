import { Dialog as RadixDialog } from 'radix-ui';
import { X } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '../lib/cn';

export type DialogProps = ComponentPropsWithoutRef<typeof RadixDialog.Root> &
  ({ busy?: undefined } | { busy: boolean; open: boolean });

export function Dialog({ busy, onOpenChange, ...props }: DialogProps) {
  return <RadixDialog.Root {...props} onOpenChange={busy ? undefined : onOpenChange} />;
}

export const DialogTrigger = RadixDialog.Trigger;
export const DialogClose = RadixDialog.Close;

export type DialogLayout = 'centered' | 'sheet' | 'drawer';

export interface DialogContentProps extends ComponentPropsWithoutRef<typeof RadixDialog.Content> {
  closeLabel: string;
  closeClassName?: string;
  layout?: DialogLayout;
  bodyClassName?: string;
}

const layoutClasses: Record<DialogLayout, string> = {
  centered:
    'sudosos-dialog top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border',
  sheet: cn(
    'sudosos-dialog sudosos-sheet inset-x-0 bottom-0 flex max-h-[calc(100dvh-2.5rem)] flex-col overflow-hidden rounded-t-2xl border-t border-border pb-[env(safe-area-inset-bottom)]',
    'sm:top-1/2 sm:right-auto sm:bottom-auto sm:left-1/2 sm:w-[calc(100%-2rem)] sm:max-w-lg sm:max-h-[calc(100dvh-4rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:pb-0',
  ),
  drawer:
    'sudosos-dialog sudosos-drawer inset-y-0 left-0 flex w-72 max-w-[calc(100vw-3rem)] flex-col overflow-hidden border-r border-border',
};

const closeClasses: Record<DialogLayout, string> = {
  centered: 'top-3 right-2',
  sheet: 'top-2 right-2 sm:top-4 sm:right-4',
  drawer: 'top-2 right-2',
};

const bodyClasses: Record<DialogLayout, string> = {
  centered: 'grid gap-4 rounded-[inherit] p-6',
  sheet: 'px-5 pt-5 pb-6 sm:p-8',
  drawer: 'p-4',
};

function CloseButton({
  label,
  layout,
  className,
}: {
  label: string;
  layout: DialogLayout;
  className?: string;
}) {
  return (
    <RadixDialog.Close
      aria-label={label}
      className={cn(
        'absolute z-10 grid size-11 place-items-center rounded-lg bg-card text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted focus-visible:outline-2 focus-visible:outline-ring',
        closeClasses[layout],
        className,
      )}
    >
      <X className="size-5" />
    </RadixDialog.Close>
  );
}

export function DialogContent({
  className,
  children,
  closeLabel,
  closeClassName,
  layout = 'centered',
  bodyClassName,
  ...props
}: DialogContentProps) {
  const close = <CloseButton label={closeLabel} layout={layout} className={closeClassName} />;
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="sudosos-scrim fixed inset-0 z-50 bg-black/60 backdrop-blur-xs" />
      <RadixDialog.Content
        className={cn(
          'fixed z-50 bg-card text-card-foreground shadow-lg',
          layoutClasses[layout],
          className,
        )}
        {...props}
      >
        {layout === 'centered' ? null : close}
        <div
          data-dialog-body=""
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-contain',
            bodyClasses[layout],
            bodyClassName,
          )}
        >
          {children}
        </div>
        {layout === 'centered' ? close : null}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn('flex flex-col gap-1.5 pr-8 text-left', className)} {...props} />;
}

export interface DialogFooterProps extends ComponentPropsWithoutRef<'div'> {
  sticky?: boolean;
}

export function DialogFooter({ className, sticky = false, ...props }: DialogFooterProps) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 border-t border-border/70 pt-4 max-sm:*:min-h-11 sm:flex-row sm:items-center sm:justify-end',
        sticky && 'sticky -bottom-6 -mb-6 bg-card pb-6',
        className,
      )}
      data-dialog-footer=""
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Title>) {
  return (
    <RadixDialog.Title
      className={cn('text-lg leading-snug font-semibold tracking-tight', className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Description>) {
  return (
    <RadixDialog.Description
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}
