import {
  ApiError,
  type DineroObject,
  type StripePublicKeyResponse,
} from '@sudosos/api';

export interface TopupLimits {
  minTopupAmount: number;
  maxBalanceAmount: number;
}

export function cents(raw: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(raw);
  if (!match) return;
  const value = Number(`${match[1]}${(match[2] ?? '').padEnd(2, '0')}`);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function supported(value: DineroObject) {
  return value.currency === 'EUR' && value.precision === 2 && Number.isSafeInteger(value.amount);
}

export function validConfig(config: StripePublicKeyResponse, origin: string) {
  return /^pk_(test|live)_\S+$/.test(config.publicKey)
    && (config.returnUrl === origin || config.returnUrl === `${origin}/`)
    && Number.isSafeInteger(config.minTopupAmount)
    && config.minTopupAmount > 0
    && Number.isSafeInteger(config.maxBalanceAmount)
    && config.maxBalanceAmount > 0;
}

export function topupRoom(balance: number, limits: TopupLimits) {
  const room = limits.maxBalanceAmount - balance;
  return Number.isSafeInteger(room) ? Math.max(0, room) : undefined;
}

export function canTopup(balance: number, limits: TopupLimits) {
  const debt = Math.max(0, -balance);
  const room = topupRoom(balance, limits);
  if (room === undefined) return false;
  if (debt > 0) return debt <= room;
  return room >= limits.minTopupAmount;
}

export function defaultAmount(balance: number, limits?: TopupLimits) {
  const debt = Math.max(0, -balance);
  if (debt > 0) return limits && !canTopup(balance, limits) ? undefined : debt;
  if (!limits) return 2000;
  const room = topupRoom(balance, limits);
  if (room === undefined || room < limits.minTopupAmount) return undefined;
  return Math.min(Math.max(2000, limits.minTopupAmount), room);
}

export function topupRule(active: boolean, balance: number) {
  if (active) return 'free' as const;
  return balance < 0 ? ('debt' as const) : ('none' as const);
}

export function limitError(balance: number, amount: number, limits: TopupLimits) {
  if (amount < limits.minTopupAmount && amount !== -balance) return 'low' as const;
  const after = balance + amount;
  if (!Number.isSafeInteger(after) || after > limits.maxBalanceAmount) return 'high' as const;
  return undefined;
}

export function depositError(error: unknown) {
  if (error instanceof ApiError) {
    const { status, details } = error;
    const code = typeof details === 'object' && details && 'code' in details ? details.code : undefined;
    if (status === 400 && code === 'AMOUNT_TOO_LOW') return 'low';
    if (status === 400 && code === 'AMOUNT_TOO_HIGH') return 'high';
    if (status === 409 && code === 'USER_INACTIVE') return 'inactive';
    if (status === 409 && code === 'PAYOUT_REQUEST_OPEN') return 'payoutOpen';
    if (status === 400) return 'invalid';
    if (status === 403) return 'denied';
    if (status === 503) return 'unavailable';
  }
  return 'unknown';
}
