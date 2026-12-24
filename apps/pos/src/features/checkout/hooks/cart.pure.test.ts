import { describe, expect, it } from 'vitest';
import {
  addCartLine,
  cartItemCount,
  cartTotalCents,
  decrementCartLine,
  type CartLine,
} from './cart.pure';

const beer: CartLine = {
  containerId: 1,
  containerRevision: 3,
  sellerId: 900,
  productId: 10,
  productRevision: 2,
  name: 'Blond',
  unitPriceInclVatCents: 150,
  count: 1,
};

const cola: CartLine = {
  containerId: 1,
  containerRevision: 3,
  sellerId: 900,
  productId: 11,
  productRevision: 1,
  name: 'Cola',
  unitPriceInclVatCents: 100,
  count: 2,
};

describe('POS cart.pure', () => {
  it('aggregates identical product revisions and computes integer cent totals', () => {
    const lines = addCartLine(addCartLine([cola], beer), { ...beer, count: 2 });
    expect(cartItemCount(lines)).toBe(5);
    expect(cartTotalCents(lines)).toBe(2 * 100 + 3 * 150);
  });

  it('removes lines when decremented to zero and keeps lines with remaining count', () => {
    expect(decrementCartLine([beer, cola], beer, 1)).toEqual([cola]);
    expect(decrementCartLine([beer, cola], cola, 1)).toEqual([beer, { ...cola, count: 1 }]);
  });

  it('ignores non-positive additions and decrements', () => {
    expect(addCartLine([cola], { ...beer, count: 0 })).toEqual([cola]);
    expect(addCartLine([cola], { ...beer, count: -2 })).toEqual([cola]);
    expect(decrementCartLine([cola], cola, 0)).toEqual([cola]);
    expect(decrementCartLine([cola], cola, -1)).toEqual([cola]);
  });
});
