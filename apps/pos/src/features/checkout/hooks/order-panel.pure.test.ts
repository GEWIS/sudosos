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
});
