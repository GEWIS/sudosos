import type { ContainerWithProductsResponse, ProductResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { ArrowLeft, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProductThumbnail } from '../../../lib/ProductThumbnail';
import { mostUsedCategoryId, organDisplayName } from '../hooks/catalog.pure';
import type { ContainerProductsEditor } from '../hooks/useContainerProducts';
import { ContainerProductStatus } from './ContainerProductStatus';
import { CreateProductForm } from './CreateProductDialog';

export interface AddProductsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  containerName: string;
  container: ContainerWithProductsResponse | undefined;
  editor: ContainerProductsEditor;
  loadFailed?: boolean;
  onRetry?: () => void;
}

const SKELETON_ROWS = [0, 1, 2] as const;

export function AddProductsDialog({
  open,
  onOpenChange,
  containerName,
  container,
  editor,
  loadFailed = false,
  onRetry,
}: AddProductsDialogProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<'pick' | 'create'>('pick');
  const [creating, setCreating] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const allowCreate =
    container !== undefined &&
    editor.canCreateProduct &&
    editor.createProductCategories.length > 0 &&
    editor.createProductVatGroups.length > 0;
  const assignedIds = new Set(container?.products.map((product) => product.id));
  const candidates = editor.availableProducts.filter((product) => !assignedIds.has(product.id));
  const isLoading = container === undefined || editor.isLoadingProducts;

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setMode('pick');
      editor.onProductSearchChange('');
      editor.onClearStatus();
    }
    onOpenChange(nextOpen);
  }

  function handleStartCreate() {
    editor.onClearStatus();
    setMode('create');
  }

  async function handleAdd(product: ProductResponse) {
    const added = await editor.onChange({ kind: 'added', product });
    if (added) editor.onProductSearchChange('');
  }

  async function handleCreated(product: ProductResponse) {
    const added = await editor.onChange({ kind: 'created', product });
    editor.onProductSearchChange(added ? '' : product.name);
    setMode('pick');
  }

  return (
    <Dialog onOpenChange={(next) => (creating ? undefined : handleOpenChange(next))} open={open}>
      <DialogContent
        bodyClassName="flex flex-col gap-4 sm:p-6"
        className="outline-none"
        closeLabel={t('catalog.actions.close')}
        layout="sheet"
        onOpenAutoFocus={(event) => {
          if (!searchRef.current) return;
          event.preventDefault();
          searchRef.current.focus();
        }}
      >
        {mode === 'create' && allowCreate ? (
          <>
            <DialogHeader className="pr-10">
              <div>
                <button
                  className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 sm:min-h-0"
                  disabled={creating}
                  onClick={() => setMode('pick')}
                  type="button"
                >
                  <ArrowLeft aria-hidden="true" className="size-3.5" />
                  {t('catalog.containers.productsCard.backToProducts')}
                </button>
              </div>
              <DialogTitle>{t('catalog.containers.productsCard.createTitle')}</DialogTitle>
              <DialogDescription>
                {t('catalog.containers.productsCard.createDescription', { name: containerName })}
              </DialogDescription>
            </DialogHeader>

            <CreateProductForm
              cancelLabel={t('catalog.actions.cancel')}
              categories={editor.createProductCategories}
              defaultCategoryId={mostUsedCategoryId(container.products)}
              defaultOwnerId={container.owner.id}
              initialName={editor.productSearch.trim()}
              onBusyChange={setCreating}
              onCancel={() => setMode('pick')}
              onCreated={handleCreated}
              organs={editor.createProductOrgans}
              submitLabel={t('catalog.containers.productsCard.createAndAdd')}
              vatGroups={editor.createProductVatGroups}
            />
          </>
        ) : (
          <>
            <DialogHeader className="pr-10">
              <DialogTitle>
                {t('catalog.containers.productsCard.addTitle', { name: containerName })}
              </DialogTitle>
              <DialogDescription>
                {t('catalog.containers.productsCard.crossOrganHint')}
              </DialogDescription>
            </DialogHeader>

            <div className="flex items-center gap-2">
              <Input
                aria-label={t('catalog.containers.productsCard.addPlaceholder')}
                className="h-11 min-w-0 flex-1 sm:h-9"
                onChange={(event) => {
                  editor.onClearStatus();
                  editor.onProductSearchChange(event.target.value);
                }}
                placeholder={t('catalog.containers.productsCard.addPlaceholder')}
                ref={searchRef}
                type="search"
                value={editor.productSearch}
              />
              {allowCreate ? (
                <Button
                  className="h-11 shrink-0 sm:h-9"
                  onClick={handleStartCreate}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  {t('catalog.containers.productsCard.createNewAction')}
                </Button>
              ) : null}
            </div>

            <div className="h-72 overflow-y-auto">
              {loadFailed ? (
                <Alert
                  title={t('catalog.containers.detail.errorTitle')}
                  variant="destructive"
                >
                  <Button onClick={onRetry} size="sm" type="button" variant="outline">
                    {t('catalog.actions.retry')}
                  </Button>
                </Alert>
              ) : isLoading ? (
                <ul aria-busy="true" className="divide-y divide-border/60">
                  {SKELETON_ROWS.map((row) => (
                    <li className="flex min-h-16 items-center gap-3 sm:min-h-14" key={row}>
                      <Skeleton className="size-8 rounded-md" />
                      <Skeleton className="h-4 w-36" />
                    </li>
                  ))}
                </ul>
              ) : candidates.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <p className="text-sm text-muted-foreground">
                    {t('catalog.containers.productsCard.noMatches')}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-border/60">
                  {candidates.map((product) => (
                    <li
                      className="flex min-h-16 items-center justify-between gap-3 sm:min-h-14"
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
                          className="h-11 sm:h-8"
                          disabled={editor.pendingProductIds.includes(product.id)}
                          onClick={() => void handleAdd(product)}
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
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
              <ContainerProductStatus
                editor={editor}
                idleText={t('catalog.containers.productsCard.liveHint')}
              />
              <Button
                className="h-11 shrink-0 sm:h-9"
                onClick={() => handleOpenChange(false)}
                size="sm"
                type="button"
              >
                {t('catalog.containers.products.doneButton')}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
