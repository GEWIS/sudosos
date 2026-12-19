import type { BalanceResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { computeFineSummary } from '../hooks/users.pure';

export interface UserBalanceCardProps {
  balance?: BalanceResponse;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  canWaive: boolean;
  onOpenWaive: () => void;
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: 'Europe/Amsterdam',
  }).format(date);
}

export function UserBalanceCard({
  balance,
  isPending,
  isError,
  onRetry,
  canWaive,
  onOpenWaive,
}: UserBalanceCardProps) {
  const { t, i18n } = useTranslation();
  const fineSummary = computeFineSummary(balance);
  const showLoading = isPending && !balance;
  const showError = isError && !balance;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>{t('users.balance.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {showError ? (
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('users.balance.loadError')}</span>
              <Button onClick={onRetry} size="sm" variant="outline">
                {t('users.actions.retry')}
              </Button>
            </div>
          </Alert>
        ) : (
          <div aria-busy={showLoading || undefined} className="space-y-3">
            <div className="space-y-1">
              <p className="text-xs font-medium tracking-[0.02em] text-muted-foreground">
                {t('users.balance.currentBalance')}
              </p>
              <div className="flex h-9 items-center">
                {showLoading ? (
                  <Skeleton className="h-8 w-28" data-testid="balance-amount-skeleton" />
                ) : balance ? (
                  <Money
                    cents={balance.amount.amount}
                    className="text-3xl font-bold leading-9 tracking-[-0.03em] tabular-nums"
                    data-testid="user-balance-amount"
                    locale={i18n.language}
                  />
                ) : null}
              </div>
            </div>

            <div className="flex min-h-5 items-center justify-between gap-4 text-sm leading-5">
              <span className="text-muted-foreground">{t('users.balance.lastTransaction')}</span>
              {showLoading ? (
                <Skeleton className="h-4 w-28" data-testid="balance-last-tx-skeleton" />
              ) : (
                <span className="text-right tabular-nums text-foreground">
                  {balance?.lastTransactionDate
                    ? formatDate(balance.lastTransactionDate, i18n.language)
                    : t('users.balance.noTransactions')}
                </span>
              )}
            </div>
          </div>
        )}

        {balance && fineSummary.grossCents > 0 ? (
          <div
            className="space-y-3 rounded-lg border border-destructive/20 bg-destructive-bg/50 p-3.5"
            data-testid="user-fines-section"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <AlertCircle aria-hidden="true" className="size-4 shrink-0 text-destructive" />
                {t('users.balance.finesTitle')}
              </h3>
              {canWaive ? (
                <Button onClick={onOpenWaive} size="sm" variant="outline">
                  {t('users.actions.waiveFines')}
                </Button>
              ) : null}
            </div>

            <dl className="space-y-1.5 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="font-medium text-foreground">{t('users.balance.remainingFine')}</dt>
                <dd className="text-right tabular-nums">
                  <Money
                    cents={fineSummary.remainingCents}
                    className="tabular-nums"
                    locale={i18n.language}
                    variant="debt"
                  />
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">
                  {t('users.balance.grossFine', { count: fineSummary.nrFines })}
                </dt>
                <dd className="text-right tabular-nums">
                  <Money
                    cents={fineSummary.grossCents}
                    className="tabular-nums"
                    locale={i18n.language}
                  />
                </dd>
              </div>
              {fineSummary.waivedCents > 0 ? (
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">{t('users.balance.waivedFine')}</dt>
                  <dd className="text-right tabular-nums">
                    <Money
                      cents={fineSummary.waivedCents}
                      className="tabular-nums"
                      locale={i18n.language}
                    />
                  </dd>
                </div>
              ) : null}
            </dl>

            {fineSummary.fineSince ? (
              <p className="border-t border-destructive/15 pt-2.5 text-xs tabular-nums text-muted-foreground">
                {t('users.balance.fineSince', {
                  date: formatDate(fineSummary.fineSince, i18n.language),
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
