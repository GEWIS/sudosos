// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
} from '@sudosos/api';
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
import {
  debtI18n,
  makeDebtor,
  makeSession,
  makeWriteOff,
  page,
  type Grant,
} from '../components/debtors/test-kit';
import { euros, makeFine, makeRound } from '../components/fine-rounds/test-kit';
import { parseSearch, stringifySearch } from '../../../router';
import { navItems, registerRoutes } from '../routes';

const TREASURER: Grant[] = [
  'get:Balance',
  'get:User',
  'get:Fine',
  'create:Fine',
  'notify:Fine',
  'get:WriteOff',
  'get:InactiveAdministrativeCost',
  'delete:InactiveAdministrativeCost',
];

const person = (firstName: string) => ({ id: firstName.length, firstName, lastName: 'Berg' });

const ACTIVE = [
  makeDebtor(10, 'Anna', -1240, {
    fine: euros(200),
    fineWaived: euros(100),
    nrFines: 2,
    fineSince: '2026-02-10T12:00:00.000Z',
    lastTransactionDate: '2026-02-25T12:00:00.000Z',
  }),
  makeDebtor(11, 'Bram', -310, {
    type: 'LOCAL_USER',
    fine: euros(50),
    nrFines: 3,
    fineSince: '2026-02-20T12:00:00.000Z',
  }),
];
const INACTIVE = [
  makeDebtor(12, 'Cas', -4800, { active: false }),
  makeDebtor(13, 'Dora', -310, { active: false }),
];
const ROUNDS = [
  makeRound(1, [makeFine(1, 'Anna', 500)], {
    createdAt: '2026-03-01T12:00:00.000Z',
    referenceDate: '2026-02-28T12:00:00.000Z',
    createdBy: person('Tess'),
  }),
  makeRound(2, [makeFine(2, 'Anna', 100), makeFine(3, 'Bram', 200)], {
    createdAt: '2026-03-08T12:00:00.000Z',
    referenceDate: '2026-02-20T12:00:00.000Z',
    createdBy: person('Ada'),
  }),
];

function makeReport(id: number, reference: string, month: number, by: string, cents: number) {
  const totals = { totalInclVat: euros(cents), totalExclVat: euros(cents) };
  return {
    id,
    reference,
    fromDate: `2025-0${month}-01T00:00:00.000Z`,
    toDate: `2025-0${month + 1}-01T00:00:00.000Z`,
    createdAt: `2025-0${month + 1}-02T12:00:00.000Z`,
    createdBy: person(by),
    cancelledAt: null,
    count: 1,
    vatPercentage: 21,
    vatAmount: euros(0),
    handedOut: euros(cents),
    waived: euros(0),
    waivedCount: 0,
    ...totals,
    totalAmountInclVat: totals.totalInclVat,
    totalAmountExclVat: totals.totalExclVat,
  };
}

const REPORTS = [makeReport(12, 'March', 3, 'Ada', 800), makeReport(13, 'April', 4, 'Zoe', 500)];
const WRITE_OFFS = [
  { ...makeWriteOff(7, 'Cas', 4800), createdAt: '2026-03-01T12:00:00.000Z' },
  { ...makeWriteOff(8, 'Gert', 2000), createdAt: '2026-03-05T12:00:00.000Z' },
];
const COSTS = [
  { id: 1, createdAt: '2026-03-02T12:00:00.000Z', from: person('Jet'), amount: euros(400) },
  { id: 2, createdAt: '2026-03-01T12:00:00.000Z', from: person('Kees'), amount: euros(1000) },
];

const IDLE = [
  { ...person('Jet'), id: 21, balance: euros(400), chargeAmount: euros(400) },
  { ...person('Kees'), id: 22, balance: euros(3000), chargeAmount: euros(1000) },
].map((user, index) => ({ ...user, lastActivityAt: `202${3 - index}-05-04T12:00:00.000Z` }));

