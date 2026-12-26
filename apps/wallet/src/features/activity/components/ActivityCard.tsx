import { LEDGER_PAGE_SIZE } from '@sudosos/api';
import { LedgerList, LedgerListSkeleton, type LedgerEntry, type LedgerKey, type UnreadableEntry } from '@sudosos/ledger';
import {
  Alert,
  Button,
  Card,
  CardTitle,
  EmptyState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@sudosos/ui';
import type { ReactNode, Ref } from 'react';
import { useTranslation } from 'react-i18next';

export interface PeriodOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ActivityCardProps {
  state: 'loading' | 'failed' | 'pastEnd' | 'ready';
  entries: Array<LedgerEntry | UnreadableEntry>;
  page: number;
  pages: number;
  periods: PeriodOption[];
  period: string;
  headingRef?: Ref<HTMLHeadingElement>;
  listRef?: Ref<HTMLDivElement>;
  firstPageLink: ReactNode;
  onPeriodChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onOpenEntry: (key: LedgerKey) => void;
  onRetry: () => void;
}

export function ActivityCard({
  state,
  entries,
  page,
  pages,
  periods,
  period,
  headingRef,
  listRef,
  firstPageLink,
  onPeriodChange,
  onPageChange,
  onOpenEntry,
  onRetry,
}: ActivityCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'activity' });
  const footer = 'flex items-center justify-between gap-2 border-t border-border pt-4';

  return (
    <Card
      role="region"
      aria-labelledby="activity-title"
      className="mx-auto flex min-h-0 w-full min-w-0 max-w-3xl flex-col p-5 sm:p-8"
      data-viewport-fit=""
    >
      <div className="flex min-h-0 flex-col gap-4 sm:gap-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3 sm:pb-4">
          <CardTitle
            level={1}
            id="activity-title"
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 rounded-sm wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            {t('title')}
          </CardTitle>
          <div className="flex min-w-0 items-center gap-2 max-[22rem]:w-full">
            <label className="text-sm text-muted-foreground" htmlFor="activity-period" id="activity-range">
              {t('range')}
            </label>
            <Select value={period} onValueChange={onPeriodChange}>
              <SelectTrigger
                id="activity-period"
                aria-labelledby="activity-range"
                className="h-11 w-auto min-w-0 max-[22rem]:flex-1 sm:w-44"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {periods.map(({ value, label, disabled }) => (
                  <SelectItem key={value} value={value} disabled={disabled}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {state === 'loading' || state === 'ready' ? (
          <div
            key={`${period}-${page}`}
            ref={listRef}
            className="relative -mx-5 -my-4 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:-mx-8 sm:-my-5 sm:px-8 sm:py-5"
            data-testid="activity-list"
          >
            {state === 'loading' ? (
              <LedgerListSkeleton alignToCard rows={LEDGER_PAGE_SIZE} />
            ) : (
              <LedgerList alignToCard entries={entries} dayHeadingLevel={2} onOpen={onOpenEntry} />
            )}
          </div>
        ) : null}
        {state === 'loading' ? (
          <div className={footer} aria-hidden="true">
            <Skeleton className="h-11 w-24" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-11 w-24" />
          </div>
        ) : null}
        {state === 'failed' ? (
          <Alert variant="destructive" title={t('error')}>
            <Button className="h-11" variant="outline" onClick={onRetry}>
              {t('retry')}
            </Button>
          </Alert>
        ) : null}
        {state === 'pastEnd' ? (
          <EmptyState
            className="border-0 bg-transparent px-0 py-5"
            title={t('pastEnd')}
            description={t('pastEndHint')}
            action={firstPageLink}
          />
        ) : null}
        {state === 'ready' && pages > 1 ? (
          <nav aria-label={t('pagination')} className={footer}>
            <Button className="h-11 max-[22rem]:px-2.5" variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
              {t('previous')}
            </Button>
            <span className="text-center text-sm text-muted-foreground">{t('pageOf', { page, pages })}</span>
            <Button className="h-11 max-[22rem]:px-2.5" variant="outline" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
              {t('next')}
            </Button>
          </nav>
        ) : null}
      </div>
    </Card>
  );
}
