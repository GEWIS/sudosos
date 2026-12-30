import { createSudososI18n, type SupportedLocale } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import { associates } from './checkout.fixtures';
import { CashierPicker, type CashierPickerProps } from './components/CashierPicker';
import {
  CheckingNotice,
  RecordedNotice,
  RefusedNotice,
  type CheckingNoticeProps,
  type RefusedNoticeProps,
} from './components/SaleNotice';
import { cashierPlaces } from './hooks/cashier-slots.pure';
import en from './locales/en.json';
import nl from './locales/nl.json';

const i18nOf = (language: SupportedLocale) => {
  const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
  void i18n.changeLanguage(language);
  return i18n;
};
const languages = { en: i18nOf('en'), nl: i18nOf('nl') };
const noop = fn();
const picked = fn();
const longName = 'Wilhelmina Alexandra van der Boschkamper';

function members(indexes: number[]) {
  return indexes.map(
    (index) =>
      [100 + index, 'Member', `Number ${index}`, index] as [number, string, string, number],
  );
}
const upTo = (count: number) => Array.from({ length: count }, (_, index) => index);

function screen(content: ReactNode, language: SupportedLocale = 'en') {
  return (
    <I18nextProvider i18n={languages[language]}>
      <main className="relative flex h-dvh flex-col bg-card p-6">{content}</main>
    </I18nextProvider>
  );
}

function picker(props: Partial<CashierPickerProps> = {}, language?: SupportedLocale) {
  return screen(
    <CashierPicker
      failed={false}
      onClose={noop}
      onPick={picked}
      onSignIn={noop}
      places={cashierPlaces(associates(members(upTo(17).filter((index) => index !== 4 && index !== 9))))}
      recordingAs={null}
      refusedFor={null}
      reload={noop}
      {...props}
    />,
    language,
  );
}

const meta: Meta = {
  title: 'POS/Checkout/Sale',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
};

export default meta;
type Story = StoryObj;

function expectInSlots(canvasElement: HTMLElement, slots: number[]) {
  const buttons = within(canvasElement).getAllByTestId('cashier');
  const grid = buttons[0]!.parentElement!;
  const gridBox = grid.getBoundingClientRect();
  const gap = 14;
  const tileHeight = 76;
  const columnWidth = (gridBox.width - gap * 2) / 3;
  for (const [order, slot] of slots.entries()) {
    const button = buttons[order]!;
    expect(Number(button.dataset.slot)).toBe(slot);
    const { x, y, width, height } = button.getBoundingClientRect();
    const expectedX = gridBox.x + (slot % 3) * (columnWidth + gap);
    const expectedY = gridBox.y + Math.floor(slot / 3) * (tileHeight + gap);
    expect(Math.abs(x - expectedX)).toBeLessThanOrEqual(2);
    expect(Math.abs(y - expectedY)).toBeLessThanOrEqual(2);
    expect(Math.abs(width - columnWidth)).toBeLessThanOrEqual(2);
    expect(Math.round(height)).toBe(tileHeight);
  }
}

export const FifteenCashiers: Story = {
  render: () => picker(),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByTestId('cashier')).toHaveLength(15);
    expectInSlots(canvasElement, [0, 1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16]);
  },
};
export const FifteenCashiersDark: Story = { ...FifteenCashiers, globals: { mode: 'dark' } };

export const EmptyFirstSlot: Story = {
  render: () => picker({ places: cashierPlaces(associates(members([1, 2, 3]))) }),
  play: ({ canvasElement }) => expectInSlots(canvasElement, [1, 2, 3]),
};

export const TwentyFourCashiersFit: Story = {
  render: () => picker({ places: cashierPlaces(associates(members(upTo(24)))) }),
  play: async ({ canvasElement }) => {
    const area = within(canvasElement).getByTestId('cashier-names');
    await expect(area.scrollHeight).toBeLessThanOrEqual(area.clientHeight);
  },
};

export const ThirtyCashiersOnTablet: Story = {
  render: () => picker({ places: cashierPlaces(associates(members(upTo(30)))) }),
  globals: { viewport: { value: 'tillTablet' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const area = canvas.getByTestId('cashier-names');
    expect(area.scrollWidth).toBeLessThanOrEqual(area.clientWidth);
    const last = canvas.getByRole('button', { name: 'Member Number 29' });
    last.scrollIntoView();
    await expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      area.getBoundingClientRect().bottom,
    );
    await userEvent.click(last);
    expect(picked).toHaveBeenLastCalledWith(129);
  },
};

const withOthers = cashierPlaces(
  associates(members([0, 1, 4]), [
    [201, 'Wilhelmina Alexandra', 'van der Boschkamper'],
    [202, 'Bob', 'Smit'],
  ]),
);

