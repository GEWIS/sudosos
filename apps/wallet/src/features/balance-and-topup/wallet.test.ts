import { expect, it } from 'vitest';
import { ApiError } from '@sudosos/api';
import { cleanPaymentReturn } from '../../layouts/route-access.pure';
import { cents, depositError, supported, validConfig } from './hooks/wallet.pure';

it('keeps positive decimal units exact without embedding configured bounds', () => {
  for (const value of ['', '0', '0.00', '-1', '+1', '1e3', '1,000', '1.000,00', ' 1', '1.234', '90071992547409.92'])
    expect(cents(value)).toBeUndefined();
  expect(cents('8,33')).toBe(833);
  expect(cents('8.3')).toBe(830);
  expect(cents('0.01')).toBe(1);
  expect(cents('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
  expect(cents('158.34')).toBe(15834);
  expect(depositError(new ApiError(422, '', { code: 'AMOUNT_TOO_LOW' }))).toBe('low');
  expect(depositError(new ApiError(422, '', { code: 'AMOUNT_TOO_HIGH' }))).toBe('high');
  expect(depositError(new ApiError(500, ''))).toBe('unknown');
  expect(supported({ amount: 1000, currency: 'EUR', precision: 3 })).toBe(false);
});
it('allows only the configured home and scrubs return hints and repeated IDs', () => {
  const origin = 'https://wallet.test';
  const config = {
    returnUrl: `${origin}/`,
    publicKey: 'pk_test_fixture',
    minTopupAmount: 1000,
    maxBalanceAmount: 50000,
  };
  expect(validConfig(config, origin)).toBe(true);
  expect(validConfig({ ...config, returnUrl: origin }, origin)).toBe(true);
  for (const suffix of ['/pay', '/?next=a', '/#fragment', '//', ':8080/', '.invalid/'])
    expect(validConfig({ ...config, returnUrl: origin + suffix }, origin)).toBe(false);
  for (const id of ['1e3', '-1', '0', '2&depositId=3', '99999999999999999999'])
    expect(cleanPaymentReturn(new URL(`${origin}/?depositId=${id}`))).toBe('/');
  expect(
    cleanPaymentReturn(
      new URL(`${origin}/?depositId=42&payment_intent_client_secret=synthetic&redirect_status=succeeded#other`),
    ),
  ).toBe('/?depositId=42');
  expect(cleanPaymentReturn(new URL(`${origin}/auth/gewisweb/callback#token=test`))).toBeUndefined();
});
