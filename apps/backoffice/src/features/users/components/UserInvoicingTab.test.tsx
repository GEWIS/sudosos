// @vitest-environment happy-dom
import {
  ApiError,
  can,
  type InvoiceUserResponse,
  type PermissionEntry,
  type UserResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserInvoicingTab } from './UserInvoicingTab';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  useDefaults: vi.fn(),
  upsert: vi.fn(),
  remove: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useInvoiceUserDefaults: mocks.useDefaults,
  useUpsertInvoiceUserDefaults: () => ({ mutateAsync: mocks.upsert }),
  useDeleteInvoiceUserDefaults: () => ({ mutateAsync: mocks.remove }),
}));

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

const account: UserResponse = {
  id: 55,
  firstName: 'Acme',
  lastName: 'BV',
  type: 'INVOICE',
  active: true,
  deleted: false,
  ofAge: false,
  canGoIntoDebt: true,
  tosRequired: false,
  acceptedToS: 'NOT_REQUIRED',
};

const saved: InvoiceUserResponse = {
  user: { id: 55, firstName: 'Acme', lastName: 'BV' },
  street: 'Den Dolech 2',
  postalCode: '5612 AZ',
  city: 'Eindhoven',
  country: 'Nederland',
  automatic: true,
};

let root: Root;
let host: HTMLDivElement;
let router: ReturnType<typeof makeRouter>;
let data: InvoiceUserResponse | null | undefined;
let isError: boolean;
let user: UserResponse;
let version = 0;
const listeners = new Set<() => void>();

function rerender() {
  act(() => {
    version += 1;
    listeners.forEach((listener) => listener());
  });
}

function Page() {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
  return <UserInvoicingTab user={user} />;
}

function makeRouter() {
  const rootRoute = createRootRoute({ component: Outlet });
  const tab = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Page });
  const other = createRoute({
    getParentRoute: () => rootRoute,
    path: '/other',
    component: () => <div data-testid="other-page">Other</div>,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([tab, other]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
}

async function mount() {
  router = makeRouter();
  await router.load();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );
  });
}

function allow(...actions: string[]) {
  const permissions: PermissionEntry[] = actions.map((action) => ({
    action,
    relation: 'all',
    resource: 'Invoice',
    attributes: ['*'],
  }));
  mocks.session.mockReturnValue({
    can: (
      action: Parameters<typeof can>[1],
      relation: Parameters<typeof can>[2],
      resource: Parameters<typeof can>[3],
      attribute?: Parameters<typeof can>[4],
    ) => can(permissions, action, relation, resource, attribute),
  });
}

function button(name: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
}

async function press(name: string) {
  const target = button(name);
  expect(target, name).toBeDefined();
  await act(async () => target!.click());
}

function input(label: string): HTMLInputElement {
  const match = [...host.querySelectorAll('label')].find((el) => el.textContent === label);
  return host.ownerDocument.getElementById(match!.htmlFor) as HTMLInputElement;
}

function automatic(): HTMLButtonElement {
  return host.querySelector('[role="checkbox"]')!;
}

