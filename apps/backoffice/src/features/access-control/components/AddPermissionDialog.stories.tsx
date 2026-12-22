import { can, type CanCheck, type PermissionEntry } from '@sudosos/api';
import { SUPER_ADMIN_PERMISSIONS } from '@sudosos/api/testing';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { permissionRows, type PermissionKey } from '../hooks/permission-rows.pure';
import { permissionChoices } from '../hooks/vocabulary.pure';
import { accessControlStoryI18n, RBAC_VOCABULARY, TREASURER_ROLE } from '../story-kit';
import { AddPermissionDialog, type AddPermissionDialogProps } from './AddPermissionDialog';

const onSubmit = fn();
const onOpenChange = fn();
const onRetry = fn();

function holding(permissions: readonly PermissionEntry[]): CanCheck {
  return (...args) => can(permissions, ...args);
}

const LIMITED_CHOICES = permissionChoices(
  RBAC_VOCABULARY,
  holding([
    { action: 'create', relation: 'all', resource: 'Permission', attributes: ['*'] },
    { action: 'get', relation: 'all', resource: 'User', attributes: ['id', 'firstName', 'lastName'] },
  ]),
);

const meta: Meta<typeof AddPermissionDialog> = {
  title: 'Backoffice/AccessControl/AddPermissionDialog',
  component: AddPermissionDialog,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={accessControlStoryI18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange,
    state: 'ready',
    onRetry,
    choices: permissionChoices(RBAC_VOCABULARY, holding(SUPER_ADMIN_PERMISSIONS)),
    existing: permissionRows(TREASURER_ROLE.permissions),
    pending: false,
    error: null,
    onSubmit,
  },
  beforeEach: async () => {
    onSubmit.mockClear();
    onOpenChange.mockClear();
    onRetry.mockClear();
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof AddPermissionDialog>;

function OutcomeAfterAdd(props: AddPermissionDialogProps) {
  const [submitted, setSubmitted] = useState(false);
  return (
    <AddPermissionDialog
      {...props}
      error={submitted ? props.error : null}
      onSubmit={(permission) => {
        props.onSubmit(permission);
        setSubmitted(true);
      }}
      pending={submitted && props.pending}
    />
  );
}

function ExistingAfterAdd(props: AddPermissionDialogProps) {
  const [existing, setExisting] = useState<readonly PermissionKey[]>(props.existing);
  return (
    <AddPermissionDialog
      {...props}
      existing={existing}
      onSubmit={(permission) => {
        props.onSubmit(permission);
        setExisting([...existing, permission]);
      }}
    />
  );
}

function Reopenable(props: AddPermissionDialogProps) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)} type="button">
        Open again
      </button>
      <AddPermissionDialog {...props} onOpenChange={setOpen} open={open} />
    </>
  );
}

function LoadingThenReady(props: AddPermissionDialogProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button data-testid="finish-loading" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <AddPermissionDialog
        {...props}
        choices={loaded ? props.choices : []}
        state={loaded ? 'ready' : 'loading'}
      />
    </>
  );
}

async function dialogOf(canvasElement: HTMLElement) {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', {
    name: 'Add permission',
  });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  return dialog;
}

async function pick(dialog: HTMLElement, field: 'Resource' | 'Action', option: string) {
  const body = within(dialog.ownerDocument.body);
  const trigger = within(dialog).getByRole('combobox', { name: field });
  await userEvent.click(trigger);
  await userEvent.click(await body.findByRole('option', { name: option }));
  await waitFor(() => expect(body.queryByRole('listbox')).toBeNull());
  await expect(trigger).toHaveTextContent(option);
}

function radio(dialog: HTMLElement, name: string) {
  return within(dialog).getByRole('radio', { name });
}

function addButton(dialog: HTMLElement) {
  return within(dialog).getByRole('button', { name: 'Add' });
}

async function addOwnInvoices(dialog: HTMLElement) {
  await pick(dialog, 'Resource', 'Invoice');
  await pick(dialog, 'Action', 'Get');
  await userEvent.click(radio(dialog, 'Their own'));
  await userEvent.click(addButton(dialog));
  await expect(onSubmit).toHaveBeenCalledTimes(1);
  await expect(onSubmit).toHaveBeenCalledWith({
    entity: 'Invoice',
    action: 'get',
    relation: 'own',
    attributes: ['*'],
  });
}

async function expectInvoiceChoicesKept(dialog: HTMLElement) {
  const scope = within(dialog);
  await expect(scope.getByRole('combobox', { name: 'Resource' })).toHaveTextContent('Invoice');
  await expect(scope.getByRole('combobox', { name: 'Action' })).toHaveTextContent('Get');
  await expect(radio(dialog, 'Their own')).toBeChecked();
  await expect(radio(dialog, 'All fields')).toBeChecked();
}