const LISTS = {
  '/balances/all?active=true': ACTIVE,
  '/balances/all?active=false': INACTIVE,
  '/fines/handouts': ROUNDS,
  '/fines/reports': REPORTS,
  '/write-offs': WRITE_OFFS,
  '/inactive-administrative-costs': COSTS,
  '/inactive-administrative-costs/reports': REPORTS,
  '/inactive-administrative-costs/eligible-users': IDLE,
} satisfies Record<string, readonly object[]>;
type ListPath = keyof typeof LISTS;

let root: Root | null = null;
let failing = false;

function startServer(lists: Partial<Record<ListPath, readonly object[]>> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname, searchParams } = new URL(request.url);
      const path = pathname.replace(/^.*\/v1/, '');
      if (failing) return Response.json({ message: 'down' }, { status: 500 });
      const key = (
        path === '/balances/all' ? `${path}?active=${searchParams.get('active')}` : path
      ) as ListPath;
      const records = lists[key] ?? LISTS[key];
      if (records) {
        const skip = Number(searchParams.get('skip') ?? 0);
        const take = Number(searchParams.get('take') ?? 20);
        return Response.json({
          ...page(records.slice(skip, skip + take)),
          _pagination: { take, skip, count: records.length },
          administrativeCostValue: euros(1000),
        });
      }
      if (path === '/fines/handouts/2') return Response.json(ROUNDS[1]);
      return Response.json({ message: 'not found' }, { status: 404 });
    }),
  );
}

async function open(path: string, grants: readonly Grant[] = TREASURER) {
  const session = makeSession(1, grants);
  setTokenInStorage(session.token);
  const queryClient = createSudososQueryClient();
  const authenticated = createRootRoute({ component: Outlet });
  const { authenticated: routes } = registerRoutes({ authenticated } as never);
  const router = createRouter({
    routeTree: authenticated.addChildren(routes as never) as never,
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient } as never,
    parseSearch,
    stringifySearch,
  });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <I18nextProvider i18n={debtI18n}>
        <SudososApiProvider initialSession={session} queryClient={queryClient}>
          <RouterProvider router={router as never} />
        </SudososApiProvider>
      </I18nextProvider>,
    ),
  );
  return {
    path: () => router.state.location.pathname,
    search: () => router.state.location.search as Record<string, unknown>,
  };
}

async function until(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => new Promise((resolve) => setImmediate(resolve)));
    assertion();
  });
}

function list(testId: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  expect(found, testId).not.toBeNull();
  return found!;
}

function button(scope: ParentNode, name: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
  expect(found, name).toBeDefined();
  return found!;
}

const firstRow = (testId: string) => list(testId).querySelector('tbody tr')?.textContent;

async function press(scope: ParentNode, name: string) {
  await act(async () => button(scope, name).click());
}

async function openTab(name: string) {
  const tab = [...document.querySelectorAll('[role="tab"]')].find(
    (candidate) => candidate.textContent === name,
  )!;
  await act(async () =>
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })),
  );
}

const tabNames = () =>
  [...document.querySelectorAll('[role="tab"]')].map(({ textContent }) => textContent);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  configureApiClient({ baseUrl: 'http://api.test/v1' });
  failing = false;
  startServer();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.replaceChildren();
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

