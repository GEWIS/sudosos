import type { DebtReportFigures, DebtReportKind, DineroObject } from '@sudosos/api';
import { cn, Money, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { moneyLocale } from '../../hooks/debt.pure';

export interface ReportFiguresProps {
  kind: DebtReportKind;
  figures: DebtReportFigures | undefined;
}

interface FigureRow {
  id: string;
  label: string;
  value: ReactNode;
  strong?: boolean;
}

export function ReportFigures({ kind, figures }: ReportFiguresProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.reports.figures' });
  const locale = moneyLocale(i18n.language);
  const money = (amount: DineroObject | undefined) =>
    amount ? <Money cents={amount.amount} locale={locale} /> : undefined;

  const rows: FigureRow[] = [
    { id: 'count', label: t(`count.${kind}`), value: figures?.count },
    ...(kind === 'fines'
      ? [
          { id: 'handedOut', label: t('handedOut'), value: money(figures?.fines?.handedOut) },
          {
            id: 'waived',
            label: figures?.fines
              ? t('waivedFor', { count: figures.fines.waivedCount })
              : t('waived'),
            value: money(figures?.fines?.waived),
          },
        ]
      : []),
    { id: 'total', label: t('total'), value: money(figures?.totalInclVat), strong: true },
    { id: 'exclVat', label: t('exclVat'), value: money(figures?.totalExclVat) },
    {
      id: 'vat',
      label: figures
        ? t('vatWithPercentage', {
            percentage: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
              figures.vatPercentage,
            ),
          })
        : t('vat'),
      value: money(figures?.vatAmount),
    },
  ];

  return (
    <dl
      aria-busy={figures === undefined}
      className="divide-y divide-border text-sm"
      data-testid="report-figures"
    >
      {rows.map(({ id, label, value, strong }) => (
        <div
          className={cn(
            'flex min-h-10 items-center justify-between gap-4 py-2',
            strong && 'font-semibold',
          )}
          key={id}
        >
          <dt className={cn(!strong && 'text-muted-foreground')}>{label}</dt>
          <dd className="text-right tabular-nums">
            {value === undefined ? <Skeleton className="h-5 w-16" /> : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
