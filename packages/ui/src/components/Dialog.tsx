import { Dialog as RadixDialog } from 'radix-ui';
import { X } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '../lib/cn';

export const Dialog = RadixDialog.Root;
export const DialogTrigger = RadixDialog.Trigger;
export const DialogClose = RadixDialog.Close;

export function DialogContent({
  className,
  children,
  closeLabel = 'Close',
  closeClassName,
  ...props
}: ComponentPropsWithoutRef<typeof RadixDialog.Content> & { closeLabel?: string; closeClassName?: string }) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="sudosos-scrim fixed inset-0 z-50 bg-black/60 backdrop-blur-xs" />
      <RadixDialog.Content
        className={cn(
          'sudosos-dialog fixed top-1/2 left-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-border bg-card p-6 text-card-foreground shadow-lg',
          className,
        )}
        {...props}
      >
        {children}
        <RadixDialog.Close
          aria-label={closeLabel}
          className={cn(
            'absolute top-4 right-4 rounded-xs p-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
            closeClassName,
          )}
        >
          <X className="size-4" />
        </RadixDialog.Close>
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
