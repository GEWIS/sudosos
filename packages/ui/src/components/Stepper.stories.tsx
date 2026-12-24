import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { Stepper } from './Stepper';

const steps = [
  { id: 'dates', label: 'Dates' },
  { id: 'review', label: 'Review' },
  { id: 'confirm', label: 'Confirm' },
] as const;

function Controlled({ initial, canGoBack }: { initial: string; canGoBack: boolean }) {
  const [currentId, setCurrentId] = useState(initial);
  return (
    <Stepper
      completedLabel="done"
      currentId={currentId}
      label="Progress"
      onStepSelect={canGoBack ? setCurrentId : undefined}
      steps={steps}
    />
  );
}

const meta: Meta<typeof Stepper> = { title: 'Primitives/Stepper', component: Stepper };

export default meta;
type Story = StoryObj<typeof Stepper>;

export const FirstStep: Story = {
  render: () => <Controlled canGoBack initial="dates" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [first, second] = canvas.getAllByRole('listitem');
    await expect(first).toHaveAttribute('aria-current', 'step');
    await expect(second).not.toHaveAttribute('aria-current');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const GoesBackToCompletedSteps: Story = {
  render: () => <Controlled canGoBack initial="review" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: /Confirm/ })).toBeNull();
    const dates = canvas.getByRole('button', { name: /Dates \(done\)/ });
    await userEvent.tab();
    await expect(dates).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getAllByRole('listitem')[0]).toHaveAttribute('aria-current', 'step');
  },
};

export const ReadOnly: Story = {
  render: () => <Controlled canGoBack={false} initial="confirm" />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};
