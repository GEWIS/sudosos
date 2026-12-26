// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type BasePaymentRequestResponse,
  type PermissionEntry,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createSudososI18n(authLocales, {
  en: { 'payment-requests': en },
  nl: { 'payment-requests': nl },
});

const UUID = '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f';

const PERMISSIONS: PermissionEntry[] = [
  ...(['get', 'create', 'update'] as const).map((action) => ({
    action,
    relation: 'all',
    resource: 'PaymentRequest',
    attributes: ['*'],
  })),
  { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'Balance', attributes: ['*'] },
];

function makeSession(permissions: PermissionEntry[]): AuthenticationResponse {
  const token = `${btoa('{"alg":"none"}')}.${btoa(
    JSON.stringify({
      user: { id: 42 },
      acceptedToS: 'ACCEPTED',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  )}.sig`;
  return {
    token,
    acceptedToS: 'ACCEPTED',
    user: { id: 42, firstName: 'Ada', lastName: 'Treasurer', type: 'MEMBER', active: true },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'SudoSOS - BAC PM',
        permissions: permissions.map((entry) => ({
          entity: entry.resource,
          actions: [
            {
              action: entry.action,
              relations: [{ relation: entry.relation, attributes: [...entry.attributes] }],
            },
          ],
        })),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

function request(patch: Partial<BasePaymentRequestResponse> = {}): BasePaymentRequestResponse {
  return {
    uuid: UUID,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
    for: { id: 7, firstName: 'Anna', lastName: 'Jansen', active: true, deleted: false },
    createdBy: { id: 42, firstName: 'Ada', lastName: 'Treasurer' },
    amount: { amount: 1840, currency: 'EUR', precision: 2 },
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    status: 'PENDING',
    ...patch,
  };
}

const ALUMNUS = {
  id: 7,
  firstName: 'Anna',
  lastName: 'Jansen',
  type: 'MEMBER',
  active: false,
  deleted: false,
  email: 'anna@example.com',
};

const ANNA = { ...ALUMNUS, active: true };

function page(records: unknown[]) {
  return { _pagination: { take: 20, skip: 0, count: records.length }, records };
}

type Handler = (url: URL, method: string, body: string) => Response | undefined;

const ADA = { ...ALUMNUS, id: 42, firstName: 'Ada', lastName: 'Treasurer', active: true };

let calls: { method: string; url: URL; body: string }[] = [];
let root: Root | null = null;
let client: ReturnType<typeof createSudososQueryClient>;
let container: HTMLDivElement;

function stubApi(handler: Handler) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      const body = await input.clone().text();
      calls.push({ method: input.method, url, body });
      const handled = handler(url, input.method, body);
      if (handled) return handled;
      if (url.pathname.endsWith('/users/7')) return Response.json(ALUMNUS);
      if (url.pathname.endsWith('/balances/7')) {
        return Response.json({ id: 7, amount: { amount: -4275, currency: 'EUR', precision: 2 } });
      }
      if (url.pathname.endsWith('/users')) return Response.json(page([ALUMNUS]));
      return Response.json({}, { status: 404 });
    }),
  );
}

async function render(path: string, permissions = PERMISSIONS) {
  const session = makeSession(permissions);
  setTokenInStorage(session.token);
  const rootRoute = createRootRoute({ component: Outlet });
  const routes = registerRoutes({
    authenticated: rootRoute,
  } as unknown as Parameters<typeof registerRoutes>[0]);
  const router = createRouter({
    routeTree: rootRoute.addChildren([...routes.authenticated]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient: (client = createSudososQueryClient()) },
  });
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={session} queryClient={client}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  return router;
}

function button(text: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
}

function filterBarButton(text: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find(
    (candidate) =>
      candidate.textContent?.trim() === text &&
      !candidate.closest('[data-testid="payment-requests-card"]'),
  );
}

function field(label: string): HTMLInputElement {
  const scope = document.body.querySelector('[role="dialog"]') ?? document.body;
  const match = [...scope.querySelectorAll('label')].find((candidate) => candidate.textContent === label);
  return document.getElementById(match!.htmlFor) as HTMLInputElement;
}

async function seen(text: string) {
  await vi.waitFor(() => expect(document.body.textContent).toContain(text));
}

async function click(text: string) {
  await vi.waitFor(() => expect(button(text)?.disabled).toBe(false));
  await act(async () => button(text)!.click());
}

