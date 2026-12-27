// @vitest-environment happy-dom
import type * as SudososApiModule from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleBackofficeRouteTree, createBackofficeRouteTrees } from '../../../route-trees';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';
import { ServerSettingsView } from './ServerSettingsView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  can: vi.fn(),
  ping: vi.fn(),
  wrapped: vi.fn(),
  refetchPing: vi.fn(),
  refetchWrapped: vi.fn(),
  saveMaintenance: vi.fn(),
  saveWrapped: vi.fn(),
  serviceMessage: vi.fn(),
  saveServiceMessage: vi.fn(),
  opening: vi.fn(),
  categories: vi.fn(),
  refetchOpening: vi.fn(),
  refetchCategories: vi.fn(),
  saveOpening: vi.fn(),
  maintenancePending: false,
  wrappedPending: false,
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof SudososApiModule>()),
  useSession: mocks.session,
  usePing: () => mocks.ping(),
  useWrappedEnabled: () => mocks.wrapped(),
  useServiceMessage: () => mocks.serviceMessage(),
  useSetServiceMessage: () => ({ mutateAsync: mocks.saveServiceMessage, isPending: false }),
  useOpeningCategories: () => mocks.opening(),
  useProductCategories: () => mocks.categories(),
  useSetOpeningCategories: () => ({ mutateAsync: mocks.saveOpening, isPending: false }),
  useSetMaintenanceMode: () => ({
    mutateAsync: mocks.saveMaintenance,
    isPending: mocks.maintenancePending,
  }),
  useSetWrappedEnabled: () => ({
    mutateAsync: mocks.saveWrapped,
    isPending: mocks.wrappedPending,
  }),
}));

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function buttonByText(text: string, container: ParentNode = document.body): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
}

