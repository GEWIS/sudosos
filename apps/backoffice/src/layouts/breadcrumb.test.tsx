// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackofficeBreadcrumb } from './BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  crumbKey,
  extendBreadcrumbTrail,
  MAX_BREADCRUMB_TRAIL,
  readBreadcrumbTrail,
  resolveBreadcrumbTrail,
  type BreadcrumbCrumb,
} from './breadcrumb.pure';

const CATALOG_CRUMB: BreadcrumbCrumb = {
  label: 'Catalog',
  to: '/catalog',
  search: { tab: 'containers' },
};

const CONTAINER_CRUMB: BreadcrumbCrumb = {
  label: 'BAC Borrel Bar',
  to: '/catalog/containers/$containerId',
  params: { containerId: '3' },
};

const PRODUCT_CRUMB: BreadcrumbCrumb = {
  label: 'La Chouffe Tripel',
  to: '/catalog/products/$productId',
  params: { productId: '5' },
};

describe('breadcrumb.pure', () => {
  it('validates stored breadcrumb trails and falls back cleanly on invalid or empty state', () => {
    expect(readBreadcrumbTrail(null)).toEqual([]);
    expect(readBreadcrumbTrail({})).toEqual([]);
    expect(readBreadcrumbTrail({ breadcrumbTrail: 'nope' })).toEqual([]);
    expect(
      readBreadcrumbTrail({
        breadcrumbTrail: [
          null,
          { label: '', to: '/catalog' },
          { label: 'Bad', to: '' },
          { label: 'Bad params', to: '/x', params: { a: 1 } },
          { label: 'Bad search', to: '/x', search: ['nope'] },
          CATALOG_CRUMB,
        ],
      }),
    ).toEqual([CATALOG_CRUMB]);

    expect(resolveBreadcrumbTrail(undefined, CATALOG_CRUMB)).toEqual([CATALOG_CRUMB]);
    expect(
      resolveBreadcrumbTrail(
        breadcrumbLinkState([CATALOG_CRUMB, CONTAINER_CRUMB]),
        CATALOG_CRUMB,
        crumbKey(CONTAINER_CRUMB),
      ),
    ).toEqual([CATALOG_CRUMB]);
    expect(
      resolveBreadcrumbTrail(
        breadcrumbLinkState([CONTAINER_CRUMB]),
        CATALOG_CRUMB,
        crumbKey(CONTAINER_CRUMB),
      ),
    ).toEqual([CATALOG_CRUMB]);
  });

  it('deduplicates loops and caps long trails while preserving the root crumb', () => {
    const step1 = extendBreadcrumbTrail([CATALOG_CRUMB], CONTAINER_CRUMB);
    expect(step1).toEqual([CATALOG_CRUMB, CONTAINER_CRUMB]);

    const loopBack = extendBreadcrumbTrail([CATALOG_CRUMB, CONTAINER_CRUMB, PRODUCT_CRUMB], CONTAINER_CRUMB);
    expect(loopBack).toEqual([CATALOG_CRUMB, CONTAINER_CRUMB]);

    const userA: BreadcrumbCrumb = { label: 'BAC', to: '/users/$userId', params: { userId: '9' } };
    const userB: BreadcrumbCrumb = { label: 'Alice', to: '/users/$userId', params: { userId: '3' } };
    const longTrail = extendBreadcrumbTrail(
      [CATALOG_CRUMB, CONTAINER_CRUMB, PRODUCT_CRUMB, userA],
      userB,
    );
    expect(longTrail).toHaveLength(MAX_BREADCRUMB_TRAIL);
    expect(longTrail[0]).toEqual(CATALOG_CRUMB);
    expect(longTrail[longTrail.length - 1]).toEqual(userB);
  });
});

describe('BackofficeBreadcrumb', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  async function mountTrail(initialPath: string, initialTrail?: readonly BreadcrumbCrumb[]) {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const catalogRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog',
      component: () => <div data-testid="page-catalog">Catalog page</div>,
    });
    const containerRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/containers/$containerId',
      component: () => (
        <div>
          <BackofficeBreadcrumb current="BAC Borrel Bar" fallback={CATALOG_CRUMB} />
          <div data-testid="page-container">Container page</div>
        </div>
      ),
    });
    const productRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/catalog/products/$productId',
      component: () => (
        <div>
          <BackofficeBreadcrumb fallback={CATALOG_CRUMB} />
          <div data-testid="page-product">Product page</div>
        </div>
      ),
    });
    const history = createMemoryHistory({ initialEntries: [initialPath] });
    const router = createRouter({
      routeTree: rootRoute.addChildren([catalogRoute, containerRoute, productRoute]),
      history,
    });
    if (initialTrail) {
      await router.navigate({
        to: '/catalog/products/$productId',
        params: { productId: '5' },
        state: breadcrumbLinkState(initialTrail),
      });
    } else {
      await router.load();
    }

    await act(async () => {
      root.render(<RouterProvider router={router} />);
    });
    return router;
  }

  it('renders a single quiet back link when opened directly', async () => {
    await mountTrail('/catalog/products/5');
    const links = Array.from(host.querySelectorAll('nav a'));
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toBe('Catalog');
  });

  it('ends the trail with the current page and unwinds state when clicking an ancestor', async () => {
    await mountTrail('/catalog/products/5', [CATALOG_CRUMB, CONTAINER_CRUMB]);
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('nav a'));
    expect(links.map((link) => link.textContent)).toEqual(['Catalog', 'BAC Borrel Bar']);

    await act(async () => {
      links[1]?.click();
    });

    expect(host.querySelector('[data-testid="page-container"]')).not.toBeNull();
    const unwoundLinks = Array.from(host.querySelectorAll('nav a'));
    expect(unwoundLinks.map((link) => link.textContent)).toEqual(['Catalog']);
    expect(host.querySelector('nav [aria-current="page"]')?.textContent).toBe('BAC Borrel Bar');
  });
});