async function tick() {
  await vi.waitFor(() => expect(checkbox().disabled).toBe(false));
  await act(async () => checkbox().click());
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function refetch() {
  await act(async () => {
    await client.invalidateQueries();
  });
}

async function pick(name: string) {
  await type(field('Beneficiary'), name);
  await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"] [role="option"]')).not.toBeNull());
  await act(async () => document.body.querySelector<HTMLElement>('[role="dialog"] [role="option"]')!.click());
}

async function pickAnna() {
  await click('New payment request');
  await pick('Anna');
}

function checkbox(): HTMLButtonElement {
  return document.body.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
}

function posts() {
  return calls.filter((call) => call.method === 'POST');
}

beforeEach(() => {
  calls = [];
  configureApiClient({ baseUrl: 'http://api.test' });
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

describe('payment requests list', () => {
  it('lists requests with an inactive badge', async () => {
    stubApi((url) => (url.pathname.endsWith('/payment-requests') ? Response.json(page([request()])) : undefined));
    await render('/payment-requests');
    await seen('Anna Jansen');
    await seen('Inactive');
    await seen('€18,40');
  });

  it('says payment links are not enabled when the route does not exist', async () => {
    stubApi(() => new Response('<pre>Cannot GET</pre>', { status: 404 }));
    await render('/payment-requests');
    await seen('Payment links are not enabled on this server');
    expect(button('New payment request')).toBeUndefined();
    expect(calls).toHaveLength(1);
  });

  it('asks for nothing without get:all access', async () => {
    stubApi(() => undefined);
    await render('/payment-requests', []);
    await seen('No access to payment requests');
    expect(calls).toHaveLength(0);
  });
});

describe('a failed refetch', () => {
  it('keeps the rows but says the list could not be refreshed', async () => {
    let fail = false;
    stubApi((url) => {
      if (!url.pathname.endsWith('/payment-requests')) return undefined;
      return fail ? Response.json({}, { status: 500 }) : Response.json(page([request()]));
    });
    await render('/payment-requests');
    await seen('€18,40');
    fail = true;
    await refetch();
    await seen('Could not refresh payment requests.');
    expect(document.body.textContent).toContain('€18,40');
    fail = false;
    await click('Try again');
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('Could not refresh'));
  });

  it('says so on the detail too', async () => {
    let fail = false;
    stubApi((url) => {
      if (!url.pathname.endsWith(UUID)) return undefined;
      return fail ? Response.json({}, { status: 500 }) : Response.json(request({ version: 3 }));
    });
    await render(`/payment-requests/${UUID}`);
    await seen('Version3');
    fail = true;
    await refetch();
    await seen('Could not refresh this payment request.');
    fail = false;
    await click('Try again');
    await vi.waitFor(() => expect(document.body.textContent).not.toContain('Could not refresh'));
  });

  it('keeps the checked box disabled until the list was fetched again', async () => {
    let fail = false;
    stubApi((url, method) => {
      if (method === 'POST') {
        fail = true;
        return Response.json({}, { status: 500 });
      }
      if (!url.pathname.endsWith('/payment-requests')) return undefined;
      return fail ? Response.json({}, { status: 500 }) : Response.json(page([]));
    });
    await render('/payment-requests');
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    await click('Create payment request');
    await seen('The payment request may have been created.');
    await seen('Choose "View the list". You can tick this once it has loaded.');
    expect(checkbox().disabled).toBe(true);
    fail = false;
    await refetch();
    await vi.waitFor(() => expect(checkbox().disabled).toBe(false));
  });

  it.each(['status=PENDING', 'page=2'])('does not take a list narrowed by %s as a checked list', async (query) => {
    stubApi((url, method) => {
      if (method === 'POST') return Response.json({}, { status: 500 });
      return url.pathname.endsWith('/payment-requests') ? Response.json(page([])) : undefined;
    });
    await render(`/payment-requests?${query}`);
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    await click('Create payment request');
    await seen('The payment request may have been created.');
    await refetch();
    expect(checkbox().disabled).toBe(true);
    await seen('Choose "View the list". You can tick this once it has loaded.');
    await click('View the list');
    await click('New payment request');
    await vi.waitFor(() => expect(checkbox().disabled).toBe(false));
  });
});

describe('changing the beneficiary', () => {
  const BRAM = { ...ANNA, id: 8, firstName: 'Bram', lastName: 'Bakker' };

  function stubTwo(bramCents: number) {
    stubApi((url) => {
      if (url.pathname.endsWith('/payment-requests')) return Response.json(page([]));
      if (url.pathname.endsWith('/users')) {
        return Response.json(page([url.searchParams.get('search') === 'Bram' ? BRAM : ANNA]));
      }
      if (url.pathname.endsWith('/balances/8')) {
        return Response.json({ id: 8, amount: { amount: bramCents, currency: 'EUR', precision: 2 } });
      }
      return undefined;
    });
  }

  async function editAnnaThenPickBram() {
    await render('/payment-requests');
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    await type(field('Amount (EUR)'), '40');
    await pick('Bram');
    await seen('Current balance');
  }

  it('never carries an edited amount over', async () => {
    stubTwo(300);
    await editAnnaThenPickBram();
    expect(field('Amount (EUR)').value).toBe('');
    expect(field('Description (optional)').value).toBe('');
  });

  it('fills the amount and description of the new debt', async () => {
    stubTwo(-1000);
    await editAnnaThenPickBram();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('10.00'));
    expect(field('Description (optional)').value).toBe('Debt payoff');
  });

  it('fills nothing when a description was already typed', async () => {
    stubTwo(-1000);
    await render('/payment-requests');
    await click('New payment request');
    await type(field('Description (optional)'), 'Drinks');
    await pick('Anna');
    await seen('Pay off debt (€42,75)');
    expect(field('Amount (EUR)').value).toBe('');
    expect(field('Description (optional)').value).toBe('Drinks');
  });

  it('says when the balance cannot be loaded and offers a retry', async () => {
    let fail = true;
    stubApi((url) => {
      if (url.pathname.endsWith('/payment-requests')) return Response.json(page([]));
      if (url.pathname.endsWith('/balances/7') && fail) return Response.json({}, { status: 500 });
      return undefined;
    });
    await render('/payment-requests');
    await pickAnna();
    await seen('Could not load the balance');
    fail = false;
    await click('Try again');
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
  });
});

describe('creating a payment request', () => {
  const list: Handler = (url, method) =>
    method === 'GET' && url.pathname.endsWith('/payment-requests') ? Response.json(page([])) : undefined;

  it('prefills the debt, sends cents and reports that no email went out', async () => {
    stubApi((url, method, body) =>
      method === 'POST' ? Response.json({ ...request(), emailSent: false }, { status: 201 }) : list(url, method, body),
    );
    await render('/payment-requests');
    await pickAnna();
    await seen('Pay off debt (€42,75)');
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    expect(field('Description (optional)').value).toBe('Debt payoff');
    await click('Create payment request');
    await seen('No email was sent');
    await seen(`${window.location.origin}/pay/${UUID}`);
    expect(JSON.parse(posts()[0]!.body)).toMatchObject({
      forId: 7,
      amount: { amount: 4275, currency: 'EUR', precision: 2 },
      description: 'Debt payoff',
    });
  });

  it('sends nothing for invalid input', async () => {
    stubApi((url, method, body) =>
      url.pathname.endsWith('/users') ? Response.json(page([ANNA])) : list(url, method, body),
    );
    await render('/payment-requests');
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    await type(field('Amount (EUR)'), '1.234');
    await type(field('Expires at'), '2020-01-01T10:00');
    await click('Create payment request');
    await seen('at most two decimals');
    await seen('The expiry must be in the future.');
    expect(posts()).toHaveLength(0);
  });

  it('does not resubmit after an unknown outcome until the list was checked', async () => {
    stubApi((url, method, body) => (method === 'POST' ? Response.json({}, { status: 500 }) : list(url, method, body)));
    await render('/payment-requests');
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    await click('Create payment request');
    await seen('The payment request may have been created.');
    expect(button('Create payment request')!.disabled).toBe(true);
    await click('Cancel');
    await click('New payment request');
    await seen('The payment request may have been created.');
    expect(field('Amount (EUR)').value).toBe('42.75');
    expect(button('Create payment request')!.disabled).toBe(true);
    await tick();
    await click('Create payment request');
    await vi.waitFor(() => expect(posts()).toHaveLength(2));
  });
});

describe('an inactive beneficiary', () => {
  const EXACT_DEBT = 'so the link can only be for its exact debt.';
  let balanceCents: number;
  let refuse: () => void;

  beforeEach(() => {
    balanceCents = -4275;
    refuse = () => undefined;
  });

  function stubInactive() {
    stubApi((url, method) => {
      if (method === 'POST') {
        refuse();
        return Response.json({ code: 'USER_INACTIVE', message: 'Refused.' }, { status: 409 });
      }
      if (url.pathname.endsWith('/payment-requests')) return Response.json(page([]));
      if (url.pathname.endsWith('/balances/7')) {
        return Response.json({
          id: 7,
          amount: { amount: balanceCents, currency: 'EUR', precision: 2 },
        });
      }
      return undefined;
    });
  }

  it('gets the exact debt as a fixed amount, also after a description was typed', async () => {
    stubInactive();
    await render('/payment-requests');
    await click('New payment request');
    await type(field('Amount (EUR)'), '10');
    await type(field('Description (optional)'), 'Drinks');
    await pick('Anna');
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    expect(field('Amount (EUR)').readOnly).toBe(true);
    expect(field('Description (optional)').value).toBe('Drinks');
    await seen(EXACT_DEBT);
  });

  it('cannot get a link without debt', async () => {
    balanceCents = 300;
    stubInactive();
    await render('/payment-requests');
    await pickAnna();
    await seen('This account is inactive and has no debt, so it cannot get a payment link.');
    expect(document.body.textContent).not.toContain(EXACT_DEBT);
    expect(button('Create payment request')!.disabled).toBe(true);
  });

  it('leaves the amount open when the balance may not be read', async () => {
    stubInactive();
    await render(
      '/payment-requests',
      PERMISSIONS.filter((entry) => entry.resource !== 'Balance'),
    );
    await pickAnna();
    await seen(EXACT_DEBT);
    expect(field('Amount (EUR)').readOnly).toBe(false);
    await type(field('Amount (EUR)'), '10');
    await click('Create payment request');
    await seen('not while another payment is open or a payout request waits.');
    expect(calls.some((call) => call.url.pathname.includes('/balances/'))).toBe(false);
  });

  it('gets the new debt after a link for the old one was refused', async () => {
    refuse = () => {
      balanceCents = -5275;
    };
    stubInactive();
    await render('/payment-requests');
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
    await click('Create payment request');
    await seen('This account is inactive. A link can only be for its exact debt');
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('52.75'));
    expect(field('Description (optional)').value).toBe('Debt payoff');
  });
});

