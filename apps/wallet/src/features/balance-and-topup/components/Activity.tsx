import { useTranslation } from 'react-i18next';
import { RECENT_ACTIVITY_SIZE, type useRecentActivity } from '@sudosos/api';
import { describePage, LedgerList, LedgerListSkeleton, type LedgerKey } from '@sudosos/ledger';
import { Alert, Button, Card, CardTitle, cn } from '@sudosos/ui';
import { ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { ActivityEntryDialog, readPageScrollY, type ActivityOrigin } from '../../../components/activity/ActivityEntryDialog';
import { Link } from '@tanstack/react-router';
import { useDesktopLayout } from '../hooks/useDesktopLayout';

export interface ActivityProps {
  id: number;
  activity: Pick<ReturnType<typeof useRecentActivity>, 'data' | 'isError' | 'isPending' | 'refetch'>;
  canOpenAll: boolean;
}

const seeMoreLinkClass =
  '-mx-3 inline-flex h-11 items-center gap-1 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring';

export function Activity({ id, activity, canOpenAll }: ActivityProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const desktop = useDesktopLayout();
  const [entry, setEntry] = useState<LedgerKey>();
  const [origin, setOrigin] = useState<ActivityOrigin>();
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, isError, isPending, refetch } = activity;
  const loading = isPending && !isError;
  const entries = data ? describePage(data.records, id) : [];
  const visibleEntries = desktop ? entries : entries.slice(0, 1);
  const hasListFooter = canOpenAll && (loading || visibleEntries.length > 0);

  function openEntry(key: LedgerKey) {
    setOrigin({ key, scrollY: readPageScrollY() });
    setEntry(key);
  }

  return (
    <Card className={cn(
      'grid min-w-0 gap-4 px-5 pt-5 sm:px-8 sm:pt-8',
      hasListFooter ? 'pb-2 sm:pb-3' : 'pb-5 sm:pb-8',
    )}>
      <CardTitle ref={heading} tabIndex={-1}>{desktop ? t('activity') : t('lastPurchase')}</CardTitle>
      {isError ? (
        <Alert variant="destructive" title={t('activityError')}>
          <Button variant="outline" onClick={() => refetch()}>
            {t('retryActivity')}
          </Button>
        </Alert>
      ) : null}
      {loading ? (
        <LedgerListSkeleton rows={desktop ? RECENT_ACTIVITY_SIZE : 1} grouped={false} alignToCard />
      ) : null}
      {data && entries.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {visibleEntries.length > 0 ? (
        <LedgerList
          alignToCard
          entries={visibleEntries}
          grouped={false}
          label={desktop ? t('activity') : t('lastPurchase')}
          onOpen={canOpenAll ? openEntry : undefined}
        />
      ) : null}
      {canOpenAll ? (
        desktop ? (
          <Button asChild variant="link" className={cn('min-h-11 justify-self-end', hasListFooter && '-mt-2')}>
            <Link to="/activity" search={{ page: 1 }}>{t('seeAll')}</Link>
          </Button>
        ) : (
          <Link className={cn(seeMoreLinkClass, 'justify-self-start', hasListFooter && '-mt-2')} to="/activity" search={{ page: 1 }}>
            <span>{t('seeMore')}</span>
            <ChevronRight aria-hidden="true" className="size-4" />
          </Link>
        )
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
