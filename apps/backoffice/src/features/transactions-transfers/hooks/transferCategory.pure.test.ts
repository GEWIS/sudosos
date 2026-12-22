import type { TransferResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  canDeleteTransfer,
  isManualCreation,
  isManualDeletion,
  isManualTransfer,
  transferCategory,
  userDisplayName,
} from './transferCategory.pure';

function transfer(patch: Partial<TransferResponse> = {}): TransferResponse {
  return {
    id: 1,
    description: 'Test',
    amountInclVat: { amount: 500, currency: 'EUR', precision: 2 },
    from: { id: 1, firstName: 'Anna', lastName: 'A' },
    to: { id: 2, firstName: 'Bram', lastName: 'B' },
    ...patch,
  };
}

describe('transfer category', () => {
  it('maps every linked transfer to its category and prefers payment requests over deposits', () => {
    expect(transferCategory(transfer({ deposit: {} as never, paymentRequest: {} as never }))).toBe('paymentRequest');
    expect(transferCategory(transfer({ deposit: {} as never }))).toBe('deposit');
    expect(transferCategory(transfer({ payoutRequest: {} as never }))).toBe('payoutRequest');
    expect(transferCategory(transfer({ sellerPayout: {} as never }))).toBe('sellerPayout');
    expect(transferCategory(transfer({ invoice: {} as never }))).toBe('invoice');
    expect(transferCategory(transfer({ creditInvoice: {} as never }))).toBe('creditInvoice');
    expect(transferCategory(transfer({ fine: {} as never }))).toBe('fine');
    expect(transferCategory(transfer({ waivedFines: {} as never }))).toBe('waivedFines');
    expect(transferCategory(transfer({ writeOff: {} as never }))).toBe('writeOff');
    expect(transferCategory(transfer({ inactiveAdministrativeCost: {} as never }))).toBe('inactiveAdministrativeCost');
    expect(transferCategory(transfer({ terminalPayment: {} as never }))).toBe('terminalPayment');
  });

  it('classifies unlinked transfers as manual creation, deletion or between accounts', () => {
    expect(transferCategory(transfer({ from: undefined }))).toBe('manualCreation');
    expect(transferCategory(transfer({ to: undefined }))).toBe('manualDeletion');
    expect(transferCategory(transfer())).toBe('betweenAccounts');
    expect(isManualCreation(transfer({ from: undefined }))).toBe(true);
    expect(isManualDeletion(transfer({ to: undefined }))).toBe(true);
    expect(isManualTransfer(transfer())).toBe(true);
    expect(isManualTransfer(transfer({ fine: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ deposit: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ paymentRequest: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ payoutRequest: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ sellerPayout: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ invoice: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ creditInvoice: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ waivedFines: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ writeOff: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ inactiveAdministrativeCost: {} as never }))).toBe(false);
    expect(isManualTransfer(transfer({ terminalPayment: {} as never }))).toBe(false);
  });

  it('classifies reversals by direction and never as manual', () => {
    expect(transferCategory(transfer({ from: undefined, reversesId: 9 }))).toBe('reversalCreation');
    expect(transferCategory(transfer({ to: undefined, reversesId: 9 }))).toBe('reversalDeletion');
    expect(transferCategory(transfer({ reversesId: 9 }))).toBe('betweenAccounts');
    expect(isManualTransfer(transfer({ reversesId: 9 }))).toBe(false);
    expect(isManualTransfer(transfer({ reversesId: null }))).toBe(true);
  });

  it('allows delete only for manual transfers that are not reversed', () => {
    expect(canDeleteTransfer(transfer())).toBe(true);
    expect(canDeleteTransfer(transfer({ reversesId: null, reversedById: null }))).toBe(true);
    expect(canDeleteTransfer(transfer({ deposit: {} as never }))).toBe(false);
    expect(canDeleteTransfer(transfer({ reversesId: 9 }))).toBe(false);
    expect(canDeleteTransfer(transfer({ reversedById: 9 }))).toBe(false);
  });

  it('formats a user display name with a fallback', () => {
    expect(userDisplayName({ id: 1, firstName: 'Anna', lastName: 'Alpha' })).toBe('Anna Alpha');
    expect(userDisplayName({ id: 4, firstName: ' Anna ', lastName: ' ' })).toBe('Anna');
    expect(userDisplayName({ id: 2, firstName: '', lastName: '', nickname: 'Nick' })).toBe('Nick');
    expect(userDisplayName({ id: 3, firstName: '' })).toBe('#3');
    expect(userDisplayName(undefined)).toBe('');
  });
});
