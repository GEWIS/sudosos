import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Card, CardContent, CardHeader, CardTitle } from './Card';
import { Money } from './Money';

const meta: Meta = {
  title: 'Primitives/CardTitle',
};

export default meta;
type Story = StoryObj;

function Sample() {
  return (
    <div className="grid max-w-sm gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Quick overview</CardTitle>
        </CardHeader>
        <CardContent>
          <Money cents={1250} variant="hero" locale="en" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Balance</CardTitle>
        </CardHeader>
      </Card>
    </div>
  );
}

async function expectAccentHeading(canvasElement: HTMLElement) {
  const heading = within(canvasElement).getByRole('heading', { name: /quick overview/i });
  const style = getComputedStyle(heading);
  await expect(style.textTransform).toBe('uppercase');
  await expect(heading.textContent).toBe('Quick overview');
}

export const Default: Story = {
  render: () => <Sample />,
  play: ({ canvasElement }) => expectAccentHeading(canvasElement),
};

type Theme = 'sudosos-red' | 'athena-pink-blue' | 'beta-blue' | 'boom-mango' | 'defi-lilac' | 'gepwnage-yellow' | 'grolsch-green' | 'ivv-navy';
type Mode = 'light' | 'dark';

/** One story per theme and mode, so the a11y test checks the accent color contrast in each. */
function themed(theme: Theme, mode: Mode): Story {
  return {
    globals: { theme, mode },
    render: () => <Sample />,
    play: ({ canvasElement }) => expectAccentHeading(canvasElement),
  };
}

export const SudososRedLight = themed('sudosos-red', 'light');
export const SudososRedDark = themed('sudosos-red', 'dark');
export const AthenaPinkBlueLight = themed('athena-pink-blue', 'light');
export const AthenaPinkBlueDark = themed('athena-pink-blue', 'dark');
export const BetaBlueLight = themed('beta-blue', 'light');
export const BetaBlueDark = themed('beta-blue', 'dark');
export const BoomMangoLight = themed('boom-mango', 'light');
export const BoomMangoDark = themed('boom-mango', 'dark');
export const DefiLilacLight = themed('defi-lilac', 'light');
export const DefiLilacDark = themed('defi-lilac', 'dark');
export const GepwnageYellowLight = themed('gepwnage-yellow', 'light');
export const GepwnageYellowDark = themed('gepwnage-yellow', 'dark');
export const GrolschGreenLight = themed('grolsch-green', 'light');
export const GrolschGreenDark = themed('grolsch-green', 'dark');
export const IvvNavyLight = themed('ivv-navy', 'light');
export const IvvNavyDark = themed('ivv-navy', 'dark');
