import type { PermissionEntry } from './rbac';

const ADMIN_ACTIONS = ['get', 'update', 'create', 'delete'] as const;

function adminGrants(resource: string): PermissionEntry[] {
  return ADMIN_ACTIONS.flatMap((action) => [
    { action, relation: 'own', resource, attributes: ['*'] },
    { action, relation: 'all', resource, attributes: ['*'] },
  ]);
}

function grant(action: string, relation: string, resource: string): PermissionEntry {
  return { action, relation, resource, attributes: ['*'] };
}

export const SUPER_ADMIN_PERMISSIONS: readonly PermissionEntry[] = [
  grant('override', 'all', 'Maintenance'),
  grant('update', 'all', 'Maintenance'),
  grant('get', 'all', 'AuditLog'),
  ...adminGrants('ApiKey'),
  ...adminGrants('Authenticator'),
  ...adminGrants('Balance'),
  ...adminGrants('Banner'),
  ...adminGrants('Container'),
  ...adminGrants('Invoice'),
  ...adminGrants('Fine'),
  grant('notify', 'all', 'Fine'),
  ...adminGrants('PayoutRequest'),
  ...adminGrants('PaymentRequest'),
  ...adminGrants('SellerPayout'),
  ...adminGrants('TerminalPayment'),
  grant('cancel', 'all', 'TerminalPayment'),
  ...adminGrants('OrganSetting'),
  ...adminGrants('Permission'),
  ...adminGrants('PointOfSale'),
  ...adminGrants('ProductCategory'),
  ...adminGrants('Product'),
  ...adminGrants('Role'),
  ...adminGrants('Transaction'),
  ...adminGrants('Transfer'),
  ...adminGrants('Roles'),
  ...adminGrants('ServerSettings'),
  ...adminGrants('User'),
  grant('acceptToS', 'own', 'User'),
  grant('authenticate', 'all', 'User'),
  ...adminGrants('VatGroup'),
  ...adminGrants('WriteOff'),
  ...adminGrants('InactiveAdministrativeCost'),
  grant('notify', 'all', 'InactiveAdministrativeCost'),
  grant('get', 'own', 'Wrapped'),
  grant('update', 'own', 'Wrapped'),
  grant('override', 'all', 'Wrapped'),
  ...adminGrants('UserNotificationPreference'),
  ...adminGrants('TermsOfService'),
  grant('get', 'all', 'UserDataExport'),
];
