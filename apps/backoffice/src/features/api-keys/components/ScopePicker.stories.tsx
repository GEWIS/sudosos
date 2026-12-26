import type { ApiKeyScopeResponse } from '@sudosos/api';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import { scopeGroups } from '../hooks/scopes.pure';
import { apiKeysStoryI18n, REPORTING, SCOPE_OPTIONS } from '../story-kit';
import { ScopePicker, type ScopePickerProps } from './ScopePicker';

const onChange = fn();
const onRetry = fn();

function ChoosingPicker(props: ScopePickerProps) {
  const [value, setValue] = useState<readonly ApiKeyScopeResponse[]>(props.value);
  return (
    <ScopePicker
      {...props}
      onChange={(next) => {
        setValue(next);
        props.onChange(next);
      }}
      value={value}
    />
  );
}

const meta: Meta<typeof ScopePicker> = {
  title: 'Backoffice/ApiKeys/ScopePicker',
  component: ScopePicker,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={apiKeysStoryI18n}>
        <div className="max-w-2xl bg-card p-6">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  render: (args) => <ChoosingPicker {...args} />,
  args: {
    state: 'loaded',
    groups: scopeGroups(SCOPE_OPTIONS, [], () => true),
    value: [],
    disabled: false,
    onChange,
    onRetry,
  },
  beforeEach: async () => {
    onChange.mockClear();
    onRetry.mockClear();
    await apiKeysStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof ScopePicker>;

export const NothingChosen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('0 scopes chosen')).toBeVisible();
    for (const checkbox of canvas.getAllByRole('checkbox')) await expect(checkbox).not.toBeChecked();
  },
};

export const EmailIsASeparateChoice: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const user = within(canvas.getByRole('group', { name: 'User' }));
    await expect(user.queryByRole('checkbox', { name: 'Including email addresses' })).toBeNull();
    await userEvent.click(user.getByRole('checkbox', { name: 'Get' }));
    const email = user.getByRole('checkbox', { name: 'Including email addresses' });
    await expect(email).not.toBeChecked();
    await userEvent.click(email);
    await expect(onChange).toHaveBeenLastCalledWith([
      { entity: 'User', action: 'get', attributes: ['id', 'firstName', 'lastName', 'email'] },
    ]);
    await expect(canvas.getByText('1 scope chosen')).toBeVisible();
  },
};

export const Filtered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const filter = canvas.getByRole('searchbox', { name: 'Filter scopes' });
    await userEvent.type(filter, 'invoice get');
    await expect(canvas.getAllByRole('checkbox')).toHaveLength(1);
    await userEvent.type(filter, 'x');
    await expect(canvas.getByText('No scopes match this filter.')).toBeVisible();
  },
};

export const ScopesTheAdminLacks: Story = {
  args: {
    groups: scopeGroups(SCOPE_OPTIONS, REPORTING.scopes, (_action, _relation, resource) =>
      ['Invoice', 'Balance'].includes(resource),
    ),
    value: REPORTING.scopes,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const transfer = within(canvas.getByRole('group', { name: 'Transfer' }));
    const read = transfer.getByRole('checkbox', { name: 'Get' });
    await expect(read).toBeChecked();
    await expect(read).toHaveAccessibleDescription('You do not have this permission yourself.');
    await expect(canvas.queryByRole('group', { name: 'Banner' })).toBeNull();
  },
};

export const Loading: Story = { args: { state: 'loading', groups: [] } };

export const Failed: Story = {
  args: { state: 'error', groups: [] },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const WithoutAChoice: Story = { args: { error: 'Choose at least one scope.' } };
