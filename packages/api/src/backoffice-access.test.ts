import { describe, expect, it } from 'vitest';
import {
  activeOrgans,
  canOpenAdministrativeCosts,
  canOpenWriteOffs,
  can,
  canManageMaintenance,
  canManageOpeningCategories,
  canManageServiceMessage,
  canManageWrapped,
  canOpenAccessControl,
  canOpenApiKeys,
  canOpenAuditLog,
  canOpenBackoffice,
  canOpenCatalog,
  canOpenDebtAndFines,
  canOpenFinancialReporting,
  canOpenInvoices,
  canOpenMemberPayouts,
  canOpenOperations,
  canOpenPaymentRequests,
  canOpenPointsOfSale,
  canPreviewUserSync,
  canOpenSellerSettlements,
  canOpenServerSettings,
  canOpenTransactionsTransfers,
  canOpenUsers,
  flattenPermissions,
  hasAnyBackofficeCapability,
  isBackofficeSession,
  type CanCheck,
  type PermissionEntry,
  type SessionOrgan,
} from './index';
import { SUPER_ADMIN_PERMISSIONS } from './testing';

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

function checkerFor(permissions: readonly PermissionEntry[]): CanCheck {
  return (action, relation, resource, attribute) =>
    can(permissions, action, relation, resource, attribute);
}

const USER_ROLE: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'User', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['settings'] },
  { action: 'authenticate', relation: 'own', resource: 'User', attributes: ['pointOfSale'] },
  { action: 'authenticate', relation: 'organ', resource: 'User', attributes: ['pointOfSale'] },
  { action: 'get', relation: 'own', resource: 'Roles', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Authenticator', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Transfer', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Transaction', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'VatGroup', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Wrapped', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'Wrapped', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'TermsOfService', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'PaymentRequest', attributes: ['*'] },
  { action: 'create', relation: 'own', resource: 'PaymentRequest', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'PaymentRequest', attributes: ['*'] },
];

const LOCAL_USER_ROLE: PermissionEntry[] = [
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['password'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['email'] },
];

const BUYER_ROLE: PermissionEntry[] = [
  { action: 'create', relation: 'own', resource: 'Transaction', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['pin', 'nfcCode'] },
  { action: 'delete', relation: 'own', resource: 'Authenticator', attributes: ['nfcCode'] },
];

const INVOICE_ROLE: PermissionEntry[] = [
  { action: 'update', relation: 'own', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Invoice', attributes: ['*'] },
];

const AUTHORIZED_BUYER_ROLE: PermissionEntry[] = [
  { action: 'create', relation: 'all', resource: 'Transaction', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'Balance', attributes: ['*'] },
  { action: 'create', relation: 'own', resource: 'StripeDeposit', attributes: ['*'] },
  { action: 'create', relation: 'all', resource: 'StripeDeposit', attributes: ['*'] },
  { action: 'acceptToS', relation: 'own', resource: 'User', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['extensiveDataProcessing'] },
];

const POINT_OF_SALE_ROLE: PermissionEntry[] = [
  {
    action: 'get',
    relation: 'all',
    resource: 'User',
    attributes: [
      'id',
      'memberId',
      'firstName',
      'lastName',
      'nickname',
      'active',
      'deleted',
      'type',
      'tosRequired',
      'extensiveDataProcessing',
      'ofAge',
      'canGoIntoDebt',
    ],
  },
  { action: 'get', relation: 'all', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'Container', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'PointOfSale', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'ProductCategory', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Transaction', attributes: ['*'] },
  { action: 'create', relation: 'own', resource: 'TerminalPayment', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'TerminalPayment', attributes: ['*'] },
  { action: 'cancel', relation: 'own', resource: 'TerminalPayment', attributes: ['*'] },
];

const SELLER_ROLE: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'Product', attributes: ['*'] },
  { action: 'create', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'update', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'delete', relation: 'organ', resource: 'Product', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Container', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Container', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'Container', attributes: ['*'] },
  { action: 'create', relation: 'organ', resource: 'Container', attributes: ['*'] },
  { action: 'update', relation: 'organ', resource: 'Container', attributes: ['*'] },
  { action: 'delete', relation: 'organ', resource: 'Container', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'PointOfSale', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'PointOfSale', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'PointOfSale', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'ProductCategory', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transaction', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'Transfer', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'SellerPayout', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'organ', resource: 'FinancialOverview', attributes: ['*'] },
];

const fullToken = makeFakeJwt({ exp: Math.floor(Date.now() / 1000) + 3600, user: { id: 1 } });

describe('isBackofficeSession', () => {
  it('allows full tokens for regular, admin, organ, and invoice user types', () => {
    for (const type of ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'ORGAN', 'INVOICE']) {
      expect(isBackofficeSession({ type }, fullToken)).toBe(true);
    }
  });

  it('rejects null/undefined user or token and malformed tokens', () => {
    expect(isBackofficeSession(null, fullToken)).toBe(false);
    expect(isBackofficeSession(undefined, fullToken)).toBe(false);
    expect(isBackofficeSession({ type: 'LOCAL_ADMIN' }, null)).toBe(false);
    expect(isBackofficeSession({ type: 'LOCAL_ADMIN' }, undefined)).toBe(false);
    expect(isBackofficeSession({ type: 'LOCAL_ADMIN' }, '')).toBe(false);
    expect(isBackofficeSession({ type: 'LOCAL_ADMIN' }, 'not-a-jwt')).toBe(false);
  });

  it('rejects POINT_OF_SALE, INTEGRATION, and lesser posId tokens', () => {
    expect(isBackofficeSession({ type: 'POINT_OF_SALE' }, fullToken)).toBe(false);
    expect(isBackofficeSession({ type: 'INTEGRATION' }, fullToken)).toBe(false);

    const lesserToken = makeFakeJwt({
      exp: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 1 },
      posId: 5,
    });
    const zeroPosToken = makeFakeJwt({
      exp: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 1 },
      posId: 0,
    });
    expect(isBackofficeSession({ type: 'LOCAL_ADMIN' }, lesserToken)).toBe(false);
    expect(isBackofficeSession({ type: 'LOCAL_ADMIN' }, zeroPosToken)).toBe(false);
  });
});

