// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  createSudososQueryClient,
  CREDITED_TRANSFER_CATEGORIES,
  DEBITED_TRANSFER_CATEGORIES,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
} from '@sudosos/api';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSearch, stringifySearch } from '../../../router';
import { navItems, registerRoutes } from '../routes';
import { financialReportingI18n } from '../story-kit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Grant = [action: string, resource: string];

const BAC_PM: Grant[] = [
  ['get', 'Balance'],
  ['get', 'Transfer'],
  ['get', 'Product'],
  ['create', 'VatGroup'],
  ['update', 'VatGroup'],
];

interface LedgerEntry {
  id: number;
  at: string;
  cents: number;
  category: string;
  name: string;
  reversedAt?: string;
}

const LEDGER: LedgerEntry[] = [
  { id: 1, at: '2024-09-28T10:00:00.000Z', cents: 5000, category: 'deposit', name: 'Anna' },
  { id: 2, at: '2024-09-30T10:00:00.000Z', cents: 1500, category: 'deposit', name: 'Bram' },
  { id: 3, at: '2024-10-10T10:00:00.000Z', cents: 3000, category: 'deposit', name: 'Anna' },
  { id: 4, at: '2024-10-20T10:00:00.000Z', cents: 4275, category: 'paymentRequest', name: 'Carla' },
  { id: 5, at: '2024-10-31T10:00:00.000Z', cents: 2000, category: 'terminalPayment', name: 'Eva' },
  {
    id: 6,
    at: '2024-10-31T23:00:00.000Z',
    cents: 700,
    category: 'sellerPayout',
    name: 'BAC',
    reversedAt: '2024-11-05T10:00:00.000Z',
  },
];
const CREDITED = new Set<string>(CREDITED_TRANSFER_CATEGORIES.map(({ category }) => category));
const euro = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

let container: HTMLDivElement;
let root: Root;
let calls: { method: string; url: URL; body: unknown }[];
let vatGroups: { id: number; name: string; percentage: number; hidden: boolean; deleted: boolean }[];
let productCount: number;
let pending: number;
let refuse: (method: string, url: URL) => Response | undefined;

function entriesIn(params: URLSearchParams, category = params.get('category')) {
  return LEDGER.filter(
    (entry) =>
      (category === null || entry.category === category) &&
      Date.parse(entry.at) >= Date.parse(params.get('fromDate')!) &&
      Date.parse(entry.at) < Date.parse(params.get('tillDate')!),
  );
}

function aggregate(entries: readonly LedgerEntry[]) {
  return { count: entries.length, total: euro(entries.reduce((sum, { cents }) => sum + cents, 0)) };
}

function answer(method: string, { pathname, searchParams }: URL, body: unknown): Response {
  if (pathname === '/balances/summary') {
    const cents = LEDGER.filter(({ at }) => Date.parse(at) <= Date.parse(searchParams.get('date')!)).reduce(
      (sum, entry) => sum + (CREDITED.has(entry.category) ? entry.cents : -entry.cents),
      0,
    );
    return Response.json({ totalPositive: euro(cents), totalNegative: euro(0), userTypeBalances: [] });
  }
  if (pathname === '/transfers/aggregate') return Response.json(aggregate(entriesIn(searchParams)));
  if (pathname === '/transfers/summary') {
    return Response.json(
      Object.fromEntries(
        [...CREDITED_TRANSFER_CATEGORIES, ...DEBITED_TRANSFER_CATEGORIES].map(
          ({ category, summaryKey }) => [summaryKey, aggregate(entriesIn(searchParams, category))],
        ),
      ),
    );
  }
  if (pathname === '/transfers') {
    const records = entriesIn(searchParams).map((entry) => {
      const user = { id: 100 + entry.id, firstName: entry.name, lastName: '' };
      const isPayout = entry.category === 'sellerPayout';
      return {
        id: entry.id,
        createdAt: entry.at,
        description: '',
        amountInclVat: euro(entry.cents),
        ...(isPayout ? { from: user } : { to: user }),
        [entry.category]: { id: entry.id, reversedAt: entry.reversedAt ?? null },
      };
    });
    return Response.json({ _pagination: { take: 500, skip: 0, count: records.length }, records });
  }
  if (pathname === '/products') {
    return Response.json({ _pagination: { take: 1, skip: 0, count: productCount }, records: [] });
  }
  if (pathname === '/vat-groups') {
    if (method === 'POST') {
      const created = { id: 9, ...(body as Omit<(typeof vatGroups)[number], 'id'>) };
      vatGroups.push(created);
      return Response.json(created);
    }
    return Response.json({
      _pagination: { take: 500, skip: 0, count: vatGroups.length },
      records: vatGroups,
    });
  }
  const group = vatGroups.find(({ id }) => pathname === `/vat-groups/${id}`);
  if (group) {
    if (method === 'PUT') Object.assign(group, body);
    return Response.json(group);
  }
  return Response.json({}, { status: 404 });
}

