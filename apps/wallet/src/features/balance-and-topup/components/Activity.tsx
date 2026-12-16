import { useTranslation } from 'react-i18next';
import { RECENT_ACTIVITY_SIZE, type useRecentActivity } from '@sudosos/api';
import { describePage, LedgerList, LedgerListSkeleton, type LedgerKey } from '@sudosos/ledger';
import { Alert, Button, Card, CardTitle, cn } from '@sudosos/ui';
import { useRef, useState } from 'react';
import { ActivityEntryDialog, type ActivityOrigin } from '../../../components/activity/ActivityEntryDialog';
import { Link } from '@tanstack/react-router';

export interface ActivityProps {
  id: number;
  activity: Pick<ReturnType<typeof useRecentActivity>, 'data' | 'isError' | 'isPending' | 'refetch'>;
  canOpenAll: boolean;
}

export function Activity({ id, activity, canOpenAll }: ActivityProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const [entry, setEntry] = useState<LedgerKey>();
  const [origin, setOrigin] = useState<ActivityOrigin>();
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, isError, isPending, refetch } = activity;
  const loading = isPending && !isError;
  const entries = data ? describePage(data.records, id) : [];
  const hasListFooter = canOpenAll && (loading || entries.length > 0);
  function openEntry(key: LedgerKey) {
    setOrigin({ key, scrollY: window.scrollY });
    setEntry(key);
  }

  return (
    <Card className={cn(
      'grid min-w-0 gap-4 px-5 pt-5 sm:px-8 sm:pt-8',
      hasListFooter ? 'pb-2 sm:pb-3' : 'pb-5 sm:pb-8',
    )}>
      <CardTitle ref={heading} tabIndex={-1}>{t('activity')}</CardTitle>
      {isError ? (
        <Alert variant="destructive" title={t('activityError')}>
          <Button variant="outline" onClick={() => refetch()}>
            {t('retryActivity')}
          </Button>
        </Alert>
      ) : null}
      {loading ? <LedgerListSkeleton rows={RECENT_ACTIVITY_SIZE} grouped={false} alignToCard /> : null}
      {data && entries.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {entries.length > 0 ? (
        <LedgerList
          alignToCard
          entries={entries}
          grouped={false}
          label={t('activity')}
          onOpen={canOpenAll ? openEntry : undefined}
        />
      ) : null}
      {canOpenAll ? (
        <Button asChild variant="link" className={cn('min-h-11 justify-self-end', hasListFooter && '-mt-2')}>
          <Link to="/activity" search={{ page: 1 }}>{t('seeAll')}</Link>
        </Button>
      ) : null}
      {canOpenAll ? (
        <ActivityEntryDialog
          accountId={id}
          entries={entries}
          entry={entry}
          origin={origin}
          fallbackFocus={heading}
          onOpenEntry={setEntry}
          onClose={() => setEntry(undefined)}
        />
      ) : null}
    </Card>
  );
}
