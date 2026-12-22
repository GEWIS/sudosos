import { describe, expect, it } from 'vitest';
import {
  amsterdamDayStartIso,
  availableTransactionsTransfersTabs,
  dateRangeBounds,
  hasActiveTransferFilters,
  hasActiveTransactionFilters,
  parseTransactionsTransfersSearch,
  resolveTransactionsTransfersTab,
  toTransactionsListQuery,
  toTransactionsTransfersSearchParams,
  toTransfersListQuery,
  toTransferSummaryQuery,
} from './searchParams.pure';

describe('transactions-transfers search params', () => {
  it('parses valid filters and drops invalid values', () => {
    expect(
      parseTransactionsTransfersSearch({
        tab: 'transfers',
        page: '3',
        since: '2026-12-22',
        until: '2026-12-23',
        buyer: '4',
        seller: '5',
        cashier: '6',
        pos: '7',
        product: '8',
        id: '9',
        organ: '10',
        category: 'deposit',
        from: '11',
        to: '12',
      }),
    ).toEqual({
      tab: 'transfers',
      page: 3,
      since: '2026-12-22',
      until: '2026-12-23',
      buyer: 4,
      seller: 5,
      cashier: 6,
      pos: 7,
      product: 8,
      id: 9,
      organ: 10,
      category: 'deposit',
      from: 11,
      to: 12,
    });
    expect(
      parseTransactionsTransfersSearch({
        tab: 'bogus',
        page: '-1',
        since: '2026-02-30',
        category: 'nope',
        buyer: 'abc',
      }),
    ).toEqual({
      tab: undefined,
      page: 1,
      since: undefined,
      until: undefined,
      buyer: undefined,
      seller: undefined,
      cashier: undefined,
      pos: undefined,
      product: undefined,
      id: undefined,
      organ: undefined,
      category: undefined,
      from: undefined,
      to: undefined,
    });
  });

  it('serializes only non-default params', () => {
    expect(
      toTransactionsTransfersSearchParams({
        tab: 'transactions',
        page: 1,
        since: undefined,
        until: undefined,
        buyer: undefined,
        seller: undefined,
        cashier: undefined,
        pos: undefined,
        product: undefined,
        id: undefined,
        organ: undefined,
        category: undefined,
        from: undefined,
        to: undefined,
      }),
    ).toEqual({
      tab: 'transactions',
      page: undefined,
      since: undefined,
      until: undefined,
      buyer: undefined,
      seller: undefined,
      cashier: undefined,
      pos: undefined,
      product: undefined,
      id: undefined,
      organ: undefined,
      category: undefined,
      from: undefined,
      to: undefined,
    });
    expect(
      toTransactionsTransfersSearchParams({
        tab: 'transfers',
        page: 2,
        category: 'fine',
        from: 3,
      }),
    ).toMatchObject({ tab: 'transfers', page: '2', category: 'fine', from: '3' });
  });

  it('converts local dates to Europe/Amsterdam day boundaries with inclusive until', () => {
    expect(amsterdamDayStartIso('2026-12-22')).toBe('2026-12-21T23:00:00.000Z');
    expect(amsterdamDayStartIso('2026-06-22')).toBe('2026-06-21T22:00:00.000Z');
    expect(dateRangeBounds('2026-12-22', '2026-12-22')).toEqual({
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: '2026-12-22T23:00:00.000Z',
    });
    expect(dateRangeBounds(undefined, undefined)).toEqual({});
    expect(dateRangeBounds('invalid', 'invalid')).toEqual({});
    expect(amsterdamDayStartIso('2026-02-30')).toBeUndefined();
  });

  it('maps URL filters to API queries and keeps organ mode on toId', () => {
    const search = parseTransactionsTransfersSearch({
      since: '2026-12-22',
      until: '2026-12-22',
      buyer: 1,
      seller: 2,
      cashier: 3,
      pos: 4,
      product: 5,
      id: 6,
      category: 'deposit',
      from: 7,
      to: 8,
      page: 2,
    });
    expect(toTransactionsListQuery(search)).toEqual({
      page: 2,
      fromId: 1,
      toId: 2,
      createdById: 3,
      pointOfSaleId: 4,
      productId: 5,
      transactionId: 6,
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: '2026-12-22T23:00:00.000Z',
    });
    expect(toTransactionsListQuery(search, { organId: 10 }).toId).toBe(10);
    expect(toTransfersListQuery(search)).toEqual({
      page: 2,
      category: 'deposit',
      fromId: 7,
      toId: 8,
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: '2026-12-22T23:00:00.000Z',
    });
    expect(toTransferSummaryQuery(search)).toEqual({
      fromId: 7,
      toId: 8,
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: '2026-12-22T23:00:00.000Z',
    });
  });

  it('gates tabs on Transaction organ/all get and Transfer all get', () => {
    const can = (allowed: string[]) =>
      ((action: string, relation: string | readonly string[], resource: string) => {
        const relations = Array.isArray(relation) ? relation : [relation];
        return relations.some((value) => allowed.includes(`${action}:${value}:${resource}`));
      }) as never;
    expect(availableTransactionsTransfersTabs(can(['get:organ:Transaction']))).toEqual(['transactions']);
    expect(availableTransactionsTransfersTabs(can(['get:all:Transfer']))).toEqual(['transfers']);
    expect(availableTransactionsTransfersTabs(can(['get:organ:Transfer']))).toEqual([]);
    expect(availableTransactionsTransfersTabs(can(['create:all:Transaction']))).toEqual([]);
    expect(resolveTransactionsTransfersTab('transfers', ['transactions'])).toBe('transactions');
    expect(resolveTransactionsTransfersTab(undefined, ['transactions', 'transfers'])).toBe('transactions');
    expect(resolveTransactionsTransfersTab(undefined, [])).toBeNull();
  });

  it('detects active filters per tab', () => {
    expect(hasActiveTransactionFilters(parseTransactionsTransfersSearch({ buyer: '1' }))).toBe(true);
    expect(hasActiveTransactionFilters(parseTransactionsTransfersSearch({ organ: '1' }))).toBe(true);
    expect(hasActiveTransactionFilters(parseTransactionsTransfersSearch({ category: 'fine' }))).toBe(false);
    expect(hasActiveTransferFilters(parseTransactionsTransfersSearch({ category: 'fine' }))).toBe(true);
    expect(hasActiveTransferFilters(parseTransactionsTransfersSearch({ buyer: '1' }))).toBe(false);
    expect(hasActiveTransferFilters(parseTransactionsTransfersSearch({ since: '2026-12-22' }))).toBe(true);
  });

  it('handles numeric URL values, invalid dates, one-sided ranges, DST, and inactive filters', () => {
    expect(
      parseTransactionsTransfersSearch({
        tab: 'transfers',
        page: 2,
        since: '2026-12-22',
        until: '2026-12-22',
        buyer: 4,
        seller: '4',
        cashier: '0',
        pos: 'abc',
        product: 5,
        id: '6',
        organ: 10,
        category: 'deposit',
        from: 7,
        to: '8',
      }),
    ).toMatchObject({
      tab: 'transfers',
      page: 2,
      buyer: 4,
      seller: 4,
      cashier: undefined,
      product: 5,
      id: 6,
      organ: 10,
      from: 7,
      to: 8,
    });
    expect(parseTransactionsTransfersSearch({ since: 12, until: 12 })).toMatchObject({
      page: 1,
      since: undefined,
      until: undefined,
    });
    expect(parseTransactionsTransfersSearch({ since: '2026-13-01' }).since).toBeUndefined();
    expect(parseTransactionsTransfersSearch({ since: '2026-01-32' }).since).toBeUndefined();
    expect(parseTransactionsTransfersSearch({ since: '2026-01-00' }).since).toBeUndefined();
    expect(parseTransactionsTransfersSearch({ since: '2026-1-01' }).since).toBeUndefined();

    expect(parseTransactionsTransfersSearch({ page: 1, buyer: 0, seller: 1.5, cashier: -1, pos: '' })).toMatchObject({
      page: 1,
      buyer: undefined,
      seller: undefined,
      cashier: undefined,
      pos: undefined,
    });
    expect(parseTransactionsTransfersSearch({ page: ' 2 ', tab: 'transactions' })).toMatchObject({
      page: 2,
      tab: 'transactions',
    });
    expect(dateRangeBounds('2026-12-22', undefined)).toEqual({
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: undefined,
    });
    expect(dateRangeBounds(undefined, '2026-12-22')).toEqual({
      fromDate: undefined,
      tillDate: '2026-12-22T23:00:00.000Z',
    });
    expect(dateRangeBounds(undefined, 'invalid')).toEqual({
      fromDate: undefined,
      tillDate: undefined,
    });
    expect(amsterdamDayStartIso('2026-03-29')).toBe('2026-03-28T23:00:00.000Z');
    expect(amsterdamDayStartIso('2026-10-25')).toBe('2026-10-24T22:00:00.000Z');

    const empty = parseTransactionsTransfersSearch({});
    expect(hasActiveTransactionFilters(empty)).toBe(false);
    expect(hasActiveTransferFilters(empty)).toBe(false);
    expect(
      toTransactionsTransfersSearchParams({
        ...empty,
        tab: undefined,
        page: 1,
        seller: 2,
        cashier: 3,
        pos: 4,
        product: 5,
        id: 6,
        organ: 7,
        from: 8,
        to: 9,
      }),
    ).toMatchObject({
      seller: '2',
      cashier: '3',
      pos: '4',
      product: '5',
      id: '6',
      organ: '7',
      from: '8',
      to: '9',
    });
    expect(toTransactionsListQuery(parseTransactionsTransfersSearch({ since: '2026-12-22' }))).toMatchObject({
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: undefined,
    });
    expect(toTransfersListQuery(empty)).toMatchObject({
      page: 1,
      fromDate: undefined,
      tillDate: undefined,
    });
    expect(toTransferSummaryQuery(empty)).toEqual({
      fromId: undefined,
      toId: undefined,
      fromDate: undefined,
      tillDate: undefined,
    });
    expect(resolveTransactionsTransfersTab('transactions', ['transactions', 'transfers'])).toBe('transactions');
    expect(resolveTransactionsTransfersTab('transfers', ['transfers', 'transactions'])).toBe('transfers');
  });
});
