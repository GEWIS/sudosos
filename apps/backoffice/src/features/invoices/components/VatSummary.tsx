import { Money } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { VatTotals } from '../hooks/vat.pure';

export function VatSummary({ totals }: { totals: VatTotals }) {
  const { t } = useTranslation();
  const heading = 'pb-1.5 text-xs font-medium text-muted-foreground';

  return (
    <table className="w-full text-sm tabular-nums">
      <thead className="border-b border-border">
        <tr>
          <th className={`${heading} text-left`} scope="col">
            {t('invoices.vat.rate')}
          </th>
          <th className={`${heading} text-right`} scope="col">
            {t('invoices.vat.excl')}
          </th>
          <th className={`${heading} text-right`} scope="col">
            {t('invoices.vat.vat')}
          </th>
          <th className={`${heading} text-right`} scope="col">
            {t('invoices.vat.incl')}
          </th>
        </tr>
      </thead>
      <tbody>
        {totals.bands.map((band) => (
          <tr key={band.rate}>
            <th className="py-1 text-left font-normal" scope="row">
              {`${band.rate}%`}
            </th>
            <td className="py-1 text-right whitespace-nowrap">
              <Money cents={band.exclCents} />
            </td>
            <td className="py-1 text-right whitespace-nowrap">
              <Money cents={band.vatCents} />
            </td>
            <td className="py-1 text-right whitespace-nowrap">
              <Money cents={band.inclCents} />
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t border-border font-semibold">
        <tr>
          <th className="pt-1.5 text-left" scope="row">
            {t('invoices.vat.total')}
          </th>
          <td className="pt-1.5 text-right whitespace-nowrap">
            <Money cents={totals.exclCents} />
          </td>
          <td className="pt-1.5 text-right whitespace-nowrap">
            <Money cents={totals.vatCents} />
          </td>
          <td className="pt-1.5 text-right whitespace-nowrap">
            <Money cents={totals.inclCents} />
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
