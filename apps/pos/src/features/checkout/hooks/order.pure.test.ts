import { describe, expect, it } from 'vitest';
import { container, pointOfSale, product } from '../checkout.fixtures';
import { addProduct, leftToSpendCents, removeGone, type Order } from './order.pure';

const EMPTY: Order = { pointOfSale: null, lines: [] };
const cola = product(10, 'Cola', 110);
const juice = product(11, 'Apple Juice', 155);
const till = pointOfSale([container(1, 900, [cola, juice], 4), container(2, 800, [cola])]);
const dearerTill = pointOfSale(
  [container(1, 900, [product(10, 'Cola', 130, { revision: 2 }), juice], 5)],
  2,
);

describe('addProduct', () => {
  it('starts an order on the current revision', () => {
    const order = addProduct(EMPTY, till, 1, 10);
    expect(order.pointOfSale).toBe(till);
    expect(order.lines).toEqual([
      {
        containerId: 1,
        containerRevision: 4,
        sellerId: 900,
        productId: 10,
        productRevision: 1,
        name: 'Cola',
        unitPriceInclVatCents: 110,
        count: 1,
      },
    ]);
  });

  it('counts every tap on the same product on one line', () => {
    const order = [1, 2, 3].reduce((soFar) => addProduct(soFar, till, 1, 10), EMPTY);
    expect(order.lines.map(({ count }) => count)).toEqual([3]);
  });

  it('keeps the same product from two containers on two lines', () => {
    const order = addProduct(addProduct(EMPTY, till, 1, 10), till, 2, 10);
    expect(order.lines.map(({ containerId, sellerId, count }) => [containerId, sellerId, count]))
      .toEqual([
        [1, 900, 1],
        [2, 800, 1],
      ]);
  });

  it('keeps the old prices while the order has products', () => {
    const order = addProduct(addProduct(EMPTY, till, 1, 10), dearerTill, 1, 10);
    expect(order.pointOfSale).toBe(till);
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0]).toMatchObject({ unitPriceInclVatCents: 110, productRevision: 1, count: 2 });
  });

  it('takes the new prices once the order is empty again', () => {
    const order = addProduct({ pointOfSale: till, lines: [] }, dearerTill, 1, 10);
    expect(order.pointOfSale).toBe(dearerTill);
    expect(order.lines[0]).toMatchObject({ unitPriceInclVatCents: 130, productRevision: 2 });
  });

  it('changes nothing for a product the till does not sell', () => {
    expect(addProduct(EMPTY, till, 1, 99)).toBe(EMPTY);
    expect(addProduct(EMPTY, till, 99, 10)).toBe(EMPTY);
  });
});

describe('removeGone', () => {
  const full = [
    [1, 10],
    [1, 11],
    [2, 10],
  ].reduce((order, [from = 0, id = 0]) => addProduct(order, till, from, id), EMPTY);

  it('takes out the lines of a removed product or container and names them', () => {
    const { order, removed } = removeGone(full, pointOfSale([container(1, 900, [cola], 5)], 2));
    expect(removed).toEqual(['Apple Juice', 'Cola']);
    expect(order.lines).toEqual([full.lines[0]]);
  });

  it('keeps the old prices and revisions of what is left', () => {
    const { order, removed } = removeGone(addProduct(EMPTY, till, 1, 10), dearerTill);
    expect(removed).toEqual([]);
    expect(order.lines[0]).toMatchObject({ unitPriceInclVatCents: 110, containerRevision: 4 });
    expect(order.pointOfSale?.revision).toBe(1);
  });

  it('no longer offers what is gone in the running order', () => {
    const { order } = removeGone(full, pointOfSale([container(1, 900, [cola], 5)], 2));
    expect(addProduct(order, till, 1, 11)).toBe(order);
    expect(addProduct(order, till, 2, 10)).toBe(order);
    expect(addProduct(order, till, 1, 10).lines[0]?.count).toBe(2);
  });
});

describe('leftToSpendCents', () => {
  it('is the balance minus the order for someone who may not go into debt', () => {
    expect(leftToSpendCents({ balanceCents: 260, canGoIntoDebt: false, orderCents: 220 })).toBe(40);
  });

  it('is negative when the order costs more than the balance', () => {
    expect(leftToSpendCents({ balanceCents: 260, canGoIntoDebt: false, orderCents: 440 })).toBe(-180);
  });

  it('has no limit for someone who may go into debt, or while something is unknown', () => {
    expect(leftToSpendCents({ balanceCents: 260, canGoIntoDebt: true, orderCents: 220 })).toBeNull();
    expect(leftToSpendCents({ canGoIntoDebt: false, orderCents: 220 })).toBeNull();
    expect(leftToSpendCents({ balanceCents: 260, orderCents: 220 })).toBeNull();
  });
});
