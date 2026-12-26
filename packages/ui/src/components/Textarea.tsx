import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export type TextareaProps = ComponentProps<'textarea'>;

export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        'block w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground transition-[color,background-color,border-color,box-shadow] outline-hidden placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/15 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      rows={rows}
      {...props}
    />
  );
}
