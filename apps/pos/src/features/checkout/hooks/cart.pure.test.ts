import { describe, expect, it } from 'vitest';
import {
  addCartLine,
  cartItemCount,
  cartTotalCents,
  decrementCartLine,
  hasAlcoholicItem,
  violatesDebtLimit,
  type CartLine,
} from './cart.pure';

const beer: CartLine = {
  containerId: 1,
  productId: 10,
  productRevision: 2,
  unitPriceInclVatCents: 150,
  alcoholPercentage: 5,
  count: 1,
};

const cola: CartLine = {
  containerId: 1,
  productId: 11,
  productRevision: 1,
  unitPriceInclVatCents: 100,
  alcoholPercentage: 0,
  count: 2,
};

describe('POS cart.pure', () => {
  it('aggregates identical product revisions and computes integer cent totals', () => {
    const lines = addCartLine(addCartLine([cola], beer), { ...beer, count: 2 });
    expect(cartItemCount(lines)).toBe(5);
    expect(cartTotalCents(lines)).toBe(2 * 100 + 3 * 150);
    expect(hasAlcoholicItem(lines)).toBe(true);
  });

  it('removes lines when decremented to zero', () => {
    const after = decrementCartLine([beer, cola], beer, 1);
    expect(after).toEqual([cola]);
    expect(hasAlcoholicItem(after)).toBe(false);
  });

  it('enforces buyer debt limits using integer cents', () => {
    expect(violatesDebtLimit([beer], 100, false)).toBe(true);
    expect(violatesDebtLimit([beer], 150, false)).toBe(false);
    expect(violatesDebtLimit([beer], 100, true)).toBe(false);
  });
});
