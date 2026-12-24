import { useMutation } from '@tanstack/react-query';
import { useCallback } from 'react';
import { createTransaction } from '../generated/sdk.gen';
import type { TransactionRequest } from '../generated/types.gen';
import { ApiError, errorDetail, unwrap } from '../http';
import { posSaleOf, type PosSale } from './pos-sales.pure';
import { asPerson, type TillPerson } from './till-user';

const SALE_ANSWER_LIMIT_MS = 10_000;
const UNDECIDED_STATUSES: ReadonlySet<number> = new Set([408, 425, 429]);

export interface SaleAttempt {
  key: string;
  request: TransactionRequest;
}

export type SaleRefusal =
  | 'insufficient-balance'
  | 'not-cashier'
  | 'terms'
  | 'invalid'
  | 'sign-in'
  | 'maintenance'
  | 'deleted';

export type SaleOutcome =
  | { kind: 'recorded'; sale: PosSale }
  | { kind: 'refused'; reason: SaleRefusal }
  | { kind: 'no-answer' };

export function saleRefusalOf(error: ApiError): SaleRefusal | null {
  const { status } = error;
  const code = errorDetail(error, 'code');
  if (status === 401) return 'sign-in';
  if (status === 503) return code === 'MAINTENANCE_MODE' ? 'maintenance' : null;
  const refused = status >= 400 && status < 500 && !UNDECIDED_STATUSES.has(status) && typeof code === 'string';
  if (!refused) return null;
  if (status === 403) {
    if (code === 'NOT_POS_CASHIER') return 'not-cashier';
    return code === 'TOS_NOT_ACCEPTED' ? 'terms' : 'sign-in';
  }
  if (status === 409 && code === 'INSUFFICIENT_BALANCE') return 'insufficient-balance';
  if (status === 409 && code === 'TRANSACTION_DELETED') return 'deleted';
  return 'invalid';
}

interface Sending {
  attempt: SaleAttempt;
  person: TillPerson;
}

async function sendSale({ attempt, person }: Sending): Promise<PosSale> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), SALE_ANSWER_LIMIT_MS);
  try {
    return posSaleOf(
      await unwrap(
        createTransaction({
          body: attempt.request,
          headers: { ...asPerson(person), 'Idempotency-Key': attempt.key },
          signal: limit.signal,
        }),
      ),
    );
  } catch (error) {
    limit.signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function useRecordSale() {
  const { mutateAsync, reset } = useMutation<PosSale, Error, Sending>({
    mutationFn: sendSale,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
  });
  return useCallback(
    async (attempt: SaleAttempt, person: TillPerson): Promise<SaleOutcome> => {
      try {
        return { kind: 'recorded', sale: await mutateAsync({ attempt, person }) };
      } catch (error) {
        const reason = error instanceof ApiError ? saleRefusalOf(error) : null;
        return reason ? { kind: 'refused', reason } : { kind: 'no-answer' };
      } finally {
        reset();
      }
    },
    [mutateAsync, reset],
  );
}
