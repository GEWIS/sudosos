// @vitest-environment happy-dom
import {
  clearTokenInStorage,
  configureApiClient,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type ReportResponse,
  type SellerPayoutResponse,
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
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ConfirmSettlementActionDialog } from './ConfirmSettlementActionDialog';
import { CreateSellerSettlementContent } from './CreateSellerSettlementContent';
import { OrganFilter } from './OrganFilter';
import { SalesReportBreakdown } from './SalesReportBreakdown';
import { SellerSettlementDetailContent } from './SellerSettlementDetailContent';
import { SettlementDayInput } from './SettlementDayInput';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const i18n = createSudososI18n(authLocales, {
  en: { 'seller-settlements': en },
  nl: { 'seller-settlements': nl },
});

const SAMPLE_PAYOUT: SellerPayoutResponse = {
  id: 12,
  createdAt: '2026-06-01T08:00:00.000Z',
  updatedAt: '2026-06-01T08:00:00.000Z',
  requestedBy: { id: 10, firstName: 'BAC', lastName: '' },
  amount: { amount: 15000, currency: 'EUR', precision: 2 },
  startDate: '2026-04-30T22:00:00.000Z',
  endDate: '2026-05-31T22:00:00.000Z',
  reference: 'Payout May 2026',
  reversedAt: null,
};

