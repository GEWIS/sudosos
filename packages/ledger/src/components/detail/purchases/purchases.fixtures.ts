import type { TransactionResponse } from '@sudosos/api';
import { alex, money, purchase, transfer } from '../detail.fixtures';

type Line = [name: string, quantity: number, unitCents: number];

export function receipt(id: number, lines: readonly Line[], extra: Partial<TransactionResponse> = {}): TransactionResponse {
  const rows = lines.map(([name, quantity, unitCents], index) => ({
    id: index + 1,
    product: {
      id: index + 1,
      name,
      revision: 1,
      priceInclVat: money(unitCents),
      vat: { id: 1, percentage: 9, hidden: false },
    },
    amount: quantity,
    totalPriceInclVat: money(quantity * unitCents),
  }));
  const total = rows.reduce((sum, row) => sum + row.totalPriceInclVat.amount, 0);
  return {
    ...purchase,
    id,
    totalPriceInclVat: money(total),
    subTransactions: [{ ...purchase.subTransactions[0]!, totalPriceInclVat: money(total), subTransactionRows: rows }],
    ...extra,
  };
}

export const longReceiptLines: readonly Line[] = [
  ['Grolsch Premium Pilsner', 12, 150],
  ['Hertog Jan Weizener', 4, 220],
  ['Coca-Cola Zero', 3, 130],
  ['Spa Rood', 2, 120],
  ['Fristi', 1, 130],
  ['Chocomel', 2, 140],
  ['Tosti ham-kaas', 3, 250],
  ['Bitterballen (8 stuks)', 2, 450],
  ['Kaassoufflé', 1, 200],
  ['Frikandel speciaal', 1, 300],
  ['Nacho’s met kaassaus', 1, 400],
  ['Zak Lay’s Paprika', 4, 110],
  ['Snickers', 1, 120],
  ['Twix', 1, 120],
  ['Mars', 1, 120],
  ['Rode wijn (glas)', 2, 350],
  ['Witte wijn (glas)', 1, 350],
  ['Jägermeister shot', 6, 200],
];

export const longReceipt = receipt(60, longReceiptLines);

export const longDutchProducts = [
  'Aardbeien-slagroomtaart met extra grote stukken',
  'Paprikachipsmetgerooktezeezoutkruiden',
  'Chocolade-hazelnootpasta in een glazen pot',
] as const;

export const LONG_DUTCH_POINT_OF_SALE = 'Studentengezelligheidsverenigingsborrel';

export const longDutchNames = receipt(
  61,
  [
    [longDutchProducts[0], 1, 123456],
    [longDutchProducts[1], 12, 95],
    [longDutchProducts[2], 1, 5],
  ],
  { pointOfSale: { ...purchase.pointOfSale, name: LONG_DUTCH_POINT_OF_SALE } },
);

export const purchaseForYou: TransactionResponse = { ...purchase, id: 56, createdBy: alex };

export const purchasePaidByCard: TransactionResponse = { ...purchase, id: 57, paidByTerminal: true };

export const cardPayment = transfer(104, {
  description: 'Terminal Payment for transaction "57"',
  amount: money(850),
  amountInclVat: money(850),
  terminalPayment: { id: 4, transactionId: 57 },
});

export const unlinkedCardPayment = transfer(105, {
  description: 'Terminal Payment for transaction "12"',
  amount: money(850),
  amountInclVat: money(850),
  terminalPayment: { id: 5 },
});

export const cardPaymentForDeletedPurchase = transfer(106, {
  description: 'Terminal Payment for transaction "62"',
  amount: money(850),
  amountInclVat: money(850),
  terminalPayment: { id: 6, transactionId: 62 },
});
