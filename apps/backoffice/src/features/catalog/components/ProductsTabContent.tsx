import type {
  ProductCategoryResponse,
  ProductResponse,
  VatGroupResponse,
} from '@sudosos/api';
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
  Money,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ImageOff, Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildCategoryTree,
  CATALOG_PAGE_SIZE_OPTIONS,
  hasActiveProductFilters,
  organDisplayName,
  productImageUrl,
  type CatalogSearch,
  type OrganChoice,
  type ProductFlagFilter,
} from '../hooks/catalog.pure';

export type CatalogListState = 'loading' | 'error' | 'loaded';

export interface ProductsTabContentProps {
  state: CatalogListState;
  products: readonly ProductResponse[];
  totalCount: number;
  search: CatalogSearch;
  organs: readonly OrganChoice[];
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  showOwnerFilter: boolean;
  showCategoryFilter: boolean;
  onSearchChange: (patch: Partial<CatalogSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5] as const;
const ALL_VALUE = '__all__';

export function ProductsTabContent({
  state,
  products,
  totalCount,
  search,
  organs,
  categories,
  vatGroups,
  showOwnerFilter,
  showCategoryFilter,
  onSearchChange,
  onClearFilters,
  onRetry,
}: ProductsTabContentProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const showClear = hasActiveProductFilters(search);
  const categoryTree = buildCategoryTree(categories);
  const vatById = new Map<number, VatGroupResponse>(vatGroups.map((group) => [group.id, group]));

  const columns: ColumnDef<ProductResponse>[] = [
    {
      id: 'image',
      header: t('catalog.products.columns.image'),
      cell: ({ row }) => {
        const src = productImageUrl(row.original.image);
        return src ? (
          <img
            alt={t('catalog.products.image.alt', { name: row.original.name })}
            className="size-10 rounded-lg border border-border object-cover"
            src={src}
          />
        ) : (
          <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground">
            <ImageOff aria-hidden="true" className="size-4" />
          </div>
        );
      },
    },
    {
      id: 'name',
      header: t('catalog.products.columns.name'),
      cell: ({ row }) => {
        const product = row.original;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              className="font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
              params={{ productId: String(product.id) }}
              to="/catalog/products/$productId"
            >
              {product.name}
            </Link>
            {product.alcoholPercentage > 0 ? (
              <Badge variant="warning">{t('catalog.products.badges.alcohol')}</Badge>
            ) : null}
            {product.featured ? (
              <Badge variant="secondary">{t('catalog.products.badges.featured')}</Badge>
            ) : null}
            {product.preferred ? (
              <Badge variant="outline">{t('catalog.products.badges.preferred')}</Badge>
            ) : null}
            {product.priceList ? (
              <Badge variant="outline">{t('catalog.products.badges.priceList')}</Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      id: 'owner',
      header: t('catalog.products.columns.owner'),
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {organDisplayName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'category',
      header: t('catalog.products.columns.category'),
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">{row.original.category.name}</span>
      ),
    },
    {
      id: 'price',
      header: () => (
        <span className="block text-right">{t('catalog.products.columns.priceInclVat')}</span>
      ),
      cell: ({ row }) => (
        <div className="text-right">
          <Money cents={row.original.priceInclVat.amount} locale={i18n.language} />
        </div>
      ),
    },
    {
      id: 'vat',
      header: t('catalog.products.columns.vat'),
      cell: ({ row }) => {
        const vat = vatById.get(row.original.vat.id);
        return (
          <span className="text-sm text-muted-foreground tabular-nums">
            {vat ? `${vat.name} (${vat.percentage}%)` : `${row.original.vat.percentage}%`}
          </span>
        );
      },
    },
    {
      id: 'revision',
      header: () => (
        <span className="block text-right">{t('catalog.products.columns.revision')}</span>
      ),
      cell: ({ row }) => (
        <span className="block text-right text-sm text-muted-foreground tabular-nums">
          v{row.original.revision}
        </span>
      ),
    },
  ];

  const from = totalCount === 0 ? 0 : (search.page - 1) * search.pageSize + 1;
  const to = Math.min(totalCount, search.page * search.pageSize);

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)]">
          <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
            <Label htmlFor={`${id}-search`}>{t('catalog.products.searchLabel')}</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                className="pl-9"
                id={`${id}-search`}
                onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                placeholder={t('catalog.products.searchPlaceholder')}
                type="search"
                value={search.q}
              />
            </div>
          </div>

          {showOwnerFilter ? (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-owner`}>{t('catalog.products.ownerLabel')}</Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    owner: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                    page: 1,
                  })
                }
                value={search.owner !== undefined ? String(search.owner) : ALL_VALUE}
              >
                <SelectTrigger aria-label={t('catalog.products.ownerLabel')} id={`${id}-owner`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>{t('catalog.products.allOwners')}</SelectItem>
                  {organs.map((organ) => (
                    <SelectItem key={organ.id} value={String(organ.id)}>
                      {organ.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {showCategoryFilter ? (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-category`}>{t('catalog.products.categoryLabel')}</Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    category: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                    page: 1,
                  })
                }
                value={search.category !== undefined ? String(search.category) : ALL_VALUE}
              >
                <SelectTrigger
                  aria-label={t('catalog.products.categoryLabel')}
                  id={`${id}-category`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>{t('catalog.products.allCategories')}</SelectItem>
                  {categoryTree.map((node) => (
                    <SelectItem key={node.category.id} value={String(node.category.id)}>
                      {node.path}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor={`${id}-vat`}>{t('catalog.products.vatLabel')}</Label>
            <Select
              onValueChange={(value) =>
                onSearchChange({
                  vat: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                  page: 1,
                })
              }
              value={search.vat !== undefined ? String(search.vat) : ALL_VALUE}
            >
              <SelectTrigger aria-label={t('catalog.products.vatLabel')} id={`${id}-vat`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_VALUE}>{t('catalog.products.allVatGroups')}</SelectItem>
                {vatGroups
                  .filter((group) => !group.deleted)
                  .map((group) => (
                    <SelectItem key={group.id} value={String(group.id)}>
                      {group.name} ({group.percentage}%)
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${id}-flag`}>{t('catalog.products.flagLabel')}</Label>
            <Select
              onValueChange={(value) =>
                onSearchChange({ flag: value as ProductFlagFilter, page: 1 })
              }
              value={search.flag}
            >
              <SelectTrigger aria-label={t('catalog.products.flagLabel')} id={`${id}-flag`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('catalog.products.flags.all')}</SelectItem>
                <SelectItem value="featured">{t('catalog.products.flags.featured')}</SelectItem>
                <SelectItem value="preferred">{t('catalog.products.flags.preferred')}</SelectItem>
                <SelectItem value="priceList">{t('catalog.products.flags.priceList')}</SelectItem>
                <SelectItem value="alcohol">{t('catalog.products.flags.alcohol')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {showClear ? (
          <div className="flex justify-end">
            <Button onClick={onClearFilters} size="sm" type="button" variant="ghost">
              {t('catalog.actions.clearFilters')}
            </Button>
          </div>
        ) : null}

        <div className="min-h-[30rem]" data-testid="catalog-products-body">
          {state === 'loading' ? (
            <div aria-busy="true" className="space-y-2">
              <Skeleton className="h-10 w-full rounded-lg" />
              {SKELETON_ROWS.map((row) => (
                <Skeleton className="h-14 w-full rounded-lg" key={row} />
              ))}
            </div>
          ) : state === 'error' ? (
            <Alert title={t('catalog.products.errorTitle')} variant="destructive">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t('catalog.products.errorDescription')}</span>
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('catalog.actions.retry')}
                </Button>
              </div>
            </Alert>
          ) : products.length === 0 ? (
            <EmptyState
              action={
                showClear ? (
                  <Button onClick={onClearFilters} size="sm" type="button" variant="outline">
                    {t('catalog.actions.clearFilters')}
                  </Button>
                ) : undefined
              }
              description={t('catalog.products.emptyDescription')}
              title={t('catalog.products.emptyTitle')}
            />
          ) : (
            <DataTable columns={columns} data={[...products]} />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted-foreground">
          <span>
            {t('catalog.pagination.summary', {
              from,
              to,
              total: totalCount,
            })}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground" htmlFor={`${id}-page-size`}>
                {t('catalog.pagination.rowsPerPage')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ pageSize: Number.parseInt(value, 10), page: 1 })
                }
                value={String(search.pageSize)}
              >
                <SelectTrigger
                  aria-label={t('catalog.pagination.rowsPerPage')}
                  className="h-8 w-20"
                  id={`${id}-page-size`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATALOG_PAGE_SIZE_OPTIONS.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <span className="tabular-nums">
              {t('catalog.pagination.pageOf', { page: search.page, pages: totalPages })}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                disabled={search.page <= 1}
                onClick={() => onSearchChange({ page: Math.max(1, search.page - 1) })}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('catalog.actions.previous')}
              </Button>
              <Button
                disabled={search.page >= totalPages}
                onClick={() => onSearchChange({ page: Math.min(totalPages, search.page + 1) })}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('catalog.actions.next')}
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
