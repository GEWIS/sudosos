// @vitest-environment happy-dom
import { clearTokenInStorage, configureApiClient } from '@sudosos/api';
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DebtTabProps } from '../shared/tab-props';
import { WriteOffsTab } from '../write-offs/WriteOffsTab';
import { FinesTab } from '../fines/FinesTab';
import { makeRound } from '../fine-rounds/test-kit';
import {
  ANNA,
  BRAM,
  CAS,
  makeConnectedApp,
  makeDebtor,
  makeWriteOff,
  OWN_USER_ID,
  page,
  type Grant,
} from './test-kit';

type Reply = Response | object;
interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

const TREASURER: Grant[] = [
  'get:Balance',
  'notify:Fine',
  'get:WriteOff',
  'create:WriteOff',
  'get:Transfer',
  'get:User',
];
const OWN_ROW = makeDebtor(OWN_USER_ID, 'Tess', -500, { active: false });

let calls: Call[] = [];
let root: Root | null = null;

function startServer(handle: (call: Call) => Reply | undefined) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const text = await request.text();
      const call = {
        method: request.method,
        path: url.pathname.replace('/api/v1', ''),
        query: url.searchParams,
        body: text ? (JSON.parse(text) as unknown) : undefined,
      };
      calls.push(call);
      const reply = handle(call) ?? Response.json({ code: 'NOT_STUBBED' }, { status: 500 });
      return reply instanceof Response ? reply : Response.json(reply);
    }),
  );
}

function fail(status: number, code: string) {
  return Response.json({ code, message: code }, { status });
}

async function open(
  Tab: ComponentType<DebtTabProps>,
  grants: readonly Grant[] = TREASURER,
  path = '/debt-and-fines',
) {
  const { app, router } = makeConnectedApp(Tab, path, grants);
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(app));
  return router;
}

function element(role: string, name: string): HTMLElement | undefined {
  const selector = { button: 'button', link: 'a', checkbox: '[role="checkbox"]' }[role]!;
  return [...document.querySelectorAll<HTMLElement>(selector)].find((candidate) => {
    const label = document.querySelector(`label[for="${candidate.id}"]`)?.textContent;
    return (
      (candidate.getAttribute('aria-label') ?? label ?? candidate.textContent)?.trim() === name
    );
  });
}

async function until(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => new Promise((resolve) => setImmediate(resolve)));
    assertion();
  });
}

async function click(role: string, name: string) {
  await until(() => {
    expect(element(role, name), name).toBeDefined();
    expect(element(role, name)!.hasAttribute('disabled'), name).toBe(false);
  });
  await act(async () => element(role, name)!.click());
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function shows(text: string) {
  await until(() => expect(document.body.textContent).toContain(text));
}

const dialog = () => document.querySelector('[role="dialog"]');
const dialogButton = (name: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === name);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  configureApiClient({ baseUrl: 'http://api.test' });
  calls = [];
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.replaceChildren();
  clearTokenInStorage();
  vi.unstubAllGlobals();
});

