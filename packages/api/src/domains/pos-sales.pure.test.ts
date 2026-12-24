import { describe, expect, it } from 'vitest';
import type {
  BaseTransactionResponse,
  TransactionResponse,
  UserSearchResponse,
} from '../generated/types.gen';
import {
  applySaleEvent,
  mergeLoadedSales,
  posSaleOf,
  saleEventForBuyer,
  withLatestSales,
  type PosSale,
  type SalesList,
} from './pos-sales.pure';

const EMPTY: SalesList = { sales: [], gone: {} };
const ELIAS = { id: 1, name: 'Elias de Wit' };
const MILA = { id: 2, name: 'Mila Bos' };
const ALICE = { id: 7, firstName: 'Alice', lastName: 'Kok' };

function sale(id: number, version = 1, input: Partial<PosSale> = {}): PosSale {
  return {
    id,
    version,
    createdAt: `2026-12-24T20:00:${String(id).padStart(2, '0')}.000Z`,
    buyer: ELIAS,
    cashier: { ...ALICE, name: 'Alice Kok' },
    totalCents: 330,
    products: [{ name: 'Cola Zero', amount: 3 }],
    ...input,
  };
}

const saved = (value: PosSale) => ({ type: 'saved' as const, sale: value });
const deleted = (id: number, version: number) => ({ type: 'deleted' as const, id, version });

function listOf(...sales: PosSale[]): SalesList {
  return sales.reduce((list, value) => applySaleEvent(list, saved(value)), EMPTY);
}

describe('posSaleOf', () => {
  const money = (amount: number) => ({ amount, precision: 2, currency: 'EUR' });
  const row = (name: string, amount: number) => ({ product: { name }, amount });
  const common = {
    id: 4,
    version: 2,
    createdAt: '2026-12-24T20:00:00.000Z',
    from: { id: 1, firstName: 'Elias', lastName: 'de Wit' },
    createdBy: ALICE,
    subTransactions: [
      { subTransactionRows: [row('Cola Zero', 3)] },
      { subTransactionRows: [row('Blond', 1), row('Cola Zero', 1)] },
    ],
  };
  const expected = {
    id: 4,
    version: 2,
    createdAt: '2026-12-24T20:00:00.000Z',
    buyer: ELIAS,
    cashier: { ...ALICE, name: 'Alice Kok' },
    totalCents: 535,
    products: [
      { name: 'Cola Zero', amount: 3 },
      { name: 'Blond', amount: 1 },
      { name: 'Cola Zero', amount: 1 },
    ],
  };

  it('reads a sale from an event and from a list alike', () => {
    const event = { ...common, totalPriceInclVat: money(535) } as unknown as TransactionResponse;
    const listed = { ...common, value: money(535) } as unknown as BaseTransactionResponse;
    expect(posSaleOf(event)).toEqual(expected);
    expect(posSaleOf(listed)).toEqual(expected);
  });

  it('has no cashier or products when the server sends none', () => {
    const listed = {
      ...common,
      createdBy: undefined,
      subTransactions: undefined,
      value: money(535),
    } as unknown as BaseTransactionResponse;
    expect(posSaleOf(listed)).toMatchObject({ cashier: null, products: [] });
  });
});

describe('applySaleEvent', () => {
  it('shows a sale that arrives twice once', () => {
    const once = listOf(sale(1));
    expect(applySaleEvent(once, saved(sale(1)))).toBe(once);
    expect(once.sales).toHaveLength(1);
  });

  it('replaces a sale by a newer version, never by an older one', () => {
    const corrected = sale(1, 2, { totalCents: 220 });
    expect(listOf(sale(1), corrected).sales).toEqual([corrected]);
    expect(listOf(corrected, sale(1)).sales).toEqual([corrected]);
  });

  it('removes a deleted sale and keeps the others', () => {
    expect(applySaleEvent(listOf(sale(1), sale(2)), deleted(1, 2)).sales).toEqual([sale(2)]);
  });

  it('keeps a deleted sale away when its create arrives late', () => {
    expect(applySaleEvent(applySaleEvent(EMPTY, deleted(1, 2)), saved(sale(1))).sales).toEqual([]);
  });

  it('ignores a removal that is older than the sale it knows', () => {
    const list = listOf(sale(1, 3));
    expect(applySaleEvent(list, deleted(1, 2))).toBe(list);
  });

  it('puts the newest on top, and equal times by id', () => {
    const at = { createdAt: '2026-12-24T21:00:00.000Z' };
    const list = listOf(sale(8, 1, at), sale(3), sale(9, 1, at), sale(5));
    expect(list.sales.map(({ id }) => id)).toEqual([9, 8, 5, 3]);
  });
});

