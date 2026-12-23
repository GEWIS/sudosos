// @vitest-environment happy-dom
import {
  ApiError,
  type BalanceResponse,
  type InvoiceResponseTypes,
  type TransactionResponse,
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
import { amsterdamToday, dayStartIso, startOfMonth, tillDayToExclusiveIso } from '../hooks/days.pure';
import { ALL_UNINVOICED_FROM } from '../hooks/heatmap.pure';
import { parseInvoiceCreateSearch, toInvoiceCreateSearchParams } from '../hooks/search.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { InvoiceCreateView } from './InvoiceCreateView';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  users: vi.fn(),
  user: vi.fn(),
  eligible: vi.fn(),
  defaults: vi.fn(),
  latest: vi.fn(),
  todo: vi.fn(),
  create: vi.fn(),
  upsert: vi.fn(),
  preview: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: mocks.session,
  useUsersList: (params: unknown, enabled?: boolean) => mocks.users(params, enabled),
  useUser: (id: number, enabled?: boolean) => mocks.user(id, enabled),
  useEligibleInvoiceTransactions: (params: unknown, enabled?: boolean) => mocks.eligible(params, enabled),
  useInvoiceUserDefaults: (id: number, enabled?: boolean) => mocks.defaults(id, enabled),
  useLatestInvoice: (params?: unknown, enabled?: boolean) => mocks.latest(params, enabled),
  useInvoiceAccountsToInvoice: (enabled?: boolean) => mocks.todo(enabled),
  useCreateInvoice: () => ({ mutateAsync: mocks.create }),
  useUpsertInvoiceUserDefaults: () => ({ mutateAsync: mocks.upsert }),
  usePreviewInvoicePdf: () => ({ mutateAsync: mocks.preview }),
}));

const i18n = createSudososI18n({ en: { invoices: en }, nl: { invoices: nl } });

const money = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

function account(id: number, type: string, firstName: string, active = true): UserResponse {
  return { id, type, firstName, lastName: 'Jansen', active, deleted: false } as UserResponse;
}

const MEMBER = account(40, 'MEMBER', 'Ada', false);
const COMPANY = account(50, 'INVOICE', 'Acme');
const OTHER_COMPANY = account(51, 'INVOICE', 'Globex');
const EVERYONE = [MEMBER, COMPANY, OTHER_COMPANY];

function purchase(
  id: number,
  priceCents: number,
  vat: number,
  productName = 'Grolsch',
  day = `2026-12-0${id}`,
): TransactionResponse {
  return {
    id,
    createdAt: `${day}T20:00:00.000Z`,
    pointOfSale: { id: 1, name: 'BAC Borrel' },
    totalPriceInclVat: money(priceCents * 2),
    subTransactions: [
      {
        to: { firstName: 'BAC', lastName: '' },
        subTransactionRows: [
          {
            amount: 2,
            product: { name: productName, priceInclVat: money(priceCents), vat: { percentage: vat } },
          },
        ],
      },
    ],
  } as unknown as TransactionResponse;
}

const PURCHASES = [
  purchase(1, 121, 21, 'Grolsch', '2026-12-01'),
  purchase(2, 109, 9, 'Cola', '2026-12-02'),
];

interface DefaultsState {
  data?: unknown;
  isError?: boolean;
}

let host: HTMLDivElement;
let root: Root;
let permissions: Set<string>;
let purchases: TransactionResponse[];
let moreMatches: boolean;
let defaults: Record<number, DefaultsState>;
let version = 0;
const listeners = new Set<() => void>();
let router: ReturnType<typeof makeRouter>;

function refresh() {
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
  return <InvoiceCreateView />;
}

let latestGlobalInvoice: InvoiceResponseTypes | null;
let latestRecipientInvoices: Record<number, InvoiceResponseTypes | null>;
let todoAccounts: BalanceResponse[];

