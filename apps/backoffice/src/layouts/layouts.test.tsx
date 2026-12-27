// @vitest-environment happy-dom
import type { SessionUser } from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { Users } from 'lucide-react';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BackofficeAccessUnknownState,
  BackofficeHydratingState,
  BackofficeNoAccessState,
} from './AccessStates';
import { BackofficeFooter } from './BackofficeFooter';
import { BackofficeLayout, resolveBackofficeShellView } from './BackofficeLayout';
import { BackofficeMenu } from './BackofficeMenu';
import { BackofficeNotFound } from './BackofficeNotFound';
import { BackofficeSidebar } from './BackofficeSidebar';
import type { BackofficeNavItem } from './navigation.pure';
import { PreTosLayout } from './PreTosLayout';
import { PublicLayout } from './PublicLayout';

const hooks = vi.hoisted(() => ({
  session: vi.fn(),
  maintenance: vi.fn(),
  logout: vi.fn(),
  saveBeta: vi.fn(),
  betaPending: false,
  betaFailed: false,
  pathname: '/',
  navItems: [] as readonly BackofficeNavItem[],
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useMaintenance: hooks.maintenance,
  useLogout: () => hooks.logout,
  useSaveBetaPreference: () => ({
    save: hooks.saveBeta,
    pending: hooks.betaPending,
    failed: hooks.betaFailed,
  }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Outlet: () => <div data-testid="outlet">Outlet content</div>,
  useLocation: (opts?: { select?: (loc: { pathname: string }) => string }) =>
    opts?.select ? opts.select({ pathname: hooks.pathname }) : { pathname: hooks.pathname },
  useRouteContext: () => ({ navItems: hooks.navItems }),
  Link: ({
    to,
    children,
    ...rest
  }: {
    to: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={`/backoffice${to === '/' ? '' : to}`} {...rest}>
      {children}
    </a>
  ),
}));

const shellTestLocale = {
  shell: {
    title: 'Backoffice',
    goToWallet: 'Go to Wallet',
    betaSaveFailed: 'Could not save your preference. Please try again.',
    domains: {
      people: 'People & Access',
      catalog: 'Catalog & Points of Sale',
      'money-in': 'Money In',
      'money-out': 'Money Out',
      ledger: 'Ledger & Accounting',
      operations: 'Operations',
    },
    nav: {
      label: 'Backoffice navigation',
      open: 'Open navigation',
      close: 'Close navigation',
      drawerTitle: 'Navigation',
      drawerDescription: 'Navigate between backoffice sections.',
      overview: 'Overview',
    },
    tos: { title: 'Terms of Service' },
    states: {
      loading: 'Loading backoffice',
      accessUnknownTitle: 'Access unknown',
      accessUnknownBody:
        'We could not check your permissions. Check your connection and try again.',
      noAccessTitle: 'No backoffice access',
      noAccessBody: 'Your account does not have permission to open the SudoSOS backoffice.',
    },
    notFound: {
      title: 'Page not found',
      body: 'The backoffice page you requested does not exist.',
      backToOverview: 'Back to Overview',
      signIn: 'Sign in',
    },
  },
};

const i18n = createSudososI18n(authLocales, { en: shellTestLocale, nl: shellTestLocale });

const makeJwt = (payload: object) =>
  `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(payload))}.sig`;

const adminToken = makeJwt({ user: { id: 1, type: 'LOCAL_ADMIN' } });
const lesserToken = makeJwt({ user: { id: 4, type: 'MEMBER' }, posId: 9 });
const adminUser: SessionUser = {
  id: 1,
  type: 'LOCAL_ADMIN',
  firstName: 'Ada',
  lastName: 'Admin',
  email: 'ada@sudosos.nl',
};

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function setSessionState(overrides: Record<string, unknown> = {}) {
  hooks.session.mockReturnValue({
    user: adminUser,
    token: adminToken,
    organs: [],
    permissions: [],
    acceptedToS: 'ACCEPTED',
    overrideMaintenance: false,
    hydrated: true,
    hydrationStatus: 'ready',
    retryHydration: vi.fn(),
    status: 'authenticated',
    can: () => true,
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  hooks.betaPending = false;
  hooks.betaFailed = false;
  hooks.pathname = '/';
  hooks.navItems = [];
  hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });
  setSessionState();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('resolveBackofficeShellView', () => {
  const allowAll = () => true;
  const denyAll = () => false;

  it('covers every decision step in priority order', () => {
    expect(
      resolveBackofficeShellView({
        user: null,
        token: null,
        status: 'anonymous',
        hydrated: false,
        hydrationStatus: 'idle',
        can: denyAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('hidden');

    expect(
      resolveBackofficeShellView({
        user: adminUser,
        token: adminToken,
        status: 'pre-tos',
        hydrated: false,
        hydrationStatus: 'idle',
        can: allowAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('hidden');

    expect(
      resolveBackofficeShellView({
        user: { id: 4, type: 'MEMBER' },
        token: lesserToken,
        status: 'pre-tos',
        hydrated: false,
        hydrationStatus: 'idle',
        can: allowAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('no-access');

    expect(
      resolveBackofficeShellView({
        user: adminUser,
        token: adminToken,
        status: 'authenticated',
        hydrated: false,
        hydrationStatus: 'pending',
        can: allowAll,
        maintenanceBlocksSession: true,
      }),
    ).toBe('maintenance-blocked');

    expect(
      resolveBackofficeShellView({
        user: adminUser,
        token: adminToken,
        status: 'authenticated',
        hydrated: false,
        hydrationStatus: 'pending',
        can: denyAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('hydrating');

    expect(
      resolveBackofficeShellView({
        user: adminUser,
        token: adminToken,
        status: 'authenticated',
        hydrated: false,
        hydrationStatus: 'error',
        can: denyAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('access-unknown');

    expect(
      resolveBackofficeShellView({
        user: adminUser,
        token: adminToken,
        status: 'authenticated',
        hydrated: true,
        hydrationStatus: 'ready',
        can: denyAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('no-access');

    expect(
      resolveBackofficeShellView({
        user: adminUser,
        token: adminToken,
        status: 'authenticated',
        hydrated: true,
        hydrationStatus: 'ready',
        can: allowAll,
        maintenanceBlocksSession: false,
      }),
    ).toBe('ready');
  });
});

describe('BackofficeMenu', () => {
  it('renders Go to Wallet, Profile, and Sign out when showAppLinks is true and switches language', async () => {
    render(<BackofficeMenu user={adminUser} />);
    const trigger = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Ada Admin'),
    );
    expect(trigger).toBeTruthy();
    await act(async () => {
      trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(document.querySelector('a[href="/"]')?.textContent).toContain('Go to Wallet');
    expect(document.querySelector('a[href="/profile"]')?.textContent).toContain('Profile');
    expect(document.querySelector('[role=menu]')?.textContent).toContain('Sign out');

    const langTrigger = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Language'),
    );
    await act(async () => {
      langTrigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const dutchItem = [...document.querySelectorAll('[role=menuitemradio]')].find((el) =>
      el.textContent?.includes('Nederlands'),
    );
    await act(async () => {
      dutchItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(i18n.language).toBe('nl');
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('hides Go to Wallet and Profile in pre-ToS mode and falls back to email or empty name', async () => {
    render(
      <BackofficeMenu
        showAppLinks={false}
        user={{ id: 2, type: 'LOCAL_ADMIN', email: 'only@sudosos.nl' }}
      />,
    );
    const trigger = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('only@sudosos.nl'),
    );
    expect(trigger).toBeTruthy();
    await act(async () => {
      trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(document.querySelector('[role=menu] a[href="/"]')).toBeNull();
    expect(document.querySelector('[role=menu] a[href="/profile"]')).toBeNull();
    expect(document.querySelector('[role=menu]')?.textContent).toContain('Sign out');

    render(<BackofficeMenu showAppLinks={false} user={{ id: 3, type: 'LOCAL_ADMIN' }} />);
    expect(host.querySelector('button[aria-label="Menu"]')).not.toBeNull();
  });
});

describe('BackofficeFooter', () => {
  it('opens the contact dialog with configured treasurer email and hides trial link when disabled', async () => {
    vi.stubEnv('VITE_WALLET_TRIAL', 'false');
    vi.stubEnv('BACKOFFICE_FINANCIAL_RESPONSIBLE', 'penningmeester@gewis.nl');
    render(<BackofficeFooter />);
    expect(host.textContent).not.toContain('Return to classic SudoSOS');
    const contactButton = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Contact'),
    );
    await act(async () => {
      contactButton?.click();
    });
    expect(document.querySelector('a[href="mailto:penningmeester@gewis.nl"]')).not.toBeNull();
    expect(document.querySelector('a[href="https://github.com/GEWIS/sudosos"]')).not.toBeNull();
  });

  it('renders beta preference button for authenticated trial users and handles save failure', async () => {
    vi.stubEnv('VITE_WALLET_TRIAL', 'true');
    hooks.betaFailed = true;
    render(<BackofficeFooter />);
    const returnButton = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Return to classic SudoSOS'),
    );
    expect(returnButton).toBeTruthy();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not save your preference',
    );
    await act(async () => {
      returnButton?.click();
    });
    expect(hooks.saveBeta).toHaveBeenCalledWith(false, expect.any(Function));
  });

  it('renders a direct disable-beta link for anonymous trial visitors and omits it for pre-ToS', () => {
    vi.stubEnv('VITE_WALLET_TRIAL', 'true');
    setSessionState({ status: 'anonymous', user: null, token: null });
    render(<BackofficeFooter />);
    expect(host.querySelector('a[href="/disable-beta"]')?.textContent).toContain(
      'Return to classic SudoSOS',
    );

    setSessionState({ status: 'pre-tos' });
    render(<BackofficeFooter />);
    expect(host.textContent).not.toContain('Return to classic SudoSOS');
  });
});

describe('BackofficeSidebar and AccessStates', () => {
  it('renders Overview, visible grouped items with icons, and Go to Wallet footer', () => {
    const onNavigate = vi.fn();
    const items: readonly BackofficeNavItem[] = [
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
        id: 'access-control',
        domain: 'people',
        order: 2,
        to: '/access-control',
        labelKey: 'shell.domains.catalog',
        isAllowed: () => true,
      },
      {
        id: 'hidden',
        domain: 'operations',
        order: 1,
        to: '/ops',
        labelKey: 'shell.domains.operations',
        isAllowed: () => false,
      },
    ];
    render(
      <BackofficeSidebar
        access={{ user: adminUser, token: adminToken, can: () => true }}
        currentPathname="/users"
        navItems={items}
        onNavigate={onNavigate}
      />,
    );
    expect(host.textContent).toContain('Overview');
    expect(host.textContent).toContain('People & Access');
    expect(host.textContent).not.toContain('Operations');
    expect(host.querySelector('a[href="/"]')?.textContent).toContain('Go to Wallet');
    const usersLink = host.querySelector('a[href="/backoffice/users"]');
    expect(usersLink?.getAttribute('aria-current')).toBe('page');
    act(() => {
      usersLink?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('wires retry and sign-out callbacks on AccessStates', () => {
    const onRetry = vi.fn();
    const onSignOut = vi.fn();

    render(<BackofficeHydratingState />);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading backoffice');

    render(<BackofficeAccessUnknownState onRetry={onRetry} onSignOut={onSignOut} />);
    expect(host.querySelector('h1')?.textContent).toBe('Access unknown');
    const retryBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    const signOutBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Sign out');
    act(() => {
      retryBtn?.click();
      signOutBtn?.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onSignOut).toHaveBeenCalledTimes(1);

    render(<BackofficeNoAccessState onSignOut={onSignOut} />);
    expect(host.querySelector('h1')?.textContent).toBe('No backoffice access');
    expect(host.querySelector('a[href="/"]')?.textContent).toBe('Go to Wallet');
  });
});

describe('BackofficeLayout, PublicLayout, PreTosLayout, and BackofficeNotFound', () => {
  it('renders every BackofficeLayout state including mobile drawer and maintenance banner', async () => {
    const retryHydration = vi.fn();

    setSessionState({ user: null, token: null, status: 'anonymous' });
    render(<BackofficeLayout />);
    expect(host.innerHTML).toBe('');

    setSessionState({ hydrated: false, hydrationStatus: 'pending' });
    render(<BackofficeLayout />);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading backoffice');
    expect(host.querySelector('button[aria-label="Open navigation"]')).toBeNull();

    setSessionState({ hydrated: false, hydrationStatus: 'error', retryHydration });
    render(<BackofficeLayout />);
    expect(host.querySelector('h1')?.textContent).toBe('Access unknown');

    setSessionState({ hydrated: true, can: () => false });
    render(<BackofficeLayout />);
    expect(host.querySelector('h1')?.textContent).toBe('No backoffice access');
    expect(host.querySelector('aside')).toBeNull();

    hooks.maintenance.mockReturnValue({ active: true, blocksSession: true, isPending: false });
    setSessionState({ hydrated: true, can: () => true });
    render(<BackofficeLayout />);
    expect(host.textContent).toContain('SudoSOS is in maintenance');
    expect(host.querySelector('[data-testid="outlet"]')).toBeNull();
    expect(host.querySelector('aside')).toBeNull();

    hooks.maintenance.mockReturnValue({ active: true, blocksSession: false, isPending: false });
    setSessionState({ hydrated: true, can: () => true, overrideMaintenance: true });
    render(<BackofficeLayout />);
    const bannerStatus = host.querySelector('[role="status"]');
    expect(bannerStatus?.textContent).toContain('SudoSOS is in maintenance');
    expect(bannerStatus?.closest('main')).toBeNull();
    expect(host.querySelector('main [role="status"]')).toBeNull();
    expect(host.querySelector('[data-testid="outlet"]')).not.toBeNull();
    const openNavBtn = host.querySelector('button[aria-label="Open navigation"]') as HTMLButtonElement;
    expect(openNavBtn).not.toBeNull();
    await act(async () => {
      openNavBtn.click();
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    const drawerOverview = document.querySelector('[role="dialog"] a[href="/backoffice"]');
    await act(async () => {
      drawerOverview?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
  });

  it('waits for ping in PublicLayout and keeps Outlet mounted during maintenance', () => {
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: true });
    render(<PublicLayout />);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading...');
    expect(host.querySelector('[data-testid="outlet"]')).toBeNull();

    hooks.maintenance.mockReturnValue({ active: true, blocksSession: true, isPending: false });
    render(<PublicLayout />);
    expect(host.querySelector('[data-testid="outlet"]')).not.toBeNull();
  });

  it('gates PreTosLayout on pre-ToS status, valid session, ping completion, and maintenance', () => {
    setSessionState({ status: 'authenticated' });
    render(<PreTosLayout />);
    expect(host.innerHTML).toBe('');

    setSessionState({ status: 'pre-tos', token: lesserToken });
    render(<PreTosLayout />);
    expect(host.innerHTML).toBe('');

    setSessionState({ status: 'pre-tos', token: adminToken });
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: true });
    render(<PreTosLayout />);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading...');
    expect(host.querySelector('[data-testid="outlet"]')).toBeNull();

    hooks.maintenance.mockReturnValue({ active: true, blocksSession: true, isPending: false });
    render(<PreTosLayout />);
    expect(host.textContent).toContain('SudoSOS is in maintenance');
    expect(host.querySelector('[data-testid="outlet"]')).toBeNull();

    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });
    render(<PreTosLayout />);
    expect(host.querySelector('[data-testid="outlet"]')).not.toBeNull();
    expect(host.firstElementChild?.className).toContain('h-dvh');
    expect(host.querySelector('main')?.className).toContain('min-h-0');
    expect(host.querySelector('main')?.className).toContain('overflow-y-auto');
    expect(host.querySelector('footer')?.className).toContain('shrink-0');
  });

  it('renders BackofficeNotFound cleanly for anonymous, pre-ToS, and authenticated users', () => {
    setSessionState({ status: 'anonymous', user: null, token: null });
    render(<BackofficeNotFound />);
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(host.querySelector('a[href="/backoffice/login"]')).not.toBeNull();

    setSessionState({ status: 'pre-tos', user: adminUser, token: adminToken });
    render(<BackofficeNotFound />);
    expect(host.querySelector('a[href="/backoffice/tos"]')).not.toBeNull();

    setSessionState({ status: 'authenticated', user: adminUser, token: adminToken });
    render(<BackofficeNotFound />);
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(host.querySelector('a[href="/backoffice"]')).not.toBeNull();
    expect(host.querySelector('aside')).not.toBeNull();
  });
});
