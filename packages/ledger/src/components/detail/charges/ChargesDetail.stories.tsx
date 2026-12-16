import { expect, userEvent, within } from 'storybook/test';
import { json, money, transfer, transferEntry } from '../detail.fixtures';
import {
  fineDescription,
  fineTransfer,
  finesWaivedTransfer,
  inactivityFeeTransfer,
  INVOICE_TRANSFER_ID,
  invoiceCreditTransfer,
  invoiceTransfer,
  longInvoiceDescription,
  waivedFines,
  writeOffTransfer,
} from './charges.fixtures';
import { detailMeta, type DetailMeta, expectAmountOnRight, i18n, renderDialog, type Story, type StoryParameters, transferStory } from '../story-kit';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Charges' };
export default meta;

type Canvas = ReturnType<typeof within>;

function expectSection(canvas: Canvas, label: string, value: string | RegExp) {
  const term = canvas.getByText(label, { selector: 'dt' });
  expect(term).toBeVisible();
  expect(term.nextElementSibling).toHaveTextContent(value);
}

export const Invoice: Story = {
  ...transferStory(
    'invoice shows its reference and description and says why it was credited',
    invoiceTransfer(INVOICE_TRANSFER_ID, 'SENT'),
    ['INV-12', 'Annual invoice', 'The purchases on this invoice are paid by bank transfer, so their total was added to your balance.'],
    ['Reversed', 'Internal note nobody should see', 'Invoice Transfer'],
  ),
};

export const InvoiceReversed: Story = {
  name: 'a reversed invoice says so and points to the reversal entry',
  args: { entryKey: `transfer-${INVOICE_TRANSFER_ID}`, entry: transferEntry(invoiceTransfer(INVOICE_TRANSFER_ID, 'DELETED')) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expectSection(canvas, 'Status', /^Reversed\s*This invoice was cancelled\./);
    expect(canvas.getByText(/separate “Invoice INV-12 reversed” entry/)).toBeVisible();
    expectAmountOnRight(canvas);
  },
};

export const InvoiceWithLongDescription: Story = transferStory(
  'a long invoice description wraps in full',
  invoiceTransfer(INVOICE_TRANSFER_ID, 'SENT', longInvoiceDescription),
  [longInvoiceDescription],
);

export const InvoiceCredit: Story = {
  name: 'invoice credit says which invoice it reverses and opens it',
  args: { entryKey: 'transfer-108', entry: transferEntry(invoiceCreditTransfer(108)) },
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(canvas.getByText('The invoice was cancelled, so the amount it had added to your balance was taken off again.')).toBeVisible();
    expectSection(canvas, 'Description', 'Annual invoice');
    expect(canvas.queryByText('Deletion of Invoice')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Reverses invoice INV-12' }));
    expect(args.onOpenEntry).toHaveBeenCalledWith(`transfer-${INVOICE_TRANSFER_ID}`);
    expectAmountOnRight(canvas);
  },
};

export const InvoiceCreditWithoutLink: Story = transferStory(
  'invoice credit without the invoice transfer names the invoice as text',
  transfer(109, { to: undefined, from: { id: 7 } as never, creditInvoice: { reference: 'INV-12', description: '' } as never }),
  ['Reverses invoice INV-12'],
  ['Description'],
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

export const FinesWaived: Story = {
  name: 'waived fines say they were waived in full and list the fines they cover',
  args: { entryKey: 'transfer-111', entry: transferEntry(finesWaivedTransfer(111)) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(canvas.getByText('The organisation waived these fines in full. This amount was added back to your balance.')).toBeVisible();
    expect(canvas.getByText('Waived on')).toBeVisible();
    const fines = within(canvas.getByRole('list'));
    expect(fines.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Fine of Nov 2, 2026, 10:00 AM€\u00a0−5.00',
      'Fine of Dec 1, 2026, 10:00 AM€\u00a0−5.00',
    ]);
    expect(canvas.getByTestId('detail-amount').dataset['cents']).toBe('1000');
    expect(canvas.queryByText('Waived amount')).toBeNull();
    expect(canvas.queryByText('Waived fines')).toBeNull();
    expectAmountOnRight(canvas);
  },
};

export const FinesWaivedInPart: Story = transferStory(
  'a partial waiver says part of the fines was waived',
  finesWaivedTransfer(114, { waivedFines: waivedFines([500, '2026-11-02T09:00:00Z'], [800, '2026-12-01T09:00:00Z']) }),
  ['The organisation waived part of these fines. This amount was added back to your balance.'],
  [],
  1000,
);

export const FinesWaivedWithoutFines: Story = transferStory(
  'a waiver without its fines still explains itself',
  transfer(115, { waivedFines: { fines: [] } }),
  ['The organisation waived your fines, in full or in part. This amount was added back to your balance.'],
  ['For these fines'],
  1000,
);

export const InactivityFee: Story = {
  name: 'inactivity fee explains the three-year rule and how to avoid it',
  args: { entryKey: 'transfer-112', entry: transferEntry(inactivityFeeTransfer(112)) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(canvas.getByText('Charged on')).toBeVisible();
    expectSection(canvas, 'Why', /no purchases or top-ups for three years.*never puts you in debt\.$/);
    expectSection(canvas, 'Avoid this fee', 'Make a purchase or top up at least once every three years.');
    expect(canvas.queryByText(/InactiveAdministrativeCost/)).toBeNull();
    expectAmountOnRight(canvas);
  },
};

export const WriteOff: Story = {
  name: 'write-off says the debt was cleared and the account closed',
  args: { entryKey: 'transfer-113', entry: transferEntry(writeOffTransfer(113)) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(canvas.getByText('Written off on')).toBeVisible();
    expectSection(canvas, 'What happened', /^The organisation wrote off the debt on this account\./);
    expect(canvas.queryByText('Write off')).toBeNull();
    expectAmountOnRight(canvas);
  },
};
