import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, vi } from 'vitest';
import { createSudososI18n, collectFeatureLocales, type LocaleTree } from '@sudosos/i18n';
import { ledgerLocales } from '@sudosos/ledger';
import walletEn from '../src/locales/en.json';
import walletNl from '../src/locales/nl.json';

const hooks = vi.hoisted(() => ({
  session: vi.fn(),
  page: vi.fn(),
  recent: vi.fn(),
  transaction: vi.fn(),
  navigate: vi.fn(),
  search: vi.fn(),
  enabled: vi.fn(),
  preview: vi.fn(),
  serviceMessage: vi.fn<() => { data?: { message: string } }>(() => ({})),
}));
export const mock = hooks;
vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useLedgerPage: hooks.page,
  useTransactionDetail: hooks.transaction,
  useTransferDetail: () => ({}),
  useRecentActivity: hooks.recent,
  useLogout: () => vi.fn(),
  useBalance: () => ({ data: { amount: { amount: 100, currency: 'EUR', precision: 2 } } }),
  useProcessingDeposits: () => ({ data: [] }),
  useRefreshWallet: () => vi.fn(),
  useMaintenance: () => ({ active: true }),
  useWrappedEnabled: hooks.enabled,
  useWrappedPreview: hooks.preview,
  useServiceMessage: hooks.serviceMessage,
}));
vi.mock('../src/route-trees', () => ({ createFeatureRouteApi: () => () => ({ useSearch: hooks.search }) }));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => hooks.navigate,
  useRouter: () => ({ history: {} }),
  useLocation: () => '',
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a data-router-link="true" href={to}>
      {children}
    </a>
  ),
}));

const i18n = createSudososI18n(
  ledgerLocales,
  { en: walletEn, nl: walletNl },
  collectFeatureLocales(import.meta.glob<{ default: LocaleTree }>('../src/features/*/locales/*.json', { eager: true })),
);
const records = [
  {
    type: 'transfer',
    mutation: {
      id: 8,
      createdAt: '2026-03-01T10:00:00Z',
      to: { id: 1 },
      amountInclVat: { amount: 100, currency: 'EUR', precision: 2 },
    },
  },
  { type: 'transfer' },
];
export function session(type = 'MEMBER', denied = '', claims = {}) {
  mock.session.mockReturnValue({
    user: { id: 1, type },
    token: `e30.${btoa(JSON.stringify(claims))}.sig`,
    status: 'authenticated',
    hydrated: true,
    can: (_action: string, _scope: string, resource: string) => resource !== denied,
  });
}
export let host: HTMLDivElement;
let root: Root;
export function render(node: ReactNode) {
  act(() => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
}
export function button(label: string) {
  const match = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes(label));
  if (!match) throw new Error(`Missing button ${label}`);
  return match;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  session();
  mock.enabled.mockReturnValue({ data: { enabled: false } });
  mock.preview.mockReturnValue({ data: undefined });
  mock.transaction.mockReturnValue({ data: 'notFound' });
  mock.search.mockReturnValue({ page: 1 });
  mock.page.mockReturnValue({ isSuccess: true, data: { records, _pagination: { count: 21 } } });
  mock.recent.mockReturnValue({ data: { records } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
