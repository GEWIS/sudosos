import { useTranslation } from 'react-i18next';
import { useLocation } from '@tanstack/react-router';
import {
  useRecentActivity,
  useRefreshWallet,
  useBalance,
  useMaintenance,
  useSession,
} from '@sudosos/api';
import { Alert, PageHeader, cn } from '@sudosos/ui';
import { canOpenActivity, isWalletSession, readDepositId } from '../../../layouts/route-access.pure';
import { WrappedAnnouncement } from '../../../components/wrapped/WrappedAnnouncement';
import { BalanceCard } from '../components/BalanceCard';
import { Activity } from '../components/Activity';
import { Checkout, type TopupVerification } from '../components/Checkout';
import { Processing, Receipt } from '../components/Payments';
import { ServiceMessage } from '../components/ServiceMessage';
import { supported } from '../hooks/wallet.pure';

export function BalanceAndTopupView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { user, token, can, hydrated, status } = useSession();
  if (!user || !token || !hydrated || status !== 'authenticated') return null;
  if (!can('get', 'own', 'Balance', '*') || !isWalletSession(user, token))
    return <Alert>{t('denied')}</Alert>;
  return <Wallet key={user.id} id={user.id} />;
}

function Wallet({ id }: { id: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { can, user, token } = useSession();
  const name = user?.firstName?.trim();
  const maintenance = useMaintenance();
  const balance = useBalance();
  const amount = balance.data?.amount;
  const fine = balance.data?.fine;
  const waived = balance.data?.fineWaived;
  const fines = fine && supported(fine) && (!waived || supported(waived)) ? fine.amount - (waived?.amount ?? 0) : 0;
  const transfers = can('get', 'own', 'Transfer', '*');
  const showActivity = transfers && can('get', 'own', 'Transaction', '*');
  const activity = useRecentActivity(id, showActivity);
  const search = useLocation({ select: (location) => location.searchStr });
  const depositId = transfers ? readDepositId(new URLSearchParams(search)) : undefined;
  const refresh = useRefreshWallet(id, depositId);
  const online = !maintenance.active && !maintenance.isPending;
  const checkout =
    online && !balance.isError && amount && supported(amount) && can('create', 'all', 'StripeDeposit', '*')
      ? (verification?: TopupVerification) => <Checkout id={id} balance={amount.amount} refresh={refresh} verification={verification} />
      : undefined;
  const topup = !maintenance.active && can('create', 'all', 'StripeDeposit', '*');
  function renderCard(controls: React.ReactNode, pendingCents?: number, note?: React.ReactNode) {
    const total = pendingCents !== undefined && amount ? amount.amount + pendingCents : undefined;
    const projected = Number.isSafeInteger(total) ? total : undefined;
    return (
      <BalanceCard
        loading={balance.isPending}
        failed={balance.isError}
        fetching={balance.isFetching}
        cents={amount && supported(amount) ? amount.amount : undefined}
        unsupported={!!amount && !supported(amount)}
        projected={projected}
        fines={fines}
        lastConfirmed={amount ? balance.dataUpdatedAt : undefined}
        topup={topup}
        controls={controls}
        note={note}
        onRefresh={refresh}
      />
    );
  }
  return (
    <div
      className={cn(
        'mx-auto grid w-full max-w-[30rem] min-w-0 gap-4 sm:gap-5',
        showActivity && 'lg:max-w-none lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-6',
      )}
    >
      <PageHeader
        className="min-w-0 lg:col-span-2 [&>div]:min-w-0 [&_h1]:font-medium [&_h1]:[overflow-wrap:anywhere]"
        title={name ? t('welcome', { name }) : t('welcomeFallback')}
      />
      <ServiceMessage className="min-w-0 lg:col-span-2" />
      <WrappedAnnouncement className="min-w-0 lg:col-span-2" userId={id} />
      {depositId && online ? (
        <Receipt
          balanceUpdatedAt={balance.dataUpdatedAt}
          lastTransferId={balance.data?.lastTransferId}
          checkout={checkout}
          renderCard={renderCard}
          key={depositId}
          id={id}
          depositId={depositId}
          records={showActivity && activity.isSuccess && balance.isSuccess ? activity.data.records : []}
        />
      ) : (
        renderCard(checkout?.())
      )}
      {showActivity ? <Activity id={id} activity={activity} canOpenAll={canOpenActivity({ user, token, can })} /> : null}
      {transfers ? <Processing id={id} depositId={depositId} /> : null}
    </div>
  );
}
