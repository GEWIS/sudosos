// @vitest-environment happy-dom
import { SudososApiProvider } from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackofficeRouteTrees } from '../route-trees';
import { BackofficeBreadcrumb } from './BackofficeBreadcrumb';
import type { BackofficeNavItem } from './navigation.pure';

const USERS_NAV: BackofficeNavItem = {
  id: 'users',
  domain: 'people',
  order: 1,
  to: '/users',
  labelKey: 'users.nav',
  isAllowed: () => true,
};

const LOCALES = {
  en: { shell: { notFound: { title: 'Page not found' } }, users: { nav: 'Users' } },
  nl: { shell: { notFound: { title: 'Pagina niet gevonden' } }, users: { nav: 'Gebruikers' } },
};

function UserPage() {
  const [name, setName] = useState<string>();
  return (
    <>
      <BackofficeBreadcrumb
        current={name}
        fallback={{ label: 'Users', to: '/users' }}
        isLoading={name === undefined}
      />
      <button onClick={() => setName('Anna Jansen')} type="button">
        Load
      </button>
    </>
  );
}

describe('backoffice page titles', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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

  async function open(path: string) {
    const trees = createBackofficeRouteTrees();
    const list = createRoute({ getParentRoute: () => trees.root, path: '/users' });
    const detail = createRoute({
      getParentRoute: () => trees.root,
      path: '/users/$userId',
      component: UserPage,
    });
    const router = createRouter({
      routeTree: trees.root.addChildren([list, detail]),
      basepath: '/backoffice',
      history: createMemoryHistory({ initialEntries: [path] }),
      context: {
        session: undefined!,
        credentials: undefined!,
        queryClient: undefined!,
        navItems: [USERS_NAV],
      },
    });
    const i18n = createSudososI18n(authLocales, LOCALES);
    await i18n.changeLanguage('en');
    await router.load();
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <SudososApiProvider baseUrl="http://api.test">
            <RouterProvider router={router} />
          </SudososApiProvider>
        </I18nextProvider>,
      );
    });
    return { router, i18n };
  }

  it('names the section, adds the record once it loads and drops it on leaving', async () => {
    const { router, i18n } = await open('/backoffice/users');
    expect(document.title).toBe('Users | SudoSOS');

    await act(() => router.navigate({ to: '/users/$userId', params: { userId: '3' } }));
    expect(document.title).toBe('Users | SudoSOS');

    act(() => host.querySelector('button')!.click());
    expect(document.title).toBe('Anna Jansen - Users | SudoSOS');

    await act(async () => {
      await i18n.changeLanguage('nl');
    });
    expect(document.title).toBe('Anna Jansen - Gebruikers | SudoSOS');

    await act(() => router.navigate({ to: '/users' }));
    expect(document.title).toBe('Gebruikers | SudoSOS');
  });

  it('says so when the page does not exist', async () => {
    await open('/backoffice/nope');
    expect(document.title).toBe('Page not found | SudoSOS');
  });
});
