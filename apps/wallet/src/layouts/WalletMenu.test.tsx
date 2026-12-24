// @vitest-environment happy-dom
import {
  can as evaluatePermission,
  type PermissionEntry,
  type RbacAction,
  type RbacRelation,
} from '@sudosos/api';
import { SUPER_ADMIN_PERMISSIONS } from '@sudosos/api/testing';
import { act } from 'react';
import { expect, it } from 'vitest';
import { button, mock, render, session } from '../../test/activity-harness';
import { WalletMenu } from './WalletMenu';

const SELLER_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transaction', attributes: ['*'] },
];

const REGULAR_MEMBER_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'Transfer', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Transaction', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'VatGroup', attributes: ['*'] },
  { action: 'create', relation: 'all', resource: 'Transaction', attributes: ['*'] },
  { action: 'create', relation: 'all', resource: 'StripeDeposit', attributes: ['*'] },
  { action: 'authenticate', relation: 'organ', resource: 'User', attributes: ['pointOfSale'] },
];

async function openAccountMenu() {
  await act(async () => {
    button('Member').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

function mockPermissionSession(options: {
  type: string;
  permissions: readonly PermissionEntry[];
  hydrated?: boolean;
  claims?: Record<string, unknown>;
}) {
  mock.session.mockReturnValue({
    user: { id: 1, type: options.type },
    token: `e30.${btoa(JSON.stringify(options.claims ?? {}))}.sig`,
    status: 'authenticated',
    hydrated: options.hydrated ?? true,
    can: (
      action: RbacAction,
      relation: RbacRelation | readonly RbacRelation[],
      resource: string,
      attribute?: string,
    ) => evaluatePermission(options.permissions, action, relation, resource, attribute),
  });
}

it.each([
  ['MEMBER', '', {}, true],
  ['ORGAN', '', {}, false],
  ['MEMBER', 'Transaction', {}, false],
  ['MEMBER', '', { posId: 3 }, false],
] as const)('gates the activity menu item for %s / %s / %j', async (type, denied, claims, visible) => {
  session(type, denied, claims);
  render(<WalletMenu user={{ id: 1, type, firstName: 'Member' }} />);
  await openAccountMenu();
  expect(document.querySelector('[role=menu]')).not.toBeNull();
  expect(document.querySelector('a[href="/profile"]')).not.toBeNull();
  expect(document.querySelector('a[href="/activity"]') !== null).toBe(visible);
});

it.each([
  {
    label: 'hydrated LOCAL_ADMIN with Super admin permissions',
    type: 'LOCAL_ADMIN',
    permissions: SUPER_ADMIN_PERMISSIONS,
    hydrated: true,
    showProfile: true,
    claims: {},
    visible: true,
  },
  {
    label: 'hydrated MEMBER with Seller permissions',
    type: 'MEMBER',
    permissions: SELLER_PERMISSIONS,
    hydrated: true,
    showProfile: true,
    claims: {},
    visible: true,
  },
  {
    label: 'regular MEMBER with default User and AuthorizedBuyer permissions',
    type: 'MEMBER',
    permissions: REGULAR_MEMBER_PERMISSIONS,
    hydrated: true,
    showProfile: true,
    claims: {},
    visible: false,
  },
  {
    label: 'unhydrated LOCAL_ADMIN session',
    type: 'LOCAL_ADMIN',
    permissions: SUPER_ADMIN_PERMISSIONS,
    hydrated: false,
    showProfile: true,
    claims: {},
    visible: false,
  },
  {
    label: 'pre-ToS session with showProfile disabled',
    type: 'LOCAL_ADMIN',
    permissions: SUPER_ADMIN_PERMISSIONS,
    hydrated: true,
    showProfile: false,
    claims: {},
    visible: false,
  },
  {
    label: 'lesser POS token with posId claim',
    type: 'LOCAL_ADMIN',
    permissions: SUPER_ADMIN_PERMISSIONS,
    hydrated: true,
    showProfile: true,
    claims: { posId: 7 },
    visible: false,
  },
])('gates the back office menu item for $label', async ({
  type,
  permissions,
  hydrated,
  showProfile,
  claims,
  visible,
}) => {
  mockPermissionSession({ type, permissions, hydrated, claims });
  render(<WalletMenu showProfile={showProfile} user={{ id: 1, type, firstName: 'Member' }} />);
  await openAccountMenu();
  const link = document.querySelector('a[href="/backoffice"]');
  expect(link !== null).toBe(visible);
  if (visible) {
    expect(link?.textContent).toContain('Back office');
    expect(link?.getAttribute('data-router-link')).toBeNull();
  }
});

it.each([
  { label: 'on, with a Wrapped', enabled: true, year: 2027, visible: true },
  { label: 'on, without a Wrapped yet', enabled: true, year: undefined, visible: true },
  { label: 'off', enabled: false, year: 2027, visible: false },
  { label: 'still loading', enabled: undefined, year: undefined, visible: false },
])('gates the Wrapped menu item when it is $label', async ({ enabled, year, visible }) => {
  mock.enabled.mockReturnValue({ data: enabled === undefined ? undefined : { enabled } });
  mock.preview.mockReturnValue({ data: year === undefined ? null : { year } });
  render(<WalletMenu user={{ id: 1, type: 'MEMBER', firstName: 'Member' }} />);
  await openAccountMenu();
  expect(document.querySelector('a[href="/wrapped"]') !== null).toBe(visible);
});
