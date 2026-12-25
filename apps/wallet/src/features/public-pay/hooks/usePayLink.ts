import { useLoadStripePublicKey, usePublicPayment, useStartPublicPayment, type PublicCheckout } from '@sudosos/api';
import { useColorMode } from '@sudosos/ui';
import type { Stripe } from '@stripe/stripe-js';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createPayment, openStripe, type Payment } from '../../../components/checkout/stripe-checkout';
import { readCheckoutSecret, rememberCheckoutSecret } from '../../../lib/checkout-secret';
import { payPageState, readCheckoutState, startProblem, type StartProblem } from './pay-state.pure';

function followCheckout(uuid: string, attempt: number, loadStripe: () => Promise<Stripe>): PublicCheckout | undefined {
  const clientSecret = readCheckoutSecret(uuid);
  if (!clientSecret) return undefined;
  let stripe: Promise<Stripe> | undefined;
  return {
    attempt: `${attempt}:${clientSecret}`,
    read: async () => {
      try {
        stripe ??= loadStripe();
        return readCheckoutState(await (await stripe).retrievePaymentIntent(clientSecret));
      } catch (error) {
        stripe = undefined;
        throw error;
      }
    },
  };
}

export function usePayLink(uuid: string) {
  const { i18n } = useTranslation();
  const colorMode = useColorMode();
  const loadPublicKey = useLoadStripePublicKey();
  const { mutateAsync: startPayment } = useStartPublicPayment(uuid);
  const loadStripe = async () => openStripe(await loadPublicKey(), i18n.language);
  const attempts = useRef(0);
  const [checkout, setCheckout] = useState(() => followCheckout(uuid, 0, loadStripe));
  const payment = usePublicPayment(uuid, checkout);
  const [form, setForm] = useState<{ payment: Payment; clientSecret: string }>();
  const [problem, setProblem] = useState<StartProblem>();
  const [isStarting, setIsStarting] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const starting = useRef(false);
  const { data: request, error } = payment.request;

  async function pay() {
    if (starting.current || form || !request) return;
    starting.current = true;
    setIsStarting(true);
    setProblem(undefined);
    try {
      const stripe = await loadStripe();
      const { clientSecret } = await startPayment({ path: { id: uuid } });
      setForm({
        clientSecret,
        payment: createPayment({
          stripe,
          clientSecret,
          colorMode,
          amount: request.amount.amount,
          returnUrl: `${window.location.origin}/pay/${request.uuid}`,
        }),
      });
    } catch (failure) {
      await payment.request.refetch();
      setProblem(startProblem(failure));
    } finally {
      starting.current = false;
      setIsStarting(false);
    }
  }

  async function check() {
    setIsChecking(true);
    await payment.check();
    setIsChecking(false);
    setProblem(undefined);
  }

  function followInterrupted() {
    attempts.current += 1;
    setForm(undefined);
    setCheckout(followCheckout(uuid, attempts.current, loadStripe));
    void payment.request.refetch();
  }

  return {
    state: payPageState({
      request,
      error: payment.request.isFetching ? null : error,
      hasCheckout: checkout !== undefined,
      checkoutState: payment.checkoutState,
      isUnderway: payment.isUnderway,
      isWatchOver: payment.isWatchOver,
      isCheckFailed: payment.isCheckFailed,
    }),
    problem,
    isStarting,
    isChecking,
    pay,
    check,
    form: form && {
      payment: form.payment,
      onClose: () => setForm(undefined),
      onConfirm: () => rememberCheckoutSecret(uuid, form.clientSecret),
      onInterrupted: followInterrupted,
    },
  };
}
