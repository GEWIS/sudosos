import type {
  ProductCategoryResponse,
  ProductResponse,
  VatGroupResponse,
} from '@sudosos/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Money,
} from '@sudosos/ui';
import { ArrowLeft, CheckCircle2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { organDisplayName, productImageUrl, type OrganChoice } from '../hooks/catalog.pure';
import { CreateProductForm } from './CreateProductDialog';

export interface ProductThumbnailProps {
  name: string;
  image?: string | null;
  alt: string;
  className?: string;
}

function productInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : '?';
}

export function ProductThumbnail({
  name,
  image,
  alt,
  className = 'size-8 shrink-0 rounded-md',
}: ProductThumbnailProps) {
  const src = productImageUrl(image);
  if (src) {
    return <img alt={alt} className={`${className} object-cover`} src={src} />;
  }
  return (
    <span
      aria-hidden="true"
      className={`${className} flex items-center justify-center bg-muted/60 text-xs font-medium text-muted-foreground`}
    >
      {productInitial(name)}
    </span>
  );
}

export interface AddProductsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: readonly ProductResponse[];
  assignedCount: number;
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  onAddProduct: (product: ProductResponse) => void;
  canCreateProduct?: boolean;
  createProductOrgans?: readonly OrganChoice[];
  createProductCategories?: readonly ProductCategoryResponse[];
  createProductVatGroups?: readonly VatGroupResponse[];
  defaultOwnerId?: number;
}

export function AddProductsDialog({
  open,
  onOpenChange,
  candidates,
  assignedCount,
  productSearch,
  onProductSearchChange,
  onAddProduct,
  canCreateProduct = false,
  createProductOrgans = [],
  createProductCategories = [],
  createProductVatGroups = [],
  defaultOwnerId,
}: AddProductsDialogProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<'pick' | 'create'>('pick');
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);

  const allowCreate =
    canCreateProduct &&
    createProductOrgans.length > 0 &&
    createProductCategories.length > 0 &&
    createProductVatGroups.length > 0;

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setMode('pick');
      setCreatedBanner(null);
    }
    onOpenChange(nextOpen);
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent className="max-w-lg">
        {mode === 'create' && allowCreate ? (
          <>
            <DialogHeader>
              <div className="mb-1">
                <button
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  onClick={() => setMode('pick')}
                  type="button"
                >
                  <ArrowLeft aria-hidden="true" className="size-3.5" />
                  {t('catalog.containers.productsCard.backToProducts')}
                </button>
              </div>
              <DialogTitle>{t('catalog.containers.productsCard.createTitle')}</DialogTitle>
              <DialogDescription>
                {t('catalog.containers.productsCard.createDescription')}
              </DialogDescription>
            </DialogHeader>

            <CreateProductForm
              cancelLabel={t('catalog.containers.productsCard.backToProducts')}
              categories={createProductCategories}
              defaultOwnerId={defaultOwnerId}
              initialName={productSearch.trim()}
              onCancel={() => setMode('pick')}
              onCreated={(created) => {
                onAddProduct(created);
                onProductSearchChange('');
                setCreatedBanner(
                  t('catalog.containers.productsCard.createdAndAdded', { name: created.name }),
                );
                setMode('pick');
              }}
              organs={createProductOrgans}
              submitLabel={t('catalog.containers.productsCard.createAndAdd')}
              vatGroups={createProductVatGroups}
            />
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('catalog.containers.productsCard.addLabel')}</DialogTitle>
              <DialogDescription>
                {t('catalog.containers.productsCard.crossOrganHint')}
              </DialogDescription>
            </DialogHeader>

            <div className="flex items-center gap-2">
              <Input
                aria-label={t('catalog.containers.productsCard.addPlaceholder')}
                className="h-9 flex-1"
                onChange={(event) => {
                  setCreatedBanner(null);
                  onProductSearchChange(event.target.value);
                }}
                placeholder={t('catalog.containers.productsCard.addPlaceholder')}
                type="search"
                value={productSearch}
              />
              {allowCreate ? (
                <Button
                  className="shrink-0"
                  onClick={() => {
                    setCreatedBanner(null);
                    setMode('create');
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  {t('catalog.containers.productsCard.createNewAction')}
                </Button>
              ) : null}
            </div>

            {createdBanner ? (
              <p className="inline-flex items-center gap-1.5 text-xs text-success" role="status">
                <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
                {createdBanner}
              </p>
            ) : null}

            {candidates.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-sm text-muted-foreground">
                  {t('catalog.containers.productsCard.noMatches')}
                </p>
                {allowCreate ? (
                  <Button
                    onClick={() => {
                      setCreatedBanner(null);
                      setMode('create');
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    {t('catalog.containers.productsCard.createNewAction')}
                  </Button>
                ) : null}
              </div>
            ) : (
              <ul className="max-h-72 divide-y divide-border/60 overflow-y-auto">
                {candidates.map((product) => (
                  <li
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    key={product.id}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ProductThumbnail
                        alt={t('catalog.products.image.alt', { name: product.name })}
                        image={product.image}
                        name={product.name}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {product.name}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {organDisplayName(product.owner)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Money
                        cents={product.priceInclVat.amount}
                        className="text-sm"
                        locale={i18n.language}
                      />
                      <Button
                        aria-label={`${t('catalog.containers.productsCard.addAction')} ${product.name}`}
                        onClick={() => onAddProduct(product)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t('catalog.containers.productsCard.addAction')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
              <p className="text-xs text-muted-foreground tabular-nums">
                {t('catalog.containers.sellerCard.productCount')}:{' '}
                <span className="font-mono font-medium text-foreground">{assignedCount}</span>
              </p>
              <Button onClick={() => handleOpenChange(false)} size="sm" type="button">
                {t('catalog.containers.products.doneButton', { defaultValue: 'Done' })}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
