import type { TransactionRequest } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { container, euros, pointOfSale, product } from '../checkout.fixtures';
import { addProduct, type Order } from './order.pure';
import { attemptFor, saleRequestOf } from './sale-request.pure';

const ELIAS = 5;
const ALICE = 6;
const till = pointOfSale(
  [
    container(1, 900, [product(10, 'Cola', 110, { revision: 3 }), product(12, 'Water', 50)], 4),
    container(2, 800, [product(11, 'Apple Juice', 155)], 2),
  ],
  9,
);

function orderOf(...taps: [containerId: number, productId: number][]): Order {
  return taps.reduce<Order>((order, [from, id]) => addProduct(order, till, from, id), {
    pointOfSale: null,
    lines: [],
  });
}

const order = orderOf([1, 10], [2, 11], [1, 10], [1, 10]);
const request = saleRequestOf(order, ELIAS, ALICE);

describe('saleRequestOf', () => {
  it('pays each container to its owner and adds up to €4.85', () => {
    expect(request).toEqual({
      from: ELIAS,
      createdBy: ALICE,
      pointOfSale: { id: 7, revision: 9 },
      totalPriceInclVat: euros(485),
      subTransactions: [
        {
          to: 900,
          container: { id: 1, revision: 4 },
          totalPriceInclVat: euros(330),
          subTransactionRows: [
            { product: { id: 10, revision: 3 }, amount: 3, totalPriceInclVat: euros(330) },
          ],
        },
        {
          to: 800,
          container: { id: 2, revision: 2 },
          totalPriceInclVat: euros(155),
          subTransactionRows: [
            { product: { id: 11, revision: 1 }, amount: 1, totalPriceInclVat: euros(155) },
          ],
        },
      ],
    });
  });

  it('puts the products of one container in one sub-transaction', () => {
    const { subTransactions } = saleRequestOf(orderOf([1, 10], [2, 11], [1, 12]), ELIAS, ALICE);
    expect(subTransactions.map((sub) => sub.subTransactionRows.length)).toEqual([2, 1]);
    expect(subTransactions[0]?.totalPriceInclVat).toEqual(euros(160));
  });

  it('refuses to make a request without products', () => {
    expect(() => saleRequestOf({ pointOfSale: null, lines: [] }, ELIAS, ALICE)).toThrow();
    expect(() => saleRequestOf({ pointOfSale: till, lines: [] }, ELIAS, ALICE)).toThrow();
  });
});

describe('attemptFor', () => {
  const first = attemptFor(null, request, 'key-1');

  it('gives a first request the new key', () => {
    expect(first).toEqual({ key: 'key-1', request });
  });

  it('keeps the attempt for the same request', () => {
    expect(attemptFor(first, saleRequestOf(order, ELIAS, ALICE), 'key-2')).toBe(first);
  });

  it('keeps the attempt when only the order of the lines differs, as the server does', () => {
    const lines = orderOf([1, 12], [2, 11], [1, 10]);
    const sameLines = orderOf([1, 10], [2, 11], [1, 12]);
    const swapped = orderOf([2, 11], [1, 10], [1, 12]);
    const attempt = attemptFor(null, saleRequestOf(lines, ELIAS, ALICE), 'key-1');
    expect(attemptFor(attempt, saleRequestOf(sameLines, ELIAS, ALICE), 'key-2')).toBe(attempt);
    expect(attemptFor(attempt, saleRequestOf(swapped, ELIAS, ALICE), 'key-2')).toBe(attempt);
  });

  const [cola, juice] = request.subTransactions;
  if (!cola || !juice) throw new Error('The order has two containers');
  const [row] = cola.subTransactionRows;
  if (!row) throw new Error('The container has a product');

  function withCola(change: Partial<typeof cola>): TransactionRequest {
    return { ...request, subTransactions: [{ ...cola!, ...change }, juice!] };
  }

  function withRow(change: Partial<typeof row>): TransactionRequest {
    return withCola({ subTransactionRows: [{ ...row!, ...change }] });
  }

  it.each<[string, TransactionRequest]>([
    ['another buyer', { ...request, from: 50 }],
    ['another cashier', { ...request, createdBy: 60 }],
    ['another point of sale', { ...request, pointOfSale: { id: 8, revision: 9 } }],
    ['another revision of the point of sale', { ...request, pointOfSale: { id: 7, revision: 10 } }],
    ['another total', { ...request, totalPriceInclVat: euros(486) }],
    ['a container less', { ...request, subTransactions: [cola] }],
    ['another seller', withCola({ to: 901 })],
    ['another container', withCola({ container: { id: 3, revision: 4 } })],
    ['another revision of a container', withCola({ container: { id: 1, revision: 5 } })],
    ['another total of a container', withCola({ totalPriceInclVat: euros(331) })],
    ['another product', withRow({ product: { id: 12, revision: 3 } })],
    ['another revision of a product', withRow({ product: { id: 10, revision: 4 } })],
    ['another amount', withRow({ amount: 4 })],
    ['another price', withRow({ totalPriceInclVat: euros(331) })],
  ])('gives %s the new key', (_, changed) => {
    expect(attemptFor(first, changed, 'key-2')).toEqual({ key: 'key-2', request: changed });
  });
});
