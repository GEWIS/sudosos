// @vitest-environment happy-dom
import { ApiError, type InvoiceResponse, type InvoiceState } from '@sudosos/api';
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
import { InvoiceDetailView } from './InvoiceDetailView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  invoice: vi.fn(),
  sources: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  pdf: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useInvoice: (id: number, enabled?: boolean) => mocks.invoice(id, enabled),
  useInvoiceTransactions: (id: number, enabled?: boolean) => mocks.sources(id, enabled),
  useUpdateInvoice: () => ({ mutateAsync: mocks.update }),
  useDeleteInvoice: () => ({ mutateAsync: mocks.remove }),
  useDownloadInvoicePdf: () => ({ mutateAsync: mocks.pdf }),
}));

const i18n = createSudososI18n({ en: { invoices: en }, nl: { invoices: nl } });

const money = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
const person = { id: 40, firstName: 'Ada', lastName: 'Lovelace' };
const treasurer = { id: 1, firstName: 'Tess', lastName: 'Treasurer' };

function invoiceIn(state: InvoiceState, overrides: Partial<InvoiceResponse> = {}): InvoiceResponse {
  return {
    id: 7,
    reference: 'BAC-7',
    to: person,
    addressee: 'Ada Lovelace',
    attention: '',
    description: 'Borrel',
    currentState: { state, createdAt: '2026-03-02T12:00:00.000Z', changedBy: treasurer },
    history: [],
    street: 'Den Dolech 2',
    postalCode: '5612 AZ',
    city: 'Eindhoven',
    country: 'Netherlands',
    date: '2026-03-01T11:00:00.000Z',
    totalInclVat: money(242),
    transfer: { id: 5, description: 'Invoice Transfer', amountInclVat: money(242) },
    creditTransfer:
      state === 'DELETED'
        ? { id: 6, description: 'Deletion of Invoice', amountInclVat: money(242) }
        : undefined,
    invoiceEntries: [
      {
        description: 'Grolsch',
        amount: 2,
        priceInclVat: money(121),
        vatPercentage: 21,
        custom: false,
        transactionId: 900,
      },
    ],
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: Root;
let permissions: Set<string>;
let current: InvoiceResponse | undefined;
let queryError: Error | null;
let version = 0;
const listeners = new Set<() => void>();
let router: ReturnType<typeof makeRouter>;

function refresh(next: InvoiceResponse) {
  current = next;
  version += 1;
  act(() => {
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
  return <InvoiceDetailView />;
}

function makeRouter(url: string) {
  const rootRoute = createRootRoute({ component: Outlet });
  const list = createRoute({
    getParentRoute: () => rootRoute,
    path: '/invoices',
    component: () => <div data-testid="list-page">List</div>,
  });
  const detail = createRoute({
    getParentRoute: () => rootRoute,
    path: '/invoices/$invoiceId',
    component: Page,
  });
  const user = createRoute({
    getParentRoute: () => rootRoute,
    path: '/users/$userId',
    component: () => <div />,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([list, detail, user]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
}

async function mount(url = '/invoices/7') {
  router = makeRouter(url);
  await router.load();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );
  });
}

function button(name: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
}

async function press(name: string) {
  const target = button(name);
  if (!target) throw new Error(`Button "${name}" not found`);
  await act(async () => {
    target.click();
  });
}

function field(label: string): HTMLInputElement {
  const found = [...host.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  const input = host.querySelector<HTMLInputElement>(`[id="${found?.getAttribute('for')}"]`);
  if (!input) throw new Error(`Field "${label}" not found`);
  return input;
}

function type(label: string, value: string) {
  const input = field(label);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function goToList() {
  await act(async () => {
    void router.navigate({ to: '/invoices' });
  });
}

const onList = () => host.querySelector('[data-testid="list-page"]') !== null;
const text = () => document.body.textContent ?? '';

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await i18n.changeLanguage('en');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  permissions = new Set([
    'get:Invoice',
    'update:Invoice',
    'delete:Invoice',
    'get:User',
    'get:Transaction',
  ]);
  current = invoiceIn('CREATED');
  queryError = null;
  mocks.session.mockImplementation(() => ({
    can: (action: string, _relation: string, resource: string) =>
      permissions.has(`${action}:${resource}`),
  }));
  mocks.invoice.mockImplementation(() => ({
    data: current,
    error: queryError,
    isError: queryError !== null,
    refetch: mocks.refetch,
  }));
  mocks.sources.mockImplementation(() => ({ data: [], isError: false, refetch: vi.fn() }));
  mocks.update.mockResolvedValue({});
  mocks.remove.mockResolvedValue(undefined);
  mocks.pdf.mockResolvedValue(new Blob(['pdf']));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  listeners.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('InvoiceDetailView after creation', () => {
  it('warns that the default billing address was not saved', async () => {
    await mount();
    expect(text()).not.toContain('default billing address was not saved');

    await act(async () => {
      await router.navigate({
        to: '/invoices/$invoiceId',
        params: { invoiceId: '7' },
        state: { invoiceDefaultsFailed: true },
        replace: true,
      });
    });

    expect(text()).toContain('the default billing address was not saved');
  });

  it('shows a Back to To invoice link only when opened from the To invoice queue', async () => {
    await mount();
    expect(host.querySelector('a[href="/invoices?tab=todo"]')).toBeNull();

    await act(async () => {
      await router.navigate({
        to: '/invoices/$invoiceId',
        params: { invoiceId: '7' },
        state: { fromTodo: true },
        replace: true,
      });
    });

    const link = host.querySelector('a[href="/invoices?tab=todo"]');
    expect(link?.textContent).toBe('Back to To invoice');
  });
});

describe('InvoiceDetailView form', () => {
  it('sends only the changed fields and ends up clean with the saved values', async () => {
    mocks.update.mockImplementation(async () => {
      refresh(invoiceIn('CREATED', { description: 'Gala', city: 'Utrecht' }));
    });
    await mount();
    expect(button('Save changes')!.disabled).toBe(true);

    type('Description', ' Gala ');
    type('City', 'Utrecht');
    await press('Save changes');

    expect(mocks.update).toHaveBeenCalledWith({
      path: { id: 7 },
      body: { description: 'Gala', city: 'Utrecht' },
    });
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(field('Description').value).toBe('Gala');
      expect(button('Save changes')!.disabled).toBe(true);
    });
    await goToList();
    expect(onList()).toBe(true);
  });

  it('keeps unsaved edits through a background refetch and takes over the other fields', async () => {
    await mount();
    type('Description', 'Half typed');

    refresh(invoiceIn('CREATED', { description: 'Someone else', city: 'Utrecht' }));

    expect(field('Description').value).toBe('Half typed');
    expect(field('City').value).toBe('Utrecht');
    expect(button('Save changes')!.disabled).toBe(false);
  });

  function holdUpdate() {
    const held = { resolve: () => {} };
    mocks.update.mockImplementationOnce(
      () => new Promise<void>((resolve) => (held.resolve = () => resolve())),
    );
    return held;
  }

  async function saveStarted(held: { resolve: () => void }) {
    await press('Save changes');
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalled());
    return async () => {
      await act(async () => held.resolve());
      await vi.waitFor(async () => {
        await act(async () => {});
        expect(field('Description').matches(':disabled')).toBe(false);
        expect(field('Description').closest('fieldset')!.disabled).toBe(false);
      });
    };
  }

  async function expectSavedAndServerValues() {
    expect(field('Description').value).toBe('Gala');
    expect(field('City').value).toBe('Utrecht');
    expect(button('Save changes')!.disabled).toBe(true);

    mocks.update.mockClear();
    type('Reference', 'BAC-8');
    await press('Save changes');
    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalled());
    expect(mocks.update).toHaveBeenCalledWith({ path: { id: 7 }, body: { reference: 'BAC-8' } });
  }

  const savedElsewhereToo = () => invoiceIn('CREATED', { description: 'Gala', city: 'Utrecht' });

  it('shows the server values of untouched fields when the refetch beats the save', async () => {
    const held = holdUpdate();
    await mount();
    type('Description', ' Gala ');
    const finish = await saveStarted(held);

    refresh(savedElsewhereToo());
    await finish();

    await expectSavedAndServerValues();
  });

  it('shows the server values of untouched fields when the refetch comes after the save', async () => {
    const held = holdUpdate();
    await mount();
    type('Description', ' Gala ');
    const finish = await saveStarted(held);

    await finish();
    expect(field('Description').value).toBe('Gala');
    refresh(savedElsewhereToo());

    await expectSavedAndServerValues();
  });

  it('never sends an untouched field that changed on the server under a dirty form', async () => {
    await mount();
    type('Description', 'Gala');
    refresh(invoiceIn('CREATED', { city: 'Utrecht' }));

    await press('Save changes');

    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalled());
    expect(mocks.update).toHaveBeenCalledWith({ path: { id: 7 }, body: { description: 'Gala' } });
  });

  it('sends a field typed back to its first value after the server value changed', async () => {
    await mount();
    type('Description', 'Gala');
    refresh(invoiceIn('CREATED', { description: 'Someone else' }));
    type('Description', 'Borrel');

    await press('Save changes');

    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalled());
    expect(mocks.update).toHaveBeenCalledWith({ path: { id: 7 }, body: { description: 'Borrel' } });
  });

  it('can revert a saved value while the refetch has failed', async () => {
    const held = holdUpdate();
    await mount();
    type('Description', 'Gala');
    const finish = await saveStarted(held);
    await finish();

    mocks.update.mockClear();
    type('Description', 'Borrel');
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(button('Save changes')!.disabled).toBe(false);
    });
    await press('Save changes');

    await vi.waitFor(() => expect(mocks.update).toHaveBeenCalled());
    expect(mocks.update).toHaveBeenCalledWith({ path: { id: 7 }, body: { description: 'Borrel' } });
  });

  it('shows a translated sentence and keeps the edits when saving is refused', async () => {
    mocks.update.mockRejectedValue(new ApiError(400, 'RAW BACKEND TEXT', { errors: ['RAW'] }));
    await mount();
    type('Description', 'Gala');
    await press('Save changes');

    expect(text()).toContain('The server refused this change.');
    expect(text()).not.toContain('RAW');
    expect(field('Description').value).toBe('Gala');
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it('asks for required fields in words', async () => {
    await mount();
    type('Reference', '  ');
    await press('Save changes');

    expect(text()).toContain('Fill in this field.');
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each([
    ['SENT', 'This invoice has been sent'],
    ['PAID', 'This invoice is paid'],
    ['DELETED', 'This invoice is cancelled'],
  ] as const)('is read-only with a reason when %s', async (state, reason) => {
    current = invoiceIn(state);
    await mount();

    expect(field('Description').closest('fieldset')!.disabled).toBe(true);
    expect(text()).toContain(reason);
    expect(button('Save changes')).toBeUndefined();
  });

  it('is read-only with a reason without the update permission', async () => {
    permissions.delete('update:Invoice');
    await mount();

    expect(field('Description').closest('fieldset')!.disabled).toBe(true);
    expect(text()).toContain('You can view this invoice, but not change it.');
    expect(button('Mark sent')).toBeUndefined();
    expect(button('Mark paid')).toBeUndefined();
  });

  it('drops edits it can no longer save once the invoice is locked elsewhere', async () => {
    await mount();
    type('Description', 'Half typed');

    refresh(invoiceIn('SENT'));

    expect(field('Description').value).toBe('Borrel');
    expect(field('Description').closest('fieldset')!.disabled).toBe(true);
    expect(text()).toContain('Your unsaved changes were dropped.');
    await goToList();
    expect(onList()).toBe(true);
  });

  it('says nothing about dropped changes when there were none', async () => {
    await mount();

    refresh(invoiceIn('SENT'));

    expect(text()).not.toContain('were dropped');
  });

  it('blocks leaving while dirty, but not switching tabs', async () => {
    await mount();
    type('Description', 'Gala');

    await act(async () => {
      [...host.querySelectorAll<HTMLElement>('[role="tab"]')][1]!.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0 }),
      );
    });
    expect(router.state.location.search).toEqual({ tab: 'entries' });
    expect(text()).not.toContain('Leave without saving?');

    await goToList();
    expect(onList()).toBe(false);
    expect(text()).toContain('Leave without saving?');
  });
});

