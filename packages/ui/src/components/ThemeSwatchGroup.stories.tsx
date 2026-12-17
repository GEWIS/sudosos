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
