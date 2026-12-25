import { formatPayoutReference, type BasePayoutRequestResponse } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, cn, EmptyState, Money, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PayoutStatusBadge } from '../../../components/payouts/PayoutStatusBadge';
import { formatPayoutDay } from '../../../components/payouts/payouts.pure';

const SKELETON_ROWS = 3;

export interface PayoutListProps {
  state: 'loading' | 'failed' | 'pastEnd' | 'ready';
  requests: readonly BasePayoutRequestResponse[];
  page: number;
  pages: number;
  firstPageLink: ReactNode;
  onPageChange: (page: number) => void;
  onOpen: (id: number) => void;
  onRetry: () => void;
}

export function PayoutList({
  state,
  requests,
  page,
  pages,
  firstPageLink,
  onPageChange,
  onOpen,
  onRetry,
}: PayoutListProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payouts' });
  return (
    <Card aria-labelledby="payout-list-title" className="min-w-0 p-5 sm:p-8" role="region">
      <CardTitle id="payout-list-title">{t('list.title')}</CardTitle>
      <div className={cn('mt-4', state !== 'ready' && 'min-h-[12.125rem]')}>
        {state === 'loading' ? (
          <div aria-busy="true" className="divide-y divide-border">
            <span className="sr-only" role="status">
              {t('list.loading')}
            </span>
            {Array.from({ length: SKELETON_ROWS }, (_, row) => (
              <div key={row}>
                <div className="flex h-16 items-center justify-between gap-3">
                  <div className="grid gap-1.5">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                  <div className="grid justify-items-end gap-1.5">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {state === 'failed' ? (
          <Alert title={t('list.failed')} variant="destructive">
            <Button className="mt-2 h-11" onClick={onRetry} variant="outline">
              {t('retry')}
            </Button>
          </Alert>
        ) : null}
        {state === 'pastEnd' ? (
          <EmptyState action={firstPageLink} className="border-0 bg-transparent px-0 py-8" title={t('list.pastEnd')} />
        ) : null}
        {state === 'ready' ? (
          <ul className="divide-y divide-border">
            {requests.map((request) => (
              <li key={request.id}>
                <button
                  className="-mx-3 flex h-16 w-[calc(100%+1.5rem)] items-center justify-between gap-3 rounded-lg px-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring active:bg-muted"
                  data-payout-id={request.id}
                  onClick={() => onOpen(request.id)}
                  type="button"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span className="truncate font-medium">{formatPayoutReference(request.id)}</span>
                    {request.updatedAt ? (
                      <time className="text-xs text-muted-foreground" dateTime={request.updatedAt}>
                        {formatPayoutDay(request.updatedAt, i18n.language)}
                      </time>
                    ) : null}
                  </span>
                  <span className="grid shrink-0 justify-items-end gap-0.5">
                    <Money cents={request.amount.amount} className="font-medium" locale={i18n.language} />
                    {request.status ? <PayoutStatusBadge state={request.status} /> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {state === 'ready' && pages > 1 ? (
        <nav aria-label={t('list.pagination')} className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-4">
          <Button className="h-11" disabled={page <= 1} onClick={() => onPageChange(page - 1)} variant="outline">
            {t('list.previous')}
          </Button>
          <span className="text-center text-sm text-muted-foreground">{t('list.pageOf', { page, pages })}</span>
          <Button className="h-11" disabled={page >= pages} onClick={() => onPageChange(page + 1)} variant="outline">
            {t('list.next')}
          </Button>
        </nav>
      ) : null}
    </Card>
  );
}
