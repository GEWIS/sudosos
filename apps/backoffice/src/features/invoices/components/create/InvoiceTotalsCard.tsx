import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Money } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { CreateErrorKey, PreviewErrorKey } from '../../hooks/create.pure';
import type { VatTotals } from '../../hooks/vat.pure';
import { VatSummary } from '../VatSummary';

export type CreateProblem = { action: 'create'; key: CreateErrorKey } | { action: 'preview'; key: PreviewErrorKey };

export interface InvoiceTotalsCardProps {
  totals: VatTotals;
  missing: 'selection' | 'fields' | null;
  busy: 'create' | 'preview' | null;
  problem: CreateProblem | null;
  onPreview: () => void;
  onCreate: () => void;
}

export function InvoiceTotalsCard({ totals, missing, busy, problem, onPreview, onCreate }: InvoiceTotalsCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.create' });
  const disabled = missing !== null || busy !== null;

  return (
    <Card className="lg:sticky lg:top-20" data-testid="invoice-totals-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('totals.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pb-5">
        <VatSummary totals={totals} />
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">{t('totals.toPay')}</span>
          <span className="text-2xl font-bold tabular-nums">
            <Money cents={totals.inclCents} />
          </span>
        </div>
        {problem ? (
          <Alert variant="destructive">
            <p>{t(`errors.${problem.action}.${problem.key}`)}</p>
            {problem.key === 'unknown' ? (
              <Link className="font-medium underline underline-offset-4" to="/invoices">
                {t('errors.create.list')}
              </Link>
            ) : null}
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
          <p className="flex-1 basis-32 text-xs text-muted-foreground" role="status">
            {busy === 'create'
              ? t('totals.creating')
              : busy === 'preview'
                ? t('totals.previewing')
                : missing === 'selection'
                  ? t('totals.selectFirst')
                  : missing === 'fields'
                    ? t('totals.fillFirst')
                    : null}
          </p>
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <Button disabled={disabled} onClick={onPreview} size="sm" variant="outline">
              {t('totals.preview')}
            </Button>
            <Button disabled={disabled} onClick={onCreate} size="sm">
              {t('totals.create')}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
