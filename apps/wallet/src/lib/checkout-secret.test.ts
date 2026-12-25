// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readCheckoutSecret, rememberCheckoutSecret } from './checkout-secret';

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('keeps the secret of each payment request apart, whatever the case of the link', () => {
  rememberCheckoutSecret('AB-1', 'pi_1_secret_x');
  expect(readCheckoutSecret('ab-1')).toBe('pi_1_secret_x');
  expect(readCheckoutSecret('ab-2')).toBeUndefined();
});

it('ignores a value that is no Stripe client secret', () => {
  rememberCheckoutSecret('a', 'https://elsewhere.test');
  expect(readCheckoutSecret('a')).toBeUndefined();
});

it('still lets people pay when the browser blocks storage', () => {
  const blocked = () => {
    throw new Error('blocked');
  };
  vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked });
  expect(() => rememberCheckoutSecret('a', 'pi_1_secret_x')).not.toThrow();
  expect(readCheckoutSecret('a')).toBeUndefined();
});
