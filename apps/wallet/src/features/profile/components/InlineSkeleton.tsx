import { cn } from '@sudosos/ui';
import type { ComponentProps } from 'react';

export function InlineSkeleton({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block animate-pulse rounded-lg bg-muted motion-reduce:animate-none', className)}
      {...props}
    />
  );
}
