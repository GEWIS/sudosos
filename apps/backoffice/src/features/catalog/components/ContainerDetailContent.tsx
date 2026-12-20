import { zodResolver } from '@hookform/resolvers/zod';
import type {
  ContainerWithProductsResponse,
  ProductResponse,
  UpdateContainerRequest,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FormField,
  Input,
  Label,
  Money,
  Skeleton,
  Switch,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  catalogErrorMessage,
  editContainerSchema,
  organDisplayName,
  sameNumberSet,
  type EditContainerFormValues,
} from '../hooks/catalog.pure';
import { AddProductsDialog, ProductThumbnail } from './AddProductsDialog';

export type ContainerDetailState = 'loading' | 'not-found' | 'error' | 'loaded';

export interface ContainerDetailContentProps {
  state: ContainerDetailState;
  container?: ContainerWithProductsResponse;
  availableProducts: readonly ProductResponse[];
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  canEdit: boolean;
  canDelete: boolean;
  canListProducts: boolean;
  canOpenUsers: boolean;
  lockedOrganName?: string | null;
  isSaving: boolean;
  isDeleting: boolean;
  onSave: (body: UpdateContainerRequest) => Promise<ContainerWithProductsResponse>;
  onDelete: () => Promise<void>;
  onRetry: () => void;
}

