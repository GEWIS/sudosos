// @vitest-environment happy-dom
import { createSudososQueryClient, SudososApiProvider, type PayoutRequestState } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PayoutsView } from './PayoutsView';

const hooks = vi.hoisted(() => ({ session: vi.fn(), search: vi.fn(), navigate: vi.fn() }));
vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
}));
vi.mock('../../../route-trees', () => ({ createFeatureRouteApi: () => () => ({ useSearch: hooks.search }) }));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => hooks.navigate,
  useRouter: () => ({ history: { back: vi.fn() } }),
  useLocation: () => undefined,
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
  Navigate: ({ to }: { to: string }) => <p>Redirected to {to}</p>,
}));

const i18n = createSudososI18n({ en: { payouts: en }, nl: { payouts: nl } });
const ANNA = { id: 7, firstName: 'Anna', lastName: 'Jansen' };
const TREASURER = { id: 1, firstName: 'Tess', lastName: 'Treasurer' };
const IBAN = 'nl22 abna 0528 1959 13';

interface StoredRequest {
  id: number;
  status: PayoutRequestState;
  cents: number;
  createdBy: typeof ANNA;
  requestedBy: typeof ANNA;
}

let host: HTMLDivElement;
let root: Root;
let backend: {
  cents: number;
  active: boolean;
  requests: StoredRequest[];
  writes: Array<{ path: string; body: unknown }>;
  onWrite: (path: string) => Response | null;
  onRead: (path: string) => Response | null;
};

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
const error = (status: number, code: string) => Response.json({ code, message: code }, { status });

function addRequest(overrides: Partial<StoredRequest> = {}): StoredRequest {
  const request: StoredRequest = {
    id: 12 + backend.requests.length,
    status: 'CREATED',
    cents: backend.cents,
    createdBy: ANNA,
    requestedBy: ANNA,
    ...overrides,
  };
  backend.requests.unshift(request);
  return request;
}

function response(request: StoredRequest) {
  const steps = [
    { state: 'CREATED', changedBy: request.createdBy },
    ...(request.status === 'CREATED' ? [] : [{ state: request.status, changedBy: TREASURER }]),
  ];
  return {
    id: request.id,
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
    requestedBy: request.requestedBy,
    amount: euros(request.cents),
    status: request.status,
    closeAccount: false,
    bankAccountName: `${request.requestedBy.firstName} ${request.requestedBy.lastName}`,
    bankAccountNumber: 'NL22ABNA0528195913',
    statuses: steps.map((step, index) => ({ id: index + 1, createdAt: `2026-03-0${index + 1}T10:00:00.000Z`, ...step })),
  };
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace('/api/v1', '');
  if (request.method === 'POST') {
    const text = await request.text();
    backend.writes.push({ path, body: text ? (JSON.parse(text) as unknown) : null });
    const refused = backend.onWrite(path);
    if (refused) return refused;
    if (path === '/payout-requests') return Response.json(response(addRequest()), { status: 201 });
    const target = backend.requests.find((item) => path === `/payout-requests/${item.id}/cancel`);
    if (!target) return error(404, 'PAYOUT_REQUEST_NOT_FOUND');
    target.status = 'CANCELLED';
    return Response.json(response(target));
  }
  const refused = backend.onRead(path);
  if (refused) return refused;
  if (path === '/balances') return Response.json({ id: 7, amount: euros(backend.cents) });
  if (path === '/users/7') return Response.json({ ...ANNA, type: 'MEMBER', active: backend.active });
  if (path === '/users/7/payout-requests') {
    const status = url.searchParams.getAll('status');
    const records = backend.requests.filter((item) => status.length === 0 || status.includes(item.status)).map(response);
    return Response.json({ _pagination: { take: 20, skip: 0, count: records.length }, records });
  }
  const single = backend.requests.find((item) => path === `/payout-requests/${item.id}`);
  return single ? Response.json(response(single)) : error(403, 'FORBIDDEN');
}

function session(type = 'MEMBER', denied: string[] = []) {
  hooks.session.mockReturnValue({
    user: { ...ANNA, type },
    token: `e30.${btoa('{}')}.sig`,
    status: 'authenticated',
    hydrated: true,
    can: (action: string, _relation: string, resource: string) => !denied.includes(`${action}:${resource}`),
  });
}

async function show() {
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={null} queryClient={createSudososQueryClient()}>
          <PayoutsView />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
}

const page = () => document.body.textContent ?? '';

const eventually = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => undefined);
    check();
  });

function find(label: string, scope: ParentNode = document) {
  return [...scope.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === label);
}

