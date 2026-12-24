import type { DineroObject, SaleAttempt, TransactionRequest } from '@sudosos/api';
import { cartTotalCents, type CartLine } from './cart.pure';
import type { Order } from './order.pure';

function euros(amountCents: number): DineroObject {
  return { amount: amountCents, precision: 2, currency: 'EUR' };
}

function subTransactionOf(
  container: CartLine,
  lines: readonly CartLine[],
): TransactionRequest['subTransactions'][number] {
  return {
    to: container.sellerId,
    container: { id: container.containerId, revision: container.containerRevision },
    totalPriceInclVat: euros(cartTotalCents(lines)),
    subTransactionRows: lines.map((line) => ({
      product: { id: line.productId, revision: line.productRevision },
      amount: line.count,
      totalPriceInclVat: euros(cartTotalCents([line])),
    })),
  };
}

export function saleRequestOf(
  { pointOfSale, lines }: Order,
  buyerId: number,
  cashierId: number,
): TransactionRequest {
  if (!pointOfSale || lines.length === 0) throw new Error('An order without products has no sale');
  const containers = lines.filter(
    ({ containerId }, index) =>
      lines.findIndex((line) => line.containerId === containerId) === index,
  );
  return {
    from: buyerId,
    createdBy: cashierId,
    pointOfSale: { id: pointOfSale.id, revision: pointOfSale.revision },
    totalPriceInclVat: euros(cartTotalCents(lines)),
    subTransactions: containers.map((container) =>
      subTransactionOf(
        container,
        lines.filter(({ containerId }) => containerId === container.containerId),
      ),
    ),
  };
}

function moneyParts({ amount, currency, precision }: DineroObject) {
  return [amount, currency, precision];
}

function fingerprintOf(request: TransactionRequest): string {
  const subTransactions = request.subTransactions.map((sub) =>
    JSON.stringify([
      sub.to,
      sub.container.id,
      sub.container.revision,
      sub.subTransactionRows
        .map((row) =>
          JSON.stringify([
            row.product.id,
            row.product.revision,
            row.amount,
            moneyParts(row.totalPriceInclVat),
          ]),
        )
        .sort(),
      moneyParts(sub.totalPriceInclVat),
    ]),
  );
  return JSON.stringify([
    request.from,
    request.createdBy,
    request.pointOfSale.id,
    request.pointOfSale.revision,
    subTransactions.sort(),
    moneyParts(request.totalPriceInclVat),
  ]);
}

export function attemptFor(
  previous: SaleAttempt | null,
  request: TransactionRequest,
  newKey: string,
): SaleAttempt {
  if (previous && fingerprintOf(previous.request) === fingerprintOf(request)) return previous;
  return { key: newKey, request };
}
