// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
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
  useNavigate,
  useSearch,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { euros, MARCH, reportsI18n } from '../components/reports/report-fixtures';
import { ReportsSection } from '../components/reports/ReportsSection';
import { parseDebtSearch, toDebtSearchParams } from '../hooks/search.pure';
import { ReportDetailView } from './ReportDetailView';

const ADA = { id: 1, firstName: 'Ada', lastName: 'Treasurer' };
const VAT = { vatPercentage: 21, vatAmount: euros(139) };
const FINES = {
  ...MARCH,
  ...VAT,
  count: 3,
  handedOut: euros(1000),
  waived: euros(200),
  waivedCount: 1,
  totalInclVat: euros(800),
  totalExclVat: euros(661),
};
const FEES = {
  ...MARCH,
  ...VAT,
  count: 2,
  totalAmountInclVat: euros(1400),
  totalAmountExclVat: euros(1157),
};
const STORED = {
  id: 12,
  createdAt: '2025-04-02T08:15:00.000Z',
  reference: 'March',
  createdBy: ADA,
};

const KINDS = [
  { kind: 'fines', path: '/fines', figures: FINES, total: '€8,00', number: 'SDS-FR-0012' },
  {
    kind: 'administrative-costs',
    path: '/inactive-administrative-costs',
    figures: FEES,
    total: '€14,00',
    number: 'SDS-IC-0012',
  },
] as const;

type Reply = (request: Request, body: unknown) => Response | undefined;

interface Call {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

let root: Root | null = null;
let container: HTMLDivElement;
let calls: Call[] = [];

function stubApi(reply: Reply) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const text = await request.clone().text();
      const body: unknown = text ? JSON.parse(text) : undefined;
      calls.push({
        method: request.method,
        path: url.pathname.replace(/^.*\/v1/, ''),
        query: Object.fromEntries(url.searchParams),
        body,
      });
      return (
        reply(request, body) ??
        Response.json({ records: [], _pagination: { take: 20, skip: 0, count: 0 } })
      );
    }),
  );
}

function callsTo(method: string, path: string) {
  return calls.filter((call) => call.method === method && call.path === path);
}

