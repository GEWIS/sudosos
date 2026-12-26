import { expect, it } from 'vitest';
import { ApiError } from '@sudosos/api';
import { cleanPaymentReturn } from '../../layouts/route-access.pure';
import {
  canTopup,
  cents,
  defaultAmount,
  depositError,
  limitError,
  supported,
  topupRoom,
  topupRule,
  validConfig,
} from './hooks/wallet.pure';

it('keeps positive decimal units exact without embedding configured bounds', () => {
  for (const value of ['', '0', '0.00', '-1', '+1', '1e3', '1,000', '1.000,00', ' 1', '1.234', '90071992547409.92'])
    expect(cents(value)).toBeUndefined();
  expect(cents('8,33')).toBe(833);
  expect(cents('8.3')).toBe(830);
  expect(cents('0.01')).toBe(1);
  expect(cents('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
  expect(cents('158.34')).toBe(15834);
  expect(depositError(new ApiError(400, '', { code: 'AMOUNT_TOO_LOW' }))).toBe('low');
  expect(depositError(new ApiError(400, '', { code: 'AMOUNT_TOO_HIGH' }))).toBe('high');
  expect(depositError(new ApiError(500, ''))).toBe('unknown');
  expect(supported({ amount: 1000, currency: 'EUR', precision: 3 })).toBe(false);
});

it('lets an inactive account pay off a debt and nothing else', () => {
  expect(topupRule(true, -833)).toBe('free');
  expect(topupRule(true, 0)).toBe('free');
  expect(topupRule(false, -833)).toBe('debt');
  expect(topupRule(false, -1)).toBe('debt');
  expect(topupRule(false, 0)).toBe('none');
  expect(topupRule(false, 2500)).toBe('none');
});

it('treats a refusal for an inactive account as definite, and any other conflict as unknown', () => {
  expect(depositError(new ApiError(409, '', { code: 'USER_INACTIVE' }))).toBe('inactive');
  expect(depositError(new ApiError(409, '', { code: 'PAYOUT_REQUEST_OPEN' }))).toBe('payoutOpen');
  expect(depositError(new ApiError(409, '', { code: 'IDEMPOTENCY_KEY_REUSED' }))).toBe('unknown');
  expect(depositError(new ApiError(409, ''))).toBe('unknown');
  expect(depositError(new ApiError(500, '', { code: 'USER_INACTIVE' }))).toBe('unknown');
});

it('validates live top-up limits from server config across debt, cap, and custom bounds', () => {
  const limits = { minTopupAmount: 1000, maxBalanceAmount: 15000 };
  expect(limitError(-833, 832, limits)).toBe('low');
  expect(limitError(-833, 833, limits)).toBeUndefined();
  expect(limitError(-833, 834, limits)).toBe('low');
  expect(limitError(-833, 1000, limits)).toBeUndefined();
  expect(limitError(-833, 15833, limits)).toBeUndefined();
  expect(limitError(-833, 15834, limits)).toBe('high');
  expect(limitError(0, 999, limits)).toBe('low');
  expect(limitError(0, 1000, limits)).toBeUndefined();
  expect(limitError(14000, 1000, limits)).toBeUndefined();
  expect(limitError(14000, 1001, limits)).toBe('high');
  expect(limitError(14000, Number.MAX_SAFE_INTEGER, limits)).toBe('high');
  expect(topupRoom(-833, limits)).toBe(15833);
  expect(topupRoom(15500, limits)).toBe(0);
  expect(canTopup(-833, limits)).toBe(true);
  expect(canTopup(14000, limits)).toBe(true);
  expect(canTopup(14500, limits)).toBe(false);
  expect(canTopup(15000, limits)).toBe(false);
  expect(defaultAmount(-833, limits)).toBe(833);
  expect(defaultAmount(0, limits)).toBe(2000);
  expect(defaultAmount(14000, limits)).toBe(1000);
  expect(defaultAmount(14500, limits)).toBeUndefined();
  expect(defaultAmount(15000, limits)).toBeUndefined();

  const custom = { minTopupAmount: 2500, maxBalanceAmount: 50000 };
  expect(defaultAmount(0, custom)).toBe(2500);
  expect(limitError(0, 2499, custom)).toBe('low');
  expect(limitError(0, 2500, custom)).toBeUndefined();
  expect(limitError(0, 50000, custom)).toBeUndefined();
  expect(limitError(0, 50001, custom)).toBe('high');
});

it('allows only valid server config and home return URL and scrubs return hints and repeated IDs', () => {
  const origin = 'https://wallet.test';
  const config = {
    returnUrl: `${origin}/`,
    publicKey: 'pk_test_fixture',
    minTopupAmount: 1000,
    maxBalanceAmount: 15000,
  };
  expect(validConfig(config, origin)).toBe(true);
  expect(validConfig({ ...config, returnUrl: origin }, origin)).toBe(true);
  for (const suffix of ['/pay', '/?next=a', '/#fragment', '//', ':8080/', '.invalid/'])
    expect(validConfig({ ...config, returnUrl: origin + suffix }, origin)).toBe(false);
  for (const bad of [
    { minTopupAmount: 0 },
    { minTopupAmount: -100 },
    { minTopupAmount: 10.5 },
    { maxBalanceAmount: 0 },
    { maxBalanceAmount: -100 },
    { maxBalanceAmount: Number.NaN },
  ])
    expect(validConfig({ ...config, ...bad }, origin)).toBe(false);
  for (const id of ['1e3', '-1', '0', '2&depositId=3', '99999999999999999999'])
    expect(cleanPaymentReturn(new URL(`${origin}/?depositId=${id}`))).toBe('/');
  expect(
    cleanPaymentReturn(
      new URL(`${origin}/?depositId=42&payment_intent_client_secret=synthetic&redirect_status=succeeded#other`),
    ),
  ).toBe('/?depositId=42');
  expect(cleanPaymentReturn(new URL(`${origin}/auth/gewisweb/callback#token=test`))).toBeUndefined();
});
