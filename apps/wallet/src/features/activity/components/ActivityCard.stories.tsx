import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import { createSudososI18n } from '@sudosos/i18n';
import { ledgerLocales, type LedgerEntry } from '@sudosos/ledger';
import { Button } from '@sudosos/ui';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ActivityCard, type ActivityCardProps } from './ActivityCard';

const i18n = createSudososI18n(ledgerLocales, { en: { activity: en }, nl: { activity: nl } });

const DAY_SPLIT = [3, 4, 2, 3, 4, 2, 2];
const entries: LedgerEntry[] = DAY_SPLIT.flatMap((size, dayIndex) =>
  Array.from({ length: size }, (_, i) => {
    const id = DAY_SPLIT.slice(0, dayIndex).reduce((a, b) => a + b, 0) + i + 1;
    return {
      key: `transfer-${id}`,
      kind: 'topUp' as const,
      cents: 1000 + id,
      date: `2026-11-${String(28 - dayIndex).padStart(2, '0')}T09:00:00Z`,
      record: {} as never,
    };
  }),
);

const periods = [
  { value: 'all', label: 'All time' },
  { value: '2026-12', label: 'December 2026' },
  { value: '2026-11', label: 'November 2026' },
];

const args: ActivityCardProps = {
  state: 'ready',
  entries,
  page: 1,
  pages: 3,
  periods,
  period: 'all',
  firstPageLink: <Button variant="outline">Go to the first page</Button>,
  onPeriodChange: fn(),
  onPageChange: fn(),
  onOpenEntry: fn(),
  onRetry: fn(),
};

const meta: Meta<typeof ActivityCard> = {
  title: 'Wallet/Activity/ActivityCard',
  component: ActivityCard,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
  args,
};
export default meta;
type Story = StoryObj<typeof ActivityCard>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Activity', level: 1 })).toBeInTheDocument();
    await expect(canvas.getByRole('navigation', { name: 'Pages' })).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { state: 'loading', entries: [] },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Activity', level: 1 })).toBeInTheDocument();
    await expect(canvas.getByRole('combobox', { name: 'Period' })).toBeInTheDocument();
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading activity');
    await expect(canvas.queryByRole('navigation')).toBeNull();
  },
};

export const Empty: Story = {
  args: { entries: [], pages: 1 },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(within(canvasElement).getByText('No activity yet')).toBeInTheDocument();
  },
};

export const Failed: Story = { args: { state: 'failed', entries: [] } };

export const PastEnd: Story = { args: { state: 'pastEnd', entries: [], page: 9 } };

export const LoadingDutch: Story = {
  args: { state: 'loading', entries: [] },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('nl');
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Activiteit laden');
    await i18n.changeLanguage('en');
  },
};

export const StatesShareGeometry: Story = {
  parameters: { a11y: { test: 'off' } },
  render: (props) => (
    <div className="grid gap-8">
      {(['loading', 'ready', 'failed', 'pastEnd'] as const).map((state) => (
        <div key={state} data-testid={state}>
          <ActivityCard {...props} state={state} entries={state === 'ready' ? entries : []} />
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    const card = (state: string) => within(canvas.getByTestId(state)).getByRole('region');
    const loading = card('loading');
    const loaded = card('ready');
    const rect = (el: Element) => el.getBoundingClientRect();
    for (const state of ['ready', 'failed', 'pastEnd']) {
      await expect(rect(card(state)).width).toBeCloseTo(rect(loading).width);
      await expect(rect(card(state)).left).toBeCloseTo(rect(loading).left);
      const title = (el: HTMLElement) => rect(within(el).getByRole('heading', { level: 1 })).top - rect(el).top;
      await expect(title(card(state))).toBeCloseTo(title(loading));
      const trigger = (el: HTMLElement) => rect(within(el).getByRole('combobox')).top - rect(el).top;
      await expect(trigger(card(state))).toBeCloseTo(trigger(loading));
    }
    await expect(rect(loading).height).toBeCloseTo(rect(loaded).height);
    const footer = (el: HTMLElement) => rect(el).bottom - rect(el.querySelector('.border-t:last-child')!).top;
    await expect(footer(loading)).toBeCloseTo(footer(loaded));
  },
};
