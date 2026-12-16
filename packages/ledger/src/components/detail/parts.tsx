import { Money, cn } from '@sudosos/ui';
import type { ComponentProps, ReactNode } from 'react';

export const moneyColumns = 'grid min-w-0 grid-cols-[minmax(0,1fr)_max-content] gap-x-3';
export const moneyRow = 'col-span-full grid grid-cols-subgrid items-baseline';

export interface AmountRowProps extends Pick<ComponentProps<typeof Money>, 'cents' | 'locale'> {
  label: string;
  amountClassName?: string;
  className?: string;
  testId: string;
}

export function AmountRow({ label, cents, locale, amountClassName, className, testId }: AmountRowProps) {
  return (
    <div className={cn(moneyRow, 'text-[15px] font-semibold', className)}>
      <span className="min-w-0 wrap-anywhere">{label}</span>
      <Money
        data-testid={testId}
        data-cents={cents}
        className={cn('font-semibold text-foreground', amountClassName)}
        variant="delta"
        cents={cents}
        locale={locale}
        alignCurrency
      />
    </div>
  );
}

export function Field({ label, children, subdued = false }: { label: string; children: ReactNode; subdued?: boolean }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('wrap-anywhere whitespace-pre-wrap', subdued ? 'text-sm text-muted-foreground' : 'text-[15px]')}>{children}</dd>
    </div>
  );
}

export interface DetailFact {
  label: string;
  value: ReactNode;
}

export function DetailFacts({ facts }: { facts: readonly DetailFact[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="grid gap-3 border-t border-border pt-4">
      {facts.map(({ label, value }) => (
        <Field key={label} label={label}>
          {value}
        </Field>
      ))}
    </dl>
  );
}

export function nonEmpty(value: string | undefined | null): string | undefined {
  return value == null || value.trim() === '' ? undefined : value;
}
