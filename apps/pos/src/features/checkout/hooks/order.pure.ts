import type { PointOfSaleWithContainersResponse } from '@sudosos/api';
import { addCartLine, type CartLine } from './cart.pure';

export interface Order {
  pointOfSale: PointOfSaleWithContainersResponse | null;
  lines: CartLine[];
}

function sells(
  pointOfSale: PointOfSaleWithContainersResponse,
  containerId: number,
  productId: number,
): boolean {
  return pointOfSale.containers.some(
    ({ id, products }) => id === containerId && products.some((product) => product.id === productId),
  );
}

export function addProduct(
  order: Order,
  current: PointOfSaleWithContainersResponse,
  containerId: number,
  productId: number,
): Order {
  const pointOfSale = order.lines.length > 0 && order.pointOfSale ? order.pointOfSale : current;
  const container = pointOfSale.containers.find(({ id }) => id === containerId);
  const product = container?.products.find(({ id }) => id === productId);
  if (!container || !product) return order;
  const lines = addCartLine(order.lines, {
    containerId,
    containerRevision: container.revision,
    sellerId: container.owner.id,
    productId,
    productRevision: product.revision,
    name: product.name,
    unitPriceInclVatCents: product.priceInclVat.amount,
    count: 1,
  });
  return { pointOfSale, lines };
}

export function removeGone(
  order: Order,
  current: PointOfSaleWithContainersResponse,
): { order: Order; removed: string[] } {
  const isLeft = (line: CartLine) => sells(current, line.containerId, line.productId);
  const pointOfSale = order.pointOfSale && {
    ...order.pointOfSale,
    containers: order.pointOfSale.containers.map((container) => ({
      ...container,
      products: container.products.filter(({ id }) => sells(current, container.id, id)),
    })),
  };
  return {
    order: { pointOfSale, lines: order.lines.filter(isLeft) },
    removed: order.lines.filter((line) => !isLeft(line)).map(({ name }) => name),
  };
}

export function leftToSpendCents(input: {
  balanceCents?: number;
  canGoIntoDebt?: boolean;
  orderCents: number;
}): number | null {
  const { balanceCents, canGoIntoDebt, orderCents } = input;
  if (balanceCents === undefined || canGoIntoDebt !== false) return null;
  return balanceCents - orderCents;
}