describe('FinesTab', () => {
  it('lists only active debtors with the filters of the URL and shows fines minus waivers', async () => {
    startServer(() => page([ANNA]));
    await open(FinesTab, TREASURER, '/debt-and-fines?type=MEMBER&hasFine=true&page=1');
    await shows('Anna Berg');
    const { query } = calls[0]!;
    expect(query.getAll('userTypes')).toEqual(['MEMBER']);
    expect(query.get('hasFine')).toBe('true');
    expect(query.get('active')).toBe('true');
    expect([...document.querySelectorAll('td')].map((cell) => cell.textContent)).toContain('€1,00');
    expect(document.body.textContent).not.toContain('Write off');
  });

  it('shows the last page when the page is past the end', async () => {
    startServer(() => page([ANNA]));
    await open(FinesTab, TREASURER, '/debt-and-fines?page=4');
    await shows('Anna Berg');
    await shows('Page 1 of 1 (1 total)');
  });

  it('sorts all debtors, not only the shown page, and keeps the sort in the URL', async () => {
    const others = Array.from({ length: 20 }, (_, index) =>
      makeDebtor(50 + index, `Piet${index}`, -2000 - index),
    );
    startServer(() => page([...others, makeDebtor(13, 'Aad', -100)]));
    const router = await open(FinesTab);
    await shows('Piet19 Berg');
    expect(document.body.textContent).not.toContain('Aad Berg');
    await click('button', 'Name');
    await until(() =>
      expect(document.querySelector('tbody tr')?.textContent).toContain('Aad Berg'),
    );
    expect(router.state.location.search).toEqual({ sort: 'name' });
    await click('button', 'Name');
    await until(() => expect(router.state.location.search).toEqual({ sort: '-name' }));
    expect(document.body.textContent).not.toContain('Aad Berg');
  });

  it('pages the rounds without moving the debtors', async () => {
    const rounds = Array.from({ length: 12 }, (_, index) => makeRound(index + 1, []));
    const replies: Record<string, object> = {
      '/fines/handouts': page(rounds as never),
      '/fines/reports': page([]),
    };
    startServer(({ path }) => replies[path] ?? page([ANNA]));
    const router = await open(FinesTab, [...TREASURER, 'get:Fine'], '/debt-and-fines?page=2');
    await shows('Page 1 of 3 (12 total)');
    await act(async () =>
      document
        .querySelector<HTMLElement>('nav[aria-label="Fine rounds"] button:last-child')!
        .click(),
    );
    await until(() => expect(router.state.location.search).toEqual({ page: '2', roundsPage: '2' }));
  });

  it('hides the actions, selection and name links without the grants', async () => {
    startServer(() => page([ANNA]));
    await open(FinesTab, ['get:Balance']);
    await shows('Anna Berg');
    expect(document.querySelector('[role="checkbox"]')).toBeNull();
    expect(document.querySelector('[data-testid="fines-actions"]')).toBeNull();
    expect(element('link', 'Anna Berg')).toBeUndefined();
    expect(calls.every(({ path }) => path === '/balances/all')).toBe(true);
  });

  it('emails exactly the people selected across pages', async () => {
    const others = Array.from({ length: 19 }, (_, index) => makeDebtor(50 + index, 'Piet', -1000));
    const dora = makeDebtor(13, 'Dora', -10);
    startServer(({ method }) =>
      method === 'POST' ? new Response(null, { status: 204 }) : page([ANNA, BRAM, ...others, dora]),
    );
    await open(FinesTab);
    await click('checkbox', 'Select Anna Berg');
    await click('button', 'Next');
    await click('checkbox', 'Select Dora Berg');
    await click('button', 'Email 2 selected debtors');
    expect(dialog()?.textContent).toContain('Email 2 people that their balance is negative');
    expect(dialog()?.textContent).toContain('Anna Berg, Dora Berg');
    await act(async () => dialogButton('Send email')!.click());

    await shows('Sent to everyone who is still in debt');
    expect(calls.filter(({ method }) => method === 'POST')).toMatchObject([
      { path: '/fines/notify/debt', body: { userIds: [ANNA.id, 13] } },
    ]);
    expect(element('checkbox', 'Select Dora Berg')!.getAttribute('aria-checked')).toBe('false');
    expect(element('button', 'Email all 22 debtors')).toBeDefined();
  });

  it('emails everyone in the filtered list when nobody is selected', async () => {
    startServer(({ method }) =>
      method === 'POST' ? new Response(null, { status: 204 }) : page([ANNA, BRAM]),
    );
    await open(FinesTab, TREASURER, '/debt-and-fines?hasFine=true');
    await click('button', 'Email all 2 debtors');
    expect(dialog()?.textContent).toContain('This goes to every active debtor in the list');
    await act(async () => dialogButton('Send email')!.click());
    await shows('Sent to everyone who is still in debt');
    expect(calls.find(({ method }) => method === 'POST')!.body).toEqual({
      userIds: [ANNA.id, BRAM.id],
    });
  });

  it('hides debts under €5 and neither lists, counts nor emails those people', async () => {
    startServer(({ method }) =>
      method === 'POST'
        ? new Response(null, { status: 204 })
        : page([
            makeDebtor(31, 'Over', -501),
            makeDebtor(32, 'Exact', -500),
            makeDebtor(33, 'Under', -499),
            makeDebtor(34, 'Cent', -1),
          ]),
    );
    const router = await open(FinesTab);
    await click('checkbox', 'Select Cent Berg');
    await act(async () =>
      [...document.querySelectorAll('label')]
        .find(({ textContent }) => textContent === 'Hide debts under €5')!
        .click(),
    );
    await until(() => expect(document.body.textContent).not.toContain('Under Berg'));
    expect(document.body.textContent).not.toContain('Cent Berg');
    expect(router.state.location.search).toEqual({ hideSmall: 'true' });
    await shows('2 people, €10,01 in debt');
    await click('button', 'Email all 2 debtors');
    await act(async () => dialogButton('Send email')!.click());
    await shows('Sent to everyone who is still in debt');
    expect(calls.find(({ method }) => method === 'POST')!.body).toEqual({ userIds: [31, 32] });
  });

  it('forgets the selection when a filter changes', async () => {
    startServer(() => page([ANNA]));
    await open(FinesTab);
    await click('checkbox', 'Select Anna Berg');
    expect(element('button', 'Email 1 selected debtor')).toBeDefined();
    await act(async () => document.querySelector<HTMLElement>('[role="switch"]')!.click());
    await until(() =>
      expect(element('checkbox', 'Select Anna Berg')?.getAttribute('aria-checked')).toBe('false'),
    );
    expect(element('button', 'Email 1 debtor')).toBeDefined();
  });
});

