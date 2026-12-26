// @vitest-environment happy-dom
import { SudososApiProvider, type SessionOrgan } from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { createMemoryHistory } from '@tanstack/react-router';
import { Users } from 'lucide-react';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackofficeNavItem } from '../../layouts/navigation.pure';
import { createFeatureRouteApi } from '../../route-trees';
import { createBackofficeRouter } from '../../router';
import en from './locales/en.json';
import nl from './locales/nl.json';
import type { ShellRouter } from './routes';
import { BackofficeHomeView } from './views/BackofficeHomeView';
import { LoginView } from './views/LoginView';
import { TosGateView } from './views/TosGateView';

const hooks = vi.hoisted(() => ({
  session: vi.fn(),
  maintenance: vi.fn(),
  gewiswebToken: vi.fn(),
  ldapLogin: vi.fn(),
  navigate: vi.fn(),
  searchStr: '',
  navItems: [] as readonly BackofficeNavItem[],
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useMaintenance: hooks.maintenance,
  useGewiswebPublicToken: hooks.gewiswebToken,
  useGewisLdapLogin: () => ({ mutate: hooks.ldapLogin, isPending: false, error: null }),
  useLatestTermsOfService: () => ({ data: undefined, isPending: true, error: null }),
  useAcceptTermsOfService: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Outlet: () => <div data-testid="outlet" />,
  useNavigate: () => hooks.navigate,
  useLocation: (opts?: { select?: (loc: { searchStr: string }) => string }) =>
    opts?.select ? opts.select({ searchStr: hooks.searchStr }) : { searchStr: hooks.searchStr },
  useRouteContext: () => ({ navItems: hooks.navItems }),
  useMatches: () => '/login',
  Link: ({ to, children, className }: { to: string; children?: ReactNode; className?: string }) => (
    <a className={className} href={`/backoffice${to === '/' ? '' : to}`}>
      {children}
    </a>
  ),
}));

