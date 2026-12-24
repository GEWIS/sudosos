import type { PointOfSaleAssociateUsersResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { cashierPlaces, slotBox } from './cashier-slots.pure';

const owner = { id: 900, firstName: 'Borrelcommissie', lastName: '' };
const alice = { id: 1, firstName: 'Alice', lastName: 'Jansen' };
const bob = { id: 2, firstName: 'Bob', lastName: 'de Vries' };

function places(associates: Partial<PointOfSaleAssociateUsersResponse>) {
  return cashierPlaces({ owner, ownerMembers: [], cashiers: [], ...associates });
}

describe('cashierPlaces', () => {
  it('shows a member who is also a cashier once, at the member place', () => {
    expect(places({ ownerMembers: [{ ...alice, index: 3 }], cashiers: [alice] })).toEqual([
      { id: 1, name: 'Alice Jansen', firstName: 'Alice', lastName: 'Jansen', nickname: undefined, slot: 3 },
    ]);
  });

  it('leaves out the owner, also when it holds a cashier role', () => {
    expect(places({ cashiers: [owner, bob] })).toEqual([
      { id: 2, name: 'Bob de Vries', firstName: 'Bob', lastName: 'de Vries', nickname: undefined, slot: null },
    ]);
  });

  it('preserves non-empty nicknames and drops empty ones', () => {
    const nicked = { ...alice, nickname: 'Al', index: 0 };
    const blank = { ...bob, nickname: '' };
    expect(places({ ownerMembers: [nicked], cashiers: [blank] })).toEqual([
      { id: 1, name: 'Alice Jansen', firstName: 'Alice', lastName: 'Jansen', nickname: 'Al', slot: 0 },
      { id: 2, name: 'Bob de Vries', firstName: 'Bob', lastName: 'de Vries', nickname: undefined, slot: null },
    ]);
  });

  it('keeps empty slots empty, also slot 0', () => {
    const members = [
      { ...bob, index: 4 },
      { ...alice, index: 1 },
    ];
    expect(places({ ownerMembers: members }).map(({ id, slot }) => [id, slot])).toEqual([
      [1, 1],
      [2, 4],
    ]);
  });

  it('puts cashiers without a slot after the members, by name and id', () => {
    const cashiers = [
      { id: 11, firstName: 'Zoë', lastName: 'Bos' },
      { id: 12, firstName: 'Émile', lastName: 'Bos' },
      { id: 15, firstName: 'Frank', lastName: 'Bos' },
      { id: 13, firstName: 'Frank', lastName: 'Bos' },
    ];
    expect(places({ ownerMembers: [{ ...bob, index: 0 }], cashiers })).toEqual([
      { id: 2, name: 'Bob de Vries', firstName: 'Bob', lastName: 'de Vries', nickname: undefined, slot: 0 },
      { id: 12, name: 'Émile Bos', firstName: 'Émile', lastName: 'Bos', nickname: undefined, slot: null },
      { id: 13, name: 'Frank Bos', firstName: 'Frank', lastName: 'Bos', nickname: undefined, slot: null },
      { id: 15, name: 'Frank Bos', firstName: 'Frank', lastName: 'Bos', nickname: undefined, slot: null },
      { id: 11, name: 'Zoë Bos', firstName: 'Zoë', lastName: 'Bos', nickname: undefined, slot: null },
    ]);
  });
});

describe('slotBox', () => {
  it.each([
    [0, 67, 147],
    [4, 340.5, 243],
    [16, 340.5, 627],
  ])('puts index %i at %d, %d', (index, x, y) => {
    expect(slotBox(index)).toEqual({ x, y });
  });
});
