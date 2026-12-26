// @vitest-environment happy-dom
import { ApiError, type TaskResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TasksView } from './TasksView';

const mocks = vi.hoisted(() => ({
  can: vi.fn(),
  queue: vi.fn(),
  search: vi.fn(),
  navigate: vi.fn(),
  refresh: vi.fn(),
  retry: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: () => ({ can: mocks.can, token: null }),
  useTasks: mocks.queue,
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useSearch: mocks.search,
  useNavigate: () => mocks.navigate,
}));

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });
const task: TaskResponse = {
  id: 17,
  type: 'send-notification',
  status: 'failed',
  attempts: 5,
  maxAttempts: 5,
  retryable: true,
  lastError: 'DELIVERY_FAILED',
};
const data = { records: [task], _pagination: { count: 1 } };
let host: HTMLDivElement;
let root: Root;

function render(list: { data?: typeof data; error?: Error } = { data }) {
  mocks.queue.mockReturnValue({
    list,
    stats: { data: { pending: 0, processing: 0, completed: 0, failed: 1 } },
    detail: {},
    retry: { reset: vi.fn(), mutate: mocks.retry },
    refresh: mocks.refresh,
  });
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <TasksView />
      </I18nextProvider>,
    ),
  );
}

function button(label: string) {
  return [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.can.mockReturnValue(true);
  mocks.search.mockReturnValue({});
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('does not request tasks without permission and handles a revoked grant', () => {
  mocks.can.mockReturnValue(false);
  render();
  expect(mocks.queue).not.toHaveBeenCalled();
  expect(host.textContent).toContain(en.tasks.denied);
  mocks.can.mockReturnValue(true);
  render({ error: new ApiError(403, 'Denied') });
  expect(host.textContent).toContain(en.tasks.denied);
});

it('keeps the last page visible when refresh fails and warns only about stale results', () => {
  render();
  expect(host.querySelector('h1')?.textContent).toBe(en.tasks.title);
  expect(host.textContent).not.toContain(en.tasks.stale);
  act(() => button('Refresh')!.click());
  expect(mocks.refresh).toHaveBeenCalledOnce();
  render({ data, error: new Error('Offline') });
  expect(host.textContent).toContain(en.tasks.stale);
  expect(button('Notification #17')).toBeDefined();
  render({ error: new Error('Offline') });
  expect(host.textContent).toContain(en.tasks.error);
  expect(button('Notification #17')).toBeUndefined();
});

it('opens a failed notification from the filtered list and checks retry permission separately', () => {
  mocks.search.mockReturnValue({ status: 'failed' });
  render();
  act(() => button('Notification #17')!.click());
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({ search: expect.objectContaining({ open: 17, status: 'failed' }) }),
  );
  mocks.search.mockReturnValue({ status: 'failed', open: 17 });
  mocks.can.mockImplementation((action: string) => action === 'get');
  render();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(en.tasks.DELIVERY_FAILED);
  expect(button('Retry delivery')).toBeUndefined();
  mocks.can.mockReturnValue(true);
  render();
  act(() => button('Retry delivery')!.click());
  expect(mocks.retry).toHaveBeenCalledWith(17);
});
