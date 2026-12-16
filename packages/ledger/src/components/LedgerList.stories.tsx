import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { createSudososI18n } from '@sudosos/i18n';
import type { LedgerEntry, LedgerKey, LedgerKind, UnreadableEntry } from '../describe.pure';
import { ledgerLocales } from '../i18n';
import { LedgerList } from './LedgerList';
import { LedgerRow } from './LedgerRow';

const i18n = createSudososI18n(ledgerLocales);

const NOW = new Date('2026-12-16T12:00:00Z');
const AMS = 'Europe/Amsterdam';

function make(id: number, kind: LedgerKind, cents: number, date: string, extra: Partial<LedgerEntry> = {}): LedgerEntry {
  const prefix = kind === 'purchase' || kind === 'purchaseForYou' || kind === 'sale' ? 'transaction' : 'transfer';
  return { key: `${prefix}-${id}`, kind, cents, date, record: {} as never, ...extra };
}

const entries: Array<LedgerEntry | UnreadableEntry> = [
  make(1, 'purchase', -250, '2026-12-16T09:15:00Z', { pointOfSale: 'Bar' }),
  make(2, 'purchaseForYou', -400, '2026-12-16T08:00:00Z', { pointOfSale: 'Bar', enteredBy: 'Sam Smith' }),
  make(3, 'purchase', -300, '2026-12-15T22:30:00Z', { pointOfSale: 'Kiosk', paidByCard: true }),
  make(4, 'sale', 900, '2026-12-15T20:00:00Z', { pointOfSale: 'Bar' }),
  make(5, 'topUp', 2000, '2026-12-14T10:00:00Z'),
  make(6, 'paymentRequest', 1500, '2026-12-14T09:00:00Z', {
    record: { paymentRequest: { description: 'Drinks night' } } as never,
  }),
  make(7, 'cardPayment', 700, '2026-12-13T09:00:00Z'),
  make(8, 'invoice', 5000, '2026-12-13T08:00:00Z', { record: { invoice: { reference: 'INV-12' } } as never }),
  make(9, 'invoiceCredit', -5000, '2026-12-13T07:00:00Z', {
    record: { creditInvoice: { reference: 'INV-12' } } as never,
  }),
  make(10, 'payout', -3000, '2026-12-12T09:00:00Z'),
  make(11, 'sellerPayout', -8000, '2026-12-12T08:00:00Z', {
    record: { sellerPayout: { reference: 'SP-3' } } as never,
  }),
  make(12, 'fine', -200, '2026-12-11T09:00:00Z'),
  make(13, 'finesWaived', 200, '2026-12-11T08:00:00Z'),
  make(14, 'writeOff', 1000, '2026-12-10T09:00:00Z'),
  make(15, 'inactivityFee', -100, '2026-12-10T08:00:00Z'),
  make(16, 'transferIn', 500, '2026-12-09T09:00:00Z', { counterparty: 'Alex Jones' }),
  make(17, 'transferOut', -500, '2026-12-09T08:00:00Z', { counterparty: 'Alex Jones' }),
  make(18, 'manualCredit', 100, '2026-12-08T09:00:00Z', {
    record: { description: 'Secret admin note' } as never,
  }),
  make(19, 'manualDebit', -100, '2026-12-08T08:00:00Z'),
  { key: 'transfer-20', kind: 'unreadable', date: '2026-12-07T09:00:00Z', reason: 'unsupportedMoney' },
  { key: 'unknown-0', kind: 'unreadable', reason: 'missingPayload' },
];

const meta: Meta<typeof LedgerList> = {
  title: 'Ledger/LedgerList',
  component: LedgerList,
  decorators: [
    (Story, { args }) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-xl rounded-2xl border border-border bg-card p-5" data-testid="frame">
          <Story {...args} />
        </div>
      </I18nextProvider>
    ),
  ],
  args: { entries, label: 'Activity', now: NOW, timeZone: AMS, onOpen: fn() },
};
export default meta;
type Story = StoryObj<typeof LedgerList>;

