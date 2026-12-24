import { describe, expect, it } from 'vitest';
import { panelOf } from './order-panel.pure';

describe('panelOf', () => {
  it.each([
    [false, null, 'till-sales'],
    [false, 5, 'buyer-sales'],
    [true, null, 'order'],
    [true, 5, 'order'],
  ] as const)('with products %s and buyer %s shows %s', (hasProducts, buyerId, panel) => {
    expect(panelOf({ hasProducts, buyerId })).toBe(panel);
  });

  it('shows the order panel when buyer history is hidden even with no products', () => {
    expect(panelOf({ hasProducts: false, buyerId: 5, hideBuyerHistory: true })).toBe('order');
    expect(panelOf({ hasProducts: false, buyerId: null, hideBuyerHistory: true })).toBe('order');
    expect(panelOf({ hasProducts: false, buyerId: 5, hideBuyerHistory: false })).toBe(
      'buyer-sales',
    );
  });
});