export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const scope = within(dialog);
    await expect(scope.getByRole('combobox', { name: 'Resource' })).toHaveTextContent(
      'Choose a resource',
    );
    await expect(scope.getByRole('combobox', { name: 'Action' })).toBeDisabled();
    await expect(scope.queryByRole('radiogroup')).toBeNull();
    await expect(addButton(dialog)).toBeDisabled();

    await pick(dialog, 'Resource', 'Invoice');
    await pick(dialog, 'Action', 'Get');
    await expect(scope.queryByRole('radio', { name: "Their organs'" })).toBeNull();
    await expect(addButton(dialog)).toBeDisabled();
    await userEvent.click(radio(dialog, 'Their own'));
    await expect(radio(dialog, 'All fields')).toBeChecked();
    await expect(scope.queryByRole('radio', { name: 'Only these fields' })).toBeNull();
    await userEvent.click(addButton(dialog));
    await expect(onSubmit).toHaveBeenCalledTimes(1);
    await expect(onSubmit).toHaveBeenCalledWith({
      entity: 'Invoice',
      action: 'get',
      relation: 'own',
      attributes: ['*'],
    });
  },
};

export const OnlyOneChoice: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await pick(dialog, 'Resource', 'AuditLog');
    await expect(within(dialog).getByRole('combobox', { name: 'Action' })).toHaveTextContent('Get');
    await expect(radio(dialog, "Everyone's")).toBeChecked();
    await userEvent.click(addButton(dialog));
    await expect(onSubmit).toHaveBeenCalledTimes(1);
    await expect(onSubmit).toHaveBeenCalledWith({
      entity: 'AuditLog',
      action: 'get',
      relation: 'all',
      attributes: ['*'],
    });
  },
};

export const OnlyTheseFields: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const scope = within(dialog);
    await pick(dialog, 'Resource', 'User');
    await userEvent.click(radio(dialog, "Everyone's"));
    await expect(radio(dialog, 'All fields')).toBeChecked();
    await expect(scope.queryByRole('checkbox')).toBeNull();

    await userEvent.click(radio(dialog, 'Only these fields'));
    await expect(addButton(dialog)).toBeDisabled();
    await userEvent.click(scope.getByRole('checkbox', { name: 'id' }));
    await userEvent.click(scope.getByRole('checkbox', { name: 'email' }));
    await userEvent.click(scope.getByRole('checkbox', { name: 'id' }));
    await userEvent.click(addButton(dialog));
    await expect(onSubmit).toHaveBeenLastCalledWith({
      entity: 'User',
      action: 'get',
      relation: 'all',
      attributes: ['email'],
    });

    await userEvent.click(radio(dialog, 'All fields'));
    await expect(scope.queryByRole('checkbox')).toBeNull();
    await userEvent.click(addButton(dialog));
    await expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({ attributes: ['*'] }),
    );
  },
};

export const LimitedFields: Story = {
  args: { choices: LIMITED_CHOICES },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const scope = within(dialog);
    await pick(dialog, 'Resource', 'User');
    await userEvent.click(radio(dialog, "Everyone's"));
    await expect(scope.queryByRole('radio', { name: 'All fields' })).toBeNull();
    await expect(radio(dialog, 'Only these fields')).toBeChecked();
    await expect(scope.getAllByRole('checkbox')).toHaveLength(3);
    await expect(scope.queryByRole('checkbox', { name: 'email' })).toBeNull();
    await expect(addButton(dialog)).toBeDisabled();
    await userEvent.click(scope.getByRole('checkbox', { name: 'firstName' }));
    await expect(addButton(dialog)).toBeEnabled();
  },
};

export const ChangingTheResourceStartsOver: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const scope = within(dialog);
    await pick(dialog, 'Resource', 'User');
    await userEvent.click(radio(dialog, "Everyone's"));
    await pick(dialog, 'Resource', 'Invoice');
    await expect(scope.getByRole('combobox', { name: 'Action' })).toHaveTextContent(
      'Choose an action',
    );
    await expect(scope.queryByRole('radiogroup')).toBeNull();
    await expect(addButton(dialog)).toBeDisabled();
  },
};

export const Duplicate: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await pick(dialog, 'Resource', 'Invoice');
    await pick(dialog, 'Action', 'Get');
    await userEvent.click(radio(dialog, "Everyone's"));
    await expect(
      within(dialog).getByText('This role already has this permission.'),
    ).toBeVisible();
    await expect(addButton(dialog)).toBeDisabled();

    await userEvent.click(radio(dialog, 'Their own'));
    await expect(within(dialog).queryByText('This role already has this permission.')).toBeNull();
    await expect(addButton(dialog)).toBeEnabled();
  },
};

