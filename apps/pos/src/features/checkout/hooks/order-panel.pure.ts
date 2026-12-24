export type OrderPanel = 'till-sales' | 'buyer-sales' | 'order';

export function panelOf(input: {
  hasProducts: boolean;
  buyerId: number | null;
  hideBuyerHistory?: boolean;
}): OrderPanel {
  if (input.hasProducts || input.hideBuyerHistory) return 'order';
  return input.buyerId === null ? 'till-sales' : 'buyer-sales';
}