function makeSession(grants: readonly Grant[]): AuthenticationResponse {
  const payload = {
    user: { id: 42 },
    acceptedToS: 'ACCEPTED',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return {
    token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(payload))}.sig`,
    acceptedToS: 'ACCEPTED',
    user: { id: 42, firstName: 'Ada', lastName: 'Treasurer', type: 'MEMBER', active: true },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'Scenario role',
        permissions: grants.map(([action, entity]) => ({
          entity,
          actions: [{ action, relations: [{ relation: 'all', attributes: ['*'] }] }],
        })),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

async function settle() {
  let quietChecks = 0;
  await vi.waitFor(
    () => {
      quietChecks = pending === 0 ? quietChecks + 1 : 0;
      expect(quietChecks).toBeGreaterThan(5);
    },
    { interval: 5 },
  );
}

async function render(path: string, grants: readonly Grant[] = BAC_PM) {
  const session = makeSession(grants);
  setTokenInStorage(session.token);
  const rootRoute = createRootRoute({ component: Outlet });
  const { authenticated } = registerRoutes({
    authenticated: rootRoute,
  } as unknown as Parameters<typeof registerRoutes>[0]);
  const transfers = createRoute({ getParentRoute: () => rootRoute, path: '/transactions-transfers' });
  const catalog = createRoute({ getParentRoute: () => rootRoute, path: '/catalog' });
  const router = createRouter({
    routeTree: rootRoute.addChildren([...authenticated, transfers, catalog]),
    history: createMemoryHistory({ initialEntries: [path] }),
    parseSearch,
    stringifySearch,
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={financialReportingI18n}>
        <SudososApiProvider initialSession={session} queryClient={createSudososQueryClient()}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
    await router.load();
  });
  await settle();
  return router;
}

function button(name: string): HTMLButtonElement {
  const match = [...document.querySelectorAll('button')].find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent) === name,
  );
  if (!match) throw new Error(`No button "${name}"`);
  return match;
}

async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}

async function type(label: string, value: string) {
  const field = [...document.querySelectorAll('label')].find(({ textContent }) => textContent === label);
  const input = document.getElementById(field!.getAttribute('for')!) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? '';
const requests = (method: string, path: string) =>
  calls.filter((call) => call.method === method && call.url.pathname === path);

beforeEach(() => {
  calls = [];
  refuse = () => undefined;
  productCount = 0;
  pending = 0;
  vatGroups = [
    { id: 1, name: 'High', percentage: 21, hidden: false, deleted: false },
    { id: 2, name: 'Old', percentage: 19, hidden: true, deleted: true },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request) => {
      pending += 1;
      const url = new URL(input.url.replace('/api/v1', ''));
      const raw = await input.clone().text();
      const body: unknown = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: input.method, url, body });
      pending -= 1;
      return refuse(input.method, url) ?? answer(input.method, url, body);
    }),
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

const OCTOBER = '/financial-reporting?since=2024-10-01&until=2024-10-31';

describe('financial overview', () => {
  it('shows a period whose categories explain the change in balance', async () => {
    await render(OCTOBER);
    expect(text('overview-opening')).toContain('€65.00');
    expect(text('overview-row-stripe')).toContain('€92.75');
    expect(text('overview-row-sellerPayouts')).toContain('-€7.00');
    expect(text('overview-total')).toContain('€85.75');
    expect(text('overview-closing')).toContain('€150.75');
    expect(text('overview-status')).toBe('The categories explain the change');
    expect(requests('GET', '/transfers')).toHaveLength(0);
  });

  it('uses the running overview cutoff for the organ totals and the transfer links', async () => {
    await render('/financial-reporting?open=sellerPayouts');
    const summary = requests('GET', '/transfers/summary')[0]!.url.searchParams;
    const sellers = requests('GET', '/transfers')[0]!.url.searchParams;
    const link = container.querySelector<HTMLAnchorElement>('a[href*="category=sellerPayout"]')!;
    const params = new URL(link.href, 'http://app.test').searchParams;
    expect(sellers.get('tillDate')).toBe(summary.get('tillDate'));
    expect(params.get('since')).toBe(summary.get('fromDate'));
    expect(params.get('until')).toBe(summary.get('tillDate'));
  });

  it('opens rows in the URL, loads organs only then, and links to their transfers', async () => {
    const router = await render(OCTOBER);
    await click(button('Show Seller payouts in detail'));
    await click(button('Stripe payments'));
    expect(router.state.location.search).toMatchObject({ open: 'stripe,sellerPayouts' });
    const link = (name: string) =>
      [...container.querySelectorAll('a')].find(({ textContent }) => textContent === name)!;
    const organ = new URL(link('BAC').href, 'http://app.test').searchParams;
    expect(Object.fromEntries(organ)).toMatchObject({
      tab: 'transfers',
      category: 'sellerPayout',
      from: '106',
      since: '2024-10-01',
      until: '2024-10-31',
    });
    expect(container.textContent).toContain('€7.00 reversed on Nov 5, 2024');
    expect(link('Top-ups').href).toContain('category=deposit');
    await click(button('Stripe payments'));
    expect(router.state.location.search).toMatchObject({ open: 'sellerPayouts' });
  });

  it('gives Stripe payments their own period and drops it when the period changes', async () => {
    const router = await render(OCTOBER);
    await click(button('Stripe period'));
    const radio = (name: string, list: number) =>
      [...document.querySelectorAll('fieldset')[list]!.querySelectorAll<HTMLInputElement>('input')].find(
        (input) => input.getAttribute('aria-label')!.startsWith(name),
      )!;
    expect(radio('Bram', 0).getAttribute('aria-label')).toContain('12:00:00');
    await click(radio('Bram', 0));
    await click(radio('Carla', 1));
    expect(text('stripe-period-total')).toContain('€87.75');
    expect(text('stripe-period-total')).toContain('3 payments');
    await click(button('Apply'));
    expect(router.state.location.search).toMatchObject({
      stripeSince: '2024-09-30T09:59:59.999Z',
      stripeUntil: '2024-10-20T10:00:01.000Z',
    });
    expect(text('overview-opening')).toContain('€50.00');
    expect(text('overview-closing')).toContain('-€20.00');
    expect(text('overview-closing')).toContain('€130.75');
    expect(text('overview-status')).toBe('The categories explain the change');

    await click(button('Stripe period'));
    await click(button('Same as period'));
    expect(router.state.location.search).not.toHaveProperty('stripeSince');
  });

  it('keeps future start dates out of a report that stops now', async () => {
    await render(OCTOBER);
    await type('Until', '2099-12-31');
    await settle();
    const before = requests('GET', '/transfers/summary').length;
    await type('From', '2099-01-01');
    expect(container.textContent).toContain('From cannot be in the future.');
    expect(requests('GET', '/transfers/summary')).toHaveLength(before);
  });

  it('keeps a reversed own date range as a draft until fixed and drops the Stripe period on change', async () => {
    const router = await render(
      `${OCTOBER}&stripeSince=2024-09-30T09:59:59.999Z&stripeUntil=2024-10-20T10:00:01.000Z`,
    );
    await type('From', '2024-11-05');
    expect(container.textContent).toContain('From must be on or before Until.');
    expect(router.state.location.search).toMatchObject({ since: '2024-10-01', until: '2024-10-31' });
    await type('Until', '2024-11-10');
    await settle();
    expect(container.textContent).not.toContain('From must be on or before Until.');
    expect(router.state.location.search).toMatchObject({ since: '2024-11-05', until: '2024-11-10' });
    expect(router.state.location.search).not.toHaveProperty('stripeSince');
  });

  it('says what the categories do not explain', async () => {
    refuse = (_method, url) =>
      url.searchParams.get('date') === '2024-10-31T23:00:00.000Z'
        ? Response.json({ totalPositive: euro(15000), totalNegative: euro(0), userTypeBalances: [] })
        : undefined;
    await render(OCTOBER);
    expect(text('overview-status')).toBe('The categories do not explain -€0.75 of the change.');
  });

  it('retries a failed overview and a failed seller payout list', async () => {
    let failing = true;
    refuse = (_method, url) =>
      failing && url.pathname === '/transfers/summary' ? Response.json({}, { status: 500 }) : undefined;
    await render(`${OCTOBER}&open=sellerPayouts`);
    expect(container.textContent).toContain('Could not load the overview.');
    failing = false;
    await click(button('Try again'));
    expect(text('overview-closing')).toContain('€150.75');

    await act(async () => root.unmount());
    root = createRoot(container);
    failing = true;
    refuse = (_method, url) =>
      failing && url.pathname === '/transfers' ? Response.json({}, { status: 500 }) : undefined;
    await render(`${OCTOBER}&open=sellerPayouts`);
    expect(container.textContent).toContain('Could not load the seller payouts.');
    failing = false;
    await click(button('Try again'));
    expect(container.textContent).toContain('BAC');
  });
});

describe('VAT groups', () => {
  const VAT = '/financial-reporting?tab=vat';

  it('creates a group with all four fields after refusing bad input', async () => {
    await render(VAT);
    await click(button('New VAT group'));
    await type('Rate (%)', '210');
    await click(button('Create VAT group'));
    expect(document.body.textContent).toContain('Enter a name.');
    expect(document.body.textContent).toContain('Enter a rate from 0 to 100');
    expect(requests('POST', '/vat-groups')).toHaveLength(0);
    await type('Name', ' Low ');
    await type('Rate (%)', '9,5');
    await click(button('Create VAT group'));
    expect(requests('POST', '/vat-groups')[0]!.body).toEqual({
      name: 'Low',
      percentage: 9.5,
      hidden: false,
      deleted: false,
    });
    expect(text('vat-groups-card')).toContain('9.5%');
  });

  it('renames without touching the other fields and keeps the rate read-only', async () => {
    await render(VAT);
    await click(button('Edit High'));
    expect(text('vat-group-rate')).toBe('21%');
    await type('Name', 'Standard');
    vatGroups[0]!.hidden = true;
    await click(button('Save'));
    expect(requests('PUT', '/vat-groups/1')[0]!.body).toEqual({
      name: 'Standard',
      hidden: true,
      deleted: false,
    });
  });

  it('does not offer to delete a group that products use', async () => {
    productCount = 1;
    await render(VAT);
    await click(button('Delete High'));
    expect(document.body.textContent).toContain('1 product uses this group.');
    expect(document.querySelector('a[href*="vat=1"]')?.textContent).toBe('Show products');
    expect(button('Delete VAT group').disabled).toBe(true);
  });

  it('retries a failed product count before offering to delete a VAT group', async () => {
    refuse = (_, url) => url.pathname === '/products' ? new Response(null, { status: 500 }) : undefined;
    await render(VAT);
    await click(button('Delete High'));
    expect(button('Delete VAT group').disabled).toBe(true);
    refuse = () => undefined;
    await click(button('Try again'));
    expect(button('Delete VAT group').disabled).toBe(false);
  });

  it('explains why the server keeps a configured group', async () => {
    refuse = (method) =>
      method === 'PUT'
        ? Response.json({ code: 'VAT_GROUP_CONFIGURED', message: 'refused' }, { status: 409 })
        : undefined;
    await render(VAT);
    await click(button('Delete High'));
    await click(button('Delete VAT group'));
    expect(document.body.textContent).toContain('Write-offs and reports use this VAT group');
  });

  it('restores a deleted group that is only shown on request', async () => {
    const router = await render(VAT);
    expect(text('vat-groups-card')).not.toContain('Old');
    await click(document.querySelector<HTMLElement>('[role="switch"]')!);
    expect(router.state.location.search).toMatchObject({ deleted: '1' });
    await click(button('Restore Old'));
    expect(requests('PUT', '/vat-groups/2')[0]!.body).toEqual({ name: 'Old', hidden: true, deleted: false });
  });
});

describe('access', () => {
  it('opens only the tabs a role may use', async () => {
    await render('/financial-reporting?tab=overview', [['update', 'VatGroup']]);
    expect([...container.querySelectorAll('[role="tab"]')].map(({ textContent }) => textContent)).toEqual([
      'VAT groups',
    ]);
    expect(container.textContent).not.toContain('New VAT group');
    await click(button('Delete High'));
    expect(requests('GET', '/products')).toHaveLength(0);
    expect(button('Delete VAT group').disabled).toBe(false);
  });

  it('asks nothing of the server without access', async () => {
    await render('/financial-reporting', [['get', 'Transfer']]);
    expect(container.textContent).toContain('No access to the financial overview');
    expect(calls).toHaveLength(0);
    const can = (action: string, _relation: unknown, resource: string) =>
      action === 'get' && resource === 'Transfer';
    expect(navItems[0]!.isAllowed({ can } as never)).toBe(false);
  });
});
