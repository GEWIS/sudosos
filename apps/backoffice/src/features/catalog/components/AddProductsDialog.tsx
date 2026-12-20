import type { ProductResponse } from '@sudosos/api';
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
import { useTranslation } from 'react-i18next';
import { organDisplayName, productImageUrl } from '../hooks/catalog.pure';

export interface ProductThumbnailProps {
  name: string;
  image?: string | null;
  alt: string;
}

function productInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : '?';
}

export function ProductThumbnail({ name, image, alt }: ProductThumbnailProps) {
  const src = productImageUrl(image);
  if (src) {
    return <img alt={alt} className="size-8 shrink-0 rounded-md object-cover" src={src} />;
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted/60 text-xs font-medium text-muted-foreground"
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
}

export function AddProductsDialog({
  open,
  onOpenChange,
  candidates,
  assignedCount,
  productSearch,
  onProductSearchChange,
  onAddProduct,
}: AddProductsDialogProps) {
  const { t, i18n } = useTranslation();

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('catalog.containers.productsCard.addLabel')}</DialogTitle>
          <DialogDescription>
            {t('catalog.containers.productsCard.crossOrganHint')}
          </DialogDescription>
        </DialogHeader>

        <Input
          aria-label={t('catalog.containers.productsCard.addPlaceholder')}
          className="h-9"
          onChange={(event) => onProductSearchChange(event.target.value)}
          placeholder={t('catalog.containers.productsCard.addPlaceholder')}
          type="search"
          value={productSearch}
        />

        {candidates.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('catalog.containers.productsCard.noMatches')}
          </p>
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
                    <p className="truncate text-sm font-medium text-foreground">{product.name}</p>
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
          <Button onClick={() => onOpenChange(false)} size="sm" type="button">
            {t('catalog.containers.products.doneButton', { defaultValue: 'Done' })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
