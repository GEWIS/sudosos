import type { TransferResponse, TransferWindow } from '@sudosos/api';

const DAY_MS = 24 * 60 * 60 * 1000;
const SECOND_MS = 1000;
const SQLITE_MARGIN_MS = 1;
export const EDGE_DAYS = 14;

type Payment = Pick<TransferResponse, 'id' | 'createdAt'>;

function secondOf(payment: Payment): number {
  return Math.floor(Date.parse(payment.createdAt!) / SECOND_MS) * SECOND_MS;
}

export function startingWith(window: TransferWindow, payment: Payment): TransferWindow {
  return { ...window, fromDate: new Date(secondOf(payment) - SQLITE_MARGIN_MS).toISOString() };
}

export function endingWith(window: TransferWindow, payment: Payment): TransferWindow {
  return { ...window, tillDate: new Date(secondOf(payment) + SECOND_MS).toISOString() };
}

export function paymentTimes({ fromDate, tillDate }: TransferWindow): { first: string; last: string } {
  return {
    first: new Date(Date.parse(fromDate) + SQLITE_MARGIN_MS).toISOString(),
    last: new Date(Date.parse(tillDate) - SECOND_MS).toISOString(),
  };
}

export function paymentsAround(edge: string, days: number): TransferWindow {
  const at = Date.parse(edge);
  return {
    fromDate: new Date(at - days * DAY_MS).toISOString(),
    tillDate: new Date(at + days * DAY_MS).toISOString(),
  };
}

export function isInWindow({ fromDate, tillDate }: TransferWindow, payment: Payment): boolean {
  const at = Date.parse(payment.createdAt!);
  return at >= Date.parse(fromDate) && at < Date.parse(tillDate);
}

export function firstInWindow<T extends Payment>(
  window: TransferWindow,
  payments: readonly T[],
): T | undefined {
  return payments.find((payment) => isInWindow(window, payment));
}

export function lastInWindow<T extends Payment>(
  window: TransferWindow,
  payments: readonly T[],
): T | undefined {
  return payments.findLast((payment) => isInWindow(window, payment));
}

export function isEmptyWindow({ fromDate, tillDate }: TransferWindow): boolean {
  return Date.parse(fromDate) + SQLITE_MARGIN_MS >= Date.parse(tillDate);
}
