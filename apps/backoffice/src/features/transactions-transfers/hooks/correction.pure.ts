import {
  ApiError,
  type PointOfSaleWithContainersResponse,
  type TransactionRequest,
  type TransactionResponse,
} from '@sudosos/api';
import { apiErrorCode } from './transferForm.pure';

export interface CorrectionLine {
  key: string;
  containerId: number;
  containerRevision: number;
  containerName: string;
  containerOwnerId: number;
  containerOwnerName: string;
  containerAvailable: boolean;
  productId: number;
  productRevision: number;
  productName: string;
  priceInclVatCents: number;
  vatPercentage: number;
  invoiceId: number | null;
  originalAmount: number;
  available: boolean;
}

export type CorrectionFailureReason = 'empty' | 'unavailable' | 'buyerIsSeller';

export type CorrectionBuildResult =
  { ok: true; request: TransactionRequest } | { ok: false; reason: CorrectionFailureReason };

export function correctionRowKey(containerId: number, productId: number, productRevision: number): string {
  return `${containerId}:${productId}:${productRevision}`;
}

function userDisplayName(user: { id: number; firstName?: string; lastName?: string; nickname?: string }): string {
  const name = [user.firstName?.trim(), user.lastName?.trim()].filter(Boolean).join(' ');
  return name || user.nickname?.trim() || `#${user.id}`;
}

export function originalCorrectionLines(transaction: TransactionResponse): CorrectionLine[] {
  const lines: CorrectionLine[] = [];
  for (const sub of transaction.subTransactions) {
    for (const row of sub.subTransactionRows) {
      lines.push({
        key: correctionRowKey(sub.container.id, row.product.id, row.product.revision),
        containerId: sub.container.id,
        containerRevision: sub.container.revision,
        containerName: sub.container.name,
        containerOwnerId: sub.to.id,
        containerOwnerName: userDisplayName(sub.to),
        containerAvailable: true,
        productId: row.product.id,
        productRevision: row.product.revision,
        productName: row.product.name,
        priceInclVatCents: row.product.priceInclVat.amount,
        vatPercentage: row.product.vat.percentage,
        invoiceId: row.invoiceId,
        originalAmount: row.amount,
        available: true,
      });
    }
  }
  return lines;
}

export function correctionCatalogue(revision: PointOfSaleWithContainersResponse): CorrectionLine[] {
  const lines: CorrectionLine[] = [];
  for (const container of revision.containers) {
    for (const product of container.products) {
      lines.push({
        key: correctionRowKey(container.id, product.id, product.revision),
        containerId: container.id,
        containerRevision: container.revision,
        containerName: container.name,
        containerOwnerId: container.owner.id,
        containerOwnerName: userDisplayName(container.owner),
        containerAvailable: true,
        productId: product.id,
        productRevision: product.revision,
        productName: product.name,
        priceInclVatCents: product.priceInclVat.amount,
        vatPercentage: product.vat.percentage,
        invoiceId: null,
        originalAmount: 0,
        available: true,
      });
    }
  }
  return lines;
}

export function correctionLines(
  transaction: TransactionResponse,
  revision: PointOfSaleWithContainersResponse | undefined,
): CorrectionLine[] {
  const originals = originalCorrectionLines(transaction);
  if (!revision) return originals.map((line) => ({ ...line, available: false, containerAvailable: false }));
  const revisionContainers = new Map(
    revision.containers.map((container) => [`${container.id}:${container.revision}`, container]),
  );
  const withAvailability = originals.map((line) => {
    const container = revisionContainers.get(`${line.containerId}:${line.containerRevision}`);
    if (!container) return { ...line, available: false, containerAvailable: false };
    const product = container.products.find(
      (candidate) => candidate.id === line.productId && candidate.revision === line.productRevision,
    );
    return {
      ...line,
      available: Boolean(product),
      containerAvailable: true,
      containerName: container.name || line.containerName,
      containerOwnerId: container.owner.id,
      containerOwnerName: userDisplayName(container.owner),
    };
  });
  const existingKeys = new Set(withAvailability.map((line) => line.key));
  const added = correctionCatalogue(revision).filter((line) => !existingKeys.has(line.key));
  return [...withAvailability, ...added];
}

export function initialQuantities(transaction: TransactionResponse): Record<string, number> {
  const quantities: Record<string, number> = {};
  for (const sub of transaction.subTransactions) {
    for (const row of sub.subTransactionRows) {
      const key = correctionRowKey(sub.container.id, row.product.id, row.product.revision);
      quantities[key] = (quantities[key] ?? 0) + row.amount;
    }
  }
  return quantities;
}

export function correctionTotalCents(
  lines: readonly CorrectionLine[],
  quantities: Readonly<Record<string, number>>,
): number {
  let total = 0;
  for (const line of lines) {
    const quantity = quantities[line.key] ?? 0;
    if (quantity > 0) total += line.priceInclVatCents * quantity;
  }
  return total;
}

