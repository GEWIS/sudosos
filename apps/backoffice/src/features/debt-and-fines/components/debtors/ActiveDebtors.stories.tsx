import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { parseDebtSearch } from '../../hooks/search.pure';
import { ActiveDebtorsCard } from './ActiveDebtorsCard';
import { ReminderDialogContent } from './ReminderDialog';
import { ANNA, BRAM, DebtStoryFrame, LoadedSwap, makeDebtor } from './test-kit';

const DEBTORS = [
  ANNA,
  BRAM,
  ...[12, 13, 14, 15, 16, 17].map((id) => makeDebtor(id, `Person${id}`, -100 * id)),
];
const onSearchChange = fn();
const onRetry = fn();
const onRemind = fn();

const meta: Meta<typeof ActiveDebtorsCard> = {
  title: 'Backoffice/DebtAndFines/ActiveDebtors',
  component: ActiveDebtorsCard,
  decorators: [
    (Story) => (
      <DebtStoryFrame>
        <Story />
      </DebtStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    debtors: DEBTORS,
    search: parseDebtSearch({ tab: 'debtors' }),
    trail: [],
    canOpenUser: true,
    canRemind: true,
    selected: new Map(),
    onRemind,
    onSelectedChange: fn(),
    onSearchChange,
    onRetry,
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Email all 8 debtors' }));
    await expect(onRemind).toHaveBeenCalled();
    await expect(canvas.getByText(/^8 people, €/)).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Balance' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Unpaid fines' }));
    await expect(onSearchChange).toHaveBeenCalledWith({ sort: '-unpaidFines' });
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
  args: { state: 'loading', debtors: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('active-debtors-loading')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Email debtors' })).toBeDisabled();
  },
};

export const Empty: Story = {
  args: { debtors: [] },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('No active account is in debt.'),
    ).toBeVisible();
  },
};

export const EmptyFiltered: Story = {
  args: { debtors: [], search: parseDebtSearch({ tab: 'debtors', hasFine: 'true' }) },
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
  args: { state: 'error', debtors: [] },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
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
        <ActiveDebtorsCard
          {...args}
          debtors={loaded ? DEBTORS : []}
          state={loaded ? 'loaded' : 'loading'}
        />
      )}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('active-debtors-loading');
    const boxes = () =>
      [
        canvas.getByTestId('active-debtors'),
        canvas.getByTestId('active-debtors-pagination'),
        canvas.getAllByRole('row')[1]!,
      ].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByText('Anna Berg')).toBeInTheDocument();
    await expect(boxes()).toEqual(before);
  },
};
