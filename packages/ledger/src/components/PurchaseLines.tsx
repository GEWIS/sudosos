import type { BaseUserResponse, TransactionResponse } from '@sudosos/api';
import { Money } from '@sudosos/ui';
import { useLedgerTranslation } from '../i18n';

function nameOf(user: BaseUserResponse): string {
  return `${user.firstName} ${user.lastName}`.trim();
}

export interface PurchaseLinesProps {
  transaction: TransactionResponse;
  locale: string;
}

/** Product lines grouped per seller, then the total. */
export function PurchaseLines({ transaction, locale }: PurchaseLinesProps) {
  const t = useLedgerTranslation();
  return (
    <div className="grid gap-4">
      {transaction.subTransactions.map((sub) => (
        <section key={sub.id} aria-label={nameOf(sub.to)} className="grid gap-1">
          <h3 className="text-sm font-semibold text-muted-foreground">{nameOf(sub.to)}</h3>
          <ul className="divide-y divide-border">
            {sub.subTransactionRows.map((row) => (
              <li key={row.id} className="flex items-baseline justify-between gap-2 py-2 text-[15px]">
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
            ))}
          </ul>
        </section>
      ))}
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
