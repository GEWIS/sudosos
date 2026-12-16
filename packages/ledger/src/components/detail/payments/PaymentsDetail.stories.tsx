import { expect, within } from 'storybook/test';
import { alex, transfer, transferEntry } from '../detail.fixtures';
import { detailMeta, type DetailMeta, expectAmountOnRight, i18n, renderDialog, type Story, transferStory } from '../story-kit';
import { AUDIT_NOTE, IBAN, payments, settledRequest, STRIPE_ID } from './payments.fixtures';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Payments' };
export default meta;

function routeOf(canvas: ReturnType<typeof within>) {
  const route: HTMLElement = canvas.getByTestId('payment-route');
  return Array.from(route.querySelectorAll('dt')).map((term) => [term.textContent, term.nextElementSibling?.textContent]);
}

export const TopUp: Story = {
  args: { entryKey: 'transfer-101', entry: transferEntry(payments.topUp) },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('en');
      const body = within(canvasElement.ownerDocument.body);
      const dialog = within(await body.findByRole('dialog', { name: 'Top-up' }));
      expect(dialog.getByTestId('detail-amount')).toHaveTextContent('€ 10.00');
      expect(dialog.getByTestId('detail-amount')).toHaveClass('text-success');
      expectAmountOnRight(dialog);
      expect(dialog.getByText('Added on')).toBeVisible();
      expect(dialog.getByText('Dec 14, 2026, 11:30 AM')).toBeVisible();
      expect(routeOf(dialog)).toEqual([
        ['From', 'iDEAL or card'],
        ['To', 'Your SudoSOS balance'],
      ]);
      expect(dialog.getByText('You paid online')).toBeVisible();
      expect(dialog.queryByText(STRIPE_ID)).toBeNull();
      await i18n.changeLanguage('nl');
      expect(body.getByRole('dialog', { name: 'Opwaardering' })).toBeVisible();
      expect(dialog.getByTestId('detail-amount')).toHaveTextContent('€ 10,00');
      expect(dialog.getByText('Bedrag')).toBeVisible();
      expect(dialog.getByText('Bijgeschreven op')).toBeVisible();
      expect(routeOf(dialog)).toEqual([
        ['Van', 'iDEAL of kaart'],
        ['Naar', 'Je SudoSOS-saldo'],
      ]);
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const PaymentRequestPaid: Story = transferStory(
  'payment request shows its own description, who asked and that it was paid',
  transfer(102, { deposit: { id: 2 } as never, description: STRIPE_ID, paymentRequest: settledRequest }),
  ['Drinks night', 'Requested by Alex Jones', 'Paid on', 'Your SudoSOS balance'],
  [STRIPE_ID, 'Internal note nobody should see'],
);

export const MarkedPaidRequestHidesAdminText: Story = transferStory(
  'marked-paid request without a description hides the audit text and the admin',
  payments.ownRequestWithoutDescription,
  ['You requested it yourself', 'Paid on'],
  [AUDIT_NOTE, 'Request', 'Alex Jones'],
);

export const Payout: Story = transferStory(
  'payout shows it went to the bank and when it was requested, never the bank account',
  payments.payout,
  ['Your bank account', 'Paid out on', 'Requested on', 'Dec 10, 2026, 10:00 AM'],
  [IBAN, 'S. Smith', 'Payout Request'],
);

export const SellerPayout: Story = transferStory(
  'seller payout shows reference and period, not the transfer description',
  payments.sellerPayout,
  ['SP-3', 'Period', 'Nov 1, 2026, 1:00 AM to Dec 1, 2026, 1:00 AM', 'Sales balance', 'BAC'],
  ['Seller payout: SP-3'],
);

export const TransferIn: Story = transferStory(
  'transfer received shows the counterparty and description as plain text',
  transfer(115, { from: alex, description: '<b>Lunch money</b>' }),
  ['Alex Jones', '<b>Lunch money</b>', 'Received on', 'Description'],
);

export const TransferOut: Story = transferStory(
  'transfer sent shows the counterparty and description',
  payments.transferOut,
  ['Alex Jones', 'Your share of the pizza', 'Sent on'],
);

export const TransferWithoutCounterparty: Story = transferStory(
  'transfer from an account without a name says another account',
  payments.noCounterparty,
  ['Another account', 'Voucher'],
);

export const TransferWithEmptyDescription: Story = transferStory(
  'transfer with an empty description leaves the description out',
  payments.emptyDescription,
  ['Alex Jones'],
  ['Description'],
);

export const ManualCorrection: Story = transferStory(
  'manual correction explains it and shows the reason as plain text',
  transfer(117, { description: '**Fixed** the balance' }),
  ['Balance correction', 'Made by the treasurer', 'Reason given', '**Fixed** the balance', 'Corrected on'],
);

export const ManualDebit: Story = transferStory(
  'manual debit shows its signed amount and reason',
  payments.manualDebit,
  ['Correction', 'Scenario debt', 'Balance correction'],
  [],
  -1000,
);

export const AmbiguousHistoricCredit: Story = transferStory(
  'unlinked historic credit hides its internal audit reason',
  transfer(119, { description: 'PaymentRequest aaaaaaaa-1111-2222-3333-444444444444 fulfilled externally by 8: private note' }),
  ['Correction'],
  ['Reason given', 'private note'],
  1000,
);

export const LegacyCardPayment: Story = transferStory(
  'older card payment without a link hides the terminal template',
  payments.legacyCardPayment,
  ['Balance correction'],
  ['Reason given', 'Terminal Payment for transaction "412"'],
);

export const LegacyStripeRequest: Story = transferStory(
  'older Stripe-paid request without a link hides the Stripe id',
  payments.legacyStripeRequest,
  ['Balance correction'],
  ['Reason given', STRIPE_ID],
);

export const LegacyInvoiceReversal: Story = transferStory(
  'older invoice reversal without a link hides the deletion template',
  payments.legacyInvoiceReversal,
  ['Balance correction'],
  ['Reason given', 'Deletion of Invoice'],
  -1000,
);
