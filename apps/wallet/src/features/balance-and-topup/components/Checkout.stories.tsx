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
  args: { balance: -833, start: fn(), refresh: fn() },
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