describe('payment request detail', () => {
  function detail(current: () => BasePaymentRequestResponse, post: () => Response): Handler {
    return (url, method) => {
      if (method === 'POST') return post();
      return url.pathname.endsWith(UUID) ? Response.json(current()) : undefined;
    };
  }

  it('marks paid with a trimmed reason and names who did it', async () => {
    let current = request();
    stubApi(
      detail(
        () => current,
        () => {
          current = request({
            status: 'PAID',
            paidAt: '2026-03-12T10:00:00.000Z',
            fulfilledBy: { id: 42, firstName: 'Ada', lastName: 'Treasurer' },
          });
          return Response.json(current);
        },
      ),
    );
    await render(`/payment-requests/${UUID}`);
    await click('Mark paid');
    await seen('adds €18,40 to the balance of Anna Jansen');
    await seen('Enter a reason.');
    expect(button('Mark €18,40 paid')!.disabled).toBe(true);
    await type(field('Reason'), 'x'.repeat(176));
    await seen('176 / 175 characters');
    expect(button('Mark €18,40 paid')!.disabled).toBe(true);
    await type(field('Reason'), ' Bank transfer ');
    await click('Mark €18,40 paid');
    await seen('Marked paid by Ada Treasurer');
    expect(JSON.parse(posts()[0]!.body)).toEqual({ reason: 'Bank transfer' });
    expect(button('Cancel request')).toBeUndefined();
    expect(document.body.textContent).not.toContain('/pay/');
  });

  it('refreshes and explains when a cancel arrives too late', async () => {
    let current = request();
    stubApi(
      detail(
        () => current,
        () => {
          current = request({ status: 'PAID', paidAt: '2026-03-12T10:00:00.000Z' });
          return Response.json({ code: 'INVALID_STATE_TRANSITION', message: 'no' }, { status: 409 });
        },
      ),
    );
    await render(`/payment-requests/${UUID}`);
    await click('Cancel request');
    await click('Confirm cancellation');
    await seen('This request is no longer pending.');
    await seen('Paid online');
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps the dialog open while a payment is processing', async () => {
    stubApi(
      detail(
        () => request(),
        () => Response.json({ code: 'PAYMENT_IN_PROGRESS', message: 'no' }, { status: 409 }),
      ),
    );
    await render(`/payment-requests/${UUID}`);
    await click('Cancel request');
    await click('Confirm cancellation');
    await seen('A payment is being processed. Try again in a few minutes.');
    expect(button('Confirm cancellation')!.disabled).toBe(false);
  });

  it('requires a check before repeating a mark-paid with an unknown outcome', async () => {
    stubApi(
      detail(
        () => request(),
        () => Response.json({}, { status: 500 }),
      ),
    );
    await render(`/payment-requests/${UUID}`);
    await click('Mark paid');
    await type(field('Reason'), 'Bank');
    await click('Mark €18,40 paid');
    await seen('The request may have been marked paid.');
    expect(button('Mark €18,40 paid')!.disabled).toBe(true);
    await click('Check the request');
    await click('Cancel request');
    expect(button('Confirm cancellation')!.disabled).toBe(true);
    await tick();
    expect(button('Confirm cancellation')!.disabled).toBe(false);
  });

  it('says payment links are not enabled when the route does not exist', async () => {
    stubApi(() => new Response('<pre>Cannot GET</pre>', { status: 404 }));
    await render(`/payment-requests/${UUID}`);
    await seen('Payment links are not enabled on this server');
  });

  it('shows not found for an unknown request', async () => {
    stubApi(() => Response.json({ code: 'PAYMENT_REQUEST_NOT_FOUND', message: 'no' }, { status: 404 }));
    await render(`/payment-requests/${UUID}`);
    await seen('Payment request not found');
  });
});