describe('DefaultRoles backoffice access matrix', () => {
  it('denies regular MEMBER, LOCAL_USER, INVOICE, and ORGAN accounts despite organ/all default grants', () => {
    const deniedProfiles: Array<{ type: string; permissions: PermissionEntry[] }> = [
      { type: 'MEMBER', permissions: [...USER_ROLE, ...BUYER_ROLE, ...AUTHORIZED_BUYER_ROLE] },
      {
        type: 'LOCAL_USER',
        permissions: [...USER_ROLE, ...LOCAL_USER_ROLE, ...BUYER_ROLE, ...AUTHORIZED_BUYER_ROLE],
      },
      { type: 'INVOICE', permissions: [...USER_ROLE, ...BUYER_ROLE, ...INVOICE_ROLE] },
      { type: 'ORGAN', permissions: [...USER_ROLE] },
    ];

    for (const profile of deniedProfiles) {
      const check = checkerFor(profile.permissions);
      expect(hasAnyBackofficeCapability(check)).toBe(false);
      expect(canOpenBackoffice({ user: { id: 1, type: profile.type }, token: fullToken, can: check })).toBe(
        false,
      );
    }

    const memberCheck = checkerFor([...USER_ROLE, ...BUYER_ROLE, ...AUTHORIZED_BUYER_ROLE]);
    expect(memberCheck('get', 'all', 'VatGroup', '*')).toBe(true);
    expect(memberCheck('authenticate', 'organ', 'User', 'pointOfSale')).toBe(true);
    expect(memberCheck('create', 'all', 'Transaction', '*')).toBe(true);
    expect(memberCheck('create', 'all', 'StripeDeposit', '*')).toBe(true);
    expect(hasAnyBackofficeCapability(memberCheck)).toBe(false);
  });

  it('denies POINT_OF_SALE, INTEGRATION, and Super admin with a lesser posId token', () => {
    const posCheck = checkerFor(POINT_OF_SALE_ROLE);
    expect(hasAnyBackofficeCapability(posCheck)).toBe(true);
    expect(
      canOpenBackoffice({ user: { id: 2, type: 'POINT_OF_SALE' }, token: fullToken, can: posCheck }),
    ).toBe(false);

    const adminCheck = checkerFor([...USER_ROLE, ...SUPER_ADMIN_PERMISSIONS]);
    expect(
      canOpenBackoffice({ user: { id: 3, type: 'INTEGRATION' }, token: fullToken, can: adminCheck }),
    ).toBe(false);

    const lesserToken = makeFakeJwt({
      exp: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 1 },
      posId: 9,
    });
    expect(
      canOpenBackoffice({ user: { id: 1, type: 'LOCAL_ADMIN' }, token: lesserToken, can: adminCheck }),
    ).toBe(false);
  });

  it('grants LOCAL_ADMIN (Super admin) access to backoffice and all slices', () => {
    const check = checkerFor([...USER_ROLE, ...SUPER_ADMIN_PERMISSIONS]);
    expect(
      canOpenBackoffice({ user: { id: 1, type: 'LOCAL_ADMIN' }, token: fullToken, can: check }),
    ).toBe(true);
    expect(
      canOpenBackoffice({
        user: { id: 10, type: 'MEMBER', active: false },
        token: fullToken,
        can: check,
      }),
    ).toBe(true);
    expect(canOpenUsers(check)).toBe(true);
    expect(canOpenAccessControl(check)).toBe(true);
    expect(canOpenCatalog(check)).toBe(true);
    expect(canOpenPointsOfSale(check)).toBe(true);
    expect(canOpenInvoices(check)).toBe(true);
    expect(canOpenPaymentRequests(check)).toBe(true);
    expect(canOpenDebtAndFines(check)).toBe(true);
    expect(canOpenMemberPayouts(check)).toBe(true);
    expect(canOpenSellerSettlements(check)).toBe(true);
    expect(canOpenTransactionsTransfers(check)).toBe(true);
    expect(canOpenFinancialReporting(check)).toBe(true);
    expect(canOpenAuditLog(check)).toBe(true);
    expect(canOpenApiKeys(check)).toBe(true);
    expect(canOpenOperations(check)).toBe(true);
    expect(canPreviewUserSync(check)).toBe(true);
  });

  it('grants Seller (organ member) the 5 organ-eligible slices and excludes admin-only slices', () => {
    const check = checkerFor([...USER_ROLE, ...BUYER_ROLE, ...AUTHORIZED_BUYER_ROLE, ...SELLER_ROLE]);
    expect(canOpenBackoffice({ user: { id: 5, type: 'MEMBER' }, token: fullToken, can: check })).toBe(
      true,
    );
    expect(canOpenUsers(check)).toBe(true);
    expect(canOpenAccessControl(check)).toBe(false);
    expect(canOpenCatalog(check)).toBe(true);
    expect(canOpenPointsOfSale(check)).toBe(true);
    expect(canOpenInvoices(check)).toBe(false);
    expect(canOpenPaymentRequests(check)).toBe(false);
    expect(canOpenDebtAndFines(check)).toBe(false);
    expect(canOpenMemberPayouts(check)).toBe(false);
    expect(canOpenSellerSettlements(check)).toBe(true);
    expect(canOpenTransactionsTransfers(check)).toBe(true);
    expect(canOpenFinancialReporting(check)).toBe(false);
    expect(canOpenAuditLog(check)).toBe(false);
    expect(canOpenApiKeys(check)).toBe(false);
    expect(canOpenOperations(check)).toBe(false);
    expect(canPreviewUserSync(check)).toBe(false);
  });

  it('denies zero-permission DB roles such as SudoSOS - BACFeut', () => {
    const permissions = flattenPermissions([
      { id: 99, name: 'SudoSOS - BACFeut', systemDefault: false, permissions: [] },
    ]);
    const check = checkerFor([...USER_ROLE, ...BUYER_ROLE, ...AUTHORIZED_BUYER_ROLE, ...permissions]);
    expect(canOpenBackoffice({ user: { id: 12, type: 'MEMBER' }, token: fullToken, can: check })).toBe(
      false,
    );
  });
});

