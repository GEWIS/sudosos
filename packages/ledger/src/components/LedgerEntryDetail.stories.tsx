import type { Meta, StoryObj } from '@storybook/react-vite';
import { createSudososQueryClient, SudososApiProvider, type TransferResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ledgerLocales } from '../i18n';
import {
  ACCOUNT_ID,
  PURCHASE_NAME,
  alex,
  hang,
  json,
  money,
  purchase,
  stubApi,
  transactionEntry,
  transfer,
  transferEntry,
  type Route,
} from './ledgerDetail.fixtures';
import { LedgerEntryDetail, type LedgerEntryDetailProps } from './LedgerEntryDetail';

const i18n = createSudososI18n(ledgerLocales);

interface StoryParameters {
  routes?: Record<string, Route>;
}

const meta: Meta<typeof LedgerEntryDetail> = {
  title: 'Ledger/LedgerEntryDetail',
  component: LedgerEntryDetail,
  loaders: [
    ({ parameters }) => {
      stubApi((parameters as StoryParameters).routes ?? {});
      return { client: createSudososQueryClient() };
    },
  ],
  decorators: [
    (Story, { args, loaded }) => (
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider queryClient={(loaded as { client: ReturnType<typeof createSudososQueryClient> }).client}>
          <div className="max-w-md rounded-2xl border border-border bg-card p-5">
            <Story {...args} />
          </div>
        </SudososApiProvider>
      </I18nextProvider>
    ),
  ],
  args: { accountId: ACCOUNT_ID, timeZone: 'Europe/Amsterdam', onOpenEntry: fn() },
};
export default meta;
type Story = StoryObj<typeof LedgerEntryDetail>;

function renderDialog(args: LedgerEntryDetailProps) {
  return (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} className="max-w-80 animate-none!">
        <LedgerEntryDetail {...args} titleAs={DialogTitle} />
      </DialogContent>
    </Dialog>
  );
}

type Canvas = ReturnType<typeof within>;

function expectAmountOnRight(canvas: Canvas) {
  const amount = canvas.getByTestId('detail-amount');
  const label = canvas.getByText('Amount', { exact: true });
  const a = amount.getBoundingClientRect();
  const l = label.getBoundingClientRect();
  const edge = canvas.getByRole('heading').parentElement!.getBoundingClientRect();
  expect(a.left).toBeGreaterThan(l.right);
  expect(Math.abs((a.top + a.bottom) / 2 - (l.top + l.bottom) / 2)).toBeLessThan(l.height);
  expect(edge.right - a.right).toBeLessThan(1);
}

function glyphEdges(node: HTMLElement) {
  const range = node.ownerDocument.createRange();
  const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let euro: number | undefined;
  let digit: number | undefined;
  for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
    const value = text.textContent ?? '';
    const at = value.indexOf('€');
    if (at >= 0 && euro === undefined) {
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      euro = range.getBoundingClientRect().left;
    }
    const last = value.search(/\d(?!.*\d)/);
    if (last >= 0) {
      range.setStart(text, last);
      range.setEnd(text, last + 1);
      digit = range.getBoundingClientRect().right;
    }
  }
  expect(euro).toBeDefined();
  expect(digit).toBeDefined();
  return { euro: euro!, digit: digit! };
}

function expectSharedAmountColumn(amounts: HTMLElement[]) {
  const [first, ...rest] = amounts.map(glyphEdges);
  expect(first).toBeDefined();
  for (const edges of rest) {
    expect(edges.euro).toBeCloseTo(first!.euro, 0);
    expect(edges.digit).toBeCloseTo(first!.digit, 0);
  }
}