export const OtherCashiersBelowTheMembers: Story = {
  render: () => picker({ places: withOthers }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = canvas.getByRole('heading', { name: 'Other cashiers' }).getBoundingClientRect();
    const lastMember = canvas.getByRole('button', { name: 'Member Number 4' }).getBoundingClientRect();
    const other = canvas.getByRole('button', { name: longName }).getBoundingClientRect();
    await expect(heading.top).toBeGreaterThanOrEqual(lastMember.bottom);
    expect(other.top).toBeGreaterThanOrEqual(heading.bottom);
  },
};

export const Recording: Story = { render: () => picker({ recordingAs: 101 }) };
export const NamesLoading: Story = { render: () => picker({ places: undefined }) };
export const NamesFailed: Story = { render: () => picker({ places: undefined, failed: true }) };
export const NoCashiers: Story = { render: () => picker({ places: [] }) };

export const LoadingAndLoadedKeepTheSamePlaces: Story = {
  render: () => picker({ places: undefined }),
  play: ({ canvasElement }) => {
    const skeletons = within(canvasElement).getAllByTestId('cashier-skeleton');
    expect(skeletons).toHaveLength(9);
    const gridBox = skeletons[0]!.parentElement!.getBoundingClientRect();
    const gap = 14;
    const tileHeight = 76;
    const columnWidth = (gridBox.width - gap * 2) / 3;
    for (const [index, skeleton] of skeletons.entries()) {
      const { x, y, width, height } = skeleton.getBoundingClientRect();
      const expectedX = gridBox.x + (index % 3) * (columnWidth + gap);
      const expectedY = gridBox.y + Math.floor(index / 3) * (tileHeight + gap);
      expect(Math.abs(x - expectedX)).toBeLessThanOrEqual(2);
      expect(Math.abs(y - expectedY)).toBeLessThanOrEqual(2);
      expect(Math.abs(width - columnWidth)).toBeLessThanOrEqual(2);
      expect(Math.round(height)).toBe(tileHeight);
    }
  },
};

function notACashier(language: SupportedLocale): Story {
  return {
    render: () => picker({ refusedFor: longName }, language),
    play: async ({ canvasElement }) => {
      const message = within(canvasElement).getByRole('alert');
      await expect(message.scrollHeight).toBeLessThanOrEqual(message.clientHeight);
      expectInSlots(canvasElement, [0, 1, 2]);
    },
  };
}
export const NotACashier = notACashier('en');
export const NotACashierInDutch = notACashier('nl');

function refused(props: Partial<RefusedNoticeProps>, language?: SupportedLocale): Story {
  return {
    render: () =>
      screen(
        <RefusedNotice
          buyer="Elias de Wit"
          onClose={noop}
          onSignIn={noop}
          reason="invalid"
          removed={[]}
          {...props}
        />,
        language,
      ),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await expect(canvas.getByRole('alert')).toBeVisible();
      const notice = canvas.getByTestId('sale-notice');
      expect(notice.scrollHeight).toBeLessThanOrEqual(notice.clientHeight);
    },
  };
}

export const InsufficientBalance = refused({ reason: 'insufficient-balance' });
export const TermsNotAccepted = refused({ reason: 'terms' });
export const SignInAgain = refused({ reason: 'sign-in' });
export const Maintenance = refused({ reason: 'maintenance' });
export const Deleted = refused({ reason: 'deleted' });
export const Invalid = refused({});
export const InvalidInDutch = refused({}, 'nl');
export const InvalidLoading = refused({ removed: null });
export const InvalidWithGoneProducts = refused({
  removed: ['Cheese Toastie with Ham and Pineapple', 'Blond', 'Bitterballen (6)'],
});

function checking(
  props: Partial<CheckingNoticeProps>,
  language?: SupportedLocale,
  viewport = 'till',
): Story {
  return {
    render: () =>
      screen(
        <CheckingNotice
          buyer={longName}
          needsSignIn={false}
          onSignIn={noop}
          onStop={noop}
          totalCents={560}
          {...props}
        />,
        language,
      ),
    globals: { viewport: { value: viewport } },
    play: async ({ canvasElement }) => {
      const notice = within(canvasElement).getByTestId('sale-notice');
      await expect(notice.scrollHeight).toBeLessThanOrEqual(notice.clientHeight);
    },
  };
}

export const Checking = checking({});
export const CheckingOffline = checking({ offline: true });
export const CheckingOfflineOnTabletInDutch = checking({ offline: true }, 'nl', 'tillTablet');
export const CheckingNeedsSignIn = checking({ needsSignIn: true });
export const CheckingNeedsSignInOnTabletInDutch = checking({ needsSignIn: true }, 'nl', 'tillTablet');
export const SelfServiceChecking = checking({ onStop: undefined, onSignIn: undefined });

export const SelfServiceRecorded: Story = {
  render: () =>
    screen(<RecordedNotice buyer="Mila Visser" newBalanceCents={780} totalCents={220} />),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('€2.20');
    await expect(canvas.getByRole('status')).toHaveTextContent('€7.80');
  },
};
