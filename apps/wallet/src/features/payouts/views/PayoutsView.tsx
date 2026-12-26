import {
  PAYOUT_REQUESTS_PAGE_SIZE,
  useBalance,
  useOwnOpenPayoutRequest,
  useOwnPayoutRequests,
  useSession,
  useUser,
  type PayoutErrorKey,
  type SessionUser,
} from '@sudosos/api';
import { Button, DocumentTitle, PageHeader } from '@sudosos/ui';
import { Link, Navigate, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CancelPayoutButton } from '../../../components/payouts/CancelPayoutButton';
import { PayoutRequestDialog } from '../../../components/payouts/PayoutRequestDialog';
import { payoutCardState } from '../../../components/payouts/payouts.pure';
import { canOpenPayouts } from '../../../layouts/route-access.pure';
import { createFeatureRouteApi } from '../../../route-trees';
import { PayoutBalanceCard } from '../components/PayoutBalanceCard';
import { PayoutDetailDialog } from '../components/PayoutDetailDialog';
import { PayoutList } from '../components/PayoutList';
import type { PayoutsRouter } from '../routes';

declare module '@tanstack/react-router' {
  interface HistoryState {
    openedPayout?: number;
  }
}

const payoutsRoute = createFeatureRouteApi<PayoutsRouter>()('/authenticated/payouts');

export function PayoutsView() {
  const { user, token, can, hydrated, status } = useSession();
  if (!user || !token || !hydrated || status !== 'authenticated') return null;
  if (!canOpenPayouts({ user, token, can })) return <Navigate replace to="/" />;
  return (
    <Payouts
      canCancel={can('update', 'own', 'PayoutRequest', '*')}
      canRequest={can('create', 'own', 'PayoutRequest', '*')}
      key={user.id}
      user={user}
    />
  );
}

function Payouts({ user, canRequest, canCancel }: { user: SessionUser; canRequest: boolean; canCancel: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  const { page, request } = payoutsRoute.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const openedPayout = useLocation({ select: (location) => location.state.openedPayout });
  const container = useRef<HTMLDivElement>(null);
  const requestButton = useRef<HTMLButtonElement>(null);
  const lastOpened = useRef<number>(undefined);
  const balance = useBalance();
  const account = useUser(user.id);
  const waiting = useOwnOpenPayoutRequest(user.id);
  const list = useOwnPayoutRequests(user.id, { page });
  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState<PayoutErrorKey | null>(null);

  const cents = balance.data?.amount.amount;
  const count = list.data?._pagination.count;
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAYOUT_REQUESTS_PAGE_SIZE));
  const showList = count === undefined ? list.isError || page > 1 : count > 0;

  function openRequest(id: number) {
    lastOpened.current = id;
    void navigate({
      to: '/payouts',
      search: { page, request: id },
      state: { openedPayout: id },
      resetScroll: false,
    });
  }

  function closeRequest() {
    if (openedPayout) router.history.back();
    else void navigate({ to: '/payouts', search: { page }, replace: true, resetScroll: false });
  }

  function finishRequesting(result: PayoutErrorKey | null) {
    setRequesting(false);
    setNotice(result);
    container.current?.focus({ preventScroll: true });
  }

  return (
    <div
      className="mx-auto grid w-full max-w-3xl min-w-0 gap-4 rounded-sm outline-none sm:gap-6"
      ref={container}
      tabIndex={-1}
    >
      <DocumentTitle name={t('title')} />
      <PageHeader title={t('title')} />
      <PayoutBalanceCard
        canRequest={canRequest}
        cancelButton={
          canCancel && waiting.data ? (
            <CancelPayoutButton
              key={waiting.data.id}
              onCancelled={() => finishRequesting(null)}
              onFailed={(error) => finishRequesting(error === 'invalidStateTransition' ? null : error)}
              requestId={waiting.data.id}
            />
          ) : null
        }
        cents={cents}
        notice={notice}
        requestButtonRef={requestButton}
        onRequest={() => {
          setNotice(null);
          setRequesting(true);
        }}
        onRetry={() => void Promise.all([balance.refetch(), waiting.refetch()])}
        onView={openRequest}
        state={payoutCardState(balance, waiting)}
        waiting={waiting.data}
      />
      {showList ? (
        <PayoutList
          firstPageLink={
            <Button asChild className="h-11" variant="outline">
              <Link search={{ page: 1 }} to="/payouts">
                {t('list.firstPage')}
              </Link>
            </Button>
          }
          onOpen={openRequest}
          onPageChange={(next) => void navigate({ to: '/payouts', search: { page: next } })}
          onRetry={() => void list.refetch()}
          page={page}
          pages={pages}
          requests={list.data?.records ?? []}
          state={list.data ? (page > pages ? 'pastEnd' : 'ready') : list.isError ? 'failed' : 'loading'}
        />
      ) : null}
      <PayoutRequestDialog
        active={(account.data?.active ?? user.active) !== false}
        cents={cents ?? 0}
        onClose={() => setRequesting(false)}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (requestButton.current ?? container.current)?.focus({ preventScroll: true });
        }}
        onRefusedForWaiting={() => finishRequesting('openRequestExists')}
        onRequested={() => finishRequesting(null)}
        open={requesting}
        purpose="payout"
        recheckWaiting={waiting.refetch}
        user={user}
      />
      <PayoutDetailDialog
        canCancel={canCancel}
        onClose={closeRequest}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const row = document.querySelector<HTMLElement>(`[data-payout-id="${lastOpened.current}"]`);
          (row ?? container.current)?.focus({ preventScroll: true });
        }}
        requestId={request}
        userId={user.id}
      />
    </div>
  );
}
