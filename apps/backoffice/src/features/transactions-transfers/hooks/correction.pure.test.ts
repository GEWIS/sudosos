import { ApiError, type PointOfSaleWithContainersResponse, type TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  affectedTransactionUserIds,
  buildCorrectionRequest,
  correctionCatalogue,
  correctionLines,
  correctionRowKey,
  correctionTotalCents,
  hasInvoicedRows,
  initialQuantities,
  invoicedRowCount,
  isBuyerOneOfSellers,
  isNotFoundResponse,
  originalCorrectionLines,
  sellerIdsForQuantities,
  transactionMutationReason,
  transactionSellerIds,
  transactionTotalCents,
  unavailableQuantityKeys,
} from './correction.pure';

function transaction(): TransactionResponse {
  return {
    id: 9,
    version: 1,
    createdAt: '2026-12-21T11:00:00.000Z',
    from: { id: 1, firstName: 'Anna', lastName: 'Alpha' },
    createdBy: { id: 2, firstName: 'Eva', lastName: 'Enter' },
    pointOfSale: {
      id: 5,
      name: 'Bar',
      revision: 3,
      useAuthentication: false,
    },
    paidByTerminal: false,
    totalPriceInclVat: { amount: 280, currency: 'EUR', precision: 2 },
    subTransactions: [
      {
        id: 20,
        to: { id: 10, firstName: 'BAC', lastName: '' },
        container: { id: 30, revision: 4, name: 'Drinks', public: true },
        totalPriceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
        subTransactionRows: [
          {
            id: 40,
            product: {
              id: 50,
              revision: 2,
              name: 'Cola',
              priceInclVat: { amount: 100, currency: 'EUR', precision: 2 },
              vat: { id: 1, percentage: 9, hidden: false },
            },
            amount: 2,
            totalPriceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
            invoiceId: null,
          },
        ],
      },
      {
        id: 21,
        to: { id: 11, firstName: 'Cie', lastName: '' },
        container: { id: 31, revision: 1, name: 'Snacks', public: true },
        totalPriceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
        subTransactionRows: [
          {
            id: 41,
            product: {
              id: 51,
              revision: 1,
              name: 'Crisps',
              priceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
              vat: { id: 1, percentage: 9, hidden: false },
            },
            amount: 1,
            totalPriceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
            invoiceId: null,
          },
        ],
      },
    ],
  };
}

function revision(): PointOfSaleWithContainersResponse {
  return {
    id: 5,
    name: 'Bar',
    revision: 3,
    useAuthentication: false,
    owner: { id: 10, firstName: 'BAC', lastName: '' },
    user: { id: 99, firstName: 'Bar', lastName: 'Till' },
    cashierRoles: [],
    theme: null,
    themeOverride: null,
    openingCategories: { beforeAlcoholTimeId: null, fromAlcoholTimeId: null },
    containerCount: 1,
    containers: [
      {
        id: 31,
        revision: 1,
        name: 'Snacks',
        public: true,
        owner: { id: 11, firstName: 'Cie', lastName: '' },
        products: [
          {
            id: 51,
            revision: 1,
            name: 'Crisps',
            priceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
            vat: { id: 1, percentage: 9, hidden: false },
            owner: { id: 11, firstName: 'Cie', lastName: '' },
            category: { id: 1, name: 'Snacks' },
            priceExclVat: { amount: 73, currency: 'EUR', precision: 2 },
            image: null,
            alcoholPercentage: 0,
            preferred: false,
            priceList: false,
            featured: false,
          },
        ],
      },
      {
        id: 30,
        revision: 4,
        name: 'Drinks',
        public: true,
        owner: { id: 10, firstName: 'BAC', lastName: '' },
        products: [
          {
            id: 50,
            revision: 2,
            name: 'Cola',
            priceInclVat: { amount: 100, currency: 'EUR', precision: 2 },
            vat: { id: 1, percentage: 9, hidden: false },
            owner: { id: 10, firstName: 'BAC', lastName: '' },
            category: { id: 1, name: 'Soft' },
            priceExclVat: { amount: 92, currency: 'EUR', precision: 2 },
            image: null,
            alcoholPercentage: 0,
            preferred: false,
            priceList: false,
            featured: false,
          },
          {
            id: 52,
            revision: 1,
            name: 'Beer',
            priceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
            vat: { id: 2, percentage: 21, hidden: false },
            owner: { id: 10, firstName: 'BAC', lastName: '' },
            category: { id: 1, name: 'Beer' },
            priceExclVat: { amount: 165, currency: 'EUR', precision: 2 },
            image: null,
            alcoholPercentage: 5,
            preferred: false,
            priceList: false,
            featured: false,
          },
        ],
      },
    ],
  };
}

