import { Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { expect, userEvent, within } from 'storybook/test';
import { PURCHASE_NAME, hang, json, money, purchase, transactionEntry, transferEntry } from '../detail.fixtures';
import { LedgerEntryDetail } from '../LedgerEntryDetail';
import { detailMeta, type DetailMeta, expectAmountOnRight, expectSharedAmountColumn, i18n, renderDialog, type Story, type StoryParameters } from '../story-kit';
import {
  LONG_DUTCH_POINT_OF_SALE,
  cardPayment,
  cardPaymentForDeletedPurchase,
  longDutchNames,
  longDutchProducts,
  longReceipt,
  longReceiptLines,
  purchaseForYou,
  purchasePaidByCard,
  unlinkedCardPayment,
} from './purchases.fixtures';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Purchases' };
export default meta;

const paidPurchaseRoute = { '/transactions/57': () => json(purchasePaidByCard) };

export const CardPaymentLinksToPurchase: Story = {
  name: 'card payment names the purchase it paid and opens it',
  args: { entryKey: 'transfer-104', entry: transferEntry(cardPayment) },
  parameters: { routes: paidPurchaseRoute } satisfies StoryParameters,
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    const paid = await canvas.findByRole('button', { name: `Purchase at ${PURCHASE_NAME} 2× Beer, Cola, 3× Crisps` });
    expect(canvas.getByText('Paid for', { exact: true })).toBeVisible();
    expect(canvas.getByText(/so your balance did not change/)).toBeVisible();
    expect(canvas.queryByText(/Terminal Payment/)).toBeNull();
    expectAmountOnRight(canvas);
    await userEvent.click(paid);
    expect(args.onOpenEntry).toHaveBeenCalledWith('transaction-57');
  },
};

export const CardPaymentWithoutTransaction: Story = {
  name: 'older card payment without its purchase shows no link',
  args: { entryKey: 'transfer-105' },
  parameters: { routes: { '/transfers/105': () => json(unlinkedCardPayment) } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByRole('heading', { name: 'Paid by card' })).toBeVisible();
    expect(canvas.getByText('A purchase at the till')).toBeVisible();
    expect(canvas.getByText(/has no link to its purchase/)).toBeVisible();
    expect(canvas.queryByRole('button')).toBeNull();
    expect(canvas.queryByRole('link')).toBeNull();
    expect(canvas.queryByText(/Purchase #|Terminal Payment/)).toBeNull();
  },
};

export const CardPaymentPurchaseGone: Story = {
  name: 'card payment whose purchase was deleted says so without a link',
  args: { entryKey: 'transfer-106', entry: transferEntry(cardPaymentForDeletedPurchase) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText('The purchase it paid for no longer exists.')).toBeVisible();
    expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const CardPaymentPurchaseLoading: Story = {
  name: 'card payment keeps the place of its purchase while it loads',
  args: { entryKey: 'transfer-104', entry: transferEntry(cardPayment) },
  parameters: { routes: { '/transactions/57': hang } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByRole('status', { name: 'Loading the purchase' })).toBeVisible();
    expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const CardPaymentPurchaseFails: Story = {
  name: 'card payment still opens its purchase when the purchase could not be loaded',
  args: { entryKey: 'transfer-104', entry: transferEntry(cardPayment) },
  parameters: { routes: { '/transactions/57': () => json({ message: 'Boom' }, 500) } } satisfies StoryParameters,
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Purchase #57' }));
    expect(args.onOpenEntry).toHaveBeenCalledWith('transaction-57');
  },
};

export const CardPaymentWithoutLink: Story = {
  name: 'card payment without a router names the purchase as plain text',
  args: { entryKey: 'transfer-104', entry: transferEntry(cardPayment), onOpenEntry: undefined },
  parameters: { routes: paidPurchaseRoute } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText(`Purchase at ${PURCHASE_NAME}`)).toBeVisible();
    expect(canvas.queryByRole('button')).toBeNull();
    expectAmountOnRight(canvas);
  },
};

