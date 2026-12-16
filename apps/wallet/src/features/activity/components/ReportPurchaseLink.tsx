import type { PurchaseReceipt } from '@sudosos/ledger';
import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { purchaseReportHref } from './purchase-report.pure';

export function ReportPurchaseLink({ email, receipt }: { email?: string; receipt: PurchaseReceipt }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'activity.reportPurchase' });
  const { transaction, time, pointOfSale, enteredBy } = receipt;
  if (!email) return null;

  const money = (cents: number) => formatMoney(cents, i18n.language);
  const id = transaction.id;
  const body = [
    t('intro'),
    '',
    t('receipt', { id }),
  ];
  if (time) body.push(t('date', { time }));
  if (pointOfSale) body.push(t('pointOfSale', { name: pointOfSale }));
  if (enteredBy) body.push(t('enteredBy', { name: enteredBy }));

  for (const { subTransactionRows } of transaction.subTransactions) {
    for (const { product, amount, totalPriceInclVat } of subTransactionRows) {
      const line = { name: product.name, quantity: amount, total: money(totalPriceInclVat.amount) };
      body.push(product.priceInclVat
        ? t('productWithUnitPrice', { ...line, unitPrice: money(product.priceInclVat.amount) })
        : t('product', line));
    }
  }
  body.push(t('total', { amount: money(transaction.totalPriceInclVat.amount) }), '', t('context'), '');

  const href = purchaseReportHref(email, t('subject', { id }), body);
  return href ? (
    <a className="flex min-h-11 w-fit min-w-0 items-center justify-self-end rounded-sm text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" href={href}>
      {t('action')}
    </a>
  ) : null;
}
