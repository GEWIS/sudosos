import type { TransferResponse } from '@sudosos/api';
import { ACCOUNT_ID, alex, me, money, transfer } from '../detail.fixtures';

export const INVOICE_TRANSFER_ID = 106;

export const longInvoiceDescription =
  'Drinks and snacks for the Lustrum symposium afterparty on 12 March, including the extra crates ordered by the organising committee and the borrel for the speakers';

export const invoice = (state: 'SENT' | 'DELETED', description = 'Annual invoice') =>
  ({
    id: 9,
    reference: 'INV-12',
    description,
    currentState: { state, changedBy: alex },
    transfer: { id: INVOICE_TRANSFER_ID },
  }) as never;

export const fineDescription = 'Fine for balance of €-12.34 on 12/3/2026.';

export const fineTransfer = (id: number, extra: Partial<TransferResponse> = {}) =>
  transfer(id, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    fine: { id: 1 } as never,
    description: fineDescription,
    ...extra,
  });

const fine = (id: number, cents: number, createdAt: string) => ({ id, createdAt, amount: money(cents), user: me });

export const waivedFines = (...fines: Array<[cents: number, createdAt: string]>) =>
  ({ fines: fines.map(([cents, createdAt], index) => fine(index + 1, cents, createdAt)) }) as TransferResponse['waivedFines'];

export const twoFines = waivedFines([500, '2026-11-02T09:00:00Z'], [500, '2026-12-01T09:00:00Z']);

export const finesWaivedTransfer = (id: number, extra: Partial<TransferResponse> = {}) =>
  transfer(id, { description: 'Waived fines', waivedFines: twoFines, ...extra });

export const inactivityFeeTransfer = (id: number) =>
  transfer(id, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    description: 'InactiveAdministrativeCost Transfer',
    inactiveAdministrativeCost: { id: 1 } as never,
  });

export const writeOffTransfer = (id: number) => transfer(id, { description: 'Write off', writeOff: { id: 1 } as never });

export const invoiceTransfer = (id: number, state: 'SENT' | 'DELETED', description?: string) =>
  transfer(id, { description: 'Invoice Transfer', invoice: invoice(state, description) });

export const invoiceCreditTransfer = (id: number) =>
  transfer(id, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    description: 'Deletion of Invoice',
    creditInvoice: invoice('DELETED'),
  });
