import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { CreatePointOfSaleDialog } from '../components/CreatePointOfSaleDialog';
import {
  PointsOfSaleDirectoryContent,
  type PointsOfSaleDirectoryContentProps,
} from '../components/PointsOfSaleDirectoryContent';
import { parsePosSearch } from '../hooks/pos.pure';
import {
  BAC,
  openedDialog,
  POINT_OF_SALE,
  PosShellStoryFrame,
  PosStoryFrame,
  ROLES,
  storyI18n,
  stubContainers,
} from './story-support';

const TILLS = [
  POINT_OF_SALE,
  { ...POINT_OF_SALE, id: 8, name: 'GEWIS Kiosk', useAuthentication: true, containerCount: 4 },
  { ...POINT_OF_SALE, id: 9, name: 'Terrace', containerCount: 1 },
];

const onRetry = fn();
const onClearFilters = fn();

const meta: Meta<typeof PointsOfSaleDirectoryContent> = {
  title: 'Backoffice/PointsOfSale/Directory',
  component: PointsOfSaleDirectoryContent,
  decorators: [
    (Story, context) =>
      context.parameters.shellFrame ? (
        <PosShellStoryFrame maintenanceActive={Boolean(context.parameters.maintenanceActive)}>
          <Story />
        </PosShellStoryFrame>
      ) : (
        <PosStoryFrame>
          <Story />
        </PosStoryFrame>
      ),
  ],
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    pointsOfSale: TILLS,
    totalCount: TILLS.length,
    search: parsePosSearch({}),
    organs: [{ id: 10, name: 'BAC' }],
    showOwnerFilter: true,
    canCreate: true,
    onSearchChange: fn(),
    onClearFilters,
    onRetry,
    onCreate: fn(),
  },
  beforeEach: async () => {
    onRetry.mockClear();
    onClearFilters.mockClear();
    await storyI18n.changeLanguage('en');
    return stubContainers();
  },
};

export default meta;
type Story = StoryObj<typeof PointsOfSaleDirectoryContent>;

export const Loading: Story = {
  args: { state: 'loading', pointsOfSale: [], totalCount: 0 },
};

export const Empty: Story = {
  args: { pointsOfSale: [], totalCount: 0 },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No points of sale yet')).toBeVisible();
  },
};

export const NoMatches: Story = {
  args: { pointsOfSale: [], totalCount: 0, search: parsePosSearch({ q: 'zzz' }) },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('No points of sale found')).toBeVisible();
    await userEvent.click(canvas.getAllByRole('button', { name: 'Clear filters' })[1]!);
    await expect(onClearFilters).toHaveBeenCalledTimes(1);
  },
};

export const Failed: Story = {
  args: { state: 'error', pointsOfSale: [], totalCount: 0 },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'GEWIS Kiosk' })).toBeVisible();
    await expect(canvas.getByText('Page 1 of 1 (3 total)')).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { canCreate: false, showOwnerFilter: false },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('link', { name: 'Terrace' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'New point of sale' })).toBeNull();
  },
};

export const PhoneShowsOwnerUnderName: Story = {
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvas }) => {
    const row = (await canvas.findByRole('link', { name: 'GEWIS Kiosk' })).closest('tr')!;
    const owners = within(row)
      .getAllByText('BAC')
      .filter((owner) => owner.checkVisibility());
    await expect(owners).toHaveLength(1);
  },
};

export const DarkDutch: Story = {
  globals: { mode: 'dark' },
  beforeEach: async () => {
    await storyI18n.changeLanguage('nl');
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('heading', { name: "Kassa's" })).toBeVisible();
  },
};

function LoadingToggle(args: PointsOfSaleDirectoryContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <PointsOfSaleDirectoryContent
        {...args}
        pointsOfSale={loaded ? Array.from({ length: 8 }, (_, id) => ({ ...POINT_OF_SALE, id })) : []}
        state={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? 8 : 0}
      />
    </>
  );
}

export const LoadingKeepsLoadedSize: Story = {
  render: (args) => <LoadingToggle {...args} />,
  play: async ({ canvas }) => {
    const before = (
      await canvas.findByTestId('points-of-sale-directory-card')
    ).getBoundingClientRect();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(canvas.getAllByRole('link', { name: 'Borrel Bar' })).toHaveLength(8);
    const after = canvas.getByTestId('points-of-sale-directory-card').getBoundingClientRect();
    await expect(after.top).toBeCloseTo(before.top, 0);
    await expect(after.width).toBeCloseTo(before.width, 0);
    await expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
  },
};

const onCreated = fn();

export const CreateDialog: Story = {
  render: () => (
    <CreatePointOfSaleDialog
      canPickContainers
      canPickRoles
      onCreated={onCreated}
      onOpenChange={fn()}
      open
      organs={[
        { id: BAC.id, name: 'BAC' },
        { id: 11, name: 'Board' },
      ]}
      roles={ROLES}
      rolesState="loaded"
    />
  ),
  play: async () => {
    const dialog = await openedDialog();
    await userEvent.click(dialog.getByRole('button', { name: 'Create' }));
    await expect(await dialog.findByText('Select an owner.')).toBeVisible();
    await expect(dialog.getByText('Enter a name.')).toBeVisible();
    await expect(onCreated).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'BAC' }),
    );
    await userEvent.click(await dialog.findByRole('checkbox', { name: 'Beer and cider' }));
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Snacks' }));
    await expect(dialog.getByText('2 selected')).toBeVisible();

    await userEvent.click(dialog.getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'Board' }),
    );
    await expect(await dialog.findByText('1 selected')).toBeVisible();

    await userEvent.click(dialog.getByRole('checkbox', { name: /Require buyer sign-in/ }));
    await waitFor(() =>
      expect(dialog.queryByRole('checkbox', { name: 'Bartender' })).toBeNull(),
    );
  },
};

export const CreateDialogContainersFailed: Story = {
  ...CreateDialog,
  beforeEach: () => stubContainers([], 500),
  play: async () => {
    const dialog = await openedDialog();
    await userEvent.click(dialog.getByRole('combobox', { name: 'Owner' }));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'BAC' }),
    );
    await expect(await dialog.findByText('Could not load containers.')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Try again' }));
  },
};

const MANY_TILLS = Array.from({ length: 30 }, (_, index) => ({
  ...POINT_OF_SALE,
  id: index + 1,
  name: `Point of Sale ${String(index + 1).padStart(2, '0')}`,
}));

export const FullHdShellFit: Story = {
  globals: { viewport: { value: 'fullHd' } },
  parameters: { layout: 'fullscreen', shellFrame: true },
  args: { pointsOfSale: MANY_TILLS, totalCount: MANY_TILLS.length },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Point of Sale 01' })).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas.getByTestId('points-of-sale-directory-card').querySelector('.overflow-auto');
    await expect(body).not.toBeNull();
    await expect(body!.scrollHeight).toBeGreaterThan(body!.clientHeight);
  },
};

export const DesktopShellFitWithMaintenanceBanner: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen', shellFrame: true, maintenanceActive: true },
  args: { pointsOfSale: MANY_TILLS, totalCount: MANY_TILLS.length },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('link', { name: 'Point of Sale 01' })).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('SudoSOS is in maintenance');
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const body = canvas.getByTestId('points-of-sale-directory-card').querySelector('.overflow-auto');
    await expect(body).not.toBeNull();
    await expect(body!.scrollHeight).toBeGreaterThan(body!.clientHeight);
  },
};
