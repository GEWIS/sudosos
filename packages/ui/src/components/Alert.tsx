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

const bannerVariants = cva('w-full border-b text-sm text-foreground', {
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

export type AlertLayout = 'card' | 'banner';

export interface AlertProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'title'>,
    VariantProps<typeof alertVariants> {
  title?: ReactNode;
  layout?: AlertLayout;
  containerClassName?: string;
}

export function Alert({
  className,
  containerClassName,
  layout = 'card',
  variant,
  title,
  children,
  role,
  ...props
}: AlertProps) {
  const tone = variant ?? 'info';
  const { Icon, className: iconClassName } = icons[tone];
  const resolvedRole = role ?? (tone === 'destructive' ? 'alert' : 'status');

  if (layout === 'banner') {
    return (
      <div className={cn(bannerVariants({ variant: tone }), className)} role={resolvedRole} {...props}>
        <div
          className={cn(
            'mx-auto flex w-full max-w-7xl items-center gap-2.5 px-4 py-2 sm:px-6',
            containerClassName,
          )}
        >
          <Icon aria-hidden="true" className={cn('size-4 shrink-0', iconClassName)} />
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-snug">
            {title ? <span className="font-semibold">{title}</span> : null}
            {children ? <span className="text-foreground">{children}</span> : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn(alertVariants({ variant: tone }), className)} role={resolvedRole} {...props}>
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', iconClassName)} />
      <div className="flex min-w-0 flex-col gap-1">
        {title ? <p className="font-semibold leading-tight">{title}</p> : null}
        {children ? <div className="text-foreground">{children}</div> : null}
      </div>
    </div>
  );
}
