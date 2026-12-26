// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type PermissionEntry,
  type ReportResponse,
  type SellerPayoutResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSellerPayoutPdf } from '../hooks/useSellerPayoutPdf';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createSudososI18n(authLocales, {
  en: { 'seller-settlements': en },
  nl: { 'seller-settlements': nl },
});

function makeToken(userId: number): string {
  return `${btoa('{"alg":"none"}')}.${btoa(
    JSON.stringify({
      user: { id: userId },
      acceptedToS: 'ACCEPTED',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  )}.sig`;
}

function makeSession(
  userId: number,
  permissions: PermissionEntry[],
  organs: Array<{ id: number; firstName: string; deleted?: boolean }> = [],
): AuthenticationResponse {
  return {
    token: makeToken(userId),
    acceptedToS: 'ACCEPTED',
    user: {
      id: userId,
      firstName: 'Eva',
      lastName: 'Treasurer',
      type: 'MEMBER',
      active: true,
      deleted: false,
      ofAge: true,
      canGoIntoDebt: false,
      tosRequired: true,
      extensiveDataProcessing: false,
    },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'SudoSOS - BAC PM',
        systemDefault: false,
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
    organs,
  } as unknown as AuthenticationResponse;
}

const FULL_PERMS: PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
  { action: 'create', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
  { action: 'update', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
  { action: 'delete', relation: 'all', resource: 'SellerPayout', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'User', attributes: ['id', 'firstName', 'lastName'] },
  { action: 'get', relation: 'all', resource: 'Balance', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'Transaction', attributes: ['*'] },
];

const SAMPLE_PAYOUT: SellerPayoutResponse = {
  id: 12,
  createdAt: '2026-06-01T08:00:00.000Z',
  updatedAt: '2026-06-01T08:00:00.000Z',
  requestedBy: { id: 10, firstName: 'BAC', lastName: '' },
  amount: { amount: 10000, currency: 'EUR', precision: 2 },
  startDate: '2026-04-30T22:00:00.000Z',
  endDate: '2026-05-31T22:00:00.000Z',
  reference: 'Payout May 2026',
  reversedAt: null,
};

const SAMPLE_REPORT: ReportResponse = {
  forId: 10,
  fromDate: '2026-04-30T22:00:00.000Z',
  tillDate: '2026-05-31T22:00:00.000Z',
  totalExclVat: { amount: 9500, currency: 'EUR', precision: 2 },
  totalInclVat: { amount: 11250, currency: 'EUR', precision: 2 },
  transactionCount: 15,
  data: {
    products: [
      {
        count: 10,
        product: { id: 1, revision: 1, name: 'Beer' } as never,
        totalExclVat: { amount: 9500, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 11250, currency: 'EUR', precision: 2 },
      },
    ],
    vat: [
      {
        vat: { id: 1, name: 'High', percentage: 21, hidden: false, deleted: false },
        totalExclVat: { amount: 9500, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 11250, currency: 'EUR', precision: 2 },
      },
    ],
    categories: [],
    pos: [],
    containers: [],
  },
};

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  desc?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findButton(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
}

function activateRadixTab(root: ParentNode, text: string) {
  const tab = Array.from(root.querySelectorAll('[role="tab"]')).find((el) =>
    el.textContent?.includes(text),
  ) as HTMLElement | undefined;
  if (!tab) throw new Error(`Tab not found: ${text}`);
  tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  tab.click();
}

let activeRoot: Root | null = null;
let activeContainer: HTMLDivElement | null = null;

async function unmountActive() {
  if (activeRoot) {
    const root = activeRoot;
    activeRoot = null;
    await act(async () => {
      root.unmount();
    });
  }
  if (activeContainer) {
    activeContainer.remove();
    activeContainer = null;
  }
}

async function mountRouted(initialEntry: string, session: AuthenticationResponse) {
  await unmountActive();
  setTokenInStorage(session.token);
  const rootRoute = createRootRoute({ component: Outlet });
  const feature = registerRoutes({
    authenticated: rootRoute as unknown as Parameters<typeof registerRoutes>[0]['authenticated'],
  } as Parameters<typeof registerRoutes>[0]);
  const router = createRouter({
    routeTree: rootRoute.addChildren([...feature.authenticated]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
  const queryClient = createSudososQueryClient();
  const container = document.createElement('div');
  document.body.appendChild(container);
  activeContainer = container;
  activeRoot = createRoot(container);
  await act(async () => {
    activeRoot!.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={session} queryClient={queryClient}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  return { container, queryClient, router };
}

function PdfHookHarness() {
  const pdf = useSellerPayoutPdf();
  return (
    <div>
      <button onClick={() => void pdf.downloadCurrent(12)} type="button">
        Current
      </button>
      <button onClick={() => void pdf.downloadVersion(12, 2)} type="button">
        Older
      </button>
      {pdf.error ? <span data-testid="pdf-err">{pdf.error}</span> : null}
    </div>
  );
}

describe('SellerSettlements views and components', () => {
  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test/v1' });
  });

  afterEach(async () => {
    await unmountActive();
    clearTokenInStorage();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('navItems evaluates canOpenSellerSettlements cleanly', () => {
    expect(navItems[0]!.isAllowed({ can: () => true } as never)).toBe(true);
    expect(navItems[0]!.isAllowed({ can: () => false } as never)).toBe(false);
  });

  it('renders directory with filters, ready tab, organ-scoped Seller mode, and no-access state', async () => {
    let failFirst = true;
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = requestUrl(input);
        requestedUrls.push(url);
        if (url.includes('/seller-payouts')) {
          if (failFirst) {
            failFirst = false;
            return Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
          }
          return Response.json({
            records: [SAMPLE_PAYOUT],
            _pagination: { take: 20, skip: 0, count: 1 },
          });
        }
        if (url.includes('/balances/all')) {
          return Response.json({
            records: [
              {
                id: 10,
                firstName: 'BAC',
                lastName: '',
                active: true,
                amount: { amount: 14550, currency: 'EUR', precision: 2 },
              },
            ],
            _pagination: { take: 100, skip: 0, count: 1 },
          });
        }
        if (url.includes('/users?')) {
          return Response.json({
            records: [{ id: 10, firstName: 'BAC', lastName: '', type: 'ORGAN', active: true }],
            _pagination: { take: 15, skip: 0, count: 1 },
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const { container, router } = await mountRouted(
      '/seller-settlements',
      makeSession(1, FULL_PERMS),
    );
    await vi.waitFor(() => expect(findButton(container, 'Try again')).toBeDefined());
    await act(async () => {
      findButton(container, 'Try again')!.click();
    });
    await vi.waitFor(() => expect(container.textContent).toContain('SDS-SP-0012'));

    const searchInput = container.querySelector('input[type="search"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, 'May 2026');
    });
    await vi.waitFor(() =>
      expect(requestedUrls.some((u) => u.includes('reference=May'))).toBe(true),
    );
    await vi.waitFor(() => expect(findButton(container, 'Clear filters')!.disabled).toBe(false));
    await act(async () => {
      findButton(container, 'Clear filters')!.click();
    });

    const dateInputs = Array.from(
      container.querySelectorAll('input[placeholder="dd/mm/yyyy"]'),
    ) as HTMLInputElement[];
    await act(async () => {
      setInputValue(dateInputs[0]!, '2026-05-01');
      setInputValue(dateInputs[1]!, '2026-05-31');
    });
    await vi.waitFor(() => expect(findButton(container, 'Clear filters')!.disabled).toBe(false));
    await act(async () => {
      findButton(container, 'Clear filters')!.click();
    });

    await act(async () => {
      activateRadixTab(container, 'Ready to settle');
    });
    await vi.waitFor(() => expect(findButton(container, 'Settle')).toBeDefined());
    await act(async () => {
      findButton(container, 'Settle')!.click();
    });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/seller-settlements/new'));

    await unmountActive();
    requestedUrls.length = 0;

    const sellerPerms: PermissionEntry[] = [
      { action: 'get', relation: 'organ', resource: 'SellerPayout', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'User', attributes: ['*'] },
    ];
    const scoped = await mountRouted(
      '/seller-settlements',
      makeSession(5, sellerPerms, [
        { id: 10, firstName: 'BAC', deleted: false },
        { id: 11, firstName: 'I.V.V.', deleted: false },
      ]),
    );
    await vi.waitFor(() => expect(scoped.container.textContent).toContain('SDS-SP-0012'));
    expect(requestedUrls.some((u) => u.includes('/users'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('requestedById=10'))).toBe(true);
    expect(findButton(scoped.container, 'New settlement')).toBeUndefined();
  });

  it('keeps the ready organs on screen when a refresh fails', async () => {
    let offline = false;
    let failures = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (!requestUrl(input).includes('/balances/all')) {
          return Response.json({ records: [], _pagination: { take: 20, skip: 0, count: 0 } });
        }
        if (offline) {
          failures += 1;
          return Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
        }
        return Response.json({
          records: [
            {
              id: 10,
              firstName: 'BAC',
              lastName: '',
              active: true,
              amount: { amount: 14550, currency: 'EUR', precision: 2 },
            },
          ],
          _pagination: { take: 100, skip: 0, count: 1 },
        });
      }),
    );
    const { container, queryClient } = await mountRouted('/seller-settlements?tab=ready', makeSession(1, FULL_PERMS));
    await vi.waitFor(() => expect(findButton(container, 'Settle')).toBeDefined());
    offline = true;
    await act(async () => {
      await queryClient.refetchQueries({ type: 'active' });
    });
    expect(failures).toBeGreaterThan(0);
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .some((query) => query.state.status === 'error'),
    ).toBe(true);
    expect(findButton(container, 'Settle')).toBeDefined();
    expect(findButton(container, 'Try again')).toBeUndefined();
  });

  it('reconciles drift, reverses settlement, handles 404/403/500, and downloads PDFs', async () => {
    let settledCents = 10000;
    let reversedAt: string | null = null;
    let pdfCalls = 0;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:sp-12');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = requestUrl(input);
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        if (url.endsWith('/seller-payouts/12') && method === 'PATCH') {
          settledCents = 11250;
          return Response.json({
            ...SAMPLE_PAYOUT,
            amount: { amount: settledCents, currency: 'EUR', precision: 2 },
          });
        }
        if (url.endsWith('/seller-payouts/12') && method === 'DELETE') {
          reversedAt = '2026-06-05T10:00:00.000Z';
          return new Response(null, { status: 204 });
        }
        if (url.endsWith('/seller-payouts/12')) {
          return Response.json({
            ...SAMPLE_PAYOUT,
            amount: { amount: settledCents, currency: 'EUR', precision: 2 },
            reversedAt,
          });
        }
        if (url.endsWith('/seller-payouts/12/report')) {
          if (reversedAt) {
            return Response.json(
              { code: 'SELLER_PAYOUT_REVERSED', message: 'Seller payout is reversed.' },
              { status: 409 },
            );
          }
          return Response.json(SAMPLE_REPORT);
        }
        if (url.endsWith('/seller-payouts/12/report/pdfs')) {
          return Response.json([
            { id: 3, createdAt: '2026-06-01T08:05:00.000Z' },
            { id: 2, createdAt: '2026-06-01T08:00:00.000Z' },
          ]);
        }
        if (
          (url.includes('/report/pdfs/') || url.includes('/report/pdf/')) &&
          url.endsWith('/download')
        ) {
          pdfCalls += 1;
          if (pdfCalls === 3) {
            return Response.json({ code: 'PDF_NOT_FOUND' }, { status: 404 });
          }
          return new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
            status: 200,
            headers: { 'content-type': 'application/pdf' },
          });
        }
        if (url.endsWith('/users/10')) {
          return Response.json({
            id: 10,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: true,
            deleted: false,
          });
        }
        if (url.endsWith('/balances/10')) {
          return Response.json({
            id: 10,
            amount: { amount: 1250, currency: 'EUR', precision: 2 },
          });
        }
        if (url.endsWith('/seller-payouts/999')) {
          return Response.json({ code: 'SELLER_PAYOUT_NOT_FOUND' }, { status: 404 });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const { container } = await mountRouted(
      '/seller-settlements/12',
      makeSession(1, FULL_PERMS),
    );
    await vi.waitFor(() => expect(container.textContent).toContain('Sales drift detected'));

    await act(async () => {
      findButton(container, 'Download PDF')!.click();
    });
    await vi.waitFor(() => expect(pdfCalls).toBe(1));

    await act(async () => {
      findButton(container, 'Reconcile')!.click();
    });
    await vi.waitFor(() => expect(findButton(document.body, 'Confirm reconciliation')).toBeDefined());
    await act(async () => {
      findButton(document.body, 'Confirm reconciliation')!.click();
    });
    await vi.waitFor(() => expect(container.textContent).not.toContain('Sales drift detected'));

    await act(async () => {
      findButton(container, 'Reverse settlement')!.click();
    });
    await vi.waitFor(() => expect(findButton(document.body, 'Confirm reversal')).toBeDefined());
    await act(async () => {
      findButton(document.body, 'Confirm reversal')!.click();
    });
    await vi.waitFor(() => expect(container.textContent).toContain('This settlement was reversed.'));

    await unmountActive();

    const queryClient = createSudososQueryClient();
    const div = document.createElement('div');
    document.body.appendChild(div);
    activeContainer = div;
    activeRoot = createRoot(div);
    await act(async () => {
      activeRoot!.render(
        <I18nextProvider i18n={i18n}>
          <SudososApiProvider initialSession={makeSession(1, FULL_PERMS)} queryClient={queryClient}>
            <PdfHookHarness />
          </SudososApiProvider>
        </I18nextProvider>,
      );
    });
    await act(async () => {
      findButton(div, 'Current')!.click();
    });
    await vi.waitFor(() => expect(pdfCalls).toBe(2));
    await act(async () => {
      findButton(div, 'Older')!.click();
    });
    await vi.waitFor(() => expect(div.querySelector('[data-testid="pdf-err"]')?.textContent).toBe('pdfNotFound'));
  });

  it('settles a whole month of unsettled days and validates missing inputs', async () => {
    let created: unknown;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = requestUrl(input);
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        if (url.endsWith('/seller-payouts') && method === 'POST') {
          created = input instanceof Request ? await input.clone().json() : JSON.parse(String(init?.body));
          return Response.json({ ...SAMPLE_PAYOUT, id: 77 }, { status: 201 });
        }
        if (url.includes('/seller-payouts/preview')) {
          return Response.json({
            ...SAMPLE_REPORT,
            days: [
              {
                date: '2026-10-14',
                paid: { transactionCount: 0, totalInclVat: { amount: 0, currency: 'EUR', precision: 2 } },
                unpaid: { transactionCount: 1, totalInclVat: { amount: 6800, currency: 'EUR', precision: 2 } },
              },
            ],
          });
        }
        if (url.includes('/seller-payouts')) {
          return Response.json({ records: [], _pagination: { take: 10, skip: 0, count: 0 } });
        }
        if (url.includes('/users?')) {
          return Response.json({
            records: [{ id: 10, firstName: 'BAC', lastName: '', type: 'ORGAN', active: true }],
            _pagination: { take: 15, skip: 0, count: 1 },
          });
        }
        if (url.endsWith('/users/10')) {
          return Response.json({
            id: 10,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: true,
            deleted: false,
          });
        }
        if (url.endsWith('/balances/10')) {
          return Response.json({
            id: 10,
            amount: { amount: 11250, currency: 'EUR', precision: 2 },
          });
        }
        if (url.includes('/transactions/sales/report')) {
          return Response.json(SAMPLE_REPORT);
        }
        if (url.includes('/transactions?')) {
          return Response.json({
            records: [
              {
                id: 1,
                createdAt: '2026-10-14T15:00:00.000Z',
                value: { amount: 6800, currency: 'EUR', precision: 2 },
              },
            ],
            _pagination: { take: 100, skip: 0, count: 1 },
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const { container, router } = await mountRouted(
      '/seller-settlements/new',
      makeSession(1, FULL_PERMS),
    );
    await act(async () => {
      findButton(container, 'Create settlement')!.click();
    });
    expect(container.textContent).toContain('Select an organ to settle.');

    const combo = container.querySelector('input[role="combobox"]') as HTMLInputElement;
    await act(async () => {
      combo.focus();
      setInputValue(combo, 'BAC');
    });
    await vi.waitFor(() => expect(document.querySelectorAll('[role="option"]').length).toBe(1));
    await act(async () => {
      (document.querySelector('[role="option"]') as HTMLElement).click();
    });

    await vi.waitFor(() => expect(container.textContent).toContain('14 Oct'));
    await act(async () => {
      findButton(container, 'Create settlement')!.click();
    });
    expect(container.textContent).toContain('Select the days to settle.');
    await act(async () => {
      findButton(container, 'Whole month')!.click();
    });
    const refInput = container.querySelector('input[id$="-reference"]') as HTMLInputElement;
    expect(refInput.value).toBe('Payout October 2026');
    await act(async () => {
      findButton(container, 'Create settlement')!.click();
    });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/seller-settlements/77'));
    expect(created).toEqual({
      requestedById: 10,
      reference: 'Payout October 2026',
      startDate: '2026-09-30T22:00:00.000Z',
      endDate: '2026-10-31T23:00:00.000Z',
    });
  });

  it('covers noAccess states, invalid/404/403 detail states, a fully settled organ, and report tabs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.endsWith('/seller-payouts/404')) {
          return Response.json({ code: 'SELLER_PAYOUT_NOT_FOUND' }, { status: 404 });
        }
        if (url.endsWith('/seller-payouts/403')) {
          return Response.json({ code: 'FORBIDDEN' }, { status: 403 });
        }
        if (url.endsWith('/seller-payouts/500')) {
          return Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
        }
        if (url.endsWith('/seller-payouts/12')) {
          return Response.json(SAMPLE_PAYOUT);
        }
        if (url.endsWith('/seller-payouts/12/report')) {
          return Response.json(SAMPLE_REPORT);
        }
        if (url.endsWith('/seller-payouts/12/report/pdfs')) {
          return Response.json([]);
        }
        if (url.includes('/seller-payouts/preview')) {
          return Response.json({
            ...SAMPLE_REPORT,
            days: [],
          });
        }
        if (url.includes('/seller-payouts')) {
          return Response.json({
            records: [SAMPLE_PAYOUT],
            _pagination: { take: 10, skip: 0, count: 1 },
          });
        }
        if (url.includes('/transactions/sales/report')) {
          return Response.json(SAMPLE_REPORT);
        }
        if (url.includes('/transactions')) {
          return Response.json({ records: [], _pagination: { take: 100, skip: 0, count: 0 } });
        }
        if (url.includes('/users/10')) {
          return Response.json({
            id: 10,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: false,
            deleted: false,
          });
        }
        if (url.includes('/balances/10')) {
          return Response.json({ code: 'ERR' }, { status: 500 });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const noPermSession = makeSession(2, []);
    const dirNoAccess = await mountRouted('/seller-settlements', noPermSession);
    expect(dirNoAccess.container.textContent).toContain('No access to seller settlements');

    const createNoAccess = await mountRouted('/seller-settlements/new', noPermSession);
    expect(createNoAccess.container.textContent).toContain('No access to seller settlements');

    const detailNoAccess = await mountRouted('/seller-settlements/12', noPermSession);
    expect(detailNoAccess.container.textContent).toContain('No access to seller settlements');

    const invalidId = await mountRouted('/seller-settlements/abc', makeSession(1, FULL_PERMS));
    expect(invalidId.container.textContent).toContain('Seller settlement not found');

    const notFound = await mountRouted('/seller-settlements/404', makeSession(1, FULL_PERMS));
    await vi.waitFor(() =>
      expect(notFound.container.textContent).toContain('Seller settlement not found'),
    );

    const forbidden = await mountRouted('/seller-settlements/403', makeSession(1, FULL_PERMS));
    await vi.waitFor(() =>
      expect(forbidden.container.textContent).toContain('No access to seller settlements'),
    );

    const failed = await mountRouted('/seller-settlements/500', makeSession(1, FULL_PERMS));
    await vi.waitFor(() => expect(findButton(failed.container, 'Try again')).toBeDefined());

    const detailReady = await mountRouted(
      '/seller-settlements/12?tab=sales',
      makeSession(1, FULL_PERMS),
    );
    await vi.waitFor(() => expect(detailReady.container.textContent).toContain('Beer'));
    await act(async () => {
      activateRadixTab(detailReady.container, 'VAT');
    });
    await vi.waitFor(() => expect(detailReady.container.textContent).toContain('High (21%)'));
    await act(async () => {
      activateRadixTab(detailReady.container, 'Categories');
      activateRadixTab(detailReady.container, 'Points of sale');
      activateRadixTab(detailReady.container, 'Containers');
    });

    const createWithPreselect = await mountRouted(
      '/seller-settlements/new?organId=10',
      makeSession(1, FULL_PERMS),
    );
    await vi.waitFor(() =>
      expect(createWithPreselect.container.textContent).toContain(
        'Every sale of this organ is settled.',
      ),
    );
  });

  it('covers remaining branches across directory, create, detail, breakdown, and PDF errors', async () => {
    let failPatch = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = requestUrl(input);
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
        if (url.endsWith('/seller-payouts') && method === 'POST') {
          return Response.json({ code: 'OVERLAPPING_WINDOW' }, { status: 409 });
        }
        if (url.endsWith('/seller-payouts/12') && method === 'PATCH') {
          if (failPatch) {
            failPatch = false;
            return Response.json({ code: 'SELLER_PAYOUT_REVERSED' }, { status: 409 });
          }
          return Response.json(SAMPLE_PAYOUT);
        }
        if (url.endsWith('/seller-payouts/12')) {
          return Response.json(SAMPLE_PAYOUT);
        }
        if (url.endsWith('/seller-payouts/12/report')) {
          return Response.json({
            ...SAMPLE_REPORT,
            data: {
              ...SAMPLE_REPORT.data,
              categories: [
                {
                  category: { id: 1, name: 'Drinks', parentCategoryId: null },
                  totalExclVat: { amount: 9500, currency: 'EUR', precision: 2 },
                  totalInclVat: { amount: 11250, currency: 'EUR', precision: 2 },
                },
              ],
              pos: [
                {
                  pos: { id: 1, revision: 1, name: 'Bar 1' },
                  totalExclVat: { amount: 9500, currency: 'EUR', precision: 2 },
                  totalInclVat: { amount: 11250, currency: 'EUR', precision: 2 },
                },
              ],
              containers: [
                {
                  container: { id: 1, revision: 1, name: 'Fridge 1' },
                  totalExclVat: { amount: 9500, currency: 'EUR', precision: 2 },
                  totalInclVat: { amount: 11250, currency: 'EUR', precision: 2 },
                },
              ],
            },
          });
        }
        if (url.endsWith('/seller-payouts/12/report/pdfs')) {
          return Response.json([{ id: 5, createdAt: '2026-06-01T08:00:00.000Z' }]);
        }
        if (url.includes('/report/pdfs/') && url.endsWith('/download')) {
          return Response.json({ code: 'SELLER_PAYOUT_REVERSED' }, { status: 409 });
        }
        if (url.includes('/seller-payouts/preview')) {
          return Response.json({
            ...SAMPLE_REPORT,
            days: [
              {
                date: '2026-10-10',
                paid: { transactionCount: 1, totalInclVat: { amount: 3000, currency: 'EUR', precision: 2 } },
                unpaid: { transactionCount: 0, totalInclVat: { amount: 0, currency: 'EUR', precision: 2 } },
              },
              {
                date: '2026-10-12',
                paid: { transactionCount: 0, totalInclVat: { amount: 0, currency: 'EUR', precision: 2 } },
                unpaid: { transactionCount: 1, totalInclVat: { amount: 3000, currency: 'EUR', precision: 2 } },
              },
              {
                date: '2026-10-14',
                paid: { transactionCount: 1, totalInclVat: { amount: 1000, currency: 'EUR', precision: 2 } },
                unpaid: { transactionCount: 1, totalInclVat: { amount: 5000, currency: 'EUR', precision: 2 } },
              },
            ],
          });
        }
        if (url.includes('/seller-payouts')) {
          return Response.json({
            records: [SAMPLE_PAYOUT],
            _pagination: { take: 20, skip: 0, count: 45 },
          });
        }
        if (url.includes('/balances/all')) {
          return Response.json({
            records: [
              {
                id: 10,
                firstName: 'BAC',
                lastName: '',
                type: 'ORGAN',
                active: false,
                deleted: false,
                date: '2026-06-01T00:00:00.000Z',
                nrFines: 0,
                amount: { amount: 5000, currency: 'EUR', precision: 2 },
              },
            ],
            _pagination: { take: 100, skip: 0, count: 1 },
          });
        }
        if (url.includes('/transactions/sales/report')) {
          return Response.json(SAMPLE_REPORT);
        }
        if (url.includes('/transactions')) {
          return Response.json({
            records: [
              {
                id: 1,
                createdAt: '2026-10-14T15:00:00.000Z',
                value: { amount: 5000, currency: 'EUR', precision: 2 },
              },
              {
                id: 2,
                createdAt: '2026-10-12T15:00:00.000Z',
                value: { amount: 3000, currency: 'EUR', precision: 2 },
              },
            ],
            _pagination: { take: 100, skip: 0, count: 250 },
          });
        }
        if (url.includes('/users/10')) {
          return Response.json({
            id: 10,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: true,
            deleted: false,
          });
        }
        if (url.includes('/balances/10')) {
          return Response.json({
            id: 10,
            amount: { amount: 5000, currency: 'EUR', precision: 2 },
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const dir = await mountRouted('/seller-settlements?page=5', makeSession(1, FULL_PERMS));
    await vi.waitFor(() => expect(dir.container.textContent).toContain('SDS-SP-0012'));
    const nextBtn = findButton(dir.container, 'Next');
    if (nextBtn && !nextBtn.disabled) {
      await act(async () => {
        nextBtn.click();
      });
    }
    const row = dir.container.querySelector('tbody tr') as HTMLElement;
    await act(async () => {
      row.click();
    });
    await vi.waitFor(() => expect(dir.router.state.location.pathname).toBe('/seller-settlements/12'));

    await vi.waitFor(() => expect(dir.container.textContent).toContain('Version #5'));
    await act(async () => {
      activateRadixTab(dir.container, 'Sales breakdown');
    });
    await vi.waitFor(() => expect(dir.router.state.location.search).toEqual({ tab: 'sales' }));
    await act(async () => {
      activateRadixTab(dir.container, 'Categories');
    });
    await vi.waitFor(() => expect(dir.container.textContent).toContain('Drinks'));
    await act(async () => {
      activateRadixTab(dir.container, 'Points of sale');
    });
    await vi.waitFor(() => expect(dir.container.textContent).toContain('Bar 1'));
    await act(async () => {
      activateRadixTab(dir.container, 'Containers');
    });
    await vi.waitFor(() => expect(dir.container.textContent).toContain('Fridge 1'));

    await act(async () => {
      activateRadixTab(dir.container, 'Overview');
    });
    await vi.waitFor(() => expect(dir.router.state.location.search).toEqual({}));
    const verDownloadBtn = dir.container.querySelector(
      '[aria-label*="Version #5"]',
    ) as HTMLButtonElement;
    await act(async () => {
      verDownloadBtn.click();
    });
    await vi.waitFor(() =>
      expect(dir.container.textContent).toContain('This seller settlement has already been reversed'),
    );

    await act(async () => {
      findButton(dir.container, 'Reconcile')!.click();
    });
    await vi.waitFor(() => expect(findButton(document.body, 'Cancel')).toBeDefined());
    await act(async () => {
      findButton(document.body, 'Cancel')!.click();
    });
    await act(async () => {
      findButton(dir.container, 'Reconcile')!.click();
    });
    await vi.waitFor(() => expect(findButton(document.body, 'Confirm reconciliation')).toBeDefined());
    await act(async () => {
      findButton(document.body, 'Confirm reconciliation')!.click();
    });
    await vi.waitFor(() =>
      expect(dir.container.textContent).toContain('This seller settlement has already been reversed'),
    );

    const dirNew = await mountRouted('/seller-settlements', makeSession(1, FULL_PERMS));
    await vi.waitFor(() => expect(findButton(dirNew.container, 'New settlement')).toBeDefined());
    await act(async () => {
      findButton(dirNew.container, 'New settlement')!.click();
    });
    await vi.waitFor(() =>
      expect(dirNew.router.state.location.pathname).toBe('/seller-settlements/new'),
    );

    const createErr = await mountRouted(
      '/seller-settlements/new?organId=10',
      makeSession(1, FULL_PERMS),
    );
    await vi.waitFor(() => expect(createErr.container.textContent).toContain('14 Oct'));
    expect(findButton(createErr.container, '10 Oct')).toBeUndefined();
    const periodText = () =>
      createErr.container.querySelector('[data-testid="settlement-period"]')?.textContent;
    const pickDay = (day: string) =>
      act(async () => {
        findButton(createErr.container, day)!.click();
      });
    await pickDay('14 Oct');
    expect(periodText()).toMatch(/^14 Oct/);
    await pickDay('12 Oct');
    expect(periodText()).toMatch(/^12 Oct.* - 14 Oct/);
    await pickDay('12 Oct');
    expect(periodText()).toMatch(/^12 Oct/);
    expect(periodText()).not.toContain(' - ');
    await pickDay('14 Oct');
    expect(periodText()).toMatch(/^12 Oct.* - 14 Oct/);
  });
});
