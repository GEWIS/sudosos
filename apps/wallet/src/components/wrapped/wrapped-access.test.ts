import { can, type PermissionEntry, type RbacAction, type RbacRelation } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  showsWrappedAnnouncement,
  showsWrappedMenuItem,
  wrappedPermissions,
  type WrappedPermissions,
} from './wrapped-access.pure';

const all: WrappedPermissions = { preview: true, open: true, giveConsent: true };
const withoutConsent: WrappedPermissions = { ...all, giveConsent: false };

const grants: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'Wrapped', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'Wrapped', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['extensiveDataProcessing'] },
];

function sessionWith(claims: object, overrides: object = {}) {
  return {
    user: { id: 1, type: 'MEMBER' },
    token: `e30.${btoa(JSON.stringify(claims))}.sig`,
    hydrated: true,
    status: 'authenticated' as const,
    can: (action: RbacAction, relation: RbacRelation | readonly RbacRelation[], resource: string, attribute?: string) =>
      can(grants, action, relation, resource, attribute),
    ...overrides,
  };
}

describe('wrappedPermissions', () => {
  it('reads the grants of a full wallet session', () => {
    expect(wrappedPermissions(sessionWith({}))).toEqual(all);
  });

  it.each([
    ['signed in at a till', sessionWith({ posId: 3 })],
    ['before the terms are accepted', sessionWith({}, { status: 'pre-tos' })],
    ['before the permissions are known', sessionWith({}, { hydrated: false })],
  ])('grants nothing %s', (_, session) => {
    expect(wrappedPermissions(session)).toEqual({ preview: false, open: false, giveConsent: false });
  });
});

describe('the menu item', () => {
  it('needs the switch and a Wrapped, or an account that can give consent', () => {
    expect(showsWrappedMenuItem({ isOn: true, year: null }, all)).toBe(true);
    expect(showsWrappedMenuItem({ isOn: true, year: 2027 }, withoutConsent)).toBe(true);
    expect(showsWrappedMenuItem({ isOn: true, year: null }, withoutConsent)).toBe(false);
    expect(showsWrappedMenuItem({ isOn: false, year: 2027 }, all)).toBe(false);
    expect(showsWrappedMenuItem({ isOn: true, year: 2027 }, { ...all, open: false })).toBe(false);
  });
});

describe('the announcement', () => {
  const account = { active: true, dismissedYear: null };

  it('shows for an active account with a Wrapped, again when the year changes', () => {
    expect(showsWrappedAnnouncement({ isOn: true, year: 2027 }, all, account)).toBe(true);
    expect(showsWrappedAnnouncement({ isOn: true, year: 2027 }, all, { ...account, dismissedYear: 2026 })).toBe(true);
  });

  it.each([
    ['Wrapped is off', { isOn: false, year: 2027 }, account],
    ['there is no Wrapped', { isOn: true, year: null }, account],
    ['the account is inactive', { isOn: true, year: 2026 }, { ...account, active: false }],
    ['this year was dismissed', { isOn: true, year: 2027 }, { ...account, dismissedYear: 2027 }],
  ])('stays away when %s', (_, availability, state) => {
    expect(showsWrappedAnnouncement(availability, all, state)).toBe(false);
  });
});
