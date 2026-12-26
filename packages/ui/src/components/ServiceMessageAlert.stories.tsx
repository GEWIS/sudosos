import type { Meta, StoryObj } from '@storybook/react-vite';
import { Suspense } from 'react';
import { expect, within } from 'storybook/test';
import { ServiceMessageAlert } from './ServiceMessageAlert';

const rendererLoadTimeoutMs = 10_000;

const meta: Meta<typeof ServiceMessageAlert> = {
  title: 'Primitives/ServiceMessageAlert',
  component: ServiceMessageAlert,
  decorators: [
    (Story) => (
      <Suspense fallback={null}>
        <Story />
      </Suspense>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof ServiceMessageAlert>;

export const OneLine: Story = {
  args: { message: 'Top-ups are **down**. See [gewis.nl](https://gewis.nl).' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const banner = await canvas.findByRole('status', {}, { timeout: rendererLoadTimeoutMs });
    await expect(banner).toHaveTextContent('Top-ups are down. See gewis.nl.');
    await expect(canvas.getByText('down').tagName).toBe('STRONG');
    await expect(canvas.getByRole('link', { name: 'gewis.nl' })).toHaveAttribute('href', 'https://gewis.nl');
  },
};

export const UntrustedAndOversizedMarkup: Story = {
  args: {
    message:
      '# Maintenance tonight\n\nFrom 20:00.\n\n![logo](https://gewis.nl/logo.png)\n\n<b>raw</b> [run](javascript:alert(1))',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByText('Maintenance tonight', {}, { timeout: rendererLoadTimeoutMs });
    await expect(heading.tagName).toBe('P');
    await expect(getComputedStyle(heading).fontSize).toBe(getComputedStyle(canvas.getByText('From 20:00.')).fontSize);
    await expect(canvas.queryByRole('heading')).toBeNull();
    await expect(canvas.queryByRole('img')).toBeNull();
    await expect(canvas.queryByRole('link')).toBeNull();
    await expect(canvas.getByText(/<b>raw<\/b>/)).toBeVisible();
  },
};

export const LongTextOnPhone: Story = {
  args: {
    message: `${'Topping up does not work at the moment, because our payment provider has an outage. '.repeat(3)}\n\nhttps://status.example.com/${'incident'.repeat(12)}`,
  },
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const banner = await canvas.findByRole('status', {}, { timeout: rendererLoadTimeoutMs });
    await expect(banner.scrollWidth).toBeLessThanOrEqual(banner.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
