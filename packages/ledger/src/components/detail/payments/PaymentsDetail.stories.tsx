import { expect, within } from 'storybook/test';
import { ACCOUNT_ID, alex, transfer, transferEntry } from '../detail.fixtures';
import { settledRequest } from './payments.fixtures';
import { detailMeta, type DetailMeta, expectAmountOnRight, i18n, renderDialog, type Story, transferStory } from '../story-kit';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Payments' };
export default meta;

export const TopUp: Story = {
  args: { entryKey: 'transfer-101', entry: transferEntry(transfer(101, { deposit: { id: 1 } as never })) },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('en');
      const body = within(canvasElement.ownerDocument.body);
      const dialog = within(await body.findByRole('dialog', { name: 'Top-up' }));
      expect(dialog.getByText('This amount was added to your SudoSOS balance.')).toBeVisible();
      expect(dialog.getByTestId('detail-amount')).toHaveTextContent('€ 10.00');
      expect(dialog.getByTestId('detail-amount')).toHaveClass('text-success');
      expectAmountOnRight(dialog);
      expect(dialog.getByText('Dec 14, 2026, 11:30 AM')).toBeVisible();
      await i18n.changeLanguage('nl');
      expect(body.getByRole('dialog', { name: 'Opwaardering' })).toBeVisible();
      expect(dialog.getByText('Dit bedrag is bijgeschreven op je SudoSOS-saldo.')).toBeVisible();
      expect(dialog.getByTestId('detail-amount')).toHaveTextContent('€ 10,00');
      expect(dialog.getByText('Bedrag')).toBeVisible();
      expect(dialog.getByText('Tijdstip')).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const PaymentRequestPaid: Story = transferStory(
  'payment request shows its own description and that it was paid',
  transfer(102, { deposit: { id: 2 } as never, paymentRequest: settledRequest }),
  ['Drinks night', 'Paid'],
  ['Internal note nobody should see', 'This amount was added to your SudoSOS balance.'],
);

export const MarkedPaidRequestHidesAdminText: Story = transferStory(
  'marked-paid request hides admin text',
  transfer(103, {
    description: 'fulfilled externally',
    paymentRequest: settledRequest,
  }),
  ['Drinks night', 'Paid'],
  ['fulfilled externally', 'Alex Jones'],
);

export const Payout: Story = transferStory(
  'payout shows paid out and when it was requested',
  transfer(109, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    payoutRequest: { id: 3, createdAt: '2026-12-10T09:00:00Z' } as never,
  }),
  ['Paid out', 'Requested'],
);

export const SellerPayout: Story = transferStory(
  'seller payout shows reference and period',
  transfer(114, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    sellerPayout: {
      id: 2,
      reference: 'SP-3',
      startDate: '2026-11-01T00:00:00Z',
      endDate: '2026-12-01T00:00:00Z',
    } as never,
  }),
  ['SP-3', 'Period'],
);

export const TransferIn: Story = transferStory(
  'transfer received shows the counterparty and description as plain text',
  transfer(115, { from: alex, description: '<b>Lunch money</b>' }),
  ['Alex Jones', '<b>Lunch money</b>'],
);

export const TransferOut: Story = transferStory(
  'transfer sent shows the counterparty and description',
  transfer(116, { to: alex, from: { id: ACCOUNT_ID } as never, description: 'Rent' }),
  ['Alex Jones', 'Rent'],
);

export const ManualCorrection: Story = transferStory(
  'manual correction shows the admin description as plain text',
  transfer(117, { description: '**Fixed** the balance' }),
  ['Correction', '**Fixed** the balance'],
);

export const ManualDebit: Story = transferStory(
  'manual debit shows its signed amount and correction note',
  transfer(118, { from: { ...alex, id: ACCOUNT_ID }, to: undefined, description: 'Refund correction' }),
  ['Correction', 'Refund correction'], [], -1000,
);

export const AmbiguousHistoricCredit: Story = transferStory(
  'unlinked historic credit hides its internal audit reason',
  transfer(119, { description: 'PaymentRequest aaaaaaaa-1111-2222-3333-444444444444 fulfilled externally by 8: private note' }),
  ['Correction'], ['Description'], 1000,
);