function transferStory(
  name: string,
  mutation: TransferResponse,
  shows: string[],
  hides: string[] = [],
  cents?: number,
): Story {
  return {
    name,
    args: { entryKey: `transfer-${mutation.id}`, entry: transferEntry(mutation) },
    play: async ({ canvasElement }) => {
      await i18n.changeLanguage('en');
      const canvas = within(canvasElement);
      for (const text of shows) expect(await canvas.findByText(text)).toBeVisible();
      if (cents !== undefined) expect(canvas.getByTestId('detail-amount').dataset['cents']).toBe(String(cents));
      expectAmountOnRight(canvas);
      for (const text of hides) expect(canvas.queryByText(text)).toBeNull();
    },
  };
}

const settledRequest = {
  uuid: 'u-1',
  for: { id: ACCOUNT_ID, firstName: 'Sam', lastName: 'Smith' },
  createdBy: alex,
  amount: money(1500),
  expiresAt: '2026-12-20T00:00:00Z',
  status: 'PAID' as const,
  description: 'Drinks night',
  paidAt: '2026-12-14T10:30:00Z',
  fulfilledBy: alex,
};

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

export const CardPaymentLinksToPurchase: Story = {
  name: 'card payment opens the purchase it paid',
  args: {
    entryKey: 'transfer-104',
    entry: transferEntry(transfer(104, { terminalPayment: { id: 4, transactionId: 55 } })),
  },
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Paid for purchase #55' }));
    expect(args.onOpenEntry).toHaveBeenCalledWith('transaction-55');
  },
};

export const CardPaymentWithoutTransaction: Story = {
  args: { entryKey: 'transfer-105' },
  parameters: { routes: { '/transfers/105': () => json({ ...transfer(105), terminalPayment: { id: 4, transactionId: null } }) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByRole('heading', { name: 'Paid by card' })).toBeVisible();
    expect(canvas.queryByRole('button')).toBeNull();
    expect(canvas.queryByText(/Paid for purchase/)).toBeNull();
  },
};

export const CardPaymentWithoutLink: Story = {
  name: 'card payment without a router shows plain text',
  args: {
    entryKey: 'transfer-105',
    entry: transferEntry(transfer(105, { terminalPayment: { id: 4, transactionId: 55 } })),
    onOpenEntry: undefined,
  },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Paid for purchase #55')).toBeVisible();
    expect(canvas.queryByRole('button')).toBeNull();
    expectAmountOnRight(canvas);
  },
};

const invoice = (state: 'SENT' | 'DELETED') =>
  ({
    id: 9,
    reference: 'INV-12',
    description: 'Annual invoice',
    currentState: { state, changedBy: alex },
  }) as never;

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

export const Payout: Story = transferStory(
  'payout shows paid out and when it was requested',
  transfer(109, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    payoutRequest: { id: 3, createdAt: '2026-12-10T09:00:00Z' } as never,
  }),
  ['Paid out', 'Requested'],
);

const fineDescription = 'Fine for balance of €-12.34 on 12/3/2026.';

const fineTransfer = (id: number, extra: Partial<TransferResponse> = {}) =>
  transfer(id, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    fine: { id: 1 } as never,
    description: fineDescription,
    ...extra,
  });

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

