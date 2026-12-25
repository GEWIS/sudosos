import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Stripe, StripeElements } from '@stripe/stripe-js';
import { createSudososI18n } from '@sudosos/i18n';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';
import { PaymentDialog } from './PaymentDialog';

const i18n = createSudososI18n({ en, nl });
const confirmPayment = fn();
const mountPlaceholder = (node: HTMLElement) => {
  node.textContent = 'Stripe payment form';
};

const meta: Meta<typeof PaymentDialog> = {
  title: 'Wallet/Checkout/PaymentDialog',
  component: PaymentDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  globals: { viewport: { value: 'phone' } },
  args: {
    focus: fn(),
    onClose: fn(),
    payment: {
      stripe: { confirmPayment } as unknown as Stripe,
      elements: { create: () => ({ mount: mountPlaceholder, destroy: fn() }) } as unknown as StripeElements,
      returnUrl: 'https://sudosos.example.test/pay/request',
      amount: 2500,
    },
  },
  beforeEach: () => {
    confirmPayment.mockReset();
  },
};
export default meta;
type Story = StoryObj<typeof PaymentDialog>;

const pressConfirm = async (canvasElement: HTMLElement) => {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByRole('button', { name: 'Confirm payment' }));
  return page;
};

export const Declined: Story = {
  name: 'A declined card can be replaced in the same form',
  play: async ({ canvasElement }) => {
    confirmPayment.mockResolvedValue({
      error: {
        type: 'card_error',
        message: 'Your card has insufficient funds.',
        payment_intent: { status: 'requires_payment_method' },
      },
    });
    const page = await pressConfirm(canvasElement);
    await expect(await page.findByRole('alert')).toHaveTextContent(
      'Your card has insufficient funds.You have not paid yet.',
    );
    await expect(page.getByRole('button', { name: 'Confirm payment' })).toBeEnabled();
  },
};

export const Incomplete: Story = {
  name: 'Missing details keep the form open',
  play: async ({ canvasElement }) => {
    confirmPayment.mockResolvedValue({ error: { type: 'validation_error' } });
    const page = await pressConfirm(canvasElement);
    await expect(await page.findByRole('alert')).toHaveTextContent('Check the payment details and try again.');
  },
};

export const Confirming: Story = {
  play: async ({ canvasElement }) => {
    confirmPayment.mockReturnValue(new Promise(() => undefined));
    const page = await pressConfirm(canvasElement);
    await expect(page.getByRole('button', { name: 'Confirming…' })).toBeDisabled();
  },
};

export const UnknownOutcome: Story = {
  name: 'An unknown outcome offers a check, not a second payment',
  play: async ({ canvasElement }) => {
    confirmPayment.mockRejectedValue(new Error('Connection interrupted'));
    const page = await pressConfirm(canvasElement);
    const check = await page.findByRole('link', { name: 'Check payment' });
    await waitFor(() => expect(check).toBeVisible());
    await expect(page.queryByRole('button', { name: 'Confirm payment' })).toBeNull();
  },
};
