import {
  canOpenAccessControl,
  canOpenMemberPayouts,
  canOpenPaymentRequests,
  canOpenPointsOfSale,
  type AuditLogEntryResponse,
  type CanCheck,
} from '@sudosos/api';
import type { AuditKind } from './kinds.pure';

const PERSON_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NUMBER = /^[1-9]\d*$/;

export interface PageLink {
  to: string;
  params: Readonly<Record<string, string>>;
}

export function canReadPeople(can: CanCheck): boolean {
  return PERSON_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute));
}

export function userLink(id: number | string): PageLink {
  return { to: '/users/$userId', params: { userId: String(id) } };
}

interface ObjectPage {
  to: string;
  param: string;
  isAllowed: (can: CanCheck) => boolean;
}

const canGetAll = (resource: string) => (can: CanCheck) => can('get', 'all', resource, '*');

const OBJECT_PAGES: Partial<Record<AuditKind, ObjectPage>> = {
  Container: {
    to: '/catalog/containers/$containerId',
    param: 'containerId',
    isAllowed: canGetAll('Container'),
  },
  Invoice: { to: '/invoices/$invoiceId', param: 'invoiceId', isAllowed: canGetAll('Invoice') },
  InvoiceUser: { to: '/users/$userId', param: 'userId', isAllowed: canReadPeople },
  PaymentRequest: {
    to: '/payment-requests/$uuid',
    param: 'uuid',
    isAllowed: canOpenPaymentRequests,
  },
  PayoutRequest: {
    to: '/member-payouts/$payoutId',
    param: 'payoutId',
    isAllowed: canOpenMemberPayouts,
  },
  PointOfSale: { to: '/points-of-sale/$posId', param: 'posId', isAllowed: canOpenPointsOfSale },
  Product: {
    to: '/catalog/products/$productId',
    param: 'productId',
    isAllowed: canGetAll('Product'),
  },
  Role: {
    to: '/access-control/roles/$roleId',
    param: 'roleId',
    isAllowed: canOpenAccessControl,
  },
  SellerPayout: {
    to: '/seller-settlements/$settlementId',
    param: 'settlementId',
    isAllowed: canGetAll('SellerPayout'),
  },
  Transaction: {
    to: '/transactions-transfers/transactions/$transactionId',
    param: 'transactionId',
    isAllowed: canGetAll('Transaction'),
  },
  Transfer: {
    to: '/transactions-transfers/transfers/$transferId',
    param: 'transferId',
    isAllowed: canGetAll('Transfer'),
  },
  User: { to: '/users/$userId', param: 'userId', isAllowed: canReadPeople },
};

export function objectLink(
  { entityType, entityId }: Pick<AuditLogEntryResponse, 'entityType' | 'entityId'>,
  can: CanCheck,
): PageLink | undefined {
  const page = OBJECT_PAGES[entityType];
  const idShape = entityType === 'PaymentRequest' ? UUID : NUMBER;
  if (!page || entityId === undefined || !idShape.test(entityId) || !page.isAllowed(can)) {
    return undefined;
  }
  return { to: page.to, params: { [page.param]: entityId } };
}

export function shortEntityId(entityId: string): string {
  if (UUID.test(entityId)) return `${entityId.slice(0, 8)}…`;
  return NUMBER.test(entityId) ? `#${entityId}` : entityId;
}

type ActorFields = Pick<AuditLogEntryResponse, 'action' | 'actor' | 'apiKey' | 'systemActor'>;

export function isRemovedAccount({ actor, systemActor }: ActorFields): boolean {
  return actor === undefined && systemActor === undefined;
}

export function actorLink({ action, actor, apiKey }: ActorFields, can: CanCheck): PageLink | undefined {
  const mayBeTill = action.startsWith('terminal_payment.');
  if (!actor || apiKey || mayBeTill || !canReadPeople(can)) return undefined;
  return userLink(actor.id);
}
