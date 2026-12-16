import { useTranslation } from 'react-i18next';
import type { useRecentActivity } from '@sudosos/api';
import { describePage, LedgerList, type LedgerKey } from '@sudosos/ledger';
import { Alert, Button, Card, CardTitle } from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';

export interface ActivityProps {
  id: number;
  activity: ReturnType<typeof useRecentActivity>;
  /** Whether this session may open `/activity`. */
  canOpenAll: boolean;
}

export function Activity({ id, activity, canOpenAll }: ActivityProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const navigate = useNavigate();
  const { data, isError, refetch } = activity;
  const entries = data ? describePage(data.records, id) : [];
  function openEntry(key: LedgerKey) {
    void navigate({
      to: '/activity',
      search: { page: 1, entry: key },
      state: { activityOrigin: { key, scrollY: window.scrollY } },
    });
  }

  return (
    <Card className="grid min-w-0 gap-4 p-5 sm:p-8">
      <CardTitle>{t('activity')}</CardTitle>
      {isError ? (
        <Alert variant="destructive" title={t('activityError')}>
          <Button variant="outline" onClick={() => refetch()}>
            {t('retryActivity')}
          </Button>
        </Alert>
      ) : null}
      {data && entries.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {entries.length > 0 ? (
        <LedgerList
          entries={entries}
          grouped={false}
          label={t('activity')}
          onOpen={canOpenAll ? openEntry : undefined}
        />
      ) : null}
      {canOpenAll ? (
        <Button asChild variant="link" className="min-h-11 justify-self-end">
          <Link to="/activity" search={{ page: 1 }}>{t('seeAll')}</Link>
        </Button>
      ) : null}
    </Card>
  );
}
