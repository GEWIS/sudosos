import { createRoute, type AnyRootRoute } from '@tanstack/react-router';
import { parseBannerListSearch } from './banners.pure';
import { BannersView } from './views/BannersView';

export function registerRoutes(rootRoute: AnyRootRoute) {
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/operations/banners',
      validateSearch: (search: Record<string, unknown>) => parseBannerListSearch(search),
      component: BannersView,
    }),
  ];
}
