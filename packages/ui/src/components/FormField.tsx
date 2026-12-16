import { Slot } from 'radix-ui';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Label } from './Label';

export interface FormFieldProps {
  /** The control's `id`; the label, description and error are linked to it. */
  id: string;
  label: ReactNode;
  labelAction?: ReactNode;
  description?: ReactNode;
  error?: string;
  className?: string;
  /** A single form control, such as `<Input />`. It receives `id`, `aria-invalid` and `aria-describedby`. */
  children: ReactElement;
}

export function FormField({ id, label, labelAction, description, error, className, children }: FormFieldProps) {
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {labelAction ? (
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <Label htmlFor={id}>{label}</Label>
          {labelAction}
        </div>
      ) : (
        <Label htmlFor={id}>{label}</Label>
      )}
      <Slot.Root aria-describedby={describedBy} aria-invalid={error ? true : undefined} id={id}>
        {children}
      </Slot.Root>
      {description ? (
        <p className="text-xs text-muted-foreground" id={descriptionId}>
          {description}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
