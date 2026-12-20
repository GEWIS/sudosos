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
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Label,
  Money,
  PageHeader,
  Skeleton,
  Switch,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, ImageOff, Plus, Search, Trash2, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  catalogErrorMessage,
  editContainerSchema,
  organDisplayName,
  productImageUrl,
  sameNumberSet,
  type EditContainerFormValues,
} from '../hooks/catalog.pure';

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

function ContainerEditForm({
  container,
  availableProducts,
  productSearch,
  onProductSearchChange,
  canEdit,
  canListProducts,
  isSaving,
  onSave,
}: {
  container: ContainerWithProductsResponse;
  availableProducts: readonly ProductResponse[];
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  canEdit: boolean;
  canListProducts: boolean;
  isSaving: boolean;
  onSave: (body: UpdateContainerRequest) => Promise<ContainerWithProductsResponse>;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [assignedProducts, setAssignedProducts] = useState<readonly ProductResponse[]>(
    () => container.products,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<EditContainerFormValues>({
    resolver: zodResolver(editContainerSchema),
    defaultValues: {
      name: container.name,
      isPublic: Boolean(container.public),
    },
  });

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
        isPublic: Boolean(updated.public),
      });
      setAssignedProducts(updated.products);
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.containers.detail.errorTitle')));
    }
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => void form.handleSubmit(handleSubmit)(event)}
    >
      {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{t('catalog.containers.form.cardTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField
            error={translateError(form.formState.errors.name?.message)}
            id={`${id}-name`}
            label={t('catalog.containers.form.name')}
          >
            <Input disabled={!canEdit} maxLength={64} {...form.register('name')} />
          </FormField>

          <Controller
            control={form.control}
            name="isPublic"
            render={({ field }) => (
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-3">
                <div>
                  <Label htmlFor={`${id}-public`}>
                    {t('catalog.containers.form.publicLabel')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t('catalog.containers.form.publicHint')}
                  </p>
                </div>
                <Switch
                  checked={field.value}
                  disabled={!canEdit}
                  id={`${id}-public`}
                  onCheckedChange={field.onChange}
                />
              </div>
            )}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{t('catalog.containers.productsCard.cardTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {assignedProducts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              {t('catalog.containers.productsCard.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {assignedProducts.map((product) => {
                const src = productImageUrl(product.image);
                return (
                  <li
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                    key={product.id}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {src ? (
                        <img
                          alt={t('catalog.products.image.alt', { name: product.name })}
                          className="size-9 shrink-0 rounded-lg border border-border object-cover"
                          src={src}
                        />
                      ) : (
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground">
                          <ImageOff aria-hidden="true" className="size-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        {canListProducts ? (
                          <Link
                            className="block truncate font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline"
                            params={{ productId: String(product.id) }}
                            to="/catalog/products/$productId"
                          >
                            {product.name}
                          </Link>
                        ) : (
                          <span className="block truncate font-medium text-foreground">
                            {product.name}
                          </span>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {organDisplayName(product.owner)} - v{product.revision}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Money cents={product.priceInclVat.amount} locale={i18n.language} />
                      {canEdit ? (
                        <Button
                          aria-label={`${t('catalog.actions.remove')} ${product.name}`}
                          onClick={() =>
                            setAssignedProducts((prev) =>
                              prev.filter((item) => item.id !== product.id),
                            )
                          }
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <X aria-hidden="true" className="size-4" />
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {canEdit ? (
            canListProducts ? (
              <div className="space-y-2.5 border-t border-border pt-4">
                <div className="space-y-1">
                  <Label htmlFor={`${id}-picker`}>
                    {t('catalog.containers.productsCard.addLabel')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t('catalog.containers.productsCard.crossOrganHint')}
                  </p>
                </div>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    className="pl-9"
                    id={`${id}-picker`}
                    onChange={(event) => onProductSearchChange(event.target.value)}
                    placeholder={t('catalog.containers.productsCard.addPlaceholder')}
                    type="search"
                    value={productSearch}
                  />
                </div>
                {pickerCandidates.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('catalog.containers.productsCard.noMatches')}
                  </p>
                ) : (
                  <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                    {pickerCandidates.map((product) => (
                      <li
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                        key={product.id}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{product.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {organDisplayName(product.owner)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Money cents={product.priceInclVat.amount} locale={i18n.language} />
                          <Button
                            aria-label={`${t('catalog.containers.productsCard.addAction')} ${product.name}`}
                            onClick={() => setAssignedProducts((prev) => [...prev, product])}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <Plus aria-hidden="true" className="size-3.5" />
                            {t('catalog.containers.productsCard.addAction')}
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t('catalog.containers.productsCard.noReadPermission')}
              </p>
            )
          ) : null}

          {canEdit ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                {t('catalog.containers.form.revisionNotice', {
                  nextRevision: (container.revision ?? 1) + 1,
                })}
              </p>
              <Button disabled={!isDirty || isSaving} type="submit">
                {isSaving ? t('catalog.actions.saving') : t('catalog.actions.save')}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </form>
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
    setSavedRevision(updated.revision ?? (container?.revision ?? 1) + 1);
    return updated;
  }

  const ownerName = container ? organDisplayName(container.owner) : '';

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
    <div className="space-y-6" data-testid="catalog-container-detail">
      <div>
        <Link
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          search={{ tab: 'containers' }}
          to="/catalog"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('catalog.breadcrumb')}
        </Link>
      </div>

      {state === 'loading' ? (
        <div aria-busy="true" className="space-y-6">
          <Skeleton className="h-10 w-64 rounded-lg" />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="space-y-6">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.containers.form.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-16 w-full rounded-xl" />
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.containers.productsCard.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <Skeleton className="h-14 w-full rounded-lg" />
                  <Skeleton className="h-14 w-full rounded-lg" />
                  <Skeleton className="h-14 w-full rounded-lg" />
                </CardContent>
              </Card>
            </div>
            <div className="space-y-6">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.containers.sellerCard.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Skeleton className="h-5 w-full rounded" />
                  <Skeleton className="h-16 w-full rounded-lg" />
                  <Skeleton className="h-5 w-full rounded" />
                  <Skeleton className="h-5 w-full rounded" />
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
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
        <Alert title={t('catalog.containers.detail.notFoundTitle')} variant="info">
          {t('catalog.containers.detail.notFoundDescription')}
        </Alert>
      ) : (
        <>
          <PageHeader title={container.name} />

          {lockedOrganName && !canEdit ? (
            <Alert variant="info">
              {t('catalog.selfService.lockedItemNotice', { organ: lockedOrganName })}
            </Alert>
          ) : null}

          {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
          {savedRevision !== null ? (
            <Alert role="status" variant="success">
              {t('catalog.containers.form.saved', { revision: savedRevision })}
            </Alert>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <ContainerEditForm
              availableProducts={availableProducts}
              canEdit={canEdit}
              canListProducts={canListProducts}
              container={container}
              isSaving={isSaving}
              key={`${container.id}-${container.revision ?? 1}`}
              onProductSearchChange={onProductSearchChange}
              onSave={handleSave}
              productSearch={productSearch}
            />

            <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.containers.sellerCard.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <dl className="space-y-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.containers.sellerCard.owner')}
                      </dt>
                      <dd className="font-medium">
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
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.containers.sellerCard.visibility')}
                      </dt>
                      <dd>
                        {container.public ? (
                          <Badge variant="success">{t('catalog.containers.badges.public')}</Badge>
                        ) : (
                          <Badge variant="secondary">
                            {t('catalog.containers.badges.private')}
                          </Badge>
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.containers.sellerCard.productCount')}
                      </dt>
                      <dd className="font-medium tabular-nums">{container.products.length}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.containers.sellerCard.revision')}
                      </dt>
                      <dd className="font-medium tabular-nums">v{container.revision ?? 1}</dd>
                    </div>
                  </dl>

                  <Alert variant="info">
                    {t('catalog.containers.sellerCard.revenueNotice', { owner: ownerName })}
                  </Alert>
                </CardContent>
              </Card>

              {canDelete ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle>{t('catalog.containers.delete.cardTitle')}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {t('catalog.containers.delete.description')}
                    </p>
                    <Button
                      disabled={isDeleting}
                      onClick={() => setDeleteDialogOpen(true)}
                      size="sm"
                      type="button"
                      variant="destructive"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                      {t('catalog.containers.delete.button')}
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>

          <Dialog onOpenChange={setDeleteDialogOpen} open={deleteDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {t('catalog.containers.delete.confirmTitle', { name: container.name })}
                </DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                {t('catalog.containers.delete.confirmBody')}
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <Button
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
        </>
      )}
    </div>
  );
}
