import type { AuditLogEntryResponse } from '@sudosos/api';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatDateTime, formatEurosFromCents } from '../../../lib/format.pure';
import {
  historyLines,
  isUserField,
  moneyCents,
  productKey,
  type HistoryLine,
  type HistoryNames,
} from '../hooks/history.pure';

export type HistoryState = 'loading' | 'error' | 'loaded';

function ChangeList({ entry, names }: { entry: AuditLogEntryResponse; names: HistoryNames }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const lines = historyLines(entry.changes);
  if (lines.length === 0) return null;

  const userName = (id: number) => names.users.get(id) ?? t('history.references.user', { id });

  const formatField = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return '—';
    const cents = moneyCents(value);
    if (cents !== undefined) return formatEurosFromCents(cents, i18n.language);
    if (typeof value === 'number') {
      if (isUserField(field)) return userName(value);
      if (field === 'pointOfSaleId') {
        return names.pointsOfSale.get(value) ?? t('history.references.pointOfSale', { id: value });
      }
      if (field === 'reversedById') return t('history.references.transfer', { id: value });
      if (field === 'vatId') return t('history.references.vatGroup', { id: value });
    }
    if (field === 'createdAt' && typeof value === 'string') return formatDateTime(value, i18n.language);
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  };

  const describe = (line: HistoryLine): { key: string; label: string; before: string; after: string } => {
    if (line.kind === 'field') {
      return {
        key: line.field,
        label: t(`history.fields.${entry.entityType}.${line.field}`, { defaultValue: line.field }),
        before: formatField(line.field, line.before),
        after: formatField(line.field, line.after),
      };
    }
    const key = productKey(line.product);
    const name = names.products.get(key) ?? t('history.references.product', { id: line.product.id });
    return {
      key: `${line.sellerId}:${key}`,
      label: line.showSeller ? `${name} (${userName(line.sellerId)})` : name,
      before: String(line.before),
      after: String(line.after),
    };
  };

  return (
    <dl className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">
      {lines.map((line) => {
        const { key, label, before, after } = describe(line);
        return (
          <div className="flex flex-wrap gap-x-2" key={key}>
            <dt className="font-medium text-foreground">{label}</dt>
            <dd className="min-w-0 break-words tabular-nums">{line.changed ? `${before} → ${after}` : after}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export function HistoryCard({
  state,
  entries,
  names,
  onRetry,
}: {
  state: HistoryState;
  entries: readonly AuditLogEntryResponse[];
  names: HistoryNames;
  onRetry: () => void;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  return (
    <Card data-testid="entity-history-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('history.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {state === 'loading' ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-36" />
          </div>
        ) : state === 'error' ? (
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('history.loadError')}</span>
              <Button onClick={onRetry} size="sm" variant="outline">
                {t('actions.retry')}
              </Button>
            </div>
          </Alert>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('history.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-4">
            {entries.map((entry) => (
              <li
                className="flex flex-col gap-1 border-b border-border/60 pb-3 last:border-b-0 last:pb-0"
                key={entry.id}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {entry.actorName || entry.actor?.firstName || '—'}
                  </p>
                  <time className="text-xs tabular-nums text-muted-foreground" dateTime={entry.createdAt}>
                    {formatDateTime(entry.createdAt, i18n.language)}
                  </time>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t(`history.actions.${entry.action}`, {
                    defaultValue: entry.action,
                  })}
                </p>
                <ChangeList entry={entry} names={names} />
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