function session(grants: Record<string, readonly string[]>): AuthenticationResponse {
  const claims = {
    user: { id: 1 },
    acceptedToS: 'ACCEPTED',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return {
    token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(claims))}.sig`,
    acceptedToS: 'ACCEPTED',
    user: { ...ADA, type: 'MEMBER', active: true, deleted: false },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'SudoSOS - BAC PM',
        systemDefault: false,
        permissions: Object.entries(grants).map(([entity, actions]) => ({
          entity,
          actions: actions.map((action) => ({
            action,
            relations: [{ relation: 'all', attributes: ['*'] }],
          })),
        })),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

const ALL = ['get', 'create', 'update', 'notify', 'delete'];
const TREASURER = { Fine: ALL, InactiveAdministrativeCost: ALL };

function ReportsPage() {
  const navigate = useNavigate();
  const search = parseDebtSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const kind = search.tab === 'administrative-costs' ? 'administrativeCosts' : 'fines';
  const trail = [{ label: 'Fines', to: '/debt-and-fines' }];
  return (
    <ReportsSection
      kind={kind}
      onSearchChange={(patch) =>
        void navigate({
          to: '/debt-and-fines',
          search: toDebtSearchParams({ ...search, page: 1, ...patch }) as never,
        })
      }
      search={search}
      trail={trail}
    />
  );
}

async function open(path: string, grants: Record<string, readonly string[]> = TREASURER) {
  const initialSession = session(grants);
  setTokenInStorage(initialSession.token);
  const rootRoute = createRootRoute({ component: Outlet });
  const route = (routePath: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => rootRoute, path: routePath, component });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      route('/debt-and-fines', ReportsPage),
      route('/debt-and-fines/reports/fines/$reportId', () => <ReportDetailView kind="fines" />),
      route('/debt-and-fines/reports/administrative-costs/$reportId', () => (
        <ReportDetailView kind="administrativeCosts" />
      )),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={reportsI18n}>
        <SudososApiProvider
          initialSession={initialSession}
          queryClient={createSudososQueryClient()}
        >
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  return router;
}

function button(name: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === name,
  );
}

async function click(name: string) {
  await vi.waitFor(() => expect(button(name)?.disabled, name).toBe(false));
  await act(async () => button(name)!.click());
}

function field(label: string): HTMLInputElement {
  const found = [...document.body.querySelectorAll('label')].find(
    (candidate) => candidate.textContent === label,
  );
  return document.getElementById(found!.htmlFor) as HTMLInputElement;
}

async function fill(label: string, value: string) {
  const input = field(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

async function sees(text: string) {
  await vi.waitFor(() => expect(document.body.textContent).toContain(text));
}

async function previewPeriod(from: string, to: string, opener = 'Make report') {
  await click(opener);
  await fill('From', from);
  await fill('Until', to);
  await click('Show figures');
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  configureApiClient({ baseUrl: 'http://api.test/v1' });
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  container.remove();
  clearTokenInStorage();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(KINDS)('previewing and storing $kind', ({ kind, path, figures, total, number }) => {
  it('sends March in Amsterdam time to its own endpoints and opens the stored report', async () => {
    stubApi((request) => {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith(`${path}/report`)) return Response.json(figures);
      if (request.method === 'POST') return Response.json({ ...figures, ...STORED });
      if (pathname.endsWith('/pdfs')) return Response.json([]);
      if (pathname.endsWith('/reports/12')) return Response.json({ ...figures, ...STORED });
      return undefined;
    });
    const router = await open(`/debt-and-fines?tab=${kind}`);
    await previewPeriod('2025-03-01T00:00', '2025-04-01T00:00');
    await sees(total);
    expect(callsTo('GET', `${path}/report`)[0]!.query).toEqual({
      fromDate: MARCH.fromDate,
      tillDate: MARCH.toDate,
    });

    await fill('Reference', '  March  ');
    await click('Store report');
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe(`/debt-and-fines/reports/${kind}/12`),
    );
    expect(callsTo('POST', `${path}/reports`).map(({ body }) => body)).toEqual([
      { ...MARCH, reference: 'March' },
    ]);
    await vi.waitFor(() => expect(container.querySelector('h1')?.textContent).toBe(number));
    const other = KINDS.find((candidate) => candidate.kind !== kind)!;
    expect(calls.filter((call) => call.path.startsWith(other.path))).toEqual([]);
  });
});

describe('the preview form', () => {
  it('refuses a period that ends in the future', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-10T22:30:00.000Z') });
    stubApi((request) =>
      request.url.includes('/fines/report?') ? Response.json(FINES) : undefined,
    );
    await open('/debt-and-fines');
    await previewPeriod('2026-05-01T00:00', '2026-05-11T00:31');
    await sees('The period cannot end in the future.');
    expect(callsTo('GET', '/fines/report')).toEqual([]);

    await fill('Until', '2026-05-11T00:30');
    await click('Show figures');
    await sees('€8,00');
    expect(callsTo('GET', '/fines/report')[0]!.query.tillDate).toBe('2026-05-10T22:30:00.000Z');
  });

  it('starts at the exact end of the last valid report and ends at the moment of the click', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-10T12:05:09.700Z') });
    const last = { ...FINES, ...STORED, toDate: '2026-04-30T09:15:42.000Z', cancelledAt: null };
    stubApi((request) => {
      if (request.url.includes('/fines/report?')) return Response.json(FINES);
      return request.url.includes('/fines/reports')
        ? Response.json({
            records: [
              {
                ...last,
                id: 13,
                toDate: '2026-05-05T00:00:00.000Z',
                cancelledAt: '2026-05-06T00:00:00.000Z',
              },
              last,
            ],
            _pagination: { take: 20, skip: 0, count: 2 },
          })
        : undefined;
    });
    await open('/debt-and-fines');
    await click('Make report');
    expect(field('From').value).toBe('30/04/2026 11:15');
    expect(field('Until').value).toBe('10/05/2026 14:05');
    vi.setSystemTime(new Date('2026-05-10T12:07:30.200Z'));
    await click('Show figures');
    await sees('€8,00');
    expect(callsTo('GET', '/fines/report')[0]!.query).toEqual({
      fromDate: '2026-04-30T09:15:42.000Z',
      tillDate: '2026-05-10T12:07:30.000Z',
    });
  });

  it('keeps everything typed when the period overlaps a stored report', async () => {
    stubApi((request) => {
      if (request.url.includes('/fines/report?')) return Response.json(FINES);
      if (request.method === 'POST') {
        return Response.json({ code: 'OVERLAPPING_REPORT' }, { status: 409 });
      }
      return undefined;
    });
    await open('/debt-and-fines');
    await previewPeriod('2025-03-15T00:00', '2025-04-15T12:30');
    await sees('€8,00');
    await fill('Reference', 'Overlap');
    await click('Store report');
    await sees('This period overlaps a stored report.');
    expect(field('From').value).toBe('15/03/2025 00:00');
    expect(field('Until').value).toBe('15/04/2025 12:30');
    expect(field('Reference').value).toBe('Overlap');

    await fill('From', '2025-04-01T00:00');
    expect(document.body.textContent).not.toContain('This period overlaps');
    await click('Show figures');
    await vi.waitFor(() => expect(button('Store report')).toBeDefined());
    expect(field('Reference').value).toBe('Overlap');
  });

  it('hides the figures and storing as soon as the period changes', async () => {
    stubApi((request) =>
      request.url.includes('/fines/report?')
        ? Response.json({ ...FINES, totalInclVat: euros(-150) })
        : undefined,
    );
    await open('/debt-and-fines');
    await previewPeriod('2025-03-01T00:00', '2025-04-01T00:00');
    await sees('-€1,50');
    expect(button('Store report')).toBeDefined();
    await fill('Until', '2025-03-30T00:00');
    expect(document.body.textContent).not.toContain('-€1,50');
    expect(button('Store report')).toBeUndefined();
  });

  it('explains a missing VAT group on preview and offers no storing', async () => {
    stubApi((request) =>
      request.url.includes('/fines/report?')
        ? Response.json({ code: 'VAT_GROUP_NOT_CONFIGURED' }, { status: 409 })
        : undefined,
    );
    await open('/debt-and-fines');
    await previewPeriod('2025-03-01T00:00', '2025-04-01T00:00');
    await sees('The high VAT group is not set in the server settings.');
    expect(button('Store report')).toBeUndefined();
  });

  it('lets a reader preview, without storing', async () => {
    stubApi((request) =>
      request.url.includes('/fines/report?') ? Response.json(FINES) : undefined,
    );
    await open('/debt-and-fines', { Fine: ['get', 'notify'] });
    await sees('No fine reports stored yet.');
    expect(button('Make report')).toBeUndefined();
    await previewPeriod('2025-03-01T00:00', '2025-04-01T00:00', 'Preview a period');
    await sees('€8,00');
    expect(button('Store report')).toBeUndefined();
    expect(calls.filter((call) => call.path.startsWith('/inactive'))).toEqual([]);
  });
});

describe('the report list', () => {
  it('opens a report from its row', async () => {
    stubApi((request) =>
      new URL(request.url).pathname.endsWith('/inactive-administrative-costs/reports')
        ? Response.json({
            records: [{ ...FEES, ...STORED, cancelledAt: '2025-05-03T10:00:00.000Z' }],
            _pagination: { take: 20, skip: 0, count: 1 },
          })
        : undefined,
    );
    const router = await open('/debt-and-fines?tab=administrative-costs');
    await sees('SDS-IC-0012');
    const row = container.querySelector('tbody tr')!;
    expect(row.textContent).toContain('Mar 1, 2025 – Mar 31, 2025');
    expect(row.textContent).toContain('Cancelled');
    await act(async () => (row.lastElementChild as HTMLElement).click());
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe(
        '/debt-and-fines/reports/administrative-costs/12',
      ),
    );
  });

  it('shows the last page when the page in the URL is past the end', async () => {
    stubApi((request) => {
      const skip = Number(new URL(request.url).searchParams.get('skip'));
      return Response.json({
        records: skip === 0 ? [{ ...FINES, ...STORED }] : [],
        _pagination: { take: 20, skip, count: 1 },
      });
    });
    await open('/debt-and-fines?reportsPage=9');
    await sees('SDS-FR-0012');
  });
});

describe('the report page', () => {
  const versions = [
    { id: 41, createdAt: '2025-04-02T08:15:00.000Z' },
    { id: 58, createdAt: '2025-05-03T10:00:00.000Z' },
  ];

  function stubReport(change?: Reply) {
    const state = { ...FINES, ...STORED, cancelledAt: null as string | null };
    stubApi((request, body) => {
      const special = change?.(request, body);
      if (special) return special;
      const { pathname } = new URL(request.url);
      if (pathname.endsWith('/pdfs')) return Response.json(versions);
      if (pathname.includes('/pdf')) return new Response(new Blob(['pdf']));
      if (request.method === 'PATCH') Object.assign(state, body);
      if (request.method === 'DELETE') {
        state.cancelledAt = '2025-05-03T10:00:00.000Z';
        return new Response(null, { status: 204 });
      }
      return Response.json(state);
    });
    return state;
  }

  it('changes the reference, then cancels and drops both actions', async () => {
    stubReport();
    await open('/debt-and-fines/reports/fines/12');
    await click('Edit reference');
    await fill('Reference', 'March fines');
    await click('Save reference');
    await sees('March fines');
    expect(callsTo('PATCH', '/fines/reports/12')[0]!.body).toEqual({ reference: 'March fines' });
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

    await click('Cancel report');
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('its number is not used again');
    expect(callsTo('DELETE', '/fines/reports/12')).toEqual([]);
    await act(async () =>
      [...dialog.querySelectorAll('button')]
        .find((candidate) => candidate.textContent === 'Cancel report')!
        .click(),
    );
    await sees('Cancelled on May 3, 2025');
    await vi.waitFor(() => expect(button('Cancel report')).toBeUndefined());
    expect(button('Edit reference')).toBeUndefined();
    expect(callsTo('DELETE', '/fines/reports/12')).toHaveLength(1);
  });

  it('explains that someone else already cancelled the report and refreshes it', async () => {
    const state = stubReport((request) => {
      if (request.method !== 'PATCH') return undefined;
      state.cancelledAt = '2025-05-03T10:00:00.000Z';
      return Response.json({ code: 'FINE_REPORT_CANCELLED' }, { status: 409 });
    });
    await open('/debt-and-fines/reports/fines/12');
    await click('Edit reference');
    await fill('Reference', 'Too late');
    await click('Save reference');
    await sees('This report is already cancelled and can no longer change.');
    await sees('Cancelled on May 3, 2025');
    expect(button('Edit reference')).toBeUndefined();
  });

  it('keeps the typed reference when saving fails', async () => {
    stubReport((request) =>
      request.method === 'PATCH' ? Response.json({}, { status: 500 }) : undefined,
    );
    await open('/debt-and-fines/reports/fines/12');
    await click('Edit reference');
    await fill('Reference', 'Try me');
    await click('Save reference');
    await sees('Something went wrong. Try again.');
    expect(field('Reference').value).toBe('Try me');
  });

  it('downloads the current PDF and an older version under their own names', async () => {
    stubReport();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: () => 'blob:pdf',
        revokeObjectURL: () => undefined,
      }),
    );
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    await open('/debt-and-fines/reports/fines/12');
    await click('Download version 1');
    await vi.waitFor(() => expect(names).toEqual(['SDS-FR-0012-v1.pdf']));
    expect(calls.some((call) => /\/fines\/reports\/12\/pdf.*41/.test(call.path))).toBe(true);
    await click('Download PDF');
    await vi.waitFor(() => expect(names).toEqual(['SDS-FR-0012-v1.pdf', 'SDS-FR-0012.pdf']));
  });

  it('offers only the PDF to someone who can only read', async () => {
    stubReport();
    await open('/debt-and-fines/reports/fines/12', { Fine: ['get'] });
    await sees('Ada Treasurer');
    expect(button('Download PDF')).toBeDefined();
    expect(button('Edit reference')).toBeUndefined();
    expect(button('Cancel report')).toBeUndefined();
  });

  it('keeps the report readable when the PDF versions fail', async () => {
    stubReport((request) =>
      request.url.endsWith('/pdfs') ? Response.json({}, { status: 500 }) : undefined,
    );
    await open('/debt-and-fines/reports/fines/12');
    await sees('Could not load the PDF versions.');
    await sees('€8,00');
  });

  it('shows not found for an unknown report', async () => {
    stubReport(() => Response.json({ code: 'FINE_REPORT_NOT_FOUND' }, { status: 404 }));
    await open('/debt-and-fines/reports/fines/99');
    await sees('Report not found');
  });

  it.each([
    ['/debt-and-fines/reports/fines/abc', TREASURER, 'Report not found'],
    ['/debt-and-fines/reports/administrative-costs/12', { Fine: ALL }, 'No access to this report'],
  ])('asks the server nothing for %s', async (path, grants, message) => {
    stubReport();
    await open(path, grants);
    await sees(message);
    expect(calls).toEqual([]);
  });
});
