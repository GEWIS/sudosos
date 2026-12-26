import {
  productImageUrl,
  type ProductCategoryResponse,
  type ProductResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import {
  Badge,
  Card,
  CardContent,
  Input,
  Label,
  Money,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
  buildCategoryTree,
  hasActiveProductFilters,
  organDisplayName,
  type CatalogSearch,
  type OrganChoice,
  type ProductFlagFilter,
} from '../hooks/catalog.pure';
import { CategorySelect } from './CategorySelect';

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
  onSelectProduct?: (productId: number) => void;
}

const ALL_VALUE = '__all__';

function productInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?';
}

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
  onSelectProduct,
}: ProductsTabContentProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const showClear = hasActiveProductFilters(search);
  const categoryTree = buildCategoryTree(categories);
  const vatById = new Map<number, VatGroupResponse>(vatGroups.map((group) => [group.id, group]));

  const productsRootState = breadcrumbLinkState([
    { label: t('catalog.breadcrumb'), to: '/catalog', search: { tab: 'products' } },
  ]);

  function handleSelectProduct(productId: number) {
    if (onSelectProduct) {
      onSelectProduct(productId);
      return;
    }
    void navigate({
      to: '/catalog/products/$productId',
      params: { productId: String(productId) },
      state: productsRootState,
    });
  }

  const columns: ColumnDef<ProductResponse>[] = [
    {
      id: 'name',
      header: t('catalog.products.columns.name'),
      cell: ({ row }) => {
        const product = row.original;
        const src = productImageUrl(product.image);
        const flags: string[] = [];
        if (product.featured) flags.push(t('catalog.products.badges.featured'));
        if (product.preferred) flags.push(t('catalog.products.badges.preferred'));
        if (product.priceList) flags.push(t('catalog.products.badges.priceList'));

        return (
          <div className="flex min-w-0 items-center gap-3">
            {src ? (
              <img
                alt={t('catalog.products.image.alt', { name: product.name })}
                className="size-9 shrink-0 rounded-md object-cover"
                src={src}
              />
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-muted/60 text-xs font-medium text-muted-foreground"
              >
                {productInitial(product.name)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Link
                  className={`${ROW_LINK_CLASS} min-w-0 truncate`}
                  onClick={(event) => {
                    if (!onSelectProduct) return;
                    if (
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey ||
                      event.button !== 0
                    ) {
                      return;
                    }
                    event.preventDefault();
                    onSelectProduct(product.id);
                  }}
                  params={{ productId: String(product.id) }}
                  state={productsRootState}
                  to="/catalog/products/$productId"
                >
                  {product.name}
                </Link>
                {product.alcoholPercentage > 0 ? (
                  <Badge className="shrink-0 px-2 py-0 text-[11px] leading-4" variant="warning">
                    {t('catalog.products.badges.alcohol')}
                  </Badge>
                ) : null}
              </div>
              {flags.length > 0 ? (
                <p className="truncate text-xs text-muted-foreground">{flags.join(' / ')}</p>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      id: 'owner',
      header: t('catalog.products.columns.owner'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {organDisplayName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'category',
      header: t('catalog.products.columns.category'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {row.original.category.name}
        </span>
      ),
    },
    {
      id: 'vat',
      header: t('catalog.products.columns.vat'),
      cell: ({ row }) => {
        const vat = vatById.get(row.original.vat.id);
        return (
          <span className="whitespace-nowrap tabular-nums text-muted-foreground">
            {vat ? `${vat.name} (${vat.percentage}%)` : `${row.original.vat.percentage}%`}
          </span>
        );
      },
    },
    {
      id: 'amount',
      header: t('catalog.products.columns.priceInclVat'),
      cell: ({ row }) => (
        <Money
          cents={row.original.priceInclVat.amount}
          className="whitespace-nowrap font-medium"
          locale={i18n.language}
        />
      ),
    },
  ];

  const filterGridClass =
    showOwnerFilter && showCategoryFilter
      ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.95fr)_auto] lg:items-end'
      : showOwnerFilter || showCategoryFilter
        ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-end'
        : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-end';

  return (
    <>
      <Card className="shrink-0" data-testid="catalog-products-filters">
        <CardContent className="p-4">
          <div className={filterGridClass}>
            <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
              <Label htmlFor={`${id}-search`}>{t('catalog.products.searchLabel')}</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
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
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-owner`} id={`${id}-owner-label`}>
                  {t('catalog.products.ownerLabel')}
                </Label>
                <Select
                  onValueChange={(value) =>
                    onSearchChange({
                      owner: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                      page: 1,
                    })
                  }
                  value={search.owner !== undefined ? String(search.owner) : ALL_VALUE}
                >
                  <SelectTrigger aria-labelledby={`${id}-owner-label`} id={`${id}-owner`}>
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
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-category`} id={`${id}-category-label`}>
                  {t('catalog.products.categoryLabel')}
                </Label>
                <CategorySelect
                  ariaLabelledBy={`${id}-category-label`}
                  extraOption={{ value: ALL_VALUE, label: t('catalog.products.allCategories') }}
                  id={`${id}-category`}
                  nodes={categoryTree}
                  onValueChange={(value) =>
                    onSearchChange({
                      category: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                      page: 1,
                    })
                  }
                  showParentCaption={false}
                  value={search.category !== undefined ? String(search.category) : ALL_VALUE}
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-vat`} id={`${id}-vat-label`}>
                {t('catalog.products.vatLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    vat: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                    page: 1,
                  })
                }
                value={search.vat !== undefined ? String(search.vat) : ALL_VALUE}
              >
                <SelectTrigger aria-labelledby={`${id}-vat-label`} id={`${id}-vat`}>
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

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-flag`} id={`${id}-flag-label`}>
                {t('catalog.products.flagLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ flag: value as ProductFlagFilter, page: 1 })
                }
                value={search.flag}
              >
                <SelectTrigger aria-labelledby={`${id}-flag-label`} id={`${id}-flag`}>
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

            <div className="flex h-10 items-center justify-end sm:col-span-2 lg:col-span-1">
              <ClearFiltersButton disabled={!showClear} onClick={onClearFilters}>
                {t('catalog.actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <TableCard
        columnClassNames={{ amount: 'text-right' }}
        columns={columns}
        data-testid="catalog-products-card"
        empty={{
          title: t(showClear ? 'catalog.products.noMatchesTitle' : 'catalog.products.emptyTitle'),
          description: t(
            showClear ? 'catalog.products.noMatchesDescription' : 'catalog.products.emptyDescription',
          ),
          action: showClear ? (
            <ClearFiltersButton onClick={onClearFilters}>
              {t('catalog.actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={`${t('catalog.products.errorTitle')}. ${t('catalog.products.errorDescription')}`}
        onRetry={onRetry}
        onRowClick={(product) => handleSelectProduct(product.id)}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        rows={products}
        skeletonClassNames={{
          name: 'w-40',
          owner: 'w-20',
          category: 'w-24',
          vat: 'w-20',
          amount: 'w-16',
        }}
        state={state}
        tallRows
      />
    </>
  );
}
