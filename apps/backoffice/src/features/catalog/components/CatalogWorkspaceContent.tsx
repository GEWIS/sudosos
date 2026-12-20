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
  onOpenCreateProduct: () => void;
  onOpenCreateContainer: () => void;
  onOpenCreateCategory: () => void;
  onOpenEditCategory: (category: ProductCategoryResponse) => void;
}

export function CatalogWorkspaceContent({
  availableTabs,
  activeTab,
  search,
  selfServiceNotice,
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
  onOpenCreateProduct,
  onOpenCreateContainer,
  onOpenCreateCategory,
  onOpenEditCategory,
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
    <div className="space-y-6" data-testid="catalog-workspace">
      <PageHeader actions={headerAction} title={t('catalog.title')} />

      {selfServiceNotice?.kind === 'editable' ? (
        <Alert variant="info">
          {t('catalog.selfService.editableOrgans', {
            organs: selfServiceNotice.organNames.join(', '),
          })}
        </Alert>
      ) : selfServiceNotice?.kind === 'locked' ? (
        <Alert variant="info">{t('catalog.selfService.lockedNotice')}</Alert>
      ) : null}

      {activeTab === null ? (
        <EmptyState
          description={t('catalog.noAccess.description')}
          title={t('catalog.noAccess.title')}
        />
      ) : (
        <Tabs
          onValueChange={(value) => onTabChange(value as CatalogTab)}
          value={activeTab}
        >
          <TabsList>
            {availableTabs.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {t(`catalog.tabs.${tab}`)}
              </TabsTrigger>
            ))}
          </TabsList>

          {availableTabs.includes('products') ? (
            <TabsContent value="products">
              <ProductsTabContent
                categories={categories}
                onClearFilters={onClearFilters}
                onRetry={onRetryProducts}
                onSearchChange={onSearchChange}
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
            <TabsContent value="containers">
              <ContainersTabContent
                containers={containers}
                onClearFilters={onClearFilters}
                onRetry={onRetryContainers}
                onSearchChange={onSearchChange}
                organs={organs}
                search={search}
                showOwnerFilter={showOwnerFilter}
                state={containersState}
                totalCount={containersTotal}
              />
            </TabsContent>
          ) : null}

          {availableTabs.includes('categories') ? (
            <TabsContent value="categories">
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
