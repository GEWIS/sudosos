import type { InvoiceEntryResponse, TransactionResponse } from '@sudosos/api';

export interface VatLine {
  priceInclVatCents: number;
  quantity: number;
  vatPercentage: number;
}

export interface VatBand {
  rate: number;
  exclCents: number;
  vatCents: number;
  inclCents: number;
}

export interface VatTotals {
  bands: VatBand[];
  exclCents: number;
  vatCents: number;
  inclCents: number;
}

export function vatTotals(lines: readonly VatLine[]): VatTotals {
  const bands = new Map<number, VatBand>();
  for (const { priceInclVatCents, quantity, vatPercentage } of lines) {
    const band = bands.get(vatPercentage) ?? {
      rate: vatPercentage,
      exclCents: 0,
      vatCents: 0,
      inclCents: 0,
    };
    const exclCents = Math.round(priceInclVatCents / (1 + vatPercentage / 100)) * quantity;
    const inclCents = priceInclVatCents * quantity;
    band.exclCents += exclCents;
    band.vatCents += inclCents - exclCents;
    band.inclCents += inclCents;
    bands.set(vatPercentage, band);
  }

  const sorted = [...bands.values()].sort((a, b) => a.rate - b.rate);
  const sum = (key: 'exclCents' | 'vatCents' | 'inclCents') =>
    sorted.reduce((total, band) => total + band[key], 0);
  return {
    bands: sorted,
    exclCents: sum('exclCents'),
    vatCents: sum('vatCents'),
    inclCents: sum('inclCents'),
  };
}

export function linesFromEntries(entries: readonly InvoiceEntryResponse[]): VatLine[] {
  return entries.map((entry) => ({
    priceInclVatCents: entry.priceInclVat.amount,
    quantity: entry.amount,
    vatPercentage: entry.vatPercentage,
  }));
}

export function linesFromTransactions(transactions: readonly TransactionResponse[]): VatLine[] {
  return transactions.flatMap((transaction) =>
    transaction.subTransactions.flatMap((subTransaction) =>
      subTransaction.subTransactionRows.map((row) => ({
        priceInclVatCents: row.product.priceInclVat.amount,
        quantity: row.amount,
        vatPercentage: row.product.vat.percentage,
      })),
    ),
  );
}
