import { useBalance, useOwnOpenPayoutRequest, useSession, type PayoutErrorKey } from '@sudosos/api';
import { useState } from 'react';
import { canOpenPayouts } from '../../layouts/route-access.pure';
import { termsPayoutState, type PayoutPurpose } from './payouts.pure';

export function useTermsPayout() {
  const { user, token, can, hydrated } = useSession();
  const eligible = canOpenPayouts({ user, token, can }) && can('create', 'own', 'PayoutRequest', '*');
  const balance = useBalance({ enabled: eligible });
  const waiting = useOwnOpenPayoutRequest(user?.id ?? 0, eligible);
  const [purpose, setPurpose] = useState<PayoutPurpose>('declineTerms');
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<PayoutErrorKey | null>(null);

  function finish(result: PayoutErrorKey | null) {
    setOpen(false);
    setNotice(result);
  }

  return {
    state: hydrated ? termsPayoutState(eligible, balance, waiting) : ('loading' as const),
    request: waiting.data ?? null,
    canCancel: can('update', 'own', 'PayoutRequest', '*'),
    cents: balance.data?.amount.amount ?? 0,
    open,
    purpose,
    notice,
    choose(next: PayoutPurpose) {
      setNotice(null);
      setPurpose(next);
      setOpen(true);
    },
    close: () => setOpen(false),
    finish,
    recheckWaiting: waiting.refetch,
    retry: () => void Promise.all([balance.refetch(), waiting.refetch()]),
  };
}
