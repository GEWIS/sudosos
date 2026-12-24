import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ConfirmStep, type ConfirmStepProps } from '../components/fine-rounds/ConfirmStep';
import { DatesStep, type DatesStepProps } from '../components/fine-rounds/DatesStep';
import {
  FineRoundWizardFrame,
  type FineRoundStep,
} from '../components/fine-rounds/FineRoundWizardFrame';
import { ReviewStep, type ReviewStepProps } from '../components/fine-rounds/ReviewStep';
import {
  boxesOf,
  FineRoundStoryFrame,
  LoadedSwap,
  makeCandidate,
  PREVIOUS_ROUND_AT,
} from '../components/fine-rounds/test-kit';
import { UNTOUCHED_DATES } from '../hooks/fine-round.pure';

const FINED = [
  makeCandidate(1, 'Anna', -700, -900, 100),
  makeCandidate(2, 'Bram', -2499, -3000, 400),
  makeCandidate(3, 'Cas', -6000, -6100, 500),
];
const WARNED = [
  makeCandidate(4, 'Eva', 0, -1200, 200),
  makeCandidate(5, 'Gijs', 850, -600, 100),
  makeCandidate(6, 'Noor', null, -800, 100),
];

function Frame({ step, children }: { step: FineRoundStep; children: ReactNode }) {
  return (
    <FineRoundWizardFrame onStepSelect={fn()} step={step}>
      {children}
    </FineRoundWizardFrame>
  );
}

const DATES: DatesStepProps = {
  state: 'loaded',
  newestRoundAt: PREVIOUS_ROUND_AT,
  openedAt: '2026-03-08T12:05:00.000Z',
  draft: UNTOUCHED_DATES,
  errors: {},
  alreadyHandedOut: false,
  onChange: fn(),
  onContinue: fn(),
  onRetry: fn(),
};

const REVIEW: ReviewStepProps = {
  state: 'loaded',
  fined: FINED,
  warned: WARNED,
  measuredInPast: false,
  excludedIds: new Set(),
  onExcludedChange: fn(),
  onRetry: fn(),
  onBack: fn(),
  onContinue: fn(),
};

const CONFIRM: ConfirmStepProps = {
  plan: { fineUserIds: [1, 2, 3], warnUserIds: [4, 5], totalCents: 1000 },
  previousDate: PREVIOUS_ROUND_AT,
  measurementDate: null,
  busy: false,
  failure: null,
  onBack: fn(),
  onConfirm: fn(),
};

function dates(props: Partial<DatesStepProps> = {}) {
  return (
    <Frame step="dates">
      <DatesStep {...DATES} {...props} />
    </Frame>
  );
}

function review(props: Partial<ReviewStepProps> = {}) {
  return (
    <Frame step="review">
      <ReviewStep {...REVIEW} {...props} />
    </Frame>
  );
}

function confirm(props: Partial<ConfirmStepProps> = {}) {
  return (
    <Frame step="confirm">
      <ConfirmStep {...CONFIRM} {...props} />
    </Frame>
  );
}

function SelectableReview() {
  const [excludedIds, setExcludedIds] = useState<ReadonlySet<number>>(new Set());
  return review({ excludedIds, onExcludedChange: setExcludedIds });
}

const meta: Meta = {
  title: 'Backoffice/DebtAndFines/FineRoundWizard',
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

export const Dates: Story = {
  render: () => dates(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText('Previous measurement date')).toHaveValue(
      '01/03/2026 13:34',
    );
    await expect(canvas.getByLabelText('Measurement date')).toHaveValue('08/03/2026 13:05');
    await expect(canvas.getByRole('checkbox', { name: 'Members' })).toBeChecked();
    await expect(canvas.getByRole('checkbox', { name: 'Local users' })).toBeChecked();
  },
};

export const DatesWithoutEarlierRound: Story = {
  render: () => dates({ newestRoundAt: null }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByLabelText('Previous measurement date'),
    ).toHaveValue('');
  },
};

