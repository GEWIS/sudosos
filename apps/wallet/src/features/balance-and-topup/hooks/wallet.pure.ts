import {
  ApiError,
  type FinancialMutationResponse,
  type DineroObjectResponse,
  type StripePublicKeyResponse,
} from '@sudosos/api';

export function cents(raw: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(raw);
  if (!match) return;
  const value = Number(`${match[1]}${(match[2] ?? '').padEnd(2, '0')}`);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function supported(value: DineroObjectResponse) {
  return value.currency === 'EUR' && value.precision === 2 && Number.isSafeInteger(value.amount);
}

export function validConfig(config: StripePublicKeyResponse, origin: string) {
  return /^pk_(test|live)_\S+$/.test(config.publicKey) && config.returnUrl === `${origin}/`;
}

export function depositError(error: unknown) {
  if (error instanceof ApiError) {
    if (
      error.status === 422 &&
      typeof error.details === 'object' &&
      error.details &&
      'code' in error.details
    ) {
      if (error.details.code === 'AMOUNT_TOO_LOW') return 'low';
      if (error.details.code === 'AMOUNT_TOO_HIGH') return 'high';
    }
    if (error.status === 400) return 'invalid';
    if (error.status === 403) return 'denied';
    if (error.status === 503) return 'unavailable';
  }
  return 'unknown';
}

export function activityRow({ mutation }: FinancialMutationResponse, id: number) {
  if (!mutation) return;
  const transfer = 'amountInclVat' in mutation;
  const money = transfer ? mutation.amountInclVat : mutation.value;
  if (!supported(money)) return;
  const debit = mutation.from?.id === id;
  const label = transfer
    ? mutation.deposit
      ? 'deposit'
      : 'transfer'
    : debit
      ? 'purchase'
      : 'sale';
  return {
    label,
    cents: debit ? -money.amount : money.amount,
    date: mutation.createdAt,
    transfer: transfer ? mutation.id : undefined,
  };
}
