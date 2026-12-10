import { createSudososQueryClient, type QueryClient } from '@sudosos/api';
import { CredentialHandoff } from '@sudosos/auth';
import { createRouter, type AnyRoute, type RouterHistory } from '@tanstack/react-router';
import {
  assembleWalletRouteTree,
  createRouteTrees,
  type FeatureRouteModule,
  type FeatureRoutes,
} from './route-trees';

const featureRouteModules = import.meta.glob<FeatureRouteModule>('./features/*/routes.tsx', {
  eager: true,
});

const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Parse query parameters as raw strings without JSON coercion, so values like `token=1e5` stay
 * `"1e5"` across both hard loads and SPA navigations. Repeated keys become string arrays; typed
 * routes can coerce fields in `validateSearch` (for example with `z.coerce.number()`).
 */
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

/**
 * Serialize search objects with `URLSearchParams` (leading `?`, or `""` when empty). Preserves
 * single values and repeated-key arrays without JSON-quoting strings.
 */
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

export interface CreateWalletRouterOptions {
  history?: RouterHistory;
  isServer?: boolean;
  origin?: string;
  queryClient?: QueryClient;
}

/** The wallet router. The app passes the live session in through `RouterProvider`'s context. */
export function createWalletRouter(options?: CreateWalletRouterOptions) {
  const trees = createRouteTrees();
  const featureRoutes = Object.values(featureRouteModules).map((mod) => mod.registerRoutes(trees));
  const childrenOf = (tree: keyof FeatureRoutes): AnyRoute[] =>
    featureRoutes.flatMap((routes) => routes[tree] ?? []);

  const routeTree = assembleWalletRouteTree(trees, {
    guest: childrenOf('guest'),
    public: childrenOf('public'),
    preTos: childrenOf('preTos'),
    authenticated: childrenOf('authenticated'),
  });

  return createRouter({
    routeTree,
    history: options?.history,
    isServer: options?.isServer,
    origin: options?.origin,
    parseSearch,
    stringifySearch,
    context: {
      session: undefined!,
      credentials: new CredentialHandoff(),
      queryClient: options?.queryClient ?? createSudososQueryClient(),
    },
  });
}