export const DatesMeasuredEarlier: Story = {
  render: () => dates({ draft: { ...UNTOUCHED_DATES, measurementDate: '2026-03-05T18:00' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const top = (label: string) =>
      Math.round(canvas.getByLabelText(label).getBoundingClientRect().top);
    const useNow = await canvas.findByRole('button', { name: 'Use now' });
    await expect(top('Measurement date')).toBe(top('Previous measurement date'));
    await userEvent.click(useNow);
    await expect(DATES.onChange).toHaveBeenCalledWith(UNTOUCHED_DATES);
  },
};

export const DatesInvalid: Story = {
  render: () => dates({ errors: { previousDate: 'beforeNewest', userTypes: 'noTypes' } }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText('Previous measurement date')).toBeInvalid();
    await expect(canvas.getByText('Choose at least one account type.')).toBeVisible();
  },
};

export const DatesAfterAnotherRound: Story = {
  render: () => dates({ alreadyHandedOut: true }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent(
      'A fine round was already handed out at',
    );
  },
};

export const DatesLoading: Story = {
  render: () => dates({ state: 'loading', newestRoundAt: null }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Continue' }),
    ).toBeDisabled();
  },
};

export const DatesFailed: Story = {
  render: () => dates({ state: 'error' }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent(
      'Could not load the last fine round.',
    );
  },
};

export const DatesLoadingToLoadedStability: Story = {
  render: () => (
    <LoadedSwap>
      {(loaded) => dates(loaded ? {} : { state: 'loading', newestRoundAt: null })}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('fine-round-dates');
    const boxes = () =>
      boxesOf([
        canvas.getByTestId('fine-round-dates'),
        canvas.getByRole('checkbox', { name: 'Members' }),
        canvas.getByRole('button', { name: 'Continue' }),
      ]);
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await canvas.findByLabelText('Previous measurement date');
    await expect(boxes()).toEqual(before);
  },
};

export const Review: Story = {
  render: () => <SelectableReview />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fined = within(await canvas.findByTestId('fine-round-fined'));
    const warned = within(canvas.getByTestId('fine-round-warned'));
    await expect(fined.getByText(/^3 of 3 people/)).toBeVisible();
    await userEvent.click(fined.getByRole('checkbox', { name: 'Fine Bram Berg' }));
    await expect(fined.getByText(/^2 of 3 people/)).toHaveTextContent('6,00');
    await userEvent.click(warned.getByRole('checkbox', { name: 'Warn everyone' }));
    await expect(warned.getByText('0 of 3 people')).toBeVisible();
    await expect(fined.getByRole('checkbox', { name: 'Fine Bram Berg' })).not.toBeChecked();
    await expect(warned.getByRole('row', { name: /Noor Berg - / })).toBeVisible();
  },
};

export const ReviewEmpty: Story = {
  render: () => review({ fined: [], warned: [] }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Nobody gets a fine.')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled();
  },
};

export const ReviewLoading: Story = {
  render: () => review({ state: 'loading', fined: [], warned: [] }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Continue' }),
    ).toBeDisabled();
  },
};

export const ReviewFailed: Story = {
  render: () => review({ state: 'error', fined: [], warned: [] }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findAllByText('Could not load who is in debt.')).toHaveLength(2);
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeDisabled();
  },
};

export const ReviewLoadingToLoadedStability: Story = {
  render: () => (
    <LoadedSwap>
      {(loaded) => review(loaded ? {} : { state: 'loading', fined: [], warned: [] })}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('fine-round-fined');
    const boxes = () =>
      boxesOf([
        canvas.getByTestId('fine-round-fined'),
        canvas.getByTestId('fine-round-warned'),
        canvas.getByRole('button', { name: 'Continue' }),
      ]);
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await canvas.findByText('Anna Berg');
    await expect(boxes()).toEqual(before);
  },
};

export const Confirm: Story = {
  render: () => confirm(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Fine 3 people €10,00 in total and warn 2 people'),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Hand out round' })).toBeEnabled();
  },
};

export const ConfirmWithoutFines: Story = {
  render: () => confirm({ plan: { fineUserIds: [], warnUserIds: [4], totalCents: 0 } }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Fine nobody and warn 1 person'),
    ).toBeVisible();
  },
};

export const ConfirmBusy: Story = {
  render: () => confirm({ busy: true }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Working…' }),
    ).toBeDisabled();
  },
};

export const ConfirmRefused: Story = {
  render: () => confirm({ failure: { type: 'refused', reason: 'generic' } }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent(
      'Nothing was handed out and nobody was warned',
    );
  },
};

export const ConfirmConnectionLost: Story = {
  render: () => confirm({ failure: { type: 'unknown' } }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('link', { name: 'Go to fine rounds' }),
    ).toBeVisible();
  },
};
