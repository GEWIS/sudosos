import type { TransferResponse } from '@sudosos/api';

export type TransferCategoryKey =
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
  | 'reversalDeletion'
  | 'betweenAccounts';

export function transferCategory(transfer: TransferResponse): TransferCategoryKey {
  if (transfer.paymentRequest) return 'paymentRequest';
  if (transfer.deposit) return 'deposit';
  if (transfer.payoutRequest) return 'payoutRequest';
  if (transfer.sellerPayout) return 'sellerPayout';
  if (transfer.invoice) return 'invoice';
  if (transfer.creditInvoice) return 'creditInvoice';
  if (transfer.fine) return 'fine';
  if (transfer.waivedFines) return 'waivedFines';
  if (transfer.writeOff) return 'writeOff';
  if (transfer.inactiveAdministrativeCost) return 'inactiveAdministrativeCost';
  if (transfer.terminalPayment) return 'terminalPayment';
  const reversal = isReversal(transfer);
  if (!transfer.from) return reversal ? 'reversalCreation' : 'manualCreation';
  if (!transfer.to) return reversal ? 'reversalDeletion' : 'manualDeletion';
  return 'betweenAccounts';
}

export function isReversal(transfer: TransferResponse): boolean {
  return transfer.reversesId != null;
}

export function isManualTransfer(transfer: TransferResponse): boolean {
  return !(
    isReversal(transfer) ||
    transfer.paymentRequest ||
    transfer.deposit ||
    transfer.payoutRequest ||
    transfer.sellerPayout ||
    transfer.invoice ||
    transfer.creditInvoice ||
    transfer.fine ||
    transfer.waivedFines ||
    transfer.writeOff ||
    transfer.inactiveAdministrativeCost ||
    transfer.terminalPayment
  );
}

export function isManualCreation(transfer: TransferResponse): boolean {
  return isManualTransfer(transfer) && !transfer.from;
}

export function isManualDeletion(transfer: TransferResponse): boolean {
  return isManualTransfer(transfer) && Boolean(transfer.from) && !transfer.to;
}

export function canDeleteTransfer(transfer: TransferResponse): boolean {
  return isManualTransfer(transfer) && transfer.reversedById == null;
}

export function userDisplayName(
  user: { id: number; firstName?: string; lastName?: string; nickname?: string } | undefined,
): string {
  if (!user) return '';
  const parts = [user.firstName?.trim(), user.lastName?.trim()].filter(Boolean);
  return parts.join(' ') || user.nickname?.trim() || `#${user.id}`;
}
