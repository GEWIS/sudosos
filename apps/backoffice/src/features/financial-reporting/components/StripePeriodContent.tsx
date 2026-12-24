import type { StripeTotals, TransferResponse, TransferWindow } from '@sudosos/api';
import {
  Alert,
  Button,
  cn,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  formatMoney,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { Fragment, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { accountName, formatInstant, formatInstantDay } from '../hooks/format.pure';
import {
  endingWith,
  firstInWindow,
  isEmptyWindow,
  isInWindow,
  lastInWindow,
  startingWith,
} from '../hooks/stripe-period.pure';

export interface EdgePayments {
  state: 'loading' | 'error' | 'loaded';
  payments: readonly TransferResponse[];
  isExtending: boolean;
  onRetry: () => void;
  onShowMore: () => void;
}

export interface StripePeriodContentProps {
  period: TransferWindow;
  value: TransferWindow;
  start: EdgePayments;
  end: EdgePayments;
  totals: { state: 'loading' | 'error' | 'loaded'; data?: StripeTotals };
  onChange: (value: TransferWindow) => void;
  onRetryTotals: () => void;
  onApply: () => void;
  onReset: () => void;
  onCancel: () => void;
}

const MIN_DATE = '1970-01-01T00:00:00.000Z';
const MAX_DATE = '9999-12-31T00:00:00.000Z';
const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

function stripeCategory(payment: TransferResponse): 'deposit' | 'terminalPayment' | 'paymentRequest' {
  if (payment.paymentRequest) return 'paymentRequest';
  return payment.terminalPayment ? 'terminalPayment' : 'deposit';
}

function PaymentList({
  legend,
  edge,
  edgeLabel,
  window,
  selected,
  edgePayments: { state, payments, isExtending, onRetry, onShowMore },
  onSelect,
}: {
  legend: string;
  edge: string;
  edgeLabel: string;
  window: TransferWindow;
  selected?: TransferResponse;
  edgePayments: EdgePayments;
  onSelect: (payment: TransferResponse) => void;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const name = useId();
  const locale = i18n.language;
  const boundary = payments.findIndex(({ createdAt }) => Date.parse(createdAt!) >= Date.parse(edge));
  const boundaryIndex = boundary === -1 ? payments.length : boundary;
  const marker = (
    <li className="flex items-center gap-2 px-3 py-1 text-xs font-medium text-accent-text">
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
      {edgeLabel}
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </li>
  );

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="h-64 overflow-y-auto rounded-lg border border-border">
        {state === 'loading' ? (
          <div aria-busy="true" className="flex flex-col">
            {SKELETON_ROWS.map((row) => (
              <div className="flex h-16 items-center justify-between gap-3 px-3" key={row}>
                <Skeleton className="h-10 w-40" />
                <Skeleton className="h-4 w-14" />
              </div>
            ))}
          </div>
        ) : state === 'error' ? (
          <div className="p-3">
            <Alert variant="destructive">
              <div className="flex flex-wrap items-center gap-2">
                <span>{t('stripePeriod.loadError')}</span>
                <Button onClick={onRetry} size="sm" variant="outline">
                  {t('actions.retry')}
                </Button>
              </div>
            </Alert>
          </div>
        ) : payments.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            {t('stripePeriod.empty', { day: formatInstantDay(edge, locale) })}
          </p>
        ) : (
          <ul>
            {payments.map((payment, index) => (
              <Fragment key={payment.id}>
                {index === boundaryIndex ? marker : null}
                <li>
                  <label
                    className={cn(
                      'flex min-h-16 cursor-pointer items-center gap-3 px-3 py-1.5 text-sm hover:bg-muted/50',
                      isInWindow(window, payment) ? 'bg-primary-soft/60' : 'text-muted-foreground',
                    )}
                  >
                    <input
                      aria-label={[
                        payment.to ? accountName(payment.to) : `#${payment.id}`,
                        formatMoney(payment.amountInclVat.amount, locale),
                        formatInstant(payment.createdAt!, locale),
                      ].join(', ')}
                      checked={payment.id === selected?.id}
                      className="size-4 shrink-0 cursor-pointer accent-primary"
                      name={name}
                      onChange={() => onSelect(payment)}
                      type="radio"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate font-medium">
                          {payment.to ? accountName(payment.to) : `#${payment.id}`}
                        </span>
                        <Money cents={payment.amountInclVat.amount} className="shrink-0" locale={locale} />
                      </span>
                      <span className="flex flex-wrap gap-x-1 text-xs text-muted-foreground">
                        <time dateTime={payment.createdAt}>
                          {formatInstant(payment.createdAt!, locale)}
                        </time>
                        <span>· {t(`categories.${stripeCategory(payment)}`)}</span>
                      </span>
                      <span className="text-xs break-words text-muted-foreground">
                        {payment.description}
                      </span>
                    </span>
                  </label>
                </li>
              </Fragment>
            ))}
            {boundaryIndex === payments.length ? marker : null}
          </ul>
        )}
      </div>
      <Button
        className="h-auto self-start p-0 text-xs"
        disabled={state !== 'loaded' || isExtending}
        onClick={onShowMore}
        size="sm"
        variant="link"
      >
        {t('stripePeriod.showMore')}
      </Button>
    </fieldset>
  );
}

export function StripePeriodContent({
  period,
  value,
  start,
  end,
  totals,
  onChange,
  onRetryTotals,
  onApply,
  onReset,
  onCancel,
}: StripePeriodContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const isReversed = isEmptyWindow(value);
  const count = totals.data?.count ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t('stripePeriod.title')}</DialogTitle>
        <DialogDescription>{t('stripePeriod.description')}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 md:grid-cols-2">
        <PaymentList
          edge={period.fromDate}
          edgeLabel={t('stripePeriod.startsHere')}
          edgePayments={start}
          legend={t('stripePeriod.first')}
          onSelect={(payment) => onChange(startingWith(value, payment))}
          selected={firstInWindow({ ...value, tillDate: MAX_DATE }, start.payments)}
          window={value}
        />
        <PaymentList
          edge={period.tillDate}
          edgeLabel={t('stripePeriod.endsHere')}
          edgePayments={end}
          legend={t('stripePeriod.last')}
          onSelect={(payment) => onChange(endingWith(value, payment))}
          selected={lastInWindow({ ...value, fromDate: MIN_DATE }, end.payments)}
          window={value}
        />
      </div>
      <div
        aria-live="polite"
        className="flex min-h-12 flex-wrap items-baseline gap-x-3 rounded-lg bg-muted/40 px-4 py-2.5"
        data-testid="stripe-period-total"
      >
        {isReversed ? (
          <span className="text-sm text-destructive">{t('stripePeriod.reversed')}</span>
        ) : totals.state === 'error' ? (
          <>
            <span className="text-sm text-destructive">{t('stripePeriod.loadError')}</span>
            <Button onClick={onRetryTotals} size="sm" variant="outline">
              {t('actions.retry')}
            </Button>
          </>
        ) : totals.state === 'loading' || !totals.data ? (
          <Skeleton className="h-7 w-48 self-center" />
        ) : (
          <>
            <Money
              cents={totals.data.amountCents}
              className="text-xl font-bold"
              locale={i18n.language}
            />
            <span className="text-sm text-muted-foreground">
              {t('stripePeriod.total', { count })}, {t('stripePeriod.beforeFees')}
            </span>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button onClick={onReset} variant="ghost">
          {t('stripePeriod.sameAsPeriod')}
        </Button>
        <div className="flex gap-2">
          <Button onClick={onCancel} variant="outline">
            {t('actions.cancel')}
          </Button>
          <Button disabled={isReversed || totals.state !== 'loaded'} onClick={onApply}>
            {t('actions.apply')}
          </Button>
        </div>
      </div>
    </div>
  );
}
