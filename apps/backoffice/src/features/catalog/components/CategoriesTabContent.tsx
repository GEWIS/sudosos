import type { ProductCategoryResponse } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  type ColumnDef,
} from '@sudosos/ui';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { TableCard } from '../../../lib/TableCard';
import {
  buildCategoryTree,
  filterCategoryTree,
  type CategoryTreeNode,
} from '../hooks/catalog.pure';
import type { CatalogListState } from './ProductsTabContent';

export interface CategoriesTabContentProps {
  state: CatalogListState;
  categories: readonly ProductCategoryResponse[];
  query: string;
  canUpdate: boolean;
  onQueryChange: (value: string) => void;
  onEditCategory: (category: ProductCategoryResponse) => void;
  onRetry: () => void;
}

export function CategoriesTabContent({
  state,
  categories,
  query,
  canUpdate,
  onQueryChange,
  onEditCategory,
  onRetry,
}: CategoriesTabContentProps) {
  const { t } = useTranslation();
  const id = useId();
  const hasQuery = query.trim().length > 0;
  const tree = buildCategoryTree(categories);
  const filtered = filterCategoryTree(tree, query);

  const columns: ColumnDef<CategoryTreeNode>[] = [
    {
      id: 'name',
      header: t('catalog.categories.columns.name'),
      cell: ({ row }) => {
        const node = row.original;
        const separatorIndex = node.path.lastIndexOf(' / ');
        const ancestorPath =
          hasQuery && node.depth > 0 && separatorIndex > 0
            ? node.path.slice(0, separatorIndex)
            : null;

        return (
          <div style={node.depth > 0 ? { paddingLeft: `${node.depth * 20}px` } : undefined}>
            <div className={node.depth > 0 ? 'border-l border-border/70 pl-3' : undefined}>
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={
                    node.depth === 0
                      ? 'min-w-0 truncate font-medium text-foreground'
                      : 'min-w-0 truncate text-foreground'
                  }
                >
                  {node.category.name}
                </span>
                {ancestorPath ? (
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {ancestorPath}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      id: 'parent',
      header: t('catalog.categories.columns.parent'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {row.original.parentName ?? '-'}
        </span>
      ),
    },
  ];

  if (canUpdate) {
    columns.push({
      id: 'actions',
      header: () => <span className="sr-only">{t('catalog.categories.columns.actions')}</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            aria-label={`${t('catalog.actions.edit')} ${row.original.category.name}`}
            onClick={() => onEditCategory(row.original.category)}
            size="sm"
            type="button"
            variant="ghost"
          >
            {t('catalog.actions.edit')}
          </Button>
        </div>
      ),
    });
  }

  return (
    <>
      <Card className="shrink-0" data-testid="catalog-categories-filters">
        <CardContent className="p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex w-full flex-col gap-1.5 sm:max-w-md">
              <Label htmlFor={`${id}-search`}>{t('catalog.categories.searchLabel')}</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  id={`${id}-search`}
                  onChange={(event) => onQueryChange(event.target.value)}
                  placeholder={t('catalog.categories.searchPlaceholder')}
                  type="search"
                  value={query}
                />
              </div>
            </div>

            <div className="flex h-10 items-center justify-end">
              <ClearFiltersButton disabled={!hasQuery} onClick={() => onQueryChange('')}>
                {t('catalog.actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <TableCard
        columnClassNames={{ actions: 'w-px' }}
        columns={columns}
        data-testid="catalog-categories-card"
        empty={{
          title: t(
            hasQuery ? 'catalog.categories.noMatchesTitle' : 'catalog.categories.emptyTitle',
          ),
          description: t(
            hasQuery
              ? 'catalog.categories.noMatchesDescription'
              : 'catalog.categories.emptyDescription',
          ),
          action: hasQuery ? (
            <ClearFiltersButton onClick={() => onQueryChange('')}>
              {t('catalog.actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={`${t('catalog.categories.errorTitle')}. ${t('catalog.categories.errorDescription')}`}
        footer={
          <div
            className="border-t border-border bg-muted/20 px-6 py-3"
            data-testid="catalog-categories-footer"
          >
            <p className="text-xs text-muted-foreground">
              {t('catalog.categories.immutableNote')}
            </p>
          </div>
        }
        onRetry={onRetry}
        onRowClick={canUpdate ? (node) => onEditCategory(node.category) : undefined}
        rows={filtered}
        skeletonClassNames={{
          name: 'w-40',
          parent: 'w-24',
          actions: 'w-12',
        }}
        state={state}
        tallRows={canUpdate}
      />
    </>
  );
}
