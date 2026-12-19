import {
  can,
  canOpenAccessControl,
  canOpenCatalog,
  canOpenDebtAndFines,
  canOpenFinancialReporting,
  canOpenInvoices,
  canOpenMemberPayouts,
  canOpenOperations,
  canOpenPaymentRequests,
  canOpenPointsOfSale,
  canOpenSellerSettlements,
  canOpenTransactionsTransfers,
  canOpenUsers,
  type BackofficeAccessInput,
  type PermissionEntry,
} from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  BACKOFFICE_DOMAINS,
  groupVisibleNavItems,
  isNavItemActive,
  isOverviewPath,
  toRelativeBackofficePath,
  type BackofficeNavItem,
} from './navigation.pure';

const token = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ user: { id: 1 } }))}.sig`;

function accessFor(permissions: readonly PermissionEntry[]): BackofficeAccessInput {
  return {
    user: { id: 1, type: 'MEMBER' },
    token,
    can: (action, relation, resource, attribute) =>
      can(permissions, action, relation, resource, attribute),
  };
}

const ALL_SLICE_NAV_ITEMS: readonly BackofficeNavItem[] = [
  {
    id: 'operations',
    domain: 'operations',
    order: 1,
    to: '/operations',
    labelKey: 'operations.title',
    isAllowed: ({ can: check }) => canOpenOperations(check),
  },
  {
    id: 'access-control',
    domain: 'people',
    order: 2,
    to: '/access-control',
    labelKey: 'accessControl.title',
    isAllowed: ({ can: check }) => canOpenAccessControl(check),
  },
  {
    id: 'users',
    domain: 'people',
    order: 1,
    to: '/users',
    labelKey: 'users.title',
    isAllowed: ({ can: check }) => canOpenUsers(check),
  },
  {
    id: 'points-of-sale',
    domain: 'catalog',
    order: 2,
    to: '/points-of-sale',
    labelKey: 'pos.title',
    isAllowed: ({ can: check }) => canOpenPointsOfSale(check),
  },
  {
    id: 'catalog',
    domain: 'catalog',
    order: 1,
    to: '/catalog',
    labelKey: 'catalog.title',
    isAllowed: ({ can: check }) => canOpenCatalog(check),
  },
  {
    id: 'debt-and-fines',
    domain: 'money-in',
    order: 3,
    to: '/debt-and-fines',
    labelKey: 'debt.title',
    isAllowed: ({ can: check }) => canOpenDebtAndFines(check),
  },
  {
    id: 'invoices',
    domain: 'money-in',
    order: 1,
    to: '/invoices',
    labelKey: 'invoices.title',
    isAllowed: ({ can: check }) => canOpenInvoices(check),
  },
  {
    id: 'payment-requests',
    domain: 'money-in',
    order: 2,
    to: '/payment-requests',
    labelKey: 'paymentRequests.title',
    isAllowed: ({ can: check }) => canOpenPaymentRequests(check),
  },
  {
    id: 'seller-settlements',
    domain: 'money-out',
    order: 2,
    to: '/seller-settlements',
    labelKey: 'sellerSettlements.title',
    isAllowed: ({ can: check }) => canOpenSellerSettlements(check),
  },
  {
    id: 'member-payouts',
    domain: 'money-out',
    order: 1,
    to: '/member-payouts',
    labelKey: 'memberPayouts.title',
    isAllowed: ({ can: check }) => canOpenMemberPayouts(check),
  },
  {
    id: 'financial-reporting',
    domain: 'ledger',
    order: 2,
    to: '/financial-reporting',
    labelKey: 'reporting.title',
    isAllowed: ({ can: check }) => canOpenFinancialReporting(check),
  },
  {
    id: 'transactions-transfers',
    domain: 'ledger',
    order: 1,
    to: '/transactions-transfers',
    labelKey: 'transactions.title',
    isAllowed: ({ can: check }) => canOpenTransactionsTransfers(check),
  },
];

const SUPER_ADMIN_PERMISSIONS: readonly PermissionEntry[] = [
  { action: '*', relation: 'all', resource: '*', attributes: ['*'] },
];

const SELLER_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'PointOfSale', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transaction', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
];

const NARROW_INVOICE_PERMISSIONS: readonly PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'Invoice', attributes: ['*'] },
];

describe('BACKOFFICE_DOMAINS and path helpers', () => {
  it('defines the 6 canonical domains in fixed order', () => {
    expect(BACKOFFICE_DOMAINS).toEqual([
      { id: 'people', labelKey: 'shell.domains.people' },
      { id: 'catalog', labelKey: 'shell.domains.catalog' },
      { id: 'money-in', labelKey: 'shell.domains.money-in' },
      { id: 'money-out', labelKey: 'shell.domains.money-out' },
      { id: 'ledger', labelKey: 'shell.domains.ledger' },
      { id: 'operations', labelKey: 'shell.domains.operations' },
    ]);
  });

  it('normalizes relative and full backoffice paths and checks active routes', () => {
    expect(toRelativeBackofficePath('/backoffice')).toBe('/');
    expect(toRelativeBackofficePath('/backoffice/')).toBe('/');
    expect(toRelativeBackofficePath('/backoffice/users/')).toBe('/users');
    expect(toRelativeBackofficePath('/users?page=2')).toBe('/users');
    expect(toRelativeBackofficePath('')).toBe('/');
    expect(isOverviewPath('/')).toBe(true);
    expect(isOverviewPath('/backoffice')).toBe(true);
    expect(isOverviewPath('/backoffice/')).toBe(true);
    expect(isOverviewPath('/users')).toBe(false);
    expect(isNavItemActive('/users', '/users')).toBe(true);
    expect(isNavItemActive('/users/42', '/backoffice/users')).toBe(true);
    expect(isNavItemActive('/users-extra', '/users')).toBe(false);
    expect(isNavItemActive('/', '/')).toBe(true);
    expect(isNavItemActive('/users', '/')).toBe(false);
  });
});

describe('groupVisibleNavItems', () => {
  it('returns all 6 domains in canonical order with sorted items for Super admin', () => {
    const groups = groupVisibleNavItems(ALL_SLICE_NAV_ITEMS, accessFor(SUPER_ADMIN_PERMISSIONS));
    expect(groups.map((group) => group.domain.id)).toEqual([
      'people',
      'catalog',
      'money-in',
      'money-out',
      'ledger',
      'operations',
    ]);
    expect(groups.map((group) => group.items.map((item) => item.id))).toEqual([
      ['users', 'access-control'],
      ['catalog', 'points-of-sale'],
      ['invoices', 'payment-requests', 'debt-and-fines'],
      ['member-payouts', 'seller-settlements'],
      ['transactions-transfers', 'financial-reporting'],
      ['operations'],
    ]);
  });

  it('omits empty domains for Seller (organ scope)', () => {
    const groups = groupVisibleNavItems(ALL_SLICE_NAV_ITEMS, accessFor(SELLER_PERMISSIONS));
    expect(groups.map((group) => group.domain.id)).toEqual(['people', 'catalog', 'ledger']);
    expect(groups.map((group) => group.items.map((item) => item.id))).toEqual([
      ['users'],
      ['catalog', 'points-of-sale'],
      ['transactions-transfers', 'financial-reporting'],
    ]);
  });

  it('shows only permitted domain for a narrow custom role', () => {
    const groups = groupVisibleNavItems(
      ALL_SLICE_NAV_ITEMS,
      accessFor(NARROW_INVOICE_PERMISSIONS),
    );
    expect(groups.map((group) => group.domain.id)).toEqual(['money-in']);
    expect(groups[0]?.items.map((item) => item.id)).toEqual(['invoices']);
  });

  it('breaks equal-order ties deterministically by id and handles empty inputs', () => {
    const tied: readonly BackofficeNavItem[] = [
      {
        id: 'b-item',
        domain: 'operations',
        order: 1,
        to: '/b',
        labelKey: 'b',
        isAllowed: () => true,
      },
      {
        id: 'a-item',
        domain: 'operations',
        order: 1,
        to: '/a',
        labelKey: 'a',
        isAllowed: () => true,
      },
    ];
    const groups = groupVisibleNavItems(tied, accessFor([]));
    expect(groups[0]?.items.map((item) => item.id)).toEqual(['a-item', 'b-item']);
    expect(groupVisibleNavItems(ALL_SLICE_NAV_ITEMS, accessFor([]))).toEqual([]);
    expect(groupVisibleNavItems([], accessFor(SUPER_ADMIN_PERMISSIONS))).toEqual([]);
  });
});