async function type(label: string, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  await act(async () => {
    descriptor?.set?.call(input(label), value);
    input(label).dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function fillAll() {
  await type('Street', ' Markt 1 ');
  await type('Postal code', '1234 AB');
  await type('City', 'Delft');
  await type('Country', 'Nederland');
}

async function leave() {
  await act(async () => {
    void router.navigate({ to: '/other' });
    await Promise.resolve();
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
  data = saved;
  isError = false;
  user = account;
  allow('get', 'update', 'delete');
  mocks.useDefaults.mockImplementation(() => ({ data, isError, refetch: mocks.refetch }));
  mocks.upsert.mockResolvedValue({});
  mocks.remove.mockResolvedValue(undefined);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('UserInvoicingTab', () => {
  it('shows the saved billing details, including automatic invoicing', async () => {
    await mount();

    expect(mocks.useDefaults).toHaveBeenCalledWith(55);
    expect(input('Street').value).toBe('Den Dolech 2');
    expect(input('Postal code').value).toBe('5612 AZ');
    expect(input('City').value).toBe('Eindhoven');
    expect(input('Country').value).toBe('Nederland');
    expect(automatic().getAttribute('aria-checked')).toBe('true');
    expect(button('Save changes')?.disabled).toBe(true);
  });

  it('shows an empty form and no error when nothing is saved', async () => {
    data = null;
    await mount();

    expect(input('Street').value).toBe('');
    expect(automatic().getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button('Clear billing details')).toBeUndefined();
  });

  it('saves all four fields and keeps automatic invoicing on', async () => {
    await mount();
    await type('City', ' Helmond ');
    await press('Save changes');

    expect(mocks.upsert).toHaveBeenCalledWith({
      path: { id: 55 },
      body: {
        street: 'Den Dolech 2',
        postalCode: '5612 AZ',
        city: 'Helmond',
        country: 'Nederland',
        automatic: true,
      },
    });
    expect(input('City').value).toBe('Helmond');
    expect(button('Save changes')?.disabled).toBe(true);
  });

  it('saves a new record with automatic invoicing as ticked', async () => {
    data = null;
    await mount();
    await fillAll();
    await act(async () => automatic().click());
    await press('Save changes');

    expect(mocks.upsert).toHaveBeenCalledWith({
      path: { id: 55 },
      body: {
        street: 'Markt 1',
        postalCode: '1234 AB',
        city: 'Delft',
        country: 'Nederland',
        automatic: true,
      },
    });
  });

  it('validates required and too long fields without saving', async () => {
    data = null;
    await mount();
    await type('Street', 'x'.repeat(256));
    await press('Save changes');

    expect(host.textContent).toContain('Use at most 255 characters.');
    expect(host.textContent).toContain('Fill in this field.');
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('keeps the edits and says so when saving fails', async () => {
    mocks.upsert.mockRejectedValue(new ApiError(500, 'Server error', {}));
    await mount();
    await type('City', 'Helmond');
    await press('Save changes');

    expect(host.textContent).toContain('Could not save the billing details.');
    expect(input('City').value).toBe('Helmond');
    expect(button('Save changes')?.disabled).toBe(false);
  });

  it('keeps unsaved edits across a background refetch', async () => {
    await mount();
    await type('City', 'Helmond');
    data = { ...saved, street: 'Markt 1', city: 'Breda' };
    rerender();

    expect(input('City').value).toBe('Helmond');
    expect(input('Street').value).toBe('Markt 1');
  });

  it('blocks leaving only while there are unsaved changes', async () => {
    await mount();
    await type('City', 'Helmond');
    await leave();

    expect(document.body.textContent).toContain('Leave without saving?');
    expect(router.state.location.pathname).toBe('/');

    await press('Stay');
    await press('Save changes');
    await leave();

    expect(router.state.location.pathname).toBe('/other');
  });

  it('is read-only without the update permission', async () => {
    allow('get');
    await mount();

    expect(input('Street').closest('fieldset')?.disabled).toBe(true);
    expect(host.textContent).toContain('You do not have permission to change these details.');
    expect(button('Save changes')).toBeUndefined();
    expect(button('Clear billing details')).toBeUndefined();
  });

  it('is read-only for a deleted account', async () => {
    user = { ...account, deleted: true };
    await mount();

    expect(input('Street').closest('fieldset')?.disabled).toBe(true);
    expect(button('Save changes')).toBeUndefined();
    expect(button('Clear billing details')).toBeUndefined();
  });

  it('clears the saved details only after confirmation and drops unsaved edits', async () => {
    await mount();
    await type('City', 'Helmond');
    await press('Clear billing details');

    expect(document.body.textContent).toContain('Clear billing details?');
    expect(mocks.remove).not.toHaveBeenCalled();

    mocks.remove.mockImplementation(async () => {
      data = null;
    });
    await press('Clear details');
    rerender();

    expect(mocks.remove).toHaveBeenCalledWith({ path: { id: 55 } });
    expect(input('Street').value).toBe('');
    expect(input('City').value).toBe('');
    expect(automatic().getAttribute('aria-checked')).toBe('false');
    expect(button('Clear billing details')).toBeUndefined();
    await act(() => vi.waitFor(() => expect(document.activeElement).toBe(input('Street'))));
  });

  it('does not clear when the confirmation is dismissed', async () => {
    await mount();
    await press('Clear billing details');
    await press('Keep details');

    expect(mocks.remove).not.toHaveBeenCalled();
    expect(input('Street').value).toBe('Den Dolech 2');
  });

  it('keeps the details and says so when clearing fails', async () => {
    mocks.remove.mockRejectedValue(new ApiError(500, 'Server error', {}));
    await mount();
    await press('Clear billing details');
    await press('Clear details');

    expect(host.textContent).toContain('Could not clear the billing details.');
    expect(input('Street').value).toBe('Den Dolech 2');
  });

  it('treats details that are already gone as cleared', async () => {
    mocks.remove.mockRejectedValue(
      new ApiError(404, 'Not found', { code: 'INVOICE_USER_NOT_FOUND' }),
    );
    await mount();
    await press('Clear billing details');
    await press('Clear details');

    expect(mocks.refetch).toHaveBeenCalled();
    expect(host.textContent).not.toContain('Could not clear');
    expect(input('Street').value).toBe('');
  });

  it('offers a retry when loading fails', async () => {
    data = undefined;
    isError = true;
    await mount();

    expect(host.textContent).toContain('Could not load the billing details.');
    expect(host.querySelector('input')).toBeNull();
    await press('Try again');
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it('shows a loading state that sends nothing', async () => {
    data = undefined;
    await mount();

    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(host.querySelector('input')).toBeNull();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
