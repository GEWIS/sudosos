import { createSudososQueryClient, type QueryClient } from '@sudosos/api';
import { CredentialHandoff } from '@sudosos/auth';
import { createRouterViewTransitionOptions, PAGE_MAIN_SCROLL_SELECTOR } from '@sudosos/ui';
import { createRouter, type AnyRoute, type RouterHistory } from '@tanstack/react-router';
import { BackofficeNotFound } from './layouts/BackofficeNotFound';
import type { BackofficeNavItem } from './layouts/navigation.pure';
import { BACKOFFICE_BASE } from './layouts/route-access.pure';
import {
  assembleBackofficeRouteTree,
  createBackofficeRouteTrees,
  type BackofficeFeatureRouteModule,
  type BackofficeFeatureRoutes,
} from './route-trees';

const featureRouteModules = import.meta.glob<BackofficeFeatureRouteModule>(
  './features/*/routes.tsx',
  {
    eager: true,
  },
);

const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export function parseSearch(searchStr: string): Record<string, unknown> {
  const params = new URLSearchParams(searchStr);
  const result: Record<string, unknown> = {};
  for (const [key, value] of params.entries()) {
    if (UNSAFE_KEYS.has(key)) continue;
    if (Object.hasOwn(result, key)) {
      const existing = result[key];
      result[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) {
          params.append(key, String(item));
        }
      }
    } else {
      params.append(key, String(value));
    }
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export interface CreateBackofficeRouterOptions {
  history?: RouterHistory;
  isServer?: boolean;
  origin?: string;
  queryClient?: QueryClient;
  navItems?: readonly BackofficeNavItem[];
}

export function createBackofficeRouter(options?: CreateBackofficeRouterOptions) {
  const trees = createBackofficeRouteTrees();
  const modules = Object.values(featureRouteModules);
  const featureRoutes = modules.map((mod) => mod.registerRoutes(trees));
  const discoveredNavItems = modules.flatMap((mod) => mod.navItems ?? []);
  const childrenOf = (tree: keyof BackofficeFeatureRoutes): AnyRoute[] =>
    featureRoutes.flatMap((routes) => routes[tree] ?? []);

  const routeTree = assembleBackofficeRouteTree(trees, {
    guest: childrenOf('guest'),
    public: childrenOf('public'),
    preTos: childrenOf('preTos'),
    authenticated: childrenOf('authenticated'),
  });

  return createRouter({
    routeTree,
    basepath: BACKOFFICE_BASE,
    defaultNotFoundComponent: BackofficeNotFound,
    defaultViewTransition: createRouterViewTransitionOptions({
      basepath: BACKOFFICE_BASE,
      rootIsParent: false,
      excludePaths: ['/login', '/tos'],
    }),
    defaultPreload: 'intent',
    scrollRestoration: !options?.isServer && typeof history !== 'undefined',
    scrollToTopSelectors: [PAGE_MAIN_SCROLL_SELECTOR],
    history: options?.history,
    isServer: options?.isServer,
    origin: options?.origin,
    parseSearch,
    stringifySearch,
    context: {
      session: undefined!,
      credentials: new CredentialHandoff(),
      queryClient: options?.queryClient ?? createSudososQueryClient(),
      navItems: options?.navItems ?? discoveredNavItems,
    },
  });
}
