import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { GEWIS_THEMES, type GewisTheme } from '../themes/theme';
import { ThemeSwatchGroup } from './ThemeSwatchGroup';

const labels: Record<GewisTheme, string> = {
  'sudosos-red': 'SudoSOS red',
  'athena-pink-blue': 'Athena pink and blue',
  'beta-blue': 'Beta blue',
  'boom-mango': 'Boom mango',
  'defi-lilac': 'Defi lilac',
  'gepwnage-yellow': 'Gepwnage yellow',
  'grolsch-green': 'Grolsch green',
  'ivv-navy': 'IVV navy',
};

const meta: Meta<typeof ThemeSwatchGroup> = {
  title: 'Primitives/ThemeSwatchGroup',
  component: ThemeSwatchGroup,
};

export default meta;
type Story = StoryObj<typeof ThemeSwatchGroup>;

function Controlled({ initial }: { initial: GewisTheme }) {
  const [theme, setTheme] = useState(initial);
  return <ThemeSwatchGroup labels={labels} legend="Colour theme" onValueChange={setTheme} value={theme} />;
}

export const Default: Story = {
  render: () => <Controlled initial="sudosos-red" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('radio')).toHaveLength(GEWIS_THEMES.length);
    await userEvent.click(canvas.getByRole('radio', { name: 'Boom mango' }));
    await expect(canvas.getByRole('radio', { name: 'Boom mango' })).toBeChecked();
  },
};

export const EachValue: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      {GEWIS_THEMES.map((theme) => (
        <Controlled initial={theme} key={theme} />
      ))}
    </div>
  ),
};

const swatchColour = (canvasElement: HTMLElement, name: string) =>
  getComputedStyle(within(canvasElement).getByRole('radio', { name })).backgroundColor;

export const DarkMode: Story = {
  name: 'Each swatch shows its own theme in dark mode',
  globals: { theme: 'beta-blue', mode: 'dark' },
  render: () => <Controlled initial="beta-blue" />,
  play: async ({ canvasElement }) => {
    await expect(swatchColour(canvasElement, 'Beta blue')).toBe('rgb(42, 66, 189)');
    await expect(swatchColour(canvasElement, 'IVV navy')).toBe('rgb(128, 0, 32)');
    await expect(swatchColour(canvasElement, 'SudoSOS red')).toBe('rgb(212, 0, 0)');
  },
};

export const LightModeUnderAnotherTheme: Story = {
  name: 'Each swatch shows its own theme while another theme is active',
  globals: { theme: 'beta-blue', mode: 'light' },
  render: () => <Controlled initial="beta-blue" />,
  play: async ({ canvasElement }) => {
    await expect(swatchColour(canvasElement, 'Beta blue')).toBe('rgb(30, 58, 138)');
    await expect(swatchColour(canvasElement, 'SudoSOS red')).toBe('rgb(212, 0, 0)');
  },
};

function ControlledSubset() {
  const [theme, setTheme] = useState<GewisTheme>('gepwnage-yellow');
  return (
    <ThemeSwatchGroup
      labels={labels}
      legend="Colour theme"
      onValueChange={setTheme}
      themes={['sudosos-red', 'gepwnage-yellow', 'grolsch-green']}
      value={theme}
    />
  );
}

export const UnlockedSubset: Story = {
  name: 'Unlocked subset only',
  render: () => <ControlledSubset />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('radio')).toHaveLength(3);
    await expect(canvas.queryByRole('radio', { name: 'Beta blue' })).toBeNull();
    await expect(canvas.getByRole('radio', { name: 'Gepwnage yellow' })).toBeChecked();
    await userEvent.click(canvas.getByRole('radio', { name: 'Grolsch green' }));
    await expect(canvas.getByRole('radio', { name: 'Grolsch green' })).toBeChecked();
  },
};

export const Pending: Story = {
  render: () => (
    <ThemeSwatchGroup
      labels={labels}
      legend="Colour theme"
      onValueChange={() => {}}
      pending
      themes={['sudosos-red', 'grolsch-green']}
      value="grolsch-green"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('radiogroup')).toHaveAttribute('aria-busy', 'true');
    for (const radio of canvas.getAllByRole('radio')) {
      await expect(radio).toBeDisabled();
    }
  },
};
