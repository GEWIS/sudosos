import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  cancelTerminalPayment,
  createTerminalPayment,
  getSingleTerminalPayment,
  getStripeTerminals,
  startTerminalPayment,
} from '../generated/sdk.gen';
import type {
  StripePaymentTerminalResponse,
  TerminalPaymentResponse,
  TransactionRequest,
} from '../generated/types.gen';
import { ApiError, errorDetail, unwrap } from '../http';
import type { LiveRoom, LiveRoomState } from '../live/live-client';
import { useLiveRoom } from '../live/live-provider';
import { withAnswerLimit } from './answer-limit';

const CARD_READER_STORAGE_KEY = 'pos_card_reader_id';
const TERMINAL_PAYMENT_POLL_MS = 5_000;
const TERMINAL_ANSWER_LIMIT_MS = 15_000;
const READERS_RETRY_MS = 10_000;
const EMPTY_READERS: CardReader[] = [];

export type CardReader = StripePaymentTerminalResponse;
export type TerminalPaymentStateName = 'created' | 'processing' | 'declined' | 'paid' | 'cancelled';

export type TerminalPaymentCreateOutcome =
  | { kind: 'created'; payment: TerminalPaymentResponse }
  | { kind: 'refused'; reason: 'not-cashier' | 'sign-in' | 'terms' | 'invalid' | 'maintenance' }
  | { kind: 'failed' };

export type TerminalPaymentStartOutcome =
  | { kind: 'started' }
  | { kind: 'unavailable' }
  | { kind: 'not-found' }
  | { kind: 'already-paid' }
  | { kind: 'cancelled' }
  | { kind: 'failed' };

export type TerminalPaymentCancelOutcome =
  | { kind: 'cancelled'; payment: TerminalPaymentResponse }
  | { kind: 'failed' };

