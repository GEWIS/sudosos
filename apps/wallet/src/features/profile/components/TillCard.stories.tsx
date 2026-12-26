import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TillCard } from './TillCard';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onPinOpenChange = fn();
const onUnlinkOpenChange = fn();

const meta: Meta<typeof TillCard> = {
  title: 'Wallet/Profile/TillCard',
  component: TillCard,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-md">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: {
    state: 'ready',
    number: '7001',
    isMember: true,
    pin: { open: false, onOpenChange: onPinOpenChange, pending: false, failed: false, onSubmit: fn() },
    unlink: { open: false, onOpenChange: onUnlinkOpenChange, pending: false, failed: false, onConfirm: fn() },
    notice: null,
  },
  beforeEach: async () => {
    onPinOpenChange.mockClear();
    onUnlinkOpenChange.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof TillCard>;

export const Member: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('term')).toHaveTextContent('Member number');
    await expect(canvas.getByRole('definition')).toHaveTextContent('7001');
    const pin = canvas.getByRole('button', { name: 'Change PIN' });
    const unlink = canvas.getByRole('button', { name: 'Unlink card' });
    await expect(pin.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expect(unlink.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expect(canvas.queryByRole('status')).toBeNull();
    await userEvent.click(pin);
    await expect(onPinOpenChange).toHaveBeenCalledWith(true);
    await userEvent.click(unlink);
    await expect(onUnlinkOpenChange).toHaveBeenCalledWith(true);
  },
};

export const Local: Story = {
  args: { number: 'E42', isMember: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('term')).toHaveTextContent('Number');
    await expect(canvas.getByRole('definition')).toHaveTextContent('E42');
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
  },
};

export const Loading: Story = {
  args: { state: 'loading', number: '' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('status')).toBeNull();
    await expect(canvas.getByRole('term')).toHaveTextContent('Member number');
    await expect(canvas.queryByText('7001')).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Unlink card' })).toBeDisabled();
  },
};

export const PinChanged: Story = {
  args: { notice: 'pinChanged' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Your PIN has changed. Use it at the till from now on.',
    );
  },
};

export const Dutch: Story = {
  args: { number: 'E42', isMember: false },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('heading', { name: 'Betalen aan de kassa' })).toBeVisible();
      await expect(canvas.getByRole('term')).toHaveTextContent('Nummer');
      await expect(canvas.getByRole('definition')).toHaveTextContent('E42');
      await expect(canvas.getByRole('button', { name: 'Pincode wijzigen' })).toBeVisible();
      await expect(canvas.getByRole('button', { name: 'Pas ontkoppelen' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
