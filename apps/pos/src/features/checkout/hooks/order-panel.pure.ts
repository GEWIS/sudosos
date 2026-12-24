export type OrderPanel = 'till-sales' | 'buyer-sales' | 'order';

export function panelOf(input: { hasProducts: boolean; buyerId: number | null }): OrderPanel {
  if (input.hasProducts) return 'order';
  return input.buyerId === null ? 'till-sales' : 'buyer-sales';
}