function makeRouter(url = '/invoices/new') {
  const rootRoute = createRootRoute({ component: Outlet });
  const list = createRoute({
    getParentRoute: () => rootRoute,
    path: '/invoices',
    component: () => <div data-testid="list-page">List</div>,
  });
  const create = createRoute({
    getParentRoute: () => rootRoute,
    path: '/invoices/new',
    validateSearch: (raw: Record<string, unknown>) =>
      toInvoiceCreateSearchParams(parseInvoiceCreateSearch(raw)),
    component: Page,
  });
  const detail = createRoute({
    getParentRoute: () => rootRoute,
    path: '/invoices/$invoiceId',
    component: () => <div data-testid="detail-page" />,
  });
  const user = createRoute({
    getParentRoute: () => rootRoute,
    path: '/users/$userId',
    component: () => <div />,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([list, create, detail, user]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
}

async function mount(url = '/invoices/new') {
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

const text = () => document.body.textContent ?? '';
const totals = () => host.querySelector('[data-testid="invoice-totals-card"]')!.textContent!.replace(/\s/g, ' ');

function button(name: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll('button')].find(
    (candidate) => candidate.getAttribute('aria-label') === name || candidate.textContent?.trim() === name,
  );
  if (!found) throw new Error(`Button "${name}" not found`);
  return found;
}

async function press(name: string) {
  await act(async () => {
    button(name).click();
  });
}

function field(label: string): HTMLInputElement {
  const found = [...host.querySelectorAll('label')].find((candidate) => candidate.textContent?.trim() === label);
  const input = host.querySelector<HTMLInputElement>(`[id="${found?.getAttribute('for')}"]`);
  if (!input) throw new Error(`Field "${label}" not found`);
  return input;
}

async function type(label: string, value: string) {
  const input = field(label);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function choose(user: UserResponse) {
  await type('Recipient', user.firstName);
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) =>
    candidate.textContent?.includes(user.firstName),
  );
  if (!option) throw new Error(`Option "${user.firstName}" not found`);
  await act(async () => {
    option.click();
  });
}

async function expandItems(count: number) {
  await press(`Items (${count})`);
}

async function openCustomDates() {
  await press('Custom dates');
}

async function toggleItemRow(name: string) {
  const itemButton = [
    ...host.querySelectorAll<HTMLButtonElement>('[data-testid="aggregated-lines-preview"] tbody button'),
  ].find((candidate) => candidate.textContent?.includes(name));
  if (!itemButton) throw new Error(`Item row "${name}" not found`);
  await act(async () => {
    itemButton.click();
  });
}

async function fillRest() {
  await type('Reference', 'BAC-9');
  await type('Description', 'Gala drinks');
}

async function fillAddress() {
  await type('Addressee', 'Ada Jansen');
  await type('Street', 'Den Dolech 2');
  await type('Postal code', '5612 AZ');
  await type('City', 'Eindhoven');
  await type('Country', 'Netherlands');
}

async function ready() {
  await choose(MEMBER);
  await fillRest();
  await fillAddress();
}

const saved = (id: number, street: string, automatic = false) => ({
  data: {
    user: { id },
    street,
    postalCode: `${id} AA`,
    city: `City ${id}`,
    country: `Country ${id}`,
    automatic,
  },
});

const saveBox = () =>
  [...host.querySelectorAll('label')].find((label) => label.textContent?.includes('as default billing address'));

function saveCheckbox(): HTMLButtonElement {
  return host.querySelector<HTMLButtonElement>(`[id="${saveBox()!.getAttribute('for')}"]`)!;
}

async function tickSave() {
  await act(async () => {
    saveCheckbox().click();
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const { happyDOM } = window as unknown as {
    happyDOM: { settings: { enableIframePageLoading: boolean } };
  };
  happyDOM.settings.enableIframePageLoading = true;
  vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLIFrameElement,
    url: string,
  ) {
    this.dataset.src = url;
  });
  await i18n.changeLanguage('en');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  permissions = new Set(['create:Invoice', 'get:Invoice', 'update:Invoice', 'get:User']);
  purchases = PURCHASES;
  moreMatches = false;
  defaults = { 50: saved(50, 'Acme Street'), 51: { data: null } };
  latestGlobalInvoice = null;
  latestRecipientInvoices = {};
  todoAccounts = [];
  mocks.session.mockImplementation(() => ({
    can: (action: string, _relation: string, resource: string) => permissions.has(`${action}:${resource}`),
  }));
  mocks.users.mockImplementation((params: { type: string; search: string }, enabled?: boolean) => {
    const records = EVERYONE.filter((user) => user.type === params.type && user.firstName.startsWith(params.search));
    const count = moreMatches && params.type === 'MEMBER' ? 11 : records.length;
    return {
      data: enabled ? { records, _pagination: { take: 10, skip: 0, count } } : undefined,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    };
  });
  mocks.user.mockImplementation((id: number, enabled?: boolean) => ({
    data: enabled ? EVERYONE.find((user) => user.id === id) : undefined,
    isError: false,
  }));
  mocks.eligible.mockImplementation((_params: unknown, enabled?: boolean) => ({
    data: enabled ? purchases : undefined,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
  }));
  mocks.defaults.mockImplementation((id: number, enabled?: boolean) => ({
    data: enabled ? defaults[id]?.data : undefined,
    isError: enabled ? Boolean(defaults[id]?.isError) : false,
    refetch: vi.fn(),
  }));
  mocks.latest.mockImplementation(
    (params?: { toId?: number; excludeDeleted?: boolean }, enabled?: boolean) => ({
      data: !enabled
        ? undefined
        : params?.toId !== undefined
          ? (latestRecipientInvoices[params.toId] ?? null)
          : latestGlobalInvoice,
    }),
  );
  mocks.todo.mockImplementation((enabled?: boolean) => ({
    data: enabled ? todoAccounts : undefined,
  }));
  mocks.create.mockResolvedValue({ id: 7 });
  mocks.upsert.mockResolvedValue({});
  mocks.preview.mockResolvedValue(new Blob(['%PDF'], { type: 'application/pdf' }));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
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

describe('InvoiceCreateView recipient and progressive disclosure', () => {
  it('searches only the invoicable account types, including inactive accounts', async () => {
    await mount();
    await type('Recipient', 'A');

    const asked = mocks.users.mock.calls.filter(([, enabled]) => enabled).map(([params]) => params);
    expect([...new Set(asked.map((params) => params.type))].sort()).toEqual([
      'INVOICE',
      'LOCAL_ADMIN',
      'LOCAL_USER',
      'MEMBER',
    ]);
    for (const params of asked) {
      expect(params).not.toHaveProperty('active');
      expect(params.deleted).toBe(false);
    }
    const options = [...document.body.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('Acme Jansen'),
      expect.stringContaining('Ada Jansen'),
    ]);
    expect(options[1]!.textContent).toContain('Inactive');
  });

  it('announces in a status region when a type has more matches than are listed', async () => {
    moreMatches = true;
    await mount();
    await type('Recipient', 'A');

    const options = [...document.body.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('Acme Jansen'),
      expect.stringContaining('Ada Jansen'),
    ]);
    for (const option of options) {
      expect(option.getAttribute('aria-disabled')).toBeNull();
    }

    const status = [...host.querySelectorAll('[role="status"]')].find((node) =>
      node.textContent?.includes('Not all matches are shown'),
    );
    expect(status).toBeDefined();
    expect(status!.textContent).toContain('Type more');

    moreMatches = false;
    await type('Recipient', 'Ad');
    expect(text()).not.toContain('Not all matches are shown');

    moreMatches = true;
    await type('Recipient', 'A');
    expect(status!.textContent).toContain('Not all matches are shown');

    await choose(MEMBER);
    expect(text()).not.toContain('Not all matches are shown');
  });

  it('auto-includes all eligible purchases on load with compact date-hero Level 1 summary, single Items toggle, and VAT totals', async () => {
    await mount();
    await choose(MEMBER);

    expect(host.querySelector('[data-testid="eligible-summary"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="aggregated-lines-preview"]')).toBeNull();
    expect(host.querySelector('[data-testid="dates-panel"]')).toBeNull();
    expect(host.querySelector('[data-testid="matched-span"]')?.textContent).toBe(
      'Dec 1, 2026 - Dec 2, 2026',
    );
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
    expect(text()).not.toContain('Dates & purchases');
    expect(button('Items (2)').getAttribute('aria-expanded')).toBe('false');
    expect(totals()).toContain('21%');
    expect(totals()).toContain('9%');
    expect(totals()).toContain('€ 4,60');

    await fillRest();
    await fillAddress();
    expect(button('Preview PDF').disabled).toBe(false);
    expect(button('Create invoice').disabled).toBe(false);
  });

  it('never shows 2000-01-01 in any date input, showing the matched span when loaded and blank when empty', async () => {
    await mount();
    await choose(COMPANY);

    expect(mocks.eligible).toHaveBeenLastCalledWith(
      { forId: 50, fromDate: dayStartIso(ALL_UNINVOICED_FROM), tillDate: undefined },
      true,
    );
    await openCustomDates();
    expect(field('From').value).toBe('2026-12-01');
    expect(field('Till').value).toBe('2026-12-02');
    expect(text()).not.toContain(ALL_UNINVOICED_FROM);

    purchases = [];
    refresh();
    expect(field('From').value).toBe('');
    expect(field('Till').value).toBe('');
  });

  it('aggregates matching product lines inside the Items disclosure and sorts largest total first', async () => {
    purchases = [
      purchase(1, 100, 9, 'Cola', '2026-12-01'),
      purchase(2, 6000, 21, 'Beer fust', '2026-12-02'),
      purchase(3, 100, 9, 'Cola', '2026-12-03'),
    ];
    await mount();
    await choose(COMPANY);

    expect(host.querySelector('[data-testid="aggregated-lines-preview"]')).toBeNull();
    await expandItems(2);
    expect(button('Items (2)').getAttribute('aria-expanded')).toBe('true');

    const rows = [
      ...host.querySelectorAll('[data-testid="aggregated-lines-preview"] tbody tr[data-item-row="true"]'),
    ];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Beer fust');
    expect(rows[1]!.textContent).toContain('Cola');
    expect(rows[1]!.querySelector('td:nth-child(2)')?.textContent).toBe('4');
    expect(rows[0]!.querySelector('td:first-child')?.className).toContain('w-full');
    expect(rows[0]!.querySelector('td:first-child')?.className).not.toContain('max-w-0');
    expect(rows[0]!.querySelector('td:nth-child(2)')?.className).toContain('w-px');
    expect(host.querySelector('[data-testid="aggregated-lines-filter"]')).toBeNull();

    await press('Items (2)');
    expect(button('Items (2)').getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('[data-collapse]')?.getAttribute('data-collapse')).toBe('closed');
  });

  it('shows a search filter in Items when more than 8 lines exist', async () => {
    purchases = Array.from({ length: 10 }, (_, index) =>
      purchase(
        index + 1,
        1000 - index * 50,
        21,
        `Product ${String(index + 1).padStart(2, '0')}`,
        `2026-12-${String(index + 1).padStart(2, '0')}`,
      ),
    );
    await mount();
    await choose(COMPANY);

    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '10 items \u00B7 10 purchases',
    );
    await expandItems(10);

    const search = host.querySelector<HTMLInputElement>('[data-testid="aggregated-lines-filter"]')!;
    expect(search).not.toBeNull();
    expect(search.type).toBe('search');

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(search, 'Product 09');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(
      host.querySelectorAll('[data-testid="aggregated-lines-preview"] tbody tr[data-item-row="true"]'),
    ).toHaveLength(1);
    expect(host.querySelector('[data-testid="aggregated-lines-preview"]')?.textContent).toContain(
      'Product 09',
    );

    await act(async () => {
      setter?.call(search, 'NoSuchItem');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector('[data-testid="aggregated-lines-preview"]')?.textContent).toContain(
      'No items match your filter.',
    );
  });

  it('expands item transactions inline with POS, seller, and also includes note, updates totals live, and keeps a 0-qty expanded row until collapsed', async () => {
    const mixedTx = {
      id: 2,
      createdAt: '2026-12-02T20:00:00.000Z',
      pointOfSale: { id: 1, name: 'BAC Borrel' },
      totalPriceInclVat: money(14500),
      subTransactions: [
        {
          to: { firstName: 'BAC', lastName: '' },
          subTransactionRows: [
            {
              amount: 1,
              product: { name: 'Beer fust', priceInclVat: money(12000), vat: { percentage: 21 } },
            },
            {
              amount: 5,
              product: { name: 'Cheese Platter', priceInclVat: money(500), vat: { percentage: 9 } },
            },
          ],
        },
      ],
    } as unknown as TransactionResponse;

    purchases = [
      purchase(1, 121, 21, 'Grolsch', '2026-12-01'),
      mixedTx,
      purchase(3, 121, 21, 'Grolsch', '2026-12-03'),
    ];
    await mount();
    await choose(COMPANY);
    await expandItems(3);
    await toggleItemRow('Beer fust');

    const subRow = host.querySelector('[data-testid="item-transactions-row"]')!;
    expect(subRow).not.toBeNull();
    expect(subRow.textContent).toContain('#2');
    expect(subRow.textContent).toContain('BAC Borrel \u00B7 BAC');
    expect(subRow.textContent).toContain('1x');
    expect(subRow.textContent).toContain('also includes 5x Cheese Platter');

    await press('Select purchase #2');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 2 of 3 purchases (1 excluded)',
    );
    expect(totals()).toContain('€ 4,84');
    expect(button('Select purchase #2').getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[data-testid="aggregated-lines-preview"]')?.textContent).toContain(
      'Beer fust',
    );

    await toggleItemRow('Beer fust');
    expect(host.querySelector('[data-testid="item-transactions-row"]')).toBeNull();
    expect(
      host.querySelector('[data-testid="aggregated-lines-preview"]')?.textContent,
    ).not.toContain('Beer fust');
  });

  it('enters Custom dates exclusively with all purchases deselected, preserves picked days across Items, and resets on manual date edit or preset switch', async () => {
    await mount();
    await choose(COMPANY);

    expect(button('All uninvoiced').getAttribute('aria-pressed')).toBe('true');
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('false');

    await openCustomDates();
    expect(button('All uninvoiced').getAttribute('aria-pressed')).toBe('false');
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('true');
    expect(
      host.querySelector('[data-testid="dates-panel"]')?.closest('[data-collapse]')?.getAttribute('data-collapse'),
    ).toBe('open');
    expect(host.querySelector('[data-testid="dates-panel"] table')).toBeNull();
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '0 items \u00B7 0 of 2 purchases included',
    );
    expect(totals()).toContain('€ 0,00');

    await expandItems(0);
    expect(host.querySelector('[data-testid="aggregated-lines-empty"]')).not.toBeNull();
    const emptyIncludeAll = host.querySelector<HTMLButtonElement>(
      '[data-testid="aggregated-lines-empty"] button',
    )!;
    await act(async () => {
      emptyIncludeAll.click();
    });
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
    expect(totals()).toContain('€ 4,60');

    await press('Clear selection');
    await press('Items (0)');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '0 items \u00B7 0 of 2 purchases included',
    );
    expect(field('From').value).toBe('2026-12-01');
    expect(field('Till').value).toBe('2026-12-02');

    const heatmap = host.querySelector('[data-testid="purchase-heatmap"]')!;
    const fromField = field('From');
    expect(heatmap.compareDocumentPosition(fromField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const firstDay = host.querySelector<HTMLButtonElement>(
      '[data-testid="purchase-heatmap"] [data-bucket-key="2026-12-01"]',
    )!;
    const secondDay = host.querySelector<HTMLButtonElement>(
      '[data-testid="purchase-heatmap"] [data-bucket-key="2026-12-02"]',
    )!;
    expect(firstDay.getAttribute('aria-pressed')).toBe('false');
    expect(secondDay.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      firstDay.click();
    });
    expect(firstDay.getAttribute('aria-pressed')).toBe('true');
    expect(secondDay.getAttribute('aria-pressed')).toBe('false');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 1 of 2 purchases (1 excluded)',
    );
    expect(totals()).toContain('€ 2,42');

    await expandItems(1);
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('true');
    expect(button('All uninvoiced').getAttribute('aria-pressed')).toBe('false');
    expect(
      host.querySelector('[data-testid="dates-panel"]')?.closest('[data-collapse]')?.getAttribute('data-collapse'),
    ).toBe('open');
    expect(
      host.querySelector('[data-testid="items-panel"]')?.closest('[data-collapse]')?.getAttribute('data-collapse'),
    ).toBe('open');
    expect(
      host
        .querySelector('[data-testid="purchase-heatmap"] [data-bucket-key="2026-12-01"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 1 of 2 purchases (1 excluded)',
    );

    await type('Till', '2026-12-01');
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('true');
    expect(mocks.eligible).toHaveBeenLastCalledWith(
      {
        forId: 50,
        fromDate: dayStartIso('2026-12-01'),
        tillDate: tillDayToExclusiveIso('2026-12-01'),
      },
      true,
    );
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );

    await press('All uninvoiced');
    expect(button('All uninvoiced').getAttribute('aria-pressed')).toBe('true');
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('false');
    expect(
      host.querySelector('[data-testid="dates-panel"]')?.closest('[data-collapse]')?.getAttribute('data-collapse'),
    ).toBe('closed');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
  });

  it('omits also includes when an expanded transaction contains only the expanded item', async () => {
    await mount();
    await choose(MEMBER);
    await expandItems(2);
    await toggleItemRow('Grolsch');

    const subRow = host.querySelector('[data-testid="item-transactions-row"]')!;
    expect(subRow.textContent).toContain('BAC Borrel \u00B7 BAC');
    expect(subRow.textContent).toContain('2x');
    expect(subRow.textContent).not.toContain('also includes');
  });

  it('keeps the same checkbox in place when it is toggled inside an expanded item row, so keyboard focus stays', async () => {
    await mount();
    await choose(MEMBER);
    await expandItems(2);
    await toggleItemRow('Grolsch');
    const box = button('Select purchase #1');
    box.focus();

    await press('Select purchase #1');

    expect(box.isConnected).toBe(true);
    expect(document.activeElement).toBe(box);
  });

  it('shows No purchases included with one-click Include all in Level 1 when every purchase is excluded', async () => {
    await mount();
    await choose(MEMBER);
    await openCustomDates();

    expect(text()).toContain('No purchases included');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '0 items \u00B7 0 of 2 purchases included',
    );
    expect(button('Create invoice').disabled).toBe(true);

    const includeButton = host.querySelector<HTMLButtonElement>(
      '[data-testid="eligible-summary"] button',
    )!;
    expect(includeButton.textContent).toBe('Include all');
    await act(async () => {
      includeButton.click();
    });
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
    expect(totals()).toContain('€ 4,60');
  });

  it('resets exclusions and collapses expanded item on preset change while keeping Items open, and closes Items when recipient changes', async () => {
    await mount();
    await choose(MEMBER);
    await expandItems(2);
    await toggleItemRow('Grolsch');
    await press('Select purchase #1');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 1 of 2 purchases (1 excluded)',
    );
    expect(host.querySelector('[data-testid="item-transactions-row"]')).not.toBeNull();

    await press('Last month');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
    expect(button('Items (2)').getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('[data-testid="item-transactions-row"]')).toBeNull();

    await openCustomDates();
    expect(button('Items (0)').getAttribute('aria-expanded')).toBe('true');

    await press('This month');
    expect(button('Items (2)').getAttribute('aria-expanded')).toBe('true');
    await toggleItemRow('Grolsch');
    await press('Select purchase #1');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 1 of 2 purchases (1 excluded)',
    );

    await choose(COMPANY);
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
    expect(button('Items (2)').getAttribute('aria-expanded')).toBe('false');
  });

  it('prunes an excluded purchase that disappears from the list, so it is included if it returns', async () => {
    await mount();
    await choose(MEMBER);
    await expandItems(2);
    await toggleItemRow('Grolsch');
    await press('Select purchase #1');
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 1 of 2 purchases (1 excluded)',
    );

    purchases = [PURCHASES[1]!];
    refresh();
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '1 item \u00B7 1 purchase',
    );
    expect(totals()).not.toContain('21%');

    purchases = PURCHASES;
    refresh();
    expect(host.querySelector('[data-testid="items-summary"]')?.textContent).toBe(
      '2 items \u00B7 2 purchases',
    );
    expect(totals()).toContain('21%');
  });
});

