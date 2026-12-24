import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { QrCode } from './QrCode';

const meta: Meta<typeof QrCode> = {
  title: 'Primitives/QrCode',
  component: QrCode,
  args: {
    value: 'https://sudosos.gewis.nl/pair?session=2f1c9d0e-7a54-4a6e-9f51-0c6f5f0b1c11',
    label: 'QR code to pair this till',
  },
};

export default meta;
type Story = StoryObj<typeof QrCode>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const code = within(canvasElement).getByRole('img', { name: 'QR code to pair this till' });
    await expect(code).toBeVisible();
    const { width, height } = code.getBoundingClientRect();
    await expect(width).toBe(height);
  },
};

export const StaysWhiteInDarkMode: Story = {
  globals: { mode: 'dark' },
  play: async ({ canvasElement }) => {
    const background = within(canvasElement).getByRole('img').querySelector('path');
    await expect(background).toHaveAttribute('fill', '#ffffff');
  },
};
