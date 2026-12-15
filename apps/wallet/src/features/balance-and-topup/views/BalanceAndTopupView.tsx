import { useTranslation } from 'react-i18next';
import { useLocation } from '@tanstack/react-router';
import {
  decodeSudososToken,
  useRecentActivity,
  useRefreshWallet,
  useBalance,
  useMaintenance,
  useSession,
} from '@sudosos/api';
import { Alert, Button, Card, CardTitle, Money, PageHeader, cn, formatMoney } from '@sudosos/ui';
import { readDepositId } from '../../../layouts/route-access.pure';
import { Activity } from '../components/Activity';
import { Checkout } from '../components/Checkout';
import { Processing, Receipt } from '../components/Payments';
import { supported } from '../hooks/wallet.pure';

export function BalanceAndTopupView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { user, token, can, hydrated, status } = useSession();
  if (!user || !token || !hydrated || status !== 'authenticated') return null;
  if (
    !can('get', 'own', 'Balance', '*') ||
    user.type === 'POINT_OF_SALE' ||
    user.type === 'INTEGRATION' ||
    decodeSudososToken(token).posId !== undefined
  )
    return <Alert>{t('denied')}</Alert>;
  return <Wallet key={user.id} id={user.id} />;
}

function Wallet({ id }: { id: number }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const { can, user } = useSession();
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
    online && !balance.isError && amount && supported(amount) && can('create', 'all', 'StripeDeposit', '*') ? (
      <Checkout id={id} balance={amount.amount} refresh={refresh} />
    ) : null;
  return (
    <div
      className={cn(
        'mx-auto grid w-full max-w-[30rem] min-w-0 gap-4 sm:gap-5',
        // From lg: balance and top-up on the left, activity in the wider right column.
        showActivity && 'lg:max-w-none lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-6',
      )}
    >
      <PageHeader
        className="min-w-0 lg:col-span-2 [&>div]:min-w-0 [&_h1]:font-medium [&_h1]:[overflow-wrap:anywhere]"
        title={name ? t('welcome', { name }) : t('welcomeFallback')}
      />
      <Card className="grid min-w-0 gap-6 p-5 pt-7 sm:p-8">
        <div className="grid gap-3">
          <CardTitle>{t('title')}</CardTitle>
          <div className="grid justify-items-center gap-2 text-center">
            {balance.isPending ? <p role="status">{t('loading')}</p> : null}
            {amount && supported(amount) ? (
              <Money
                className="text-[clamp(2.75rem,13vw,4rem)] font-semibold text-foreground sm:text-[4rem]"
                data-testid="balance"
                cents={amount.amount}
                variant="hero"
                locale={i18n.language}
              />
            ) : amount ? (
              <Alert>{t('unsupported')}</Alert>
            ) : null}
            {fines > 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('includes', { amount: formatMoney(fines, i18n.language) })}
              </p>
            ) : null}
            {balance.isFetching && amount ? (
              <span role="status" className="text-xs text-muted-foreground">
                {t('checking')}
              </span>
            ) : null}
          </div>
        </div>
        {balance.isError ? (
          <Alert variant="destructive" title={t('balanceError')}>
            {amount ? t('last', { date: new Date(balance.dataUpdatedAt).toLocaleString(i18n.language) }) : null}
            <Button variant="outline" disabled={balance.isFetching} onClick={refresh}>
              {t('refresh')}
            </Button>
          </Alert>
        ) : null}
        {transfers ? <Processing id={id} depositId={depositId} /> : null}
        {depositId && online ? (
          <Receipt
            key={depositId}
            id={id}
            depositId={depositId}
            records={showActivity && activity.isSuccess && balance.isSuccess ? activity.data.records : []}
          >
            {checkout}
          </Receipt>
        ) : (
          checkout
        )}
      </Card>
      {showActivity ? <Activity id={id} activity={activity} /> : null}
    </div>
  );
}
