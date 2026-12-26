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
    'sudosos-dialog top-1/2 left-1/2 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-border p-6',
  sheet: cn(
    'sudosos-dialog sudosos-sheet inset-x-0 bottom-0 flex max-h-[calc(100dvh-2.5rem)] flex-col overflow-hidden rounded-t-2xl border-t border-border pb-[env(safe-area-inset-bottom)]',
    'sm:top-1/2 sm:right-auto sm:bottom-auto sm:left-1/2 sm:w-[calc(100%-2rem)] sm:max-w-lg sm:max-h-[calc(100dvh-4rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:pb-0',
  ),
  drawer:
    'sudosos-dialog sudosos-drawer inset-y-0 left-0 flex w-72 max-w-[calc(100vw-3rem)] flex-col overflow-hidden border-r border-border',
};

const closeClasses: Record<DialogLayout, string> = {
  centered: 'top-4 right-4 rounded-xs p-1',
  sheet:
    'top-2 right-2 z-10 grid size-11 place-items-center rounded-lg bg-card hover:bg-muted active:bg-muted sm:top-4 sm:right-4',
  drawer:
    'top-2 right-2 z-10 grid size-11 place-items-center rounded-lg bg-card hover:bg-muted active:bg-muted',
};

const bodyClasses: Record<Exclude<DialogLayout, 'centered'>, string> = {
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
  const pinned = layout !== 'centered';
  return (
    <RadixDialog.Close
      aria-label={label}
      className={cn(
        'absolute text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
        closeClasses[layout],
        className,
      )}
    >
      <X className={pinned ? 'size-5' : 'size-4'} />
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
        {layout === 'centered' ? (
          <>
            {children}
            <CloseButton label={closeLabel} layout={layout} className={closeClassName} />
          </>
        ) : (
          <>
            <CloseButton label={closeLabel} layout={layout} className={closeClassName} />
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
          </>
        )}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn('flex flex-col gap-1.5 text-left', className)} {...props} />;
}

export function DialogTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Title>) {
  return (
    <RadixDialog.Title
      className={cn('text-lg font-semibold leading-none tracking-tight', className)}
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
