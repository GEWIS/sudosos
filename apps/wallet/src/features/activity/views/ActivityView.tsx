import { LEDGER_PAGE_SIZE, useLedgerPage, useSession } from '@sudosos/api';
import {
  describePage,
  LedgerEntryDetail,
  LedgerList,
  type LedgerEntry,
  type LedgerKey,
} from '@sudosos/ledger';
import {
  Alert,
  Button,
  Card,
  CardTitle,
  Dialog,
  DialogContent,
  DialogTitle,
  EmptyState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { useRef } from 'react';
import { Link, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { canOpenActivity } from '../../../layouts/route-access.pure';
import { createFeatureRouteApi } from '../../../route-trees';
import { ReportPurchaseLink } from '../components/ReportPurchaseLink';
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
    activityOrigin?: { key: LedgerKey; scrollY: number };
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
  const listHeading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<typeof origin>(undefined);
  const { page, fromDate, tillDate, entry } = search;
  const ledger = useLedgerPage(id, { page, fromDate, tillDate });

  // Opening or closing an entry keeps the list where it was; a new page or period starts at the top.
  const go = (patch: Partial<ActivitySearch>, replace = false) =>
    void navigate({ to: '/activity', search: { ...search, ...patch }, replace, resetScroll: !('entry' in patch) });

  function openEntry(key: LedgerKey) {
    void navigate({
      to: '/activity',
      search: { ...search, entry: key },
      replace: entry !== undefined,
      state: { activityOrigin: entry ? origin : { key, scrollY: window.scrollY } },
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
  const listed = entry
    ? entries.find((candidate): candidate is LedgerEntry => candidate.key === entry && candidate.kind !== 'unreadable')
    : undefined;

  const selected = !fromDate && !tillDate ? ALL : (monthValue(fromDate, tillDate) ?? CUSTOM);
  const months = recentMonths(new Date(), MONTHS_OFFERED);
  const monthOptions = selected !== ALL && selected !== CUSTOM && !months.includes(selected) ? [...months, selected] : months;
  const monthLabel = (value: string) => {
    const [year = 0, month = 1] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
  };

  const changeRange = (value: string) => {
    if (value === ALL) return go({ page: 1, fromDate: undefined, tillDate: undefined });
    const [year = 0, month = 1] = value.split('-').map(Number);
    go({ page: 1, ...monthRange(year, month - 1) });
  };

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-[30rem] gap-4 sm:gap-5 lg:mx-0 lg:max-w-3xl">
      <PageHeader className="[&_h1]:font-medium" title={t('title')} />
      <Card className="min-w-0 p-5 sm:p-8">
        <section aria-labelledby="activity-list" className="grid gap-4 sm:gap-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3 sm:pb-4">
            <CardTitle
              id="activity-list"
              ref={listHeading}
              tabIndex={-1}
              className="min-w-0 rounded-sm wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {t('listLabel')}
            </CardTitle>
            <div className="flex min-w-0 items-center gap-2 max-[22rem]:w-full">
              <label className="text-sm text-muted-foreground" htmlFor="activity-period" id="activity-range">
                {t('range')}
              </label>
              <Select value={selected} onValueChange={changeRange}>
                <SelectTrigger
                  id="activity-period"
                  aria-labelledby="activity-range"
                  className="h-11 w-auto min-w-0 max-[22rem]:flex-1 sm:w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('allTime')}</SelectItem>
                  {selected === CUSTOM ? (
                    <SelectItem value={CUSTOM} disabled>
                      {t('customRange')}
                    </SelectItem>
                  ) : null}
                  {monthOptions.map((value) => (
                    <SelectItem key={value} value={value}>
                      {monthLabel(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {ledger.isPending ? <p role="status" className="text-sm text-muted-foreground">{t('loading')}</p> : null}
          {ledger.isError ? (
            <Alert variant="destructive" title={t('error')}>
              <Button className="h-11" variant="outline" onClick={() => void ledger.refetch()}>
                {t('retry')}
              </Button>
            </Alert>
          ) : null}
          {pastEnd ? (
            <EmptyState
              className="border-0 bg-transparent px-0 py-5"
              title={t('pastEnd')}
              description={t('pastEndHint')}
              action={
                <Button asChild className="h-11" variant="outline">
                  <Link to="/activity" search={{ ...search, page: 1, entry: undefined }}>
                    {t('firstPage')}
                  </Link>
                </Button>
              }
            />
          ) : null}
          {ledger.isSuccess && !pastEnd ? (
            <LedgerList entries={entries} label={t('listLabel')} onOpen={openEntry} />
          ) : null}
          {ledger.isSuccess && !pastEnd && pages > 1 ? (
            <nav aria-label={t('pagination')} className="flex items-center justify-between gap-2 border-t border-border pt-4">
              <Button className="h-11 max-[22rem]:px-2.5" variant="outline" disabled={page <= 1} onClick={() => go({ page: page - 1 })}>
                {t('previous')}
              </Button>
              <span className="text-center text-sm text-muted-foreground">{t('pageOf', { page, pages })}</span>
              <Button className="h-11 max-[22rem]:px-2.5" variant="outline" disabled={page >= pages} onClick={() => go({ page: page + 1 })}>
                {t('next')}
              </Button>
            </nav>
          ) : null}
        </section>
      </Card>
      <Dialog open={entry !== undefined} onOpenChange={(open) => { if (!open) closeEntry(); }}>
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl p-5 sm:p-8"
          closeLabel={t('close')}
          closeClassName="top-2 right-2 grid size-11 place-items-center rounded-lg hover:bg-muted active:bg-muted sm:top-4 sm:right-4"
          onOpenAutoFocus={() => {
            // The close callback runs after the router has moved to the list.
            returnTo.current = origin;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const source = returnTo.current;
            const row = source && document.querySelector<HTMLElement>(`[data-entry-key="${source.key}"]`);
            (row ?? listHeading.current)?.focus({ preventScroll: true });
            if (source) window.scrollTo(0, source.scrollY);
            returnTo.current = undefined;
          }}
        >
          {entry ? (
            <LedgerEntryDetail
              accountId={id}
              entry={listed}
              entryKey={entry}
              onOpenEntry={openEntry}
              renderPurchaseAction={(receipt) => (
                <ReportPurchaseLink email={import.meta.env.WALLET_FINANCIAL_RESPONSIBLE} receipt={receipt} />
              )}
              titleAs={DialogTitle}
            />
          ) : <DialogTitle className="sr-only">{t('title')}</DialogTitle>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
