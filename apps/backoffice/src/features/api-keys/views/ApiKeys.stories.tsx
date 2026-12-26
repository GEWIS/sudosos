import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  ACTIVE_KEYS,
  ALL_KEYS,
  ApiKeysStoryFrame,
  apiKeysStoryI18n,
  NARROWCASTING,
  STORY_TODAY,
} from '../story-kit';
import { ApiKeysContent, type ApiKeysContentProps } from './ApiKeysView';

const onCreate = fn();
const onAction = fn();
const onRetry = fn();

function LoadingThenLoaded(props: ApiKeysContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <ApiKeysContent
        {...props}
        apiKeys={loaded ? props.apiKeys : []}
        state={loaded ? 'loaded' : 'loading'}
      />
    </div>
  );
}

const meta: Meta<typeof ApiKeysContent> = {
  title: 'Backoffice/ApiKeys/List',
  component: ApiKeysContent,
  decorators: [
    (Story) => (
      <ApiKeysStoryFrame>
        <div className="flex flex-col lg:h-[calc(100dvh-3rem)] lg:min-h-[42rem]">
          <Story />
        </div>
      </ApiKeysStoryFrame>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: {
    state: 'loaded',
    apiKeys: ACTIVE_KEYS,
    today: STORY_TODAY,
    status: null,
    canCreate: true,
    canUpdate: true,
    canRevoke: true,
    canOpenUsers: true,
    holdsScopes: () => true,
    onCreate,
    onAction,
    onRetry,
  },
  beforeEach: async () => {
    onCreate.mockClear();
    onAction.mockClear();
    onRetry.mockClear();
    await apiKeysStoryI18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof ApiKeysContent>;

async function openMenu(canvasElement: HTMLElement, name: string) {
  await userEvent.click(
    within(canvasElement).getByRole('button', { name: `Actions for ${name}` }),
  );
  const menu = await within(canvasElement.ownerDocument.body).findByRole('menu');
  await waitFor(() => expect(menu).toBeVisible(), { timeout: 3000 });
  return within(menu);
}

async function menuIsGone(canvasElement: HTMLElement) {
  const body = within(canvasElement.ownerDocument.body);
  await waitFor(() => expect(body.queryByRole('menu')).toBeNull(), { timeout: 3000 });
}

async function closeMenu(canvasElement: HTMLElement) {
  await userEvent.keyboard('{Escape}');
  await menuIsGone(canvasElement);
}

export const Loading: Story = {
  args: { state: 'loading', apiKeys: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'API keys', level: 1 })).toBeVisible();
    await expect(canvas.getByRole('columnheader', { name: 'Status' })).toBeVisible();
    await expect(canvas.queryByText('There are no API keys yet.')).toBeNull();
  },
};

export const Empty: Story = {
  args: { apiKeys: [] },
  play: async ({ canvasElement }) => {
    const table = within(within(canvasElement).getByTestId('api-keys-table'));
    await expect(table.getByText('There are no API keys yet.')).toBeVisible();
    await userEvent.click(table.getByRole('button', { name: 'New API key' }));
    await expect(onCreate).toHaveBeenCalledTimes(1);
  },
};

export const Failed: Story = {
  args: { state: 'error', apiKeys: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('The API keys could not be loaded.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = (name: string) => within(canvas.getByRole('row', { name: new RegExp(name) }));
    await expect(row('Narrowcasting').getByText('Never')).toBeVisible();
    await expect(row('Narrowcasting').getByRole('link', { name: 'Anna de Vries' })).toBeVisible();
    await expect(row('Reporting').getByText('Never used')).toBeVisible();
    await expect(row('Reporting').getByText('+2')).toBeVisible();
    await expect(row('Webshop sync').getByText('Expires soon')).toBeVisible();
    await expect(canvas.queryByRole('alert')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'Narrowcasting' }));
    await expect(onAction).toHaveBeenCalledWith('open', NARROWCASTING);
    const menu = await openMenu(canvasElement, 'Narrowcasting');
    await userEvent.click(menu.getByRole('menuitem', { name: 'Revoke' }));
    await expect(onAction).toHaveBeenLastCalledWith('revoke', NARROWCASTING);
    await menuIsGone(canvasElement);
  },
};

export const WithExpiredKey: Story = {
  args: { apiKeys: ALL_KEYS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      '1 key has expired. Systems that use it have no access.',
    );
    await expect(canvas.getByText(/^Expired on /)).toBeVisible();
    const menu = await openMenu(canvasElement, 'Old export');
    await expect(menu.getByRole('menuitem', { name: 'View' })).toBeVisible();
    await expect(menu.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
    await expect(menu.getByRole('menuitem', { name: 'Roll' })).toBeVisible();
    await closeMenu(canvasElement);
  },
};

export const RollNeedsEveryScope: Story = {
  args: { holdsScopes: () => false },
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement, 'Reporting');
    const roll = menu.getByRole('menuitem', { name: /^Roll/ });
    await expect(roll).toHaveAttribute('aria-disabled', 'true');
    await expect(roll).toHaveTextContent(
      'You can only roll a key when you have all its permissions yourself.',
    );
    await closeMenu(canvasElement);
  },
};

export const ReadOnly: Story = {
  args: { canCreate: false, canUpdate: false, canRevoke: false, canOpenUsers: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'New API key' })).toBeNull();
    await expect(canvas.queryByRole('link')).toBeNull();
    const menu = await openMenu(canvasElement, 'Reporting');
    await expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['View']);
    await closeMenu(canvasElement);
  },
};

export const LoadingKeepsLoadedSize: Story = {
  render: (args) => <LoadingThenLoaded {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const measure = () => {
      const table = canvas.getByTestId('api-keys-table');
      const row = table.querySelectorAll('tbody tr')[0]!;
      return [canvas.getByRole('heading', { level: 1 }), table, row].map((element) =>
        element.getBoundingClientRect(),
      );
    };
    const before = measure();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(await canvas.findByRole('button', { name: 'Reporting' })).toBeVisible();
    const after = measure();
    for (const [index, rect] of after.entries()) {
      await expect(rect.top).toBeCloseTo(before[index]!.top, 0);
      await expect(rect.height).toBeCloseTo(before[index]!.height, 0);
      await expect(rect.width).toBeCloseTo(before[index]!.width, 0);
    }
  },
};
