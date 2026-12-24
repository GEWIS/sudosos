import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  ConfirmCostsStep,
  type ConfirmCostsStepProps,
} from '../components/administrative-costs/ConfirmCostsStep';
import {
  CostCandidatesStep,
  type CostCandidatesStepProps,
} from '../components/administrative-costs/CostCandidatesStep';
import {
  CostsDoneStep,
  type CostsDoneStepProps,
} from '../components/administrative-costs/CostsDoneStep';
import { CostsWizardFrame } from '../components/administrative-costs/CostsWizardFrame';
import {
  boxesOf,
  euros,
  FineRoundStoryFrame,
  LoadedSwap,
} from '../components/fine-rounds/test-kit';

const candidate = (id: number, firstName: string, lastName: string, cents: number) => ({
  id,
  firstName,
  lastName,
  balance: euros(cents),
  lastActivityAt: '2023-05-04T12:00:00.000Z',
  chargeAmount: euros(Math.min(cents, 1000)),
});

const USERS = {
  notification: [
    candidate(11, 'Hanna', 'Haan', 2500),
    candidate(12, 'Olaf', 'Olie', 3000),
    candidate(13, 'Maximiliaan', 'van den Oudenhoven-Schimmelpenninck', 1250),
  ],
  handout: [
    candidate(21, 'Jet', 'Jansen', 400),
    candidate(22, 'Kees', 'Kool', 3000),
    candidate(23, 'Mila', 'Mol', 600),
  ],
};

const onRetry = fn();

function List({ kind = 'notification', ...props }: Partial<CostCandidatesStepProps>) {
  const [excludedIds, setExcludedIds] = useState<ReadonlySet<number>>(new Set());
  return (
    <CostsWizardFrame onStepSelect={fn()} step={kind}>
      <CostCandidatesStep
        excludedIds={excludedIds}
        kind={kind}
        onBack={kind === 'handout' ? fn() : undefined}
        onContinue={fn()}
        onExcludedChange={setExcludedIds}
        onRetry={onRetry}
        state="loaded"
        users={USERS[kind]}
        {...props}
      />
    </CostsWizardFrame>
  );
}

function confirm(props: Partial<ConfirmCostsStepProps> = {}) {
  return (
    <CostsWizardFrame onStepSelect={fn()} step="confirm">
      <ConfirmCostsStep
        busy={false}
        error={null}
        onBack={fn()}
        onConfirm={fn()}
        plan={{
          notificationUserIds: [11, 12],
          handoutUserIds: [21, 22, 23],
          totalCents: 2000,
          feeCents: 1000,
        }}
        {...props}
      />
    </CostsWizardFrame>
  );
}

function done(outcome: CostsDoneStepProps['outcome']) {
  return (
    <CostsWizardFrame locked onStepSelect={fn()} step="confirm">
      <CostsDoneStep
        onRetryNotifications={fn()}
        outcome={outcome}
        retryError={null}
        retrying={false}
      />
    </CostsWizardFrame>
  );
}

const meta: Meta = {
  title: 'Backoffice/DebtAndFines/AdministrativeCostsWizard',
  decorators: [
    (Story) => (
      <FineRoundStoryFrame>
        <Story />
      </FineRoundStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
};

export default meta;
type Story = StoryObj;

export const Notification: Story = {
  render: () => <List />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const olaf = await canvas.findByRole('checkbox', { name: 'Select Olaf Olie' });
    await expect(olaf).toBeChecked();
    olaf.focus();
    await userEvent.keyboard(' ');
    const toggled = canvas.getByRole('checkbox', { name: 'Select Olaf Olie' });
    await expect(toggled).not.toBeChecked();
    await expect(toggled).toHaveFocus();
    await expect(canvas.getByText('2 of 3 selected')).toBeVisible();
  },
};

export const Handout: Story = { render: () => <List kind="handout" /> };

export const Loading: Story = {
  render: () => <List state="loading" users={[]} />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Continue' }),
    ).toBeDisabled();
  },
};

export const Empty: Story = { render: () => <List kind="handout" users={[]} /> };

export const Failed: Story = {
  render: () => <List kind="handout" state="error" users={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Could not load who gets a handout.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const LoadingToLoadedStability: Story = {
  render: () => (
    <LoadedSwap>
      {(loaded) => (
        <List
          kind="handout"
          state={loaded ? 'loaded' : 'loading'}
          users={loaded ? USERS.handout : []}
        />
      )}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('administrative-costs-handout-loading');
    const boxes = () =>
      boxesOf([
        canvas.getByTestId('administrative-costs-handout'),
        canvasElement.querySelector('tbody tr')!,
        canvas.getByRole('button', { name: 'Continue' }),
      ]);
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByText('Kees Kool')).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};

export const Confirm: Story = {
  render: () => confirm(),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        'Notify 2 people and take €20,00 in total from 3 people',
      ),
    ).toBeVisible();
  },
};

export const ConfirmRefused: Story = { render: () => confirm({ error: 'validation' }) };

export const ConfirmUnknown: Story = { render: () => confirm({ error: 'network' }) };

export const Done: Story = {
  render: () =>
    done({
      handout: { handedOutCount: 2, skippedCount: 1, totalCents: 1400 },
      notification: { requestedIds: [11, 12], notNotifiedIds: [], failed: false },
    }),
};

export const NotificationsFailed: Story = {
  render: () =>
    done({
      handout: { handedOutCount: 3, skippedCount: 0, totalCents: 2000 },
      notification: { requestedIds: [11, 12], notNotifiedIds: null, failed: true },
    }),
};
