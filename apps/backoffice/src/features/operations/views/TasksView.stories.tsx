import { useState } from 'react';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import { TasksContent, type TasksContentProps } from '../components/TasksContent';
import { parseTaskSearch } from '../hooks/tasks.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });
const retry = fn();
const change = fn();
const meta: Meta<typeof TasksContent> = {
  title: 'Backoffice/Operations/Background tasks',
  component: TasksContent,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="flex h-[36rem] flex-col">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: {
    state: 'loaded',
    search: parseTaskSearch({}),
    onChange: change,
    onRefresh: fn(),
    onRetry: retry,
    total: 3,
    rows: [
      {
        id: 21,
        type: 'user-sync-preview',
        status: 'processing',
        attempts: 1,
        maxAttempts: 5,
        retryable: false,
        createdAt: '2026-01-02T10:00:00Z',
        progress: { total: 3000, passed: 900, skipped: 50, failed: 1, unchecked: 0 },
      },
      {
        id: 20,
        type: 'send-notification',
        status: 'failed',
        attempts: 5,
        maxAttempts: 5,
        retryable: true,
        createdAt: '2026-01-02T09:00:00Z',
        lastError: 'DELIVERY_FAILED',
      },
      {
        id: 19,
        type: 'nightly-user-sync',
        status: 'completed',
        attempts: 1,
        maxAttempts: 5,
        retryable: false,
        createdAt: '2026-01-02T00:11:00Z',
      },
    ],
    counts: { pending: 0, processing: 1, failed: 1, completed: 1 },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;
export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /Failed 1/ }));
    await expect(change).toHaveBeenCalledWith({ status: 'failed', page: 1, open: undefined });
  },
};
export const Loading: Story = { args: { state: 'loading', rows: [], counts: undefined } };
export const Empty: Story = {
  args: { rows: [], total: 0, counts: { pending: 0, processing: 0, failed: 0, completed: 0 } },
};
export const Failed: Story = { args: { state: 'error', rows: [], counts: undefined } };
export const Stale: Story = { args: { stale: true } };
export const Retry: Story = {
  args: { search: parseTaskSearch({ open: 20 }) },
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Retry delivery' }));
    await expect(retry).toHaveBeenCalledWith(20);
  },
};
export const ReadOnly: Story = {
  args: { search: parseTaskSearch({ open: 20 }), onRetry: undefined },
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog'));
    await expect(dialog.queryByText('Retry delivery')).toBeNull();
  },
};
function LoadingSwap(props: TasksContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setLoaded(true)}>
        Finish loading
      </button>
      <TasksContent {...props} state={loaded ? 'loaded' : 'loading'} />
    </>
  );
}
export const Stable: Story = {
  render: (props) => <LoadingSwap {...props} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const height = () => canvas.getByTestId('tasks').getBoundingClientRect().height;
    const before = height();
    await userEvent.click(canvas.getByRole('button', { name: 'Finish loading' }));
    await expect(height()).toBe(before);
  },
};