export function unavailableQuantityKeys(
  lines: readonly CorrectionLine[],
  quantities: Readonly<Record<string, number>>,
): string[] {
  return lines.filter((line) => !line.available && (quantities[line.key] ?? 0) > 0).map((line) => line.key);
}

export function sellerIdsForQuantities(
  lines: readonly CorrectionLine[],
  quantities: Readonly<Record<string, number>>,
): number[] {
  const ids = new Set<number>();
  for (const line of lines) {
    if ((quantities[line.key] ?? 0) > 0) ids.add(line.containerOwnerId);
  }
  return [...ids];
}

export function isBuyerOneOfSellers(
  buyerId: number,
  lines: readonly CorrectionLine[],
  quantities: Readonly<Record<string, number>>,
): boolean {
  return sellerIdsForQuantities(lines, quantities).includes(buyerId);
}

export function buildCorrectionRequest(
  original: TransactionResponse,
  revision: PointOfSaleWithContainersResponse,
  buyerId: number,
  quantities: Readonly<Record<string, number>>,
): CorrectionBuildResult {
  const lines = correctionLines(original, revision);
  const selected = lines.filter((line) => (quantities[line.key] ?? 0) > 0);
  if (selected.some((line) => !line.available)) return { ok: false, reason: 'unavailable' };
  if (selected.length === 0) return { ok: false, reason: 'empty' };
  if (selected.some((line) => line.containerOwnerId === buyerId)) {
    return { ok: false, reason: 'buyerIsSeller' };
  }

  const currency = original.totalPriceInclVat.currency;
  const precision = original.totalPriceInclVat.precision;
  const groups = new Map<
    string,
    {
      to: number;
      container: { id: number; revision: number };
      rows: TransactionRequest['subTransactions'][number]['subTransactionRows'];
      total: number;
    }
  >();

  for (const line of selected) {
    const groupKey = `${line.containerId}:${line.containerRevision}`;
    const amount = quantities[line.key] ?? 0;
    const rowTotal = line.priceInclVatCents * amount;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        to: line.containerOwnerId,
        container: { id: line.containerId, revision: line.containerRevision },
        rows: [],
        total: 0,
      };
      groups.set(groupKey, group);
    }
    group.rows.push({
      product: { id: line.productId, revision: line.productRevision },
      amount,
      totalPriceInclVat: { amount: rowTotal, currency, precision },
    });
    group.total += rowTotal;
  }

  const subTransactions = [...groups.values()].map((group) => ({
    to: group.to,
    container: group.container,
    totalPriceInclVat: { amount: group.total, currency, precision },
    subTransactionRows: group.rows,
  }));
  const totalCents = [...groups.values()].reduce((sum, group) => sum + group.total, 0);

  const request: TransactionRequest = {
    from: buyerId,
    createdBy: original.createdBy?.id ?? original.from.id,
    pointOfSale: {
      id: original.pointOfSale.id,
      revision: original.pointOfSale.revision,
    },
    totalPriceInclVat: { amount: totalCents, currency, precision },
    subTransactions,
  };
  return { ok: true, request };
}

export function affectedTransactionUserIds(original: TransactionResponse, request: TransactionRequest): number[] {
  const ids = new Set<number>([original.from.id, request.from]);
  for (const sub of original.subTransactions) ids.add(sub.to.id);
  for (const sub of request.subTransactions) ids.add(sub.to);
  return [...ids];
}

export function transactionMutationReason(error: unknown): string {
  const code = apiErrorCode(error);
  if (code === 'INSUFFICIENT_BALANCE') return 'insufficientBalance';
  if (code === 'TRANSACTION_UPDATE_FAILED') return 'settledRows';
  if (code === 'TERMINAL_PAID_TRANSACTION') return 'terminalPaid';
  if (code === 'INVALID_TRANSACTION') return 'invalidTransaction';
  if (code === 'VALIDATION_ERROR') return 'generic';
  if (error instanceof ApiError && error.status === 403) return 'forbidden';
  if (error instanceof ApiError && error.status === 404) return 'notFound';
  return 'generic';
}

export function isNotFoundResponse(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

export function hasInvoicedRows(transaction: TransactionResponse): boolean {
  return transaction.subTransactions.some((sub) =>
    sub.subTransactionRows.some((row) => row.invoiceId !== null && row.invoiceId !== undefined),
  );
}

export function invoicedRowCount(transaction: TransactionResponse): number {
  return transaction.subTransactions.reduce(
    (count, sub) =>
      count + sub.subTransactionRows.filter((row) => row.invoiceId !== null && row.invoiceId !== undefined).length,
    0,
  );
}

export function transactionSellerIds(transaction: TransactionResponse): number[] {
  return [...new Set(transaction.subTransactions.map((sub) => sub.to.id))];
}

export function transactionTotalCents(transaction: TransactionResponse): number {
  return transaction.totalPriceInclVat.amount;
}
