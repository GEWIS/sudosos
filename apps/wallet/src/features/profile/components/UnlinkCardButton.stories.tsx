import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UnlinkCardButton } from './UnlinkCardButton';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onConfirm = fn();
const onOpenChange = fn();

const meta: Meta<typeof UnlinkCardButton> = {
  title: 'Wallet/Profile/UnlinkCardButton',
  component: UnlinkCardButton,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange,
    pending: false,
    failed: false,
    onConfirm,
    trigger: <button className="h-11" type="button">Unlink card</button>,
  },
  beforeEach: async () => {
    onConfirm.mockClear();
    onOpenChange.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof UnlinkCardButton>;

function confirm(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'Unlink card' });
  const scope = within(dialog);
  return {
    dialog,
    unlink: scope.getByRole('button', { name: 'Unlink' }),
    cancel: scope.getByRole('button', { name: 'Cancel' }),
  };
}

export const Closed: Story = {
  args: { open: false },
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Unlink card' });
    await expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(trigger);
    await expect(onOpenChange).toHaveBeenCalledWith(true);
  },
};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, unlink, cancel } = confirm(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      'Unlink your NFC card? You can no longer pay by tapping it until you link a card again at the till.',
    );
    await waitFor(() => expect(cancel).toBeVisible());
    await userEvent.click(unlink);
    await expect(onConfirm).toHaveBeenCalledOnce();
  },
};

export const OpenAsSheetOnPhone: Story = {
  name: 'Open, as a sheet on a phone',
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    const { dialog, unlink } = confirm(canvasElement);
    await waitFor(() => expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0));
    await expect(unlink.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const { unlink, cancel } = confirm(canvasElement);
    await expect(unlink).toHaveAttribute('aria-busy', 'true');
    await expect(unlink).toHaveAttribute('aria-disabled', 'true');
    await expect(cancel).toBeDisabled();
  },
};

export const Failed: Story = {
  play: async ({ canvasElement }) => {
    const { dialog, unlink } = confirm(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await userEvent.click(unlink);
    await expect(onConfirm).toHaveBeenCalledOnce();
  },
  args: { failed: true },
};
