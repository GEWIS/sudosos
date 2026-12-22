import {
  useCatalogOrgans,
  useContainersList,
  useProductCategories,
  useProductsList,
  useSession,
  useVatGroups,
  type ProductCategoryResponse,
} from '@sudosos/api';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { CatalogWorkspaceContent } from '../components/CatalogWorkspaceContent';
import { CategoryDialog } from '../components/CategoryDialog';
import { CreateContainerDialog } from '../components/CreateContainerDialog';
import { CreateProductDialog } from '../components/CreateProductDialog';
import type { CatalogListState } from '../components/ProductsTabContent';
import {
  availableCatalogTabs,
  organDisplayName,
  parseCatalogSearch,
  resolveCatalogTab,
  resolveMemberOrgans,
  resolveWritableOrgans,
  toCatalogSearchParams,
  toContainersListParams,
  toProductsListParams,
  type CatalogSearch,
  type CatalogTab,
  type OrganChoice,
} from '../hooks/catalog.pure';

const USER_LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

function toListState(query: { isError: boolean; isSuccess: boolean }): CatalogListState {
  if (query.isError) return 'error';
  if (query.isSuccess) return 'loaded';
  return 'loading';
}

export function CatalogView() {
  const { can, organs: sessionOrgans } = useSession();
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseCatalogSearch(rawSearch);

  const [createProductOpen, setCreateProductOpen] = useState(false);
  const [createContainerOpen, setCreateContainerOpen] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ProductCategoryResponse | null>(null);

  const tabs = availableCatalogTabs(can);
  const activeTab = resolveCatalogTab(search.tab, tabs);

  const canListProducts = can('get', 'all', 'Product', '*');
  const canListContainers = can('get', 'all', 'Container', '*');
  const canListCategories = can('get', 'all', 'ProductCategory', '*');
  const canListVat = can('get', 'all', 'VatGroup', '*');
  const canListOrgans = USER_LOOKUP_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );

  const canCreateAllProducts = can('create', 'all', 'Product', '*');
  const canCreateOrganProducts = can('create', 'organ', 'Product', '*');
  const canCreateAllContainers = can('create', 'all', 'Container', '*');
  const canCreateOrganContainers = can('create', 'organ', 'Container', '*');
  const canCreateCategory = can('create', 'all', 'ProductCategory', '*');
  const canUpdateCategory = can('update', 'all', 'ProductCategory', '*');
  const canDeleteCategory = can('delete', 'all', 'ProductCategory', '*');

  const productsQuery = useProductsList(
    toProductsListParams(search),
    activeTab === 'products' && canListProducts,
  );
  const containersQuery = useContainersList(
    toContainersListParams(search),
    activeTab === 'containers' && canListContainers,
  );
  const categoriesQuery = useProductCategories(
    canListCategories && (activeTab === 'products' || activeTab === 'categories'),
  );
  const vatGroupsQuery = useVatGroups(canListVat && activeTab === 'products');
  const organsQuery = useCatalogOrgans(
    canListOrgans && (activeTab === 'products' || activeTab === 'containers'),
  );

  const memberOrgans = resolveMemberOrgans(sessionOrgans, organsQuery.data);
  const filterOrgans: OrganChoice[] = (organsQuery.data ?? [])
    .filter((organ) => !organ.deleted)
    .map((organ) => ({
      id: organ.id,
      name: organDisplayName(organ),
      productSelfService: organ.productSelfService === true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const writableProductOrgans = resolveWritableOrgans(
    canCreateAllProducts,
    canCreateOrganProducts,
    organsQuery.data,
    memberOrgans,
  );
  const writableContainerOrgans = resolveWritableOrgans(
    canCreateAllContainers,
    canCreateOrganContainers,
    organsQuery.data,
    memberOrgans,
  );

  const canCreateProduct =
    canListCategories &&
    canListVat &&
    writableProductOrgans.length > 0 &&
    (canCreateAllProducts || canCreateOrganProducts);
  const canCreateContainer =
    writableContainerOrgans.length > 0 && (canCreateAllContainers || canCreateOrganContainers);

  const isOrganOnlyWriter =
    !canCreateAllProducts &&
    !canCreateAllContainers &&
    (canCreateOrganProducts || canCreateOrganContainers) &&
    memberOrgans.length > 0;

  const editableMemberOrgans = memberOrgans.filter((organ) => organ.productSelfService);
  const selfServiceNotice = isOrganOnlyWriter
    ? editableMemberOrgans.length > 0
      ? {
          kind: 'editable' as const,
          organNames: editableMemberOrgans.map((organ) => organ.name),
        }
      : { kind: 'locked' as const }
    : null;

  function handleTabChange(nextTab: CatalogTab) {
    void navigate({
      to: '/catalog',
      resetScroll: false,
      search: toCatalogSearchParams({
        ...parseCatalogSearch({}),
        tab: nextTab,
        pageSize: search.pageSize,
      }),
    });
  }

  function handleSearchChange(patch: Partial<CatalogSearch>) {
    const next: CatalogSearch = {
      ...search,
      tab: activeTab ?? search.tab,
      ...patch,
    };
    void navigate({
      to: '/catalog',
      resetScroll: false,
      search: toCatalogSearchParams(next),
      replace: 'q' in patch,
    });
  }

  function handleClearFilters() {
    void navigate({
      to: '/catalog',
      resetScroll: false,
      search: toCatalogSearchParams({
        ...parseCatalogSearch({}),
        tab: activeTab ?? undefined,
        pageSize: search.pageSize,
      }),
    });
  }

  return (
    <>
      <CatalogWorkspaceContent
        activeTab={activeTab}
        availableTabs={tabs}
        canCreateCategory={canCreateCategory}
        canCreateContainer={canCreateContainer}
        canCreateProduct={canCreateProduct}
        canUpdateCategory={canUpdateCategory}
        categories={categoriesQuery.data ?? []}
        categoriesState={toListState(categoriesQuery)}
        containers={containersQuery.data?.records ?? []}
        containersState={toListState(containersQuery)}
        containersTotal={containersQuery.data?._pagination.count ?? 0}
        onClearFilters={handleClearFilters}
        onOpenCreateCategory={() => {
          setEditingCategory(null);
          setCategoryDialogOpen(true);
        }}
        onOpenCreateContainer={() => setCreateContainerOpen(true)}
        onOpenCreateProduct={() => setCreateProductOpen(true)}
        onOpenEditCategory={(category) => {
          setEditingCategory(category);
          setCategoryDialogOpen(true);
        }}
        onRetryCategories={() => void categoriesQuery.refetch()}
        onRetryContainers={() => void containersQuery.refetch()}
        onRetryProducts={() => void productsQuery.refetch()}
        onSearchChange={handleSearchChange}
        onTabChange={handleTabChange}
        organs={filterOrgans}
        products={productsQuery.data?.records ?? []}
        productsState={toListState(productsQuery)}
        productsTotal={productsQuery.data?._pagination.count ?? 0}
        search={search}
        selfServiceNotice={selfServiceNotice}
        showCategoryFilter={canListCategories}
        showOwnerFilter={canListOrgans}
        vatGroups={vatGroupsQuery.data ?? []}
      />

      {canCreateProduct ? (
        <CreateProductDialog
          categories={categoriesQuery.data ?? []}
          onCreated={(productId) =>
            void navigate({
              to: '/catalog/products/$productId',
              params: { productId: String(productId) },
            })
          }
          onOpenChange={setCreateProductOpen}
          open={createProductOpen}
          organs={writableProductOrgans}
          vatGroups={vatGroupsQuery.data ?? []}
        />
      ) : null}

      {canCreateContainer ? (
        <CreateContainerDialog
          canListProducts={canListProducts}
          onCreated={(containerId) =>
            void navigate({
              to: '/catalog/containers/$containerId',
              params: { containerId: String(containerId) },
            })
          }
          onOpenChange={setCreateContainerOpen}
          open={createContainerOpen}
          organs={writableContainerOrgans}
        />
      ) : null}

      {canCreateCategory || canUpdateCategory ? (
        <CategoryDialog
          canDelete={canDeleteCategory}
          categories={categoriesQuery.data ?? []}
          editingCategory={editingCategory}
          onOpenChange={setCategoryDialogOpen}
          open={categoryDialogOpen}
        />
      ) : null}
    </>
  );
}
