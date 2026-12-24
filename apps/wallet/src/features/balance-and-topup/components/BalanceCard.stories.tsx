import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { I18nextProvider } from 'react-i18next';
import { ApiError } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { BalanceCard } from './BalanceCard';
import { BalanceRecovery } from './BalanceRecovery';
import { AmountForm, TopupBlocked } from './Checkout';

const i18n = createSudososI18n({
  en: { 'balance-and-topup': en },
  nl: { 'balance-and-topup': nl },
});
const refresh = fn(async () => undefined);
const limits = { minTopupAmount: 1000, maxBalanceAmount: 15000 };
const form = (balance: number) => (
  <AmountForm balance={balance} limits={limits} start={fn()} refresh={refresh} />
);

const debtForm = <AmountForm debtOnly balance={-833} limits={limits} start={fn()} refresh={refresh} />;
const refuse = async () => {
  throw new ApiError(409, '', { code: 'USER_INACTIVE' });
};
const refusedForm = <AmountForm debtOnly balance={-833} limits={limits} start={refuse} refresh={refresh} />;
const accountFailed = <BalanceRecovery title="Top-up unavailable" action="Retry checkout" onCheck={refresh} />;

const meta: Meta<typeof BalanceCard> = {
  title: 'Wallet/BalanceCard',
  component: BalanceCard,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="mx-auto max-w-[26rem]">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: { topup: true, onRefresh: fn() },
};
export default meta;
type Story = StoryObj<typeof BalanceCard>;

export const Loading: Story = {
  args: { loading: true, fetching: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Your balance' })).toBeVisible();
    await expect(canvas.getByTestId('balance-skeleton')).toBeVisible();
    await expect(canvas.getByText('Top-up amount')).toBeVisible();
    await expect(canvas.queryByText('—')).toBeNull();
    await expect(canvasElement.textContent).not.toMatch(/€|0,00|0\.00/);
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading balance...');
    await expect(canvas.getByRole('button', { name: 'Top up' })).toBeDisabled();
    await expect(canvas.queryByRole('textbox')).toBeNull();
  },
};

export const Loaded: Story = {
  args: { cents: 1250, controls: form(1250) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('balance')).toHaveTextContent('12.50');
    await expect(canvas.queryByTestId('balance-skeleton')).toBeNull();
    await expect(canvas.getByRole('textbox', { name: 'Top-up amount' })).toBeEnabled();
  },
};

export const Zero: Story = {
  name: 'Loaded at zero',
  args: { cents: 0, controls: form(0) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('balance')).toHaveTextContent('0.00');
  },
};

export const Debt: Story = {
  args: { cents: -833, fines: 200, controls: form(-833) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('balance')).toHaveTextContent('8.33');
    await expect(canvas.getByText(/in fines/)).toBeVisible();
  },
};

export const Refreshing: Story = {
  name: 'Refreshing keeps the number',
  args: { cents: 1250, fetching: true, controls: form(1250) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('balance')).toHaveTextContent('12.50');
    await expect(canvas.queryByTestId('balance-skeleton')).toBeNull();
    await expect(canvas.getByRole('status')).toHaveTextContent('Updating...');
  },
};

export const Failed: Story = {
  name: 'Failed before any balance',
  args: { failed: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('balance-skeleton')).toBeNull();
    await expect(canvas.getByRole('alert')).toHaveTextContent('Balance unavailable');
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeEnabled();
  },
};

export const FailedWithLastBalance: Story = {
  name: 'Failed after a balance was shown',
  args: { failed: true, cents: 1250, lastConfirmed: Date.parse('2026-12-16T10:00:00Z') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('balance')).toHaveTextContent('12.50');
    await expect(canvas.getByRole('alert')).toHaveTextContent('Last confirmed');
  },
};

export const TopupUnavailable: Story = {
  name: 'Loaded without top-up',
  args: { cents: 1250, topup: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('balance')).toBeVisible();
  },
};

export const InactiveDebt: Story = {
  name: 'Inactive account with a debt',
  args: { cents: -833, controls: debtForm },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Top-up amount' })).toHaveAttribute('readonly');
    await expect(canvas.getByText('Your account is inactive, so you can only pay off your exact debt.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Top up' })).toBeEnabled();
  },
};

export const InactiveWithoutDebt: Story = {
  name: 'Inactive account without a debt',
  args: { cents: 1250, controls: <TopupBlocked /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('balance')).toHaveTextContent('12.50');
    await expect(canvas.getByText('Your account is inactive, so you cannot add money.')).toBeVisible();
    await expect(canvas.queryByRole('textbox')).toBeNull();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const AccountFailed: Story = {
  name: 'Balance loaded, account not',
  args: { cents: 1250, controls: accountFailed },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Top-up unavailable');
    await expect(canvas.getByRole('button', { name: 'Retry checkout' })).toBeEnabled();
    await expect(canvas.queryByRole('textbox')).toBeNull();
  },
};

