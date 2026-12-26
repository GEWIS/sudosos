import type { CanCheck } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { actorLink, isRemovedAccount, objectLink, shortEntityId } from './entry.pure';
import { ALL_KINDS } from './kinds.pure';

const everything: CanCheck = () => true;
const only =
  (...resources: string[]): CanCheck =>
  (_action, _relation, resource) =>
    resources.includes(resource);
const JAN = { id: 7, firstName: 'Jan', lastName: 'Jansen' };
const UUID = '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f';

describe('objectLink', () => {
  it('links kinds with a page the viewer may open', () => {
    expect(objectLink({ entityType: 'Product', entityId: '12' }, only('Product'))).toEqual({
      to: '/catalog/products/$productId',
      params: { productId: '12' },
    });
    expect(objectLink({ entityType: 'Product', entityId: '12' }, only('AuditLog'))).toBeUndefined();
  });

  it('opens the account of billing details', () => {
    expect(objectLink({ entityType: 'InvoiceUser', entityId: '9' }, only('User'))).toEqual({
      to: '/users/$userId',
      params: { userId: '9' },
    });
  });

  it('gives no link to kinds without a page', () => {
    const linked = ALL_KINDS.filter((entityType) =>
      objectLink({ entityType, entityId: entityType === 'PaymentRequest' ? UUID : '1' }, everything),
    );
    expect([...linked].sort()).toEqual([
      'Container',
      'Invoice',
      'InvoiceUser',
      'PaymentRequest',
      'PayoutRequest',
      'PointOfSale',
      'Product',
      'Role',
      'SellerPayout',
      'Transaction',
      'Transfer',
      'User',
    ]);
  });

  it.each([undefined, '', '0', '../users'])('gives no link for the number %j', (entityId) => {
    expect(objectLink({ entityType: 'Product', entityId }, everything)).toBeUndefined();
    expect(objectLink({ entityType: 'PaymentRequest', entityId }, everything)).toBeUndefined();
  });
});

describe('the actor of an entry', () => {
  it('links people, for viewers who may read them', () => {
    const entry = { action: 'product.update', actor: JAN } as const;
    expect(actorLink(entry, only('User'))).toEqual({ to: '/users/$userId', params: { userId: '7' } });
    expect(actorLink(entry, only('AuditLog'))).toBeUndefined();
  });

  it('never links the actor of a terminal payment, which may be a till', () => {
    expect(actorLink({ action: 'terminal_payment.start', actor: JAN }, everything)).toBeUndefined();
  });

  it('never links an API key, which has no account page', () => {
    const entry = {
      action: 'product.update',
      actor: { id: 91, firstName: 'Webshop sync', lastName: '' },
      apiKey: { id: 91, name: 'Webshop sync' },
    } as const;
    expect(actorLink(entry, everything)).toBeUndefined();
    expect(isRemovedAccount(entry)).toBe(false);
  });

  it('tells a removed account from the system', () => {
    expect(isRemovedAccount({ action: 'product.update' })).toBe(true);
    expect(isRemovedAccount({ action: 'product.update', actor: JAN })).toBe(false);
    expect(isRemovedAccount({ action: 'user.update', systemActor: 'STRIPE' })).toBe(false);
  });
});

describe('shortEntityId', () => {
  it('shortens long ids and keeps keys as they are', () => {
    expect(shortEntityId('12')).toBe('#12');
    expect(shortEntityId(UUID)).toBe('3f2b8c1e…');
    expect(shortEntityId('maintenanceMode')).toBe('maintenanceMode');
  });
});
