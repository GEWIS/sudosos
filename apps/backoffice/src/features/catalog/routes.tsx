import { canOpenCatalog } from '@sudosos/api';
import { createRoute } from '@tanstack/react-router';
import { Package } from 'lucide-react';
import type {
  BackofficeFeatureRouter,
  BackofficeFeatureRoutes,
  BackofficeNavItem,
  BackofficeRouteTrees,
} from '../../route-trees';
import { parseCatalogSearch, toCatalogSearchParams } from './hooks/catalog.pure';
import { CatalogView } from './views/CatalogView';
import { ContainerDetailView } from './views/ContainerDetailView';
import { ProductDetailView } from './views/ProductDetailView';

export const navItems: readonly BackofficeNavItem[] = [
  {
    id: 'catalog',
    domain: 'catalog',
    order: 1,
    to: '/catalog',
    labelKey: 'catalog.nav',
    icon: Package,
    isAllowed: ({ can }) => canOpenCatalog(can),
  },
];

export function registerRoutes(trees: BackofficeRouteTrees) {
  const catalogWorkspace = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/catalog',
    validateSearch: (raw: Record<string, unknown>) =>
      toCatalogSearchParams(parseCatalogSearch(raw)),
    component: CatalogView,
  });

  const productDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/catalog/products/$productId',
    component: ProductDetailView,
  });

  const containerDetail = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/catalog/containers/$containerId',
    component: ContainerDetailView,
  });

  return {
    authenticated: [catalogWorkspace, productDetail, containerDetail],
  } as const satisfies BackofficeFeatureRoutes;
}

export type CatalogRouter = BackofficeFeatureRouter<ReturnType<typeof registerRoutes>>;
