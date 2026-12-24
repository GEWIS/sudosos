// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type BaseUserResponse,
  type InactiveAdministrativeCostResponse,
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
import { parseDebtSearch } from '../../hooks/search.pure';
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';
import { AdministrativeCostsWizardView } from '../../views/AdministrativeCostsWizardView';
import { AdministrativeCostsTab } from './AdministrativeCostsTab';

const i18n = createSudososI18n(authLocales, {
  en: { 'debt-and-fines': en },
  nl: { 'debt-and-fines': nl },
});

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

const candidate = (id: number, firstName: string, lastName: string, cents: number) => ({
  id,
  firstName,
  lastName,
  balance: euros(cents),
  lastActivityAt: '2023-05-04T12:00:00.000Z',
  chargeAmount: euros(Math.min(cents, 1000)),
});

const HANNA = candidate(11, 'Hanna', 'Haan', 2500);
const OLAF = candidate(12, 'Olaf', 'Olie', 3000);
const JET = candidate(21, 'Jet', 'Jansen', 400);
const KEES = candidate(22, 'Kees', 'Kool', 3000);
const MILA = candidate(23, 'Mila', 'Mol', 600);

function fee(
  id: number,
  from: BaseUserResponse,
  cents: number,
  reported = false,
): InactiveAdministrativeCostResponse {
  return {
    id,
    createdAt: '2026-03-02T12:00:00.000Z',
    from,
    amount: euros(cents),
    reported,
  } as InactiveAdministrativeCostResponse;
}

interface Server {
  notification: BaseUserResponse[];
  handout: BaseUserResponse[];
  fees: InactiveAdministrativeCostResponse[];
  onNotify: (userIds: number[]) => Response;
  onHandout: (userIds: number[]) => Response;
  onDelete: (id: number) => Response;
  failNotificationList: boolean;
  feeQueries: URLSearchParams[];
}

function startServer(overrides: Partial<Server> = {}): Server {
  const server: Server = {
    notification: [HANNA, OLAF],
    handout: [JET, KEES, MILA],
    fees: [],
    onNotify: () => new Response(null, { status: 204 }),
    onHandout: () => Response.json([], { status: 201 }),
    onDelete: () => new Response(null, { status: 204 }),
    failNotificationList: false,
    feeQueries: [],
    ...overrides,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const skip = Number(url.searchParams.get('skip') ?? 0);
      const take = Number(url.searchParams.get('take') ?? 50);
      if (url.pathname.endsWith('/eligible-users')) {
        const notification = url.searchParams.get('notification') === 'true';
        if (notification && server.failNotificationList) return Response.json({}, { status: 500 });
        const users = notification ? server.notification : server.handout;
        return Response.json({
          _pagination: { take, skip, count: users.length },
          records: users.slice(skip, skip + take),
          administrativeCostValue: euros(1000),
        });
      }
      if (url.pathname.endsWith('/inactive-administrative-costs/notify')) {
        return server.onNotify(((await request.json()) as { userIds: number[] }).userIds);
      }
      if (url.pathname.endsWith('/inactive-administrative-costs/handout')) {
        return server.onHandout(((await request.json()) as { userIds: number[] }).userIds);
      }
      if (url.pathname.endsWith('/reports')) {
        return Response.json({ _pagination: { take, skip, count: 0 }, records: [] });
      }
      if (request.method === 'DELETE') {
        return server.onDelete(Number(url.pathname.split('/').at(-1)));
      }
      if (url.pathname.endsWith('/inactive-administrative-costs')) {
        server.feeQueries.push(url.searchParams);
        return Response.json({
          _pagination: { take, skip, count: server.fees.length },
          records: server.fees.slice(skip, skip + take),
        });
      }
      return Response.json({}, { status: 404 });
    }),
  );
  return server;
}

