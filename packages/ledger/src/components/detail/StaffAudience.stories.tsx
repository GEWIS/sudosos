import type { TransactionResponse, TransferResponse } from '@sudosos/api';
import { expect, waitFor, within } from 'storybook/test';
import { LedgerList } from '../LedgerList';
import {
  fineDescription,
  fineTransfer,
  finesWaivedTransfer,
  inactivityFeeTransfer,
  invoiceCreditTransfer,
  invoiceTransfer,
  waivedFines,
  writeOffTransfer,
} from './charges/charges.fixtures';
import { ACCOUNT_ID, json, money, purchase, transactionEntry, transfer, transferEntry } from './detail.fixtures';
import { LedgerEntryDetail } from './LedgerEntryDetail';
import { payments } from './payments/payments.fixtures';
import { cardPayment, purchaseForYou, purchasePaidByCard, unlinkedCardPayment } from './purchases/purchases.fixtures';
import { detailMeta, type DetailMeta, expectAmountOnRight, i18n, type Story, type StoryParameters } from './story-kit';

const meta: DetailMeta = {
  ...detailMeta,
  title: 'Ledger/Entry detail/Staff audience',
  args: { ...detailMeta.args, audience: 'staff' },
};
export default meta;

const transfers: TransferResponse[] = [
  payments.topUp,
  payments.paymentRequest,
  payments.ownRequestWithoutDescription,
  payments.transferIn,
  payments.manualCredit,
  payments.manualDebit,
  payments.payout,
  payments.sellerPayout,
  cardPayment,
  unlinkedCardPayment,
  fineTransfer(201),
  fineTransfer(202, { amountInclVat: money(0) }),
  finesWaivedTransfer(203),
  finesWaivedTransfer(204, { waivedFines: waivedFines([5000, '2026-11-02T09:00:00Z']) }),
  transfer(205, { waivedFines: { fines: [] } }),
  inactivityFeeTransfer(206),
  writeOffTransfer(207),
  invoiceTransfer(208, 'SENT'),
  invoiceTransfer(209, 'DELETED'),
  invoiceCreditTransfer(210),
];

const transactions: TransactionResponse[] = [purchase, purchaseForYou, purchasePaidByCard];

const secondPerson = { en: /\b(you|your|yours|yourself)\b/i, nl: /\b(je|jij|jou|jouw)\b/i };

export const Fine: Story = {
  name: 'a fine shows its facts without explaining the rule to the account holder',
  args: { entryKey: 'transfer-201', entry: transferEntry(fineTransfer(201)) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(canvas.getByRole('heading', { name: 'Fine' })).toBeVisible();
    expect(canvas.getByText('Fined on')).toBeVisible();
    expect(canvas.getByText(fineDescription)).toBeVisible();
    for (const label of ['Why', 'Avoid a fine', 'Waivers']) expect(canvas.queryByText(label)).toBeNull();
    expectAmountOnRight(canvas);
  },
};

export const EveryKind: Story = {
  name: 'no entry speaks to the account holder',
  args: { entryKey: 'transfer-404' },
  parameters: {
    routes: Object.fromEntries(transactions.map((transaction) => [`/transactions/${transaction.id}`, () => json(transaction)])),
  } satisfies StoryParameters,
  render: (args) => (
    <div className="grid gap-8">
      <LedgerList
        audience="staff"
        dayHeadingLevel={2}
        entries={[...transfers.map(transferEntry), ...transactions.map(transactionEntry)]}
      />
      <LedgerEntryDetail {...args} />
      {transfers.map((mutation) => (
        <LedgerEntryDetail key={mutation.id} {...args} entryKey={`transfer-${mutation.id}`} entry={transferEntry(mutation)} />
      ))}
      {transactions.map(({ id }) => (
        <LedgerEntryDetail key={id} {...args} accountId={ACCOUNT_ID} entryKey={`transaction-${id}`} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    try {
      await i18n.changeLanguage('en');
      await waitFor(() => expect(canvas.getAllByTestId('purchase-total')).toHaveLength(transactions.length));
      expect(await canvas.findByText("This entry no longer exists or isn't on this account")).toBeVisible();
      expect(canvas.getByText('Requested by Sam Smith')).toBeVisible();
      expect(canvasElement.textContent).not.toMatch(secondPerson.en);
      await i18n.changeLanguage('nl');
      expect(await canvas.findByText('Deze boeking bestaat niet meer of hoort niet bij dit account')).toBeVisible();
      expect(canvasElement.textContent).not.toMatch(secondPerson.nl);
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