describe('WriteOffsTab', () => {
  const path = '/debt-and-fines?tab=write-offs';

  it('writes off an inactive debtor after the checkbox, never the signed-in user', async () => {
    let writtenOff = false;
    startServer(({ method, path: asked }) => {
      if (method === 'POST') {
        writtenOff = true;
        return makeWriteOff(7, 'Cas', 4800);
      }
      if (asked === '/write-offs') return page([]);
      return page(writtenOff ? [OWN_ROW] : [CAS, OWN_ROW]);
    });
    await open(WriteOffsTab, ['get:WriteOff', 'create:WriteOff', 'get:Balance'], path);
    await click('button', 'Write off debt of Cas Berg');
    expect(calls.find((call) => call.path === '/balances/all')!.query.get('active')).toBe('false');
    expect(element('button', 'Write off debt of Tess Berg')).toBeUndefined();
    expect(dialog()?.textContent).toContain('€48,00 that Cas Berg owes');
    expect(dialogButton('Write off debt')!.disabled).toBe(true);

    await click('checkbox', 'I understand this cannot be undone');
    await act(async () => dialogButton('Write off debt')!.click());

    await shows('Wrote off €48,00 for Cas Berg');
    expect(calls.find(({ method }) => method === 'POST')).toMatchObject({
      path: '/write-offs',
      body: { toId: CAS.id },
    });
    expect(dialog()).toBeNull();
    await until(() => expect(element('button', 'Write off debt of Cas Berg')).toBeUndefined());
    expect(element('link', 'Open the write-off')?.getAttribute('href')).toBe(
      '/debt-and-fines/write-offs/7',
    );
    expect(calls.filter((call) => call.path.startsWith('/users'))).toEqual([]);
  });

  it('keeps the dialog open and explains a pending top-up', async () => {
    startServer(({ method }) => (method === 'GET' ? page([CAS]) : fail(409, 'DEPOSIT_PENDING')));
    await open(WriteOffsTab, ['get:WriteOff', 'create:WriteOff', 'get:Balance'], path);
    await click('button', 'Write off debt of Cas Berg');
    await click('checkbox', 'I understand this cannot be undone');
    await act(async () => dialogButton('Write off debt')!.click());
    await until(() =>
      expect(dialog()?.textContent).toContain('A top-up for this person is being processed'),
    );
  });

  it('shows only past write-offs without the balance grant, and sends whole Amsterdam days', async () => {
    startServer(() => page([makeWriteOff(7, 'Cas', 4800)]));
    await open(
      WriteOffsTab,
      ['get:WriteOff', 'create:WriteOff'],
      `${path}&from=2026-01-01&till=2026-01-31`,
    );
    await shows('SDS-WR-0007');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.query.get('fromDate')).toBe('2025-12-31T23:00:00.000Z');
    expect(calls[0]!.query.get('tillDate')).toBe('2026-01-31T23:00:00.000Z');
    expect(document.body.textContent).not.toContain('Inactive debtors');
  });

  it('shows inactive debtors without the action when the user may not write off', async () => {
    startServer(({ path: asked }) => page(asked === '/balances/all' ? [CAS] : []));
    await open(WriteOffsTab, ['get:WriteOff', 'get:Balance'], path);
    await shows('Cas Berg');
    expect(element('button', 'Write off debt of Cas Berg')).toBeUndefined();
  });

  it('downloads the PDF of the chosen person from the list and explains a failure', async () => {
    startServer(({ path: asked }) =>
      asked.endsWith('/pdf/download')
        ? fail(502, 'PDF_SERVICE_FAILED')
        : page([makeWriteOff(7, 'Cas', 4800), makeWriteOff(8, 'Gert', 2000)]),
    );
    const router = await open(WriteOffsTab, ['get:WriteOff'], path);
    await shows('Gert Berg');
    await click('button', 'Download PDF for Gert Berg');
    await shows('The PDF could not be made. Try again later.');
    expect(calls.filter(({ path: asked }) => asked.includes('/pdf')).map((c) => c.path)).toEqual([
      '/write-offs/8/pdf/download',
    ]);
    expect(router.state.location.pathname).toBe('/debt-and-fines');
  });

  it('finds past write-offs by name', async () => {
    startServer(({ path }) =>
      page(
        path === '/balances/all'
          ? []
          : [makeWriteOff(7, 'Cas', 4800), makeWriteOff(8, 'Gert', 2000)],
      ),
    );
    const router = await open(WriteOffsTab, TREASURER, path);
    await shows('2 write-offs, €68,00 in total');
    await type(document.querySelector('input[aria-label="Search by name"]')!, 'gert');
    await shows('1 write-off, €20,00 in total');
    expect(document.body.textContent).not.toContain('SDS-WR-0007');
    expect(router.state.location.search).toMatchObject({ name: 'gert' });
  });
});