function dialog(title: string) {
  const match = [...document.querySelectorAll<HTMLElement>('[role=dialog]')].find(
    (item) => item.querySelector('h2')?.textContent === title,
  );
  if (!match) throw new Error(`Missing dialog ${title}`);
  return match;
}

async function click(label: string, scope: ParentNode = document) {
  const button = find(label, scope);
  if (!button) throw new Error(`Missing button ${label}`);
  await act(async () => button.click());
}

async function type(label: string, value: string) {
  const id = [...document.querySelectorAll('label')].find((item) => item.textContent === label)?.htmlFor;
  const input = document.getElementById(id ?? '') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  backend = { cents: 2500, active: true, requests: [], writes: [], onWrite: () => null, onRead: () => null };
  vi.stubGlobal('fetch', vi.fn(handle));
  hooks.search.mockReturnValue({ page: 1 });
  session();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  ['INVOICE', []],
  ['LOCAL_ADMIN', []],
  ['ORGAN', []],
  ['MEMBER', ['get:PayoutRequest']],
])('sends %s without %j home before it asks the API anything', async (userType, denied) => {
  session(userType, denied);
  await show();
  expect(page()).toBe('Redirected to /');
  expect(fetch).not.toHaveBeenCalled();
});

it('sends one request with the IBAN in capitals and shows it as waiting', async () => {
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  expect(page()).not.toContain('Your requests');
  await click('Request payout');
  expect(dialog('Request payout').textContent).toContain('Your account becomes inactive right away.');
  await type('IBAN', IBAN);
  await act(async () => {
    find('Send request')?.click();
    find('Send request')?.click();
  });

  await eventually(() => expect(document.querySelector('[data-testid=waiting-payout]')?.textContent).toContain('SDS-PR-0012'));
  expect(backend.writes).toEqual([
    {
      path: '/payout-requests',
      body: { forId: 7, bankAccountName: 'Anna Jansen', bankAccountNumber: 'NL22ABNA0528195913' },
    },
  ]);
  expect(find('Request payout')).toBeUndefined();
  expect(document.querySelector('[data-payout-id="12"]')?.textContent).toContain('Waiting');
});

it('keeps a wrong name and IBAN in the form, and sends nothing', async () => {
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  await click('Request payout');
  await type('Name on the bank account', ' ');
  await type('IBAN', 'NL00 ABNA 0528195913');
  await click('Send request');
  await eventually(() => expect(page()).toContain('Enter the name on the bank account.'));
  expect(page()).toContain('This IBAN is not valid.');
  expect([...document.querySelectorAll('input')].map((input) => input.value)).toEqual([' ', 'NL00 ABNA 0528195913']);
  expect(backend.writes).toEqual([]);
});

it('puts an IBAN the server refuses back at the field', async () => {
  backend.onWrite = () => error(400, 'VALIDATION_ERROR');
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  await click('Request payout');
  await type('IBAN', IBAN);
  await click('Send request');
  await eventually(() => expect(page()).toContain('This IBAN is not valid.'));
  expect(dialog('Request payout')).toBeDefined();
});

it('keeps the form open when a top-up is still being processed', async () => {
  backend.onWrite = () => error(409, 'DEPOSIT_PENDING');
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  await click('Request payout');
  await type('IBAN', IBAN);
  await click('Send request');
  await eventually(() => expect(dialog('Request payout').textContent).toContain('A top-up is still being processed.'));
});

it('shows the request the treasurer made in the meantime instead of the form', async () => {
  backend.onWrite = () => {
    addRequest({ createdBy: TREASURER });
    return error(409, 'OPEN_REQUEST_EXISTS');
  };
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  await click('Request payout');
  await type('IBAN', IBAN);
  await click('Send request');
  await eventually(() => expect(page()).toContain('You already have a waiting payout request.'));
  await eventually(() => expect(document.querySelector('[role=dialog]')).toBeNull());
  expect(document.querySelector('[data-testid=waiting-payout]')).not.toBeNull();
  expect(find('Request payout')).toBeUndefined();
});

it('accepts a request that arrived although its answer was lost', async () => {
  backend.onWrite = () => {
    addRequest();
    return new Response('Bad gateway', { status: 502 });
  };
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  await click('Request payout');
  await type('IBAN', IBAN);
  await click('Send request');
  await eventually(() => expect(document.querySelector('[data-testid=waiting-payout]')).not.toBeNull());
  await eventually(() => expect(document.querySelector('[role=dialog]')).toBeNull());
  expect(backend.writes).toHaveLength(1);
});

