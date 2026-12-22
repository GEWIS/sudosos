import type {
  ContainerResponse,
  ProductCategoryResponse,
  ProductResponse,
  VatGroupResponse,
} from '@sudosos/api';
import {
  Alert,
  Button,
  EmptyState,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CatalogSearch, CatalogTab, OrganChoice } from '../hooks/catalog.pure';
import { CategoriesTabContent } from './CategoriesTabContent';
import { ContainersTabContent } from './ContainersTabContent';
import { ProductsTabContent, type CatalogListState } from './ProductsTabContent';

export interface CatalogWorkspaceContentProps {
  availableTabs: readonly CatalogTab[];
  activeTab: CatalogTab | null;
  search: CatalogSearch;
  selfServiceNotice:
    | { kind: 'editable'; organNames: readonly string[] }
    | { kind: 'locked' }
    | null;
  canAddProducts: (container: ContainerResponse) => boolean;
  canCreateProduct: boolean;
  canCreateContainer: boolean;
  canCreateCategory: boolean;
  canUpdateCategory: boolean;
  showOwnerFilter: boolean;
  showCategoryFilter: boolean;
  organs: readonly OrganChoice[];
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  productsState: CatalogListState;
  products: readonly ProductResponse[];
  productsTotal: number;
  containersState: CatalogListState;
  containers: readonly ContainerResponse[];
  containersTotal: number;
  categoriesState: CatalogListState;
  onTabChange: (tab: CatalogTab) => void;
  onSearchChange: (patch: Partial<CatalogSearch>) => void;
  onClearFilters: () => void;
  onRetryProducts: () => void;
  onRetryContainers: () => void;
  onRetryCategories: () => void;
  onAddProducts: (container: ContainerResponse) => void;
  onOpenCreateProduct: () => void;
  onOpenCreateContainer: () => void;
  onOpenCreateCategory: () => void;
  onOpenEditCategory: (category: ProductCategoryResponse) => void;
  onSelectProduct?: (productId: number) => void;
  onSelectContainer?: (containerId: number) => void;
}

export function CatalogWorkspaceContent({
  availableTabs,
  activeTab,
  search,
  selfServiceNotice,
  canAddProducts,
  canCreateProduct,
  canCreateContainer,
  canCreateCategory,
  canUpdateCategory,
  showOwnerFilter,
  showCategoryFilter,
  organs,
  categories,
  vatGroups,
  productsState,
  products,
  productsTotal,
  containersState,
  containers,
  containersTotal,
  categoriesState,
  onTabChange,
  onSearchChange,
  onClearFilters,
  onRetryProducts,
  onRetryContainers,
  onRetryCategories,
  onAddProducts,
  onOpenCreateProduct,
  onOpenCreateContainer,
  onOpenCreateCategory,
  onOpenEditCategory,
  onSelectProduct,
  onSelectContainer,
}: CatalogWorkspaceContentProps) {
  const { t } = useTranslation();

  let headerAction = null;
  if (activeTab === 'products' && canCreateProduct) {
    headerAction = (
      <Button onClick={onOpenCreateProduct} type="button">
        <Plus aria-hidden="true" className="size-4" />
        {t('catalog.actions.newProduct')}
      </Button>
    );
  } else if (activeTab === 'containers' && canCreateContainer) {
    headerAction = (
      <Button onClick={onOpenCreateContainer} type="button">
        <Plus aria-hidden="true" className="size-4" />
        {t('catalog.actions.newContainer')}
      </Button>
    );
  } else if (activeTab === 'categories' && canCreateCategory) {
    headerAction = (
      <Button onClick={onOpenCreateCategory} type="button">
        <Plus aria-hidden="true" className="size-4" />
        {t('catalog.actions.newCategory')}
      </Button>
    );
  }

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid="catalog-workspace"
      data-viewport-fit={activeTab !== null ? '' : undefined}
    >
      <PageHeader actions={headerAction} className="shrink-0" title={t('catalog.title')} />

      {selfServiceNotice?.kind === 'locked' ? (
        <Alert className="shrink-0" variant="info">
          {t('catalog.selfService.lockedNotice')}
        </Alert>
      ) : null}

      {activeTab === null ? (
        <EmptyState
          description={t('catalog.noAccess.description')}
          title={t('catalog.noAccess.title')}
        />
      ) : (
        <Tabs
          className="lg:min-h-0 lg:flex-1"
          onValueChange={(value) => onTabChange(value as CatalogTab)}
          value={activeTab}
          variant="underline"
        >
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border">
            <TabsList className="-mb-px w-auto border-b-0">
              {availableTabs.map((tab) => (
                <TabsTrigger key={tab} value={tab}>
                  {t(`catalog.tabs.${tab}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            {selfServiceNotice?.kind === 'editable' ? (
              <p
                className="pb-2 text-xs text-muted-foreground sm:pb-0"
                data-testid="catalog-self-service-status"
              >
                {t('catalog.selfService.editableOrgans', {
                  organs: selfServiceNotice.organNames.join(', '),
                })}
              </p>
            ) : null}
          </div>

          {availableTabs.includes('products') ? (
            <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="products">
              <ProductsTabContent
                categories={categories}
                onClearFilters={onClearFilters}
                onRetry={onRetryProducts}
                onSearchChange={onSearchChange}
                onSelectProduct={onSelectProduct}
                organs={organs}
                products={products}
                search={search}
                showCategoryFilter={showCategoryFilter}
                showOwnerFilter={showOwnerFilter}
                state={productsState}
                totalCount={productsTotal}
                vatGroups={vatGroups}
              />
            </TabsContent>
          ) : null}

          {availableTabs.includes('containers') ? (
            <TabsContent
              className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1"
              value="containers"
            >
              <ContainersTabContent
                canAddProducts={canAddProducts}
                containers={containers}
                onAddProducts={onAddProducts}
                onClearFilters={onClearFilters}
                onRetry={onRetryContainers}
                onSearchChange={onSearchChange}
                onSelectContainer={onSelectContainer}
                organs={organs}
                search={search}
                showOwnerFilter={showOwnerFilter}
                state={containersState}
                totalCount={containersTotal}
              />
            </TabsContent>
          ) : null}

          {availableTabs.includes('categories') ? (
            <TabsContent
              className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1"
              value="categories"
            >
              <CategoriesTabContent
                canUpdate={canUpdateCategory}
                categories={categories}
                onEditCategory={onOpenEditCategory}
                onQueryChange={(value) => onSearchChange({ q: value, page: 1 })}
                onRetry={onRetryCategories}
                query={search.q}
                state={categoriesState}
              />
            </TabsContent>
          ) : null}
        </Tabs>
      )}
    </div>
  );
}