describe('InvoiceDetailView actions', () => {
  it.each([
    ['CREATED', true, true, true],
    ['SENT', false, true, true],
    ['PAID', false, false, false],
    ['DELETED', false, false, false],
  ] as const)('offers the actions that fit %s', async (state, sent, paid, cancel) => {
    current = invoiceIn(state);
    await mount();

    expect(Boolean(button('Mark sent'))).toBe(sent);
    expect(Boolean(button('Mark paid'))).toBe(paid);
    expect(Boolean(button('Cancel'))).toBe(cancel);
    expect(button('Download PDF')).toBeDefined();
  });

  it('hides cancelling without the delete permission', async () => {
    permissions.delete('delete:Invoice');
    await mount();

    expect(button('Cancel')).toBeUndefined();
    expect(button('Mark sent')).toBeDefined();
  });

  it('moves the invoice to the next state', async () => {
    await mount();
    await press('Mark sent');

    expect(mocks.update).toHaveBeenCalledWith({ path: { id: 7 }, body: { state: 'SENT' } });
  });

  it('holds state changes and cancelling until edits are saved or undone', async () => {
    await mount();
    type('Description', 'Gala');

    expect(button('Mark sent')!.disabled).toBe(true);
    expect(button('Mark paid')!.disabled).toBe(true);
    expect(button('Cancel')!.disabled).toBe(true);
    expect(text()).toContain('Save or undo your changes first.');

    await press('Undo changes');

    expect(field('Description').value).toBe('Borrel');
    expect(button('Mark sent')!.disabled).toBe(false);
    expect(button('Cancel')!.disabled).toBe(false);
  });

  it('cancels only after a confirm and stays on the page without a leave warning', async () => {
    mocks.remove.mockImplementation(async () => refresh(invoiceIn('DELETED')));
    await mount();
    await press('Cancel');
    expect(mocks.remove).not.toHaveBeenCalled();

    await press('Cancel the invoice');

    expect(mocks.remove).toHaveBeenCalledWith({ path: { id: 7 } });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain('This invoice is cancelled');
    await vi.waitFor(() => expect(document.activeElement).toBe(host.querySelector('h1')));
    await goToList();
    expect(onList()).toBe(true);
  });

  it('returns focus to Cancel when the dialog is closed without cancelling', async () => {
    await mount();
    await press('Cancel');
    await press('Keep invoice');

    await vi.waitFor(() => expect(document.activeElement).toBe(button('Cancel')));
  });

  it.each([
    ['a refused state change', 400, {}, 'Mark sent', 'The server refused this change.'],
    ['a conflict', 409, { code: 'INVOICE_CONFLICT' }, 'Mark paid', 'already paid or cancelled'],
  ])('explains %s and refetches', async (_name, status, details, action, sentence) => {
    mocks.update.mockRejectedValue(new ApiError(status, 'RAW', details));
    await mount();
    await press(action);

    expect(text()).toContain(sentence);
    expect(text()).not.toContain('RAW');
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it('explains a failed cancel and refetches', async () => {
    mocks.remove.mockRejectedValue(new ApiError(409, 'RAW', { code: 'INVOICE_CONFLICT' }));
    await mount();
    await press('Cancel');
    await press('Cancel the invoice');

    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain('already paid or cancelled');
    expect(mocks.refetch).toHaveBeenCalled();
  });
});

describe('InvoiceDetailView PDF', () => {
  function captureDownloads() {
    const names: string[] = [];
    let count = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++count}`);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    return { names, revoke };
  }

  it('downloads as invoice-<id>.pdf and revokes the previous blob', async () => {
    const { names, revoke } = captureDownloads();
    await mount();

    await press('Download PDF');
    expect(mocks.pdf).toHaveBeenLastCalledWith({ id: 7 });
    expect(revoke).not.toHaveBeenCalled();

    await press('Download PDF');
    expect(mocks.pdf).toHaveBeenLastCalledWith({ id: 7 });
    expect(names).toEqual(['invoice-7.pdf', 'invoice-7.pdf']);
    expect(revoke).toHaveBeenCalledWith('blob:1');
  });

  it('starts one download at a time and shows a preparing status', async () => {
    captureDownloads();
    let finish: (blob: Blob) => void = () => {};
    mocks.pdf.mockImplementation(() => new Promise<Blob>((resolve) => (finish = resolve)));
    await mount();

    const download = button('Download PDF')!;
    act(() => {
      download.click();
      download.click();
    });

    expect(mocks.pdf).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Preparing the PDF');
    expect(button('Download PDF')!.disabled).toBe(true);
    await act(async () => finish(new Blob(['pdf'])));
    expect(button('Download PDF')!.disabled).toBe(false);
  });

  it('shows the PDF service message on a 502', async () => {
    mocks.pdf.mockRejectedValue(new ApiError(502, 'RAW', { code: 'PDF_SERVICE_FAILED' }));
    await mount();
    await press('Download PDF');

    expect(text()).toContain('The PDF service could not make this invoice.');
    expect(text()).not.toContain('RAW');
  });
});

describe('InvoiceDetailView content', () => {
  it('ends the breadcrumb with the reference, but shows only a back link when not found', async () => {
    await mount();
    const breadcrumb = () => host.querySelector('nav[aria-label="Breadcrumb"]');
    expect(breadcrumb()?.querySelector('a[href="/invoices"]')?.textContent).toBe('Invoices');
    expect(breadcrumb()?.querySelector('span[aria-current="page"]')?.textContent).toBe('BAC-7');

    current = undefined;
    queryError = new ApiError(404, 'RAW', { code: 'INVOICE_NOT_FOUND' });
    await act(async () => {
      await router.navigate({ to: '/invoices/$invoiceId', params: { invoiceId: '999' } });
    });
    expect(breadcrumb()?.textContent).toBe('Invoices');
  });

  it('shows the dates, numbers and who changed the state', async () => {
    await mount();

    expect(text()).toContain('Mar 1, 2026');
    expect(text()).toContain('Mar 31, 2026');
    expect(text()).toContain('Tess Treasurer');
  });

  it('flags the exact difference between the total and the lines', async () => {
    current = invoiceIn('SENT', { totalInclVat: money(1476) });
    await mount();

    const callout = host.querySelector('[data-testid="invoice-drift"]');
    expect(callout?.textContent).toMatch(/€\s12,34/);
  });

  it('has no drift callout when the total matches the lines', async () => {
    await mount();
    expect(host.querySelector('[data-testid="invoice-drift"]')).toBeNull();
  });

  it('links the recipient only with the user lookup grant', async () => {
    await mount();
    expect(host.querySelector('a[href="/users/40"]')?.textContent).toBe('Ada Lovelace');
  });

  it('shows the recipient as plain text without the user lookup grant', async () => {
    permissions.delete('get:User');
    await mount();

    expect(host.querySelector('a[href="/users/40"]')).toBeNull();
    expect(text()).toContain('Ada Lovelace');
  });

  it('lists the source transactions on the lines tab', async () => {
    mocks.sources.mockImplementation(() => ({
      data: [
        {
          id: 900,
          createdAt: '2026-02-20T20:00:00.000Z',
          from: person,
          pointOfSale: { id: 1, name: 'BAC Borrel', revision: 1 },
          value: money(242),
          paidByTerminal: false,
        },
      ],
      isError: false,
      refetch: vi.fn(),
    }));
    await mount('/invoices/7?tab=entries');

    expect(mocks.sources).toHaveBeenLastCalledWith(7, true);
    expect(text()).toContain('Grolsch');
    expect(text()).toContain('BAC Borrel');
    expect(text()).toContain('#900');
  });

  it('does not request source transactions without Transaction:get:all', async () => {
    permissions.delete('get:Transaction');
    await mount('/invoices/7?tab=entries');

    expect(mocks.sources).toHaveBeenCalled();
    expect(mocks.sources.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
    expect(text()).not.toContain('Source transactions');
  });

  it('shows the reversal, the snapshot notice and no source transactions when cancelled', async () => {
    current = invoiceIn('DELETED');
    await mount();
    expect(text()).toContain('Reversal');

    await act(async () => {
      await router.navigate({
        to: '/invoices/$invoiceId',
        params: { invoiceId: '7' },
        search: { tab: 'entries' },
      });
    });

    expect(text()).toContain('saved when the invoice was cancelled');
    expect(text()).not.toContain('Source transactions');
    expect(mocks.sources.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
  });

  it('shows not found for an unknown id', async () => {
    current = undefined;
    queryError = new ApiError(404, 'RAW', { code: 'INVOICE_NOT_FOUND' });
    await mount('/invoices/999');

    expect(text()).toContain('Invoice not found');
  });

  it('shows not found for a malformed id without asking for it', async () => {
    current = undefined;
    await mount('/invoices/abc');

    expect(text()).toContain('Invoice not found');
    expect(mocks.invoice.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
  });

  it('offers a retry when loading fails', async () => {
    current = undefined;
    queryError = new ApiError(500, 'RAW');
    await mount();

    expect(text()).toContain('Could not load this invoice.');
    await press('Try again');
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it('shows an overdue badge next to Due date only for overdue SENT invoices in both languages', async () => {
    current = invoiceIn('SENT', { date: '2026-01-01T11:00:00.000Z' });
    await mount();

    const badge = host.querySelector('[data-testid="invoice-overdue"]');
    expect(badge?.textContent).toMatch(/^Overdue \(\d+ days?\)$/);

    await act(() => i18n.changeLanguage('nl'));
    expect(host.querySelector('[data-testid="invoice-overdue"]')?.textContent).toMatch(
      /^Verlopen \(\d+ dag(en)?\)$/,
    );
    await act(() => i18n.changeLanguage('en'));

    refresh(invoiceIn('PAID', { date: '2026-01-01T11:00:00.000Z' }));
    expect(host.querySelector('[data-testid="invoice-overdue"]')).toBeNull();

    refresh(invoiceIn('SENT', { date: '2099-03-01T11:00:00.000Z' }));
    expect(host.querySelector('[data-testid="invoice-overdue"]')).toBeNull();
  });

  it('asks for nothing without the permission to view invoices', async () => {
    permissions.delete('get:Invoice');
    current = undefined;
    await mount();

    expect(text()).toContain('You cannot view invoices');
    expect(mocks.invoice.mock.calls.every(([, enabled]) => enabled === false)).toBe(true);
  });
});
