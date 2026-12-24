import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { OpenTillScreen } from './OpenTillScreen';
import { SignedInScreen } from './SignedInScreen';

const i18n = createSudososI18n({
  en: { 'operator-unlock': en },
  nl: { 'operator-unlock': nl },
});

const noop = () => undefined;

const meta: Meta = {
  title: 'POS/Signed in',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj;

function centerOf(element: HTMLElement) {
  const box = element.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
}

export const SelfService: Story = {
  render: () => (
    <SignedInScreen
      name="Anna Member"
      onLinkCard={noop}
      onOpenSettings={noop}
      onSignOut={noop}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const signOut = canvas.getByRole('button', { name: 'Sign out' }).getBoundingClientRect();
    expect(Math.abs(signOut.x - 1169)).toBeLessThanOrEqual(8);
    expect(Math.abs(signOut.y - 844)).toBeLessThanOrEqual(8);
    expect(signOut.width).toBe(64);
    expect(signOut.height).toBe(64);

    const settings = centerOf(canvas.getByRole('button', { name: 'Settings' }));
    expect(Math.abs(settings.x - 44)).toBeLessThanOrEqual(8);
    expect(Math.abs(settings.y - 977)).toBeLessThanOrEqual(8);
    expect(settings.width).toBeGreaterThanOrEqual(44);
    expect(settings.height).toBeGreaterThanOrEqual(44);

    const card = centerOf(canvas.getByRole('button', { name: 'Link card' }));
    expect(Math.abs(card.x - 132)).toBeLessThanOrEqual(8);
    expect(Math.abs(card.y - 977)).toBeLessThanOrEqual(8);
    expect(card.width).toBeGreaterThanOrEqual(44);
    expect(card.height).toBeGreaterThanOrEqual(44);
  },
};

export const SelfServiceOnTablet: Story = {
  ...SelfService,
  globals: { viewport: { value: 'tillTablet' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Link card' })).toBeVisible();
  },
};

export const StaffedOpen: Story = {
  render: () => <OpenTillScreen onOpenSettings={noop} tillName="Borrel" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Borrel' })).toBeVisible();
    expect(canvas.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(canvas.queryByRole('button', { name: 'Link card' })).toBeNull();

    const settings = centerOf(canvas.getByRole('button', { name: 'Settings' }));
    expect(Math.abs(settings.x - 44)).toBeLessThanOrEqual(8);
    expect(Math.abs(settings.y - 977)).toBeLessThanOrEqual(8);
  },
};

export const StaffedOpenOnTablet: Story = {
  ...StaffedOpen,
  globals: { viewport: { value: 'tillTablet' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Settings' })).toBeVisible();
  },
};
