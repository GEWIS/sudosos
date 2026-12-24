import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { parseDebtSearch } from '../../hooks/search.pure';
import { CAS, DebtStoryFrame, LoadedSwap, makeDebtor, makeWriteOff } from '../debtors/test-kit';
import { InactiveDebtorsCard, type InactiveDebtorsCardProps } from './InactiveDebtorsCard';
import { WriteOffDialogContent } from './WriteOffDialog';
import { WriteOffsCard } from './WriteOffsCard';

const WRITE_OFFS = [
  makeWriteOff(8, 'Gert', 2000),
  makeWriteOff(7, 'Cas', 4800),
  makeWriteOff(6, 'Dora', 900),
];
const TARGET = { id: 12, name: 'Cas Berg', debtCents: 4800 };

const meta: Meta<typeof WriteOffsCard> = {
  title: 'Backoffice/DebtAndFines/WriteOffs',
  component: WriteOffsCard,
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
    writeOffs: WRITE_OFFS,
    search: parseDebtSearch({ tab: 'write-offs' }),
    trail: [{ label: 'Write-offs', to: '/debt-and-fines' }],
    onSearchChange: fn(),
    onRetry: fn(),
    onOpen: fn(),
    pendingPdfId: null,
    onDownloadPdf: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Download PDF for Gert Berg' }),
    );
    await expect(args.onDownloadPdf).toHaveBeenCalledWith(8);
    await expect(args.onOpen).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByText('Cas Berg'));
    await expect(args.onOpen).toHaveBeenCalledWith(7);
  },
};

export const Loading: Story = {
  args: { state: 'loading', writeOffs: [] },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByTestId('write-offs-list-loading')).toBeVisible();
  },
};

export const Empty: Story = {
  args: { writeOffs: [] },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('No debts have been written off yet.'),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error', writeOffs: [] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not load the write-offs.',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => (
    <LoadedSwap>
      {(loaded) => (
        <WriteOffsCard
          {...args}
          state={loaded ? 'loaded' : 'loading'}
          writeOffs={loaded ? WRITE_OFFS : []}
        />
      )}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('write-offs-list-loading');
    const rowHeight = () => canvasElement.querySelector('tbody tr')!.getBoundingClientRect().height;
    const boxes = () =>
      ['write-offs-filters', 'write-offs-list'].map((id) => {
        const { left, top, width, height } = canvas.getByTestId(id).getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = [boxes(), Math.round(rowHeight())];
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByRole('link', { name: 'SDS-WR-0007' })).toBeVisible();
    await expect([boxes(), Math.round(rowHeight())]).toEqual(before);
  },
};

export const Confirmation: Story = {
  render: () => (
    <WriteOffDialogContent
      busy={false}
      error="DEPOSIT_PENDING"
      onClose={fn()}
      onConfirm={fn()}
      target={TARGET}
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const submit = await body.findByRole('button', { name: 'Write off debt' });
    await expect(submit).toBeDisabled();
    await userEvent.click(
      body.getByRole('checkbox', { name: 'I understand this cannot be undone' }),
    );
    await expect(submit).toBeEnabled();
  },
};

const inactiveArgs: InactiveDebtorsCardProps = {
  state: 'loaded',
  debtors: [CAS, makeDebtor(1, 'Tess', -500, { active: false })],
  page: 1,
  sort: undefined,
  onSortChange: fn(),
  ownUserId: 1,
  canOpenUser: true,
  canWriteOff: true,
  trail: [],
  onPageChange: fn(),
  onRetry: fn(),
  onWriteOff: fn(),
};

export const InactiveDebtors: Story = {
  render: () => <InactiveDebtorsCard {...inactiveArgs} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Write off debt of Cas Berg' }),
    );
    await expect(inactiveArgs.onWriteOff).toHaveBeenCalledWith(CAS);
    await expect(canvas.getAllByRole('button', { name: /^Write off debt/ })).toHaveLength(1);
  },
};

export const InactiveDebtorsEmpty: Story = {
  render: () => <InactiveDebtorsCard {...inactiveArgs} debtors={[]} />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('No inactive account is in debt.'),
    ).toBeVisible();
  },
};

export const InactiveDebtorsFailed: Story = {
  render: () => <InactiveDebtorsCard {...inactiveArgs} debtors={[]} state="error" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(inactiveArgs.onRetry).toHaveBeenCalled();
  },
};

const THREE_INACTIVE = [CAS, makeDebtor(13, 'Dora', -900), makeDebtor(14, 'Eef', -700)];

export const InactiveDebtorsStability: Story = {
  render: () => (
    <LoadedSwap>
      {(loaded) => (
        <InactiveDebtorsCard
          {...inactiveArgs}
          debtors={loaded ? THREE_INACTIVE : []}
          state={loaded ? 'loaded' : 'loading'}
        />
      )}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const height = () => canvas.getByTestId('inactive-debtors').offsetHeight;
    await canvas.findByTestId('inactive-debtors-loading');
    const before = height();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByText('Cas Berg')).toBeVisible();
    await expect(height()).toBe(before);
  },
};