describe('per-slice narrow capability predicates', () => {
  it('gates Users on field-restricted get:all:User or create:all:User', () => {
    const fieldRestricted = checkerFor([
      { action: 'get', relation: 'all', resource: 'User', attributes: ['id', 'firstName', 'lastName'] },
    ]);
    expect(canOpenUsers(fieldRestricted)).toBe(true);
    expect(hasAnyBackofficeCapability(fieldRestricted)).toBe(true);

    const missingLastName = checkerFor([
      { action: 'get', relation: 'all', resource: 'User', attributes: ['id', 'firstName'] },
    ]);
    expect(canOpenUsers(missingLastName)).toBe(false);
    expect(hasAnyBackofficeCapability(missingLastName)).toBe(false);

    expect(
      canOpenUsers(checkerFor([{ action: 'get', relation: 'organ', resource: 'User', attributes: ['*'] }])),
    ).toBe(false);
    expect(
      canOpenUsers(checkerFor([{ action: 'create', relation: 'all', resource: 'User', attributes: ['*'] }])),
    ).toBe(true);
    expect(
      canOpenUsers(
        checkerFor([
          { action: 'get', relation: 'all', resource: 'OrganSetting', attributes: ['*'] },
          { action: 'update', relation: 'all', resource: 'OrganSetting', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates AccessControl on a role read grant plus at least one Role, Permission or Roles write grant', () => {
    const validGrants: PermissionEntry[] = [
      { action: 'create', relation: 'all', resource: 'Role', attributes: ['*'] },
      { action: 'update', relation: 'all', resource: 'Role', attributes: ['*'] },
      { action: 'delete', relation: 'all', resource: 'Role', attributes: ['*'] },
      { action: 'create', relation: 'all', resource: 'Permission', attributes: ['*'] },
      { action: 'delete', relation: 'all', resource: 'Permission', attributes: ['*'] },
      { action: 'create', relation: 'all', resource: 'Roles', attributes: ['*'] },
      { action: 'delete', relation: 'all', resource: 'Roles', attributes: ['*'] },
    ];
    const readGrants: PermissionEntry[] = [
      { action: 'get', relation: 'all', resource: 'Role', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'Roles', attributes: ['*'] },
    ];
    for (const read of readGrants) {
      for (const grant of validGrants) {
        const check = checkerFor([read, grant]);
        expect(canOpenAccessControl(check)).toBe(true);
        expect(hasAnyBackofficeCapability(check)).toBe(true);
      }
    }

    for (const grant of validGrants) {
      expect(canOpenAccessControl(checkerFor([grant]))).toBe(false);
    }

    const readOnly = checkerFor([
      { action: 'get', relation: 'all', resource: 'Role', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'Roles', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'Permission', attributes: ['*'] },
    ]);
    expect(canOpenAccessControl(readOnly)).toBe(false);
    expect(hasAnyBackofficeCapability(readOnly)).toBe(false);

    const organRead = checkerFor([
      { action: 'get', relation: 'organ', resource: 'Roles', attributes: ['*'] },
      { action: 'delete', relation: 'all', resource: 'Permission', attributes: ['*'] },
    ]);
    expect(canOpenAccessControl(organRead)).toBe(false);
  });

  it('gates API keys strictly on reading all of them', () => {
    const reader = checkerFor([
      { action: 'get', relation: 'all', resource: 'ApiKey', attributes: ['*'] },
    ]);
    expect(canOpenApiKeys(reader)).toBe(true);
    expect(hasAnyBackofficeCapability(reader)).toBe(true);

    const creator = checkerFor([
      { action: 'create', relation: 'all', resource: 'ApiKey', attributes: ['*'] },
      { action: 'get', relation: 'own', resource: 'ApiKey', attributes: ['*'] },
    ]);
    expect(canOpenApiKeys(creator)).toBe(false);
    expect(hasAnyBackofficeCapability(creator)).toBe(false);
  });

  it('gates Catalog on Product/Container organ-or-all reads and ProductCategory all reads', () => {
    const validGrants: PermissionEntry[] = [
      { action: 'get', relation: 'organ', resource: 'Product', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'Product', attributes: ['*'] },
      { action: 'get', relation: 'organ', resource: 'Container', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'Container', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'ProductCategory', attributes: ['*'] },
    ];
    for (const grant of validGrants) {
      const check = checkerFor([grant]);
      expect(canOpenCatalog(check)).toBe(true);
      expect(hasAnyBackofficeCapability(check)).toBe(true);
    }

    expect(
      canOpenCatalog(
        checkerFor([
          { action: 'get', relation: 'organ', resource: 'ProductCategory', attributes: ['*'] },
          { action: 'get', relation: 'own', resource: 'Product', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates PointsOfSale strictly on reading all points of sale', () => {
    const all = checkerFor([
      { action: 'get', relation: 'all', resource: 'PointOfSale', attributes: ['*'] },
    ]);
    expect(canOpenPointsOfSale(all)).toBe(true);
    expect(hasAnyBackofficeCapability(all)).toBe(true);

    for (const [action, relation] of [
      ['get', 'own'],
      ['get', 'organ'],
      ['create', 'organ'],
      ['create', 'all'],
    ] as const) {
      const narrow = checkerFor([{ action, relation, resource: 'PointOfSale', attributes: ['*'] }]);
      expect(canOpenPointsOfSale(narrow)).toBe(false);
      expect(hasAnyBackofficeCapability(narrow)).toBe(false);
    }
  });

  it('gates Invoices strictly on all get or create', () => {
    for (const action of ['get', 'create'] as const) {
      const check = checkerFor([{ action, relation: 'all', resource: 'Invoice', attributes: ['*'] }]);
      expect(canOpenInvoices(check)).toBe(true);
      expect(hasAnyBackofficeCapability(check)).toBe(true);
    }
    expect(
      canOpenInvoices(
        checkerFor([
          { action: 'get', relation: 'own', resource: 'Invoice', attributes: ['*'] },
          { action: 'get', relation: 'organ', resource: 'Invoice', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates PaymentRequests on get:all only, which the list needs', () => {
    const readOnly = checkerFor([
      { action: 'get', relation: 'all', resource: 'PaymentRequest', attributes: ['*'] },
    ]);
    expect(canOpenPaymentRequests(readOnly)).toBe(true);
    expect(hasAnyBackofficeCapability(readOnly)).toBe(true);
    expect(
      canOpenPaymentRequests(
        checkerFor([
          { action: 'create', relation: 'all', resource: 'PaymentRequest', attributes: ['*'] },
          { action: 'update', relation: 'all', resource: 'PaymentRequest', attributes: ['*'] },
          { action: 'get', relation: 'own', resource: 'PaymentRequest', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('opens each debt screen on the reads of its own tabs', () => {
    const screens = [canOpenDebtAndFines, canOpenWriteOffs, canOpenAdministrativeCosts];
    for (const [resource, screen] of [
      ['Fine', canOpenDebtAndFines],
      ['Balance', canOpenDebtAndFines],
      ['WriteOff', canOpenWriteOffs],
      ['InactiveAdministrativeCost', canOpenAdministrativeCosts],
    ] as const) {
      const check = checkerFor([{ action: 'get', relation: 'all', resource, attributes: ['*'] }]);
      expect(screens.filter((canOpen) => canOpen(check)), resource).toEqual([screen]);
      expect(hasAnyBackofficeCapability(check), resource).toBe(true);
    }
    expect(
      canOpenDebtAndFines(
        checkerFor([
          { action: 'get', relation: 'own', resource: 'Fine', attributes: ['*'] },
          { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
          { action: 'create', relation: 'all', resource: 'Fine', attributes: ['*'] },
          { action: 'notify', relation: 'all', resource: 'Fine', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates MemberPayouts strictly on get:all:PayoutRequest', () => {
    const check = checkerFor([
      { action: 'get', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
    ]);
    expect(canOpenMemberPayouts(check)).toBe(true);
    expect(hasAnyBackofficeCapability(check)).toBe(true);
    expect(
      canOpenMemberPayouts(
        checkerFor([
          { action: 'update', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
          { action: 'create', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
          { action: 'get', relation: 'own', resource: 'PayoutRequest', attributes: ['*'] },
          { action: 'get', relation: 'organ', resource: 'PayoutRequest', attributes: ['*'] },
          { action: 'create', relation: 'organ', resource: 'PayoutRequest', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates SellerSettlements on get:all or organ-scoped get:organ with active organs', () => {
    const allGet = checkerFor([
      { action: 'get', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
    ]);
    expect(canOpenSellerSettlements(allGet)).toBe(true);
    expect(canOpenSellerSettlements(allGet, [])).toBe(true);
    expect(hasAnyBackofficeCapability(allGet)).toBe(true);

    const organGet = checkerFor([
      { action: 'get', relation: 'organ', resource: 'SellerPayout', attributes: ['*'] },
    ]);
    expect(canOpenSellerSettlements(organGet)).toBe(true);
    expect(canOpenSellerSettlements(organGet, [{ id: 10, deleted: false }])).toBe(true);
    expect(canOpenSellerSettlements(organGet, [{ id: 10, deleted: true }])).toBe(false);
    expect(canOpenSellerSettlements(organGet, [])).toBe(false);
    expect(hasAnyBackofficeCapability(organGet)).toBe(true);

    expect(
      canOpenSellerSettlements(
        checkerFor([
          { action: 'create', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
          { action: 'update', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
          { action: 'delete', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates TransactionsTransfers on organ/all get for Transaction and all get for Transfer', () => {
    for (const relation of ['organ', 'all'] as const) {
      const check = checkerFor([{ action: 'get', relation, resource: 'Transaction', attributes: ['*'] }]);
      expect(canOpenTransactionsTransfers(check)).toBe(true);
      expect(hasAnyBackofficeCapability(check)).toBe(true);
    }
    const allTransfer = checkerFor([{ action: 'get', relation: 'all', resource: 'Transfer', attributes: ['*'] }]);
    expect(canOpenTransactionsTransfers(allTransfer)).toBe(true);
    expect(hasAnyBackofficeCapability(allTransfer)).toBe(true);
    expect(
      canOpenTransactionsTransfers(
        checkerFor([{ action: 'get', relation: 'organ', resource: 'Transfer', attributes: ['*'] }]),
      ),
    ).toBe(false);
    expect(
      canOpenTransactionsTransfers(
        checkerFor([
          { action: 'create', relation: 'all', resource: 'Transaction', attributes: ['*'] },
          { action: 'get', relation: 'own', resource: 'Transaction', attributes: ['*'] },
          { action: 'get', relation: 'own', resource: 'Transfer', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates FinancialReporting on reading all balances and transfers together, or VatGroup writes', () => {
    const balance: PermissionEntry = { action: 'get', relation: 'all', resource: 'Balance', attributes: ['*'] };
    const transfer: PermissionEntry = { action: 'get', relation: 'all', resource: 'Transfer', attributes: ['*'] };
    const validGrants: PermissionEntry[][] = [
      [balance, transfer],
      [{ action: 'create', relation: 'all', resource: 'VatGroup', attributes: ['*'] }],
      [{ action: 'update', relation: 'all', resource: 'VatGroup', attributes: ['*'] }],
    ];
    for (const grants of validGrants) {
      const check = checkerFor(grants);
      expect(canOpenFinancialReporting(check)).toBe(true);
      expect(hasAnyBackofficeCapability(check)).toBe(true);
    }
    const refusedGrants: PermissionEntry[][] = [
      [balance],
      [transfer],
      [{ ...balance, relation: 'organ' }, transfer],
      [{ action: 'get', relation: 'all', resource: 'VatGroup', attributes: ['*'] }],
    ];
    for (const grants of refusedGrants) {
      expect(canOpenFinancialReporting(checkerFor(grants))).toBe(false);
    }
  });

  it('gates AuditLog on reading all audit log entries', () => {
    const check = checkerFor([{ action: 'get', relation: 'all', resource: 'AuditLog', attributes: ['*'] }]);
    expect(canOpenAuditLog(check)).toBe(true);
    expect(canOpenFinancialReporting(check)).toBe(false);
    expect(hasAnyBackofficeCapability(check)).toBe(true);
  });

  it('gates Operations on Banner reads, Maintenance updates, ServerSettings wrappedEnabled updates, or preview User updates', () => {
    const validGrants: PermissionEntry[] = [
      { action: 'get', relation: 'all', resource: 'Banner', attributes: ['*'] },
      { action: 'update', relation: 'all', resource: 'Maintenance', attributes: ['*'] },
      { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['wrappedEnabled'] },
      { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['*'] },
      { action: 'update', relation: 'all', resource: 'User', attributes: ['*'] },
    ];
    for (const grant of validGrants) {
      const check = checkerFor([grant]);
      expect(canOpenOperations(check)).toBe(true);
      expect(hasAnyBackofficeCapability(check)).toBe(true);
    }
    expect(
      canOpenOperations(
        checkerFor([
          { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['otherField'] },
          { action: 'override', relation: 'all', resource: 'Maintenance', attributes: ['*'] },
        ]),
      ),
    ).toBe(false);
  });

  it('gates ServerSettings on exact update grants and keeps Banner-only users out', () => {
    const bannerOnly = checkerFor([
      { action: 'get', relation: 'all', resource: 'Banner', attributes: ['*'] },
    ]);
    expect(canOpenOperations(bannerOnly)).toBe(true);
    expect(canOpenServerSettings(bannerOnly)).toBe(false);
    expect(canManageMaintenance(bannerOnly)).toBe(false);
    expect(canManageWrapped(bannerOnly)).toBe(false);

    const maintenanceOnly = checkerFor([
      { action: 'update', relation: 'all', resource: 'Maintenance', attributes: ['*'] },
    ]);
    expect(canOpenServerSettings(maintenanceOnly)).toBe(true);
    expect(canManageMaintenance(maintenanceOnly)).toBe(true);
    expect(canManageWrapped(maintenanceOnly)).toBe(false);

    for (const attributes of [['wrappedEnabled'], ['*']]) {
      const wrapped = checkerFor([
        { action: 'update', relation: 'all', resource: 'ServerSettings', attributes },
      ]);
      expect(canOpenServerSettings(wrapped)).toBe(true);
      expect(canManageMaintenance(wrapped)).toBe(false);
      expect(canManageWrapped(wrapped)).toBe(true);
    }

    const wrongField = checkerFor([
      { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['otherField'] },
      { action: 'override', relation: 'all', resource: 'Maintenance', attributes: ['*'] },
    ]);
    expect(canOpenServerSettings(wrongField)).toBe(false);
    expect(canManageMaintenance(wrongField)).toBe(false);
    expect(canManageWrapped(wrongField)).toBe(false);
  });

  it('lets a role that may only change the service message open ServerSettings', () => {
    const messageOnly = checkerFor([
      { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['serviceMessage'] },
    ]);
    expect(canManageServiceMessage(messageOnly)).toBe(true);
    expect(canManageWrapped(messageOnly)).toBe(false);
    expect(canOpenServerSettings(messageOnly)).toBe(true);
    expect(canOpenOperations(messageOnly)).toBe(true);

    const wrappedOnly = checkerFor([
      { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['wrappedEnabled'] },
    ]);
    expect(canManageServiceMessage(wrappedOnly)).toBe(false);
  });

  it('opens ServerSettings for a role that may only change the opening categories', () => {
    const categoriesOnly = checkerFor([
      {
        action: 'update',
        relation: 'all',
        resource: 'ServerSettings',
        attributes: ['openingCategories'],
      },
    ]);
    expect(canOpenServerSettings(categoriesOnly)).toBe(true);
    expect(canManageOpeningCategories(categoriesOnly)).toBe(true);
    expect(canManageWrapped(categoriesOnly)).toBe(false);

    const wrappedOnly = checkerFor([
      { action: 'update', relation: 'all', resource: 'ServerSettings', attributes: ['wrappedEnabled'] },
    ]);
    expect(canManageOpeningCategories(wrappedOnly)).toBe(false);
  });

  it('gates UserSyncPreview on a wildcard update:all:User grant only', () => {
    const wildcard = checkerFor([
      { action: 'update', relation: 'all', resource: 'User', attributes: ['*'] },
    ]);
    expect(canPreviewUserSync(wildcard)).toBe(true);
    expect(canOpenOperations(wildcard)).toBe(true);
    expect(hasAnyBackofficeCapability(wildcard)).toBe(true);
    expect(
      canOpenBackoffice({ user: { id: 1, type: 'LOCAL_USER' }, token: fullToken, can: wildcard }),
    ).toBe(true);

    const denied = [
      checkerFor([{ action: 'get', relation: 'all', resource: 'User', attributes: ['*'] }]),
      checkerFor([{ action: 'update', relation: 'own', resource: 'User', attributes: ['*'] }]),
      checkerFor([{ action: 'update', relation: 'organ', resource: 'User', attributes: ['*'] }]),
      checkerFor([{ action: 'update', relation: 'all', resource: 'User', attributes: ['active'] }]),
    ];
    for (const check of denied) {
      expect(canPreviewUserSync(check)).toBe(false);
      expect(canOpenOperations(check)).toBe(false);
    }
  });
});

describe('activeOrgans', () => {
  it('filters out soft-deleted organs while keeping active and undefined-deleted organs', () => {
    const organs: SessionOrgan[] = [
      { id: 10, firstName: 'BAC', deleted: false, active: true, type: 'ORGAN' },
      { id: 11, firstName: 'OldComm', deleted: true, active: false, type: 'ORGAN' },
      { id: 12, firstName: 'Board', type: 'ORGAN' },
    ];
    expect(activeOrgans(organs)).toEqual([
      { id: 10, firstName: 'BAC', deleted: false, active: true, type: 'ORGAN' },
      { id: 12, firstName: 'Board', type: 'ORGAN' },
    ]);
    expect(activeOrgans([])).toEqual([]);
  });
});
