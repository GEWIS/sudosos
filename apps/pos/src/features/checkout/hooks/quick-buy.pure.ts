import type { PointOfSaleWithContainersResponse, QuickBuyResponse } from '@sudosos/api';
import { tileOf, type Tile } from './products.pure';

const SPOTS = [0, 1, 2, 3, 4, 5] as const;

export interface QuickBuyDock {
  isLoading: boolean;
  personal: boolean;
  tiles: readonly (Tile | null)[];
}

export function dockOf(
  pos: PointOfSaleWithContainersResponse,
  { quickBuy, failed }: { quickBuy: QuickBuyResponse | undefined; failed: boolean },
): QuickBuyDock {
  const tileAt = (spot: number): Tile | null => {
    const filled = quickBuy?.spots.find((each) => each.spot === spot);
    const container = pos.containers.find(({ id }) => id === filled?.containerId);
    const product = container?.products.find(({ id }) => id === filled?.productId);
    return container && product ? tileOf(container.id, product) : null;
  };
  return {
    isLoading: !quickBuy && !failed,
    personal: quickBuy?.personal ?? false,
    tiles: SPOTS.map(tileAt),
  };
}
