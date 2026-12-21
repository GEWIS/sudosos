import { describe, expect, it } from 'vitest';
import {
  filterRoles,
  parseRoleDetailSearch,
  parseRoleIdParam,
  parseRolesListSearch,
  toRoleDetailSearchParams,
  toRolesListSearchParams,
} from './search.pure';

describe('roles list search', () => {
  it('reads q as a string and drops anything else', () => {
    expect(parseRolesListSearch({ q: 'bar' })).toEqual({ q: 'bar' });
    expect(parseRolesListSearch({ q: 7 })).toEqual({ q: '' });
    expect(parseRolesListSearch({})).toEqual({ q: '' });
  });

  it('leaves a blank filter out of the address', () => {
    expect(toRolesListSearchParams({ q: '   ' })).toEqual({ q: undefined });
    expect(toRolesListSearchParams({ q: 'Bar ' })).toEqual({ q: 'Bar ' });
  });
});

describe('role detail search', () => {
  it('defaults to the permissions tab on page 1', () => {
    expect(parseRoleDetailSearch({})).toEqual({ tab: 'permissions', page: 1 });
  });

  it('accepts the people tab and a positive page', () => {
    expect(parseRoleDetailSearch({ tab: 'people', page: '3' })).toEqual({ tab: 'people', page: 3 });
  });

  it('falls back on unknown tabs and invalid pages', () => {
    expect(parseRoleDetailSearch({ tab: 'members', page: '0' })).toEqual({
      tab: 'permissions',
      page: 1,
    });
    expect(parseRoleDetailSearch({ page: '-2' }).page).toBe(1);
    expect(parseRoleDetailSearch({ page: '1.5' }).page).toBe(1);
    expect(parseRoleDetailSearch({ page: 'abc' }).page).toBe(1);
    expect(parseRoleDetailSearch({ page: '99999999999999999999' }).page).toBe(1);
  });

  it('keeps defaults out of the address and round-trips the rest', () => {
    expect(toRoleDetailSearchParams({ tab: 'permissions', page: 1 })).toEqual({
      tab: undefined,
      page: undefined,
    });
    const params = toRoleDetailSearchParams({ tab: 'people', page: 4 });
    expect(params).toEqual({ tab: 'people', page: '4' });
    expect(parseRoleDetailSearch(params)).toEqual({ tab: 'people', page: 4 });
  });
});

describe('parseRoleIdParam', () => {
  it('accepts positive integer ids only', () => {
    expect(parseRoleIdParam('12')).toBe(12);
    expect(parseRoleIdParam(5)).toBe(5);
    expect(parseRoleIdParam('0')).toBeNull();
    expect(parseRoleIdParam('abc')).toBeNull();
    expect(parseRoleIdParam('1e3')).toBeNull();
    expect(parseRoleIdParam('-1')).toBeNull();
    expect(parseRoleIdParam('1.5')).toBeNull();
    expect(parseRoleIdParam(' 12')).toBeNull();
    expect(parseRoleIdParam('')).toBeNull();
    expect(parseRoleIdParam(String(Number.MAX_SAFE_INTEGER + 2))).toBeNull();
    expect(parseRoleIdParam(undefined)).toBeNull();
  });
});

describe('filterRoles', () => {
  const roles = [
    { id: 1, name: 'Super admin' },
    { id: 2, name: 'Bar committee' },
    { id: 3, name: 'admins' },
    { id: 4, name: 'Seller' },
  ];

  it('sorts by name ignoring case', () => {
    expect(filterRoles(roles, '').map((role) => role.name)).toEqual([
      'admins',
      'Bar committee',
      'Seller',
      'Super admin',
    ]);
  });

  it('matches part of the name ignoring case and surrounding spaces', () => {
    expect(filterRoles(roles, '  ADMIN ').map((role) => role.id)).toEqual([3, 1]);
    expect(filterRoles(roles, 'treasurer')).toEqual([]);
  });

  it('does not reorder the input', () => {
    filterRoles(roles, '');
    expect(roles.map((role) => role.id)).toEqual([1, 2, 3, 4]);
  });
});