describe('the three screens', () => {
  it.each<[Grant, string, string[]]>([
    ['get:Balance', '/debt-and-fines', ['Active debtors']],
    ['get:Fine', '/debt-and-fines', ['Fine rounds', 'Reports']],
    ['get:WriteOff', '/write-offs', ['Past write-offs']],
    ['get:InactiveAdministrativeCost', '/administrative-costs', ['Handed out', 'Reports']],
  ])('gives %s only its own link and tabs', async (grant, path, tabs) => {
    const allowed = grant.split(':');
    const can = (action: string, _relation: string, entity: string) =>
      action === allowed[0] && entity === allowed[1];
    expect(
      navItems.filter(({ isAllowed }) => isAllowed({ can } as never)).map(({ to }) => to),
    ).toEqual([path]);
    await open(`${path}?tab=unknown`, [grant]);
    await until(() => expect(tabNames()).toEqual(tabs));
  });

  it.each([
    ['/debt-and-fines', 'No access to Debt & fines'],
    ['/write-offs', 'No access to Write-offs'],
    ['/administrative-costs', 'No access to Administrative costs'],
  ])('explains missing access to %s', async (path, text) => {
    await open(path, ['create:Fine', 'notify:Fine']);
    await until(() => expect(document.body.textContent).toContain(text));
    expect(tabNames()).toEqual([]);
  });

  it('drops the sort and filters of the old tab and keeps the page size', async () => {
    const { search } = await open(
      '/debt-and-fines?tab=debtors&hasFine=true&name=anna&sort=name&pageSize=50',
    );
    await until(() => expect(firstRow('active-debtors')).toContain('Anna Berg'));
    await openTab('Fine rounds');
    await until(() => expect(firstRow('fine-rounds')).toContain('Ada Berg'));
    expect(search()).toEqual({ tab: 'rounds', pageSize: '50' });
  });

  it.each<[string, string, Grant]>([
    ['/debt-and-fines?tab=reports', '/debt-and-fines/fine-rounds/new', 'notify:Fine'],
    [
      '/administrative-costs?tab=reports',
      '/administrative-costs/new',
      'notify:InactiveAdministrativeCost',
    ],
  ])('offers to start from any tab of %s, only with every grant', async (path, target, missing) => {
    const all: Grant[] = [
      ...TREASURER,
      'create:InactiveAdministrativeCost',
      'notify:InactiveAdministrativeCost',
    ];
    const start = () => document.querySelector(`header a[href="${target}"]`);
    await open(path, all);
    await until(() => expect(start()).not.toBeNull());
    await act(async () => root!.unmount());
    await open(
      path,
      all.filter((grant) => grant !== missing),
    );
    await until(() => expect(tabNames()).toContain('Reports'));
    expect(start()).toBeNull();
  });

  it.each([
    ['/debt-and-fines/fine-rounds/new', 'Start fine round'],
    ['/administrative-costs/new', 'Start administrative costs'],
    ['/debt-and-fines/fine-rounds/99', 'Fine round not found'],
    ['/write-offs/99', 'Write-off not found'],
    ['/debt-and-fines/reports/99', 'Report not found'],
    ['/administrative-costs/reports/99', 'Report not found'],
  ])('serves %s', async (path, text) => {
    await open(path, [
      ...TREASURER,
      'create:InactiveAdministrativeCost',
      'notify:InactiveAdministrativeCost',
    ]);
    await until(() => expect(document.body.textContent).toContain(text));
  });
});

describe('sorting', () => {
  it.each<[string, string, [column: string, first: string, param: string][]]>([
    [
      '/debt-and-fines?tab=debtors',
      'active-debtors',
      [
        ['Account type', 'Bram', 'type'],
        ['Unpaid fines', 'Anna', '-unpaidFines'],
        ['Fines', 'Bram', '-fineCount'],
        ['Last purchase', 'Anna', '-lastPurchase'],
        ['Fined since', 'Bram', '-finedSince'],
        ['Balance', 'Anna', 'balance'],
      ],
    ],
    [
      '/debt-and-fines?tab=rounds',
      'fine-rounds',
      [
        ['Fines', 'Ada', '-count'],
        ['Total', 'Tess', '-total'],
        ['Handed out by', 'Ada', 'createdBy'],
        ['Previous measurement date', 'Tess', '-referenceDate'],
      ],
    ],
    [
      '/debt-and-fines?tab=reports',
      'debt-reports',
      [
        ['Total incl. VAT', 'March', '-total'],
        ['Period', 'April', '-period'],
        ['Stored by', 'March', 'storedBy'],
        ['Reference', 'April', 'reference'],
        ['Reference', 'March', '-reference'],
        ['Stored on', 'April', '-storedOn'],
      ],
    ],
    [
      '/write-offs?tab=inactive',
      'inactive-debtors',
      [
        ['Name', 'Cas', 'name'],
        ['Name', 'Dora', '-name'],
      ],
    ],
    [
      '/write-offs?tab=history',
      'write-offs-list',
      [
        ['Amount', 'Cas', '-amount'],
        ['Date', 'Gert', '-date'],
        ['Person', 'Cas', 'person'],
        ['Number', 'Gert', '-number'],
      ],
    ],
    [
      '/administrative-costs?tab=handed-out',
      'administrative-costs-handed-out',
      [
        ['Amount', 'Kees', '-amount'],
        ['Person', 'Jet', 'person'],
        ['Person', 'Kees', '-person'],
        ['Handed out on', 'Jet', '-handedOutOn'],
      ],
    ],
  ])('sorts %s and keeps it in the URL', async (path, testId, steps) => {
    const { search } = await open(path);
    await until(() => expect(firstRow(testId)).toContain('€'));
    for (const [column, first, param] of steps) {
      await press(list(testId).querySelector('thead')!, column);
      await until(() => expect(search().sort, column).toBe(param));
      expect(firstRow(testId), column).toContain(first);
    }
  });
});

