import { describe, expect, it } from 'vitest';
import { container, pointOfSale, product } from '../checkout.fixtures';
import { dockOf } from './quick-buy.pure';

const till = pointOfSale([
  container(1, 900, [product(10, 'Cola', 110), product(11, 'Blond', 225, { image: 'blond.png' })]),
  container(2, 900, [product(10, 'Cola', 110)]),
]);
const spot = (at: number, containerId: number, productId: number) => ({ spot: at, containerId, productId });
const namesOf = (dock: ReturnType<typeof dockOf>) => dock.tiles.map((tile) => tile?.name ?? null);

describe('dockOf', () => {
  it('puts every product in its own spot and leaves a gap for a spot that is missing', () => {
    const quickBuy = { personal: true, spots: [spot(1, 1, 11), spot(4, 2, 10)] };
    const dock = dockOf(till, { quickBuy, failed: false });
    expect(dock).toMatchObject({ isLoading: false, personal: true });
    expect(namesOf(dock)).toEqual([null, 'Blond', null, null, 'Cola', null]);
    expect(dock.tiles[4]).toMatchObject({ containerId: 2, productId: 10, priceCents: 110 });
  });

  it('leaves a spot empty when the point of sale no longer has the product or its container', () => {
    const quickBuy = { personal: true, spots: [spot(0, 1, 99), spot(1, 9, 10), spot(2, 1, 10)] };
    expect(namesOf(dockOf(till, { quickBuy, failed: false }))).toEqual([
      null,
      null,
      'Cola',
      null,
      null,
      null,
    ]);
  });

  it('has six empty spots while it loads and after it failed', () => {
    const empty = [null, null, null, null, null, null];
    const loading = dockOf(till, { quickBuy: undefined, failed: false });
    const failed = dockOf(till, { quickBuy: undefined, failed: true });
    expect(loading).toEqual({ isLoading: true, personal: false, tiles: empty });
    expect(failed).toEqual({ isLoading: false, personal: false, tiles: empty });
  });
});
