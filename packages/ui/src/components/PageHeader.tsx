import type { ComponentProps, ReactNode, Ref } from 'react';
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
  titleRef?: Ref<HTMLHeadingElement>;
}

export function PageHeader({
  title,
  eyebrow,
  badge,
  actions,
  titleRef,
  className,
  ...props
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:basis-72">
        {eyebrow ? <SectionLabel>{eyebrow}</SectionLabel> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
          <h1
            className="min-w-0 text-2xl font-bold leading-tight tracking-[-0.025em] break-words text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-3xl"
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
          >
            {title}
          </h1>
          {badge}
        </div>
      </div>
      {actions ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
