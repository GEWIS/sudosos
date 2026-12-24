import type { TransferSummaryResponse } from './generated/types.gen';

export interface TransferCategoryDefinition {
  category:
    | 'deposit'
    | 'payoutRequest'
    | 'sellerPayout'
    | 'invoice'
    | 'creditInvoice'
    | 'fine'
    | 'waivedFines'
    | 'writeOff'
    | 'inactiveAdministrativeCost'
    | 'terminalPayment'
    | 'paymentRequest'
    | 'manualCreation'
    | 'manualDeletion'
    | 'reversalCreation'
    | 'reversalDeletion';
  summaryKey: Exclude<keyof TransferSummaryResponse, 'total'>;
}

export type TransferCategory = TransferCategoryDefinition['category'];

export const CREDITED_TRANSFER_CATEGORIES: readonly TransferCategoryDefinition[] = [
  { category: 'deposit', summaryKey: 'deposits' },
  { category: 'invoice', summaryKey: 'invoices' },
  { category: 'paymentRequest', summaryKey: 'paymentRequests' },
  { category: 'terminalPayment', summaryKey: 'terminalPayments' },
  { category: 'waivedFines', summaryKey: 'waivedFines' },
  { category: 'writeOff', summaryKey: 'writeOffs' },
  { category: 'manualCreation', summaryKey: 'manualCreations' },
  { category: 'reversalCreation', summaryKey: 'reversalCreations' },
];

export const DEBITED_TRANSFER_CATEGORIES: readonly TransferCategoryDefinition[] = [
  { category: 'payoutRequest', summaryKey: 'payoutRequests' },
  { category: 'sellerPayout', summaryKey: 'sellerPayouts' },
  { category: 'creditInvoice', summaryKey: 'creditInvoices' },
  { category: 'fine', summaryKey: 'fines' },
  { category: 'inactiveAdministrativeCost', summaryKey: 'inactiveAdministrativeCosts' },
  { category: 'manualDeletion', summaryKey: 'manualDeletions' },
  { category: 'reversalDeletion', summaryKey: 'reversalDeletions' },
];