export const CardPaymentPurchaseWithoutName: Story = {
  name: 'card payment names an unnamed purchase plainly',
  args: { entryKey: 'transfer-104', entry: transferEntry(cardPayment) },
  parameters: {
    routes: { '/transactions/57': () => json({ ...purchasePaidByCard, pointOfSale: { ...purchasePaidByCard.pointOfSale, name: ' ' } }) },
  } satisfies StoryParameters,
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /^Purchase 2× Beer/ }));
    expect(args.onOpenEntry).toHaveBeenCalledWith('transaction-57');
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
      expect.stringMatching(/^BeerQuantity 2×€\u00a01\.50 each€/),
      expect.stringMatching(/^ColaQuantity 1×€/),
      expect.stringMatching(/^CrispsQuantity 3×€\u00a01\.00 each€/),
    ]);
    expect(within(products).getAllByText(/ each$/)).toHaveLength(2);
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

export const LongDutchProductNames: Story = {
  name: 'long Dutch product names wrap and every amount keeps its column on a narrow dialog',
  args: { entryKey: 'transaction-61' },
  render: (args) => (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} className="w-[calc(100vw-2rem)] max-w-[22rem] animate-none!" closeLabel="Close">
        <LedgerEntryDetail {...args} titleAs={DialogTitle} />
      </DialogContent>
    </Dialog>
  ),
  parameters: { routes: { '/transactions/61': () => json(longDutchNames) } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const title = `Aankoop bij ${LONG_DUTCH_POINT_OF_SALE}`;
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: title });
      const canvas = within(dialog);
      const products = await canvas.findByRole('list', { name: 'Producten' });
      for (const name of longDutchProducts) expect(within(products).getByText(name)).toBeVisible();
      expect(within(products).getByText(/^€\s0,95 per stuk$/)).toBeVisible();
      expectSharedAmountColumn([...within(products).getAllByTestId('line-total'), canvas.getByTestId('purchase-total')]);
      expect(canvas.getByTestId('purchase-total')).toHaveTextContent('€ 1.246,01');
      expect(dialog.scrollWidth).toBe(dialog.clientWidth);
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const LongReceipt: Story = {
  name: 'a long receipt keeps every line and one total below them',
  render: renderDialog,
  args: { entryKey: 'transaction-60' },
  parameters: {
    a11y: { config: { rules: [{ id: 'scrollable-region-focusable', enabled: false }] } },
    routes: { '/transactions/60': () => json(longReceipt) },
  } satisfies StoryParameters & { a11y: object },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: `Purchase at ${PURCHASE_NAME}` });
    const canvas = within(dialog);
    const products = await canvas.findByRole('list', { name: 'Products' });
    expect(within(products).getAllByRole('listitem')).toHaveLength(longReceiptLines.length);
    const lines = within(products).getAllByTestId('line-total');
    const total = canvas.getByTestId('purchase-total');
    expect(lines.reduce((sum, line) => sum + Number(line.dataset['cents']), 0)).toBe(Number(total.dataset['cents']));
    expect(canvas.getAllByTestId('purchase-total')).toHaveLength(1);
    expect(total.getBoundingClientRect().top).toBeGreaterThan(lines.at(-1)!.getBoundingClientRect().bottom);
    expectSharedAmountColumn([...lines, total]);
    const quantities = within(products).getAllByText(/^Quantity/).map((label) => label.parentElement!.getBoundingClientRect().right);
    for (const right of quantities) expect(right).toBeCloseTo(quantities[0]!, 0);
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
  name: 'purchase for you names who entered it and explains why',
  args: {
    entryKey: 'transaction-56',
    entry: transactionEntry({ ...purchaseForYou, totalPriceInclVat: money(600) }),
  },
  parameters: { routes: { '/transactions/56': () => json(purchaseForYou) } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Alex Jones')).toBeVisible();
    expect(canvas.getByText('Entered by', { exact: true })).toBeVisible();
    expect(canvas.getByTestId('entered-for-you')).toHaveTextContent(/^Someone else put this purchase on your account\. That is normal/);
    expect(canvas.getByTestId('purchase-total').dataset['cents']).toBe('850');
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
    expect(canvas.queryByTestId('paid-by-card')).toBeNull();
  },
};

export const PurchasePaidByCard: Story = {
  name: 'card purchase says it was paid by card and why the balance did not change',
  args: { entryKey: 'transaction-57', entry: transactionEntry(purchasePaidByCard) },
  parameters: { routes: paidPurchaseRoute } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByTestId('paid-by-card')).toHaveTextContent(
      'Paid by card at the till. The same amount was added to your balance as a separate “Paid by card” entry, so your balance did not change.',
    );
    expect(canvas.queryByText('Entered by')).toBeNull();
    expect(canvas.queryByTestId('entered-for-you')).toBeNull();
  },
};
