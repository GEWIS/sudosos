import { describe, expect, it } from 'vitest';
import { buildPaginationItems } from './pagination.pure';

describe('buildPaginationItems', () => {
  it('builds compact numbered pagination items with ellipsis', () => {
    expect(buildPaginationItems(1, 1)).toEqual([1]);
    expect(buildPaginationItems(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPaginationItems(1, 10)).toEqual([1, 2, 'ellipsis', 10]);
    expect(buildPaginationItems(5, 10)).toEqual([1, 'ellipsis', 4, 5, 6, 'ellipsis', 10]);
    expect(buildPaginationItems(10, 10)).toEqual([1, 'ellipsis', 9, 10]);
  });
});
