// @vitest-environment happy-dom
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import walletEn from '../locales/en.json';
import walletNl from '../locales/nl.json';
import { PublicLayout } from './PublicLayout';

const hooks = vi.hoisted(() => ({
  session: vi.fn(),
  maintenance: vi.fn(),
  pathname: '/terms',
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useMaintenance: hooks.maintenance,
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
  Outlet: () => <div data-testid="public-outlet">Public outlet</div>,
  useLocation: (options?: { select?: (location: { pathname: string }) => unknown }) =>
    options?.select ? options.select({ pathname: hooks.pathname }) : { pathname: hooks.pathname },
}));

const i18n = createSudososI18n(authLocales, { en: walletEn, nl: walletNl });

let host: HTMLDivElement;
let root: Root;

function renderLayout() {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <PublicLayout />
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
  hooks.pathname = '/terms';
  hooks.session.mockReturnValue({
    user: null,
    token: null,
    status: 'anonymous',
    hydrated: true,
    can: () => false,
  });
  hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('PublicLayout', () => {
  it('pins the footer inside a viewport-height shell and scrolls only main on /terms', () => {
    renderLayout();

    const shell = host.firstElementChild;
    const main = host.querySelector('main');
    const content = main?.firstElementChild;
    const footer = host.querySelector('footer');
    expect(shell?.className).toContain('h-dvh');
    expect(main?.className).toContain('min-h-0');
    expect(main?.className).toContain('overflow-y-auto');
    expect(content?.className).toContain('max-w-2xl');
    expect(footer?.className).toContain('shrink-0');
  });

  it('centers narrower public routes inside the scrollable main container', () => {
    hooks.pathname = '/login';
    renderLayout();

    const content = host.querySelector('main')?.firstElementChild;
    expect(content?.className).toContain('max-w-md');
    expect(content?.className).toContain('justify-center');
  });
});
