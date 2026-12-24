import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface SectionLabelProps extends ComponentProps<'p'> {
  as?: 'p' | 'span' | 'h2' | 'h3';
}

export function SectionLabel({ as = 'p', className, ...props }: SectionLabelProps) {
  const Comp = as;
  return (
    <Comp
      className={cn(
        'text-xs font-semibold uppercase tracking-[0.08em] text-accent-text',
        className,
      )}
      {...props}
    />
  );
}

export interface PageHeaderProps extends Omit<ComponentProps<'header'>, 'title'> {
  title: ReactNode;
  eyebrow?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  eyebrow,
  badge,
  actions,
  className,
  ...props
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
      {...props}
    >
      <div className="flex flex-col gap-1">
        {eyebrow ? <SectionLabel>{eyebrow}</SectionLabel> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
          <h1 className="min-w-0 text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
            {title}
          </h1>
          {badge}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
