import type { UserSearchResponse } from '@sudosos/api';
import { createSudososI18n, type SupportedLocale } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { foundBuyer } from './checkout.fixtures';
import { BuyerPicker, type BuyerPickerProps } from './components/BuyerPicker';
import { CardGuard } from './components/CardGuard';
import en from './locales/en.json';
import nl from './locales/nl.json';

const i18nOf = (language: SupportedLocale) => {
  const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
  void i18n.changeLanguage(language);
  return i18n;
};
const languages = { en: i18nOf('en'), nl: i18nOf('nl') };

const DAY = 24 * 60;
const buyers = [
  foundBuyer(20, 'Elias', 'de Wit', { nickname: 'Eli', memberId: 13, minutesAgo: 2 }),
  foundBuyer(21, 'Robin', 'Smit', { memberId: 12001, minutesAgo: 8, ofAge: false }),
  foundBuyer(22, 'Wilhelmina Alexandra', 'van der Boschkamper', {
    nickname: 'Willemijntje',
    memberId: 11456,
    minutesAgo: 25,
    ofAge: false,
    products: [
      { name: 'Cola Zero', amount: 3 },
      { name: 'Cheese Toastie with Ham and Pineapple', amount: 2 },
      { name: 'Bitterballen (6)', amount: 1 },
    ],
  }),
  foundBuyer(23, 'Tess', 'Vos', { memberId: 12500, minutesAgo: 3 * 60, acceptedToS: 'NOT_ACCEPTED' }),
  foundBuyer(24, 'Zoë', 'Jansen', { memberId: 11002, minutesAgo: DAY }),
  foundBuyer(25, 'Eline', 'Bakker', { memberId: 11003, minutesAgo: 8 * DAY }),
  foundBuyer(26, 'External', 'Guest'),
  ...Array.from({ length: 13 }, (_, index) =>
    foundBuyer(30 + index, 'Member', `Number ${index + 1}`, { memberId: 10_000 + index, minutesAgo: (10 + index) * DAY }),
  ),
];

const picked = fn();
const closed = fn();

function picker(props: Partial<BuyerPickerProps>, language: SupportedLocale = 'en') {
  return (
    <I18nextProvider i18n={languages[language]}>
      <main className="relative h-dvh bg-card">
        <CardGuard />
        <BuyerPicker
          buyers={buyers}
          failed={false}
          onClose={closed}
          onPick={picked}
          onSearch={fn()}
          reload={fn()}
          search=""
          searched=""
          {...props}
        />
      </main>
    </I18nextProvider>
  );
}

function boxOf(element: Element) {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

const meta: Meta = {
  title: 'POS/Buyer picker',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
};

export default meta;
type Story = StoryObj;

function latestBuyers(language: SupportedLocale): Story {
  const texts = (language === 'en' ? en : nl).buyers;
  return {
    render: () => picker({}, language),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      expect(boxOf(canvas.getByRole('button', { name: texts.close }))).toEqual({ x: 67, y: 75, width: 56, height: 48 });
      expect(boxOf(canvas.getByRole('textbox'))).toEqual({ x: 139, y: 75, width: 195, height: 48 });
      expect(boxOf(canvas.getByRole('button', { name: texts.noOne }))).toEqual({ x: 350, y: 75, width: 145, height: 48 });
      for (const [index, row] of canvas.getAllByTestId('buyer-row').entries()) {
        expect(boxOf(row)).toEqual({ x: 67, y: 143 + 64 * index, width: 786, height: 52 });
      }
      for (const text of [canvas.getByRole('button', { name: texts.noOne }), ...canvas.getAllByTestId('buyer-row')]) {
        expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
        expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
      }
      await expect(canvas.getAllByLabelText(texts.under18)).toHaveLength(2);
    },
  };
}

export const LatestBuyers = latestBuyers('en');
export const LatestBuyersInDutch = latestBuyers('nl');
export const LatestBuyersDark: Story = {
  render: () => picker({}),
  globals: { mode: 'dark' },
};

export const LatestBuyersOnTablet: Story = {
  render: () => picker({}),
  globals: { viewport: { value: 'tillTablet' } },
  play: async () => {
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
  },
};

export const Loading: Story = {
  render: () => picker({ buyers: undefined, searched: undefined }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Loading buyers')).toBeInTheDocument();
  },
};

export const SlowSearch: Story = {
  render: () => picker({ search: 'zoe', searched: '' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText('Searching')).toBeVisible());
    expect(canvas.getAllByTestId('buyer-row')).toHaveLength(buyers.length);
  },
};

export const NobodyFound: Story = {
  render: () => picker({ buyers: [], search: 'O’Brien & zn', searched: 'O’Brien & zn' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Nobody found for “O’Brien & zn”.')).toBeVisible();
  },
};

export const NobodyFoundForALongText: Story = {
  render: () => picker({ buyers: [], search: 'x'.repeat(100), searched: 'x'.repeat(100) }),
  play: async ({ canvasElement }) => {
    const message = within(canvasElement).getByText(/^Nobody found/);
    await expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth);
  },
};

export const NoRecentBuyers: Story = {
  render: () => picker({ buyers: [] }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Nobody bought here recently/)).toBeVisible();
  },
};

export const FailedSearch: Story = {
  render: () => picker({ buyers: undefined, searched: undefined, failed: true, search: 'eli' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Try again' })).toBeVisible();
  },
};

function LoadingSwap() {
  const [found, setFound] = useState<UserSearchResponse[]>();
  return (
    <>
      {picker({ buyers: found, searched: found && '' })}
      <button className="fixed top-0 left-0" onClick={() => setFound(buyers)} type="button">
        Finish loading
      </button>
    </>
  );
}

export const LoadingAndLoadedKeepTheSameSize: Story = {
  render: () => <LoadingSwap />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const before = canvas.getAllByTestId('buyer-skeleton').map(boxOf);
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    const after = canvas.getAllByTestId('buyer-row').map(boxOf);
    await expect(after.slice(0, before.length)).toEqual(before);
  },
};

const searches = fn<(search: string) => void>();

function SearchingPicker() {
  const [search, setSearch] = useState('');
  searches(search);
  return picker({ search, searched: search.trim(), onSearch: setSearch });
}

export const CardInTheSearchField: Story = {
  render: () => <SearchingPicker />,
  play: async ({ canvasElement }) => {
    picked.mockClear();
    const field = within(canvasElement).getByRole('textbox');
    expect(field).toHaveFocus();
    await userEvent.keyboard('eli');
    await userEvent.keyboard('nfc04a1b2c3{Enter}');
    await expect(field).toHaveValue('eli');
    expect(searches).toHaveBeenLastCalledWith('eli');
    expect(picked).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(picked).toHaveBeenCalledWith(expect.objectContaining({ name: 'Elias de Wit' }));
  },
};

export const NewResultsStartAtTheTop: Story = {
  render: () => <SearchingPicker />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = () => canvas.getByTestId('buyer-results');
    list().scrollTop = 300;
    await expect(list().scrollTop).toBeGreaterThan(0);
    await userEvent.type(canvas.getByRole('textbox'), 'e');
    await waitFor(() => expect(list().scrollTop).toBe(0));
  },
};

export const ClosesWithEscape: Story = {
  render: () => picker({}),
  play: async () => {
    closed.mockClear();
    await userEvent.tab();
    await userEvent.keyboard('{Escape}');
    await expect(closed).toHaveBeenCalledTimes(1);
  },
};
