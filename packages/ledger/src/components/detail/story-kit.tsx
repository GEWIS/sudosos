import type { Meta, StoryObj } from '@storybook/react-vite';
import { createSudososQueryClient, SudososApiProvider, type TransferResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import { ledgerLocales } from '../../i18n';
import { ACCOUNT_ID, stubApi, transferEntry, type Route } from './detail.fixtures';
import { LedgerEntryDetail, type LedgerEntryDetailProps } from './LedgerEntryDetail';

export const i18n = createSudososI18n(ledgerLocales);

export interface StoryParameters {
  routes?: Record<string, Route>;
}

export type DetailMeta = Meta<typeof LedgerEntryDetail>;
export type Story = StoryObj<typeof LedgerEntryDetail>;

export const detailMeta = {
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
} satisfies Omit<DetailMeta, 'title'>;

export function renderDialog(args: LedgerEntryDetailProps) {
  return (
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} className="max-w-80 animate-none!" closeLabel="Close">
        <LedgerEntryDetail {...args} titleAs={DialogTitle} />
      </DialogContent>
    </Dialog>
  );
}

type Canvas = ReturnType<typeof within>;

export function expectAmountOnRight(canvas: Canvas) {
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

export function expectSharedAmountColumn(amounts: HTMLElement[]) {
  const [first, ...rest] = amounts.map(glyphEdges);
  expect(first).toBeDefined();
  for (const edges of rest) {
    expect(edges.euro).toBeCloseTo(first!.euro, 0);
    expect(edges.digit).toBeCloseTo(first!.digit, 0);
  }
}

export function transferStory(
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