export function ContainerDetailSkeleton() {
  const { t } = useTranslation();

  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="container-detail-skeleton">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
        <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
          <span className="sr-only">{t('catalog.tabs.containers')}</span>
          <Skeleton className="block h-[1lh] w-56" />
        </h1>
        <Skeleton className="h-4 w-8" />
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <Card>
          <CardHeader className="flex min-h-14 flex-row items-center justify-between gap-3 pb-3">
            <CardTitle>{t('catalog.containers.productsCard.cardTitle')}</CardTitle>
            <Skeleton className="h-8 w-24 rounded-lg" />
          </CardHeader>
          <CardContent className="pb-5">
            <div className="divide-y divide-border/60">
              {[0, 1, 2].map((row) => (
                <div
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  key={row}
                >
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-md" />
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                  <Skeleton className="h-4 w-14" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <aside className="lg:sticky lg:top-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>{t('catalog.containers.form.cardTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pb-5">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-9 w-full rounded-lg" />
              </div>
              <div className="flex items-start justify-between gap-4 border-t border-border/70 pt-3">
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-44" />
                </div>
                <Skeleton className="h-5 w-9 rounded-full" />
              </div>
              <div className="space-y-2 border-t border-border/70 pt-3">
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-20" />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-4 w-8" />
                </div>
                <Skeleton className="h-8 w-full" />
              </div>
              <div className="space-y-2 border-t border-border/70 pt-3">
                <Skeleton className="h-9 w-full rounded-lg" />
                <Skeleton className="h-7 w-full" />
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

interface ContainerEditWorkspaceProps {
  container: ContainerWithProductsResponse;
  availableProducts: readonly ProductResponse[];
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  canEdit: boolean;
  canDelete: boolean;
  canListProducts: boolean;
  canOpenUsers: boolean;
  isSaving: boolean;
  isDeleting: boolean;
  savedRevision: number | null;
  deleteError: string | null;
  onClearSaved: () => void;
  onSave: (body: UpdateContainerRequest) => Promise<ContainerWithProductsResponse>;
  onRequestDelete: () => void;
}

function ContainerEditWorkspace({
  container,
  availableProducts,
  productSearch,
  onProductSearchChange,
  canEdit,
  canDelete,
  canListProducts,
  canOpenUsers,
  isSaving,
  isDeleting,
  savedRevision,
  deleteError,
  onClearSaved,
  onSave,
  onRequestDelete,
}: ContainerEditWorkspaceProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [assignedProducts, setAssignedProducts] = useState<readonly ProductResponse[]>(
    () => container.products,
  );
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<EditContainerFormValues>({
    resolver: zodResolver(editContainerSchema),
    defaultValues: {
      name: container.name,
      isPublic: container.public,
    },
  });

  const nameRegistration = form.register('name');
  const ownerName = organDisplayName(container.owner);
  const initialProductIds = container.products.map((product) => product.id);
  const assignedIds = assignedProducts.map((product) => product.id);
  const assignedIdSet = new Set(assignedIds);
  const productsChanged = !sameNumberSet(initialProductIds, assignedIds);
  const isDirty = form.formState.isDirty || productsChanged;
  const pickerCandidates = availableProducts.filter((product) => !assignedIdSet.has(product.id));

  function translateError(code: string | undefined): string | undefined {
    if (!code) return undefined;
    return t(`catalog.containers.validation.${code}`, { defaultValue: code });
  }

  function handleAddProduct(product: ProductResponse) {
    onClearSaved();
    setAssignedProducts((prev) =>
      prev.some((item) => item.id === product.id) ? prev : [...prev, product],
    );
  }

  function handleRemoveProduct(productId: number) {
    onClearSaved();
    setAssignedProducts((prev) => prev.filter((item) => item.id !== productId));
  }

  async function handleSubmit(values: EditContainerFormValues) {
    setSubmitError(null);
    try {
      const updated = await onSave({
        name: values.name,
        public: values.isPublic,
        products: assignedIds,
      });
      form.reset({
        name: updated.name,
        isPublic: updated.public,
      });
      setAssignedProducts(updated.products);
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.containers.detail.errorTitle')));
    }
  }

  return (
    <>
      <form
        className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start"
        noValidate
        onSubmit={(event) => void form.handleSubmit(handleSubmit)(event)}
      >
        <Card className="min-w-0">
          <CardHeader className="flex min-h-14 flex-row items-center justify-between gap-3 pb-3">
            <CardTitle>
              {t('catalog.containers.productsCard.cardTitle')}
              <span className="ml-2 font-mono text-xs font-normal tabular-nums text-muted-foreground">
                {assignedProducts.length}
              </span>
            </CardTitle>
            {canEdit && canListProducts && assignedProducts.length > 0 ? (
              <Button
                onClick={() => setAddDialogOpen(true)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('catalog.containers.productsCard.addLabel')}
              </Button>
            ) : null}
          </CardHeader>

          <CardContent className="pb-5">
            {assignedProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                <p className="text-sm text-muted-foreground">
                  {t('catalog.containers.productsCard.empty')}
                </p>
                {canEdit && canListProducts ? (
                  <Button
                    onClick={() => setAddDialogOpen(true)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t('catalog.containers.productsCard.addLabel')}
                  </Button>
                ) : null}
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {assignedProducts.map((product) => (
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
                        {canListProducts ? (
                          <Link
                            className="block truncate text-sm font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline"
                            params={{ productId: String(product.id) }}
                            to="/catalog/products/$productId"
                          >
                            {product.name}
                          </Link>
                        ) : (
                          <span className="block truncate text-sm font-medium text-foreground">
                            {product.name}
                          </span>
                        )}
                        <span className="block truncate text-xs text-muted-foreground">
                          {organDisplayName(product.owner)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Money
                        cents={product.priceInclVat.amount}
                        className="text-sm"
                        locale={i18n.language}
                      />
                      {canEdit ? (
                        <Button
                          aria-label={`${t('catalog.actions.remove')} ${product.name}`}
                          className="size-8 px-0 text-muted-foreground hover:text-foreground"
                          onClick={() => handleRemoveProduct(product.id)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <X aria-hidden="true" className="size-4" />
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {canEdit && !canListProducts ? (
              <p
                className={
                  assignedProducts.length > 0
                    ? 'mt-3 border-t border-border/60 pt-3 text-xs text-muted-foreground'
                    : 'text-center text-xs text-muted-foreground'
                }
              >
                {t('catalog.containers.productsCard.noReadPermission')}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <aside className="lg:sticky lg:top-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>{t('catalog.containers.form.cardTitle')}</CardTitle>
            </CardHeader>

            <CardContent className="space-y-4 pb-5">
              <FormField
                className="gap-1"
                error={translateError(form.formState.errors.name?.message)}
                id={`${id}-name`}
                label={t('catalog.containers.form.name')}
              >
                <Input
                  className="h-9"
                  disabled={!canEdit || isSaving}
                  maxLength={64}
                  {...nameRegistration}
                  onChange={(event) => {
                    onClearSaved();
                    void nameRegistration.onChange(event);
                  }}
                />
              </FormField>

              <Controller
                control={form.control}
                name="isPublic"
                render={({ field }) => (
                  <div className="flex items-start justify-between gap-4 border-t border-border/70 pt-3">
                    <div className="space-y-0.5">
                      <Label
                        className={!canEdit || isSaving ? 'cursor-not-allowed' : 'cursor-pointer'}
                        htmlFor={`${id}-public`}
                      >
                        {t('catalog.containers.form.publicLabel')}
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        {t('catalog.containers.form.publicHint')}
                      </p>
                    </div>
                    <Switch
                      checked={field.value}
                      disabled={!canEdit || isSaving}
                      id={`${id}-public`}
                      onCheckedChange={(checked) => {
                        onClearSaved();
                        field.onChange(checked);
                      }}
                    />
                  </div>
                )}
              />

              <div className="space-y-2 border-t border-border/70 pt-3">
                <dl className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {t('catalog.containers.sellerCard.owner')}
                    </dt>
                    <dd className="min-w-0 truncate font-medium text-foreground">
                      {canOpenUsers ? (
                        <Link
                          className="underline-offset-4 hover:text-accent-text hover:underline"
                          params={{ userId: String(container.owner.id) }}
                          to="/users/$userId"
                        >
                          {ownerName}
                        </Link>
                      ) : (
                        ownerName
                      )}
                    </dd>
                  </div>
                </dl>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t('catalog.containers.sellerCard.revenueNotice', { owner: ownerName })}
                </p>
              </div>

              {canEdit ? (
                <div className="space-y-2 border-t border-border/70 pt-3">
                  {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}
                  <Button className="h-9 w-full" disabled={!isDirty || isSaving} type="submit">
                    {isSaving ? t('catalog.actions.saving') : t('catalog.actions.save')}
                  </Button>
                  {savedRevision !== null ? (
                    <p className="text-xs font-medium text-success" role="status">
                      {t('catalog.containers.form.saved')}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {t('catalog.containers.form.revisionNotice')}
                  </p>
                </div>
              ) : null}

              {canDelete ? (
                <div className="space-y-2 border-t border-border/70 pt-3">
                  {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
                  <p className="text-xs text-muted-foreground">
                    {t('catalog.containers.delete.description')}
                  </p>
                  <Button
                    disabled={isDeleting}
                    onClick={onRequestDelete}
                    size="sm"
                    type="button"
                    variant="destructive"
                  >
                    {t('catalog.containers.delete.button')}
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </form>

      {canEdit && canListProducts ? (
        <AddProductsDialog
          assignedCount={assignedProducts.length}
          candidates={pickerCandidates}
          onAddProduct={handleAddProduct}
          onOpenChange={setAddDialogOpen}
          onProductSearchChange={onProductSearchChange}
          open={addDialogOpen}
          productSearch={productSearch}
        />
      ) : null}
    </>
  );
}

export function ContainerDetailContent({
  state,
  container,
  availableProducts,
  productSearch,
  onProductSearchChange,
  canEdit,
  canDelete,
  canListProducts,
  canOpenUsers,
  lockedOrganName,
  isSaving,
  isDeleting,
  onSave,
  onDelete,
  onRetry,
}: ContainerDetailContentProps) {
  const { t } = useTranslation();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [savedRevision, setSavedRevision] = useState<number | null>(null);

  async function handleSave(body: UpdateContainerRequest) {
    setSavedRevision(null);
    const updated = await onSave(body);
    setSavedRevision(updated.revision);
    return updated;
  }

  async function handleConfirmDelete() {
    setDeleteError(null);
    try {
      await onDelete();
      setDeleteDialogOpen(false);
    } catch (error) {
      setDeleteError(catalogErrorMessage(error, t('catalog.containers.delete.failed')));
      setDeleteDialogOpen(false);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="catalog-container-detail">
      <div>
        <Link
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          search={{ tab: 'containers' }}
          to="/catalog"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('catalog.breadcrumb')}
        </Link>
      </div>

      {state === 'loading' ? (
        <ContainerDetailSkeleton />
      ) : state === 'error' ? (
        <Alert title={t('catalog.containers.detail.errorTitle')} variant="destructive">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{t('catalog.containers.detail.errorDescription')}</span>
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {t('catalog.actions.retry')}
            </Button>
          </div>
        </Alert>
      ) : state === 'not-found' || !container ? (
        <EmptyState
          action={
            <Button asChild size="sm" variant="outline">
              <Link search={{ tab: 'containers' }} to="/catalog">
                {t('catalog.breadcrumb')}
              </Link>
            </Button>
          }
          description={t('catalog.containers.detail.notFoundDescription')}
          title={t('catalog.containers.detail.notFoundTitle')}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
              {container.name}
            </h1>
            {container.public ? (
              <Badge className="tracking-[0.01em]" variant="neutral">
                {t('catalog.containers.badges.public')}
              </Badge>
            ) : null}
          </header>

          {lockedOrganName && !canEdit ? (
            <Alert className="px-3 py-2 text-xs" variant="info">
              {t('catalog.selfService.lockedItemNotice', { organ: lockedOrganName })}
            </Alert>
          ) : null}

          <ContainerEditWorkspace
            availableProducts={availableProducts}
            canDelete={canDelete}
            canEdit={canEdit}
            canListProducts={canListProducts}
            canOpenUsers={canOpenUsers}
            container={container}
            deleteError={deleteError}
            isDeleting={isDeleting}
            isSaving={isSaving}
            key={`${container.id}-${container.revision}`}
            onClearSaved={() => setSavedRevision(null)}
            onProductSearchChange={onProductSearchChange}
            onRequestDelete={() => setDeleteDialogOpen(true)}
            onSave={handleSave}
            productSearch={productSearch}
            savedRevision={savedRevision}
          />

          <Dialog onOpenChange={setDeleteDialogOpen} open={deleteDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {t('catalog.containers.delete.confirmTitle', { name: container.name })}
                </DialogTitle>
                <DialogDescription>{t('catalog.containers.delete.confirmBody')}</DialogDescription>
              </DialogHeader>
              <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
                <Button
                  disabled={isDeleting}
                  onClick={() => setDeleteDialogOpen(false)}
                  type="button"
                  variant="outline"
                >
                  {t('catalog.actions.cancel')}
                </Button>
                <Button
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete()}
                  type="button"
                  variant="destructive"
                >
                  {isDeleting
                    ? t('catalog.actions.deleting')
                    : t('catalog.containers.delete.confirmAction')}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}
