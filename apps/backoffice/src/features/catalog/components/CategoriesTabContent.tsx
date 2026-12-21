import type { ProductCategoryResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Input,
  Label,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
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

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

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
              <span
                className={
                  node.depth === 0 ? 'font-medium text-foreground' : 'text-foreground'
                }
              >
                {node.category.name}
              </span>
              {ancestorPath ? (
                <p className="text-xs text-muted-foreground">{ancestorPath}</p>
              ) : null}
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
      header: () => (
        <span className="block text-right">{t('catalog.categories.columns.actions')}</span>
      ),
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
              <Button
                className={
                  hasQuery
                    ? 'shrink-0 whitespace-nowrap'
                    : 'shrink-0 whitespace-nowrap border border-transparent'
                }
                disabled={!hasQuery}
                onClick={() => onQueryChange('')}
                size="sm"
                type="button"
                variant={hasQuery ? 'outline' : 'ghost'}
              >
                {t('catalog.actions.clearFilters')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card
        className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
        data-testid="catalog-categories-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div
            className="min-h-0 overflow-auto lg:flex-1"
            data-testid="catalog-categories-body"
          >
            {state === 'loading' ? (
              <div
                aria-busy="true"
                className="w-full"
                data-testid="catalog-categories-loading-table"
              >
                <table className="w-full caption-bottom text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                    <tr>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.categories.columns.name')}
                      </th>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.categories.columns.parent')}
                      </th>
                      {canUpdate ? (
                        <th className="h-9 whitespace-nowrap px-4 text-right align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                          {t('catalog.categories.columns.actions')}
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {SKELETON_ROWS.map((rowIndex) => (
                      <tr key={rowIndex}>
                        <td className="px-4 py-2.5 align-middle">
                          <Skeleton className="h-5 w-40" />
                        </td>
                        <td className="px-4 py-2.5 align-middle">
                          <Skeleton className="h-5 w-24" />
                        </td>
                        {canUpdate ? (
                          <td className="px-4 py-2.5 align-middle">
                            <div className="flex justify-end">
                              <Skeleton className="h-5 w-12" />
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : state === 'error' ? (
              <div
                className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6"
                data-testid="catalog-categories-error"
              >
                <Alert
                  className="w-full"
                  title={t('catalog.categories.errorTitle')}
                  variant="destructive"
                >
                  {t('catalog.categories.errorDescription')}
                </Alert>
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('catalog.actions.retry')}
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex h-full min-h-56 items-center justify-center p-6">
                <EmptyState
                  action={
                    hasQuery ? (
                      <Button
                        onClick={() => onQueryChange('')}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t('catalog.actions.clearFilters')}
                      </Button>
                    ) : undefined
                  }
                  description={t('catalog.categories.emptyDescription')}
                  title={t('catalog.categories.emptyTitle')}
                />
              </div>
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columns={columns}
                data={filtered}
                dense
                onRowClick={canUpdate ? (node) => onEditCategory(node.category) : undefined}
                stickyHeader
              />
            )}
          </div>

          <div
            className="border-t border-border bg-muted/20 px-6 py-3"
            data-testid="catalog-categories-footer"
          >
            <p className="text-xs text-muted-foreground">
              {t('catalog.categories.immutableNote')}
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
