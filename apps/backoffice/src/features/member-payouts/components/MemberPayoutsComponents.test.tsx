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
import { usePayoutPdf } from '../hooks/usePayoutPdf';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { CopyableField } from './CopyableField';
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

function PdfHarness({ payoutId }: { payoutId: number }) {
  const pdf = usePayoutPdf();
  return (
    <div>
      <button onClick={() => void pdf.download(payoutId)} type="button">
        Trigger download
      </button>
      {pdf.error ? <span data-testid="pdf-err">{pdf.error}</span> : null}
    </div>
  );
}

describe('MemberPayouts components and PDF hook', () => {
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

  it('CopyableField writes to clipboard and handles clipboard rejection cleanly', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const onCopy = vi.fn();

    function Wrapper() {
      const [copied, setCopied] = useState(false);
      return (
        <CopyableField
          copied={copied}
          label="IBAN"
          mono
          onCopy={() => {
            setCopied(true);
            onCopy();
          }}
          value="NL22 ABNA 0528195913"
        />
      );
    }

    const container = mount(<Wrapper />);
    const button = container.querySelector('button')!;

    await act(async () => {
      button.click();
    });
    expect(writeText).toHaveBeenCalledWith('NL22 ABNA 0528195913');
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(button.textContent).toContain('Copied');

    await act(async () => {
      button.click();
    });
    expect(onCopy).toHaveBeenCalledTimes(1);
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

  it('usePayoutPdf downloads PDFs, revokes prior blob URL, falls back filename, and surfaces API errors', async () => {
    let urlSeq = 0;
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      urlSeq += 1;
      return `blob:payout-${urlSeq}`;
    });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const session = makeSession();
    let calls = 0;
    fetchMock.mockImplementation(async (input) => {
      const url = requestUrl(input);
      if (url.endsWith('/authentication/refresh')) {
        return new Response(JSON.stringify(session), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/payout-requests/12/pdf/download')) {
        calls += 1;
        if (calls === 1) {
          return new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
            status: 200,
            headers: {
              'content-type': 'application/pdf',
              'content-disposition': 'attachment; filename="payout-request-12.pdf"',
            },
          });
        }
        if (calls === 2) {
          return new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
            status: 200,
            headers: { 'content-type': 'application/pdf' },
          });
        }
        return new Response(JSON.stringify({ code: 'PAYOUT_REQUEST_NOT_APPROVED' }), {
          status: 409,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const queryClient = createSudososQueryClient();
    const container = mount(
      <SudososApiProvider queryClient={queryClient}>
        <PdfHarness payoutId={12} />
      </SudososApiProvider>,
    );
    await flush();

    const button = container.querySelector('button')!;
    await act(async () => {
      button.click();
    });
    await vi.waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      button.click();
    });
    await vi.waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(2);
    });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:payout-1');

    await act(async () => {
      button.click();
    });
    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="pdf-err"]')?.textContent).toBe('notApproved');
    });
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
    let failPost = true;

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
        if (failPost) {
          failPost = false;
          return new Response(JSON.stringify({ code: 'INSUFFICIENT_BALANCE' }), {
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
            bankAccountNumber: 'NL22 ABNA 0528195913',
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
    await act(async () => {
      submitBtn.click();
    });
    expect(document.body.textContent).toContain('Select an eligible requester.');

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
      expect(
        Array.from(document.querySelectorAll('button')).some((b) =>
          b.textContent?.includes('Full balance'),
        ),
      ).toBe(true);
    });
    const fullBalanceBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Full balance'),
    )!;
    await act(async () => {
      fullBalanceBtn.click();
    });

    const holderInput = document.querySelector('input[id$="-account-name"]') as HTMLInputElement;
    const ibanInput = document.querySelector('input[id$="-iban"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(holderInput, 'B. Alumni');
      setInputValue(ibanInput, 'NL22 ABNA 0528195913');
    });

    await act(async () => {
      submitBtn.click();
    });
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Insufficient balance to cover this payout request.');
    });

    await act(async () => {
      submitBtn.click();
    });
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 44 }));
    });

    const cancelBtn = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Cancel',
    )!;
    await act(async () => {
      cancelBtn.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