export const EveryKind: Story = {
  name: 'every kind renders its label',
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    for (const label of [
      'Purchase at Bar',
      'Purchase at Kiosk',
      'Sale at Bar',
      'Top-up',
      'Payment request Drinks night paid',
      'Paid by card',
      'Invoice INV-12',
      'Invoice INV-12 reversed',
      'Payout to your bank',
      'Seller payout SP-3',
      'Fine',
      'Fines waived',
      'Debt written off',
      'Inactivity fee',
      'From Alex Jones',
      'To Alex Jones',
      'Correction',
      "Entry can't be shown",
    ]) {
      await expect(canvas.getAllByText(label).length).toBeGreaterThan(0);
    }
    await expect(canvas.getByText('entered by Sam Smith')).toBeInTheDocument();
    await expect(canvas.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    await expect(canvas.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();
    // 22:30Z on 15 Dec is 23:30 in Amsterdam: yesterday, not today.
    const yesterday = canvas.getByRole('heading', { name: 'Yesterday' }).closest('section');
    await expect(within(yesterday as HTMLElement).getByText('Purchase at Kiosk')).toBeInTheDocument();
    await expect(canvas.queryByText(/Secret admin note/)).toBeNull();
    const topUp = canvas.getByRole('button', { name: /Top-up/ });
    const incoming = canvas.getByRole('button', { name: /From Alex Jones/ });
    await expect(within(topUp).getByTestId('ledger-row-amount')).toHaveClass('text-success');
    await expect(within(incoming).getByTestId('ledger-row-amount')).toHaveClass('text-foreground');
    await userEvent.click(topUp);
    await expect(args.onOpen).toHaveBeenCalledWith('transfer-5' satisfies LedgerKey);
    await expect(canvasElement.querySelector('[data-transfer="5"]')).not.toBeNull();
  },
};

export const Dutch: Story = {
  name: 'Dutch labels',
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      for (const label of [
        'Aankoop bij Bar',
        'Opwaardering',
        'Boete',
        'Correctie',
        'Van Alex Jones',
        'Naar Alex Jones',
        'Betaald met pinpas',
        'Factuur INV-12 teruggedraaid',
      ]) {
        await expect(canvas.getAllByText(label).length).toBeGreaterThan(0);
      }
      await expect(canvas.getByRole('heading', { name: 'Vandaag' })).toBeInTheDocument();
      await expect(canvas.getByRole('heading', { name: 'Gisteren' })).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const UnreadableNotClickable: Story = {
  name: 'unreadable row is not clickable',
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    const unreadable = canvas.getAllByText("Entry can't be shown");
    await expect(unreadable).toHaveLength(2);
    await expect(canvas.queryByRole('button', { name: /Entry can't be shown/ })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Sale at Bar/ })).toBeNull();
    await expect(canvas.getByText('Its amount is in an unsupported format.')).toBeInTheDocument();
    await userEvent.click(unreadable[0] as HTMLElement);
    await expect(args.onOpen).not.toHaveBeenCalled();
  },
};

export const RowTimeUsesListZone: Story = {
  args: {
    entries: [make(30, 'topUp', 100, '2026-12-15T22:30:00Z')],
    timeZone: 'Europe/Amsterdam',
  },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    // 22:30Z is 23:30 in Amsterdam whatever zone the browser runs in.
    const time = canvasElement.querySelector('time');
    await expect(time?.textContent).toMatch(/11:30\s?PM/);
    await expect(within(canvasElement).getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();
  },
};

export const WithoutOnOpen: Story = {
  args: { onOpen: undefined },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(within(canvasElement).queryAllByRole('button')).toHaveLength(0);
  },
};

export const Flat: Story = {
  args: { grouped: false, entries: entries.slice(0, 3) },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(within(canvasElement).queryByRole('heading')).toBeNull();
  },
};

export const RowSurfaces: Story = {
  args: { entries: [entries[0]!, entries[2]!, entries[3]!, entries[4]!, entries[19]!] },
  render: (args) => (
    <div className="w-[246px] max-w-full">
      <LedgerList {...args} />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    const row = canvas.getByRole('button', { name: /Purchase at Bar/ });
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const inset = rem * 0.75;
    const itemHeight = row.closest('li')!.getBoundingClientRect().height;
    for (const item of canvas.getAllByRole('listitem')) {
      const surface = item.firstElementChild!;
      const bounds = surface.getBoundingClientRect();
      const copy = surface.firstElementChild!.getBoundingClientRect();
      const heading = item.closest('section')!.querySelector('h3')!;
      await expect(bounds.height).toBeCloseTo(4 * rem);
      await expect(item.getBoundingClientRect().height).toBeCloseTo(itemHeight);
      await expect(copy.left - bounds.left).toBeCloseTo(inset);
      await expect(copy.left).toBeCloseTo(heading.getBoundingClientRect().left + inset);
    }

    const restingBackground = getComputedStyle(row).backgroundColor;
    await userEvent.tab();
    await expect(row).toHaveFocus();
    await expect(getComputedStyle(row).outlineWidth).toBe('2px');
    await waitFor(() => expect(getComputedStyle(row).backgroundColor).not.toBe(restingBackground));
    await userEvent.keyboard('{Enter}');
    await expect(args.onOpen).toHaveBeenCalledWith('transaction-1');
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: /Purchase at Kiosk/ })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: /Top-up/ })).toHaveFocus();
  },
};

const longPointOfSale = 'Studentengezelligheidsverenigingsborrel';
const longLabel = `Purchase at ${longPointOfSale}`;
const longEnteredBy = 'Alexandra Studentengezelligheidsverenigingsvoorzitter';

