import { useTranslation } from 'react-i18next';
import type { useRecentActivity } from '@sudosos/api';
import { describePage, LedgerList, type LedgerKey } from '@sudosos/ledger';
import { Alert, Button, Card, CardTitle, cn } from '@sudosos/ui';
import { useRef, useState } from 'react';
import { ActivityEntryDialog, type ActivityOrigin } from '../../../components/activity/ActivityEntryDialog';
import { Link } from '@tanstack/react-router';

export interface ActivityProps {
  id: number;
  activity: ReturnType<typeof useRecentActivity>;
  /** Whether this session may open `/activity`. */
  canOpenAll: boolean;
}

export function Activity({ id, activity, canOpenAll }: ActivityProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const [entry, setEntry] = useState<LedgerKey>();
  const [origin, setOrigin] = useState<ActivityOrigin>();
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, isError, refetch } = activity;
  const entries = data ? describePage(data.records, id) : [];
  const hasListFooter = canOpenAll && entries.length > 0;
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
      {data && entries.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {entries.length > 0 ? (
        // Extend the row surfaces into the card padding so their inset text aligns with the title.
        <div className="-mx-3">
          <LedgerList
            entries={entries}
            grouped={false}
            label={t('activity')}
            onOpen={canOpenAll ? openEntry : undefined}
          />
        </div>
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
