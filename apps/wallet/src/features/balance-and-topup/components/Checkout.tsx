import { useCallback, useRef, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js/pure';
import type { Appearance, Stripe, StripeElements } from '@stripe/stripe-js';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useCreateDeposit, useStripeConfig, type StripePublicKeyResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  FormField,
  formatMoneyParts,
  type InputProps,
  Input,
  Money,
  useColorMode,
} from '@sudosos/ui';
import { cents, depositError, validConfig } from '../hooks/wallet.pure';

const schema = z.object({ amount: z.string().refine((raw) => cents(raw) !== undefined) });

function darkPaymentAppearance(): Appearance {
  // Stripe renders in an iframe, so pass it the resolved wallet colors.
  const styles = getComputedStyle(document.documentElement);
  const color = (token: string) => styles.getPropertyValue(token).trim();
  return {
    theme: 'night',
    variables: {
      colorBackground: color('--surface-muted'),
      colorText: color('--surface-foreground'),
      colorTextSecondary: color('--surface-muted-foreground'),
      colorTextPlaceholder: color('--surface-muted-foreground'),
      colorPrimary: color('--brand-accent-text'),
      colorDanger: color('--status-destructive'),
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
      // A transport error cannot tell us whether the provider accepted the payment.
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
      <Input className="h-13 rounded-xl border-muted-foreground/75 pl-9 text-xl font-medium tabular-nums" {...props} />
    </div>
  );
}

interface AmountProps {
  balance: number;
  start: (amount: number) => Promise<Payment>;
  refresh: () => Promise<void>;
}
export function AmountForm({ balance, start, refresh }: AmountProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const [payment, setPayment] = useState<Payment>();
  const [problem, setProblem] = useState<ReturnType<typeof depositError>>();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const submit = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const debt = Math.max(0, -balance);
  const initial = debt || 2000;
  const decimal = formatMoneyParts(initial, i18n.language).decimal;
  const asInput = (value: number) => (value / 100).toFixed(2).replace('.', decimal);
  const {
    register,
    control,
    handleSubmit,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    values: { amount: asInput(initial) },
    resetOptions: { keepDirtyValues: true },
  });
  const raw = useWatch({ control, name: 'amount' });
  const amount = cents(raw);
  const after = amount === undefined ? undefined : balance + amount;
  const send = async ({ amount }: { amount: string }) => {
    const value = cents(amount);
    if (!value || submitting.current || payment || problem) return;
    submitting.current = true;
    setProblem(undefined);
    try {
      setPayment(await start(value));
    } catch (error) {
      setProblem(depositError(error));
    } finally {
      submitting.current = false;
    }
  };
  if (problem === 'unknown') {
    return (
      <div className="grid gap-3 border-t border-border pt-5">
        <p role="status" className="text-sm">
          {t(checked ? 'support' : 'unknown')}
        </p>
        <Button
          size="lg"
          disabled={checking}
          aria-busy={checking}
          onClick={async () => {
            setChecking(true);
            try {
              await refresh();
            } finally {
              setChecking(false);
              setChecked(true);
            }
          }}
        >
          {t(checking ? 'checking' : 'checkActivity')}
        </Button>
        <Button
          variant="ghost"
          disabled={checking}
          onClick={() => {
            setProblem(undefined);
            setChecked(false);
          }}
        >
          {t('separate')}
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={(event) => handleSubmit(send)(event)} className="border-t border-border pt-5">
      <fieldset disabled={isSubmitting || !!payment} className="relative grid min-w-0 gap-4">
        <FormField
          id="topup-amount"
          label={t('amount')}
          className="gap-2"
          error={errors.amount || (raw && !amount) ? t('invalid') : problem ? t(problem) : undefined}
          description={
            <span className="flex flex-wrap justify-between gap-1 pt-1 text-sm" aria-live="polite">
              <span>{t('after')}</span>
              {after !== undefined && Number.isSafeInteger(after) && !problem ? (
                <Money className="font-medium" cents={after} locale={i18n.language} />
              ) : (
                <span>-</span>
              )}
            </span>
          }
        >
          <EuroInput
            inputMode="decimal"
            placeholder={asInput(0)}
            autoComplete="off"
            onFocus={(event) => event.currentTarget.select()}
            {...register('amount', { onChange: () => setProblem(undefined) })}
          />
        </FormField>
        {debt > 0 && amount !== debt ? (
          <Button
            variant="link"
            className="absolute -top-3 right-0 min-h-10 text-foreground"
            onClick={() => {
              setProblem(undefined);
              resetField('amount', { defaultValue: asInput(debt) });
            }}
          >
            {t('debt')}
          </Button>
        ) : null}
        <Button
          ref={submit}
          type="submit"
          size="lg"
          disabled={!amount || isSubmitting || !!problem}
          aria-busy={isSubmitting}
        >
          {isSubmitting ? t('starting') : t('topup')}
        </Button>
      </fieldset>
      {payment ? (
        <PaymentDialog payment={payment} focus={() => submit.current?.focus()} close={() => setPayment(undefined)} />
      ) : null}
    </form>
  );
}

export function Checkout({ id, balance, refresh }: { id: number; balance: number; refresh: () => Promise<void> }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const mode = useColorMode();
  const config = useStripeConfig();
  const deposit = useCreateDeposit(id);
  if (config.isPending) return null;
  if (config.isError || !validConfig(config.data, window.location.origin))
    return (
      <Alert variant="warning" title={t('unavailable')}>
        <Button variant="outline" onClick={() => config.refetch()}>
          {t('retry')}
        </Button>
      </Alert>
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
          appearance: mode === 'dark' ? darkPaymentAppearance() : undefined,
        }),
        amount,
        returnUrl: url.href,
      };
    } finally {
      deposit.reset();
    }
  }
  return <AmountForm balance={balance} start={(amount) => start(amount, config.data)} refresh={refresh} />;
}
