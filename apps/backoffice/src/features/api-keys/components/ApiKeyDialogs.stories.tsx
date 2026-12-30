import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  ALL_KEYS,
  apiKeysStoryI18n,
  NARROWCASTING,
  OLD_EXPORT,
  REPORTING,
  SCOPE_OPTIONS,
  STORY_SECRET,
  STORY_TODAY,
} from '../story-kit';
import { ApiKeyDialog } from './ApiKeyDialog';
import type { ApiKeyFormContext } from './ApiKeyForm';
import { CreateApiKeyDialog } from './CreateApiKeyDialog';
import { RollApiKeyDialog } from './RollApiKeyDialog';

const onCancel = fn();
const onSubmit = fn();
const onReload = fn();

const FORM: ApiKeyFormContext = {
  apiKeys: ALL_KEYS,
  scopeOptions: SCOPE_OPTIONS,
  scopeState: 'loaded',
  today: STORY_TODAY,
  can: () => true,
  pending: false,
  error: null,
  onRetryScopes: fn(),
  onCancel,
};

const EDIT = {
  ...FORM,
  canUpdate: true,
  formVersion: 0,
  notReloaded: false,
  onReload,
  onSave: onSubmit,
};

const ROLL = {
  apiKey: NARROWCASTING,
  secret: undefined,
  today: STORY_TODAY,
  pending: false,
  error: null,
  notReloaded: false,
  onReload,
  onSubmit,
  onClose: onCancel,
};

const meta: Meta = {
  title: 'Backoffice/ApiKeys/Dialogs',
  decorators: [
    (Story) => (
      <I18nextProvider i18n={apiKeysStoryI18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  beforeEach: async () => {
    onCancel.mockClear();
    onSubmit.mockClear();
    onReload.mockClear();
    await apiKeysStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj;

async function dialog(canvasElement: HTMLElement) {
  const element = await within(canvasElement.ownerDocument.body).findByRole('dialog');
  await waitFor(() => expect(element).toBeVisible(), { timeout: 3000 });
  return within(element);
}

export const Create: Story = {
  render: () => <CreateApiKeyDialog {...FORM} onSubmit={onSubmit} secret={undefined} />,
  play: async ({ canvasElement }) => {
    const scope = await dialog(canvasElement);
    await userEvent.click(scope.getByRole('button', { name: 'Create key' }));
    await expect(await scope.findByText('Enter a name.')).toBeVisible();
    await expect(scope.getByText('Choose at least one scope.')).toBeVisible();
    await expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(scope.getByLabelText('Name'), 'webshop SYNC');
    const invoices = within(scope.getByRole('group', { name: 'Invoice' }));
    await userEvent.click(invoices.getByRole('checkbox', { name: 'Get' }));
    await userEvent.click(scope.getByRole('button', { name: 'Create key' }));
    await expect(await scope.findByText('Another key already has this name.')).toBeVisible();

    await userEvent.type(scope.getByLabelText('Name'), ' 2');
    await userEvent.click(scope.getByRole('button', { name: 'Create key' }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'webshop SYNC 2',
        expiresOn: '2027-12-26',
        scopes: [{ entity: 'Invoice', action: 'get', attributes: ['*'] }],
      }),
    );
  },
};

export const CreateFailed: Story = {
  render: () => (
    <CreateApiKeyDialog {...FORM} error="failed" onSubmit={onSubmit} secret={undefined} />
  ),
};

export const Secret: Story = {
  render: () => <CreateApiKeyDialog {...FORM} onSubmit={onSubmit} secret={STORY_SECRET} />,
  play: async ({ canvasElement }) => {
    const scope = await dialog(canvasElement);
    await expect(scope.getByLabelText('API key')).toHaveValue(STORY_SECRET);
    await userEvent.keyboard('{Escape}');
    await expect(scope.queryByRole('button', { name: 'Close' })).toBeNull();
    await expect(onCancel).not.toHaveBeenCalled();
    await userEvent.click(scope.getByRole('button', { name: 'Done' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
  },
};

export const Edit: Story = {
  render: () => <ApiKeyDialog {...EDIT} apiKey={REPORTING} />,
  play: async ({ canvasElement }) => {
    const scope = await dialog(canvasElement);
    const save = scope.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeDisabled();
    const transfers = within(scope.getByRole('group', { name: 'Transfer' }));
    await userEvent.click(transfers.getByRole('checkbox', { name: 'Get' }));
    await userEvent.click(save);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(REPORTING, {
        scopes: REPORTING.scopes.filter(({ entity }) => entity !== 'Transfer'),
      }),
    );
  },
};

export const EditChangedBySomeoneElse: Story = {
  render: () => <ApiKeyDialog {...EDIT} apiKey={REPORTING} error="changed" />,
};

export const Expired: Story = {
  render: () => <ApiKeyDialog {...EDIT} apiKey={OLD_EXPORT} />,
  play: async ({ canvasElement }) => {
    const scope = await dialog(canvasElement);
    await expect(scope.getByRole('alert')).toHaveTextContent(
      'This key has expired. Roll it to use it again.',
    );
    await expect(scope.queryByRole('checkbox')).toBeNull();
    await expect(scope.queryByRole('button', { name: 'Save changes' })).toBeNull();
  },
};

export const Roll: Story = {
  render: () => <RollApiKeyDialog {...ROLL} />,
  play: async ({ canvasElement }) => {
    const scope = await dialog(canvasElement);
    await expect(scope.getByText(/It was last used on/)).toBeVisible();
    await userEvent.click(scope.getByRole('button', { name: 'Roll key' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(null));
  },
};

export const RollUnconfirmed: Story = {
  render: () => <RollApiKeyDialog {...ROLL} error="failed" notReloaded />,
  play: async ({ canvasElement }) => {
    const scope = await dialog(canvasElement);
    await expect(scope.getByRole('alert')).toHaveTextContent(
      'We could not confirm the new key. Roll it again to get a working one.',
    );
    await expect(scope.getByRole('button', { name: 'Roll key' })).toBeDisabled();
    await userEvent.click(scope.getByRole('button', { name: 'Try again' }));
    await expect(onReload).toHaveBeenCalledTimes(1);
  },
};