describe('paging and filters', () => {
  const many = <T extends object>(row: T, count: number) =>
    Array.from({ length: count }, (_, index) => ({ ...row, id: index + 1 }));

  it.each<[string, string, string, ListPath, object[]]>([
    ['/debt-and-fines', 'rounds', 'fine-rounds', '/fines/handouts', many(ROUNDS[0]!, 21)],
    ['/debt-and-fines', 'reports', 'debt-reports', '/fines/reports', many(REPORTS[0]!, 21)],
    [
      '/write-offs',
      'inactive',
      'inactive-debtors',
      '/balances/all?active=false',
      many(INACTIVE[0]!, 21),
    ],
    ['/write-offs', 'history', 'write-offs-list', '/write-offs', many(WRITE_OFFS[0]!, 21)],
    [
      '/administrative-costs',
      'handed-out',
      'administrative-costs-handed-out',
      '/inactive-administrative-costs',
      many(COSTS[0]!, 21),
    ],
  ])('pages %s: %s through the URL', async (screen, tab, testId, path, rows) => {
    startServer({ [path]: rows });
    const { search } = await open(`${screen}?tab=${tab}`);
    await until(() => expect(list(testId).textContent).toContain('Page 1 of 2'));
    await press(list(testId), 'Next');
    await until(() => expect(list(testId).textContent).toContain('Page 2 of 2'));
    expect(search()).toEqual({ tab, page: '2' });
    expect(list(testId).querySelectorAll('tbody tr')).toHaveLength(1);
    await press(list(testId), 'Previous');
    await until(() => expect(search()).toEqual({ tab }));
  });

  it.each([
    ['/write-offs', 'history', 'write-offs-list', 'name=cas&from=2026-01-01&till=2026-04-01'],
    ['/administrative-costs', 'handed-out', 'administrative-costs-handed-out', 'name=jet'],
  ])('clears the filters of %s: %s', async (screen, tab, testId, filters) => {
    const { search } = await open(`${screen}?tab=${tab}&${filters}`);
    await until(() => expect(list(testId).querySelectorAll('tbody tr')).toHaveLength(1));
    await press(list(testId), 'Clear filters');
    await until(() => expect(list(testId).querySelectorAll('tbody tr')).toHaveLength(2));
    expect(search()).toEqual({ tab });
  });
});

describe('the filters of the active debtors', () => {
  it.each([
    ['Has unpaid fines', 'hasFine'],
    ['Hide debts under €5', 'hideSmall'],
  ])('keeps "%s" in the URL', async (label, key) => {
    const { search } = await open('/debt-and-fines?tab=debtors&page=2');
    await until(() => expect(firstRow('active-debtors')).toContain('Anna Berg'));
    const { htmlFor } = [...document.querySelectorAll('label')].find(
      ({ textContent }) => textContent === label,
    )!;
    await act(async () => document.getElementById(htmlFor)!.click());
    await until(() => expect(search()).toEqual({ tab: 'debtors', [key]: 'true' }));
    await until(() => expect(firstRow('active-debtors')).toContain('Anna Berg'));
  });
});

