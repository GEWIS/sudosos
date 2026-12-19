import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { I18nextProvider } from 'react-i18next';
import { createSudososI18n } from '@sudosos/i18n';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { AmountForm } from './Checkout';

const i18n = createSudososI18n({
  en: { 'balance-and-topup': en },
  nl: { 'balance-and-topup': nl },
});
const meta: Meta<typeof AmountForm> = {
  title: 'Wallet/Checkout',
  component: AmountForm,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    balance: -833,
    limits: { minTopupAmount: 1000, maxBalanceAmount: 15000 },
    start: fn(),
    refresh: fn(),
  },
};
export default meta;
export const CustomDebt: StoryObj<typeof AmountForm> = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', { name: 'Top-up amount' });
    const submit = canvas.getByRole('button', { name: 'Top up' });
    await expect(input).toHaveValue('8.33');
    await userEvent.clear(input);
    await expect(submit).toBeDisabled();
    await userEvent.type(input, '10,00');
    await canvas.findByText(/1\.67/);
    await userEvent.click(canvas.getByRole('button', { name: 'Clear debt' }));
    await expect(input).toHaveValue('8.33');
    await userEvent.click(submit);
    await expect(args.start).toHaveBeenCalledWith(833);
  },
};

export const VerifyingPayment: StoryObj<typeof AmountForm> = {
  args: {
    balance: 2300,
    verification: { amount: 2000, status: 'PENDING', startSeparate: fn() },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', { name: 'Top-up amount' });
    await expect(input).toHaveValue('20.00');
    await expect(input).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Verifying payment…' })).toBeDisabled();
    await expect(canvas.getByTestId('balance')).toHaveTextContent('23.00');
    await userEvent.click(canvas.getByRole('button', { name: 'Start a separate top-up' }));
    await expect(args.verification?.startSeparate).toHaveBeenCalledOnce();
  },
};

export const UnconfirmedPayment: StoryObj<typeof AmountForm> = {
  args: {
    balance: 2300,
    start: fn(async () => {
      throw new Error('Connection interrupted');
    }),
    refresh: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Top up' }));
    await expect(await canvas.findByRole('status')).toHaveTextContent('Payment not confirmed');
    await userEvent.click(canvas.getByRole('button', { name: 'Update activity' }));
    await canvas.findByText('Check again or contact support before paying again.');
    await expect(args.refresh).toHaveBeenCalledOnce();
    await expect(args.start).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole('button', { name: 'Start a separate top-up' }));
    await expect(canvas.getByRole('textbox', { name: 'Top-up amount' })).toBeEnabled();
    await expect(args.start).toHaveBeenCalledOnce();
  },
};

export const LiveLimitValidation: StoryObj<typeof AmountForm> = {
  args: {
    balance: -833,
    limits: { minTopupAmount: 1000, maxBalanceAmount: 15000 },
    start: fn(),
    refresh: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', { name: 'Top-up amount' });
    const submit = canvas.getByRole('button', { name: 'Top up' });
    await userEvent.clear(input);
    await userEvent.type(input, '8.32');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAccessibleDescription(/too low.*10\.00.*8\.33/);
    await expect(submit).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, '158.34');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAccessibleDescription(/too high.*158\.33.*150\.00/);
    await expect(submit).toBeDisabled();
    await expect(args.start).not.toHaveBeenCalled();
  },
};

export const NearCapDefault: StoryObj<typeof AmountForm> = {
  args: {
    balance: 14000,
    limits: { minTopupAmount: 1000, maxBalanceAmount: 15000 },
    start: fn(),
    refresh: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Top-up amount' })).toHaveValue('10.00');
    await expect(canvas.getByRole('button', { name: 'Top up' })).toBeEnabled();
  },
};

export const BalanceAtCap: StoryObj<typeof AmountForm> = {
  args: {
    balance: 15000,
    limits: { minTopupAmount: 1000, maxBalanceAmount: 15000 },
    start: fn(),
    refresh: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Top-up amount' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Top up' })).toBeDisabled();
    await expect(canvas.getByText(/150\.00/)).toBeVisible();
  },
};
