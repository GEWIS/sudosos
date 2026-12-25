// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type PayoutRequestResponse,
  type PermissionEntry,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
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
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { navItems, registerRoutes } from '../routes';
import { MemberPayoutDetailView } from './MemberPayoutDetailView';
import { MemberPayoutsDirectoryView } from './MemberPayoutsDirectoryView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createSudososI18n(authLocales, {
  en: { 'member-payouts': en },
  nl: { 'member-payouts': nl },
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

function makeSession(userId: number, permissions: PermissionEntry[]): AuthenticationResponse {
  return {
    token: makeToken(userId),
    acceptedToS: 'ACCEPTED',
    user: {
      id: userId,
      firstName: 'Ada',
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
              relations: [
                {
                  relation: entry.relation,
                  attributes: [...entry.attributes],
                },
              ],
            },
          ],
        })),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

const FULL_TREASURER_PERMS: PermissionEntry[] = [
  { action: 'get', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
  { action: 'create', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
  { action: 'update', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
  { action: 'get', relation: 'all', resource: 'User', attributes: ['id', 'firstName', 'lastName'] },
  { action: 'get', relation: 'all', resource: 'Balance', attributes: ['*'] },
];

const SAMPLE_DETAIL: PayoutRequestResponse = {
  id: 12,
  createdAt: '2026-03-01T12:00:00.000Z',
  updatedAt: '2026-03-01T12:00:00.000Z',
  requestedBy: { id: 7, firstName: 'Bram', lastName: 'Berg' },
  amount: { amount: 2500, currency: 'EUR', precision: 2 },
  status: 'CREATED',
  bankAccountName: 'B. Berg',
  bankAccountNumber: 'NL22ABNA0528195913',
  closeAccount: false,
  statuses: [
    {
      id: 1,
      createdAt: '2026-03-01T12:00:00.000Z',
      updatedAt: '2026-03-01T12:00:00.000Z',
      state: 'CREATED',
      changedBy: { id: 7, firstName: 'Bram', lastName: 'Berg' },
    },
  ],
};

let activeRoot: Root | null = null;
let activeContainer: HTMLDivElement | null = null;

async function flush(turns = 6) {
  for (let i = 0; i < turns; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function renderRouted(initialPath: string, session: AuthenticationResponse) {
  setTokenInStorage(session.token);
  const client = createSudososQueryClient();
  const root = createRootRoute({ component: Outlet });
  const list = createRoute({
    getParentRoute: () => root,
    path: '/member-payouts',
    component: MemberPayoutsDirectoryView,
  });
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/member-payouts/$payoutId',
    component: MemberPayoutDetailView,
  });
  const user = createRoute({
    getParentRoute: () => root,
    path: '/users/$userId',
    component: () => <div>User page</div>,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, detail, user]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });

  activeContainer = document.createElement('div');
  document.body.append(activeContainer);
  activeRoot = createRoot(activeContainer);

  await act(async () => {
    activeRoot!.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={session} queryClient={client}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  await flush();
  return activeContainer;
}

function findButton(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(async () => {
  if (activeRoot) {
    await act(async () => {
      activeRoot!.unmount();
    });
    activeRoot = null;
  }
  activeContainer?.remove();
  activeContainer = null;
  clearTokenInStorage();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MemberPayoutsDirectoryView', () => {
  it('lists payout requests and toggles status filter chips in the URL', async () => {
    const calls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        calls.push(url);
        return Response.json({
          _pagination: { take: 20, skip: 0, count: 1 },
          records: [
            {
              id: 12,
              createdAt: '2026-03-01T12:00:00.000Z',
              updatedAt: '2026-03-01T12:00:00.000Z',
              requestedBy: { id: 7, firstName: 'Bram', lastName: 'Berg' },
              amount: { amount: 2500, currency: 'EUR', precision: 2 },
              status: 'CREATED',
              closeAccount: false,
            },
          ],
        });
      }),
    );

    const container = await renderRouted('/member-payouts', makeSession(1, FULL_TREASURER_PERMS));
    await vi.waitFor(() => {
      expect(container.textContent).toContain('SDS-PR-0012');
    });

    const pendingChip = findButton(container, 'Pending');
    expect(pendingChip).toBeDefined();
    await act(async () => {
      pendingChip!.click();
    });

    await vi.waitFor(() => {
      expect(calls.some((u) => u.searchParams.getAll('status').includes('CREATED'))).toBe(true);
    });
  });

  it('shows no-access state and fires zero API calls without get:all:PayoutRequest', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const container = await renderRouted('/member-payouts', makeSession(1, []));
    expect(container.textContent).toContain('No access to member payouts');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('MemberPayoutDetailView', () => {
  it('does not read the account of the requester for a read-only PayoutRequest role', async () => {
    const paths: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        paths.push(url.pathname);
        return Response.json({
          ...SAMPLE_DETAIL,
          status: 'APPROVED',
          approvedBy: { id: 2, firstName: 'Ada', lastName: 'Admin' },
        });
      }),
    );

    const readOnlyPerms: PermissionEntry[] = [
      { action: 'get', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
    ];
    const container = await renderRouted('/member-payouts/12', makeSession(1, readOnlyPerms));

    await vi.waitFor(() => {
      expect(container.textContent).toContain('SDS-PR-0012');
    });
    expect(findButton(container, 'Download PDF')).toBeDefined();
    expect(findButton(container, 'Approve payout')).toBeUndefined();
    expect(findButton(container, 'Deny payout')).toBeUndefined();
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(/\/payout-requests\/12$/);
  });

  it('approves a pending payout request through the confirmation dialog', async () => {
    let approved = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith('/payout-requests/12/approve') && request.method === 'POST') {
          approved = true;
          return Response.json({
            ...SAMPLE_DETAIL,
            status: 'APPROVED',
            approvedBy: { id: 1, firstName: 'Ada', lastName: 'Treasurer' },
          });
        }
        if (url.pathname.endsWith('/payout-requests/12')) {
          return Response.json(
            approved
              ? {
                  ...SAMPLE_DETAIL,
                  status: 'APPROVED',
                  approvedBy: { id: 1, firstName: 'Ada', lastName: 'Treasurer' },
                }
              : SAMPLE_DETAIL,
          );
        }
        if (url.pathname.endsWith('/users/7')) {
          return Response.json({
            id: 7,
            firstName: 'Bram',
            lastName: 'Berg',
            type: 'MEMBER',
            active: false,
            deleted: false,
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const container = await renderRouted('/member-payouts/12', makeSession(1, FULL_TREASURER_PERMS));
    await vi.waitFor(() => {
      const approveButton = findButton(container, 'Approve payout');
      expect(approveButton).toBeDefined();
      expect(approveButton!.disabled).toBe(false);
    });

    await act(async () => {
      findButton(container, 'Approve payout')!.click();
    });

    await vi.waitFor(() => {
      expect(findButton(document.body, 'Confirm approval')).toBeDefined();
    });
    await act(async () => {
      findButton(document.body, 'Confirm approval')!.click();
    });

    await vi.waitFor(() => {
      expect(findButton(container, 'Download PDF')).toBeDefined();
    });
  });

  it('shows a changed balance and only approves the new amount after a second confirmation', async () => {
    let balance = 4250;
    let status: PayoutRequestResponse['status'] = 'CREATED';
    const approvals: unknown[] = [];
    const current = () => ({
      ...SAMPLE_DETAIL,
      status,
      closeAccount: true,
      amount: { amount: balance, currency: 'EUR', precision: 2 },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith('/approve')) {
          const body = (await request.json()) as { amount: { amount: number } };
          approvals.push(body);
          if (body.amount.amount !== balance) {
            return Response.json({ code: 'AMOUNT_CHANGED' }, { status: 409 });
          }
          status = 'APPROVED';
          return Response.json(current());
        }
        if (url.pathname.endsWith('/payout-requests/12')) return Response.json(current());
        return Response.json({}, { status: 404 });
      }),
    );
    const container = await renderRouted('/member-payouts/12', makeSession(1, FULL_TREASURER_PERMS));
    await vi.waitFor(() => {
      expect(findButton(container, 'Approve payout')).toBeDefined();
    });
    expect(container.textContent).toContain('Approving this request also closes the account.');
    await act(async () => {
      findButton(container, 'Approve payout')!.click();
    });
    const dialog = () => document.querySelector('[role="dialog"]');
    expect(dialog()?.textContent).toContain('This also closes the account.');
    expect(dialog()?.textContent).not.toContain('The balance changed.');

    balance = 3250;
    await act(async () => {
      findButton(document.body, 'Confirm approval')!.click();
    });
    await vi.waitFor(() => {
      expect(dialog()?.textContent).toContain('The balance changed.');
      expect(dialog()?.textContent).toMatch(/32[.,]50/);
      expect(findButton(document.body, 'Confirm approval')?.disabled).toBe(false);
    });
    expect(approvals).toHaveLength(1);

    await act(async () => {
      findButton(document.body, 'Confirm approval')!.click();
    });
    await vi.waitFor(() => {
      expect(dialog()).toBeNull();
      expect(findButton(container, 'Download PDF')).toBeDefined();
    });
    expect(approvals).toEqual([
      { amount: { amount: 4250, currency: 'EUR', precision: 2 } },
      { amount: { amount: 3250, currency: 'EUR', precision: 2 } },
    ]);
  });

  it('shows not-found state on 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { code: 'PAYOUT_REQUEST_NOT_FOUND', message: 'Unknown payout request ID.' },
          { status: 404 },
        ),
      ),
    );

    const container = await renderRouted(
      '/member-payouts/999999',
      makeSession(1, FULL_TREASURER_PERMS),
    );
    await vi.waitFor(() => {
      expect(container.textContent).toContain('Payout request not found');
    });
  });

  it('handles deny, cancel own request, action error, copy fields, failed retry, and invalid ID', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
    let currentState: PayoutRequestResponse['status'] = 'CREATED';
    let failNextAction = true;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith('/payout-requests/12/deny') && request.method === 'POST') {
          if (failNextAction) {
            failNextAction = false;
            return Response.json({ code: 'INVALID_STATE_TRANSITION' }, { status: 409 });
          }
          currentState = 'DENIED';
          return Response.json({ ...SAMPLE_DETAIL, status: currentState });
        }
        if (url.pathname.endsWith('/payout-requests/12/cancel') && request.method === 'POST') {
          currentState = 'CANCELLED';
          return Response.json({ ...SAMPLE_DETAIL, status: currentState });
        }
        if (url.pathname.endsWith('/payout-requests/12')) {
          return Response.json({ ...SAMPLE_DETAIL, status: currentState });
        }
        if (url.pathname.endsWith('/users/7')) {
          return Response.json({
            id: 7,
            firstName: 'Bram',
            lastName: 'Berg',
            type: 'MEMBER',
            active: true,
            deleted: false,
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const ownPerms: PermissionEntry[] = [
      ...FULL_TREASURER_PERMS,
      { action: 'update', relation: 'own', resource: 'PayoutRequest', attributes: ['*'] },
    ];
    const container = await renderRouted('/member-payouts/12', makeSession(7, ownPerms));
    await vi.waitFor(() => {
      expect(findButton(container, 'Deny payout')).toBeDefined();
      expect(findButton(container, 'Cancel request')).toBeDefined();
    });

    for (const copyLabel of ['Copy Reference', 'Copy Account holder', 'Copy IBAN']) {
      const btn = container.querySelector(`button[aria-label="${copyLabel}"]`) as HTMLButtonElement;
      await act(async () => {
        btn.click();
      });
    }

    await act(async () => {
      findButton(container, 'Deny payout')!.click();
    });
    await vi.waitFor(() => {
      expect(findButton(document.body, 'Cancel')).toBeDefined();
    });
    await act(async () => {
      findButton(document.body, 'Cancel')!.click();
    });

    await act(async () => {
      findButton(container, 'Deny payout')!.click();
    });
    await vi.waitFor(() => {
      expect(findButton(document.body, 'Confirm denial')).toBeDefined();
    });
    await act(async () => {
      findButton(document.body, 'Confirm denial')!.click();
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain('This payout request is no longer pending.');
    });

    await act(async () => {
      findButton(container, 'Cancel request')!.click();
    });
    await vi.waitFor(() => {
      expect(findButton(document.body, 'Confirm cancellation')).toBeDefined();
    });
    await act(async () => {
      findButton(document.body, 'Confirm cancellation')!.click();
    });
    await vi.waitFor(() => {
      expect(findButton(container, 'Cancel request')).toBeUndefined();
    });
  });

  it('shows failed state with retry and no-access state on 403 or invalid ID', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) return Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
        return Response.json({ code: 'INSUFFICIENT_PERMISSIONS' }, { status: 403 });
      }),
    );

    const container = await renderRouted('/member-payouts/12', makeSession(1, FULL_TREASURER_PERMS));
    await vi.waitFor(() => {
      expect(findButton(container, 'Try again')).toBeDefined();
    });
    await act(async () => {
      findButton(container, 'Try again')!.click();
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain('No access to member payouts');
    });

    await act(async () => {
      activeRoot?.unmount();
    });
    activeRoot = null;
    activeContainer?.remove();
    activeContainer = null;

    const badIdContainer = await renderRouted(
      '/member-payouts/not-a-number',
      makeSession(1, FULL_TREASURER_PERMS),
    );
    await vi.waitFor(() => {
      expect(badIdContainer.textContent).toContain('Payout request not found');
    });
  });

  it('wires directory filters, pagination, retry, create dialog, and route tree factory', async () => {
    let failFirst = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname.endsWith('/payout-requests')) {
          if (failFirst) {
            failFirst = false;
            return Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
          }
          return Response.json({
            records: [SAMPLE_DETAIL],
            _pagination: { take: 20, skip: 0, count: 1 },
          });
        }
        return Response.json({ records: [], _pagination: { take: 15, skip: 0, count: 0 } });
      }),
    );

    const rootRoute = createRootRoute({ component: Outlet });
    const featureRoutes = registerRoutes({
      authenticated: rootRoute as unknown as Parameters<typeof registerRoutes>[0]['authenticated'],
    } as Parameters<typeof registerRoutes>[0]);
    expect(navItems[0]!.isAllowed({ can: () => true } as never)).toBe(true);
    const router = createRouter({
      routeTree: rootRoute.addChildren([...featureRoutes.authenticated]),
      history: createMemoryHistory({ initialEntries: ['/member-payouts'] }),
    });
    const session = makeSession(1, FULL_TREASURER_PERMS);
    setTokenInStorage(session.token);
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
    await flush();

    await vi.waitFor(() => {
      expect(findButton(container, 'Try again')).toBeDefined();
    });
    await act(async () => {
      findButton(container, 'Try again')!.click();
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain('SDS-PR-0012');
    });

    await act(async () => {
      findButton(container, 'Pending')!.click();
    });
    await flush();

    const dateInputs = Array.from(container.querySelectorAll('input[placeholder="dd/mm/yyyy"]')) as HTMLInputElement[];
    for (const [idx, val] of ['2026-03-01', '2026-03-10'].entries()) {
      const inp = dateInputs[idx]!;
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      await act(async () => {
        desc?.set?.call(inp, val);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    await flush();

    await act(async () => {
      findButton(container, 'Clear filters')!.click();
    });
    await flush();

    const pageSizeSelect = container.querySelector('select') as HTMLSelectElement | null;
    if (pageSizeSelect) {
      const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
      await act(async () => {
        desc?.set?.call(pageSizeSelect, '50');
        pageSizeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flush();
    }

    await act(async () => {
      findButton(container, 'New payout request')!.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
    await act(async () => {
      findButton(document.body, 'Cancel')!.click();
    });
    await flush();

    const firstRow = container.querySelector('tbody tr') as HTMLTableRowElement;
    await act(async () => {
      firstRow.click();
    });
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe('/member-payouts/12');
    });
  });
});
