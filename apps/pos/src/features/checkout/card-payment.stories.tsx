import type { CardReader } from '@sudosos/api';
import { createSudososI18n, type SupportedLocale } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import { container, pointOfSale, product } from './checkout.fixtures';
import { CardPaymentView, type CardPaymentViewState } from './components/CardPaymentView';
import { OrderRail } from './components/OrderRail';
import { ReaderPicker } from './components/ReaderPicker';
import { IDLE_CARD_PAYMENT } from './hooks/terminal-payment.pure';
import en from './locales/en.json';
import nl from './locales/nl.json';

const i18nOf = (language: SupportedLocale) => {
  const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
  void i18n.changeLanguage(language);
  return i18n;
};
const languages = { en: i18nOf('en'), nl: i18nOf('nl') };
const noop = fn();

const barReader: CardReader = {
  id: 'tmr_bar',
  name: 'Bar reader',
  lastSeenAt: '2026-12-24T20:00:00.000Z',
  available: true,
};

const terraceReader: CardReader = {
  id: 'tmr_terrace',
  name: 'Terrace reader with a very long descriptive name for truncation testing',
  lastSeenAt: '2026-12-24T20:00:00.000Z',
  available: false,
};

const alice = { id: 40, name: 'Alice Jansen' };

function screen(content: ReactNode, language: SupportedLocale = 'en') {
  return (
    <I18nextProvider i18n={languages[language]}>
      <main className="relative flex h-dvh flex-col bg-card p-6">{content}</main>
    </I18nextProvider>
  );
}

function cardStory(state: CardPaymentViewState, language: SupportedLocale = 'en', offline = false) {
  return screen(
    <CardPaymentView offline={offline} onCancel={noop} onDone={noop} onRetry={noop} state={state} />,
    language,
  );
}

const meta: Meta = {
  title: 'POS/Checkout/Card Payment',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
};

export default meta;
type Story = StoryObj;

export const Sending: Story = {
  render: () =>
    cardStory({
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: null,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('card-reader-pill')).toHaveTextContent('Bar reader');
    await expect(canvas.getByRole('status')).toHaveTextContent('Sending to reader...');
  },
};

