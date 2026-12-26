import type { RbacAction, RbacRelation } from './rbac';
import type { SessionContextValue } from './session';
import { decodeSudososToken, type SessionOrgan } from './token';

export type CanCheck = (
  action: RbacAction,
  relation: RbacRelation | readonly RbacRelation[],
  resource: string,
  attribute?: string,
) => boolean;

export type BackofficeAccessInput = Pick<SessionContextValue, 'user' | 'token' | 'can'>;

const USER_LIST_REQUIRED_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function isBackofficeSession(
  user: { type?: string } | null | undefined,
  token: string | null | undefined,
): boolean {
  if (!user || !token) return false;
  if (user.type === 'POINT_OF_SALE' || user.type === 'INTEGRATION') return false;
  try {
    return decodeSudososToken(token).posId === undefined;
  } catch {
    return false;
  }
}

export function canOpenUsers(can: CanCheck): boolean {
  return (
    USER_LIST_REQUIRED_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute)) ||
    can('create', 'all', 'User', '*')
  );
}

export function canOpenAccessControl(can: CanCheck): boolean {
  const canReadRoles = can('get', 'all', 'Role', '*') || can('get', 'all', 'Roles', '*');
  return (
    canReadRoles &&
    (can('create', 'all', 'Role', '*') ||
    can('update', 'all', 'Role', '*') ||
    can('delete', 'all', 'Role', '*') ||
    can('create', 'all', 'Permission', '*') ||
    can('delete', 'all', 'Permission', '*') ||
    can('create', 'all', 'Roles', '*') ||
    can('delete', 'all', 'Roles', '*'))
  );
}

export function canOpenApiKeys(can: CanCheck): boolean {
  return can('get', 'all', 'ApiKey', '*');
}

export function canOpenCatalog(can: CanCheck): boolean {
  return (
    can('get', ['organ', 'all'], 'Product', '*') ||
    can('get', ['organ', 'all'], 'Container', '*') ||
    can('get', 'all', 'ProductCategory', '*')
  );
}

export function canOpenPointsOfSale(can: CanCheck): boolean {
  return can('get', 'all', 'PointOfSale', '*');
}

export function canOpenInvoices(can: CanCheck): boolean {
  return can('get', 'all', 'Invoice', '*') || can('create', 'all', 'Invoice', '*');
}

export function canOpenPaymentRequests(can: CanCheck): boolean {
  return can('get', 'all', 'PaymentRequest', '*');
}

export function canOpenDebtAndFines(can: CanCheck): boolean {
  return can('get', 'all', 'Balance', '*') || can('get', 'all', 'Fine', '*');
}

export function canOpenWriteOffs(can: CanCheck): boolean {
  return can('get', 'all', 'WriteOff', '*');
}

export function canOpenAdministrativeCosts(can: CanCheck): boolean {
  return can('get', 'all', 'InactiveAdministrativeCost', '*');
}

export function canOpenMemberPayouts(can: CanCheck): boolean {
  return can('get', 'all', 'PayoutRequest', '*');
}

export function canOpenSellerSettlements(
  can: CanCheck,
  organs?: readonly SessionOrgan[],
): boolean {
  if (can('get', 'all', 'SellerPayout', '*')) return true;
  if (!can('get', 'organ', 'SellerPayout', '*')) return false;
  return organs === undefined ? true : activeOrgans(organs).length > 0;
}

export function canOpenTransactionsTransfers(can: CanCheck): boolean {
  return (
    can('get', ['organ', 'all'], 'Transaction', '*') ||
    can('get', 'all', 'Transfer', '*')
  );
}

export function canReadFinancialOverview(can: CanCheck): boolean {
  return can('get', 'all', 'Balance', '*') && can('get', 'all', 'Transfer', '*');
}

export function canOpenFinancialReporting(can: CanCheck): boolean {
  return (
    canReadFinancialOverview(can) ||
    can('create', 'all', 'VatGroup', '*') ||
    can('update', 'all', 'VatGroup', '*')
  );
}

export function canOpenAuditLog(can: CanCheck): boolean {
  return can('get', 'all', 'AuditLog', '*');
}

export function canManageMaintenance(can: CanCheck): boolean {
  return can('update', 'all', 'Maintenance', '*');
}

export function canManageWrapped(can: CanCheck): boolean {
  return can('update', 'all', 'ServerSettings', 'wrappedEnabled');
}

export function canManageServiceMessage(can: CanCheck): boolean {
  return can('update', 'all', 'ServerSettings', 'serviceMessage');
}

export function canManageOpeningCategories(can: CanCheck): boolean {
  return can('update', 'all', 'ServerSettings', 'openingCategories');
}

export function canOpenServerSettings(can: CanCheck): boolean {
  return (
    canManageMaintenance(can) ||
    canManageWrapped(can) ||
    canManageServiceMessage(can) ||
    canManageOpeningCategories(can)
  );
}

export function canPreviewUserSync(can: CanCheck): boolean {
  return can('update', 'all', 'User', '*');
}

export function canOpenTasks(can: CanCheck): boolean {
  return can('get', 'all', 'Task', '*');
}

export function canOpenOperations(can: CanCheck): boolean {
  return (
    can('get', 'all', 'Banner', '*') ||
    canOpenServerSettings(can) ||
    canPreviewUserSync(can) ||
    canOpenTasks(can)
  );
}

const BACKOFFICE_CAPABILITY_CHECKS = [
  canOpenUsers,
  canOpenAccessControl,
  canOpenApiKeys,
  canOpenCatalog,
  canOpenPointsOfSale,
  canOpenInvoices,
  canOpenPaymentRequests,
  canOpenDebtAndFines,
  canOpenWriteOffs,
  canOpenAdministrativeCosts,
  canOpenMemberPayouts,
  canOpenSellerSettlements,
  canOpenTransactionsTransfers,
  canOpenFinancialReporting,
  canOpenAuditLog,
  canOpenOperations,
] as const;

export function hasAnyBackofficeCapability(can: CanCheck): boolean {
  return BACKOFFICE_CAPABILITY_CHECKS.some((check) => check(can));
}

export function canOpenBackoffice(input: BackofficeAccessInput): boolean {
  return isBackofficeSession(input.user, input.token) && hasAnyBackofficeCapability(input.can);
}

export function activeOrgans(organs: readonly SessionOrgan[]): SessionOrgan[] {
  return organs.filter((organ) => !organ.deleted);
}
