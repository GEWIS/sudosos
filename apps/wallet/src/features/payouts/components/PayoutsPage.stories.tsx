import type { BasePayoutRequestResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '@sudosos/ui';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import type { PayoutCardState } from '../../../components/payouts/payouts.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PayoutBalanceCard } from './PayoutBalanceCard';
import { PayoutList, type PayoutListProps } from './PayoutList';

const i18n = createSudososI18n({ en: { payouts: en }, nl: { payouts: nl } });
const anna = { id: 7, firstName: 'Anna', lastName: 'Jansen' };

const request = (id: number, status: BasePayoutRequestResponse['status'], amount: number): BasePayoutRequestResponse => ({
  id,
  status,
  amount: { amount, currency: 'EUR', precision: 2 },
  createdAt: `2026-0${id}-01T10:00:00Z`,
  updatedAt: `2026-0${id}-02T10:00:00Z`,
  requestedBy: anna,
  closeAccount: false,
});
const requests = [request(4, 'CREATED', 1000), request(3, 'DENIED', 2500), request(2, 'APPROVED', 123456)];

interface PageProps {
  card: PayoutCardState;
  list: PayoutListProps['state'];
  cents: number;
  requests: BasePayoutRequestResponse[];
  pages: number;
  notice: boolean;
}

function Page({ card, list, cents, requests: records, pages, notice }: PageProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <PayoutBalanceCard
        canRequest
        cancelButton={
          <Button className="h-11" variant="outline">
            {t('cancel.action')}
          </Button>
        }
        cents={card === 'loading' || card === 'failed' ? undefined : cents}
        notice={notice ? 'openRequestExists' : null}
        onRequest={fn()}
        onRetry={fn()}
        onView={fn()}
        state={card}
        waiting={card === 'waiting' ? records[0] : null}
      />
      <PayoutList
        firstPageLink={<Button variant="outline">{t('list.firstPage')}</Button>}
        onOpen={fn()}
        onPageChange={fn()}
        onRetry={fn()}
        page={1}
        pages={pages}
        requests={list === 'ready' ? records : []}
        state={list}
      />
    </div>
  );
}

const meta: Meta<typeof Page> = {
  title: 'Wallet/Payouts/Page',
  component: Page,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
  args: { card: 'available', list: 'ready', cents: 2500, requests, pages: 1, notice: false },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof Page>;

export const Loaded: Story = {};
export const Waiting: Story = { args: { card: 'waiting' } };
export const WaitingAfterRefusal: Story = { args: { card: 'waiting', notice: true } };
export const NothingToPayOut: Story = { args: { card: 'nothing', cents: -833 } };
export const OneRequest: Story = { args: { card: 'waiting', requests: requests.slice(0, 1) } };
export const SeveralPages: Story = { args: { pages: 3 } };
export const PastTheLastPage: Story = { args: { list: 'pastEnd' } };

export const Loading: Story = {
  args: { card: 'loading', list: 'loading' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText('€0.00')).toBeNull();
    await expect(canvas.getByText('Loading your balance')).toHaveAttribute('role', 'status');
  },
};

export const Failed: Story = {
  args: { card: 'failed', list: 'failed' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText('€0.00')).toBeNull();
    await expect(canvas.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
  },
};

export const WaitingInDutchOnPhone: Story = {
  args: { card: 'waiting' },
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('nl');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Aanvraag annuleren' })).toBeVisible();
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
    for (const button of canvas.getAllByRole('button')) {
      await expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  },
};

const sameSize: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const heights = (state: string) =>
    within(canvas.getByTestId(state))
      .getAllByRole('region')
      .map((card) => Math.round(card.getBoundingClientRect().height));
  const loading = heights('loading');
  for (const state of ['available', 'waiting', 'nothing', 'failed']) {
    await expect(heights(state), state).toEqual(loading);
  }
};

const everyState: Story['render'] = (args) => (
  <div className="grid gap-10">
    {(['loading', 'available', 'waiting', 'nothing', 'failed'] as const).map((card) => (
      <div data-testid={card} key={card}>
        <Page {...args} card={card} list={card === 'loading' || card === 'failed' ? card : 'ready'} />
      </div>
    ))}
  </div>
);

export const StatesShareGeometry: Story = {
  parameters: { a11y: { test: 'off' } },
  render: everyState,
  play: sameSize,
};

export const StatesShareGeometryOnPhone: Story = {
  parameters: { a11y: { test: 'off' } },
  globals: { viewport: { value: 'phone' } },
  render: everyState,
  play: sameSize,
};