function listCalls() {
  return calls.filter((call) => call.method === 'GET' && call.url.pathname.endsWith('/payment-requests'));
}

function lastQuery(name: string) {
  return listCalls().at(-1)!.url.searchParams.get(name);
}

async function blur(input: HTMLInputElement) {
  await act(async () => {
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

async function pickOption() {
  await vi.waitFor(() => expect(document.body.querySelector('[role="option"]')).not.toBeNull());
  await act(async () => document.body.querySelector<HTMLElement>('[role="option"]')!.click());
}

const stubList = (records: unknown[] = [request()], handler?: Handler) =>
  stubApi((url, method, body) => {
    const handled = handler?.(url, method, body);
    if (handled) return handled;
    return url.pathname.endsWith('/payment-requests') ? Response.json(page(records)) : undefined;
  });

async function press(input: Element, key: string) {
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

function gone(text: string) {
  return vi.waitFor(() => expect(document.body.textContent).not.toContain(text));
}

function dialog() {
  return document.body.querySelector('[role="dialog"]');
}

describe('list filters', () => {
  const listed =
    (records: BasePaymentRequestResponse[], count = records.length): Handler =>
    (url) =>
      url.pathname.endsWith('/payment-requests')
        ? Response.json({ _pagination: { take: 20, skip: 0, count }, records })
        : undefined;

  it('filters on status, beneficiary, creator and days, and clears them again', async () => {
    stubApi(listed([]));
    await render('/payment-requests');
    await seen('No payment requests yet.');
    await click('Pending');
    await seen('No payment requests match the current filters.');
    expect(lastQuery('status')).toBe('PENDING');
    await click('Pending');
    await vi.waitFor(() => expect(button('Pending')!.getAttribute('aria-pressed')).toBe('false'));
    await type(field('Beneficiary'), 'Anna');
    await pickOption();
    await vi.waitFor(() => expect(lastQuery('forId')).toBe('7'));
    await type(field('Creator'), 'Anna');
    await pickOption();
    await vi.waitFor(() => expect(lastQuery('createdById')).toBe('7'));
    await type(field('Created from'), '2026-03-01');
    await blur(field('Created from'));
    await type(field('Created till'), '2026-03-31');
    await vi.waitFor(() => expect(lastQuery('tillDate')).not.toBeNull());
    expect(lastQuery('fromDate')).toBe(new Date(2026, 2, 1).toISOString());
    await type(field('Created till'), '');
    await vi.waitFor(() => expect(lastQuery('tillDate')).toBeNull());
    await vi.waitFor(() => expect(filterBarButton('Clear filters')?.disabled).toBe(false));
    await act(async () => filterBarButton('Clear filters')!.click());
    await vi.waitFor(() => expect(filterBarButton('Clear filters')!.disabled).toBe(true));
    expect(field('Beneficiary').value).toBe('');
    expect(field('Created from').value).toBe('');
  });

  it('does not commit an unfinished day and puts the old one back', async () => {
    stubApi(listed([]));
    await render('/payment-requests?from=2026-03-01');
    await vi.waitFor(() => expect(listCalls()).not.toHaveLength(0));
    await type(field('Created from'), '0002-03-01');
    await blur(field('Created from'));
    expect(field('Created from').value).toBe('01/03/2026');
    expect(lastQuery('fromDate')).toBe(new Date(2026, 2, 1).toISOString());
  });

  it('names a linked beneficiary and shows the number of an unknown one', async () => {
    stubApi(listed([]));
    await render('/payment-requests?forId=7&createdById=99');
    await vi.waitFor(() => expect(field('Beneficiary').value).toBe('Anna Jansen'));
    expect(field('Creator').value).toBe('#99');
    await type(field('Beneficiary'), '');
    await vi.waitFor(() => expect(lastQuery('forId')).toBeNull());
  });

  it('says when the user search fails and offers a retry', async () => {
    let fail = true;
    stubApi((url, method, body) => {
      if (url.pathname.endsWith('/users') && fail) return Response.json({}, { status: 500 });
      return listed([])(url, method, body);
    });
    await render('/payment-requests');
    await type(field('Beneficiary'), 'Anna');
    await act(async () => field('Beneficiary').click());
    await seen('Could not search users.');
    fail = false;
    await click('Try again');
    await vi.waitFor(() => expect(document.body.querySelector('[role="option"]')).not.toBeNull());
  });

  it('pages through the list and opens a request from its row', async () => {
    stubApi(listed([request()], 45));
    await render('/payment-requests');
    await seen('Page 1 of 3 (45 total)');
    await click('Next');
    await vi.waitFor(() => expect(lastQuery('skip')).toBe('20'));
    await seen('Page 2 of 3');
    await vi.waitFor(() => expect(document.body.querySelector('tbody tr')).not.toBeNull());
    await act(async () => document.body.querySelector<HTMLElement>('tbody tr')!.click());
    await vi.waitFor(() => expect(calls.some((call) => call.url.pathname.endsWith(UUID))).toBe(true));
  });

  it('jumps back to the last page when the requested one is past the end', async () => {
    stubApi((url) => {
      if (!url.pathname.endsWith('/payment-requests')) return undefined;
      const records = url.searchParams.get('skip') === '0' ? [request()] : [];
      return Response.json({ _pagination: { take: 20, skip: 0, count: 1 }, records });
    });
    await render('/payment-requests?page=4');
    await seen('Page 1 of 1');
  });

  it.each([
    [403, 'No access to payment requests'],
    [503, 'maintenance'],
    [500, 'Could not load payment requests.'],
  ])('explains a list that fails with %i', async (status, text) => {
    stubApi(() => Response.json({}, { status }));
    await render('/payment-requests');
    await vi.waitFor(() => expect(document.body.textContent!.toLowerCase()).toContain(text.toLowerCase()));
  });

  it('asks the server for the chosen status and days, and clears them again', async () => {
    stubList();
    const router = await render('/payment-requests');
    await seen('€18,40');
    await click('Paid');
    await vi.waitFor(() => expect(lastQuery('status')).toBe('PAID'));
    await click('Paid');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({}));
    await type(field('Created from'), '2026-03-01');
    await type(field('Created till'), '2026-03-31');
    await vi.waitFor(() =>
      expect(router.state.location.search).toEqual({ from: '2026-03-01', till: '2026-03-31' }),
    );
    await vi.waitFor(() => expect(lastQuery('tillDate')).not.toBeNull());
    await click('Clear filters');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(field('Created from').value).toBe('');
  });

  it('drops a day that is not a real date when the field is left', async () => {
    stubList();
    const router = await render('/payment-requests?from=2026-03-01');
    await seen('€18,40');
    await type(field('Created from'), '1800-01-01');
    expect(router.state.location.search).toEqual({ from: '2026-03-01' });
    await blur(field('Created from'));
    expect(field('Created from').value).toBe('01/03/2026');
    await type(field('Created from'), '');
    await blur(field('Created from'));
    await vi.waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it.each([
    ['Beneficiary', 'forId'],
    ['Creator', 'createdById'],
  ])('filters on the %s that was searched and can be removed again', async (label, key) => {
    stubList();
    const router = await render('/payment-requests');
    await seen('€18,40');
    await type(field(label), 'Anna');
    await pickOption();
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ [key]: '7' }));
    await vi.waitFor(() => expect(field(label).value).toBe('Anna Jansen'));
    await press(field(label), 'Escape');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(field(label).value).toBe('');
  });

  it('leaves out user filters, badges and creating without access to users', async () => {
    stubList();
    await render(
      '/payment-requests',
      PERMISSIONS.filter((entry) => entry.resource !== 'User'),
    );
    await seen('€18,40');
    expect(document.body.textContent).not.toContain('Creator...');
    expect(document.body.querySelector('[role="combobox"][placeholder^="Search"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Inactive');
    expect(button('New payment request')).toBeUndefined();
  });
});

describe('a settled, expired or unreadable request', () => {
  const shows =
    (patch: Partial<BasePaymentRequestResponse>, account: object = ALUMNUS): Handler =>
    (url) => {
      if (url.pathname.endsWith(UUID)) return Response.json(request(patch));
      if (url.pathname.endsWith('/users/7')) return Response.json(account);
      return undefined;
    };

  it('names who cancelled it', async () => {
    stubApi(
      shows({
        status: 'CANCELLED',
        cancelledAt: '2026-03-02T10:00:00.000Z',
        cancelledBy: ADA,
        description: 'Borrel',
      }),
    );
    await render(`/payment-requests/${UUID}`);
    await seen('Cancelled by Ada Treasurer');
    await seen('Borrel');
    expect(button('Mark paid')).toBeUndefined();
  });

  it('still says it was cancelled without a name', async () => {
    stubApi(shows({ status: 'CANCELLED', cancelledAt: '2026-03-02T10:00:00.000Z' }));
    await render(`/payment-requests/${UUID}`);
    await seen('No description');
    expect(document.body.textContent).not.toContain('Cancelled by');
    expect(button('Mark paid')).toBeUndefined();
  });

  it('explains how to record a late payment on an expired request', async () => {
    stubApi(shows({ expiresAt: '2026-01-01T00:00:00.000Z' }));
    await render(`/payment-requests/${UUID}`);
    await seen('To record a late bank transfer');
    expect(button('Mark paid')).toBeUndefined();
    expect(button('Cancel request')).toBeUndefined();
  });

  it('does not offer mark paid for a deleted account', async () => {
    stubApi(shows({}, { ...ALUMNUS, deleted: true }));
    await render(`/payment-requests/${UUID}`);
    await seen('This account is deleted');
    await seen('Deleted');
    expect(button('Mark paid')).toBeUndefined();
    expect(button('Cancel request')).toBeDefined();
  });

  it('holds mark paid back until the account could be checked', async () => {
    let fail = true;
    stubApi((url, method, body) => {
      if (url.pathname.endsWith('/users/7') && fail) return Response.json({}, { status: 500 });
      return shows({})(url, method, body);
    });
    await render(`/payment-requests/${UUID}`);
    await seen('Could not check the beneficiary account');
    expect(button('Mark paid')).toBeUndefined();
    fail = false;
    await click('Try again');
    await vi.waitFor(() => expect(button('Mark paid')).toBeDefined());
  });

  it('offers mark paid to a session that may not read users', async () => {
    stubApi(shows({}));
    await render(
      `/payment-requests/${UUID}`,
      PERMISSIONS.filter((entry) => entry.resource !== 'User'),
    );
    await vi.waitFor(() => expect(button('Mark paid')).toBeDefined());
    expect(calls.some((call) => call.url.pathname.endsWith('/users/7'))).toBe(false);
  });

  it.each([
    [403, 'No access to payment requests'],
    [503, 'maintenance'],
  ])('explains a request that fails with %i', async (status, text) => {
    stubApi(() => Response.json({}, { status }));
    await render(`/payment-requests/${UUID}`);
    await vi.waitFor(() => expect(document.body.textContent!.toLowerCase()).toContain(text.toLowerCase()));
  });

  it('offers a retry when the request cannot be loaded', async () => {
    let fail = true;
    stubApi((url, method, body) => (fail ? Response.json({}, { status: 500 }) : shows({})(url, method, body)));
    await render(`/payment-requests/${UUID}`);
    await seen('Could not load this payment request.');
    fail = false;
    await click('Try again');
    await seen('Anna Jansen');
  });

  it('asks for nothing without get:all access', async () => {
    stubApi(() => undefined);
    await render(`/payment-requests/${UUID}`, []);
    await seen('No access to payment requests');
    expect(calls).toHaveLength(0);
  });

  it('says a request paid online has no actions', async () => {
    stubApi(shows({ status: 'PAID', paidAt: '2026-03-12T10:00:00.000Z' }));
    await render(`/payment-requests/${UUID}`);
    await seen('Paid online');
    expect(button('Mark paid')).toBeUndefined();
  });

  it('offers no actions without update access', async () => {
    stubApi(shows({ description: 'Borrel' }));
    await render(
      `/payment-requests/${UUID}`,
      PERMISSIONS.filter((entry) => entry.action !== 'update'),
    );
    await seen('Borrel');
    expect(button('Cancel request')).toBeUndefined();
  });

  it('copies the payment link', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
    stubApi(shows({}));
    await render(`/payment-requests/${UUID}`);
    await click('Copy');
    await seen('Copied');
  });

  it('warns when the payment link could not be copied', async () => {
    stubApi(shows({}));
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await render(`/payment-requests/${UUID}`);
    await seen('€18,40');
    const copy = () =>
      document.body.querySelector<HTMLButtonElement>('[aria-label="Copy payment link"]')!;
    await act(async () => copy().click());
    await seen('Could not copy the link.');
    await act(async () => copy().click());
    await gone('Could not copy the link.');
  });
});

describe('the create dialog', () => {
  const list: Handler = (url, method) =>
    method === 'GET' && url.pathname.endsWith('/payment-requests') ? Response.json(page([])) : undefined;

  const created =
    (post: () => Response | Promise<Response>, handler?: Handler): Handler =>
    (url, method, body) => {
      const handled = handler?.(url, method, body);
      if (handled) return handled;
      if (method === 'POST') return post() as Response;
      return url.pathname.endsWith('/payment-requests') ? Response.json(page([])) : undefined;
    };

  async function fill() {
    await render('/payment-requests');
    await pickAnna();
    await vi.waitFor(() => expect(field('Amount (EUR)').value).toBe('42.75'));
  }

  it('names the recipient of the email and closes on done', async () => {
    stubApi((url, method, body) =>
      method === 'POST' ? Response.json({ ...request(), emailSent: true }, { status: 201 }) : list(url, method, body),
    );
    await fill();
    await click('7 days');
    await type(field('Description (optional)'), '  ');
    await click('Create payment request');
    await seen('The link was emailed to anna@example.com.');
    expect(JSON.parse(posts()[0]!.body).description).toBeUndefined();
    await click('Done');
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')).toBeNull());
  });

  it.each([
    [400, { errors: ['Amount is too high.'] }, 'Amount is too high.'],
    [403, {}, 'You do not have permission to perform this action.'],
    [409, {}, 'Something went wrong. Try again.'],
    [503, {}, 'maintenance'],
  ])('explains a create refused with %i', async (status, payload, text) => {
    stubApi((url, method, body) => (method === 'POST' ? Response.json(payload, { status }) : list(url, method, body)));
    await fill();
    await click('Create payment request');
    await vi.waitFor(() => expect(document.body.textContent!.toLowerCase()).toContain(text.toLowerCase()));
  });

  it('asks for a beneficiary and drops the prefill when the name is retyped', async () => {
    stubApi(list);
    await fill();
    await type(field('Beneficiary'), 'Ann');
    expect(field('Amount (EUR)').value).toBe('');
    expect(field('Description (optional)').value).toBe('');
    expect(document.body.textContent).not.toContain('Current balance');
    await click('Create payment request');
    await seen('Select a beneficiary.');
    expect(posts()).toHaveLength(0);
  });

  it('names the beneficiary as recipient when they have no email address', async () => {
    stubApi(
      created(
        () => Response.json({ ...request(), emailSent: true }, { status: 201 }),
        (url) => (url.pathname.endsWith('/users') ? Response.json(page([{ ...ALUMNUS, email: '' }])) : undefined),
      ),
    );
    await fill();
    await click('Create payment request');
    await seen('The link was emailed to Anna Jansen.');
    await click('Done');
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it('asks for a beneficiary, an expiry and a short description', async () => {
    stubApi(created(() => Response.json({}, { status: 500 })));
    await render('/payment-requests');
    await click('New payment request');
    await type(field('Expires at'), '');
    await type(field('Description (optional)'), 'x'.repeat(256));
    await click('Create payment request');
    await seen('Select a beneficiary.');
    await seen('Enter an expiry date and time.');
    await seen('255 characters or fewer');
    await click('14 days');
    await gone('Enter an expiry date and time.');
    expect(field('Expires at').value).toMatch(/\d{4} 23:59$/);
    expect(posts()).toHaveLength(0);
  });

  it('cannot be closed or sent twice while sending', async () => {
    let finish!: (response: Response) => void;
    stubApi(created(() => new Promise<Response>((resolve) => (finish = resolve))));
    await fill();
    await click('Create payment request');
    await seen('Creating...');
    expect(button('Cancel')!.disabled).toBe(true);
    await press(document.activeElement ?? document.body, 'Escape');
    await act(async () =>
      document.body
        .querySelector('[role="dialog"] form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    expect(dialog()).not.toBeNull();
    expect(posts()).toHaveLength(1);
    await act(async () => finish(Response.json(request(), { status: 201 })));
    await seen('Payment request created');
  });

  it('shows the reason the server gives', async () => {
    stubApi(
      created(() =>
        Response.json({ code: 'INVALID_BENEFICIARY', message: 'Not allowed.' }, { status: 400 }),
      ),
    );
    await fill();
    await click('Create payment request');
    await seen('Not allowed.');
    expect(button('Create payment request')!.disabled).toBe(false);
  });

  it('does not offer deleted users and blocks ineligible ones', async () => {
    stubApi(
      created(
        () => Response.json({}, { status: 500 }),
        (url) =>
          url.pathname.endsWith('/users')
            ? Response.json(
                page([
                  { ...ADA, type: 'ORGAN' },
                  { ...ALUMNUS, deleted: true },
                ]),
              )
            : undefined,
      ),
    );
    await render('/payment-requests');
    await click('New payment request');
    await type(field('Beneficiary'), 'a');
    await seen('Cannot receive payment links');
    expect(document.body.querySelectorAll('[role="dialog"] [role="option"]')).toHaveLength(1);
  });

  it('retries a failed user search', async () => {
    let fail = true;
    stubApi(
      created(
        () => Response.json({}, { status: 500 }),
        (url) =>
          url.pathname.endsWith('/users') && fail ? Response.json({}, { status: 500 }) : undefined,
      ),
    );
    await render('/payment-requests');
    await click('New payment request');
    await type(field('Beneficiary'), 'Anna');
    await seen('Could not search users.');
    fail = false;
    await click('Try again');
    await vi.waitFor(() =>
      expect(document.body.querySelector('[role="dialog"] [role="option"]')).not.toBeNull(),
    );
  });

  it('does not ask for a balance without access to balances', async () => {
    stubApi(created(() => Response.json({}, { status: 500 })));
    await render(
      '/payment-requests',
      PERMISSIONS.filter((entry) => entry.resource !== 'Balance'),
    );
    await pickAnna();
    await seen('Inactive');
    expect(calls.some((call) => call.url.pathname.includes('/balances/'))).toBe(false);
    expect(field('Amount (EUR)').value).toBe('');
  });
});

describe('list pages and rows', () => {
  const many = (url: URL) =>
    url.pathname.endsWith('/payment-requests')
      ? Response.json({
          _pagination: { take: 20, skip: 0, count: 45 },
          records: Number(url.searchParams.get('skip')) >= 45 ? [] : [request()],
        })
      : undefined;

  it('moves through the pages', async () => {
    stubApi(many);
    const router = await render('/payment-requests');
    await seen('Page 1 of 3 (45 total)');
    await act(async () =>
      document.body.querySelector<HTMLButtonElement>('[aria-label="Go to page 2"]')!.click(),
    );
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ page: '2' }));
    expect(lastQuery('skip')).toBe('20');
  });

  it('goes to the last page when the asked page is past the end', async () => {
    stubApi(many);
    const router = await render('/payment-requests?page=9');
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ page: '3' }));
    await seen('Page 3 of 3');
  });

  it.each([
    ['the row', 'tbody tr'],
    ['the name', 'tbody a'],
  ])('opens a request from %s', async (_, selector) => {
    stubList([request()], (url) =>
      url.pathname.endsWith(UUID) ? Response.json(request()) : undefined,
    );
    const router = await render('/payment-requests');
    await seen('€18,40');
    await act(async () => document.body.querySelector<HTMLElement>(selector)!.click());
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe(`/payment-requests/${UUID}`),
    );
  });

  it('fetches again after a failed first load', async () => {
    let fail = true;
    stubList([request()], () => (fail ? Response.json({}, { status: 500 }) : undefined));
    await render('/payment-requests');
    await seen('Could not load payment requests.');
    fail = false;
    await click('Try again');
    await seen('€18,40');
  });

  it('writes amounts the Dutch way', async () => {
    stubList([], (url) => (url.pathname.endsWith(UUID) ? Response.json(request()) : undefined));
    await act(async () => void (await i18n.changeLanguage('nl')));
    try {
      await render(`/payment-requests/${UUID}`);
      await vi.waitFor(() => expect(document.body.textContent).toMatch(/€\s18,40/));
    } finally {
      await act(async () => void (await i18n.changeLanguage('en')));
    }
  });
});