export const Unreadable: Story = {
  args: { entryKey: 'transfer-121' },
  parameters: { routes: { '/transfers/121': () => json(transfer(121, { amountInclVat: { ...money(10), currency: 'USD' } })) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Its amount is in an unsupported format.')).toBeVisible();
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
  },
};

export const OpenedFromLink: Story = {
  name: 'loads the transfer when opened without an entry',
  render: renderDialog,
  args: { entryKey: 'transfer-120' },
  parameters: {
    routes: { '/transfers/120': () => json(transfer(120, { deposit: { id: 1 } as never })) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    expect(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Top-up' })).toBeVisible();
  },
};

const purchaseRoute = { '/transactions/55': () => json(purchase) };

export const FlatPurchaseReceipt: Story = {
  name: 'buyer receipt lists all products and a matching total',
  render: renderDialog,
  args: { entryKey: 'transaction-55' },
  parameters: { routes: purchaseRoute } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const title = `Purchase at ${PURCHASE_NAME}`;
    const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: title });
    const canvas = within(dialog);
    const products = await canvas.findByRole('list', { name: 'Products' });
    expect(canvas.getAllByRole('list')).toHaveLength(1);
    expect(within(products).getAllByRole('listitem').map((line) => line.textContent)).toEqual([
      expect.stringContaining('Beer×Quantity 2'),
      expect.stringContaining('Cola×Quantity 1'),
      expect.stringContaining('Crisps×Quantity 3'),
    ]);
    expect(canvas.getAllByRole('heading')).toEqual([canvas.getByRole('heading', { name: title })]);
    expect(canvas.getAllByText(new RegExp(PURCHASE_NAME))).toHaveLength(1);
    expect(canvas.getByText('Dec 14, 2026, 11:30 AM')).toBeVisible();
    expect(canvas.queryByText(/Bar Organ|Kitchen Organ|Drinks|Snacks|Point of sale/i)).toBeNull();
    const lines = within(products).getAllByTestId('line-total').map((node) => Number(node.dataset['cents']));
    const total = Number(canvas.getByTestId('purchase-total').dataset['cents']);
    expect(lines).toEqual([300, 250, 300]);
    expect(lines.reduce((sum, cents) => sum + cents, 0)).toBe(total);
    expect(total).toBe(850);
    expectSharedAmountColumn([...within(products).getAllByTestId('line-total'), canvas.getByTestId('purchase-total')]);
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
    expect(canvas.queryByText('Paid by card')).toBeNull();
  },
};

const longName = 'BAC Borrel ' + 'Winterborrel'.repeat(8);

export const LongPurchaseName: Story = {
  args: { entryKey: 'transaction-55' },
  render: renderDialog,
  parameters: {
    routes: { '/transactions/55': () => json({ ...purchase, pointOfSale: { ...purchase.pointOfSale, name: longName } }) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const name = `Purchase at ${longName}`;
    const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name });
    const heading = within(dialog).getByRole('heading', { name });
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const closeBox = close.getBoundingClientRect();
    const text = heading.ownerDocument.createRange();
    text.selectNodeContents(heading);
    const lines = Array.from(text.getClientRects());
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.filter((line) => line.top < closeBox.bottom && line.bottom > closeBox.top).length).toBeGreaterThan(0);
    for (const line of lines) {
      if (line.top < closeBox.bottom && line.bottom > closeBox.top) {
        expect(line.right).toBeLessThan(closeBox.left);
      }
    }
    expect(dialog.scrollWidth).toBe(dialog.clientWidth);
  },
};

const longProducts = ['Aardbeien-slagroomtaart met extra grote stukken', 'Chocolade-hazelnootpasta in een glazen pot'];

