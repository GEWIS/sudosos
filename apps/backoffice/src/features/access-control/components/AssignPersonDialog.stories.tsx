import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { PersonChoice } from '../hooks/people.pure';
import { accessControlStoryI18n } from '../story-kit';
import { AssignPersonDialog } from './AssignPersonDialog';

const onOpenChange = fn();
const onSearchTextChange = fn();
const onRetrySearch = fn();
const onPersonChange = fn();
const onSubmit = fn();

const anna: PersonChoice = {
  id: 31,
  name: 'Anna de Vries',
  number: 'm7001',
  active: true,
  obstacle: null,
};
const bram: PersonChoice = {
  id: 32,
  name: 'Bram Jansen',
  number: 'm7002',
  active: false,
  obstacle: null,
};
const chris: PersonChoice = {
  id: 33,
  name: 'Chris Bakker',
  number: 'm7003',
  active: true,
  obstacle: 'has-role',
};
const daan: PersonChoice = {
  id: 34,
  name: 'Daan Visser',
  number: 'E34',
  active: true,
  obstacle: 'out-of-scope',
};

const FULL_CONTROL =
  'Treasurer can manage roles and permissions. Anna de Vries could give themselves any access in SudoSOS. Assign anyway?';

const meta: Meta<typeof AssignPersonDialog> = {
  title: 'Backoffice/AccessControl/AssignPersonDialog',
  component: AssignPersonDialog,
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
    roleName: 'Treasurer',
    givesFullControl: false,
    searchText: '',
    onSearchTextChange,
    searchStatus: 'idle',
    onRetrySearch,
    choices: [],
    person: null,
    onPersonChange,
    pending: false,
    error: null,
    onSubmit,
  },
  beforeEach: async () => {
    for (const handler of [
      onOpenChange,
      onSearchTextChange,
      onRetrySearch,
      onPersonChange,
      onSubmit,
    ]) {
      handler.mockClear();
    }
    await accessControlStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof AssignPersonDialog>;

async function parts(canvasElement: HTMLElement) {
  const dialog = within(canvasElement.ownerDocument.body).getByRole('dialog', {
    name: 'Assign Treasurer',
  });
  await waitFor(() => expect(dialog).toBeVisible(), { timeout: 3000 });
  const scope = within(dialog);
  return {
    dialog,
    scope,
    search: scope.getByRole('combobox', { name: 'Search by name or member number' }),
    submit: scope.getByRole('button', { name: 'Assign' }),
  };
}

async function popupSettled(dialog: HTMLElement) {
  const popup = dialog.querySelector<HTMLElement>('[data-side]')!;
  await waitFor(() => expect(popup.style.animation).not.toBe('none'));
  await Promise.all(popup.getAnimations().map((animation) => animation.finished));
}

export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const { scope, search, submit } = await parts(canvasElement);
    await expect(submit).toBeDisabled();
    await userEvent.type(search, 'A{Enter}');
    await expect(onSearchTextChange).toHaveBeenCalledWith('A');
    await expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    await expect(onOpenChange).toHaveBeenCalledWith(false);
  },
};

export const Searching: Story = {
  args: { searchText: 'an', searchStatus: 'loading' },
  play: async ({ canvasElement }) => {
    const { dialog, scope, search } = await parts(canvasElement);
    await userEvent.click(search);
    await expect(scope.getByRole('status')).toHaveTextContent('Searching people');
    await popupSettled(dialog);
  },
};

export const Found: Story = {
  args: { searchText: 'a', searchStatus: 'ready', choices: [anna, bram, chris, daan] },
  play: async ({ canvasElement }) => {
    const { dialog, scope, search } = await parts(canvasElement);
    await userEvent.click(search);

    const holder = scope.getByRole('option', { name: /Chris Bakker/ });
    await expect(holder).toHaveAttribute('aria-disabled', 'true');
    await expect(holder).toHaveTextContent('Has this role');
    await userEvent.click(holder);
    const outOfScope = scope.getByRole('option', { name: /Daan Visser/ });
    await expect(outOfScope).toHaveAttribute('aria-disabled', 'true');
    await expect(outOfScope).toHaveTextContent('You cannot assign this person');
    await userEvent.click(outOfScope);
    await expect(onPersonChange).not.toHaveBeenCalled();

    await expect(scope.getByRole('option', { name: /Bram Jansen/ })).toHaveTextContent(
      'm7002 · Inactive',
    );
    await popupSettled(dialog);
    await userEvent.click(scope.getByRole('option', { name: /Anna de Vries/ }));
    await expect(onPersonChange).toHaveBeenCalledTimes(1);
    await expect(onPersonChange).toHaveBeenCalledWith(anna);
    await expect(onSearchTextChange).toHaveBeenCalledWith('Anna de Vries');
  },
};

