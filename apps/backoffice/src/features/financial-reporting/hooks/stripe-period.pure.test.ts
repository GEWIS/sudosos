import { describe, expect, it } from 'vitest';
import {
  endingWith,
  firstInWindow,
  isEmptyWindow,
  isInWindow,
  lastInWindow,
  paymentsAround,
  paymentTimes,
  startingWith,
} from './stripe-period.pure';

const OCTOBER = { fromDate: '2024-09-30T22:00:00.001Z', tillDate: '2024-10-31T23:00:00.001Z' };
const payment = (id: number, createdAt: string) => ({ id, createdAt });
const BRAM = payment(1, '2024-09-30T10:00:00.000Z');
const SAME_SECOND = payment(2, '2024-09-30T10:00:00.900Z');
const ANNA = payment(3, '2024-10-10T10:00:00.000Z');
const EVA = payment(4, '2024-10-31T10:00:00.250Z');
const PAYMENTS = [BRAM, SAME_SECOND, ANNA, EVA];

describe('Stripe period', () => {
  it('starts with a whole second, so payments in it go together', () => {
    const window = startingWith(OCTOBER, SAME_SECOND);
    expect(window.fromDate).toBe('2024-09-30T09:59:59.999Z');
    expect(firstInWindow(window, PAYMENTS)).toBe(BRAM);
    expect(window.tillDate).toBe(OCTOBER.tillDate);
  });

  it('ends after the whole second of the last payment', () => {
    const window = endingWith(OCTOBER, EVA);
    expect(window.tillDate).toBe('2024-10-31T10:00:01.000Z');
    expect(lastInWindow(window, PAYMENTS)).toBe(EVA);
    expect(isInWindow(endingWith(OCTOBER, ANNA), EVA)).toBe(false);
  });

  it('names the period after its first and last payment', () => {
    expect(paymentTimes(endingWith(startingWith(OCTOBER, BRAM), ANNA))).toEqual({
      first: BRAM.createdAt,
      last: ANNA.createdAt,
    });
  });

  it('refuses a last payment before the first', () => {
    const window = startingWith(OCTOBER, ANNA);
    expect(isEmptyWindow(window)).toBe(false);
    const previousSecond = payment(5, '2024-10-10T09:59:59.000Z');
    expect(isEmptyWindow(endingWith(window, previousSecond))).toBe(true);
    expect(isEmptyWindow(endingWith(window, BRAM))).toBe(true);
    expect(isEmptyWindow(endingWith(window, ANNA))).toBe(false);
  });

  it('looks for payments on both sides of an edge', () => {
    expect(paymentsAround('2024-10-15T00:00:00.000Z', 14)).toEqual({
      fromDate: '2024-10-01T00:00:00.000Z',
      tillDate: '2024-10-29T00:00:00.000Z',
    });
  });

  it('finds nothing in a window without payments', () => {
    expect(firstInWindow(OCTOBER, [])).toBeUndefined();
    expect(lastInWindow(OCTOBER, [BRAM])).toBeUndefined();
  });
});