describe('transaction correction', () => {
  it('collects original lines, flags missing containers and products, and adds catalogue lines', () => {
    const missing = transaction();
    missing.subTransactions[1]!.container = { id: 999, revision: 1, name: 'Deleted', public: true };
    const currentRevision = revision();
    currentRevision.containers = currentRevision.containers.filter((container) => container.id !== 31);
    const lines = correctionLines(missing, currentRevision);
    expect(lines).toHaveLength(3);
    const cola = lines.find((line) => line.productName === 'Cola')!;
    expect(cola.available).toBe(true);
    expect(cola.originalAmount).toBe(2);
    expect(cola.containerOwnerId).toBe(10);
    const crisps = lines.find((line) => line.productName === 'Crisps')!;
    expect(crisps.available).toBe(false);
    expect(crisps.containerAvailable).toBe(false);
    const beer = lines.find((line) => line.productName === 'Beer')!;
    expect(beer.available).toBe(true);
    expect(beer.originalAmount).toBe(0);
    expect(unavailableQuantityKeys(lines, initialQuantities(missing))).toEqual([crisps.key]);
  });

  it('marks all rows unavailable when the loaded revision is missing', () => {
    expect(correctionLines(transaction(), undefined).every((line) => !line.available)).toBe(true);
    expect(originalCorrectionLines(transaction())).toHaveLength(2);
    expect(correctionCatalogue(revision())).toHaveLength(3);
  });

  it('builds a schema-only request with original revisions and exact totals', () => {
    const original = transaction();
    const lines = correctionLines(original, revision());
    const quantities = initialQuantities(original);
    const colaKey = correctionRowKey(30, 50, 2);
    const crispsKey = correctionRowKey(31, 51, 1);
    const beerKey = correctionRowKey(30, 52, 1);
    quantities[colaKey] = 1;
    quantities[crispsKey] = 1;
    quantities[beerKey] = 1;
    expect(correctionTotalCents(lines, quantities)).toBe(380);
    expect(sellerIdsForQuantities(lines, quantities)).toEqual([10, 11]);
    expect(isBuyerOneOfSellers(10, lines, quantities)).toBe(true);

    const result = buildCorrectionRequest(original, revision(), 1, quantities);
    expect(result).toEqual({
      ok: true,
      request: {
        from: 1,
        createdBy: 2,
        pointOfSale: { id: 5, revision: 3 },
        totalPriceInclVat: { amount: 380, currency: 'EUR', precision: 2 },
        subTransactions: [
          {
            to: 10,
            container: { id: 30, revision: 4 },
            totalPriceInclVat: { amount: 300, currency: 'EUR', precision: 2 },
            subTransactionRows: [
              {
                product: { id: 50, revision: 2 },
                amount: 1,
                totalPriceInclVat: { amount: 100, currency: 'EUR', precision: 2 },
              },
              {
                product: { id: 52, revision: 1 },
                amount: 1,
                totalPriceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
              },
            ],
          },
          {
            to: 11,
            container: { id: 31, revision: 1 },
            totalPriceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
            subTransactionRows: [
              {
                product: { id: 51, revision: 1 },
                amount: 1,
                totalPriceInclVat: { amount: 80, currency: 'EUR', precision: 2 },
              },
            ],
          },
        ],
      },
    });
  });

  it('refuses empty, unavailable and buyer-is-seller corrections', () => {
    const original = transaction();
    const lines = correctionLines(original, revision());
    expect(buildCorrectionRequest(original, revision(), 1, {})).toEqual({
      ok: false,
      reason: 'empty',
    });
    const unavailableRevision = revision();
    unavailableRevision.containers = unavailableRevision.containers.filter((container) => container.id !== 31);
    expect(buildCorrectionRequest(original, unavailableRevision, 1, initialQuantities(original))).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    const buyerSeller = initialQuantities(original);
    expect(buildCorrectionRequest(original, revision(), 10, buyerSeller)).toEqual({
      ok: false,
      reason: 'buyerIsSeller',
    });
    expect(lines.length).toBeGreaterThan(0);
  });

  it('collects affected accounts, invoiced rows and error reasons', () => {
    const original = transaction();
    const result = buildCorrectionRequest(original, revision(), 2, initialQuantities(original));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(affectedTransactionUserIds(original, result.request)).toEqual([1, 2, 10, 11]);
    }
    expect(transactionSellerIds(original)).toEqual([10, 11]);
    expect(hasInvoicedRows(original)).toBe(false);
    expect(invoicedRowCount(original)).toBe(0);
    original.subTransactions[0]!.subTransactionRows[0]!.invoiceId = 77;
    expect(hasInvoicedRows(original)).toBe(true);
    expect(invoicedRowCount(original)).toBe(1);

    expect(transactionMutationReason(new ApiError(409, '', { code: 'INSUFFICIENT_BALANCE' }))).toBe(
      'insufficientBalance',
    );
    expect(transactionMutationReason(new ApiError(409, '', { code: 'TRANSACTION_UPDATE_FAILED' }))).toBe(
      'settledRows',
    );
    expect(transactionMutationReason(new ApiError(409, '', { code: 'TERMINAL_PAID_TRANSACTION' }))).toBe(
      'terminalPaid',
    );
    expect(transactionMutationReason(new ApiError(400, '', { code: 'INVALID_TRANSACTION' }))).toBe(
      'invalidTransaction',
    );
    expect(transactionMutationReason(new Error('boom'))).toBe('generic');
    expect(isNotFoundResponse(new ApiError(403, ''))).toBe(true);
    expect(isNotFoundResponse(new ApiError(404, ''))).toBe(true);
    expect(isNotFoundResponse(new ApiError(500, ''))).toBe(false);
  });

  it('covers unavailable revisions, missing products, fallback names, and mutation error statuses', () => {
    const original = transaction();
    original.createdBy = undefined;
    const missingRevision = correctionLines(original, undefined);
    expect(missingRevision).toHaveLength(2);
    expect(missingRevision.every((line) => !line.available && !line.containerAvailable)).toBe(true);

    const changedRevision = revision();
    changedRevision.containers = changedRevision.containers.map((container) =>
      container.id === 30
        ? {
            ...container,
            name: '',
            owner: { id: 10, firstName: ' ', lastName: '', nickname: 'BAC' },
            products: container.products.filter((product) => product.id !== 50),
          }
        : container,
    );
    const lines = correctionLines(original, changedRevision);
    const cola = lines.find((line) => line.productId === 50)!;
    expect(cola.containerAvailable).toBe(true);
    expect(cola.available).toBe(false);
    expect(cola.containerName).toBe('Drinks');
    expect(cola.containerOwnerName).toBe('BAC');
    expect(cola.key).toBe(correctionRowKey(30, 50, 2));
    const unnamedRevision = revision();
    unnamedRevision.containers = unnamedRevision.containers.map((container) => ({
      ...container,
      owner: { id: 77, firstName: '', lastName: '' },
    }));
    expect(correctionLines(original, unnamedRevision).find((line) => line.productId === 50)?.containerOwnerName).toBe(
      '#77',
    );
    expect(unavailableQuantityKeys(lines, {})).toEqual([]);
    expect(sellerIdsForQuantities(lines, {})).toEqual([]);
    expect(unavailableQuantityKeys(lines, { [cola.key]: 1 })).toEqual([cola.key]);

    original.subTransactions[0]!.subTransactionRows.push({
      ...original.subTransactions[0]!.subTransactionRows[0]!,
      id: 42,
    });
    expect(initialQuantities(original)[correctionRowKey(30, 50, 2)]).toBe(4);
    (original.subTransactions[1]!.subTransactionRows[0] as { invoiceId?: number | null }).invoiceId = undefined;
    expect(hasInvoicedRows(original)).toBe(false);
    expect(transactionTotalCents(original)).toBe(280);
    const request = buildCorrectionRequest(original, revision(), 2, initialQuantities(original));
    expect(request.ok && request.request.createdBy).toBe(1);

    expect(transactionMutationReason(new ApiError(400, '', { code: 'VALIDATION_ERROR' }))).toBe('generic');
    expect(transactionMutationReason(new ApiError(403, ''))).toBe('forbidden');
    expect(transactionMutationReason(new ApiError(404, ''))).toBe('notFound');
    expect(transactionMutationReason(new ApiError(500, ''))).toBe('generic');
  });
});