export const Loading: Story = {
  args: { state: 'loading', choices: [] },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const scope = within(dialog);
    await expect(scope.getByRole('status')).toHaveTextContent('Loading permissions');
    await expect(scope.getByText('Resource')).toBeVisible();
    await expect(scope.queryByRole('combobox')).toBeNull();
    await expect(addButton(dialog)).toBeDisabled();
    await userEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    await expect(onOpenChange).toHaveBeenCalledTimes(1);
    await expect(onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const LoadingToReadyStability: Story = {
  render: (args) => <LoadingThenReady {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const before = { width: dialog.offsetWidth, height: dialog.offsetHeight };
    within(canvasElement).getByTestId('finish-loading').click();
    await expect(await within(dialog).findByRole('combobox', { name: 'Resource' })).toBeEnabled();
    await expect({ width: dialog.offsetWidth, height: dialog.offsetHeight }).toEqual(before);
  },
};

export const LoadFailed: Story = {
  args: { state: 'error', choices: [] },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'The permissions could not be loaded.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const NothingToOffer: Story = {
  args: { choices: [] },
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await expect(
      within(dialog).getByText('You can only give permissions you have yourself.'),
    ).toBeVisible();
    await expect(within(dialog).queryByRole('button', { name: 'Add' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await expect(onOpenChange).toHaveBeenCalledTimes(1);
    await expect(onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const Saving: Story = {
  args: { pending: true },
  render: (args) => <OutcomeAfterAdd {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    const scope = within(dialog);
    await addOwnInvoices(dialog);
    await expect(addButton(dialog)).toHaveAttribute('aria-busy', 'true');
    await expect(addButton(dialog)).toHaveAttribute('aria-disabled', 'true');
    await expect(scope.getByRole('combobox', { name: 'Resource' })).toBeDisabled();
    await expect(scope.getByRole('combobox', { name: 'Action' })).toBeDisabled();
    await expect(scope.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    addButton(dialog).click();
    await expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.click(scope.getByRole('button', { name: 'Close' }));
    await expect(onOpenChange).not.toHaveBeenCalled();
    await expectInvoiceChoicesKept(dialog);
  },
};

export const JustAdded: Story = {
  render: (args) => <ExistingAfterAdd {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await addOwnInvoices(dialog);
    await expect(within(dialog).queryByText('This role already has this permission.')).toBeNull();
  },
};

export const Failed: Story = {
  args: { error: 'failed' },
  render: (args) => <OutcomeAfterAdd {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await addOwnInvoices(dialog);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await expectInvoiceChoicesKept(dialog);
    await userEvent.click(addButton(dialog));
    await expect(onSubmit).toHaveBeenCalledTimes(2);
  },
};

export const DuplicateOnServer: Story = {
  args: { error: 'duplicate-permission' },
  render: (args) => <OutcomeAfterAdd {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await addOwnInvoices(dialog);
    await expect(
      within(dialog).getByText('This role already has this permission.'),
    ).toBeVisible();
    await expect(addButton(dialog)).toBeDisabled();
    await expectInvoiceChoicesKept(dialog);
  },
};

export const Escalation: Story = {
  args: { error: 'escalation' },
  render: (args) => <OutcomeAfterAdd {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await addOwnInvoices(dialog);
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'You can only give permissions you have yourself.',
    );
    await expectInvoiceChoicesKept(dialog);
    await pick(dialog, 'Action', 'Delete');
    await expect(within(dialog).queryByRole('alert')).toBeNull();
  },
};

export const ChangedConcurrently: Story = {
  args: { error: 'changed-concurrently' },
  render: (args) => <OutcomeAfterAdd {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await addOwnInvoices(dialog);
    await expect(
      within(dialog).getByText(
        'Someone else changed this role. The page now shows the current state.',
      ),
    ).toBeVisible();
    await expectInvoiceChoicesKept(dialog);
  },
};

export const ReopenedStartsEmpty: Story = {
  render: (args) => <Reopenable {...args} />,
  play: async ({ canvasElement }) => {
    const dialog = await dialogOf(canvasElement);
    await pick(dialog, 'Resource', 'Invoice');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(within(canvasElement.ownerDocument.body).queryByRole('dialog')).toBeNull(),
    );
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open again' }));
    const reopened = await dialogOf(canvasElement);
    await expect(within(reopened).getByRole('combobox', { name: 'Resource' })).toHaveTextContent(
      'Choose a resource',
    );
  },
};
