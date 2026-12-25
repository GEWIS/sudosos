import type { PublicPaymentRequestResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { MissingState, RequestState } from '../hooks/pay-state.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PayPage, type PayPageProps } from './PayPage';

const i18n = createSudososI18n({ en: { 'public-pay': en }, nl: { 'public-pay': nl } });
const onPay = fn();
const onCheck = fn();

const request: PublicPaymentRequestResponse = {
  uuid: '3f0c1f2e-8a55-4b0e-9d5c-2f1f4f1d7a10',
  forDisplayName: 'Anna B.',
  amount: { amount: 2500, currency: 'EUR', precision: 2 },
  description: 'Debt after membership ended',
  expiresAt: '2027-01-08T13:00:00.000Z',
  status: 'PENDING',
};
const longRequest: PublicPaymentRequestResponse = {
  ...request,
  forDisplayName: 'Wilhelmina-Alexandrina van der B.',
  amount: { amount: 1234567, currency: 'EUR', precision: 2 },
  description:
    'Openstaande schuld na het beëindigen van het lidmaatschap, inclusief Donaudampfschifffahrtsgesellschaftskapitaensbar en de barbecue',
};
const shown = (state: RequestState, details = request) => ({ ...state, request: details });
const ready = shown({ kind: 'ready', isRetry: false });

const meta: Meta<typeof PayPage> = {
  title: 'Wallet/PublicPay/PayPage',
  component: PayPage,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="mx-auto max-w-md">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
  globals: { viewport: { value: 'phone' } },
  args: { state: ready, isStarting: false, isChecking: false, onPay, onCheck },
  beforeEach: async () => {
    onPay.mockClear();
    onCheck.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof PayPage>;

const payButton = (canvasElement: HTMLElement) => within(canvasElement).queryByRole('button', { name: /^Pay/ });

const closed = (state: PayPageProps['state'], title: string): Story => ({
  args: { state },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(title)).toBeVisible();
    await expect(payButton(canvasElement)).toBeNull();
  },
});

const checkable = (state: PayPageProps['state'], title: string): Story => ({
  args: { state },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(title)).toBeVisible();
    await expect(payButton(canvasElement)).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Check again' }));
    await expect(onCheck).toHaveBeenCalledOnce();
  },
});

const missing = (kind: MissingState['kind'], title: string) => closed({ kind }, title);

export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Payment request', level: 1 })).toBeVisible();
    await expect(canvas.getByText('Anna B.')).toBeVisible();
    await expect(canvas.getByText('January 8, 2027 at 14:00')).toBeVisible();
    const pay = canvas.getByRole('button', { name: 'Pay €25.00' });
    await expect(pay.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(pay);
    await expect(onPay).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = {
  args: { state: { kind: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Loading the payment request');
    await expect(payButton(canvasElement)).toBeDisabled();
  },
};

export const WithoutDescription: Story = {
  args: { state: shown({ kind: 'ready', isRetry: false }, { ...request, description: null }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText('Description')).toBeNull();
  },
};

export const Starting: Story = {
  args: { isStarting: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Opening payment…' })).toBeDisabled();
  },
};

export const Checking = closed(shown({ kind: 'checking' }), 'Checking your payment');
export const CheckFailed = checkable(shown({ kind: 'check-failed' }), 'Could not check your payment');
export const Processing = checkable(
  shown({ kind: 'underway', isReceived: false, isWatchOver: false }),
  'Your payment is being processed',
);
export const Received = checkable(
  shown({ kind: 'underway', isReceived: true, isWatchOver: false }),
  'Confirming your payment',
);
export const StillProcessing = checkable(
  shown({ kind: 'underway', isReceived: false, isWatchOver: true }),
  'Your payment is still being processed',
);
export const Paid = closed(shown({ kind: 'paid' }), 'Paid');
export const Cancelled = closed(shown({ kind: 'cancelled' }), 'This payment request was cancelled');
export const Expired = closed(shown({ kind: 'expired' }), 'This payment request has expired');
export const NotFound = missing('not-found', 'No payment request found');
export const Unavailable = missing('unavailable', 'Online payment is unavailable');

export const LoadFailed: Story = {
  args: { state: { kind: 'failed' } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Try again' }));
    await expect(onCheck).toHaveBeenCalledOnce();
  },
};

export const NotCompleted: Story = {
  name: 'A payment that did not complete can be tried again',
  args: { state: shown({ kind: 'ready', isRetry: true }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Your payment was not completed')).toBeVisible();
    await expect(payButton(canvasElement)).toBeEnabled();
  },
};

export const FormBlocked: Story = {
  args: { problem: 'form-blocked' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('The payment form did not load');
    await expect(payButton(canvasElement)).toBeEnabled();
  },
};

export const NotStarted: Story = { args: { problem: 'not-started' } };
export const InProgressElsewhere: Story = { args: { problem: 'in-progress' } };
export const NotOnline: Story = { args: { problem: 'not-online' } };

export const Blocked: Story = {
  args: { problem: 'blocked' },
  play: async ({ canvasElement }) => {
    const mail = within(canvasElement).getByRole('link');
    await expect(mail.getAttribute('href')).toMatch(/^mailto:/);
    await expect(mail.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expect(payButton(canvasElement)).toBeNull();
  },
};

export const DutchLongText: Story = {
  name: 'Dutch with long text on a narrow phone',
  args: { state: shown({ kind: 'ready', isRetry: true }, longRequest) },
  decorators: [
    (Story) => (
      <div className="w-[17rem]" data-testid="narrow">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('heading', { name: 'Betaalverzoek' })).toBeVisible();
      const frame = canvas.getByTestId('narrow');
      await expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth);
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const SameSize: Story = {
  name: 'Loading and loaded have the same size',
  parameters: { a11y: { test: 'off' } },
  render: (args) => (
    <div className="grid gap-10">
      <div data-testid="loading">
        <PayPage {...args} state={{ kind: 'loading' }} />
      </div>
      <div data-testid="loaded">
        <PayPage {...args} state={ready} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const measure = (testId: string) => {
      const frame = within(canvasElement).getByTestId(testId);
      const origin = frame.getBoundingClientRect();
      return ['h1', 'dl', 'button'].map((selector) => {
        const box = frame.querySelector(selector)!.getBoundingClientRect();
        return [box.top - origin.top, box.height];
      });
    };
    await expect(measure('loading')).toEqual(measure('loaded'));
  },
};
