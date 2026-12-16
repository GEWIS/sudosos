import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { formatMoneyParts } from '../lib/money.pure';

export type MoneyVariant = 'default' | 'hero' | 'delta' | 'debt';

export interface MoneyProps extends Omit<ComponentProps<'span'>, 'children'> {
  cents: number;
  variant?: MoneyVariant;
  locale?: string;
  /** Align the euro sign and final digit when amounts share a column width. */
  alignCurrency?: boolean;
}

export function Money({
  cents,
  variant = 'default',
  locale = 'nl-NL',
  alignCurrency = false,
  className,
  ...props
}: MoneyProps) {
  const parts = formatMoneyParts(cents, locale, {
    showPlusSign: variant === 'delta',
  });

  if (variant === 'hero') {
    return (
      <span
        className={cn(
          'inline-flex items-baseline font-bold tracking-[-0.03em] tabular-nums text-4xl sm:text-5xl',
          'text-foreground',
          className,
          // After className: a custom text size there would otherwise drop the tight line height.
          'leading-none',
        )}
        {...props}
      >
        {parts.sign}
        {parts.currency}
        {parts.currencySeparator}
        {parts.amount}
      </span>
    );
  }

  const toneClass =
    variant === 'debt'
      ? 'font-semibold text-destructive'
      : variant === 'delta'
        ? parts.sign === '+'
          ? 'font-medium text-success'
          : parts.sign === '-'
            ? 'font-medium text-foreground'
            : 'text-muted-foreground'
        : 'text-foreground';

  return (
    <span
      className={cn(
        'tabular-nums',
        alignCurrency && 'block whitespace-nowrap [text-align-last:justify]',
        toneClass,
        className,
      )}
      {...props}
    >
      {alignCurrency ? (
        <>
          <span className="inline-block min-w-[2em] text-right [text-align-last:right]">
            {parts.sign}
            {parts.currency}
            {parts.currencySeparator}
          </span>
          {/* The generated space stretches without adding characters to the copied amount. */}
          <span aria-hidden="true" className="before:text-[0px] before:content-['_']" />
          {parts.amount}
        </>
      ) : (
        <>
          {parts.sign}
          {parts.currency}
          {parts.currencySeparator}
          {parts.amount}
        </>
      )}
    </span>
  );
}