export const NobodyFound: Story = {
  args: { searchText: 'zz', searchStatus: 'ready' },
  play: async ({ canvasElement }) => {
    const { dialog, scope, search } = await parts(canvasElement);
    await userEvent.click(search);
    await expect(scope.getByRole('status')).toHaveTextContent('Nobody matches this search.');
    await popupSettled(dialog);
  },
};

export const SearchFailed: Story = {
  args: { searchText: 'an', searchStatus: 'error' },
  play: async ({ canvasElement }) => {
    const { dialog, scope, search } = await parts(canvasElement);
    await userEvent.click(search);
    await expect(scope.getByRole('status')).toHaveTextContent('The search failed.');
    await userEvent.click(scope.getByRole('button', { name: 'Try again' }));
    await expect(onRetrySearch).toHaveBeenCalledTimes(1);
    await popupSettled(dialog);
  },
};

export const Picked: Story = {
  args: { searchText: 'Anna de Vries', person: anna },
  play: async ({ canvasElement }) => {
    const { scope, search, submit } = await parts(canvasElement);
    await expect(search).toHaveValue('Anna de Vries');
    await expect(scope.queryByText(/can manage roles and permissions/)).toBeNull();
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.type(search, '{Backspace}');
    await expect(onPersonChange).toHaveBeenCalledWith(null);
  },
};

export const FullControlBeforePicking: Story = {
  args: { givesFullControl: true },
  play: async ({ canvasElement }) => {
    const { scope } = await parts(canvasElement);
    await expect(scope.queryByText(/can manage roles and permissions/)).toBeNull();
  },
};

export const FullControl: Story = {
  args: { givesFullControl: true, searchText: 'Anna de Vries', person: anna },
  play: async ({ canvasElement }) => {
    const { scope, submit } = await parts(canvasElement);
    await expect(scope.getByRole('status')).toHaveTextContent(FULL_CONTROL);
    await userEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    await expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledTimes(1);
  },
};

export const Saving: Story = {
  args: { searchText: 'Anna de Vries', person: anna, pending: true },
  play: async ({ canvasElement }) => {
    const { scope, search, submit } = await parts(canvasElement);
    await expect(search).toBeDisabled();
    await expect(submit).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(submit, { pointerEventsCheck: 0 });
    await expect(onSubmit).not.toHaveBeenCalled();
    await expect(scope.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await userEvent.click(scope.getByRole('button', { name: 'Close' }));
    await expect(onOpenChange).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { searchText: 'Anna de Vries', person: anna, error: 'failed' },
  play: async ({ canvasElement }) => {
    const { scope, search, submit } = await parts(canvasElement);
    await expect(scope.getByRole('alert')).toHaveTextContent(
      'That did not save. Check your connection and try again.',
    );
    await expect(search).toHaveValue('Anna de Vries');
    await userEvent.click(submit);
    await expect(onSubmit).toHaveBeenCalledTimes(1);
  },
};

export const Escalation: Story = {
  args: { searchText: 'Anna de Vries', person: anna, error: 'escalation' },
  play: async ({ canvasElement }) => {
    const { scope } = await parts(canvasElement);
    await expect(scope.getByRole('alert')).toHaveTextContent(
      'You can only give permissions you have yourself.',
    );
  },
};

export const ChangedConcurrently: Story = {
  args: { searchText: 'Anna de Vries', person: anna, error: 'changed-concurrently' },
  play: async ({ canvasElement }) => {
    const { scope, search } = await parts(canvasElement);
    await expect(
      scope.getByText('Someone else changed this role. The page now shows the current state.'),
    ).toBeVisible();
    await expect(search).toHaveValue('Anna de Vries');
  },
};
