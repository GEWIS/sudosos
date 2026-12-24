import type { PointOfSaleAssociateUsersResponse, TillPerson } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { mayOpenTill } from './may-open-till.pure';

const named = (id: number) => ({ id, firstName: 'Test', lastName: 'Person' });

const associates: PointOfSaleAssociateUsersResponse = {
  owner: named(1),
  ownerMembers: [{ ...named(2), index: 0 }],
  cashiers: [named(3)],
};

function permission(action: string, resource: string, attribute: string) {
  return { action, relation: 'all', resource, attributes: [attribute] };
}

function person(id: number, permissions: TillPerson['permissions'] = []): TillPerson {
  return { user: { id }, organs: [], permissions } as unknown as TillPerson;
}

describe('who may open a staffed till', () => {
  it.each([
    ['the owner', person(1)],
    ['a member of the owner', person(2)],
    ['a cashier', person(3)],
    ['a till admin', person(4, [permission('authenticate', 'User', 'pointOfSale')])],
  ])('lets %s in', (_, who) => {
    expect(mayOpenTill(who, associates)).toBe(true);
  });

  it.each([
    ['a stranger', person(4)],
    ['an authorized buyer', person(4, [permission('create', 'Transaction', '*')])],
  ])('keeps %s out', (_, who) => {
    expect(mayOpenTill(who, associates)).toBe(false);
  });
});
