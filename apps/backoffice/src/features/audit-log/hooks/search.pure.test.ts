import { describe, expect, it } from 'vitest';
import { ALL_KINDS } from './kinds.pure';
import {
  applyFilters,
  EMPTY_SEARCH,
  hasActiveFilters,
  lastDays,
  objectSearch,
  parseAuditLogSearch,
  personSearch,
  toAuditLogFilters,
  toggleOpen,
  toSearchParams,
} from './search.pure';

describe('audit log search params', () => {
  it('reads a full URL and writes the same one', () => {
    const raw = {
      since: '2025-03-01',
      until: '2025-03-31',
      by: 'people',
      actor: '7',
      kind: 'Product',
      action: 'product.create,product.update',
      id: '12',
      open: '31,30',
      page: '2',
      pageSize: '50',
    };
    const search = parseAuditLogSearch(raw);
    expect(search).toMatchObject({ actor: 7, kinds: ['Product'], id: '12', open: [31, 30], page: 2 });
    expect(toSearchParams(search)).toEqual(raw);
  });

  it('leaves defaults out of the URL', () => {
    expect(parseAuditLogSearch({})).toEqual(EMPTY_SEARCH);
    expect(toSearchParams(EMPTY_SEARCH)).toEqual({});
    expect(toSearchParams(parseAuditLogSearch({ page: '1', pageSize: '25' }))).toEqual({});
  });

  it('drops every value the backend would refuse', () => {
    expect(
      toSearchParams(
        parseAuditLogSearch({
          since: '2025-02-30',
          until: 'yesterday',
          by: 'robots',
          actor: '-1',
          kind: 'Product,Robot',
          action: 'product.explode',
          id: 'x'.repeat(65),
          open: 'a,0',
          page: '0',
          pageSize: '13',
        }),
      ),
    ).toEqual({ kind: 'Product' });
    expect(toSearchParams(parseAuditLogSearch({ page: '1e3', actor: '1.5', by: ['people'] }))).toEqual({});
  });

  it('accepts repeated parameters too', () => {
    expect(parseAuditLogSearch({ kind: ['Role', 'Product'] }).kinds).toEqual(['Product', 'Role']);
  });

  it('keeps the number only with exactly one kind', () => {
    expect(parseAuditLogSearch({ id: '12' }).id).toBeUndefined();
    expect(parseAuditLogSearch({ id: '12', kind: 'Product,Role' }).id).toBeUndefined();
    expect(parseAuditLogSearch({ id: 'maintenanceMode', kind: 'ServerSetting' }).id).toBe('maintenanceMode');
  });

  it('drops actions of a kind that is not chosen', () => {
    expect(parseAuditLogSearch({ kind: 'Role', action: 'role.assign,product.update' }).actions).toEqual([
      'role.assign',
    ]);
  });

  it('asks for whole Dutch days, up to and including the last one', () => {
    const filters = toAuditLogFilters(
      parseAuditLogSearch({ since: '2025-03-01', until: '2025-03-31', by: 'automatic' }),
    );
    expect(filters).toMatchObject({
      fromDate: '2025-02-28T23:00:00.000Z',
      tillDate: '2025-03-31T22:00:00.000Z',
      automated: true,
    });
    expect(toAuditLogFilters(parseAuditLogSearch({ by: 'people' })).automated).toBe(false);
    expect(toAuditLogFilters(EMPTY_SEARCH).automated).toBeUndefined();
  });
});

describe('changing the filters', () => {
  const search = parseAuditLogSearch({
    kind: 'Product',
    action: 'product.update',
    id: '12',
    page: '3',
    open: '5',
    since: '2025-03-01',
    pageSize: '50',
  });

  it('starts at the first page with every entry closed', () => {
    expect(applyFilters(search, { by: 'people' })).toMatchObject({
      by: 'people',
      id: '12',
      actions: ['product.update'],
      page: 1,
      open: [],
    });
  });

  it('clears the number and the actions that no longer fit when the kinds change', () => {
    expect(applyFilters(search, { kinds: ['Role'] })).toMatchObject({ actions: [], id: undefined });
    expect(applyFilters(search, { kinds: ['Role', 'Product'] })).toMatchObject({
      actions: ['product.update'],
      id: undefined,
    });
  });

  it('shows one object or one person without the other filters', () => {
    expect(toSearchParams(objectSearch(search, 'Role', '4'))).toEqual({
      kind: 'Role',
      id: '4',
      pageSize: '50',
    });
    expect(toSearchParams(personSearch(search, 7))).toEqual({ actor: '7', pageSize: '50' });
  });

  it('opens and closes entries without touching the page', () => {
    const opened = toggleOpen(search, 9);
    expect(opened).toMatchObject({ open: [5, 9], page: 3 });
    expect(toggleOpen(opened, 5).open).toEqual([9]);
  });

  it('knows whether anything is filtered', () => {
    expect(hasActiveFilters(EMPTY_SEARCH)).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_SEARCH, page: 4, pageSize: 50, open: [1] })).toBe(false);
    expect(hasActiveFilters({ ...EMPTY_SEARCH, kinds: ALL_KINDS })).toBe(true);
  });

  it('counts the last days in Dutch time, today included', () => {
    const justAfterDutchMidnight = new Date('2025-03-30T22:30:00.000Z');
    expect(lastDays(1, justAfterDutchMidnight)).toEqual({ since: '2025-03-31', until: '2025-03-31' });
    expect(lastDays(7, justAfterDutchMidnight)).toEqual({ since: '2025-03-25', until: '2025-03-31' });
  });
});
