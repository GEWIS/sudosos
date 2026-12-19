// @vitest-environment happy-dom
import { authLocales, type AuthMessageKey } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { GewiswebCallbackView } from './GewiswebCallbackView';

const hooks = vi.hoisted(() => ({
  loaderData: vi.fn<() => { failure: AuthMessageKey; next: string }>(),
}));

vi.mock('../../../route-trees', () => ({
  createFeatureRouteApi: () => () => ({ useLoaderData: hooks.loaderData }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children?: ReactNode }) => (
    <a data-router-link="true" href={to}>
      {children}
    </a>
  ),
}));

const i18n = createSudososI18n(authLocales, { en: { session: en }, nl: { session: nl } });

let host: HTMLDivElement;
let root: Root;

function renderView() {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <GewiswebCallbackView />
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
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('GewiswebCallbackView', () => {
  it('links back to /backoffice/login with a full document link when the failed login targeted backoffice', () => {
    hooks.loaderData.mockReturnValue({ failure: 'gewisweb.failed', next: '/backoffice/?ref=1' });

    renderView();

    expect(host.textContent).toContain('Signing in with GEWIS failed. Please try again.');
    const backLink = host.querySelector('a[href="/backoffice/login"]');
    expect(backLink).not.toBeNull();
    expect(backLink?.textContent).toBe('Back to sign-in');
    expect(backLink?.getAttribute('data-router-link')).toBeNull();
    expect(host.querySelector('a[href="/login"]')).toBeNull();
  });

  it('links back to /login via the wallet router when the failed login targeted the wallet', () => {
    hooks.loaderData.mockReturnValue({ failure: 'gewisweb.failed', next: '/' });

    renderView();

    expect(host.textContent).toContain('Signing in with GEWIS failed. Please try again.');
    const backLink = host.querySelector('a[href="/login"]');
    expect(backLink).not.toBeNull();
    expect(backLink?.textContent).toBe('Back to sign-in');
    expect(backLink?.getAttribute('data-router-link')).toBe('true');
    expect(host.querySelector('a[href="/backoffice/login"]')).toBeNull();
  });
});
