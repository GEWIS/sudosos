import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { parseDebtSearch } from '../../hooks/search.pure';
import { ActiveDebtorsCard, type ActiveDebtorsCardProps } from '../debtors/ActiveDebtorsCard';
import { ReminderDialogContent } from '../debtors/ReminderDialog';
import { ANNA, BRAM, DebtStoryFrame, LoadedSwap, makeDebtor } from '../debtors/test-kit';
import { FineRoundsCard, type FineRoundsCardProps } from '../fine-rounds/FineRoundsCard';
import { makeFine, makeRound } from '../fine-rounds/test-kit';
import type { DebtListState } from '../shared/DebtListCard';
import { FinesActions } from './FinesActions';

const DEBTORS = [12, 13, 14, 15, 16, 17].map((id) => makeDebtor(id, `Person${id}`, -100 * id));
DEBTORS.unshift(ANNA, BRAM);
const ROUNDS = [5, 4, 3, 2, 1].map((id) =>
  makeRound(id, id === 5 ? [] : [makeFine(id, 'Anna', 100, { reported: id === 1 })]),
);
const NOBODY: ReadonlyMap<number, string> = new Map();
const onSearchChange = fn();
const onOpenRound = fn();
const onRetryRounds = fn();
const onRetryDebtors = fn();

interface FinesProps {
  state: DebtListState;
  rounds: FineRoundsCardProps['rounds'];
  debtors: ActiveDebtorsCardProps['debtors'];
  selected: ReadonlyMap<number, string>;
  filters: Record<string, string>;
}

function Fines({ state, rounds, debtors, selected, filters }: FinesProps) {
  return (
    <>
      <FinesActions
        canRemind
        canStart
        debtorCount={debtors.length}
        onClearSelection={fn()}
        onRemind={fn()}
        selectedCount={selected.size}
        trail={[]}
      />
      <ActiveDebtorsCard
        canOpenUser
        debtors={debtors}
        onRetry={onRetryDebtors}
        onSearchChange={onSearchChange}
        onSelectedChange={fn()}
        search={parseDebtSearch(filters)}
        selectable
        selected={selected}
        state={state}
        trail={[]}
      />
      <FineRoundsCard
        onOpenRound={onOpenRound}
        onPageChange={fn()}
        onRetry={onRetryRounds}
        onSortChange={fn()}
        page={1}
        rounds={rounds}
        sort={undefined}
        state={state}
        trail={[]}
      />
    </>
  );
}

const meta: Meta<typeof Fines> = {
  title: 'Backoffice/DebtAndFines/Fines',
  component: Fines,
  decorators: [
    (Story) => (
      <DebtStoryFrame>
        <Story />
      </DebtStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: { state: 'loaded', rounds: ROUNDS, debtors: DEBTORS, selected: NOBODY, filters: {} },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const actions = within(await canvas.findByTestId('fines-actions'));
    await expect(actions.getByRole('link', { name: 'Start fine round' })).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Email all 8 debtors' })).toBeEnabled();
    await expect(canvas.getAllByText('In a report')).toHaveLength(1);
    await expect(canvas.getByText(/^8 people, €/)).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Balance' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Unpaid fines' }));
    await expect(onSearchChange).toHaveBeenCalledWith({ sort: '-unpaidFines' });
    await userEvent.click(canvas.getAllByText('Tess Treasurer')[1]!);
    await expect(onOpenRound).toHaveBeenCalledWith(4);
  },
};

export const PartlySelected: Story = {
  args: { selected: new Map([[ANNA.id, 'Anna Berg']]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('checkbox', { name: 'Select everyone in the list' }),
    ).toHaveAttribute('aria-checked', 'mixed');
    await expect(canvas.getByRole('button', { name: 'Email 1 selected debtor' })).toBeVisible();
  },
};

export const Loading: Story = {
  args: { state: 'loading', rounds: [], debtors: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('fine-rounds-loading')).toBeVisible();
    await expect(canvas.getByTestId('active-debtors-loading')).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Email debtors' })).toBeDisabled();
  },
};

export const Empty: Story = {
  args: { rounds: [], debtors: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No fine rounds yet.')).toBeVisible();
    await expect(canvas.getByText('No active account is in debt.')).toBeVisible();
  },
};

export const EmptyFiltered: Story = {
  args: { debtors: [], filters: { hasFine: 'true' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No active debtor matches these filters.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Clear filters' }));
    await expect(onSearchChange).toHaveBeenCalledWith({
      type: undefined,
      hasFine: false,
      hideSmall: false,
      name: '',
    });
  },
};

export const Failed: Story = {
  args: { state: 'error', rounds: [], debtors: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [debtors, rounds] = await canvas.findAllByRole('button', { name: 'Try again' });
    await userEvent.click(rounds!);
    await expect(onRetryRounds).toHaveBeenCalledTimes(1);
    await userEvent.click(debtors!);
    await expect(onRetryDebtors).toHaveBeenCalledTimes(1);
  },
};

export const ReminderToEveryone: Story = {
  render: () => (
    <ReminderDialogContent
      busy={false}
      error={null}
      everyone
      people={new Map(DEBTORS.map(({ id, firstName }) => [id, firstName]))}
      onClose={fn()}
      onConfirm={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const name = 'Email 8 people that their balance is negative';
    await waitFor(() => expect(body.getByRole('dialog', { name })).toBeVisible());
    await expect(body.getByText(/^This goes to every active debtor/)).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => (
    <LoadedSwap>
      {(loaded) => (
        <Fines
          {...args}
          debtors={loaded ? DEBTORS : []}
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
      ['fines-actions', 'fine-rounds', 'active-debtors', 'active-debtors-pagination'].map((id) => {
        const { left, top, width, height } = canvas.getByTestId(id).getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByText('Anna Berg')).toBeInTheDocument();
    await expect(boxes()).toEqual(before);
  },
};
