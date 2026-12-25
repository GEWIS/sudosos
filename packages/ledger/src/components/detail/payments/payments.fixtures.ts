import type { TransferResponse } from '@sudosos/api';
import { ACCOUNT_ID, alex, me, money, transfer } from '../detail.fixtures';

export const STRIPE_ID = 'pi_3QhZk2LkdIwHu7ix0Ab1Cd2E';
export const AUDIT_NOTE = 'PaymentRequest 0f8fad5b-d9cb-469f-a165-70867728950e fulfilled externally by 8: paid by bank transfer';
export const LONG_DUTCH =
  'Terugbetaling voor de boodschappen van het introductiekamp, inclusief de extra kratten frisdrank en de huur van de aanhangwagen voor het vervoer van de tenten naar het kampterrein';
export const IBAN = 'NL91ABNA0417164300';

export const settledRequest = {
  uuid: '0f8fad5b-d9cb-469f-a165-70867728950e',
  for: { id: ACCOUNT_ID, firstName: 'Sam', lastName: 'Smith', active: true, deleted: false },
  createdBy: alex,
  amount: money(1500),
  expiresAt: '2026-12-20T00:00:00Z',
  status: 'PAID' as const,
  description: 'Drinks night',
  paidAt: '2026-12-14T10:30:00Z',
  fulfilledBy: alex,
};

export const payments = {
  topUp: transfer(101, { description: STRIPE_ID, deposit: { id: 1, stripeId: STRIPE_ID } as never }),
  paymentRequest: transfer(102, { description: STRIPE_ID, paymentRequest: settledRequest }),
  ownRequestWithoutDescription: transfer(103, {
    description: AUDIT_NOTE,
    paymentRequest: { ...settledRequest, createdBy: me, description: undefined },
  }),
  transferIn: transfer(115, { from: alex, description: 'Thanks for the drinks' }),
  transferOut: transfer(116, { to: alex, from: me, description: 'Your share of the pizza' }),
  manualCredit: transfer(117, { to: me, from: undefined, description: 'Opening correction' }),
  manualDebit: transfer(118, { from: me, to: undefined, description: 'Scenario debt' }),
  payout: transfer(109, {
    to: undefined,
    from: me,
    description: 'Payout Request',
    payoutRequest: {
      id: 3,
      createdAt: '2026-12-10T09:00:00Z',
      requestedBy: me,
      amount: money(1000),
      bankAccountNumber: IBAN,
      bankAccountName: 'S. Smith',
    } as never,
  }),
  sellerPayout: transfer(114, {
    to: undefined,
    from: { id: ACCOUNT_ID, firstName: 'BAC', lastName: '' },
    description: 'Seller payout: SP-3',
    sellerPayout: {
      id: 2,
      reference: 'SP-3',
      startDate: '2026-11-01T00:00:00Z',
      endDate: '2026-12-01T00:00:00Z',
    } as never,
  }),
  longDutchTransfer: transfer(120, { from: alex, description: LONG_DUTCH }),
  noCounterparty: transfer(121, { from: { id: 30, firstName: '', lastName: '' }, description: 'Voucher' }),
  emptyDescription: transfer(122, { to: alex, from: me, description: '   ' }),
  legacyCardPayment: transfer(123, { to: me, from: undefined, description: 'Terminal Payment for transaction "412"' }),
  legacyStripeRequest: transfer(124, { to: me, from: undefined, description: STRIPE_ID }),
  legacyInvoiceReversal: transfer(125, { from: me, to: undefined, description: 'Deletion of Invoice' }),
} satisfies Record<string, TransferResponse>;
