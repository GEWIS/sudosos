import { Button } from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';

export interface SubmitButtonProps {
  label: string;
  pending: boolean;
  disabled: boolean;
}

export function SubmitButton({ label, pending, disabled }: SubmitButtonProps) {
  return (
    <Button
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
      disabled={disabled}
      type="submit"
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      ) : null}
      {label}
    </Button>
  );
}