function switchById(id: string, container: ParentNode = document.body): HTMLButtonElement {
  const control = container.querySelector<HTMLButtonElement>(`#${id}`);
  if (!control) throw new Error(`Switch ${id} not found`);
  return control;
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function pingQuery(data: { maintenanceMode: boolean } | undefined, patch: Record<string, unknown> = {}) {
  return {
    data,
    isPending: data === undefined && !patch.isError,
    isError: false,
    isFetching: false,
    error: null,
    refetch: mocks.refetchPing,
    ...patch,
  };
}

function wrappedQuery(data: { enabled: boolean } | undefined, patch: Record<string, unknown> = {}) {
  return {
    data,
    isPending: data === undefined && !patch.isError,
    isError: false,
    isFetching: false,
    error: null,
    refetch: mocks.refetchWrapped,
    ...patch,
  };
}

function serviceMessageQuery(message: string) {
  return { data: { message }, isError: false, error: null, refetch: vi.fn() };
}

function messageCard(): HTMLElement {
  return host.querySelector<HTMLElement>('[data-testid="service-message-card"]')!;
}

function messageField(): HTMLTextAreaElement {
  return messageCard().querySelector('textarea')!;
}

async function typeMessage(value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(messageField(), value);
    messageField().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function messageStatus(): string | null {
  return messageCard().querySelector('[role="status"]')!.textContent;
}

async function saveMessage() {
  await act(async () => {
    buttonByText('Save message', messageCard())?.click();
  });
  await flushMicrotasks();
}

const CATEGORIES = [
  { id: 4, name: 'Alcoholic' },
  { id: 3, name: 'Non-alcoholic' },
];

function openingQuery(
  data: { beforeAlcoholTimeId: number | null; fromAlcoholTimeId: number | null } | undefined,
  patch: Record<string, unknown> = {},
) {
  return { data, isError: false, isFetching: false, error: null, refetch: mocks.refetchOpening, ...patch };
}

function categoriesQuery(data: typeof CATEGORIES | undefined, patch: Record<string, unknown> = {}) {
  return { data, isError: false, isFetching: false, error: null, refetch: mocks.refetchCategories, ...patch };
}

function openingCard(): HTMLElement {
  return host.querySelector<HTMLElement>('[data-testid="opening-categories-card"]')!;
}

function categorySelect(label: string): HTMLButtonElement {
  const id = [...openingCard().querySelectorAll('label')].find(
    (candidate) => candidate.textContent === label,
  )!.htmlFor;
  return document.getElementById(id) as HTMLButtonElement;
}

async function pick(label: string, option: string) {
  await act(async () => {
    categorySelect(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const item = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent === option,
  )!;
  await act(async () => {
    item.focus();
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await flushMicrotasks();
}

function setPermissions(
  options: {
    maintenance?: boolean;
    wrapped?: boolean;
    opening?: boolean;
    banner?: boolean;
    serviceMessage?: boolean;
  } = {},
) {
  const maintenance = options.maintenance ?? true;
  const wrapped = options.wrapped ?? true;
  const banner = options.banner ?? false;
  const serviceMessage = options.serviceMessage ?? false;
  const opening = options.opening ?? true;
  mocks.can.mockImplementation((action: string, _relation: unknown, resource: string, attribute?: string) => {
    if (action === 'get' && resource === 'Banner' && attribute === '*') return banner;
    if (action === 'update' && resource === 'Maintenance' && attribute === '*') return maintenance;
    if (action === 'update' && resource === 'ServerSettings' && attribute === 'wrappedEnabled') {
      return wrapped;
    }
    if (action === 'update' && resource === 'ServerSettings' && attribute === 'serviceMessage') {
      return serviceMessage;
    }
    if (action === 'update' && resource === 'ServerSettings' && attribute === 'openingCategories') {
      return opening;
    }
    return false;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.maintenancePending = false;
  mocks.wrappedPending = false;
  setPermissions();
  mocks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN' },
    organs: [],
    overrideMaintenance: true,
    can: (...args: unknown[]) => mocks.can(...args),
  });
  mocks.ping.mockReturnValue(pingQuery({ maintenanceMode: false }));
  mocks.wrapped.mockReturnValue(wrappedQuery({ enabled: false }));
  mocks.serviceMessage.mockReturnValue(serviceMessageQuery(''));
  mocks.saveServiceMessage.mockResolvedValue(undefined);
  mocks.opening.mockReturnValue(openingQuery({ beforeAlcoholTimeId: 3, fromAlcoholTimeId: null }));
  mocks.categories.mockReturnValue(categoriesQuery(CATEGORIES));
  mocks.saveOpening.mockResolvedValue(undefined);
  mocks.saveMaintenance.mockResolvedValue(undefined);
  mocks.saveWrapped.mockResolvedValue(undefined);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('ServerSettingsView', () => {
  it('shows a no-access alert without fetching when the session lacks both update grants', () => {
    setPermissions({ maintenance: false, wrapped: false, opening: false, banner: true });
    render(<ServerSettingsView />);

    expect(host.textContent).toContain('No access to server settings');
    expect(host.textContent).toContain('Your account does not have permission to view server settings.');
    expect(mocks.ping).not.toHaveBeenCalled();
    expect(mocks.wrapped).not.toHaveBeenCalled();
  });

  it('renders independent loading and failed cards and retries the failed read', () => {
    mocks.ping.mockReturnValue(pingQuery(undefined));
    mocks.wrapped.mockReturnValue(
      wrappedQuery(undefined, { isError: true, error: new Error('Request failed with status 500') }),
    );
    render(<ServerSettingsView />);

    const maintenanceCard = host.querySelector<HTMLElement>('[data-testid="maintenance-settings-card"]')!;
    const wrappedCard = host.querySelector<HTMLElement>('[data-testid="wrapped-settings-card"]')!;
    expect(maintenanceCard.getAttribute('aria-busy')).toBe('true');
    expect(wrappedCard.textContent).toContain('Could not load Wrapped setting.');
    expect(wrappedCard.textContent).toContain('Request failed with status 500');
    expect(host.textContent).not.toContain('Off');

    const retry = buttonByText('Retry', wrappedCard);
    act(() => retry?.click());
    expect(mocks.refetchWrapped).toHaveBeenCalledTimes(1);
  });

  it('keeps the last loaded value visible while refetching and shows checking status', () => {
    mocks.ping.mockReturnValue(pingQuery({ maintenanceMode: true }, { isFetching: true }));
    mocks.wrapped.mockReturnValue(
      wrappedQuery({ enabled: false }, { isFetching: true, isError: true, error: new Error('Refetch failed') }),
    );
    render(<ServerSettingsView />);

    expect(host.textContent).toContain('Checking...');
    expect(host.textContent).toContain('Refetch failed');
    const maintenanceSwitch = switchById('maintenance-mode-switch', host);
    expect(maintenanceSwitch.getAttribute('aria-checked')).toBe('true');
    const wrappedSwitch = switchById('wrapped-enabled-switch', host);
    expect(wrappedSwitch.getAttribute('aria-checked')).toBe('false');
  });

  it('confirms before enabling maintenance, cancels without a write and disables without a dialog', async () => {
    render(<ServerSettingsView />);

    act(() => switchById('maintenance-mode-switch', host).click());
    const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog()?.textContent).toContain('Enable maintenance mode?');
    expect(dialog()?.textContent).toContain('Existing sessions are not signed out');
    act(() => buttonByText('Cancel', dialog()!)?.click());
    expect(dialog()).toBeNull();
    expect(mocks.saveMaintenance).not.toHaveBeenCalled();

    act(() => switchById('maintenance-mode-switch', host).click());
    const confirm = () => buttonByText('Enable maintenance', dialog()!);
    await act(async () => {
      confirm()?.click();
      await Promise.resolve();
    });
    await flushMicrotasks();
    expect(mocks.saveMaintenance).toHaveBeenCalledWith(true);
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('Maintenance mode enabled.');

    mocks.ping.mockReturnValue(pingQuery({ maintenanceMode: true }));
    render(<ServerSettingsView />);
    act(() => switchById('maintenance-mode-switch', host).click());
    await flushMicrotasks();
    expect(mocks.saveMaintenance).toHaveBeenLastCalledWith(false);
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('Maintenance mode disabled.');
  });

  it('disables the confirm action while a maintenance save is pending', () => {
    render(<ServerSettingsView />);
    act(() => switchById('maintenance-mode-switch', host).click());
    mocks.maintenancePending = true;
    render(<ServerSettingsView />);
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const save = buttonByText('Saving...', dialog!);
    expect(save?.getAttribute('aria-disabled')).toBe('true');
    expect(buttonByText('Cancel', dialog!)?.disabled).toBe(true);
    expect(switchById('maintenance-mode-switch', host).getAttribute('aria-busy')).toBe('true');
  });

  it('toggles Wrapped immediately, clears errors on retry and reports failures', async () => {
    render(<ServerSettingsView />);

    await act(async () => {
      switchById('wrapped-enabled-switch', host).click();
      await Promise.resolve();
    });
    await flushMicrotasks();
    expect(mocks.saveWrapped).toHaveBeenCalledWith(true);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('Wrapped visible.');

    mocks.saveWrapped.mockRejectedValueOnce(new Error('Request failed with status 500'));
    await act(async () => {
      switchById('wrapped-enabled-switch', host).click();
      await Promise.resolve();
    });
    await flushMicrotasks();
    const wrappedCard = host.querySelector<HTMLElement>('[data-testid="wrapped-settings-card"]')!;
    expect(wrappedCard.textContent).toContain('Could not save Wrapped setting.');
    expect(wrappedCard.textContent).toContain('Request failed with status 500');

    mocks.saveWrapped.mockResolvedValueOnce(undefined);
    const retry = buttonByText('Retry', wrappedCard);
    await act(async () => {
      retry?.click();
      await Promise.resolve();
    });
    await flushMicrotasks();
    expect(mocks.saveWrapped).toHaveBeenLastCalledWith(true);
    expect(wrappedCard.textContent).not.toContain('Could not save Wrapped setting.');
  });

  it('shows permission and override hints instead of letting a partial admin lock themselves out', () => {
    setPermissions({ maintenance: false, wrapped: true });
    render(<ServerSettingsView />);
    expect(switchById('maintenance-mode-switch', host).disabled).toBe(true);
    expect(host.textContent).toContain('You do not have permission to change maintenance mode.');
    expect(switchById('wrapped-enabled-switch', host).disabled).toBe(false);

    setPermissions({ maintenance: true, wrapped: true });
    mocks.session.mockReturnValue({
      user: { id: 2, type: 'LOCAL_USER' },
      organs: [],
      overrideMaintenance: false,
      can: (...args: unknown[]) => mocks.can(...args),
    });
    render(<ServerSettingsView />);
    expect(switchById('maintenance-mode-switch', host).disabled).toBe(true);
    expect(host.textContent).toContain('Enabling maintenance requires maintenance override.');
    expect(switchById('wrapped-enabled-switch', host).disabled).toBe(false);
  });
});

describe('service message', () => {
  it('saves the trimmed message, confirms it until the next edit and then has nothing left to save', async () => {
    setPermissions({ maintenance: false, wrapped: false, serviceMessage: true });
    render(<ServerSettingsView />);
    expect(buttonByText('Save message', messageCard())?.disabled).toBe(true);

    await typeMessage('  Top-ups are down ');
    mocks.saveServiceMessage.mockImplementation(async () => {
      mocks.serviceMessage.mockReturnValue(serviceMessageQuery('Top-ups are down'));
    });
    await saveMessage();

    expect(mocks.saveServiceMessage.mock.calls).toEqual([['Top-ups are down']]);
    expect(messageStatus()).toBe('Service message saved.');
    expect(messageField().value).toBe('Top-ups are down');
    expect(buttonByText('Save message', messageCard())?.disabled).toBe(true);

    await typeMessage('Top-ups are slow');
    expect(messageStatus()).toBe('');
    mocks.saveServiceMessage.mockRejectedValue(new Error('Request failed with status 500'));
    await saveMessage();
    expect(messageCard().querySelector('[role="alert"]')).not.toBeNull();
    expect(messageStatus()).toBe('');
  });

  it('removes the message by saving an empty text', async () => {
    setPermissions({ serviceMessage: true });
    mocks.serviceMessage.mockReturnValue(serviceMessageQuery('Top-ups are down'));
    render(<ServerSettingsView />);

    await typeMessage('');
    await saveMessage();

    expect(mocks.saveServiceMessage.mock.calls).toEqual([['']]);
    expect(messageStatus()).toBe('Service message removed.');
  });

  it('keeps the draft through a refetch and a failed save', async () => {
    setPermissions({ serviceMessage: true });
    render(<ServerSettingsView />);
    await typeMessage('My draft');

    mocks.serviceMessage.mockReturnValue(serviceMessageQuery('Changed by someone else'));
    render(<ServerSettingsView />);
    expect(messageField().value).toBe('My draft');

    mocks.saveServiceMessage.mockRejectedValueOnce(new Error('Request failed with status 500'));
    await saveMessage();
    expect(messageCard().textContent).toContain('Could not save the service message.');
    expect(messageCard().textContent).toContain('Request failed with status 500');
    expect(messageField().value).toBe('My draft');
    expect(buttonByText('Save message', messageCard())?.disabled).toBe(false);
  });

  it('follows a change made elsewhere while there is no draft', () => {
    setPermissions({ serviceMessage: true });
    render(<ServerSettingsView />);
    mocks.serviceMessage.mockReturnValue(serviceMessageQuery('Changed by someone else'));
    render(<ServerSettingsView />);
    expect(messageField().value).toBe('Changed by someone else');
  });

  it('is read-only without the serviceMessage permission', () => {
    render(<ServerSettingsView />);
    expect(messageField().disabled).toBe(true);
    expect(messageCard().textContent).toContain('You do not have permission to change the service message.');
  });
});

describe('opening categories', () => {
  it('shows the stored categories, and All where none is set', () => {
    render(<ServerSettingsView />);
    expect(categorySelect('Before alcohol time').textContent).toBe('Non-alcoholic');
    expect(categorySelect('From alcohol time').textContent).toBe('All');
  });

  it('saves a picked category together with the other one', async () => {
    render(<ServerSettingsView />);
    await pick('From alcohol time', 'Alcoholic');
    expect(mocks.saveOpening).toHaveBeenCalledWith({ beforeAlcoholTimeId: 3, fromAlcoholTimeId: 4 });
    expect(host.textContent).toContain('Opening categories saved.');
  });

  it('clears a category with All', async () => {
    render(<ServerSettingsView />);
    await pick('Before alcohol time', 'All');
    expect(mocks.saveOpening).toHaveBeenCalledWith({ beforeAlcoholTimeId: null, fromAlcoholTimeId: null });
  });

  it('says that a stored category was deleted, and drops it with the next save', async () => {
    mocks.opening.mockReturnValue(openingQuery({ beforeAlcoholTimeId: 99, fromAlcoholTimeId: null }));
    render(<ServerSettingsView />);
    expect(categorySelect('Before alcohol time').textContent).toBe('Deleted category');
    await pick('From alcohol time', 'Alcoholic');
    expect(mocks.saveOpening).toHaveBeenCalledWith({ beforeAlcoholTimeId: null, fromAlcoholTimeId: 4 });
  });

  it('offers to repeat a failed save', async () => {
    mocks.saveOpening.mockRejectedValueOnce(new Error('Request failed with status 500'));
    render(<ServerSettingsView />);
    await pick('From alcohol time', 'Alcoholic');
    expect(openingCard().textContent).toContain('Could not save the opening categories.');
    act(() => buttonByText('Retry', openingCard())?.click());
    await flushMicrotasks();
    expect(mocks.saveOpening).toHaveBeenCalledTimes(2);
    expect(mocks.saveOpening).toHaveBeenLastCalledWith({ beforeAlcoholTimeId: 3, fromAlcoholTimeId: 4 });
    expect(openingCard().textContent).not.toContain('Could not save');
  });

  it('shows no choice while loading or when the categories cannot load', () => {
    mocks.categories.mockReturnValue(categoriesQuery(undefined));
    render(<ServerSettingsView />);
    expect(openingCard().getAttribute('aria-busy')).toBe('true');
    expect(openingCard().querySelector('[role="combobox"]')).toBeNull();

    mocks.categories.mockReturnValue(categoriesQuery(undefined, { isError: true, error: new Error('No access') }));
    render(<ServerSettingsView />);
    expect(openingCard().textContent).toContain('No access');
    act(() => buttonByText('Retry', openingCard())?.click());
    expect(mocks.refetchOpening).toHaveBeenCalledTimes(1);
    expect(mocks.refetchCategories).toHaveBeenCalledTimes(1);
  });

  it('is read-only without the permission', () => {
    setPermissions({ opening: false });
    render(<ServerSettingsView />);
    expect(categorySelect('Before alcohol time').disabled).toBe(true);
    expect(openingCard().textContent).toContain('You do not have permission to change the opening categories.');
  });
});

describe('operations routes include server settings', () => {
  it('registers the exact server-settings nav guard and authenticated route', () => {
    expect(navItems).toHaveLength(4);
    const item = navItems.find((candidate) => candidate.id === 'server-settings');
    expect(item).toMatchObject({
      domain: 'operations',
      order: 2,
      to: '/operations/server-settings',
      labelKey: 'operations.serverSettings.nav',
    });
    expect(
      item?.isAllowed({
        user: { id: 1, type: 'LOCAL_ADMIN' },
        token: 'tok',
        can: (action, _relation, resource) => action === 'get' && resource === 'Banner',
      }),
    ).toBe(false);
    expect(
      item?.isAllowed({
        user: { id: 1, type: 'LOCAL_USER' },
        token: 'tok',
        can: (action, _relation, resource, attribute) =>
          action === 'update' && resource === 'Maintenance' && attribute === '*',
      }),
    ).toBe(true);
    expect(
      item?.isAllowed({
        user: { id: 1, type: 'LOCAL_USER' },
        token: 'tok',
        can: (action, _relation, resource, attribute) =>
          action === 'update' && resource === 'ServerSettings' && attribute === 'wrappedEnabled',
      }),
    ).toBe(true);

    const trees = createBackofficeRouteTrees();
    const routes = registerRoutes(trees);
    const routeTree = assembleBackofficeRouteTree(trees, routes);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/operations/server-settings'] }),
      context: undefined!,
    });
    expect(Object.keys(router.routesById)).toEqual(
      expect.arrayContaining(['/authenticated/operations/banners', '/authenticated/operations/server-settings']),
    );
  });
});
