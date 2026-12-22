import { describe, expect, it } from 'vitest';
import {
  hasActiveInvoiceFilters,
  parseInvoiceCreateSearch,
  parseInvoiceDetailSearch,
  parseInvoiceId,
  parseInvoicesSearch,
  toInvoiceCreateSearchParams,
  toInvoiceDetailSearchParams,
  toInvoicesListParams,
  toInvoicesSearchParams,
  type InvoicesSearch,
} from './search.pure';

const defaults: InvoicesSearch = {
  tab: 'all',
  q: '',
  state: '',
  toId: undefined,
  from: '',
  till: '',
  page: 1,
  pageSize: 20,
};

const filtered: InvoicesSearch = {
  tab: 'todo',
  q: 'borrel',
  state: 'SENT',
  toId: 12,
  from: '2026-07-01',
  till: '2026-12-21',
  page: 3,
  pageSize: 50,
};

describe('invoices directory search', () => {
  it('falls back to defaults for missing and malformed values', () => {
    expect(parseInvoicesSearch({})).toEqual(defaults);
    expect(
      parseInvoicesSearch({
        tab: 'unknown',
        q: ['a'],
        state: 'OPEN',
        toId: '-4',
        from: '2026-02-31',
        till: 'tomorrow',
        page: '0',
        pageSize: '25',
      }),
    ).toEqual(defaults);
    expect(parseInvoicesSearch({ toId: 1.5, page: 'abc', pageSize: {} })).toEqual(defaults);
  });

  it('round-trips through the URL and omits defaults', () => {
    expect(parseInvoicesSearch(toInvoicesSearchParams(filtered))).toEqual(filtered);
    expect(Object.values(toInvoicesSearchParams(defaults)).filter(Boolean)).toEqual([]);
    expect(parseInvoicesSearch({ toId: 12, page: 3, pageSize: 100 })).toEqual({
      ...defaults,
      toId: 12,
      page: 3,
      pageSize: 100,
    });
  });

  it('maps to list params with Amsterdam day bounds', () => {
    expect(toInvoicesListParams({ ...filtered, q: '  borrel ' })).toEqual({
      page: 3,
      pageSize: 50,
      search: 'borrel',
      status: 'SENT',
      toId: 12,
      fromDate: '2026-06-30T22:00:00.000Z',
      tillDate: '2026-12-21T23:00:00.000Z',
    });
    expect(toInvoicesListParams({ ...defaults, q: '  ' })).toEqual({ page: 1, pageSize: 20 });
  });

  it('knows whether any filter is active', () => {
    expect(hasActiveInvoiceFilters(defaults)).toBe(false);
    expect(hasActiveInvoiceFilters({ ...defaults, tab: 'todo', q: '  ', page: 2, pageSize: 50 })).toBe(
      false,
    );
    for (const patch of [
      { q: 'a' },
      { state: 'PAID' as const },
      { toId: 1 },
      { from: '2026-01-01' },
      { till: '2026-01-01' },
    ]) {
      expect(hasActiveInvoiceFilters({ ...defaults, ...patch })).toBe(true);
    }
  });
});

describe('invoice create search', () => {
  it('parses and serialises recipientId and from', () => {
    expect(parseInvoiceCreateSearch({})).toEqual({});
    expect(parseInvoiceCreateSearch({ recipientId: '-2', from: 'other' })).toEqual({});
    expect(parseInvoiceCreateSearch({ recipientId: '50', from: 'todo' })).toEqual({
      recipientId: 50,
      from: 'todo',
    });
    expect(parseInvoiceCreateSearch({ recipientId: 50 })).toEqual({ recipientId: 50 });
    expect(toInvoiceCreateSearchParams({})).toEqual({ recipientId: undefined, from: undefined });
    expect(toInvoiceCreateSearchParams({ recipientId: 50, from: 'todo' })).toEqual({
      recipientId: '50',
      from: 'todo',
    });
  });
});

describe('invoice detail route', () => {
  it('parses and serialises the tab', () => {
    expect(parseInvoiceDetailSearch({})).toEqual({ tab: 'overview' });
    expect(parseInvoiceDetailSearch({ tab: 'pdf' })).toEqual({ tab: 'overview' });
    expect(parseInvoiceDetailSearch({ tab: 'entries' })).toEqual({ tab: 'entries' });
    expect(toInvoiceDetailSearchParams({ tab: 'overview' })).toEqual({ tab: undefined });
    expect(toInvoiceDetailSearchParams({ tab: 'entries' })).toEqual({ tab: 'entries' });
  });

  it('accepts only positive whole invoice ids', () => {
    expect(parseInvoiceId('42')).toBe(42);
    for (const value of ['0', '-1', '1.5', '4a', '', 'new', '99999999999999999999', undefined]) {
      expect(parseInvoiceId(value)).toBeNull();
    }
  });
});
