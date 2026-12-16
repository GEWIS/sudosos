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
import { Alert, Card, CardTitle, Money, PageHeader, cn, formatMoney } from '@sudosos/ui';
import { readDepositId } from '../../../layouts/route-access.pure';
import { BalanceRecovery } from '../components/BalanceRecovery';
import { Activity } from '../components/Activity';
import { Checkout, type TopupVerification } from '../components/Checkout';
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
    online && !balance.isError && amount && supported(amount) && can('create', 'all', 'StripeDeposit', '*')
      ? (verification?: TopupVerification) => <Checkout id={id} balance={amount.amount} refresh={refresh} verification={verification} />
      : undefined;
  function renderCard(controls: React.ReactNode, pendingCents?: number, note?: React.ReactNode) {
    const total = pendingCents !== undefined && amount ? amount.amount + pendingCents : undefined;
    const projected = Number.isSafeInteger(total) ? total : undefined;
    return (
      <Card className="min-w-0 p-5 pt-7 sm:p-8">
        <CardTitle>{t('title')}</CardTitle>
        <div className="mt-3 text-center text-[clamp(2.75rem,13vw,4rem)] font-semibold leading-none sm:text-[4rem]">
          {projected !== undefined && <span className="sr-only">{t('expected')} </span>}
          {amount && supported(amount) ? (
            <Money
              className={cn('text-[1em] font-semibold sm:text-[1em]', projected !== undefined && 'text-foreground/80')}
              data-testid={projected === undefined ? 'balance' : 'projected-balance'}
              cents={projected ?? amount.amount}
              variant="hero"
              locale={i18n.language}
            />
          ) : <span aria-hidden="true">—</span>}
        </div>
        <div className="grid min-h-6 content-center justify-items-center text-center text-xs leading-4 text-muted-foreground">
          {fines > 0 && <span>{t('includes', { amount: formatMoney(fines, i18n.language) })}</span>}
          {balance.isError && controls && (
            <span role="alert">
              {t('balanceError')}{' '}
              <button type="button" className="underline" disabled={balance.isFetching} onClick={refresh}>{t('refresh')}</button>
            </span>
          )}
          {note || (balance.isFetching && <span role="status">{t(amount ? 'checking' : 'loading')}</span>)}
          {amount && !supported(amount) && <span role="status">{t('unsupported')}</span>}
        </div>
        <div className="grid min-h-52 border-t border-border pt-5 min-[24rem]:min-h-48">
          {balance.isError && !controls ? (
            <BalanceRecovery
              title={t('balanceError')}
              detail={amount && t('last', { date: new Date(balance.dataUpdatedAt).toLocaleString(i18n.language) })}
              role="alert"
              busy={balance.isFetching}
              action={t('refresh')}
              onCheck={refresh}
            />
          ) : controls}
        </div>
      </Card>
    );
  }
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
      {showActivity ? <Activity id={id} activity={activity} /> : null}
      {transfers ? <Processing id={id} depositId={depositId} /> : null}
    </div>
  );
}
