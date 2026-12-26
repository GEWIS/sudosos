import { LEDGER_PAGE_SIZE, useLedgerPage, useSession } from '@sudosos/api';
import { describePage, type LedgerKey } from '@sudosos/ledger';
import { Alert, Button, DocumentTitle } from '@sudosos/ui';
import { useRef } from 'react';
import { Link, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { canOpenActivity } from '../../../layouts/route-access.pure';
import { createFeatureRouteApi } from '../../../route-trees';
import { ActivityEntryDialog, readPageScrollY, type ActivityOrigin } from '../../../components/activity/ActivityEntryDialog';
import { ActivityCard, type PeriodOption } from '../components/ActivityCard';
import type { ActivityRouter } from '../routes';
import {
  monthRange,
  monthValue,
  pageCount,
  recentMonths,
  type ActivitySearch,
} from '../search.pure';

declare module '@tanstack/react-router' {
  interface HistoryState {
    activityOrigin?: ActivityOrigin;
  }
}

const activityRoute = createFeatureRouteApi<ActivityRouter>()('/authenticated/activity');

const ALL = 'all';
const CUSTOM = 'custom';
const MONTHS_OFFERED = 24;

export function ActivityView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'activity' });
  const { user, token, can, hydrated, status } = useSession();
  if (!user || !token || !hydrated || status !== 'authenticated') return null;
  if (!canOpenActivity({ user, token, can }))
    return <Alert>{t('denied')}</Alert>;
  return <Activity key={user.id} id={user.id} />;
}

function Activity({ id }: { id: number }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'activity' });
  const search = activityRoute.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const origin = useLocation({ select: (location) => location.state.activityOrigin });
  const activityHeading = useRef<HTMLHeadingElement>(null);
  const activityList = useRef<HTMLDivElement>(null);
  const { page, fromDate, tillDate, entry } = search;
  const ledger = useLedgerPage(id, { page, fromDate, tillDate });

  const go = (patch: Partial<ActivitySearch>, replace = false) =>
    void navigate({ to: '/activity', search: { ...search, ...patch }, replace, resetScroll: !('entry' in patch) });

  function openEntry(key: LedgerKey) {
    void navigate({
      to: '/activity',
      search: { ...search, entry: key },
      replace: entry !== undefined,
      state: {
        activityOrigin: entry
          ? origin
          : { key, scrollY: readPageScrollY(), listScrollY: activityList.current?.scrollTop },
      },
      resetScroll: false,
    });
  }

  function closeEntry() {
    if (origin) router.history.back();
    else go({ entry: undefined }, true);
  }

  const entries = ledger.data ? describePage(ledger.data.records, id) : [];
  const pages = pageCount(ledger.data?._pagination.count ?? 0, LEDGER_PAGE_SIZE);
  const pastEnd = ledger.isSuccess && page > pages;

  const selected = !fromDate && !tillDate ? ALL : (monthValue(fromDate, tillDate) ?? CUSTOM);
  const months = recentMonths(new Date(), MONTHS_OFFERED);
  const monthOptions = selected !== ALL && selected !== CUSTOM && !months.includes(selected) ? [...months, selected] : months;
  const monthLabel = (value: string) => {
    const [year = 0, month = 1] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
  };

  const periods: PeriodOption[] = [
    { value: ALL, label: t('allTime') },
    ...(selected === CUSTOM ? [{ value: CUSTOM, label: t('customRange'), disabled: true }] : []),
    ...monthOptions.map((value) => ({ value, label: monthLabel(value) })),
  ];

  const changeRange = (value: string) => {
    if (value === ALL) return go({ page: 1, fromDate: undefined, tillDate: undefined });
    const [year = 0, month = 1] = value.split('-').map(Number);
    go({ page: 1, ...monthRange(year, month - 1) });
  };

  return (
    <>
      <DocumentTitle name={t('title')} />
      <ActivityCard
        state={ledger.isError ? 'failed' : pastEnd ? 'pastEnd' : ledger.isSuccess ? 'ready' : 'loading'}
        entries={entries}
        page={page}
        pages={pages}
        periods={periods}
        period={selected}
        headingRef={activityHeading}
        listRef={activityList}
        firstPageLink={
          <Button asChild className="h-11" variant="outline">
            <Link to="/activity" search={{ ...search, page: 1, entry: undefined }}>
              {t('firstPage')}
            </Link>
          </Button>
        }
        onPeriodChange={changeRange}
        onPageChange={(next) => go({ page: next })}
        onOpenEntry={openEntry}
        onRetry={() => void ledger.refetch()}
      />
      <ActivityEntryDialog
        accountId={id}
        entries={entries}
        entry={entry}
        origin={origin}
        fallbackFocus={activityHeading}
        listRef={activityList}
        onOpenEntry={openEntry}
        onClose={closeEntry}
      />
    </>
  );
}
