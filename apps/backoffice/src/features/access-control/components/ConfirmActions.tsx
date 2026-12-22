import { Button } from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';

export interface ConfirmActionsProps {
  pending: boolean;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmActions({
  pending,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmActionsProps) {
  return (
    <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
      <Button disabled={pending} onClick={onCancel} type="button" variant="outline">
        {cancelLabel}
      </Button>
      <Button
        aria-busy={pending || undefined}
        aria-disabled={pending || undefined}
        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        onClick={() => {
          if (!pending) onConfirm();
        }}
        type="button"
        variant="destructive"
      >
        {pending ? (
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        ) : null}
        {confirmLabel}
      </Button>
    </div>
  );
}