const i18n = createSudososI18n(authLocales, { en: { shell: en }, nl: { shell: nl } });
const token = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ user: { id: 1 } }))}.sig`;

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  hooks.searchStr = '';
  hooks.navItems = [];
  hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });
  hooks.gewiswebToken.mockReturnValue({ data: 'gewis-public-token', isPending: false });
  hooks.session.mockReturnValue({
    user: { id: 1, type: 'MEMBER', firstName: 'Sam', lastName: 'Admin' },
    token,
    organs: [],
    can: () => true,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('BackofficeHomeView', () => {
  it('renders PageHeader with no subtext, filters deleted organs, and shows empty launchpad when zero slices exist', () => {
    const organs: SessionOrgan[] = [
      { id: 10, firstName: 'BAC', deleted: false, active: true, type: 'ORGAN' },
      { id: 11, nickname: 'Cie', deleted: false, active: true, type: 'ORGAN' },
      { id: 12, firstName: 'OldComm', deleted: true, active: false, type: 'ORGAN' },
    ];
    hooks.session.mockReturnValue({
      user: { id: 1, type: 'MEMBER' },
      token,
      organs,
      can: () => true,
    });
    render(<BackofficeHomeView />);
    const header = host.querySelector('header');
    expect(header?.querySelector('h1')?.textContent).toBe('Backoffice');
    expect(header?.querySelector('p')).toBeNull();
    expect(host.textContent).toContain('BAC');
    expect(host.textContent).toContain('Cie');
    expect(host.textContent).not.toContain('OldComm');
    expect(host.querySelector('[data-testid="backoffice-empty-card"]')).not.toBeNull();
    expect(host.querySelector('a[href="/"]')?.textContent).toBe('Go to Wallet');
  });

  it('renders permission-filtered launchpad cards when slices are registered', () => {
    hooks.navItems = [
      {
        id: 'users',
        domain: 'people',
        order: 1,
        to: '/users',
        labelKey: 'shell.domains.people',
        icon: Users,
        isAllowed: () => true,
      },
      {
        id: 'access',
        domain: 'people',
        order: 2,
        to: '/access',
        labelKey: 'shell.domains.catalog',
        isAllowed: () => true,
      },
      {
        id: 'ops',
        domain: 'operations',
        order: 1,
        to: '/operations',
        labelKey: 'shell.domains.operations',
        isAllowed: () => false,
      },
    ];
    render(<BackofficeHomeView />);
    expect(host.querySelector('[data-testid="backoffice-empty-card"]')).toBeNull();
    expect(host.querySelector('a[href="/backoffice/users"]')).not.toBeNull();
    expect(host.querySelector('a[href="/backoffice/operations"]')).toBeNull();
  });
});

describe('LoginView', () => {
  it('shows GEWIS Web SSO and collapsible GEWIS LDAP in normal mode with no local login or forgot password', () => {
    hooks.searchStr = '?next=%2Fbackoffice%2Fusers';
    render(<LoginView />);
    expect(host.querySelector('h1')?.textContent).toBe('Sign in to Backoffice');
    expect(host.textContent).not.toContain('SudoSOS Backoffice');
    expect(host.textContent).toContain('Sign in with GEWIS');
    expect(host.textContent).not.toContain('Forgot your password?');
    expect(host.querySelector('input[type="email"]')).toBeNull();

    const toggle = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Sign in with GEWIS LDAP'),
    );
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('#ldap-account-name')).toBeNull();

    act(() => {
      toggle?.click();
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('#ldap-account-name')).not.toBeNull();
    expect(host.querySelector('h2')).toBeNull();
    expect(host.querySelector('a[href="/"]')?.textContent).toBe('Go to Wallet');
  });

  it('shows GEWIS LDAP immediately when GEWIS Web is unconfigured and loading while pending', () => {
    hooks.gewiswebToken.mockReturnValue({ data: null, isPending: true });
    render(<LoginView />);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading...');

    hooks.gewiswebToken.mockReturnValue({ data: null, isPending: false });
    render(<LoginView />);
    expect(host.querySelector('#ldap-account-name')).not.toBeNull();
    expect(host.textContent).not.toContain('Sign in with GEWIS LDAP');
    expect(host.querySelector('h2')).toBeNull();
  });

  it('shows MaintenanceNotice and open LDAP form during maintenance without calling useGewiswebPublicToken', () => {
    hooks.maintenance.mockReturnValue({ active: true, blocksSession: true, isPending: false });
    render(<LoginView />);
    expect(hooks.gewiswebToken).not.toHaveBeenCalled();
    expect(host.textContent).toContain('SudoSOS is in maintenance');
    expect(host.querySelector('h2')).toBeNull();
    expect(host.querySelector('#ldap-account-name')).not.toBeNull();
    const buttons = [...host.querySelectorAll('button')].map((button) => button.textContent?.trim());
    expect(buttons).not.toContain('Sign in with GEWIS');
    expect(buttons).toContain('Sign in');
  });
});

describe('TosGateView and shell routes', () => {
  it('renders PageHeader without subtext above TermsOfServiceGate', () => {
    render(<TosGateView />);
    const header = host.querySelector('header');
    expect(header?.querySelector('h1')?.textContent).toBe('Terms of Service');
    expect(header?.querySelector('p')).toBeNull();
  });

  it('registers exact route IDs via createBackofficeRouter and createFeatureRouteApi', () => {
    const router = createBackofficeRouter({
      history: createMemoryHistory({ initialEntries: ['/backoffice/login'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    const shellApi = createFeatureRouteApi<ShellRouter>();
    const loginApi = shellApi('/public/guest/login');
    const tosApi = shellApi('/pre-tos/tos');
    const homeApi = shellApi('/authenticated/');

    expect(Object.keys(router.routesById)).toEqual(
      expect.arrayContaining([loginApi.id, tosApi.id, homeApi.id]),
    );
  });

  it('syncs the active session theme inside the backoffice RootLayout', () => {
    const router = createBackofficeRouter({
      history: createMemoryHistory({ initialEntries: ['/backoffice/login'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    const RootComponent = router.routeTree.options.component as () => ReactNode;
    document.documentElement.dataset.theme = 'grolsch-green';
    render(
      <SudososApiProvider baseUrl="http://api.test">
        <RootComponent />
      </SudososApiProvider>,
    );
    expect(document.documentElement.dataset.theme).toBe('sudosos-red');
    delete document.documentElement.dataset.theme;
  });
});
