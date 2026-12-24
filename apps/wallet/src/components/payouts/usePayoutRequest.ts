import { payoutErrorKey, useCreatePayoutRequest, type PayoutErrorKey } from '@sudosos/api';
import { useRef, useState } from 'react';

export interface PayoutBankAccount {
  bankAccountName: string;
  bankAccountNumber: string;
}

export interface PayoutRequestControl {
  pending: boolean;
  error: PayoutErrorKey | null;
  send: (account: PayoutBankAccount) => Promise<PayoutErrorKey | null>;
}

interface PayoutRequestOptions {
  userId: number;
  closeAccount: boolean;
  recheckWaiting: () => Promise<{ data?: object | null }>;
  onRequested: () => void;
  onRefusedForWaiting: () => void;
}

export function usePayoutRequest({
  userId,
  closeAccount,
  recheckWaiting,
  onRequested,
  onRefusedForWaiting,
}: PayoutRequestOptions): PayoutRequestControl & { reset: () => void } {
  const create = useCreatePayoutRequest();
  const [error, setError] = useState<PayoutErrorKey | null>(null);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);

  async function send(account: PayoutBankAccount): Promise<PayoutErrorKey | null> {
    if (sending.current) return null;
    sending.current = true;
    setPending(true);
    setError(null);
    try {
      await create.mutateAsync({ body: { forId: userId, ...account, ...(closeAccount ? { closeAccount } : {}) } });
      onRequested();
      return null;
    } catch (caught) {
      const key = payoutErrorKey(caught);
      if (key === 'openRequestExists') {
        onRefusedForWaiting();
      } else if (key === 'generic' && (await recheckWaiting()).data) {
        onRequested();
      } else {
        setError(key);
        return key;
      }
      return null;
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return { pending, error, send, reset: () => setError(null) };
}