export const Waiting: Story = {
  render: () =>
    cardStory({
      at: 'waiting',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 0,
      timedOut: false,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Waiting for card on Bar reader');
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible();
    expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull();
  },
};

export const WaitingDark: Story = { ...Waiting, globals: { mode: 'dark' } };

export const WaitingTimedOut: Story = {
  render: () =>
    cardStory({
      at: 'waiting',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 0,
      timedOut: true,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible();
  },
};

const waitedTooLong: CardPaymentViewState = {
  at: 'waiting',
  reader: barReader,
  cashier: alice,
  paymentId: 55,
  totalCents: 1335,
  startedAt: 0,
  timedOut: true,
};

export const WaitingOffline: Story = {
  render: () => cardStory(waitedTooLong, 'en', true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('No connection.');
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  },
};

export const WaitingOfflineOnTabletInDutch: Story = {
  render: () => cardStory(waitedTooLong, 'nl', true),
  globals: { viewport: { value: 'tillTablet' } },
};

export const GoingOfflineMovesNothing: Story = {
  render: () => (
    <I18nextProvider i18n={languages.nl}>
      <main className="grid h-dvh grid-cols-2 bg-card">
        {[false, true].map((offline) => (
          <div className="flex h-[600px] flex-col" key={String(offline)}>
            <CardPaymentView
              offline={offline}
              onCancel={noop}
              onDone={noop}
              onRetry={noop}
              state={waitedTooLong}
            />
          </div>
        ))}
      </main>
    </I18nextProvider>
  ),
  play: async ({ canvasElement }) => {
    const tops = within(canvasElement)
      .getAllByRole('button', { name: 'Annuleren' })
      .map((button) => button.getBoundingClientRect().top);
    await expect(tops).toHaveLength(2);
    expect(tops[1]).toBe(tops[0]);
  },
};

export const Declined: Story = {
  render: () =>
    cardStory({
      at: 'declined',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Card payment declined');
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeVisible();
  },
};

export const DeclinedDark: Story = { ...Declined, globals: { mode: 'dark' } };

export const DeclinedInDutch: Story = {
  render: () =>
    cardStory(
      {
        at: 'declined',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
      },
      'nl',
    ),
};

export const ReaderBusy: Story = {
  render: () =>
    cardStory({
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      reason: 'unavailable',
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Reader is busy');
  },
};

export const ReaderNotFound: Story = {
  render: () =>
    cardStory({
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      reason: 'not-found',
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Reader was not found');
  },
};

export const ReaderUnreachable: Story = {
  render: () =>
    cardStory({
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: null,
      totalCents: 1335,
      reason: 'failed',
    }),
};

export const Cancelling: Story = {
  render: () =>
    cardStory({
      at: 'cancelling',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Cancelling payment...');
  },
};

export const VerifyingCancel: Story = {
  render: () =>
    cardStory({
      at: 'verifying-cancel',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 0,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Checking whether the card was charged...',
    );
  },
};

export const ChargedAnyway: Story = {
  render: () =>
    cardStory({
      at: 'paid',
      reader: barReader,
      paymentId: 55,
      totalCents: 1335,
      afterCancel: true,
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('The card was charged anyway');
    await expect(canvas.getByRole('button', { name: 'Done' })).toBeVisible();
  },
};

export const ChargedAnywayDark: Story = { ...ChargedAnyway, globals: { mode: 'dark' } };

const sameSpotStates: CardPaymentViewState[] = [
  { at: 'sending', reader: barReader, cashier: alice, totalCents: 1335, paymentId: null },
  {
    at: 'waiting',
    reader: barReader,
    cashier: alice,
    paymentId: 55,
    totalCents: 1335,
    startedAt: 0,
    timedOut: false,
  },
  { at: 'declined', reader: barReader, cashier: alice, paymentId: 55, totalCents: 1335 },
  { at: 'paid', reader: barReader, paymentId: 55, totalCents: 1335, afterCancel: true },
];

export const EveryStateKeepsItsPlace: Story = {
  render: () => (
    <I18nextProvider i18n={languages.en}>
      <main className="grid h-dvh grid-cols-2 bg-card">
        {sameSpotStates.map((state) => (
          <div className="flex h-[480px] flex-col" key={state.at}>
            <CardPaymentView onCancel={noop} onDone={noop} onRetry={noop} state={state} />
          </div>
        ))}
      </main>
    </I18nextProvider>
  ),
  play: async ({ canvasElement }) => {
    const views = within(canvasElement).getAllByTestId('card-payment');
    const places = views.map((view) => {
      const mark = within(view).getByTestId('status-mark');
      return { top: mark.offsetTop - view.offsetTop, size: mark.offsetHeight };
    });
    await expect(places).toHaveLength(4);
    for (const place of places) expect(place).toEqual(places[0]);
  },
};

export const PickingReader: Story = {
  render: () =>
    screen(<ReaderPicker onClose={noop} onPick={noop} readers={[barReader, terraceReader]} />),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const rows = canvas.getAllByTestId('card-reader-row');
    await expect(rows).toHaveLength(2);
    await expect(rows[0]!).toHaveTextContent('Ready');
    await expect(rows[1]!).toHaveTextContent('Busy');
  },
};

export const PickingReaderDark: Story = { ...PickingReader, globals: { mode: 'dark' } };

const sampleTill = pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]);
const sampleOrder = {
  pointOfSale: sampleTill,
  lines: [
    {
      containerId: 1,
      containerRevision: 1,
      sellerId: 900,
      productId: 10,
      productRevision: 1,
      name: 'Cola',
      unitPriceInclVatCents: 110,
      count: 2,
    },
  ],
};

export const StaffedRailWithCardButton: Story = {
  render: () => (
    <I18nextProvider i18n={languages.en}>
      <div className="relative ml-auto h-dvh w-[392px] bg-card">
        <OrderRail
          checkout={{
            pointOfSale: sampleTill,
            order: sampleOrder,
            buyer: null,
            lockedBuyerName: null,
            isChargingOther: false,
            sale: { at: 'ordering' },
            panel: { shows: 'order' },
            left: null,
            missingCents: 0,
            mayChangeOrder: true,
            isSaleRunning: false,
            idleMsLeft: () => null,
            add: () => true,
            remove: noop,
          }}
          onCheckout={noop}
          onPayByCard={noop}
          onPickBuyer={noop}
        />
      </div>
    </I18nextProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const cardButton = canvas.getByRole('button', { name: 'Pay by card' });
    const checkoutButton = canvas.getByRole('button', { name: 'Charge someone' });
    await expect(cardButton).toBeEnabled();
    expect(Math.round(cardButton.getBoundingClientRect().width)).toBe(72);
    expect(Math.round(cardButton.getBoundingClientRect().height)).toBe(68);
    expect(Math.round(checkoutButton.getBoundingClientRect().height)).toBe(68);
    expect(IDLE_CARD_PAYMENT.at).toBe('idle');
  },
};
