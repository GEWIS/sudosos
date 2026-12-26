import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  accessControlStoryI18n,
  AccessControlStoryFrame,
  ANNA,
  BRAM,
  KIOSK_ACCOUNT,
  LDAP_ROLE,
  POINT_OF_SALE_ROLE,
  TREASURER_ROLE,
} from '../story-kit';
import { RolePeopleTab, type RolePeopleTabProps } from './RolePeopleTab';

const onAssign = fn();
const onRemove = fn();
const onPageChange = fn();
const onRetry = fn();

const NOTE = 'Only direct assignments are listed.';

function LoadingThenLoaded(props: RolePeopleTabProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setLoaded((value) => !value)}
        type="button"
      >
        Toggle loaded state
      </button>
      <RolePeopleTab
        {...props}
        people={loaded ? props.people : []}
        state={loaded ? 'loaded' : 'loading'}
        totalCount={loaded ? props.totalCount : 0}
      />
    </div>
  );
}

const meta: Meta<typeof RolePeopleTab> = {
  title: 'Backoffice/AccessControl/RolePeopleTab',
  component: RolePeopleTab,
  decorators: [
    (Story) => (
      <AccessControlStoryFrame initialPath="/access-control/roles/22">
        <Story />
      </AccessControlStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    role: TREASURER_ROLE,
    state: 'loaded',
    people: [KIOSK_ACCOUNT, BRAM, ANNA],
    totalCount: 3,
    page: 1,
    canOpenUsers: true,
    canAssign: true,
    lacksGrants: false,
    canRemove: () => true,
    canRemoveAny: true,
    onAssign,
    onRemove,
    onPageChange,
    onRetry,
  },
  beforeEach: async () => {
    for (const handler of [onAssign, onRemove, onPageChange, onRetry]) handler.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof RolePeopleTab>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(NOTE)).toBeVisible();

    const anna = within(canvas.getByRole('row', { name: /Anna de Vries/ }));
    await expect(anna.getByText('Member')).toBeVisible();
    await expect(anna.getByText('m7001')).toBeVisible();
    await expect(anna.queryByText('Inactive')).toBeNull();
    await expect(anna.getByRole('link', { name: 'Anna de Vries' })).toHaveAttribute(
      'href',
      '/users/31',
    );

    const bram = within(canvas.getByRole('row', { name: /Bram "Brammetje" Jansen/ }));
    await expect(bram.getByText('Inactive')).toBeVisible();

    const kiosk = within(canvas.getByRole('row', { name: /Kiosk Integration/ }));
    await expect(kiosk.getByText('E40')).toBeVisible();

    await expect(canvas.getByText('Page 1 of 1 (3 total)')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Next' })).toBeDisabled();

    await userEvent.click(canvas.getByRole('button', { name: 'Remove Anna de Vries' }));
    await expect(onRemove).toHaveBeenCalledWith(ANNA);
    await userEvent.click(canvas.getByRole('button', { name: 'Assign person' }));
    await expect(onAssign).toHaveBeenCalledTimes(1);
  },
};

export const UnknownAccountType: Story = {
  args: { people: [{ ...ANNA, type: 'ROBOT' }], totalCount: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('ROBOT')).toBeVisible();
    await expect(canvas.getByText('Page 1 of 1 (1 total)')).toBeVisible();
  },
};

export const WithoutUsersAccess: Story = {
  args: { canOpenUsers: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Anna de Vries')).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

export const WithoutWriteGrants: Story = {
  args: { canAssign: false, canRemove: () => false, canRemoveAny: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Assign person' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const RemoveOnlyOne: Story = {
  args: { canRemove: (person) => person.id === ANNA.id },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
    await expect(canvas.getByRole('button', { name: 'Remove Anna de Vries' })).toBeVisible();
  },
};

export const EscalationDisabled: Story = {
  args: { lacksGrants: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Assign person' })).toBeDisabled();
    await expect(
      canvas.getByText('You can only give permissions you have yourself.'),
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Remove Anna de Vries' })).toBeEnabled();
  },
};

export const SystemRole: Story = {
  args: { role: POINT_OF_SALE_ROLE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(NOTE)).toBeVisible();
    await expect(canvas.getByText('Anna de Vries')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Assign person' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const LdapManaged: Story = {
  args: { role: LDAP_ROLE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Anna de Vries')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Assign person' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
  },
};

export const Empty: Story = {
  args: { people: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Nobody has been given this role directly.')).toBeVisible();
    await expect(canvas.getByText('Page 1 of 1 (0 total)')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Assign person' })).toBeEnabled();
  },
};

export const LastPage: Story = {
  args: { page: 3, totalCount: 43 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Page 3 of 3 (43 total)')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Previous' }));
    await expect(onPageChange).toHaveBeenCalledWith(2);
  },
};

export const FirstOfMorePages: Story = {
  args: { totalCount: 43 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }));
    await expect(onPageChange).toHaveBeenCalledWith(2);
  },
};

export const Loading: Story = {
  args: { state: 'loading', people: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(NOTE)).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Member number' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading...');
    await expect(canvas.getByRole('button', { name: 'Next' })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: { state: 'error', people: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('The people could not be loaded.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const LoadingToLoadedStability: Story = {
  render: (args) => <LoadingThenLoaded {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading...');

    const measure = () => ({
      note: canvas.getByText(NOTE).getBoundingClientRect(),
      card: canvas.getByTestId('role-people-card').getBoundingClientRect(),
      table: canvas.getByRole('table').getBoundingClientRect(),
      pagination: canvas.getByTestId('role-people-card-pagination').getBoundingClientRect(),
      firstRow: canvasElement.querySelector('tbody tr')!.getBoundingClientRect(),
    });
    const before = measure();

    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByText('Anna de Vries')).toBeVisible();

    const after = measure();
    for (const key of ['note', 'card', 'table', 'pagination', 'firstRow'] as const) {
      await expect(after[key].left).toBeCloseTo(before[key].left, 0);
      await expect(after[key].top).toBeCloseTo(before[key].top, 0);
      await expect(after[key].width).toBeCloseTo(before[key].width, 0);
      await expect(after[key].height).toBeCloseTo(before[key].height, 0);
    }
    const rows = [...canvasElement.querySelectorAll('tbody tr')];
    await expect(rows).toHaveLength(3);
    for (const row of rows) {
      await expect(row.getBoundingClientRect().height).toBeCloseTo(before.firstRow.height, 0);
    }
  },
};

export const LoadingToLoadedWithoutRemove: Story = {
  ...LoadingToLoadedStability,
  args: { canRemove: () => false, canRemoveAny: false },
};

export const LoadingToLoadedWithOneRemove: Story = {
  ...LoadingToLoadedStability,
  args: { canRemove: (person) => person.id === ANNA.id },
};