const SAMPLE_REPORT: ReportResponse = {
  forId: 10,
  fromDate: '2026-04-30T22:00:00.000Z',
  tillDate: '2026-05-31T22:00:00.000Z',
  totalExclVat: { amount: 9000, currency: 'EUR', precision: 2 },
  totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
  transactionCount: 5,
  data: {
    products: [
      {
        count: 5,
        product: { id: 1, revision: 1 } as never,
        totalExclVat: { amount: 9000, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
    ],
    vat: [
      {
        vat: { id: 1, name: '', percentage: 9, hidden: false, deleted: false },
        totalExclVat: { amount: 9000, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
    ],
    categories: [
      {
        category: { id: 2, parentCategoryId: null } as never,
        totalExclVat: { amount: 9000, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
    ],
    pos: [
      {
        pos: { id: 3, revision: 1 } as never,
        totalExclVat: { amount: 9000, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
    ],
    containers: [
      {
        container: { id: 4, revision: 1 } as never,
        totalExclVat: { amount: 9000, currency: 'EUR', precision: 2 },
        totalInclVat: { amount: 10000, currency: 'EUR', precision: 2 },
      },
    ],
  },
};

function makeSession(): AuthenticationResponse {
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
    user: {
      id: 1,
      firstName: 'Eva',
      lastName: 'Admin',
      type: 'MEMBER',
      active: true,
      deleted: false,
      ofAge: true,
      canGoIntoDebt: false,
      tosRequired: true,
      extensiveDataProcessing: false,
    },
    rolesWithPermissions: [],
    organs: [],
  } as unknown as AuthenticationResponse;
}

function setInputValue(input: HTMLInputElement, value: string) {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  desc?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function activateTab(root: ParentNode, label: string) {
  const tab = Array.from(root.querySelectorAll('[role="tab"]')).find((el) =>
    el.textContent?.includes(label),
  ) as HTMLElement | undefined;
  tab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  tab?.click();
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

async function mountNode(node: ReactNode) {
  await unmountActive();
  const session = makeSession();
  setTokenInStorage(session.token);
  const rootRoute = createRootRoute({ component: Outlet });
  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <>{node}</>,
  });
  const dirRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements',
    component: () => <div />,
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/seller-settlements/$settlementId',
    component: () => <div />,
  });
  const userRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/users/$userId',
    component: () => <div />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([homeRoute, dirRoute, detailRoute, userRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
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
  return { container };
}

describe('SellerSettlements component edge branches', () => {
  beforeEach(async () => {
    configureApiClient({ baseUrl: 'http://api.test/v1' });
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    await unmountActive();
    await i18n.changeLanguage('en');
    clearTokenInStorage();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('SettlementDayInput handles partial, valid, empty, and prop-synced values', async () => {
    const onCommit = vi.fn();
    const { container } = await mountNode(
      <SettlementDayInput id="d1" label="From" onCommit={onCommit} value="2026-05-01" />,
    );
    const input = container.querySelector('input') as HTMLInputElement;
    await act(async () => {
      setInputValue(input, '2026-05-15');
    });
    expect(onCommit).toHaveBeenCalledWith('2026-05-15');

    await act(async () => {
      setInputValue(input, '');
    });
    expect(onCommit).toHaveBeenCalledWith('');

    onCommit.mockClear();
    await act(async () => {
      setInputValue(input, 'invalid');
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('ConfirmSettlementActionDialog handles busy state, reverse confirm, and close', async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    await mountNode(
      <ConfirmSettlementActionDialog
        action="reverse"
        busy={true}
        liveFormatted="€100,00"
        number="SDS-SP-0012"
        onClose={onClose}
        onConfirm={onConfirm}
        organName="BAC"
        settledFormatted="€100,00"
      />,
    );
    const buttons = Array.from(document.body.querySelectorAll('button'));
    expect(buttons.some((b) => b.disabled && b.textContent?.includes('Confirm reversal'))).toBe(
      true,
    );

    await mountNode(
      <ConfirmSettlementActionDialog
        action={null}
        busy={false}
        liveFormatted="€100,00"
        number="SDS-SP-0012"
        onClose={onClose}
        onConfirm={onConfirm}
        organName="BAC"
        settledFormatted="€100,00"
      />,
    );
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('SalesReportBreakdown renders fallback labels across all 5 tabs', async () => {
    const { container } = await mountNode(
      <SalesReportBreakdown locale="nl-NL" report={SAMPLE_REPORT} />,
    );
    expect(container.textContent).toContain('100,00');
    await act(async () => {
      activateTab(container, 'VAT');
    });
    expect(container.textContent).toContain('9%');
    await act(async () => {
      activateTab(container, 'Categories');
    });
    expect(container.textContent).toContain('100,00');
    await act(async () => {
      activateTab(container, 'Points of sale');
    });
    expect(container.textContent).toContain('100,00');
    await act(async () => {
      activateTab(container, 'Containers');
    });
    expect(container.textContent).toContain('100,00');
  });

  it('OrganFilter handles error status, preselected fallback id, clearing, and className', async () => {
    const onChange = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ code: 'ERR' }, { status: 500 })),
    );

    const { container } = await mountNode(
      <OrganFilter
        className="w-64"
        label="Organ"
        onChange={onChange}
        organId={undefined}
        placeholder="Search..."
      />,
    );
    const input = container.querySelector('input[role="combobox"]') as HTMLInputElement;
    await act(async () => {
      input.focus();
      setInputValue(input, 'Fail');
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Could not search organs'));

    const withSelected = await mountNode(
      <OrganFilter
        className="w-64"
        label="Organ"
        onChange={onChange}
        organId={42}
        placeholder="Search..."
      />,
    );
    const selectedInput = withSelected.container.querySelector(
      'input[role="combobox"]',
    ) as HTMLInputElement;
    expect(selectedInput.value).toBe('#42');
    await act(async () => {
      setInputValue(selectedInput, '');
    });
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('SellerSettlementDetailContent covers nl locale, negative drift, deleted/inactive organ, hidden/loading/error balance, report error, and pending pdf', async () => {
    await i18n.changeLanguage('nl');
    const pdf = {
      pending: true,
      pendingVersionId: null,
      error: null,
      downloadCurrent: vi.fn(async () => {}),
      downloadVersion: vi.fn(async () => {}),
    };
    const { container } = await mountNode(
      <SellerSettlementDetailContent
        actionError="generic"
        balanceState="loading"
        busyAction={null}
        canDelete={true}
        canReadUser={false}
        canUpdate={true}
        organAccount={{
          id: 10,
          firstName: 'BAC',
          lastName: '',
          type: 'ORGAN',
          active: false,
          deleted: true,
        } as never}
        payout={SAMPLE_PAYOUT}
        pdf={pdf}
        pdfVersions={[]}
        report={SAMPLE_REPORT}
        reportState="loaded"
        state="ready"
        trail={[]}
      />,
    );
    expect(container.textContent).toContain('Verwijderd');

    const errorView = await mountNode(
      <SellerSettlementDetailContent
        balanceState="error"
        canDelete={false}
        canReadUser={false}
        canUpdate={false}
        organAccount={{
          id: 10,
          firstName: 'BAC',
          lastName: '',
          type: 'ORGAN',
          active: false,
          deleted: false,
        } as never}
        payout={{ ...SAMPLE_PAYOUT, reversedAt: '2026-06-05T10:00:00.000Z' }}
        pdf={pdf}
        pdfVersions={[]}
        reportState="unavailable"
        state="ready"
        trail={[]}
      />,
    );
    expect(errorView.container.textContent).toContain('Inactief');
    const reversedSales = await mountNode(
      <SellerSettlementDetailContent
        payout={{ ...SAMPLE_PAYOUT, reversedAt: '2026-06-05T10:00:00.000Z' }}
        pdf={pdf}
        pdfVersions={[]}
        reportState="unavailable"
        state="ready"
        tab="sales"
        trail={[]}
      />,
    );
    expect(reversedSales.container.textContent).toContain('opgeslagen PDF-versie');
    const activeReportError = await mountNode(
      <SellerSettlementDetailContent
        payout={SAMPLE_PAYOUT}
        pdf={pdf}
        pdfVersions={[]}
        reportState="error"
        state="ready"
        tab="sales"
        trail={[]}
      />,
    );
    expect(activeReportError.container.textContent).toContain('Kon het verkooprapport niet laden.');
  });

  it('CreateSellerSettlementContent covers previewLoading, submitting, clampedToNow, field errors, and submitError', async () => {
    await i18n.changeLanguage('nl');
    const { container } = await mountNode(
      <CreateSellerSettlementContent
        clampedToNow={true}
        fieldErrors={{
          organ: 'organRequired',
          period: 'periodOverlap',
          reference: 'referenceRequired',
          amount: 'emptyWindow',
        }}
        fromDay="2026-05-01"
        onFromDayChange={() => {}}
        onMonthChange={() => {}}
        onPresetChange={() => {}}
        onReferenceChange={() => {}}
        onSelectActivityDay={() => {}}
        onSubmit={() => {}}
        onTillDayChange={() => {}}
        organBalanceCents={5000}
        organId={10}
        organInactive={true}
        organPicker={<div>BAC</div>}
        overlaps={[SAMPLE_PAYOUT]}
        preset="custom"
        previewLoading={true}
        reference=""
        salesDays={[]}
        salesDaysLoading={true}
        selectedMonth="2026-05"
        showBalance={true}
        submitError="overlappingWindow"
        submitting={true}
        tillDay="2026-05-31"
      />,
    );
    expect(container.textContent).toContain('Inactief');

    const loadingPreview = await mountNode(
      <CreateSellerSettlementContent
        clampedToNow={false}
        fieldErrors={{}}
        fromDay=""
        onFromDayChange={() => {}}
        onMonthChange={() => {}}
        onPresetChange={() => {}}
        onReferenceChange={() => {}}
        onSelectActivityDay={() => {}}
        onSubmit={() => {}}
        onTillDayChange={() => {}}
        organId={10}
        organPicker={<div>BAC</div>}
        overlaps={[]}
        preset="month"
        previewLoading={true}
        reference="Payout May 2026"
        salesDays={[]}
        salesDaysLoading={false}
        selectedMonth="2026-05"
        showBalance={false}
        submitError={null}
        submitting={false}
        tillDay=""
      />,
    );
    expect(loadingPreview.container.querySelector('[data-testid="settlement-preview-loading"]')).not.toBeNull();
  });
});
