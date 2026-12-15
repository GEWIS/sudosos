import { expect, it } from 'vitest';
import { ApiError } from '@sudosos/api';
import { cleanPaymentReturn } from '../../layouts/route-access.pure';
import { activityRow, cents, depositError, supported, validConfig } from './hooks/wallet.pure';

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
  const config = { returnUrl: `${origin}/`, publicKey: 'pk_test_fixture' };
  expect(validConfig(config, origin)).toBe(true);
  for (const suffix of ['/pay', '/?next=a', '.invalid/'])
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
it('uses buyer total or seller subtotal in the direction of this account', () => {
  const user = { id: 1, firstName: 'Buyer', lastName: 'Test', type: 'MEMBER', active: true };
  const mutation = {
    id: 1,
    from: user,
    pointOfSale: { id: 1, name: 'Till', revision: 1, useAuthentication: true },
    value: { amount: 125, currency: 'EUR', precision: 2 },
    paidByTerminal: false,
  };
  expect(activityRow({ type: 'transaction', mutation }, 1)).toMatchObject({
    label: 'purchase',
    cents: -125,
  });
  expect(activityRow({ type: 'transaction', mutation }, 2)).toMatchObject({
    label: 'sale',
    cents: 125,
  });
});
