import { useCallback, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js/pure';
import type { Appearance, Stripe, StripeElements } from '@stripe/stripe-js';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useCreateDeposit, useStripeConfig, useUser, type StripePublicKeyResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  FormField,
  formatMoney,
  formatMoneyParts,
  type ColorMode,
  type InputProps,
  Input,
  Money,
  Skeleton,
  useColorMode,
} from '@sudosos/ui';
import { BalanceRecovery } from './BalanceRecovery';
import {
  canTopup,
  cents,
  defaultAmount,
  depositError,
  limitError,
  topupRoom,
  topupRule,
  validConfig,
  type TopupLimits,
} from '../hooks/wallet.pure';

const schema = z.object({ amount: z.string().refine((raw) => cents(raw) !== undefined) });

function paymentAppearance(mode: ColorMode): Appearance {
  const styles = getComputedStyle(document.documentElement);
  const color = (token: string) => styles.getPropertyValue(token).trim();
  return {
    theme: mode === 'dark' ? 'night' : 'stripe',
    variables: {
      colorBackground: color('--surface-card'),
      accordionItemSpacing: '0px',
      colorText: color('--surface-foreground'),
      colorTextSecondary: color('--surface-muted-foreground'),
      colorTextPlaceholder: color('--surface-muted-foreground'),
      colorPrimary: color('--brand-accent-text'),
      colorDanger: color('--status-destructive'),
    },
    rules: {
      '.AccordionItem': {
        backgroundColor: 'transparent',
        border: 'none',
        borderBottom: `1px solid ${color('--surface-border')}`,
        borderRadius: '0',
        boxShadow: 'none',
      },
      '.Input': { backgroundColor: color('--surface-muted'), boxShadow: 'none' },
      '.Input:focus': { outline: `2px solid ${color('--brand-accent-text')}` },
    },
  };
}

interface Payment {
  stripe: Stripe;
  elements: StripeElements;
  returnUrl: string;
  amount: number;
}

function PaymentDialog({ payment, close, focus }: { payment: Payment; close: () => void; focus: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const [busy, setBusy] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const mount = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const element = payment.elements.create('payment');
      element.mount(node);
      return () => element.destroy();
    },
    [payment],
  );
  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await payment.stripe.confirmPayment({
        elements: payment.elements,
        confirmParams: { return_url: payment.returnUrl },
      });
      if (result.error.type === 'validation_error') {
        setIncomplete(true);
        setBusy(false);
        return;
      }
    } catch {
    }
    setUncertain(true);
    setBusy(false);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focus();
        }}
      >
        <DialogTitle>{t('pay')}</DialogTitle>
        <DialogDescription>
          <Money cents={payment.amount} locale={i18n.language} />
        </DialogDescription>
        <div ref={mount} />
        {incomplete && !uncertain ? <Alert variant="destructive">{t('details')}</Alert> : null}
        {uncertain ? (
          <>
            <Alert variant="warning">{t('unknown')}</Alert>
            <Button asChild>
              <a href={payment.returnUrl}>{t('check')}</a>
            </Button>
          </>
        ) : (
          <Button disabled={busy} aria-busy={busy} onClick={confirm} size="lg">
            {t(busy ? 'checking' : 'confirm')}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EuroInput(props: InputProps) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-xl font-medium text-foreground"
      >
        &euro;
      </span>
      <Input
        className="h-13 rounded-xl border-muted-foreground/75 pl-9 text-xl font-medium tabular-nums [&[readonly]]:bg-muted"
        {...props}
      />
    </div>
  );
}

export interface TopupVerification {
  amount?: number;
  status: 'PENDING' | 'PROCESSING';
  startSeparate: () => void;
}