function SideBySide({ width }: { width: number }) {
  return (
    <div className="grid gap-6" style={{ width }}>
      <div data-testid="loading-frame"><BalanceCard topup loading fetching onRefresh={refresh} /></div>
      <div data-testid="loaded-frame">
        <BalanceCard topup cents={1250} controls={form(1250)} onRefresh={refresh} />
      </div>
    </div>
  );
}

async function expectNoShift(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const loading = canvas.getByTestId('loading-frame');
  const loaded = canvas.getByTestId('loaded-frame');
  const top = (frame: HTMLElement, element: Element) =>
    element.getBoundingClientRect().top - frame.getBoundingClientRect().top;
  const rect = (element: Element) => element.getBoundingClientRect();
  await expect(rect(loading).height).toBe(rect(loaded).height);
  await expect(rect(loading).width).toBe(rect(loaded).width);
  const placeholder = within(loading).getByTestId('balance-skeleton').parentElement as HTMLElement;
  const amount = within(loaded).getByTestId('balance').parentElement as HTMLElement;
  await expect(rect(placeholder).height).toBe(rect(amount).height);
  await expect(top(loading, placeholder)).toBe(top(loaded, amount));
  await expect(top(loading, within(loading).getByRole('button', { name: 'Top up' }))).toBe(
    top(loaded, within(loaded).getByRole('button', { name: 'Top up' })),
  );
  await expect(top(loading, within(loading).getByText('Top-up amount'))).toBe(
    top(loaded, within(loaded).getByText('Top-up amount')),
  );
  await expect(top(loading, within(loading).getByText('Balance after top-up'))).toBe(
    top(loaded, within(loaded).getByText('Balance after top-up')),
  );
}

export const SameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded cards are the same size (390 px phone)',
  render: () => <SideBySide width={342} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const SameSizeAtDesktopWidth: Story = {
  name: 'Loading and loaded cards are the same size (desktop column)',
  render: () => <SideBySide width={416} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

function InactiveSideBySide({ width }: { width: number }) {
  return (
    <div className="grid gap-6" style={{ width }}>
      <div data-testid="loading-frame"><BalanceCard topup loading fetching onRefresh={refresh} /></div>
      <div data-testid="debt-frame"><BalanceCard topup cents={-833} controls={debtForm} onRefresh={refresh} /></div>
      <div data-testid="refused-frame">
        <BalanceCard topup cents={-833} controls={refusedForm} onRefresh={refresh} />
      </div>
      <div data-testid="blocked-frame">
        <BalanceCard topup cents={1250} controls={<TopupBlocked />} onRefresh={refresh} />
      </div>
      <div data-testid="failed-frame">
        <BalanceCard topup cents={1250} controls={accountFailed} onRefresh={refresh} />
      </div>
    </div>
  );
}

async function expectInactiveSameSize(canvasElement: HTMLElement) {
  const refused = within(within(canvasElement).getByTestId('refused-frame'));
  await userEvent.click(refused.getByRole('button', { name: 'Top up' }));
  await refused.findByText(/^An inactive account can only pay off its exact debt/);
  try {
    for (const [language, action] of [['en', 'Top up'], ['nl', 'Opwaarderen']] as const) {
      await i18n.changeLanguage(language);
      const canvas = within(canvasElement);
      const loading = canvas.getByTestId('loading-frame');
      await within(loading).findByRole('button', { name: action });
      const height = loading.getBoundingClientRect().height;
      for (const frame of ['debt-frame', 'refused-frame', 'blocked-frame', 'failed-frame'])
        await expect(canvas.getByTestId(frame).getBoundingClientRect().height, `${language} ${frame}`).toBe(height);
      const actionTop = (frame: HTMLElement) =>
        within(frame).getByRole('button', { name: action }).getBoundingClientRect().top - frame.getBoundingClientRect().top;
      await expect(actionTop(canvas.getByTestId('debt-frame'))).toBe(actionTop(loading));
      await expect(actionTop(canvas.getByTestId('refused-frame'))).toBe(actionTop(loading));
    }
  } finally {
    await i18n.changeLanguage('en');
  }
}

export const InactiveSameSizeAtPhoneWidth: Story = {
  name: 'Loading and inactive cards are the same size (390 px phone)',
  render: () => <InactiveSideBySide width={342} />,
  play: async ({ canvasElement }) => expectInactiveSameSize(canvasElement),
};

export const InactiveSameSizeAtDesktopWidth: Story = {
  name: 'Loading and inactive cards are the same size (desktop column)',
  render: () => <InactiveSideBySide width={416} />,
  play: async ({ canvasElement }) => expectInactiveSameSize(canvasElement),
};

export const Dutch: Story = {
  name: 'Loading in Dutch',
  args: { loading: true, fetching: true },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(canvas.getByTestId('balance-skeleton')).toBeVisible();
      await expect(canvas.getByRole('status')).toHaveTextContent('Saldo laden...');
      await expect(canvas.getByRole('button', { name: 'Opwaarderen' })).toBeDisabled();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