describe('InvoiceCreateView billing details', () => {
  it('fills the saved address and the addressee of an invoice account', async () => {
    await mount();
    await choose(COMPANY);

    expect(field('Addressee').value).toBe('Acme Jansen');
    expect(field('Street').value).toBe('Acme Street');
    expect(field('City').value).toBe('City 50');
  });

  it('keeps what the admin typed when the saved address arrives late', async () => {
    defaults[50] = {};
    await mount();
    await choose(COMPANY);
    await type('Street', 'Typed Street');

    defaults[50] = saved(50, 'Acme Street');
    refresh();

    expect(field('Street').value).toBe('Typed Street');
    expect(field('City').value).toBe('City 50');
  });

  it('never carries one customer over to the next, typed, filled or edited', async () => {
    await mount();
    await choose(COMPANY);
    await type('Addressee', 'Acme BV');
    await type('Street', 'Acme Street 2');
    await type('Attention (optional)', 'Kim');
    await fillRest();
    await type('Invoice date', '2026-11-30');

    await choose(OTHER_COMPANY);
    expect(field('Addressee').value).toBe('Globex Jansen');
    for (const label of ['Attention (optional)', 'Street', 'Postal code', 'City', 'Country']) {
      expect(field(label).value).toBe('');
    }
    expect(field('Reference').value).toBe('BAC-9');
    expect(field('Description').value).toBe('Gala drinks');
    expect(field('Invoice date').value).toBe('2026-11-30');
  });

  it('clears an address typed by hand when another recipient is chosen', async () => {
    await mount();
    await choose(MEMBER);
    await fillAddress();

    await choose(COMPANY);
    expect(field('Addressee').value).toBe('Acme Jansen');
    expect(field('Street').value).toBe('Acme Street');

    await choose(MEMBER);
    for (const label of ['Addressee', 'Street', 'Postal code', 'City', 'Country']) {
      expect(field(label).value).toBe('');
    }
  });

  it('keeps what was typed for the next recipient when its saved address arrives late', async () => {
    defaults[51] = {};
    await mount();
    await choose(COMPANY);
    await choose(OTHER_COMPANY);
    await type('Street', 'Typed Street');

    defaults[51] = saved(51, 'Globex Street');
    refresh();

    expect(field('Street').value).toBe('Typed Street');
    expect(field('City').value).toBe('City 51');
  });

  it('offers to save defaults only for invoice accounts to someone who may update', async () => {
    await mount();
    await choose(MEMBER);
    expect(saveBox()).toBeUndefined();

    await choose(COMPANY);
    expect(saveBox()).toBeDefined();

    permissions.delete('update:Invoice');
    refresh();
    expect(saveBox()).toBeUndefined();
  });

  it('shows a failed address load without the save box to someone who may not update', async () => {
    permissions.delete('update:Invoice');
    defaults[50] = { isError: true };
    await mount();
    await choose(COMPANY);

    expect(text()).toContain('Could not load the saved address');
    expect(saveBox()).toBeUndefined();
  });

  it('cannot save defaults while the saved ones are unknown', async () => {
    defaults[50] = { isError: true };
    await mount();
    await choose(COMPANY);

    expect(saveCheckbox().disabled).toBe(true);
    expect(text()).toContain('Could not load the saved address');
  });

  it('does not save the address when the box is not ticked', async () => {
    await mount();
    await choose(COMPANY);
    await fillRest();
    await press('Create invoice');

    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('unticks the save box when the recipient changes', async () => {
    await mount();
    await choose(COMPANY);
    await tickSave();
    expect(saveCheckbox().getAttribute('aria-checked')).toBe('true');

    await choose(OTHER_COMPANY);
    expect(saveCheckbox().getAttribute('aria-checked')).toBe('false');
    await choose(COMPANY);
    expect(saveCheckbox().getAttribute('aria-checked')).toBe('false');
  });

  it('writes nothing once reading the saved address has failed, also with an older answer', async () => {
    defaults[50] = saved(50, 'Acme Street', true);
    await mount();
    await choose(COMPANY);
    await fillRest();
    await tickSave();

    defaults[50] = { ...saved(50, 'Acme Street', true), isError: true };
    refresh();
    expect(saveCheckbox().disabled).toBe(true);
    expect(saveCheckbox().getAttribute('aria-checked')).toBe('false');
    expect(text()).toContain('Could not load the saved address');

    await press('Create invoice');
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('saves the address after the invoice and keeps automatic invoicing as it was', async () => {
    defaults[50] = saved(50, 'Acme Street', true);
    await mount();
    await choose(COMPANY);
    await fillRest();
    await tickSave();
    await press('Create invoice');

    expect(mocks.upsert).toHaveBeenCalledWith({
      path: { id: 50 },
      body: {
        street: 'Acme Street',
        postalCode: '50 AA',
        city: 'City 50',
        country: 'Country 50',
        automatic: true,
      },
    });
    expect(mocks.create.mock.invocationCallOrder[0]).toBeLessThan(mocks.upsert.mock.invocationCallOrder[0]!);
  });
});

describe('InvoiceCreateView submitting', () => {
  it('disables preview and create when all purchases are excluded or required fields are blank', async () => {
    await mount();
    await choose(MEMBER);
    await fillRest();
    await fillAddress();
    expect(button('Create invoice').disabled).toBe(false);
    expect(button('Preview PDF').disabled).toBe(false);

    await openCustomDates();
    expect(button('Create invoice').disabled).toBe(true);
    expect(button('Preview PDF').disabled).toBe(true);

    const firstBucket = host.querySelector<HTMLButtonElement>(
      '[data-testid="purchase-heatmap"] [data-bucket-key]',
    )!;
    await act(async () => {
      firstBucket.click();
    });
    expect(button('Create invoice').disabled).toBe(false);
    expect(button('Preview PDF').disabled).toBe(false);

    await type('City', '  ');
    expect(button('Create invoice').disabled).toBe(true);
    expect(button('Preview PDF').disabled).toBe(true);
  });

  it('previews the body it would create in a titled frame and revokes the URL on close', async () => {
    await mount();
    await ready();
    await press('Preview PDF');

    const frame = document.body.querySelector('iframe')!;
    expect(frame.title).toBe('Invoice preview PDF');
    expect(frame.dataset.src).toBe('blob:preview');
    expect(mocks.create).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await press('Close');
    expect(document.body.querySelector('iframe')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');

    await press('Create invoice');
    expect(mocks.create.mock.calls[0]![0].body).toEqual(mocks.preview.mock.calls[0]![0]);
  });

  it('revokes the preview URL when the page is left', async () => {
    await mount();
    await ready();
    await press('Preview PDF');

    act(() => root.unmount());

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    root = createRoot(host);
  });

  it('keeps the form when the PDF service fails', async () => {
    mocks.preview.mockRejectedValue(new ApiError(502, 'x', { code: 'PDF_SERVICE_FAILED' }));
    await mount();
    await ready();
    await press('Preview PDF');

    expect(text()).toContain('The PDF service could not make this invoice');
    expect(field('Reference').value).toBe('BAC-9');
    expect(text()).toContain('2 purchases');
    expect(document.body.querySelector('iframe')).toBeNull();
  });

  it('does not change the selection while the invoice is being created', async () => {
    mocks.create.mockImplementation(() => new Promise(() => {}));
    await mount();
    await ready();
    await expandItems(2);
    await toggleItemRow('Grolsch');
    await press('Create invoice');

    await act(async () => {
      button('Select purchase #1').click();
    });

    expect(text()).toContain('2 purchases');
  });

  it('keeps the list and totals as submitted while the create runs', async () => {
    mocks.create.mockImplementation(() => {
      purchases = [];
      return new Promise(() => {});
    });
    await mount();
    await ready();
    await expandItems(2);
    await toggleItemRow('Grolsch');
    await press('Create invoice');
    refresh();

    expect(text()).toContain('2 purchases');
    expect(totals()).toContain('€ 4,60');
    expect(button('Select purchase #1').getAttribute('aria-checked')).toBe('true');
  });

  it('shows the refreshed list again when the create is refused', async () => {
    mocks.create.mockImplementation(async () => {
      purchases = [PURCHASES[1]!];
      throw new ApiError(400, 'x');
    });
    await mount();
    await ready();
    await press('Create invoice');
    refresh();

    expect(text()).toContain('1 purchase');
    expect(totals()).toContain('€ 2,18');
  });

  it('creates once and opens the new invoice without asking to leave', async () => {
    let resolve = (_value: { id: number }) => {};
    mocks.create.mockImplementation(() => new Promise((done) => (resolve = done)));
    await mount();
    await ready();

    await act(async () => {
      button('Create invoice').click();
      button('Create invoice').click();
    });
    await act(async () => resolve({ id: 7 }));
    await act(async () => {});

    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith({
      body: expect.objectContaining({
        forId: 40,
        transactionIDs: [1, 2],
        amount: money(460),
        reference: 'BAC-9',
      }),
    });
    expect(router.state.location.pathname).toBe('/invoices/7');
    expect(router.state.location.state.invoiceDefaultsFailed).toBeUndefined();
    expect(text()).not.toContain('Leave without saving?');
  });

  it('still opens the invoice, flagged, when saving the defaults fails', async () => {
    mocks.upsert.mockRejectedValue(new ApiError(500, 'x'));
    await mount();
    await choose(COMPANY);
    await fillRest();
    await tickSave();
    await press('Create invoice');

    expect(router.state.location.pathname).toBe('/invoices/7');
    expect(router.state.location.state.invoiceDefaultsFailed).toBe(true);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, 'The server refused this invoice'],
    [409, 'These purchases changed while you were working'],
  ])('keeps the input and refreshes the purchases after a %s', async (status, sentence) => {
    mocks.create.mockRejectedValue(new ApiError(status, 'x'));
    await mount();
    await ready();
    await press('Create invoice');

    expect(text()).toContain(sentence);
    expect(text()).not.toContain('invoiced or paid');
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    expect(field('Reference').value).toBe('BAC-9');
    expect(text()).toContain('2 purchases');
    expect(button('Create invoice').disabled).toBe(false);
  });

  it('warns that the invoice may exist when the answer is lost, without retrying', async () => {
    mocks.create.mockRejectedValue(new TypeError('Failed to fetch'));
    await mount();
    await ready();
    await press('Create invoice');

    expect(text()).toContain('The invoice may have been created');
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    const link = [...host.querySelectorAll('a')].find((anchor) => anchor.textContent === 'Check the invoices list');
    expect(link?.getAttribute('href')).toBe('/invoices');
  });

  it('asks before leaving once a recipient is chosen', async () => {
    await mount();
    await choose(MEMBER);
    await act(async () => {
      void router.navigate({ to: '/invoices' });
    });

    expect(text()).toContain('Leave without saving?');
    expect(router.state.location.pathname).toBe('/invoices/new');
  });
});

describe('InvoiceCreateView access', () => {
  it.each([
    ['create:Invoice', 'You cannot create invoices'],
    ['get:Invoice', 'You cannot view unpaid purchases'],
    ['get:User', 'You cannot look up accounts'],
  ])('explains why the page cannot be used without %s', async (permission, sentence) => {
    permissions.delete(permission);
    await mount();

    expect(text()).toContain(sentence);
    expect(host.querySelector('input')).toBeNull();
  });
});

describe('InvoiceCreateView workflow enhancements', () => {
  it('pre-selects a deep-linked recipient, defaults invoice accounts to all uninvoiced without exposing 2000-01-01, and forwards fromTodo state', async () => {
    await mount('/invoices/new?recipientId=50&from=todo');

    expect(mocks.user).toHaveBeenCalledWith(50, true);
    expect(mocks.eligible).toHaveBeenLastCalledWith(
      { forId: 50, fromDate: dayStartIso(ALL_UNINVOICED_FROM), tillDate: undefined },
      true,
    );
    expect(field('Addressee').value).toBe('Acme Jansen');
    expect(button('All uninvoiced').getAttribute('aria-pressed')).toBe('true');
    expect(text()).not.toContain(ALL_UNINVOICED_FROM);

    await fillRest();
    await press('Create invoice');

    expect(router.state.location.pathname).toBe('/invoices/7');
    expect(router.state.location.state.fromTodo).toBe(true);
  });

  it('shows quick-pick accounts only with Balance:get:all and selects an account on click', async () => {
    todoAccounts = [
      {
        id: 50,
        firstName: 'Acme',
        lastName: 'Jansen',
        type: 'INVOICE',
        active: true,
        deleted: false,
        date: '2026-04-15T12:00:00.000Z',
        amount: money(-5432),
        nrFines: 0,
      },
    ];
    await mount();
    expect(mocks.todo.mock.calls.every(([enabled]) => enabled === false)).toBe(true);
    expect(host.querySelector('[data-testid="quick-pick-panel"]')).toBeNull();

    permissions.add('get:Balance');
    refresh();
    expect(host.querySelector('[data-testid="quick-pick-panel"]')).not.toBeNull();

    const quickButton = host.querySelector<HTMLButtonElement>(
      '[data-testid="quick-pick-panel"] button',
    );
    await act(async () => {
      quickButton!.click();
    });

    expect(mocks.user).toHaveBeenCalledWith(50, true);
    expect(field('Addressee').value).toBe('Acme Jansen');
  });

  it('applies date presets, shows Since last invoice when available, and opens Custom dates directly', async () => {
    latestRecipientInvoices[50] = {
      id: 3,
      reference: 'BAC-2026-003',
      date: '2026-03-10T11:00:00.000Z',
    } as InvoiceResponseTypes;

    await mount();
    await choose(COMPANY);

    expect(host.querySelector('[data-testid="last-invoice-hint"]')?.textContent).toContain(
      'BAC-2026-003',
    );
    expect(button('All uninvoiced').getAttribute('aria-pressed')).toBe('true');

    await press('Since last invoice');
    expect(mocks.eligible).toHaveBeenLastCalledWith(
      { forId: 50, fromDate: dayStartIso('2026-03-11'), tillDate: undefined },
      true,
    );
    expect(button('Since last invoice').getAttribute('aria-pressed')).toBe('true');

    await press('Custom dates');
    expect(button('Since last invoice').getAttribute('aria-pressed')).toBe('false');
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-testid="dates-panel"]')).not.toBeNull();
    expect(field('From').value).toBe('2026-03-11');

    await type('From', '2026-03-01');
    expect(button('Since last invoice').getAttribute('aria-pressed')).toBe('false');
    expect(button('Custom dates').getAttribute('aria-pressed')).toBe('true');
  });

  it('starts Custom dates with a clean slate and lets the admin pick single days, Select all, or Clear selection', async () => {
    await mount();
    await choose(MEMBER);
    const from = startOfMonth(amsterdamToday());
    expect(mocks.eligible).toHaveBeenLastCalledWith(
      { forId: 40, fromDate: dayStartIso(from), tillDate: undefined },
      true,
    );
    await openCustomDates();

    const buckets = [
      ...host.querySelectorAll<HTMLButtonElement>('[data-testid="purchase-heatmap"] [data-bucket-key]'),
    ];
    expect(buckets).toHaveLength(2);
    expect(buckets[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(buckets[1]!.getAttribute('aria-pressed')).toBe('false');
    expect(text()).toContain('No purchases included');
    expect(text()).toContain('0 of 2 purchases included');

    await act(async () => {
      buckets[0]!.click();
    });
    expect(text()).toContain('1 of 2 purchases (1 excluded)');
    expect(buckets[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(buckets[1]!.getAttribute('aria-pressed')).toBe('false');

    await press('Select all');
    expect(text()).toContain('2 purchases');
    expect(buckets[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(buckets[1]!.getAttribute('aria-pressed')).toBe('true');

    await press('Clear selection');
    expect(text()).toContain('No purchases included');
    expect(text()).toContain('0 of 2 purchases included');
    expect(buckets[0]!.getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the latest global invoice reference as a helper hint under Reference', async () => {
    latestGlobalInvoice = { id: 99, reference: 'GEWIS-2026-099' } as InvoiceResponseTypes;
    await mount();

    expect(text()).toContain('Latest: GEWIS-2026-099');
  });
});
