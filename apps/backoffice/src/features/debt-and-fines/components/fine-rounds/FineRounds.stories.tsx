import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { parseDebtSearch } from '../../hooks/search.pure';
import { FineRoundsCard } from './FineRoundsCard';
import { FineRoundStoryFrame, LoadedSwap, makeFine, makeRound } from './test-kit';

const ROUNDS = [5, 4, 3, 2, 1].map((id) =>
  makeRound(id, id === 5 ? [] : [makeFine(id, 'Anna', 100, { reported: id === 1 })]),
);
const onOpenRound = fn();
const onRetry = fn();

const meta: Meta<typeof FineRoundsCard> = {
  title: 'Backoffice/DebtAndFines/FineRounds',
  component: FineRoundsCard,
  decorators: [
    (Story) => (
      <FineRoundStoryFrame>
        <Story />
      </FineRoundStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    rounds: ROUNDS,
    search: parseDebtSearch({ tab: 'rounds' }),
    trail: [],
    onOpenRound,
    onRetry,
    onSearchChange: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click((await canvas.findAllByText('Tess Treasurer'))[1]!);
    await expect(onOpenRound).toHaveBeenCalledWith(4);
    await expect(canvas.getAllByText('In a report')).toHaveLength(1);
  },
};

export const Loading: Story = {
  args: { state: 'loading', rounds: [] },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByTestId('fine-rounds-loading')).toBeVisible();
  },
};

export const Empty: Story = {
  args: { rounds: [] },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No fine rounds yet.')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', rounds: [] },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => (
    <LoadedSwap>
      {(loaded) => (
        <FineRoundsCard
          {...args}
          rounds={loaded ? ROUNDS : []}
          state={loaded ? 'loaded' : 'loading'}
        />
      )}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('fine-rounds-loading');
    const boxes = () =>
      [canvas.getByTestId('fine-rounds'), canvas.getAllByRole('row')[1]!].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect((await canvas.findAllByText('Tess Treasurer'))[0]).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};