describe('payment request navigation', () => {
  it('is offered only with get:all access', () => {
    const [item] = navItems;
    expect(item!.isAllowed!({ can: () => true } as never)).toBe(true);
    expect(item!.isAllowed!({ can: () => false } as never)).toBe(false);
  });

  it('fetches a request when its link is preloaded', async () => {
    stubList([], (url) => (url.pathname.endsWith(UUID) ? Response.json(request()) : undefined));
    const router = await render('/payment-requests');
    await seen('No payment requests yet.');
    await act(async () => {
      await router.preloadRoute({ to: '/payment-requests/$uuid', params: { uuid: UUID } } as never);
    });
    await vi.waitFor(() =>
      expect(calls.some((call) => call.url.pathname.endsWith(UUID))).toBe(true),
    );
  });
});

describe('detail actions', () => {
  const answering =
    (post: () => Response | Promise<Response>, current = () => request()): Handler =>
    (url, method) => {
      if (method === 'POST') return post() as Response;
      return url.pathname.endsWith(UUID) ? Response.json(current()) : undefined;
    };

  async function cancelWith(post: () => Response | Promise<Response>) {
    stubApi(answering(post));
    await render(`/payment-requests/${UUID}`);
    await click('Cancel request');
    await click('Confirm cancellation');
  }

  it('closes the dialog after cancelling', async () => {
    await cancelWith(() => Response.json(request({ status: 'CANCELLED' })));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(posts()[0]!.url.pathname).toContain('/cancel');
  });

  it.each([
    [403, {}, 'You do not have permission to perform this action.'],
    [400, { errors: ['Reason is odd.'] }, 'Reason is odd.'],
    [400, {}, 'Something went wrong. Try again.'],
  ])('keeps the dialog open with the reason of a %i', async (status, payload, text) => {
    await cancelWith(() => Response.json(payload, { status }));
    await seen(text);
    expect(dialog()).not.toBeNull();
    await click('Keep request');
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(document.body.textContent).not.toContain(text);
  });

  it('reports maintenance', async () => {
    await cancelWith(() => Response.json({}, { status: 503 }));
    await vi.waitFor(() => expect(dialog()!.textContent!.toLowerCase()).toContain('maintenance'));
  });

  it('closes the dialog when the request no longer exists', async () => {
    await cancelWith(() =>
      Response.json({ code: 'PAYMENT_REQUEST_NOT_FOUND', message: 'Gone.' }, { status: 404 }),
    );
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it('cannot be dismissed while the action is being sent', async () => {
    let finish!: (response: Response) => void;
    await cancelWith(() => new Promise<Response>((resolve) => (finish = resolve)));
    await seen('Working...');
    await press(document.activeElement ?? document.body, 'Escape');
    expect(dialog()).not.toBeNull();
    await act(async () => finish(Response.json(request({ status: 'CANCELLED' }))));
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });

  it('says what the request became when it settled after an unknown outcome', async () => {
    let current = request();
    stubApi(
      answering(
        () => Response.json({}, { status: 500 }),
        () => current,
      ),
    );
    await render(`/payment-requests/${UUID}`);
    await click('Cancel request');
    await click('Confirm cancellation');
    await seen('The request may have been cancelled.');
    current = request({ status: 'CANCELLED' });
    await refetch();
    await gone('Payment link');
    expect(dialog()!.textContent).toContain('The request is now Cancelled.');
    expect(button('Confirm cancellation')!.disabled).toBe(true);
  });
});
