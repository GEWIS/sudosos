import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TillCard } from './TillCard';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const closed = { open: false, onOpenChange: fn(), pending: false, failed: false };

const meta: Meta<typeof TillCard> = {
  title: 'Wallet/Profile/TillCard',
  component: TillCard,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-3xl">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: {
    state: 'ready',
    number: '7001',
    isMember: true,
    pin: { ...closed, onSubmit: fn() },
    unlink: { ...closed, onConfirm: fn() },
    notice: null,
  },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof TillCard>;

export const Member: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/At the till, type your number/)).toHaveTextContent(
      'At the till, type your number 7001 and your PIN.',
    );
    await expect(canvas.getByRole('status')).toBeEmptyDOMElement();
  },
};

export const Local: Story = {
  args: { number: 'E42', isMember: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/press E first/)).toHaveTextContent(
      'At the till, type your number E42 (press E first) and your PIN.',
    );
  },
};

export const Loading: Story = {
  args: { state: 'loading', number: '' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('status')).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
  },
};

export const WithoutUnlink: Story = {
  name: 'Without the grant to unlink',
  args: { unlink: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button', { name: 'Unlink card' })).toBeNull();
  },
};

export const PinChanged: Story = {
  name: 'Notice: PIN changed',
  args: { notice: 'pinChanged' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Your PIN has changed. Use it at the till from now on.',
    );
  },
};

export const Unlinked: Story = {
  name: 'Notice: card unlinked',
  args: { notice: 'unlinked' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Card unlinked.');
  },
};

export const NoCard: Story = {
  name: 'Notice: no card linked',
  args: { notice: 'noCard' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('No card is linked to your account.');
  },
};

export const NoCardInDutch: Story = {
  name: 'Notice: no card linked, in Dutch at phone width',
  globals: { viewport: { value: 'phone' } },
  args: { notice: 'noCard', number: 'E42', isMember: false },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('status')).toHaveTextContent('Er is geen pas aan je account gekoppeld.');
      await expect(canvas.getByRole('button', { name: 'Pas ontkoppelen' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
