import { Button, formatMoney, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { HandCoins } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { moneyLocale } from '../../hooks/debt.pure';
import type { DebtListState } from '../shared/DebtListCard';

export interface AdministrativeCostsActionsProps {
  state: DebtListState;
  notificationCount: number;
  handoutCount: number;
  handoutCents: number;
  trail: readonly BreadcrumbCrumb[];
  onRetry?: () => void;
}

export function AdministrativeCostsActions({
  state,
  notificationCount,
  handoutCount,
  handoutCents,
  trail,
  onRetry,
}: AdministrativeCostsActionsProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
      data-testid="administrative-costs-actions"
    >
      <Button asChild>
        <Link state={breadcrumbLinkState(trail)} to="/debt-and-fines/administrative-costs/new">
          <HandCoins aria-hidden="true" className="size-4" />
          {t('administrativeCosts.start')}
        </Link>
      </Button>
      {state === 'loading' ? <Skeleton className="h-5 w-64" /> : null}
      {state === 'error' ? (
        <div className="flex items-center gap-2 text-sm text-destructive" role="alert">
          <span>{t('administrativeCosts.waitingLoadError')}</span>
          {onRetry ? (
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {t('common.retry')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {state === 'loaded' ? (
        <p className="text-sm tabular-nums text-muted-foreground">
          {notificationCount + handoutCount === 0
            ? t('administrativeCosts.nobodyWaiting')
            : t('administrativeCosts.waiting', {
                notification: notificationCount,
                handout: handoutCount,
                amount: formatMoney(handoutCents, moneyLocale(i18n.language)),
              })}
        </p>
      ) : null}
    </div>
  );
}