describe('mergeLoadedSales', () => {
  it('does not undo a newer event with a slow list answer', () => {
    expect(mergeLoadedSales(listOf(sale(1, 3)), [sale(1, 2)]).sales).toEqual([sale(1, 3)]);
  });

  it('takes a newer version from the list', () => {
    expect(mergeLoadedSales(listOf(sale(1, 1)), [sale(1, 2)]).sales).toEqual([sale(1, 2)]);
  });

  it('keeps a sale that arrived during the request', () => {
    const merged = mergeLoadedSales(listOf(sale(2), sale(9)), [sale(3), sale(1)]);
    expect(merged.sales.map(({ id }) => id)).toEqual([9, 3, 2, 1]);
  });

  it('keeps a sale away that was deleted during the request', () => {
    const arrived = applySaleEvent(EMPTY, deleted(1, 2));
    expect(mergeLoadedSales(arrived, [sale(2), sale(1)]).sales).toEqual([sale(2)]);
  });
});

describe('saleEventForBuyer', () => {
  it('takes a sale away from a buyer when a correction gives it to someone else', () => {
    const moved = saved(sale(1, 2, { buyer: MILA }));
    const list = applySaleEvent(listOf(sale(1), sale(2)), saleEventForBuyer(moved, ELIAS.id));
    expect(list.sales).toEqual([sale(2)]);
    expect(applySaleEvent(list, saved(sale(1))).sales).toEqual([sale(2)]);
    expect(applySaleEvent(list, saved(sale(1, 3))).sales).toEqual([sale(2), sale(1, 3)]);
  });

  it('leaves other events as they are', () => {
    expect(saleEventForBuyer(saved(sale(1)), ELIAS.id)).toEqual(saved(sale(1)));
    expect(saleEventForBuyer(deleted(1, 2), ELIAS.id)).toEqual(deleted(1, 2));
  });
});

describe('withLatestSales', () => {
  function latest(value: PosSale): NonNullable<UserSearchResponse['latestTransaction']> {
    return {
      id: value.id,
      createdAt: value.createdAt,
      createdBy: ALICE,
      products: value.products,
      totalPriceInclVat: { amount: value.totalCents, precision: 2, currency: 'EUR' },
    };
  }

  function row(buyer: { id: number }, last?: PosSale): UserSearchResponse {
    return {
      id: buyer.id,
      firstName: 'X',
      lastName: 'Y',
      ofAge: true,
      acceptedToS: 'ACCEPTED',
      latestTransaction: last && latest(last),
    };
  }

  const shown = (rows: UserSearchResponse[], list: SalesList) =>
    withLatestSales(rows, list).map(({ id, latestTransaction }) => [
      id,
      latestTransaction?.id,
    ]);

  it('shows a newer sale without moving the row', () => {
    const rows = [row(MILA, sale(2, 1, { buyer: MILA })), row(ELIAS, sale(1))];
    const list = listOf(sale(2, 1, { buyer: MILA }), sale(1), sale(5));
    expect(withLatestSales(rows, list)).toEqual([rows[0], row(ELIAS, sale(5))]);
  });

  it('shows the corrected products of the same sale', () => {
    const corrected = sale(1, 2, { products: [{ name: 'Cola Zero', amount: 2 }], totalCents: 220 });
    expect(withLatestSales([row(ELIAS, sale(1))], listOf(corrected))).toEqual([
      row(ELIAS, corrected),
    ]);
  });

  it('goes back to the sale before a deleted one', () => {
    const list = applySaleEvent(listOf(sale(1), sale(3)), deleted(3, 2));
    expect(shown([row(ELIAS, sale(3))], list)).toEqual([[ELIAS.id, 1]]);
  });

  it('forgets a sale that was deleted while the till was not live', () => {
    const list = listOf(sale(1, 1, { buyer: MILA }), sale(5, 1, { buyer: MILA }));
    expect(shown([row(ELIAS, sale(3))], list)).toEqual([[ELIAS.id, undefined]]);
  });

  it('never shows an older sale when the newest one has no cashier', () => {
    const list = listOf(sale(1), sale(3, 1, { cashier: null }));
    expect(shown([row(ELIAS, sale(1))], list)).toEqual([[ELIAS.id, undefined]]);
  });

  it('moves a sale to its new buyer', () => {
    const list = listOf(sale(3, 2, { buyer: MILA }));
    expect(shown([row(ELIAS, sale(3)), row(MILA)], list)).toEqual([
      [ELIAS.id, undefined],
      [MILA.id, 3],
    ]);
  });

  it('keeps a sale that is older or newer than the list', () => {
    const list = listOf(sale(4, 1, { buyer: MILA }), sale(5, 1, { buyer: MILA }));
    expect(shown([row(ELIAS, sale(1))], list)).toEqual([[ELIAS.id, 1]]);
    expect(shown([row(ELIAS, sale(9))], list)).toEqual([[ELIAS.id, 9]]);
    expect(shown([row(ELIAS, sale(1))], EMPTY)).toEqual([[ELIAS.id, 1]]);
  });
});
