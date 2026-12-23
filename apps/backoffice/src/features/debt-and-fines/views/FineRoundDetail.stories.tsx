import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import {
  FineRoundDetailContent,
  type FineRoundDetailContentProps,
  type FineRoundDetailReadyProps,
} from '../components/fine-rounds/FineRoundDetailContent';
import {
  boxesOf,
  FineRoundStoryFrame,
  LoadedSwap,
  makeFine,
  makeRound,
} from '../components/fine-rounds/test-kit';

const FINES = [makeFine(1, 'Anna', 100), makeFine(2, 'Bram', 400), makeFine(3, 'Cas', 500)];

const READY: FineRoundDetailReadyProps = {
  state: 'ready',
  round: makeRound(12, FINES),
  trail: [],
  canDelete: true,
  canOpenUsers: true,
  skippedCount: 0,
  warnings: { unsentCount: 0, sent: false, busy: false, error: null, onSend: fn() },
  deletion: {
    busy: false,
    error: null,
    onDeleteFine: fn(async () => true),
    onDeleteRound: fn(async () => true),
    onReset: fn(),
  },
};

function DetailStory({ props }: { props: FineRoundDetailContentProps }) {
  return <FineRoundDetailContent {...props} />;
}

const meta: Meta<typeof DetailStory> = {
  title: 'Backoffice/DebtAndFines/FineRoundDetail',
  component: DetailStory,
  decorators: [
    (Story) => (
      <FineRoundStoryFrame>
        <Story />
      </FineRoundStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: { props: READY },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Delete fine of Bram Berg' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Delete this fine?' });
    await expect(dialog).toHaveTextContent('€4,00 for Bram Berg');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete fine' }));
    await expect(READY.deletion.onDeleteFine).toHaveBeenCalledWith(2);
    await expect(screen.queryByRole('dialog')).toBeNull();
  },
};

export const EmptyRound: Story = {
  args: { props: { ...READY, round: makeRound(12, []) } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Nobody was fined in this round.'),
    ).toBeVisible();
  },
};

export const Reported: Story = {
  args: {
    props: {
      ...READY,
      round: makeRound(12, [{ ...FINES[0]!, reported: true }, FINES[1]!]),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const deleteRound = await canvas.findByRole('button', { name: 'Delete fine round' });
    await expect(deleteRound).toBeDisabled();
    await expect(deleteRound).toHaveAccessibleDescription(/Cancel that report first/);
    await expect(canvas.getByRole('button', { name: 'Delete fine of Bram Berg' })).toBeEnabled();
  },
};

export const WarningsNotSent: Story = {
  args: {
    props: { ...READY, skippedCount: 1, warnings: { ...READY.warnings, unsentCount: 2 } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('1 person paid after your review and was not fined'),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Send warnings again' }));
    await expect(READY.warnings.onSend).toHaveBeenCalled();
  },
};

export const DeleteRefused: Story = {
  args: { props: { ...READY, deletion: { ...READY.deletion, error: 'REPORTED_WAIVER' } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'Delete fine round' }),
    );
    await expect(await screen.findByRole('alert')).toHaveTextContent(
      'A waiver for this person is in a stored report.',
    );
  },
};

export const Loading: Story = {
  args: { props: { state: 'loading', canDelete: true } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('fine-round-detail-loading'),
    ).toHaveAttribute('aria-busy', 'true');
  },
};

export const NotFound: Story = {
  args: { props: { state: 'notFound' } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('Fine round not found')).toBeVisible();
  },
};

export const NoAccess: Story = {
  args: { props: { state: 'noAccess' } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No access to fine rounds')).toBeVisible();
  },
};

export const Failed: Story = {
  args: { props: { state: 'failed', onRetry: fn() } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Try again' }),
    ).toBeVisible();
  },
};

export const LoadingToLoadedStability: Story = {
  render: () => (
    <LoadedSwap>
      {(loaded) => (
        <FineRoundDetailContent {...(loaded ? READY : { state: 'loading', canDelete: true })} />
      )}
    </LoadedSwap>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('fine-round-detail-loading');
    const boxes = () =>
      boxesOf([
        canvas.getByTestId('fine-round-summary'),
        canvas.getByTestId('fine-round-fines'),
        canvas.getByRole('button', { name: 'Delete fine round' }),
        ...canvas.getAllByRole('row').slice(1),
      ]).map(([left, top, , height]) => [left, top, height]);
    const before = boxes();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await canvas.findByText('Anna Berg');
    await expect(boxes()).toEqual(before);
  },
};