export const EnlargedText: Story = {
  args: {
    grouped: false,
    entries: [
      make(34, 'purchaseForYou', -450, '2026-12-16T08:00:00Z', {
        pointOfSale: longPointOfSale,
        enteredBy: longEnteredBy,
      }),
      entries[4]!,
      entries[19]!,
    ],
  },
  render: (args) => (
    <div className="w-[246px] max-w-full">
      <LedgerList {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const root = canvasElement.ownerDocument.documentElement;
    const fontSize = root.style.fontSize;
    try {
      root.style.fontSize = '200%';
      const canvas = within(canvasElement);
      const row = canvas.getByRole('button', { name: new RegExp(`${longLabel}.*${longEnteredBy}`) });
      const label = within(row).getByText(longLabel, { exact: true });
      const note = within(row).getByText(`entered by ${longEnteredBy}`).closest<HTMLElement>('[title]')!;
      const amount = within(row).getByTestId('ledger-row-amount');
      const surface = row.getBoundingClientRect();
      await expect(surface.height).toBeCloseTo(4 * parseFloat(getComputedStyle(root).fontSize));
      for (const text of [label, note]) {
        await expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
        await expect(getComputedStyle(text).textOverflow).toBe('ellipsis');
        await expect(getComputedStyle(text).whiteSpace).toBe('nowrap');
        await expect(text.getBoundingClientRect().right).toBeLessThan(amount.getBoundingClientRect().left);
        await expect(text.getBoundingClientRect().bottom).toBeLessThan(surface.bottom);
      }
      await expect(label).toHaveAttribute('title', longLabel);
      await expect(note.title).toContain(longEnteredBy);
      const range = document.createRange();
      range.selectNodeContents(label);
      await expect(range.toString()).toBe(longLabel);
      const reason = canvas.getByText('Its amount is in an unsupported format.');
      await expect(reason.getBoundingClientRect().bottom).toBeLessThan(reason.closest('li')!.getBoundingClientRect().bottom);
    } finally {
      root.style.fontSize = fontSize;
    }
  },
};

export const Empty: Story = {
  args: { entries: [] },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(within(canvasElement).getByText('No activity yet')).toBeInTheDocument();
  },
};

export const AlignedAmounts: Story = {
  args: {
    entries: [
      make(31, 'purchase', -250, '2026-12-16T09:00:00Z', { pointOfSale: 'Studentengezelligheidsverenigingsborrel' }),
      make(32, 'fine', 0, '2026-12-16T08:00:00Z'),
      make(33, 'topUp', Number.MAX_SAFE_INTEGER, '2026-12-15T20:00:00Z'),
    ],
  },
  render: (args) => (
    <div className="w-[278px] max-w-full">
      <LedgerList {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    try {
      await i18n.changeLanguage('nl');
      const expected = ['€\u00a0−2,50', '€\u00a00,00', '€\u00a090.071.992.547.409,91'];
      const rows = canvas.getAllByRole('button');
      const selection = window.getSelection()!;
      const firstEuro = rows[0]!.querySelector('[data-testid="ledger-row-amount"] > span')!;
      for (const [index, formatted] of expected.entries()) {
        const row = rows[index]!;
        const amount = within(row).getByTestId('ledger-row-amount');
        await expect(amount.textContent).toBe(formatted);
        const readableAmount = formatted.replace('\u00a0', ' ');
        await expect(canvas.getByRole('button', {
          name: (name) => name.replace(/\s+/g, ' ').endsWith(readableAmount) && name.indexOf('€') === name.lastIndexOf('€'),
        })).toBe(row);
        const range = document.createRange();
        range.selectNodeContents(amount);
        const firstGlyph = range.getClientRects()[0]!;
        await expect(firstGlyph.left).toBeCloseTo(firstEuro.getBoundingClientRect().left);
        const lastDigit = amount.lastChild!;
        const length = lastDigit.textContent!.length;
        const digitRange = document.createRange();
        digitRange.setStart(lastDigit, length - 1);
        digitRange.setEnd(lastDigit, length);
        const inset = 0.75 * parseFloat(getComputedStyle(document.documentElement).fontSize);
        await expect(row.getBoundingClientRect().right - digitRange.getBoundingClientRect().right).toBeCloseTo(inset);
        selection.removeAllRanges();
        selection.addRange(range);
        await expect(selection.toString()).toBe(formatted);
      }
    } finally {
      window.getSelection()?.removeAllRanges();
      await i18n.changeLanguage('en');
    }
  },
};

export const StandaloneRow: Story = {
  render: (args) => (
    <ul className="w-72 max-w-full">
      <LedgerRow entry={args.entries[0]!} onOpen={args.onOpen} timeZone={args.timeZone} />
    </ul>
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const row = within(canvasElement).getByRole('button');
    const label = within(row).getByText('Purchase at Bar');
    const amount = within(row).getByTestId('ledger-row-amount');
    await expect(amount.textContent).toBe('€\u00a0−2.50');
    const inset = 0.75 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    await expect(row.getBoundingClientRect().right - amount.getBoundingClientRect().right).toBeCloseTo(inset);
    await expect(amount.getBoundingClientRect().top).toBeLessThan(label.getBoundingClientRect().bottom);
  },
};