it('cancels only after a confirmation', async () => {
  addRequest();
  await show();
  await eventually(() => expect(find('Cancel request')).toBeDefined());
  await click('Cancel request');
  await click('Keep request');
  expect(backend.writes).toEqual([]);
  await click('Cancel request');
  await click('Yes, cancel request');
  await eventually(() => expect(find('Request payout')).toBeDefined());
  expect(backend.writes.map((write) => write.path)).toEqual(['/payout-requests/12/cancel']);
  expect(document.querySelector('[data-payout-id="12"]')?.textContent).toContain('Cancelled');
});

it.each([
  ['a member without requests', 1, 0, false],
  ['a page past the end without requests', 2, 0, false],
  ['a page past the end with requests', 2, 1, true],
])('shows the list only to someone with requests: %s', async (_, number, requests, visible) => {
  hooks.search.mockReturnValue({ page: number });
  if (requests > 0) addRequest({ status: 'DENIED' });
  await show();
  await eventually(() => expect(find('Request payout')).toBeDefined());
  await eventually(() => expect(page().includes('Your requests')).toBe(visible));
});

it('offers a retry when the requests cannot be loaded', async () => {
  addRequest({ status: 'DENIED' });
  let failing = true;
  backend.onRead = (path) => (failing && path === '/users/7/payout-requests' ? error(500, 'INTERNAL_SERVER_ERROR') : null);
  await show();
  await eventually(() => expect(page()).toContain('Your requests could not be loaded.'));
  failing = false;
  const list = document.querySelector('[aria-labelledby=payout-list-title]');
  if (!list) throw new Error('Missing list');
  await click('Try again', list);
  await eventually(() => expect(document.querySelector('[data-payout-id="12"]')?.textContent).toContain('Denied'));
});

it('shows the outcome without a warning when a request is cancelled too late', async () => {
  const request = addRequest();
  hooks.search.mockReturnValue({ page: 1, request: request.id });
  backend.onWrite = () => {
    request.status = 'APPROVED';
    backend.cents = 0;
    return error(409, 'INVALID_STATE_TRANSITION');
  };
  await show();
  await eventually(() => expect(find('Cancel request', dialog('Payout request'))).toBeDefined());
  await click('Cancel request', dialog('Payout request'));
  await click('Yes, cancel request');
  await eventually(() => expect(dialog('Payout request').textContent).toContain('Approved'));
  expect(document.querySelector('[role=alert]')).toBeNull();
  expect(find('Download PDF')).toBeDefined();
  expect(find('Cancel request', dialog('Payout request'))).toBeUndefined();
});

it('names the treasurer by role only and groups the IBAN', async () => {
  const request = addRequest({ createdBy: TREASURER });
  hooks.search.mockReturnValue({ page: 1, request: request.id });
  await show();
  await eventually(() => expect(dialog('Payout request').textContent).toContain('Requested for you by the treasurer'));
  expect(page()).toContain('NL22 ABNA 0528 1959 13');
  expect(page()).not.toContain('Tess');
  expect(find('Download PDF')).toBeUndefined();
});

it.each([
  ['a request the API refuses', () => 99],
  ['a request of someone else that a treasurer may read', () => addRequest({ requestedBy: { id: 8, firstName: 'Bram', lastName: 'Berg' } }).id],
])('shows the same "not found" for %s', async (_, arrange) => {
  const id = arrange();
  hooks.search.mockReturnValue({ page: 1, request: id });
  await show();
  await eventually(() => expect(dialog('Payout request not found').textContent).toContain('It does not exist, or it is not yours.'));
  expect(dialog('Payout request not found').textContent).not.toContain('Bram');
});

it('shows no zero and no button while the balance is unknown', async () => {
  backend.onRead = (path) => (path === '/balances' ? error(500, 'INTERNAL_SERVER_ERROR') : null);
  await show();
  await eventually(() => expect(page()).toContain('Your balance could not be loaded.'));
  expect(page()).not.toContain('€0.00');
  expect(find('Request payout')).toBeUndefined();
  backend.onRead = () => null;
  await click('Try again');
  await eventually(() => expect(find('Request payout')).toBeDefined());
});

it.each([
  ['create:PayoutRequest', 'Request payout', false],
  ['update:PayoutRequest', 'Cancel request', true],
])('stays readable without %s', async (denied, action, waiting) => {
  if (waiting) addRequest();
  session('MEMBER', [denied]);
  await show();
  await eventually(() => expect(document.querySelector('[data-testid=payout-balance]')?.textContent).toBe('€25.00'));
  expect(find(action)).toBeUndefined();
});
