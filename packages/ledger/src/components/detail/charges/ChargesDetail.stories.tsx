import { expect, within } from 'storybook/test';
import { ACCOUNT_ID, json, money, transfer, transferEntry } from '../detail.fixtures';
import { fineDescription, fineTransfer, invoice } from './charges.fixtures';
import { detailMeta, type DetailMeta, expectAmountOnRight, i18n, renderDialog, type Story, type StoryParameters, transferStory } from '../story-kit';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Charges' };
export default meta;

export const Invoice: Story = transferStory(
  'invoice shows reference and description',
  transfer(106, { invoice: invoice('SENT') }),
  ['INV-12', 'Annual invoice'],
  ['Reversed'],
);

export const InvoiceReversed: Story = transferStory(
  'deleted invoice is marked reversed',
  transfer(107, { invoice: invoice('DELETED') }),
  ['INV-12', 'Reversed'],
);

export const InvoiceCredit: Story = transferStory(
  'invoice credit says which invoice it reverses',
  transfer(108, { to: undefined, from: { id: ACCOUNT_ID } as never, creditInvoice: invoice('DELETED') }),
  ['Reverses invoice INV-12'],
);

const fineRule =
  'SudoSOS checks balances on set dates. You were €5 or more in debt on two checks in a row, so you got this fine. After the first check you got a warning by email. The bigger the debt, the bigger the fine.';

export const Fine: Story = {
  name: 'fine explains why it was given, how to avoid it and that a waiver is a separate entry',
  args: { entryKey: 'transfer-110', entry: transferEntry(fineTransfer(110)) },
  render: renderDialog,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('en');
      const body = within(canvasElement.ownerDocument.body);
      const dialog = within(await body.findByRole('dialog', { name: 'Fine' }));
      expect(dialog.getByText(/^SudoSOS checks balances on set dates\./)).toBeVisible();
      expect(dialog.getByText('Keep your balance above zero. You can top up at any time.')).toBeVisible();
      expect(dialog.getByText(/separate “Fines waived” entry/)).toBeVisible();
      expect(dialog.getByText('Fined on')).toBeVisible();
      expect(dialog.getByText('Dec 14, 2026, 11:30 AM')).toBeVisible();
      expect(dialog.getByTestId('detail-amount')).toHaveTextContent('€ −10.00');
      expect(dialog.getByTestId('detail-amount').dataset['cents']).toBe('-1000');
      expect(dialog.getByText('Details')).toBeVisible();
      expect(dialog.getByText(fineDescription)).toBeVisible();
      expect(dialog.queryByText(/threshold/i)).toBeNull();
      expect(dialog.queryByText('Nothing was taken from your balance for this fine.')).toBeNull();
      expectAmountOnRight(dialog);
      await i18n.changeLanguage('nl');
      expect(body.getByRole('dialog', { name: 'Boete' })).toBeVisible();
      expect(dialog.getByText('Boete gekregen op')).toBeVisible();
      expect(dialog.getByText(/^SudoSOS controleert het saldo op vaste momenten\./)).toBeVisible();
      expect(dialog.getByText('Houd je saldo boven nul. Je kunt altijd opwaarderen.')).toBeVisible();
      expect(dialog.getByText('Details')).toBeVisible();
      expect(dialog.getByText(fineDescription)).toBeVisible();
      expect(dialog.getByTestId('detail-amount')).toHaveTextContent('€ −10,00');
      expect(dialog.getByText('Bedrag')).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const FineWithZeroAmount: Story = transferStory(
  'a fine of zero says nothing was taken',
  fineTransfer(122, { amount: money(0), amountInclVat: money(0) }),
  ['Nothing was taken from your balance for this fine.', fineRule],
  [],
  0,
);

export const FineWithoutOptionalData: Story = {
  name: 'fine opened from a link with no description or relation details still explains itself',
  render: renderDialog,
  args: { entryKey: 'transfer-123' },
  parameters: {
    routes: { '/transfers/123': () => json(fineTransfer(123, { description: '' })) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Fine' }));
    expect(await dialog.findByText(/^SudoSOS checks balances on set dates\./)).toBeVisible();
    expect(dialog.getByTestId('detail-amount').dataset['cents']).toBe('-1000');
    expect(dialog.queryByText('Description')).toBeNull();
    expect(dialog.queryByText('Details')).toBeNull();
    expectAmountOnRight(dialog);
  },
};

export const FinesWaived: Story = transferStory(
  'waived fines show the credited amount and say what it was',
  transfer(111, { waivedFines: { fines: [] } }),
  ['Fines waived', 'The organisation waived your fines, in full or in part. This amount was added back to your balance.'],
  ['Waived amount'],
  1000,
);

export const InactivityFee: Story = transferStory(
  'inactivity fee explains itself in one sentence',
  transfer(112, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    inactiveAdministrativeCost: { id: 1 } as never,
  }),
  ['This fee was charged because the account was inactive.'],
);

export const WriteOff: Story = transferStory(
  'write-off explains itself in one sentence',
  transfer(113, { writeOff: { id: 1 } as never }),
  ['Your outstanding balance was written off by the organisation.'],
);
