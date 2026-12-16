import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { EURO_SYMBOL } from '../lib/money.pure';
import { Card, CardContent, CardHeader } from './Card';
import { Money } from './Money';
import { SectionLabel } from './PageHeader';

const meta: Meta<typeof Money> = {
  title: 'Primitives/Money',
  component: Money,
};

export default meta;
type Story = StoryObj<typeof Money>;

export const HeroBalance: Story = {
  render: () => (
    <div className="grid max-w-xl gap-4 sm:grid-cols-2">
      <Card>
        <CardHeader>
          <SectionLabel>Current balance</SectionLabel>
        </CardHeader>
        <CardContent>
          <Money cents={4250} data-testid="positive-hero" variant="hero" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <SectionLabel>Negative balance</SectionLabel>
        </CardHeader>
        <CardContent>
          <Money cents={-1250} data-testid="negative-hero" variant="hero" />
        </CardContent>
      </Card>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const positive = canvas.getByTestId('positive-hero');
    const negative = canvas.getByTestId('negative-hero');
    await expect(positive).toHaveTextContent(`${EURO_SYMBOL} 42,50`);
    await expect(positive).toHaveClass('tabular-nums');
    await expect(negative).toHaveTextContent(`-${EURO_SYMBOL} 12,50`);
    await expect(negative).toHaveClass('text-foreground');
  },
};

export const SemanticVariants: Story = {
  render: () => (
    <div className="flex max-w-md flex-col gap-3 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Default (nl-NL)</span>
        <Money cents={1999} data-testid="money-default" />
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Default (en-US)</span>
        <Money cents={123456} data-testid="money-en" locale="en-US" />
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Top-up delta</span>
        <Money cents={1250} data-testid="money-delta-pos" variant="delta" />
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Purchase delta</span>
        <Money cents={-450} data-testid="money-delta-neg" locale="en-US" variant="delta" />
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Outstanding debt</span>
        <Money cents={-850} data-testid="money-debt" variant="debt" />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('money-default')).toHaveTextContent(`${EURO_SYMBOL} 19,99`);
    await expect(canvas.getByTestId('money-en')).toHaveTextContent(`${EURO_SYMBOL}1,234.56`);
    const credit = canvas.getByTestId('money-delta-pos');
    const debit = canvas.getByTestId('money-delta-neg');
    await expect(credit.textContent).toBe(`${EURO_SYMBOL}\u00a012,50`);
    await expect(credit).toHaveClass('text-success');
    await expect(debit.textContent).toBe(`${EURO_SYMBOL}\u00a0−4.50`);
    await expect(debit).toHaveClass('text-foreground');
    await expect(canvas.getByTestId('money-debt')).toHaveClass('text-destructive');
  },
};
