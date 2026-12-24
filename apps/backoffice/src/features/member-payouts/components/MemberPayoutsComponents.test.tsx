// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { CreatePayoutDialog } from './CreatePayoutDialog';
import { PayoutDayInput } from './PayoutDayInput';
import { PayoutUserFilter } from './PayoutUserFilter';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createSudososI18n(authLocales, {
  en: { 'member-payouts': en },
  nl: { 'member-payouts': nl },
});

function makeToken(): string {
  return `${btoa('{"alg":"none"}')}.${btoa(
    JSON.stringify({
      user: { id: 1 },
      acceptedToS: 'ACCEPTED',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  )}.sig`;
}

function makeSession(): AuthenticationResponse {
  return {
    token: makeToken(),
    acceptedToS: 'ACCEPTED',
    user: {
      id: 1,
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
        permissions: [
          {
            entity: 'PayoutRequest',
            actions: [{ action: 'create', relations: [{ relation: 'all', attributes: ['*'] }] }],
          },
          {
            entity: 'User',
            actions: [
              {
                action: 'get',
                relations: [{ relation: 'all', attributes: ['id', 'firstName', 'lastName'] }],
              },
            ],
          },
          {
            entity: 'Balance',
            actions: [{ action: 'get', relations: [{ relation: 'all', attributes: ['*'] }] }],
          },
        ],
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

let activeRoot: Root | null = null;
let activeContainer: HTMLDivElement | null = null;

async function flush(turns = 6) {
  for (let i = 0; i < turns; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  activeContainer = container;
  const root = createRoot(container);
  activeRoot = root;
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
  return container;
}

describe('MemberPayouts components', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    configureApiClient({ baseUrl: 'http://api.test/v1' });
    setTokenInStorage(makeToken());
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    if (activeContainer) {
      activeContainer.remove();
      activeContainer = null;
    }
    clearTokenInStorage();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('PayoutDayInput commits valid dates, reverts on blur, and clears on empty input', async () => {
    const onCommit = vi.fn();
    const container = mount(
      <PayoutDayInput
        id="day-test"
        label="Created from"
        onCommit={onCommit}
        value="2026-03-05"
      />,
    );
    const input = container.querySelector('input[type="date"]') as HTMLInputElement;
    expect(input.value).toBe('2026-03-05');

    await act(async () => {
      setInputValue(input, '2026-03-12');
    });
    expect(onCommit).toHaveBeenCalledWith('2026-03-12');

    await act(async () => {
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    });
    expect(input.value).toBe('2026-03-12');

    await act(async () => {
      setInputValue(input, '');
    });
    expect(onCommit).toHaveBeenCalledWith('');
  });

  it('PayoutUserFilter searches, picks a user, handles error retry, and resolves a pre-selected user', async () => {
    const session = makeSession();
    let failSearch = true;
    fetchMock.mockImplementation(async (input) => {
      const url = requestUrl(input);
      if (url.endsWith('/authentication/refresh')) {
        return new Response(JSON.stringify(session), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/users?')) {
        if (failSearch) {
          failSearch = false;
          return new Response(JSON.stringify({ code: 'INTERNAL_ERROR' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            records: [
              {
                id: 7,
                firstName: 'Bram',
                lastName: 'Alumni',
                type: 'MEMBER',
                active: false,
                deleted: false,
              },
              {
                id: 9,
                firstName: 'Anna',
                lastName: 'Active',
                type: 'MEMBER',
                active: true,
                deleted: false,
              },
            ],
            _pagination: { take: 15, skip: 0, count: 2 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/users/9')) {
        return new Response(
          JSON.stringify({
            id: 9,
            firstName: 'Anna',
            lastName: 'Active',
            type: 'MEMBER',
            active: true,
            deleted: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const onChange = vi.fn();
    function FilterHarness() {
      const [selected, setSelected] = useState<number | undefined>(9);
      return (
        <div>
          <PayoutUserFilter
            label="Requester"
            onChange={(next) => {
              setSelected(next);
              onChange(next);
            }}
            placeholder="Search requester..."
            userId={selected}
          />
          <button onClick={() => setSelected(undefined)} type="button">
            Reset selection
          </button>
        </div>
      );
    }

    const queryClient = createSudososQueryClient();
    const container = mount(
      <SudososApiProvider queryClient={queryClient}>
        <FilterHarness />
      </SudososApiProvider>,
    );
    await vi.waitFor(() => {
      const combo = container.querySelector('input[role="combobox"]') as HTMLInputElement;
      expect(combo.value).toBe('Anna Active');
    });

    const resetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset selection'),
    )!;
    await act(async () => {
      resetBtn.click();
    });

    const combo = container.querySelector('input[role="combobox"]') as HTMLInputElement;
    await act(async () => {
      combo.focus();
      setInputValue(combo, 'Bram');
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Could not search users.');
    });

    const retryBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Try again',
    )!;
    await act(async () => {
      retryBtn.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="option"]').length).toBe(2);
    });
    const bramOpt = Array.from(document.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes('Bram Alumni'),
    ) as HTMLElement;
    await act(async () => {
      bramOpt.click();
    });
    expect(onChange).toHaveBeenCalledWith(7);
  });

  it('CreatePayoutDialog validates fields, flags ineligible users, handles API errors, and submits', async () => {
    const session = makeSession();
    const onCreated = vi.fn();
    const onOpenChange = vi.fn();
    const refusals = ['INSUFFICIENT_BALANCE', 'OPEN_REQUEST_EXISTS', 'DEPOSIT_PENDING'];
    const bodies: unknown[] = [];

    fetchMock.mockImplementation(async (input, init) => {
      const url = requestUrl(input);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (url.endsWith('/authentication/refresh')) {
        return new Response(JSON.stringify(session), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/users?')) {
        return new Response(
          JSON.stringify({
            records: [
              {
                id: 7,
                firstName: 'Bram',
                lastName: 'Alumni',
                type: 'MEMBER',
                active: false,
                deleted: false,
              },
              {
                id: 8,
                firstName: 'Invoice',
                lastName: 'Account',
                type: 'INVOICE',
                active: true,
                deleted: false,
              },
            ],
            _pagination: { take: 10, skip: 0, count: 2 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/balances/7')) {
        return new Response(
          JSON.stringify({ id: 7, amount: { amount: 2740, currency: 'EUR', precision: 2 } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/payout-requests') && method === 'POST') {
        bodies.push(JSON.parse(input instanceof Request ? await input.text() : String(init?.body)));
        const code = refusals.shift();
        if (code) {
          return new Response(JSON.stringify({ code }), {
            status: 409,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            id: 44,
            createdAt: '2026-03-01T12:00:00.000Z',
            updatedAt: '2026-03-01T12:00:00.000Z',
            requestedBy: { id: 7, firstName: 'Bram', lastName: 'Alumni' },
            amount: { amount: 2740, currency: 'EUR', precision: 2 },
            status: 'CREATED',
            bankAccountName: 'B. Alumni',
            bankAccountNumber: 'NL22ABNA0528195913',
            closeAccount: false,
            statuses: [],
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const queryClient = createSudososQueryClient();
    mount(
      <SudososApiProvider queryClient={queryClient}>
        <CreatePayoutDialog
          canReadBalance
          onCreated={onCreated}
          onOpenChange={onOpenChange}
          open
        />
      </SudososApiProvider>,
    );
    await flush();

    const submitBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Create payout request'),
    )!;
    const holderInput = document.querySelector('input[id$="-account-name"]') as HTMLInputElement;
    const focusInvalidField = vi.spyOn(holderInput, 'focus');
    await act(async () => {
      submitBtn.click();
    });
    expect(document.body.textContent).toContain('Select an eligible requester.');
    await vi.waitFor(() => expect(focusInvalidField).toHaveBeenCalledTimes(2));

    const combo = document.querySelector('input[role="combobox"]') as HTMLInputElement;
    await act(async () => {
      combo.focus();
      setInputValue(combo, 'Bram');
    });

    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
    });
    const invoiceOption = Array.from(document.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes('Invoice Account'),
    ) as HTMLElement;
    await act(async () => {
      invoiceOption.click();
    });
    expect(document.body.textContent).toContain('Not eligible for member payouts');

    const bramOption = Array.from(document.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes('Bram Alumni'),
    ) as HTMLElement;
    await act(async () => {
      bramOption.click();
    });

    await vi.waitFor(() => {
      expect(document.body.textContent).toMatch(/To be paid out.*27[.,]40/);
    });
    expect(document.body.textContent).not.toContain('This account becomes inactive right away.');

    const ibanInput = document.querySelector('input[id$="-iban"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(holderInput, ' B. Alumni ');
      setInputValue(ibanInput, 'nl22 abna 0528195913');
    });

    for (const message of [
      'This account has no positive balance to pay out.',
      'This person already has a pending payout request.',
      'A top-up for this account is still being processed. Try again later.',
    ]) {
      await act(async () => {
        submitBtn.click();
      });
      await vi.waitFor(() => {
        expect(document.querySelector('[role="alert"]')?.textContent).toBe(message);
        expect(submitBtn.disabled).toBe(false);
      });
      expect(ibanInput.value).toBe('nl22 abna 0528195913');
    }

    await act(async () => {
      submitBtn.click();
    });
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 44 }));
    });
    expect(bodies.at(-1)).toEqual({
      forId: 7,
      bankAccountName: 'B. Alumni',
      bankAccountNumber: 'NL22ABNA0528195913',
    });

    const cancelBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Cancel',
    )!;
    await act(async () => {
      cancelBtn.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ['warns that an active account becomes inactive', 2500, false],
    ['does not send a request for an account without a positive balance', 0, true],
  ])('CreatePayoutDialog %s', async (_, balanceCents, blocked) => {
    fetchMock.mockImplementation(async (input) => {
      const url = requestUrl(input);
      if (url.endsWith('/authentication/refresh')) return Response.json(makeSession());
      if (url.includes('/users?')) {
        return Response.json({
          records: [
            { id: 9, firstName: 'Anna', lastName: 'Active', type: 'MEMBER', active: true, deleted: false },
          ],
          _pagination: { take: 15, skip: 0, count: 1 },
        });
      }
      if (url.endsWith('/balances/9')) {
        return Response.json({
          id: 9,
          amount: { amount: balanceCents, currency: 'EUR', precision: 2 },
        });
      }
      return new Response('{}', { status: 404 });
    });
    mount(
      <SudososApiProvider queryClient={createSudososQueryClient()}>
        <CreatePayoutDialog canReadBalance onCreated={vi.fn()} onOpenChange={vi.fn()} open />
      </SudososApiProvider>,
    );
    await flush();
    const combo = document.querySelector('input[role="combobox"]') as HTMLInputElement;
    await act(async () => {
      combo.focus();
      setInputValue(combo, 'Anna');
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[role="option"]')).not.toBeNull();
    });
    await act(async () => {
      (document.querySelector('[role="option"]') as HTMLElement).click();
    });
    const warning = blocked
      ? 'This account has no positive balance to pay out.'
      : 'This account becomes inactive right away.';
    await vi.waitFor(() => {
      expect(document.body.textContent).toMatch(/To be paid out.*\d[.,]\d\d/);
      expect(document.body.textContent).toContain(warning);
    });
    const submit = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Create payout request',
    )!;
    expect(submit.disabled).toBe(blocked);
  });
});
