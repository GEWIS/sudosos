import { Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { expect, userEvent, within } from 'storybook/test';
import { PURCHASE_NAME, alex, json, money, purchase, transactionEntry, transfer, transferEntry } from '../detail.fixtures';
import { LedgerEntryDetail } from '../LedgerEntryDetail';
import { detailMeta, type DetailMeta, expectAmountOnRight, expectSharedAmountColumn, i18n, renderDialog, type Story, type StoryParameters } from '../story-kit';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Purchases' };
export default meta;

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
