import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import { TermsPayoutChoices } from './TermsPayout';

const i18n = createSudososI18n(
  collectFeatureLocales(
    import.meta.glob<{ default: LocaleTree }>('../../features/payouts/locales/*.json', { eager: true }),
  ),
);
const onChoose = fn();

const meta: Meta<typeof TermsPayoutChoices> = {
  title: 'Wallet/Payouts/TermsChoices',
  component: TermsPayoutChoices,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="mx-auto max-w-2xl">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
  args: { state: 'choices', notice: null, onChoose, onRetry: fn() },
  beforeEach: async () => {
    onChoose.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof TermsPayoutChoices>;

export const Choices: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Disagree and request a payout' }));
    await expect(onChoose).toHaveBeenLastCalledWith('declineTerms');
    await userEvent.click(canvas.getByRole('button', { name: 'Disagree, request a payout and close my account' }));
    await expect(onChoose).toHaveBeenLastCalledWith('closeAccount');
  },
};

export const ChoicesInDutchOnPhone: Story = {
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('nl');
    const canvas = within(canvasElement);
    const button = await canvas.findByRole('button', { name: /mijn account sluiten/ });
    await expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
  },
};

export const NoBalance: Story = {
  args: { state: 'contact' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};
export const InDebt: Story = {
  args: { state: 'debt' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
    await expect(within(canvasElement).getByText(/Pay off your debt first/)).toBeVisible();
  },
};
export const Loading: Story = { args: { state: 'loading' } };
export const Failed: Story = { args: { state: 'failed' } };
