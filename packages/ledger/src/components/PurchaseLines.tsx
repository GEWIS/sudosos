import type { TransactionResponse } from '@sudosos/api';
import { Money, cn } from '@sudosos/ui';
import type { ComponentProps } from 'react';
import { useLedgerTranslation } from '../i18n';

export const moneyColumns = 'grid min-w-0 grid-cols-[minmax(0,1fr)_max-content] gap-x-3';
const moneyRow = 'col-span-full grid grid-cols-subgrid items-baseline';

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

export interface PurchaseLinesProps {
  transaction: TransactionResponse;
  locale: string;
}

export function PurchaseLines({ transaction, locale }: PurchaseLinesProps) {
  const t = useLedgerTranslation();
  return (
    <div className={cn(moneyColumns, 'border-t border-border')}>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics when the CSS reset removes markers. */}
      <ul role="list" aria-label={t('detail.products')} className={cn(moneyRow, 'divide-y divide-border')}>
        {transaction.subTransactions.flatMap((sub) =>
          sub.subTransactionRows.map((row) => (
            <li key={`${sub.id}-${row.id}`} className={cn(moneyRow, 'py-2.5 text-[15px]')}>
              <span className="min-w-0 wrap-anywhere">
                <span>{row.product.name}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  <span aria-hidden="true">×</span>
                  <span className="sr-only">{t('detail.quantity')}</span> {row.amount}
                </span>
              </span>
              <Money
                data-testid="line-total"
                data-cents={row.totalPriceInclVat.amount}
                className="font-normal text-foreground"
                variant="delta"
                cents={row.totalPriceInclVat.amount}
                locale={locale}
                alignCurrency
              />
            </li>
          )),
        )}
      </ul>
      <AmountRow
        label={t('detail.total')}
        cents={transaction.totalPriceInclVat.amount}
        locale={locale}
        className="border-t border-border pt-3"
        testId="purchase-total"
      />
    </div>
  );
}