interface AmountProps {
  verification?: TopupVerification;
  debtOnly?: boolean;
  balance: number;
  limits?: TopupLimits;
  start?: (amount: number) => Promise<Payment>;
  refresh: () => Promise<void>;
}
export function AmountForm({ balance, limits, start, refresh, verification, debtOnly = false }: AmountProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const [payment, setPayment] = useState<Payment>();
  const [problem, setProblem] = useState<ReturnType<typeof depositError>>();
  const [failedAmount, setFailedAmount] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const unpaid = useRef<Payment>(undefined);
  const debt = Math.max(0, -balance);
  const capped = !verification && !!limits && !canTopup(balance, limits);
  const initial = verification ? verification.amount : defaultAmount(balance, limits);
  const decimal = formatMoneyParts(0, i18n.language).decimal;
  const asInput = (value: number) => (value / 100).toFixed(2).replace('.', decimal);
  const {
    register,
    control,
    handleSubmit,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    values: { amount: (debtOnly ? undefined : failedAmount) ?? (initial === undefined ? '' : asInput(initial)) },
    resetOptions: { keepDirtyValues: true },
  });
  const raw = useWatch({ control, name: 'amount' });
  const amount = cents(raw);
  const after = amount === undefined ? undefined : balance + amount;
  const liveLimit = !verification && limits && amount !== undefined ? limitError(balance, amount, limits) : undefined;
  const send = async ({ amount: submitted }: { amount: string }) => {
    const value = cents(submitted);
    if (
      !start || verification || !value || (limits && limitError(balance, value, limits)) ||
      submitting.current || payment || (problem && !debtOnly)
    )
      return;
    if (debtOnly && unpaid.current?.amount === value) {
      setPayment(unpaid.current);
      return;
    }
    submitting.current = true;
    setProblem(undefined);
    setFailedAmount(undefined);
    try {
      unpaid.current = await start(value);
      setPayment(unpaid.current);
    } catch (error) {
      setFailedAmount(submitted);
      setProblem(depositError(error));
    } finally {
      submitting.current = false;
    }
  };
  if (problem === 'unknown') {
    return (
      <BalanceRecovery
        title={t('unconfirmed')}
        detail={t(checked ? 'support' : 'unknown')}
        busy={checking}
        action={t(checking ? 'checking' : 'checkActivity')}
        onCheck={async () => {
          setChecking(true);
          try {
            await refresh();
          } finally {
            setChecking(false);
            setChecked(true);
          }
        }}
        onSeparate={() => { setFailedAmount(undefined); setProblem(undefined); setChecked(false); }}
      />
    );
  }
  const money = (value: number) => formatMoney(value, i18n.language);
  const limitCode = problem === 'low' || problem === 'high' ? problem : liveLimit;
  const limitMessage = !limitCode
    ? undefined
    : !limits
      ? t(limitCode)
      : limitCode === 'low'
        ? debt > 0 && debt < limits.minTopupAmount
          ? t('lowDebt', { min: money(limits.minTopupAmount), debt: money(debt) })
          : t('lowMin', { min: money(limits.minTopupAmount) })
        : (topupRoom(balance, limits) ?? 0) > 0
          ? t('highRoom', { room: money(topupRoom(balance, limits) ?? 0), max: money(limits.maxBalanceAmount) })
          : t('highCap', { max: money(limits.maxBalanceAmount) });
  const error = errors.amount || (raw && !amount) ? t('invalid') : limitMessage ?? (problem ? t(problem) : undefined);
  const capMessage = capped && limits
    ? (topupRoom(balance, limits) ?? 0) > 0
      ? t('nearCap', { min: money(limits.minTopupAmount), max: money(limits.maxBalanceAmount) })
      : t('atCap', { max: money(limits.maxBalanceAmount) })
    : undefined;
  return (
    <form onSubmit={(event) => handleSubmit(send)(event)} className="grid min-w-0">
      <fieldset disabled={isSubmitting || !!payment} className="relative flex min-w-0 flex-col gap-2">
        <FormField
          id="topup-amount"
          label={t('amount')}
          labelAction={verification && (
            <button type="button" className="text-xs leading-none text-muted-foreground underline underline-offset-2" onClick={verification.startSeparate}>
              {t('separate')}
            </button>
          )}
          className="gap-2"
          error={error}
          description={!error && (
            debtOnly ? t('debtOnly') : capMessage ? (
              <span className="block pt-1 text-sm" aria-live="polite">{capMessage}</span>
            ) : (
              <span className="flex flex-wrap justify-between gap-1 pt-1 text-sm" aria-live="polite">
                <span>{t(verification ? 'confirmed' : 'after')}</span>
                {after !== undefined && Number.isSafeInteger(after) && !problem ? (
                  <Money
                    className="font-medium"
                    data-testid={verification ? 'balance' : undefined}
                    cents={verification ? balance : after}
                    locale={i18n.language}
                  />
                ) : (
                  <span>-</span>
                )}
              </span>
            )
          )}
        >
          <EuroInput
            inputMode="decimal"
            disabled={!!verification || capped}
            readOnly={debtOnly}
            placeholder={verification ? '—' : asInput(0)}
            autoComplete="off"
            onFocus={(event) => event.currentTarget.select()}
            {...register('amount', {
              onChange: () => {
                setFailedAmount(undefined);
                setProblem(undefined);
              },
            })}
          />
        </FormField>
        {!verification && !capped && debt > 0 && amount !== debt ? (
          <Button
            variant="link"
            className="absolute -top-3 right-0 min-h-10 text-foreground"
            onClick={() => {
              setFailedAmount(undefined);
              setProblem(undefined);
              resetField('amount', { defaultValue: asInput(debt) });
            }}
          >
            {t('debt')}
          </Button>
        ) : null}
        <div role={verification ? 'status' : undefined} className="mt-auto grid">
          <Button
            ref={submit}
            type="submit"
            size="lg"
            disabled={!!verification || capped || !amount || !!liveLimit || isSubmitting || (!!problem && !debtOnly)}
            className={verification ? 'disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100' : undefined}
            aria-busy={isSubmitting || !!verification}
          >
            {verification ? (
              <span className="inline-flex items-center gap-2">
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                {t(verification.status)}
              </span>
            ) : isSubmitting ? t('starting') : t('topup')}
          </Button>
        </div>
      </fieldset>
      {payment ? (
        <PaymentDialog payment={payment} focus={() => submit.current?.focus()} close={() => setPayment(undefined)} />
      ) : null}
    </form>
  );
}

