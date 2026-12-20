import type { ProductCategoryResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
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
import { Pencil, Search } from 'lucide-react';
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
  const tree = buildCategoryTree(categories);
  const filtered = filterCategoryTree(tree, query);

  const columns: ColumnDef<CategoryTreeNode>[] = [
    {
      id: 'name',
      header: t('catalog.categories.columns.name'),
      cell: ({ row }) => {
        const node = row.original;
        return (
          <div
            className="flex items-center gap-2 font-medium text-foreground"
            style={{ paddingLeft: `${node.depth * 1.25}rem` }}
          >
            {node.depth > 0 ? (
              <span aria-hidden="true" className="text-muted-foreground">
                |-
              </span>
            ) : null}
            <span>{node.category.name}</span>
          </div>
        );
      },
    },
    {
      id: 'path',
      header: t('catalog.categories.columns.path'),
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">{row.original.path}</span>
      ),
    },
    {
      id: 'parent',
      header: t('catalog.categories.columns.parent'),
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {row.original.parentName ?? t('catalog.categories.noParent')}
        </span>
      ),
    },
    {
      id: 'level',
      header: t('catalog.categories.columns.level'),
      cell: ({ row }) =>
        row.original.isRoot ? (
          <Badge variant="secondary">{t('catalog.categories.badges.root')}</Badge>
        ) : (
          <Badge variant="outline">{t('catalog.categories.badges.child')}</Badge>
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
            <Pencil aria-hidden="true" className="size-3.5" />
            {t('catalog.actions.edit')}
          </Button>
        </div>
      ),
    });
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="max-w-md space-y-1.5">
          <Label htmlFor={`${id}-search`}>{t('catalog.categories.searchLabel')}</Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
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

        <div className="min-h-[30rem]" data-testid="catalog-categories-body">
          {state === 'loading' ? (
            <div aria-busy="true" className="space-y-2">
              <Skeleton className="h-10 w-full rounded-lg" />
              {SKELETON_ROWS.map((row) => (
                <Skeleton className="h-12 w-full rounded-lg" key={row} />
              ))}
            </div>
          ) : state === 'error' ? (
            <Alert title={t('catalog.categories.errorTitle')} variant="destructive">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t('catalog.categories.errorDescription')}</span>
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('catalog.actions.retry')}
                </Button>
              </div>
            </Alert>
          ) : filtered.length === 0 ? (
            <EmptyState
              action={
                query.trim() ? (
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
          ) : (
            <DataTable columns={columns} data={filtered} />
          )}
        </div>

        <p className="border-t border-border pt-4 text-xs text-muted-foreground">
          {t('catalog.categories.immutableNote')}
        </p>
      </CardContent>
    </Card>
  );
}
