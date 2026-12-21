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
  formatMoney,
} from '@sudosos/ui';
import { AlertCircle, ChevronRight } from 'lucide-react';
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
  const hasFines = Boolean(balance && fineSummary.grossCents > 0);

  return (
    <Card className="overflow-hidden">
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
              {hasFines ? (
                <p
                  className="pt-0.5 text-sm leading-snug text-muted-foreground"
                  data-testid="user-fines-section"
                >
                  <Money
                    cents={fineSummary.remainingCents}
                    className="tabular-nums"
                    locale={i18n.language}
                    variant="debt"
                  />{' '}
                  {t('users.balance.ofBalanceIsFines')}
                  {fineSummary.waivedCents > 0 ? (
                    <>
                      {' '}
                      <span className="tabular-nums">
                        (
                        {t('users.balance.alreadyWaivedInline', {
                          amount: formatMoney(fineSummary.waivedCents, i18n.language),
                        })}
                        )
                      </span>
                    </>
                  ) : null}
                </p>
              ) : null}
            </div>

            <div className="flex min-h-5 items-center justify-between gap-4 text-sm leading-5">
              <span className="text-muted-foreground">{t('users.balance.lastTransaction')}</span>
              {showLoading ? (
                <Skeleton className="h-4 w-28" data-testid="balance-last-tx-skeleton" />
              ) : (
                <span className="text-right tabular-nums text-foreground">
                  {balance?.lastTransactionDate ? (
                    <time
                      className="inline-block min-w-[6.5rem] text-right"
                      dateTime={balance.lastTransactionDate}
                    >
                      {formatDate(balance.lastTransactionDate, i18n.language)}
                    </time>
                  ) : (
                    t('users.balance.noTransactions')
                  )}
                </span>
              )}
            </div>
          </div>
        )}
      </CardContent>

      {hasFines ? (
        <div className="border-t border-border">
          <button
            className="group flex w-full cursor-pointer items-center justify-between gap-3 px-6 py-3 text-left text-sm font-medium text-foreground transition-colors duration-150 hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            onClick={onOpenWaive}
            type="button"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle aria-hidden="true" className="size-4 shrink-0 text-destructive" />
              <span>
                {canWaive ? t('users.actions.waiveFines') : t('users.balance.viewFineBreakdown')}
              </span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
            />
          </button>
        </div>
      ) : null}
    </Card>
  );
}