export function readSavedCardReader(): string | null {
  try {
    const value = localStorage.getItem(CARD_READER_STORAGE_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function saveCardReader(id: string): void {
  try {
    localStorage.setItem(CARD_READER_STORAGE_KEY, id);
  } catch {
    return;
  }
}

export function clearSavedCardReader(): void {
  try {
    localStorage.removeItem(CARD_READER_STORAGE_KEY);
  } catch {
    return;
  }
}

export function useCardReaders(enabled: boolean): {
  readers: CardReader[];
  isLoading: boolean;
  refetch: () => void;
} {
  const query = useQuery<CardReader[], ApiError>({
    queryKey: ['card-readers'],
    queryFn: async ({ signal }) => {
      try {
        return await unwrap(getStripeTerminals({ signal }));
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return [];
        throw error;
      }
    },
    enabled,
    staleTime: 0,
    retry: false,
    networkMode: 'always',
    refetchInterval: ({ state }) => (state.status === 'error' ? READERS_RETRY_MS : false),
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const { refetch: reload } = query;
  const refetch = useCallback(() => {
    void reload();
  }, [reload]);

  return {
    readers: enabled ? (query.data ?? EMPTY_READERS) : EMPTY_READERS,
    isLoading: enabled && query.isLoading,
    refetch,
  };
}

function createRefusalOf(
  error: ApiError,
): Extract<TerminalPaymentCreateOutcome, { kind: 'refused' }>['reason'] | null {
  const { status } = error;
  const code = errorDetail(error, 'code');
  if (status === 401) return 'sign-in';
  if (status === 403) {
    if (code === 'NOT_POS_CASHIER') return 'not-cashier';
    if (code === 'TOS_NOT_ACCEPTED') return 'terms';
    return 'sign-in';
  }
  if (status === 400) return 'invalid';
  if (status === 503) return 'maintenance';
  return null;
}

function startFailureOf(error: ApiError): TerminalPaymentStartOutcome {
  const { status } = error;
  const code = errorDetail(error, 'code');
  if (status === 409) {
    if (code === 'TERMINAL_UNAVAILABLE') return { kind: 'unavailable' };
    if (code === 'TERMINAL_PAYMENT_ALREADY_PAID') return { kind: 'already-paid' };
    if (code === 'TERMINAL_PAYMENT_CANCELLED') return { kind: 'cancelled' };
  }
  if (status === 404) {
    if (code === 'TERMINAL_NOT_FOUND' || code === 'TERMINAL_PAYMENT_NOT_FOUND') {
      return { kind: 'not-found' };
    }
  }
  return { kind: 'failed' };
}

export function useTerminalPaymentActions(): {
  create: (transaction: TransactionRequest) => Promise<TerminalPaymentCreateOutcome>;
  start: (id: number, stripeTerminalId: string) => Promise<TerminalPaymentStartOutcome>;
  cancel: (id: number) => Promise<TerminalPaymentCancelOutcome>;
  get: (id: number) => Promise<TerminalPaymentResponse | null>;
} {
  const create = useCallback(
    async (transaction: TransactionRequest): Promise<TerminalPaymentCreateOutcome> => {
      try {
        const payment = await withAnswerLimit(TERMINAL_ANSWER_LIMIT_MS, (signal) =>
          unwrap(createTerminalPayment({ body: { transaction }, signal })),
        );
        return { kind: 'created', payment };
      } catch (error) {
        const reason = error instanceof ApiError ? createRefusalOf(error) : null;
        return reason ? { kind: 'refused', reason } : { kind: 'failed' };
      }
    },
    [],
  );

  const start = useCallback(
    async (id: number, stripeTerminalId: string): Promise<TerminalPaymentStartOutcome> => {
      try {
        await withAnswerLimit(TERMINAL_ANSWER_LIMIT_MS, (signal) =>
          unwrap(startTerminalPayment({ path: { id }, body: { stripeTerminalId }, signal })),
        );
        return { kind: 'started' };
      } catch (error) {
        return error instanceof ApiError ? startFailureOf(error) : { kind: 'failed' };
      }
    },
    [],
  );

  const cancel = useCallback(async (id: number): Promise<TerminalPaymentCancelOutcome> => {
    try {
      const payment = await withAnswerLimit(TERMINAL_ANSWER_LIMIT_MS, (signal) =>
        unwrap(cancelTerminalPayment({ path: { id }, signal })),
      );
      return { kind: 'cancelled', payment };
    } catch {
      return { kind: 'failed' };
    }
  }, []);

  const get = useCallback(async (id: number): Promise<TerminalPaymentResponse | null> => {
    try {
      return await withAnswerLimit(TERMINAL_ANSWER_LIMIT_MS, (signal) =>
        unwrap(getSingleTerminalPayment({ path: { id }, signal })),
      );
    } catch {
      return null;
    }
  }, []);

  return useMemo(() => ({ create, start, cancel, get }), [create, start, cancel, get]);
}

export function useTerminalPaymentUpdates(
  paymentId: number | null,
  onUpdate: (payment: TerminalPaymentResponse) => void,
): LiveRoomState {
  const latestOnUpdate = useRef(onUpdate);
  useLayoutEffect(() => {
    latestOnUpdate.current = onUpdate;
  });

  const roomName: LiveRoom | null =
    paymentId === null ? null : `terminal_payment:${paymentId}:updates`;

  const room = useLiveRoom(roomName, {
    'terminal_payment:updated': (payment) => latestOnUpdate.current(payment),
  });

  useEffect(() => {
    if (paymentId === null) return;
    let active = true;
    let inFlight: AbortController | null = null;

    const poll = () => {
      inFlight?.abort();
      const controller = new AbortController();
      inFlight = controller;
      void unwrap(
        getSingleTerminalPayment({ path: { id: paymentId }, signal: controller.signal }),
      )
        .then((payment) => {
          if (active && !controller.signal.aborted) {
            latestOnUpdate.current(payment);
          }
        })
        .catch(() => {});
    };

    if (room.joins > 0) poll();
    const timer = setInterval(poll, TERMINAL_PAYMENT_POLL_MS);

    return () => {
      active = false;
      clearInterval(timer);
      inFlight?.abort();
    };
  }, [paymentId, room.joins]);

  return room;
}
