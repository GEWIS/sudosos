import type { TransactionResponse } from '@sudosos/api';
import { Money, cn, formatMoneyParts } from '@sudosos/ui';
import type { CSSProperties } from 'react';
import { useLedgerTranslation } from '../../../i18n';
import { AmountRow, moneyColumns, moneyRow } from '../parts';
import { receiptLines, receiptTotalCents } from './receipt.pure';

export { receiptLines, receiptTotalCents } from './receipt.pure';

export interface PurchaseLinesProps {
  transaction: TransactionResponse;
  locale: string;
  sellerId?: number;
}

export function unitPrice(cents: number, locale: string) {
  const parts = formatMoneyParts(cents, locale);
  return `${parts.currency} ${parts.sign === '-' ? '−' : ''}${parts.amount}`;
}

export function PurchaseLines({ transaction, locale, sellerId }: PurchaseLinesProps) {
  const t = useLedgerTranslation();
  const lines = receiptLines(transaction, sellerId);
  const totalCents = receiptTotalCents(transaction, sellerId);
  const quantityDigits = Math.max(1, ...lines.map((line) => String(line.amount).length));
  const quantityColumn = { '--receipt-quantity': `calc(${quantityDigits + 1}ch + 2px)` } as CSSProperties;

  return (
    <div className={moneyColumns}>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics when the CSS reset removes markers. */}
      <ul role="list" aria-label={t('detail.products')} className={cn(moneyRow, 'gap-y-3 pb-3')} style={quantityColumn}>
        {lines.map((line) => (
          <li key={line.key} className={cn(moneyRow, 'text-[15px] leading-snug')}>
            <div className="grid min-w-0 grid-cols-[var(--receipt-quantity)_minmax(0,1fr)] gap-x-2">
              <span className="col-start-2 row-start-1 min-w-0 hyphens-auto wrap-anywhere">{line.product.name}</span>
              <span className="col-start-1 row-start-1 text-right text-muted-foreground tabular-nums">
                <span className="sr-only">{t('detail.quantity')} </span>
                {line.amount}
                <span aria-hidden="true">×</span>
              </span>
              {line.amount > 1 ? (
                <span className="col-start-2 text-sm text-muted-foreground tabular-nums">
                  {t('detail.each', { price: unitPrice(line.product.priceInclVat.amount, locale) })}
                </span>
              ) : null}
            </div>
            <Money
              data-testid="line-total"
              data-cents={line.totalPriceInclVat.amount}
              className="font-normal text-foreground"
              variant="delta"
              cents={line.totalPriceInclVat.amount}
              locale={locale}
              alignCurrency
            />
          </li>
        ))}
      </ul>
      <AmountRow
        label={t('detail.total')}
        cents={totalCents}
        locale={locale}
        className="border-t-2 border-foreground/70 pt-3"
        testId="purchase-total"
      />
    </div>
  );
}
