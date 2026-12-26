import { LoaderCircle } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Button } from './Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  type DialogContentProps,
} from './Dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  pendingLabel?: string;
  closeLabel: string;
  tone?: 'destructive' | 'primary';
  layout?: 'centered' | 'sheet';
  busy?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  trigger?: ReactElement;
  onCloseAutoFocus?: DialogContentProps['onCloseAutoFocus'];
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  cancelLabel,
  confirmLabel,
  pendingLabel,
  closeLabel,
  tone = 'destructive',
  layout = 'centered',
  busy = false,
  confirmDisabled = false,
  onConfirm,
  trigger,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  const buttonHeight = layout === 'sheet' ? 'h-11' : undefined;
  return (
    <Dialog busy={busy} onOpenChange={onOpenChange} open={open}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent
        bodyClassName="grid gap-4"
        closeLabel={closeLabel}
        layout={layout}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription className={layout === 'sheet' ? 'text-base text-foreground' : undefined}>
            {description}
          </DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button
            className={buttonHeight}
            disabled={busy}
            onClick={() => onOpenChange(false)}
            variant="outline"
          >
            {cancelLabel}
          </Button>
          <Button
            aria-busy={busy || undefined}
            aria-disabled={busy || undefined}
            className={cn('aria-disabled:pointer-events-none aria-disabled:opacity-50', buttonHeight)}
            disabled={confirmDisabled && !busy}
            onClick={() => {
              if (!busy) onConfirm();
            }}
            variant={tone}
          >
            {busy ? (
              <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            ) : null}
            {busy ? (pendingLabel ?? confirmLabel) : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