export const LongDutchProductNames: Story = {
  name: 'long Dutch product names wrap and every amount keeps its column on a narrow dialog',
  args: { entryKey: 'transaction-58' },
  render: (args) => (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} className="w-[calc(100vw-2rem)] max-w-[22rem] animate-none!">
        <LedgerEntryDetail {...args} titleAs={DialogTitle} />
      </DialogContent>
    </Dialog>
  ),
  parameters: {
    routes: {
      '/transactions/58': () =>
        json({
          ...purchase,
          id: 58,
          totalPriceInclVat: money(123456),
          subTransactions: [
            {
              ...purchase.subTransactions[0],
              subTransactionRows: purchase.subTransactions[0]!.subTransactionRows.map((row, index) => ({
                ...row,
                product: { ...row.product, name: longProducts[index] ?? row.product.name },
                totalPriceInclVat: money(index === 0 ? 123456 : 5),
              })),
            },
          ],
        }),
    },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Aankoop bij BAC Borrel' });
      const canvas = within(dialog);
      const products = await canvas.findByRole('list', { name: 'Producten' });
      for (const name of longProducts) expect(within(products).getByText(name)).toBeVisible();
      expectSharedAmountColumn([...within(products).getAllByTestId('line-total'), canvas.getByTestId('purchase-total')]);
      expect(canvas.getByTestId('purchase-total')).toHaveTextContent('€ 1.234,56');
      expect(dialog.scrollWidth).toBe(dialog.clientWidth);
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const PurchaseWithoutName: Story = {
  args: { entryKey: 'transaction-55' },
  parameters: {
    routes: { '/transactions/55': () => json({ ...purchase, pointOfSale: { ...purchase.pointOfSale, name: ' ' } }) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    try {
      await i18n.changeLanguage('en');
      expect(await canvas.findByRole('heading', { name: 'Purchase' })).toBeVisible();
      await i18n.changeLanguage('nl');
      expect(await canvas.findByRole('heading', { name: 'Aankoop' })).toBeVisible();
      expect(canvas.getByRole('list', { name: 'Producten' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const PurchaseEnteredByOther: Story = {
  name: 'purchase for you names who entered it',
  args: {
    entryKey: 'transaction-56',
    entry: transactionEntry({ ...purchase, id: 56, totalPriceInclVat: money(600) }),
  },
  parameters: {
    routes: { '/transactions/56': () => json({ ...purchase, id: 56, createdBy: alex }) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Alex Jones')).toBeVisible();
    expect(canvas.getByTestId('purchase-total').dataset['cents']).toBe('850');
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
  },
};

export const PurchasePaidByCard: Story = {
  name: 'card purchase says it was paid by card',
  args: {
    entryKey: 'transaction-57',
    entry: transactionEntry({ ...purchase, id: 57, paidByTerminal: true }),
  },
  parameters: {
    routes: { '/transactions/57': () => json({ ...purchase, id: 57, paidByTerminal: true }) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    expect(await within(canvasElement).findByText('Paid by card')).toBeVisible();
  },
};

export const Loading: Story = {
  name: 'loading shows a placeholder',
  args: { entryKey: 'transaction-55' },
  render: renderDialog,
  parameters: { routes: { '/transactions/55': hang } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Loading entry' });
    expect(within(dialog).getByRole('status')).toBeVisible();
  },
};

export const NotFound: Story = {
  name: 'not found',
  render: renderDialog,
  args: { entryKey: 'transfer-404' },
  parameters: { routes: { '/transfers/404': () => json({}, 404) } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    expect(await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: "This entry no longer exists or isn't yours",
    })).toBeVisible();
  },
};

export const ActorOnlyPurchase: Story = {
  args: { entryKey: 'transaction-55' },
  parameters: { routes: { '/transactions/55': () => json({ ...purchase, from: alex }) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("This entry no longer exists or isn't yours")).toBeVisible();
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
    expect(canvas.queryByText(new RegExp(PURCHASE_NAME))).toBeNull();
    expect(canvas.queryByTestId('line-total')).toBeNull();
  },
};

export const NotOwnEntry: Story = {
  name: 'someone else\'s transfer reads as not found without showing data',
  args: { entryKey: 'transfer-130' },
  parameters: {
    routes: { '/transfers/130': () => json(transfer(130, { to: alex, description: 'Secret' })) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText("This entry no longer exists or isn't yours")).toBeVisible();
    expect(canvas.queryByText('Secret')).toBeNull();
  },
};

let attempts = 0;
export const DetailError: Story = {
  name: 'detail error offers retry',
  render: renderDialog,
  args: { entryKey: 'transfer-140' },
  loaders: [
    () => {
      attempts = 0;
    },
  ],
  parameters: {
    routes: {
      '/transfers/140': () => {
        attempts += 1;
        return attempts === 1 ? json({ message: 'boom' }, 500) : json(transfer(140, { deposit: { id: 1 } as never }));
      },
    },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog', { name: 'Could not load this entry' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(await body.findByRole('dialog', { name: 'Top-up' })).toBeVisible();
  },
};