describe('sorting the people of a round', () => {
  it('sorts the administrative costs wizard and keeps the people when going back', async () => {
    failing = true;
    await open('/administrative-costs/new', [
      ...TREASURER,
      'create:InactiveAdministrativeCost',
      'notify:InactiveAdministrativeCost',
    ]);
    const notification = 'administrative-costs-notification';
    await until(() => expect(button(document, 'Try again').disabled).toBe(false));
    failing = false;
    await press(document, 'Try again');
    await until(() => expect(firstRow(notification)).toContain('Jet Berg'));
    await press(list(notification), 'Last activity');
    expect(firstRow(notification)).toContain('Kees Berg');
    await press(list(notification), 'Balance');
    const byBalance = firstRow(notification);
    await press(list(notification), 'Balance');
    expect(firstRow(notification)).not.toBe(byBalance);

    await press(document, 'Continue');
    const handout = 'administrative-costs-handout';
    await until(() => expect(button(document, 'Try again').disabled).toBe(false));
    await press(document, 'Try again');
    await until(() => expect(firstRow(handout)).toContain('Jet Berg'));
    await press(list(handout), 'Costs');
    expect(firstRow(handout)).toContain('Kees Berg');
    await act(async () =>
      document.querySelector<HTMLElement>('nav[aria-label="Progress"] button')!.click(),
    );
    await until(() => expect(list(notification).textContent).toContain('2 of 2 selected'));
  });

  it('sorts the fines of a past round', async () => {
    await open('/debt-and-fines/fine-rounds/2');
    const fines = 'fine-round-fines';
    await until(() => expect(firstRow(fines)).toContain('Anna Berg'));
    await press(list(fines), 'Fine');
    expect(firstRow(fines)).toContain('Bram Berg');
    await press(list(fines), 'Balance on previous date');
    const byBalance = firstRow(fines);
    await press(list(fines), 'Balance on previous date');
    expect(firstRow(fines)).not.toBe(byBalance);
  });
});

describe('loading again after a failure', () => {
  it.each([
    ['/debt-and-fines?tab=debtors', 'active-debtors', 'Anna'],
    ['/debt-and-fines?tab=rounds', 'fine-rounds', 'Ada'],
    ['/debt-and-fines?tab=reports', 'debt-reports', 'April'],
    ['/write-offs?tab=inactive', 'inactive-debtors', 'Cas'],
    ['/write-offs?tab=history', 'write-offs-list', 'Gert'],
    ['/administrative-costs?tab=handed-out', 'administrative-costs-handed-out', 'Jet'],
    ['/administrative-costs?tab=reports', 'debt-reports', 'April'],
  ])('recovers %s', async (path, testId, first) => {
    failing = true;
    await open(path);
    await until(() => expect(list(testId).textContent).toContain('Could not load'));
    failing = false;
    await press(list(testId), 'Try again');
    await until(() => expect(firstRow(testId)).toContain(first));
  });
});

describe('opening a row', () => {
  it.each([
    ['/debt-and-fines?tab=rounds', 'fine-rounds', '/debt-and-fines/fine-rounds/2'],
    ['/debt-and-fines?tab=reports', 'debt-reports', '/debt-and-fines/reports/13'],
    ['/write-offs?tab=history', 'write-offs-list', '/write-offs/8'],
    ['/administrative-costs?tab=reports', 'debt-reports', '/administrative-costs/reports/13'],
  ])('goes from %s: %s to %s', async (from, testId, target) => {
    const { path } = await open(from);
    await until(() => expect(firstRow(testId)).toContain('€'));
    await act(async () =>
      list(testId).querySelector<HTMLElement>('tbody tr td:last-child')!.click(),
    );
    await until(() => expect(path()).toBe(target));
  });
});
