// @vitest-environment happy-dom
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { isRedirect } from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import walletEn from '../locales/en.json';
import walletNl from '../locales/nl.json';
import { assembleWalletRouteTree, createRouteTrees } from '../route-trees';
import { WalletNotFound } from './WalletNotFound';

const hooks = vi.hoisted(() => ({
  session: vi.fn(),
  maintenance: vi.fn(),
  wrappedEnabled: vi.fn((_options: { enabled?: boolean }) => ({ data: undefined })),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useMaintenance: hooks.maintenance,
  useLogout: () => vi.fn(),
  useWrappedEnabled: hooks.wrappedEnabled,
  useWrappedPreview: () => ({ data: undefined }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
  useLocation: () => '/unknown',
  Outlet: () => <div data-testid="wallet-outlet">Wallet outlet</div>,
}));

const i18n = createSudososI18n(authLocales, { en: walletEn, nl: walletNl });

let host: HTMLDivElement;
let root: Root;

function renderNotFound() {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <WalletNotFound />
      </I18nextProvider>,
    );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('WalletNotFound', () => {
  it('renders a sign-in card for anonymous visitors', () => {
    hooks.session.mockReturnValue({
      user: null,
      token: null,
      status: 'anonymous',
      hydrated: false,
      can: () => false,
    });

    renderNotFound();

    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(host.querySelector('a[href="/login"]')?.textContent).toBe('Sign in');
    expect(host.querySelector('header')).toBeNull();
  });

  it('renders an in-shell Terms of Service link for pre-ToS sessions', () => {
    hooks.session.mockReturnValue({
      user: { id: 1, type: 'MEMBER', firstName: 'Tessa' },
      token: `e30.${btoa('{}')}.sig`,
      status: 'pre-tos',
      hydrated: true,
      can: () => false,
    });

    renderNotFound();

    expect(host.querySelector('header')).not.toBeNull();
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(host.querySelector('a[href="/tos"]')?.textContent).toBe('Terms of Service');
  });

  it('renders inside AuthenticatedLayout with a link back to the wallet for signed-in users', () => {
    hooks.session.mockReturnValue({
      user: { id: 1, type: 'MEMBER', firstName: 'Ada' },
      token: `e30.${btoa('{}')}.sig`,
      status: 'authenticated',
      hydrated: true,
      can: () => false,
    });

    renderNotFound();

    expect(host.querySelector('header')).not.toBeNull();
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(host.querySelector('main a[href="/"]')?.textContent).toBe('Back to wallet');
  });
});

describe('legacy /admin redirect routes', () => {
  it('redirects /admin and /admin/* to /backoffice with a full document navigation', () => {
    const trees = createRouteTrees();
    const routeTree = assembleWalletRouteTree(trees, {});
    const children = (routeTree.children ?? []) as Array<{
      options: { path?: string; beforeLoad?: () => void };
    }>;

    for (const path of ['/admin', '/admin/$']) {
      const route = children.find((child) => child.options.path === path);
      expect(route).toBeDefined();
      let thrown: unknown;
      try {
        route?.options.beforeLoad?.();
      } catch (err) {
        thrown = err;
      }
      expect(isRedirect(thrown)).toBe(true);
      if (isRedirect(thrown)) {
        expect(thrown.options.href).toBe('/backoffice');
        expect(thrown.options.replace).toBe(true);
        expect(thrown.options.reloadDocument).toBe(true);
      }
    }
  });
});
