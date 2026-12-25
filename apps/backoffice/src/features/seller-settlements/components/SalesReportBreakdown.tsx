import type { ReportResponse } from '@sudosos/api';
import { Money, Tabs, TabsContent, TabsList, TabsTrigger } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SalesReportBreakdownProps {
  report: ReportResponse;
  locale: string;
}

const PANEL_CLASS = 'overflow-auto rounded-none lg:min-h-0 lg:flex-1';

interface BreakdownRow {
  key: string;
  label: string;
  qty?: number;
  exclCents: number;
  inclCents: number;
}

function BreakdownTable({
  rows,
  showQty,
  locale,
}: {
  rows: readonly BreakdownRow[];
  showQty: boolean;
  locale: string;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  if (rows.length === 0) {
    return <p className="py-4 text-sm text-muted-foreground">{t('detail.reportEmpty')}</p>;
  }
  return (
    <table className="w-full text-sm">
      <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
        <tr className="text-left text-xs font-medium text-muted-foreground">
          <th className="py-2 pr-3">{t('detail.reportColumns.item')}</th>
          {showQty ? (
            <th className="w-px whitespace-nowrap py-2 px-3 text-right">
              {t('detail.reportColumns.qty')}
            </th>
          ) : null}
          <th className="w-px whitespace-nowrap py-2 px-3 text-right">
            {t('detail.reportColumns.exclVat')}
          </th>
          <th className="w-px whitespace-nowrap py-2 pl-3 text-right">
            {t('detail.reportColumns.inclVat')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr className="border-b border-border/60 last:border-b-0" key={row.key}>
            <td className="py-2 pr-3 font-medium text-foreground">{row.label}</td>
            {showQty ? (
              <td className="w-px whitespace-nowrap py-2 px-3 text-right tabular-nums">
                {row.qty}
              </td>
            ) : null}
            <td className="w-px whitespace-nowrap py-2 px-3 text-right">
              <Money cents={row.exclCents} locale={locale} />
            </td>
            <td className="w-px whitespace-nowrap py-2 pl-3 text-right font-medium">
              <Money cents={row.inclCents} locale={locale} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SalesReportBreakdown({ report, locale }: SalesReportBreakdownProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const [tab, setTab] = useState('products');

  const productRows: BreakdownRow[] = (report.data.products ?? []).map((entry) => ({
    key: `${entry.product.id}-${entry.product.revision}`,
    label: entry.product.name,
    qty: entry.count,
    exclCents: entry.totalExclVat.amount,
    inclCents: entry.totalInclVat.amount,
  }));

  const vatRows: BreakdownRow[] = (report.data.vat ?? []).map((entry) => ({
    key: String(entry.vat.id),
    label: `${entry.vat.name} (${entry.vat.percentage}%)`,
    exclCents: entry.totalExclVat.amount,
    inclCents: entry.totalInclVat.amount,
  }));

  const categoryRows: BreakdownRow[] = (report.data.categories ?? []).map((entry) => ({
    key: String(entry.category.id),
    label: entry.category.name,
    exclCents: entry.totalExclVat.amount,
    inclCents: entry.totalInclVat.amount,
  }));

  const posRows: BreakdownRow[] = (report.data.pos ?? []).map((entry) => ({
    key: `${entry.pos.id}-${entry.pos.revision}`,
    label: entry.pos.name,
    exclCents: entry.totalExclVat.amount,
    inclCents: entry.totalInclVat.amount,
  }));

  const containerRows: BreakdownRow[] = (report.data.containers ?? []).map((entry) => ({
    key: `${entry.container.id}-${entry.container.revision}`,
    label: entry.container.name,
    exclCents: entry.totalExclVat.amount,
    inclCents: entry.totalInclVat.amount,
  }));

  const vatCents = report.totalInclVat.amount - report.totalExclVat.amount;

  return (
    <div className="@container flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <div className="grid shrink-0 grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3 @md:grid-cols-4">
        <div>
          <div className="text-xs text-muted-foreground">{t('detail.transactionCount')}</div>
          <div className="mt-0.5 text-sm font-semibold tabular-nums">
            {report.transactionCount}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{t('detail.subtotalExclVat')}</div>
          <div className="mt-0.5 text-sm font-semibold">
            <Money cents={report.totalExclVat.amount} locale={locale} />
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{t('detail.totalVat')}</div>
          <div className="mt-0.5 text-sm font-semibold">
            <Money cents={vatCents} locale={locale} />
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{t('detail.totalInclVat')}</div>
          <div className="mt-0.5 text-base font-semibold">
            <Money cents={report.totalInclVat.amount} locale={locale} />
          </div>
        </div>
      </div>

      <Tabs className="lg:min-h-0 lg:flex-1" onValueChange={setTab} value={tab}>
        <TabsList className="max-w-full shrink-0 overflow-x-auto whitespace-nowrap">
          <TabsTrigger value="products">{t('detail.reportTabs.products')}</TabsTrigger>
          <TabsTrigger value="vat">{t('detail.reportTabs.vat')}</TabsTrigger>
          <TabsTrigger value="categories">{t('detail.reportTabs.categories')}</TabsTrigger>
          <TabsTrigger value="pos">{t('detail.reportTabs.pos')}</TabsTrigger>
          <TabsTrigger value="containers">{t('detail.reportTabs.containers')}</TabsTrigger>
        </TabsList>
        <TabsContent className={PANEL_CLASS} value="products">
          <BreakdownTable locale={locale} rows={productRows} showQty />
        </TabsContent>
        <TabsContent className={PANEL_CLASS} value="vat">
          <BreakdownTable locale={locale} rows={vatRows} showQty={false} />
        </TabsContent>
        <TabsContent className={PANEL_CLASS} value="categories">
          <BreakdownTable locale={locale} rows={categoryRows} showQty={false} />
        </TabsContent>
        <TabsContent className={PANEL_CLASS} value="pos">
          <BreakdownTable locale={locale} rows={posRows} showQty={false} />
        </TabsContent>
        <TabsContent className={PANEL_CLASS} value="containers">
          <BreakdownTable locale={locale} rows={containerRows} showQty={false} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
