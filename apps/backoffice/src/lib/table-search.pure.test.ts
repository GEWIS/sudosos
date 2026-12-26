import { describe, expect, it } from 'vitest';
import { offeredPageSizes, parseTablePageSize } from './table-search.pure';

describe('table page size', () => {
  it('accepts a small size from a link but falls back to 20 for anything unknown', () => {
    expect(parseTablePageSize('5')).toBe(5);
    expect(parseTablePageSize('25')).toBe(20);
    expect(parseTablePageSize(undefined)).toBe(20);
  });

  it('offers 20, 50 and 100, plus the size that is already in use', () => {
    expect(offeredPageSizes(20)).toEqual([20, 50, 100]);
    expect(offeredPageSizes(5)).toEqual([5, 20, 50, 100]);
  });
});
