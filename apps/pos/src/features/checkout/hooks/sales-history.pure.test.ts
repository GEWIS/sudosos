import { describe, expect, it } from 'vitest';
import { newOnTop, saleTime } from './sales-history.pure';

describe('newOnTop', () => {
  const seen = new Set([3, 2, 1]);
  const sales = (...ids: number[]) => ids.map((id) => ({ id }));

  it('counts the sales above the ones that were there', () => {
    expect(newOnTop(sales(5, 4, 3, 2, 1), seen)).toBe(2);
    expect(newOnTop(sales(3, 2, 1), seen)).toBe(0);
  });

  it('still counts them when the newest known sale was deleted', () => {
    expect(newOnTop(sales(4, 2, 1), seen)).toBe(1);
  });

  it('does not count an older sale that moved into the list at the bottom', () => {
    expect(newOnTop(sales(3, 2, 0), seen)).toBe(0);
  });

  it('counts every sale when nothing known is left', () => {
    expect(newOnTop(sales(9, 8), seen)).toBe(2);
  });
});

describe('saleTime', () => {
  const now = new Date(2026, 11, 24, 22, 0).getTime();

  it('shows only the time of a sale of today', () => {
    expect(saleTime(new Date(2026, 11, 24, 21, 5).toISOString(), now, 'en')).toBe('21:05');
  });

  it('also shows the date of an older sale, in the language of the till', () => {
    const createdAt = new Date(2026, 11, 23, 23, 59).toISOString();
    expect(saleTime(createdAt, now, 'en')).toBe('23 Dec 23:59');
    expect(saleTime(createdAt, now, 'nl')).toBe('23 dec 23:59');
  });
});
