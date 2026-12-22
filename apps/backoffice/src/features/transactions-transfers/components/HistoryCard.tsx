import type { AuditLogEntryResponse } from '@sudosos/api';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../hooks/format.pure';

export type HistoryState = 'loading' | 'error' | 'loaded';

function formatChangeValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function ChangeList({ changes }: { changes: Record<string, unknown> }) {
  return (
    <dl className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">
      {Object.entries(changes).map(([field, change]) => {
        const record =
          typeof change === 'object' && change !== null && 'before' in change && 'after' in change
            ? (change as { before: unknown; after: unknown })
            : undefined;
        return (
          <div className="flex flex-wrap gap-x-2" key={field}>
            <dt className="font-medium text-foreground">{field}</dt>
            <dd>
              {record
                ? `${formatChangeValue(record.before)} → ${formatChangeValue(record.after)}`
                : formatChangeValue(change)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function HistoryCard({
  state,
  entries,
  onRetry,
}: {
  state: HistoryState;
  entries: readonly AuditLogEntryResponse[];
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
                {entry.changes && Object.keys(entry.changes).length > 0 ? <ChangeList changes={entry.changes} /> : null}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
