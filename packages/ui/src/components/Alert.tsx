import { cva, type VariantProps } from 'class-variance-authority';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn';

const alertVariants = cva('flex gap-3 rounded-xl border p-4 text-sm text-foreground', {
  variants: {
    variant: {
      info: 'border-border bg-card',
      success: 'border-success/30 bg-success-bg',
      warning: 'border-warning/30 bg-warning-bg',
      destructive: 'border-destructive/30 bg-destructive-bg',
    },
  },
  defaultVariants: { variant: 'info' },
});

const icons = {
  info: { Icon: Info, className: 'text-muted-foreground' },
  success: { Icon: CircleCheck, className: 'text-success' },
  warning: { Icon: TriangleAlert, className: 'text-warning' },
  destructive: { Icon: CircleAlert, className: 'text-destructive' },
} as const;

export interface AlertProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'title'>,
    VariantProps<typeof alertVariants> {
  title?: ReactNode;
}

/**
 * `destructive` alerts announce immediately (`role="alert"`); others announce
 * politely (`role="status"`). Pass `role` to override.
 */
export function Alert({ className, variant, title, children, role, ...props }: AlertProps) {
  const tone = variant ?? 'info';
  const { Icon, className: iconClassName } = icons[tone];
  return (
    <div
      className={cn(alertVariants({ variant: tone }), className)}
      role={role ?? (tone === 'destructive' ? 'alert' : 'status')}
      {...props}
    >
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', iconClassName)} />
      <div className="flex flex-col gap-1">
        {title ? <p className="font-semibold leading-tight">{title}</p> : null}
        {children ? <div className="text-foreground">{children}</div> : null}
      </div>
    </div>
  );
}
