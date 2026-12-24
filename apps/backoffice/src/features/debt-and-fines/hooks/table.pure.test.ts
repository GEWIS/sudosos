import { describe, expect, it } from 'vitest';
import { matchesName, nextSortParam, pageRows, resolveSort, sortRows } from './table.pure';

interface Row {
  name: string;
  cents: number;
  since: string | null;
}

const ROWS: Row[] = [
  { name: 'Zoë', cents: -1000, since: null },
  { name: 'anna', cents: -200, since: '2026-02-01T10:00:00.000Z' },
  { name: 'Émile', cents: -5000, since: '2025-12-31T10:00:00.000Z' },
];
const COLUMNS = [
  { id: 'name', sortValue: ({ name }: Row) => name },
  { id: 'cents', sortValue: ({ cents }: Row) => cents },
  { id: 'since', sortValue: ({ since }: Row) => since, firstSort: 'desc' as const },
  { id: 'actions' },
];
const names = (param: string) =>
  sortRows(ROWS, COLUMNS, resolveSort(param, COLUMNS, 'name'), 'nl').map(({ name }) => name);

describe('sorting', () => {
  it('sorts names without regard to case or accents, and amounts as numbers', () => {
    expect(names('name')).toEqual(['anna', 'Émile', 'Zoë']);
    expect(names('cents')).toEqual(['Émile', 'Zoë', 'anna']);
    expect(names('-cents')).toEqual(['anna', 'Zoë', 'Émile']);
  });

  it('keeps empty values last in both directions', () => {
    expect(names('since')).toEqual(['Émile', 'anna', 'Zoë']);
    expect(names('-since')).toEqual(['anna', 'Émile', 'Zoë']);
  });

  it('ignores a column in the URL that cannot be sorted', () => {
    for (const param of [undefined, 'actions', '-nope']) {
      expect(resolveSort(param, COLUMNS, '-cents')).toEqual({ id: 'cents', direction: 'desc' });
    }
  });

  it('flips the current column and starts another one in its own direction', () => {
    const byName = { id: 'name', direction: 'asc' } as const;
    expect(nextSortParam(byName, 'name', COLUMNS)).toBe('-name');
    expect(nextSortParam({ id: 'name', direction: 'desc' }, 'name', COLUMNS)).toBe('name');
    expect(nextSortParam(byName, 'cents', COLUMNS)).toBe('cents');
    expect(nextSortParam(byName, 'since', COLUMNS)).toBe('-since');
  });
});

describe('paging and searching', () => {
  it('shows the last page when the page is past the end', () => {
    expect(pageRows([1, 2, 3, 4, 5], 9, 2)).toEqual({ rows: [5], page: 3, totalPages: 3 });
    expect(pageRows([], 2, 5)).toEqual({ rows: [], page: 1, totalPages: 1 });
  });

  it('finds names in any word order, without case or accents', () => {
    expect(matchesName('Zoë van Dijk', 'dijk zoe')).toBe(true);
    expect(matchesName('Zoë van Dijk', '  ')).toBe(true);
    expect(matchesName('Zoë van Dijk', 'anna')).toBe(false);
  });
});
