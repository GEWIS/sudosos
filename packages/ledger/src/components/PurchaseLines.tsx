import type { TransactionResponse } from '@sudosos/api';
import { Money } from '@sudosos/ui';
import { useLedgerTranslation } from '../i18n';

export interface PurchaseLinesProps {
  transaction: TransactionResponse;
  locale: string;
}

/** The buyer sees every product line followed by the purchase total. */
export function PurchaseLines({ transaction, locale }: PurchaseLinesProps) {
  const t = useLedgerTranslation();
  return (
    <div className="grid gap-4">
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari drops list semantics when the CSS reset removes markers. */}
      <ul role="list" aria-label={t('detail.products')} className="divide-y divide-border">
        {transaction.subTransactions.flatMap((sub) =>
          sub.subTransactionRows.map((row) => (
            <li key={`${sub.id}-${row.id}`} className="flex items-baseline justify-between gap-2 py-2 text-[15px]">
              <span className="min-w-0 break-words">
                <span>{row.product.name}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  <span aria-hidden="true">×</span>
                  <span className="sr-only">{t('detail.quantity')}</span> {row.amount}
                </span>
              </span>
              <Money
                data-testid="line-total"
                data-cents={row.totalPriceInclVat.amount}
                className="whitespace-nowrap"
                cents={row.totalPriceInclVat.amount}
                locale={locale}
              />
            </li>
          )),
        )}
      </ul>
      <div className="flex items-baseline justify-between border-t border-border pt-3 font-semibold">
        <span>{t('detail.total')}</span>
        <Money
          data-testid="purchase-total"
          data-cents={transaction.totalPriceInclVat.amount}
          cents={transaction.totalPriceInclVat.amount}
          locale={locale}
        />
      </div>
    </div>
  );
}