function makeSession(actions: string[]): AuthenticationResponse {
  const token = `${btoa('{"alg":"none"}')}.${btoa(
    JSON.stringify({
      user: { id: 1 },
      acceptedToS: 'ACCEPTED',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  )}.sig`;
  return {
    token,
    acceptedToS: 'ACCEPTED',
    user: { id: 1, firstName: 'Ada', lastName: 'Treasurer', type: 'MEMBER', active: true },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'SudoSOS - BAC PM',
        systemDefault: false,
        permissions: [
          {
            entity: 'InactiveAdministrativeCost',
            actions: actions.map((action) => ({
              action,
              relations: [{ relation: 'all', attributes: ['*'] }],
            })),
          },
        ],
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

const TREASURER = ['get', 'create', 'notify', 'delete'];

let activeRoot: Root | null = null;

const WIZARD_PATH = '/debt-and-fines/administrative-costs/new';

async function renderAt(
  path: string,
  actions = TREASURER,
  rawSearch: Record<string, unknown> = {},
) {
  const session = makeSession(actions);
  setTokenInStorage(session.token);
  const root = createRootRoute({ component: Outlet });
  const tab = createRoute({
    getParentRoute: () => root,
    path: '/debt-and-fines',
    component: () => (
      <AdministrativeCostsTab
        onSearchChange={() => {}}
        search={parseDebtSearch({ tab: 'administrative-costs', ...rawSearch })}
        trail={[]}
      />
    ),
  });
  const wizard = createRoute({
    getParentRoute: () => root,
    path: WIZARD_PATH,
    component: AdministrativeCostsWizardView,
  });
  const router = createRouter({
    routeTree: root.addChildren([tab, wizard]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const container = document.createElement('div');
  document.body.append(container);
  activeRoot = createRoot(container);
  await act(async () => {
    activeRoot!.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={session} queryClient={createSudososQueryClient()}>
          <RouterProvider router={router} />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
  await waitForAct(() => {
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect(container.textContent).not.toBe('');
  });
}

const renderTab = (actions?: string[], rawSearch?: Record<string, unknown>) =>
  renderAt('/debt-and-fines', actions, rawSearch);

const renderWizard = (actions?: string[]) => renderAt(WIZARD_PATH, actions);

async function continueTo(name: 'handout' | 'confirm') {
  await click(document, 'Continue');
  await waitForAct(() => {
    expect(card(name)).not.toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
}

async function waitForAct(check: () => void) {
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setImmediate(resolve));
    });
    check();
  });
}

const card = (name: 'actions' | 'notification' | 'handout' | 'confirm' | 'done' | 'handed-out') =>
  document.querySelector<HTMLElement>(`[data-testid="administrative-costs-${name}"]`)!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

function button(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === name,
  );
}

async function click(root: ParentNode, name: string) {
  const target = button(root, name);
  expect(target, name).toBeDefined();
  await act(async () => {
    target!.click();
  });
}

function rowOf(root: ParentNode, name: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('tbody tr')].find((row) =>
    row.textContent?.includes(name),
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(async () => {
  await act(async () => {
    activeRoot?.unmount();
  });
  activeRoot = null;
  document.body.replaceChildren();
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

describe('AdministrativeCostsWizardView', () => {
  it('notifies and hands out in one confirmation, without the unchecked people', async () => {
    const sent: Array<[string, number[]]> = [];
    const server = startServer({
      onHandout: (userIds) => {
        sent.push(['handout', userIds]);
        return Response.json([fee(1, JET, 400)], { status: 201 });
      },
      onNotify: (userIds) => {
        sent.push(['notify', userIds]);
        server.notification = [OLAF];
        return new Response(null, { status: 204 });
      },
    });
    await renderWizard();

    await click(card('notification'), 'Select Olaf Olie');
    expect(card('notification').textContent).toContain('1 of 2 selected');
    await continueTo('handout');
    expect(card('handout').textContent).toContain('3 of 3 selected, €20,00');
    expect(rowOf(card('handout'), 'Kees Kool')!.textContent).toContain('May 4, 2023€30,00€10,00');
    await click(card('handout'), 'Select Kees Kool');
    await continueTo('confirm');
    expect(sent).toEqual([]);
    expect(card('confirm').textContent).toContain(
      'Notify 1 person and take €10,00 in total from 2 people',
    );
    expect(card('confirm').textContent).toContain('The costs are €10,00 per person.');
    expect(card('confirm').textContent).toContain('nobody goes below €0');
    await click(card('confirm'), 'Notify and hand out');

    await waitForAct(() => expect(card('done')).not.toBeNull());
    expect(sent).toEqual([
      ['handout', [JET.id, MILA.id]],
      ['notify', [HANNA.id]],
    ]);
    expect(card('done').textContent).toContain('The notifications were sent.');
    expect(card('done').textContent).toContain('Costs handed out to 1 person, €4,00 in total.');
    expect(card('done').textContent).toContain('1 person was skipped');
  });

  it('never adds someone who joins the notification list after that step', async () => {
    const notified: number[][] = [];
    const server = startServer({
      notification: [HANNA],
      handout: [],
      onNotify: (userIds) => {
        notified.push(userIds);
        return new Response(null, { status: 204 });
      },
    });
    await renderWizard();
    await continueTo('handout');
    server.notification = [HANNA, OLAF];
    await continueTo('confirm');
    await click(card('confirm'), 'Send notifications');

    await waitForAct(() => expect(card('done')).not.toBeNull());
    expect(notified).toEqual([[HANNA.id]]);
  });

  it('keeps both selections when going back', async () => {
    startServer();
    await renderWizard();
    await click(card('notification'), 'Select Olaf Olie');
    await continueTo('handout');
    await click(card('handout'), 'Select Jet Jansen');
    await click(document, 'Back');
    await waitForAct(() => expect(card('notification').textContent).toContain('1 of 2 selected'));
    await continueTo('handout');
    expect(card('handout').textContent).toContain('2 of 3 selected, €16,00');
  });

  it('has nothing to confirm when nobody is selected', async () => {
    startServer({ notification: [], handout: [] });
    await renderWizard();
    await continueTo('handout');
    await continueTo('confirm');
    expect(card('confirm').textContent).toContain('Notify nobody and hand out no costs');
    expect(button(card('confirm'), 'Hand out costs')!.disabled).toBe(true);
  });

  it.each([
    [400, 'Nothing was handed out and nobody was notified'],
    [502, 'It is unknown whether the costs were handed out'],
  ])('notifies nobody and explains a handout that ended in %s', async (status, message) => {
    const onNotify = vi.fn(() => new Response(null, { status: 204 }));
    startServer({ onHandout: () => Response.json({}, { status }), onNotify });
    await renderWizard();
    await continueTo('handout');
    await continueTo('confirm');
    await click(card('confirm'), 'Notify and hand out');

    await waitForAct(() => expect(card('confirm').textContent).toContain(message));
    expect(onNotify).not.toHaveBeenCalled();
    expect(button(card('confirm'), 'Notify and hand out')!.disabled).toBe(false);
  });

  it('sends only failed notifications again, without a second handout', async () => {
    const onHandout = vi.fn(() => Response.json([fee(1, JET, 400)], { status: 201 }));
    let fails = true;
    const server = startServer({
      handout: [JET],
      onHandout,
      onNotify: () => {
        if (fails) return Response.json({}, { status: 500 });
        server.notification = [OLAF];
        return new Response(null, { status: 204 });
      },
    });
    await renderWizard();
    await continueTo('handout');
    await continueTo('confirm');
    await click(card('confirm'), 'Notify and hand out');
    await waitForAct(() =>
      expect(card('done')?.textContent).toContain('2 people still need a notification.'),
    );
    expect(card('done').textContent).toContain('Costs handed out to 1 person, €4,00 in total.');

    fails = false;
    await click(card('done'), 'Send notifications again');
    await waitForAct(() =>
      expect(card('done').textContent).toContain(
        '1 person could not be emailed and is listed again next time.',
      ),
    );
    expect(onHandout).toHaveBeenCalledTimes(1);
  });

  it('says the notifications were sent when the list cannot be checked afterwards', async () => {
    const server = startServer({
      handout: [],
      onNotify: () => {
        server.failNotificationList = true;
        return new Response(null, { status: 204 });
      },
    });
    await renderWizard();
    await continueTo('handout');
    await continueTo('confirm');
    await click(card('confirm'), 'Send notifications');
    await waitForAct(() =>
      expect(card('done')?.textContent).toContain(
        'it could not be checked whether everyone was emailed',
      ),
    );
  });

  it('stays on confirm when a notification-only run fails with 400', async () => {
    startServer({
      handout: [],
      onNotify: () => Response.json({ valid: false, errors: [] }, { status: 400 }),
    });
    await renderWizard();
    await continueTo('handout');
    await continueTo('confirm');
    await click(card('confirm'), 'Send notifications');
    await waitForAct(() =>
      expect(card('confirm').textContent).toContain(
        'Nothing was handed out and nobody was notified',
      ),
    );
    expect(card('done')).toBeNull();
  });

  it('refuses someone who may only do one of the two steps', async () => {
    startServer();
    await renderWizard(['get', 'notify']);
    expect(document.body.textContent).toContain('You cannot start administrative costs');
    expect(card('notification')).toBeNull();
  });
});

describe('AdministrativeCostsTab', () => {
  it('shows an error and retries when waiting accounts fail to load', async () => {
    const server = startServer({ failNotificationList: true });
    await renderTab();
    await waitForAct(() =>
      expect(card('actions').textContent).toContain('Could not load waiting accounts.'),
    );
    server.failNotificationList = false;
    await click(card('actions'), 'Try again');
    await waitForAct(() =>
      expect(card('actions').textContent).toContain('2 to notify, 3 for the handout (€20,00)'),
    );
  });

  it('says how many people are waiting and links to the wizard', async () => {
    startServer();
    await renderTab();
    expect(card('actions').textContent).toContain('2 to notify, 3 for the handout (€20,00)');
    expect(card('actions').querySelector('a')!.getAttribute('href')).toBe(WIZARD_PATH);
  });

  it('deletes costs after naming the person and amount, and removes the row', async () => {
    const server = startServer({
      fees: [fee(1, JET, 400), fee(2, KEES, 1000)],
      onDelete: (id) => {
        server.fees = server.fees.filter((candidate) => candidate.id !== id);
        return new Response(null, { status: 204 });
      },
    });
    await renderTab();

    await click(card('handed-out'), 'Delete costs of €10,00 for Kees Kool');
    expect(dialog()!.textContent).toContain('administrative costs of €10,00 for Kees Kool');
    expect(dialog()!.textContent).toContain('This cannot be undone');
    expect(dialog()!.textContent).toContain('The amount goes back to their balance');
    expect(dialog()!.textContent).toContain('No email is sent.');
    await click(dialog()!, 'Delete costs');

    await waitForAct(() => expect(dialog()).toBeNull());
    expect(rowOf(card('handed-out'), 'Kees Kool')).toBeUndefined();
    expect(rowOf(card('handed-out'), 'Jet Jansen')).toBeDefined();
  });

  it.each([
    ['USER_DELETED', 'This account is closed'],
    ['REPORTED_COST', 'These costs are in a stored report. Cancel that report first.'],
  ])('keeps the row and explains a deletion refused with %s', async (code, message) => {
    startServer({
      fees: [fee(2, KEES, 1000)],
      onDelete: () => Response.json({ code, message: 'Refused' }, { status: 409 }),
    });
    await renderTab();

    await click(card('handed-out'), 'Delete costs of €10,00 for Kees Kool');
    await click(dialog()!, 'Delete costs');

    await waitForAct(() => expect(dialog()!.textContent).toContain(message));
    expect(button(dialog()!, 'Delete costs')!.disabled).toBe(true);
    await click(dialog()!, 'Go back');
    expect(rowOf(card('handed-out'), 'Kees Kool')).toBeDefined();
  });

  it('does not let a reported costs be deleted and points to the reason', async () => {
    startServer({ fees: [fee(1, JET, 400), fee(2, KEES, 1000, true)] });
    await renderTab();

    const remove = button(card('handed-out'), 'Delete costs of €10,00 for Kees Kool')!;
    expect(remove.disabled).toBe(true);
    expect(rowOf(card('handed-out'), 'Kees Kool')!.textContent).toContain('In a report');
    const reason = document.getElementById(remove.getAttribute('aria-describedby')!)!;
    expect(reason.textContent).toContain('Cancel that report first.');
    expect(button(card('handed-out'), 'Delete costs of €4,00 for Jet Jansen')!.disabled).toBe(
      false,
    );
  });

  it('shows what was handed out without any action to someone who may only read', async () => {
    startServer({ fees: [fee(1, JET, 400)] });
    await renderTab(['get']);

    expect(rowOf(card('handed-out'), 'Jet Jansen')).toBeDefined();
    expect(document.body.textContent).toContain('No administrative cost reports stored yet.');
    expect(document.querySelector(`a[href="${WIZARD_PATH}"]`)).toBeNull();
    expect(button(document, 'Make report')).toBeUndefined();
    expect(button(document, 'Delete costs of €4,00 for Jet Jansen')).toBeUndefined();
    expect(document.querySelector('[role="checkbox"]')).toBeNull();
    expect(document.querySelector('[role="combobox"][aria-label="Person"]')).toBeNull();
  });

  it('shows only the fees that match the name in the URL', async () => {
    startServer({ fees: [fee(1, JET, 400), fee(2, KEES, 1000)] });
    await renderTab(TREASURER, { name: 'kool kees' });

    expect(rowOf(card('handed-out'), 'Kees Kool')).toBeDefined();
    expect(rowOf(card('handed-out'), 'Jet Jansen')).toBeUndefined();
    expect(card('handed-out').textContent).toContain('1 handout, €10,00 in total');
    expect(button(card('handed-out'), 'Clear filters')!.disabled).toBe(false);
  });
});