describe('WriteOffDetailView', () => {
  const detail = (grants: readonly Grant[], id = '7') =>
    open(WriteOffsTab, grants, `/debt-and-fines/write-offs/${id}`);

  it('shows the write-off, links the transfer only with the grant and explains a failed PDF', async () => {
    startServer(({ path }) =>
      path.endsWith('/pdf/download')
        ? fail(502, 'PDF_SERVICE_FAILED')
        : makeWriteOff(7, 'Cas', 4800),
    );
    await detail(['get:WriteOff']);
    await shows('Cas Berg');
    expect(document.body.textContent).toContain('€48,00');
    expect(document.body.textContent).toContain('#97');
    expect(element('link', '#97')).toBeUndefined();
    await click('button', 'Download PDF');
    await shows('The PDF could not be made. Try again later.');
  });

  it('opens the linked transfer', async () => {
    startServer(() => makeWriteOff(7, 'Cas', 4800));
    const router = await detail(TREASURER);
    await click('link', '#97');
    await until(() =>
      expect(router.state.location.pathname).toBe('/transactions-transfers/transfers/97'),
    );
  });

  it.each([
    ['a missing write-off', '7', 404, 'Write-off not found'],
    ['a refused request', '7', 403, 'No access to write-offs'],
    ['a bad id', 'abc', 500, 'Write-off not found'],
  ])('explains %s', async (_title, id, status, text) => {
    startServer(() => fail(status, 'WRITE_OFF_NOT_FOUND'));
    await detail(TREASURER, id);
    await shows(text);
  });

  it('asks nothing of the server without the read grant', async () => {
    startServer(() => makeWriteOff(7, 'Cas', 4800));
    await detail(['get:Balance']);
    await shows('No access to write-offs');
    expect(calls).toEqual([]);
  });

  it('recovers from a failed load', async () => {
    let broken = true;
    startServer(() => (broken ? fail(500, 'X') : makeWriteOff(7, 'Cas', 4800)));
    await detail(TREASURER);
    await shows('Could not load this write-off.');
    broken = false;
    await click('button', 'Try again');
    await shows('Cas Berg');
  });
});