export function AmountFormSkeleton() {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  return (
    <div className="grid min-w-0" aria-busy="true">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium leading-none text-foreground">{t('amount')}</span>
          <Skeleton className="h-13 rounded-xl" data-testid="amount-skeleton" />
          <div className="text-xs text-muted-foreground">
            <div className="flex flex-wrap justify-between gap-1 pt-1 text-sm">
              <span>{t('after')}</span>
              <Skeleton className="h-4 w-14 self-center" />
            </div>
          </div>
        </div>
        <div className="mt-auto grid">
          <Button type="button" size="lg" disabled>{t('topup')}</Button>
        </div>
      </div>
    </div>
  );
}

export function TopupBlocked() {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  return <p className="text-sm text-muted-foreground">{t('noTopup')}</p>;
}

export function Checkout({ id, balance, refresh, verification }: Pick<AmountProps, 'balance' | 'refresh' | 'verification'> & { id: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const mode = useColorMode();
  const config = useStripeConfig();
  const account = useUser(id);
  const deposit = useCreateDeposit(id);
  if (verification) {
    return <AmountForm key="receipt" balance={balance} verification={verification} refresh={refresh} />;
  }
  const rule = account.isSuccess ? topupRule(account.data.active, balance) : undefined;
  if (rule === 'none') return <TopupBlocked />;
  if (account.isPending || config.isPending) return <AmountFormSkeleton />;
  if (account.isError || config.isError || !validConfig(config.data, window.location.origin))
    return (
      <BalanceRecovery
        title={t('unavailable')}
        action={t('retry')}
        busy={account.isFetching || config.isFetching}
        onCheck={() => {
          void account.refetch();
          void config.refetch();
        }}
      />
    );
  async function start(amount: number, { publicKey, returnUrl }: StripePublicKeyResponse) {
    try {
      const result = await deposit.mutateAsync({
        body: { amount: { amount, currency: 'EUR', precision: 2 } },
      });
      const stripe = await loadStripe(publicKey);
      if (!stripe) throw new Error('Stripe unavailable');
      const url = new URL(returnUrl);
      url.searchParams.set('depositId', String(result.id));
      return {
        stripe,
        elements: stripe.elements({
          clientSecret: result.clientSecret,
          appearance: paymentAppearance(mode),
        }),
        amount,
        returnUrl: url.href,
      };
    } catch (error) {
      if (depositError(error) === 'inactive') void account.refetch();
      throw error;
    } finally {
      deposit.reset();
    }
  }
  return (
    <AmountForm
      key={rule}
      debtOnly={rule === 'debt'}
      balance={balance}
      limits={{
        minTopupAmount: config.data.minTopupAmount,
        maxBalanceAmount: config.data.maxBalanceAmount,
      }}
      start={(amount) => start(amount, config.data)}
      refresh={refresh}
    />
  );
}
