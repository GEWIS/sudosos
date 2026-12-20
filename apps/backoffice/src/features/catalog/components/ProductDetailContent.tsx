import { zodResolver } from '@hookform/resolvers/zod';
import type {
  ProductCategoryResponse,
  ProductResponse,
  UpdateProductRequest,
  VatGroupResponse,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  formatMoney,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  buildCategoryTree,
  catalogErrorMessage,
  computePriceExclVatCents,
  editProductSchema,
  formatCatalogDate,
  formatCentsForInput,
  organDisplayName,
  parseAlcoholInput,
  parseEuroToCents,
  selectableVatGroups,
  type EditProductFormValues,
} from '../hooks/catalog.pure';
import { ProductImageCard } from './ProductImageCard';

export type ProductDetailState = 'loading' | 'not-found' | 'error' | 'loaded';

export interface ProductDetailContentProps {
  state: ProductDetailState;
  product?: ProductResponse;
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  canEdit: boolean;
  canDelete: boolean;
  canListCategories: boolean;
  canOpenUsers: boolean;
  lockedOrganName?: string | null;
  isSaving: boolean;
  isDeleting: boolean;
  isUploadingImage: boolean;
  isRemovingImage: boolean;
  onSave: (body: UpdateProductRequest) => Promise<ProductResponse>;
  onDelete: () => Promise<void>;
  onUploadImage: (file: File) => Promise<void>;
  onRemoveImage: () => Promise<void>;
  onRetry: () => void;
}

function ProductEditForm({
  product,
  categories,
  vatGroups,
  canEdit,
  canListCategories,
  canOpenUsers,
  isSaving,
  onSave,
}: {
  product: ProductResponse;
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  canEdit: boolean;
  canListCategories: boolean;
  canOpenUsers: boolean;
  isSaving: boolean;
  onSave: (body: UpdateProductRequest) => Promise<ProductResponse>;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const vatOptions = selectableVatGroups(vatGroups, product.vat.id);
  const categoryTree = buildCategoryTree(categories);
  const ownerName = organDisplayName(product.owner);

  const form = useForm<EditProductFormValues>({
    resolver: zodResolver(editProductSchema),
    defaultValues: {
      name: product.name,
      priceEuros: formatCentsForInput(product.priceInclVat.amount),
      vatId: String(product.vat.id),
      categoryId: String(product.category.id),
      alcoholPercentage: String(product.alcoholPercentage),
      featured: product.featured,
      preferred: product.preferred,
      priceList: product.priceList,
    },
  });

  const watchedPrice = useWatch({ control: form.control, name: 'priceEuros' });
  const watchedVatId = useWatch({ control: form.control, name: 'vatId' });
  const selectedVat =
    vatOptions.find((entry) => String(entry.group.id) === watchedVatId)?.group ?? null;
  const parsedCents = parseEuroToCents(watchedPrice);
  const exclCents =
    parsedCents !== null
      ? computePriceExclVatCents(
          parsedCents,
          selectedVat ? selectedVat.percentage : product.vat.percentage,
        )
      : null;

  function translateError(code: string | undefined): string | undefined {
    if (!code) return undefined;
    return t(`catalog.products.validation.${code}`, { defaultValue: code });
  }

  async function handleSubmit(values: EditProductFormValues) {
    const amount = parseEuroToCents(values.priceEuros);
    if (amount === null) return;
    setSubmitError(null);
    try {
      const updated = await onSave({
        name: values.name,
        priceInclVat: { amount, currency: 'EUR', precision: 2 },
        vat: Number.parseInt(values.vatId, 10),
        category: canListCategories
          ? Number.parseInt(values.categoryId, 10)
          : product.category.id,
        alcoholPercentage: parseAlcoholInput(values.alcoholPercentage),
        featured: values.featured,
        preferred: values.preferred,
        priceList: values.priceList,
      });
      form.reset({
        name: updated.name,
        priceEuros: formatCentsForInput(updated.priceInclVat.amount),
        vatId: String(updated.vat.id),
        categoryId: String(updated.category.id),
        alcoholPercentage: String(updated.alcoholPercentage),
        featured: updated.featured,
        preferred: updated.preferred,
        priceList: updated.priceList,
      });
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.products.detail.errorTitle')));
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>{t('catalog.products.form.cardTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => void form.handleSubmit(handleSubmit)(event)}>
          {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

          <div className="space-y-1">
            <Label>{t('catalog.products.form.owner')}</Label>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {canOpenUsers ? (
                <Link
                  className="font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline"
                  params={{ userId: String(product.owner.id) }}
                  to="/users/$userId"
                >
                  {ownerName}
                </Link>
              ) : (
                <span className="font-medium text-foreground">{ownerName}</span>
              )}
              <span className="text-xs text-muted-foreground">
                {t('catalog.products.form.ownerImmutable')}
              </span>
            </div>
          </div>

          <FormField
            error={translateError(form.formState.errors.name?.message)}
            id={`${id}-name`}
            label={t('catalog.products.form.name')}
          >
            <Input disabled={!canEdit} maxLength={64} {...form.register('name')} />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              description={
                exclCents !== null
                  ? t('catalog.products.form.priceExclPreview', {
                      amount: formatMoney(exclCents, i18n.language),
                    })
                  : undefined
              }
              error={translateError(form.formState.errors.priceEuros?.message)}
              id={`${id}-price`}
              label={t('catalog.products.form.priceInclVat')}
            >
              <Input disabled={!canEdit} inputMode="decimal" {...form.register('priceEuros')} />
            </FormField>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-vat`}>{t('catalog.products.form.vat')}</Label>
              {vatOptions.length > 0 ? (
                <Controller
                  control={form.control}
                  name="vatId"
                  render={({ field }) => (
                    <Select
                      disabled={!canEdit}
                      onValueChange={field.onChange}
                      value={field.value}
                    >
                      <SelectTrigger aria-label={t('catalog.products.form.vat')} id={`${id}-vat`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {vatOptions.map(({ group, isHiddenCurrent }) => (
                          <SelectItem key={group.id} value={String(group.id)}>
                            {isHiddenCurrent
                              ? t('catalog.products.form.vatHiddenOption', {
                                  name: group.name,
                                  percentage: group.percentage,
                                })
                              : t('catalog.products.form.vatOption', {
                                  name: group.name,
                                  percentage: group.percentage,
                                })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              ) : (
                <Input disabled id={`${id}-vat`} value={`${product.vat.percentage}%`} />
              )}
              {form.formState.errors.vatId?.message ? (
                <p className="text-xs text-destructive">
                  {translateError(form.formState.errors.vatId.message)}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-category`}>{t('catalog.products.form.category')}</Label>
              {canListCategories && categoryTree.length > 0 ? (
                <Controller
                  control={form.control}
                  name="categoryId"
                  render={({ field }) => (
                    <Select
                      disabled={!canEdit}
                      onValueChange={field.onChange}
                      value={field.value}
                    >
                      <SelectTrigger
                        aria-label={t('catalog.products.form.category')}
                        id={`${id}-category`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {categoryTree.map((node) => (
                          <SelectItem key={node.category.id} value={String(node.category.id)}>
                            {node.path}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              ) : (
                <Input disabled id={`${id}-category`} value={product.category.name} />
              )}
              {!canListCategories ? (
                <p className="text-xs text-muted-foreground">
                  {t('catalog.products.form.categoryReadOnlyHint')}
                </p>
              ) : null}
              {form.formState.errors.categoryId?.message ? (
                <p className="text-xs text-destructive">
                  {translateError(form.formState.errors.categoryId.message)}
                </p>
              ) : null}
            </div>

            <FormField
              error={translateError(form.formState.errors.alcoholPercentage?.message)}
              id={`${id}-alcohol`}
              label={t('catalog.products.form.alcoholPercentage')}
            >
              <Input
                disabled={!canEdit}
                inputMode="decimal"
                {...form.register('alcoholPercentage')}
              />
            </FormField>
          </div>

          <div className="divide-y divide-border rounded-xl border border-border">
            <Controller
              control={form.control}
              name="featured"
              render={({ field }) => (
                <div className="flex items-center justify-between gap-4 p-3">
                  <div>
                    <Label htmlFor={`${id}-featured`}>{t('catalog.products.form.featured')}</Label>
                    <p className="text-xs text-muted-foreground">
                      {t('catalog.products.form.featuredHint')}
                    </p>
                  </div>
                  <Switch
                    checked={field.value}
                    disabled={!canEdit}
                    id={`${id}-featured`}
                    onCheckedChange={field.onChange}
                  />
                </div>
              )}
            />
            <Controller
              control={form.control}
              name="preferred"
              render={({ field }) => (
                <div className="flex items-center justify-between gap-4 p-3">
                  <div>
                    <Label htmlFor={`${id}-preferred`}>
                      {t('catalog.products.form.preferred')}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t('catalog.products.form.preferredHint')}
                    </p>
                  </div>
                  <Switch
                    checked={field.value}
                    disabled={!canEdit}
                    id={`${id}-preferred`}
                    onCheckedChange={field.onChange}
                  />
                </div>
              )}
            />
            <Controller
              control={form.control}
              name="priceList"
              render={({ field }) => (
                <div className="flex items-center justify-between gap-4 p-3">
                  <div>
                    <Label htmlFor={`${id}-priceList`}>
                      {t('catalog.products.form.priceList')}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t('catalog.products.form.priceListHint')}
                    </p>
                  </div>
                  <Switch
                    checked={field.value}
                    disabled={!canEdit}
                    id={`${id}-priceList`}
                    onCheckedChange={field.onChange}
                  />
                </div>
              )}
            />
          </div>

          {canEdit ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-muted-foreground">
                {t('catalog.products.form.revisionNotice', {
                  nextRevision: product.revision + 1,
                })}
              </p>
              <Button disabled={!form.formState.isDirty || isSaving} type="submit">
                {isSaving ? t('catalog.actions.saving') : t('catalog.actions.save')}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

export function ProductDetailContent({
  state,
  product,
  categories,
  vatGroups,
  canEdit,
  canDelete,
  canListCategories,
  canOpenUsers,
  lockedOrganName,
  isSaving,
  isDeleting,
  isUploadingImage,
  isRemovingImage,
  onSave,
  onDelete,
  onUploadImage,
  onRemoveImage,
  onRetry,
}: ProductDetailContentProps) {
  const { t, i18n } = useTranslation();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [savedRevision, setSavedRevision] = useState<number | null>(null);

  async function handleSave(body: UpdateProductRequest) {
    setSavedRevision(null);
    const updated = await onSave(body);
    setSavedRevision(updated.revision);
    return updated;
  }

  const vatRecord = product ? vatGroups.find((group) => group.id === product.vat.id) : undefined;

  async function handleConfirmDelete() {
    setDeleteError(null);
    try {
      await onDelete();
      setDeleteDialogOpen(false);
    } catch (error) {
      setDeleteError(catalogErrorMessage(error, t('catalog.products.delete.failed')));
      setDeleteDialogOpen(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="catalog-product-detail">
      <div>
        <Link
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          search={{ tab: 'products' }}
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
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>{t('catalog.products.form.cardTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Skeleton className="h-10 w-full rounded-lg" />
                <Skeleton className="h-10 w-full rounded-lg" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
                <Skeleton className="h-36 w-full rounded-xl" />
              </CardContent>
            </Card>
            <div className="space-y-6">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.products.image.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Skeleton className="aspect-square w-full rounded-xl" />
                  <Skeleton className="h-9 w-36 rounded-lg" />
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.products.summary.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <Skeleton className="h-5 w-full rounded" />
                  <Skeleton className="h-5 w-full rounded" />
                  <Skeleton className="h-5 w-full rounded" />
                  <Skeleton className="h-5 w-full rounded" />
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      ) : state === 'error' ? (
        <Alert title={t('catalog.products.detail.errorTitle')} variant="destructive">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{t('catalog.products.detail.errorDescription')}</span>
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {t('catalog.actions.retry')}
            </Button>
          </div>
        </Alert>
      ) : state === 'not-found' || !product ? (
        <Alert title={t('catalog.products.detail.notFoundTitle')} variant="info">
          {t('catalog.products.detail.notFoundDescription')}
        </Alert>
      ) : (
        <>
          <PageHeader title={product.name} />

          {lockedOrganName && !canEdit ? (
            <Alert variant="info">
              {t('catalog.selfService.lockedItemNotice', { organ: lockedOrganName })}
            </Alert>
          ) : null}

          {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
          {savedRevision !== null ? (
            <Alert role="status" variant="success">
              {t('catalog.products.form.saved', { revision: savedRevision })}
            </Alert>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <ProductEditForm
              canEdit={canEdit}
              canListCategories={canListCategories}
              canOpenUsers={canOpenUsers}
              categories={categories}
              isSaving={isSaving}
              key={`${product.id}-${product.revision}`}
              onSave={handleSave}
              product={product}
              vatGroups={vatGroups}
            />

            <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
              <ProductImageCard
                canManageImage={canEdit}
                imageFilename={product.image}
                isRemoving={isRemovingImage}
                isUploading={isUploadingImage}
                onRemove={onRemoveImage}
                onUpload={onUploadImage}
                productName={product.name}
              />

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle>{t('catalog.products.summary.cardTitle')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.revision')}
                      </dt>
                      <dd className="font-medium tabular-nums">v{product.revision}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.priceInclVat')}
                      </dt>
                      <dd className="font-medium">
                        <Money cents={product.priceInclVat.amount} locale={i18n.language} />
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.priceExclVat')}
                      </dt>
                      <dd>
                        <Money cents={product.priceExclVat.amount} locale={i18n.language} />
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.vat')}
                      </dt>
                      <dd className="flex items-center gap-1.5 tabular-nums">
                        <span>
                          {vatRecord
                            ? `${vatRecord.name} (${vatRecord.percentage}%)`
                            : `${product.vat.percentage}%`}
                        </span>
                        {product.vat.hidden ? (
                          <Badge variant="outline">
                            {t('catalog.products.badges.hiddenVat')}
                          </Badge>
                        ) : null}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.alcohol')}
                      </dt>
                      <dd className="flex items-center gap-1.5 tabular-nums">
                        <span>{product.alcoholPercentage}%</span>
                        {product.alcoholPercentage > 0 ? (
                          <Badge variant="warning">
                            {t('catalog.products.badges.alcohol')}
                          </Badge>
                        ) : null}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.created')}
                      </dt>
                      <dd className="text-xs text-muted-foreground">
                        {formatCatalogDate(product.createdAt, i18n.language, true)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {t('catalog.products.summary.updated')}
                      </dt>
                      <dd className="text-xs text-muted-foreground">
                        {formatCatalogDate(product.updatedAt, i18n.language, true)}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              {canDelete ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle>{t('catalog.products.delete.cardTitle')}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {t('catalog.products.delete.description')}
                    </p>
                    <Button
                      disabled={isDeleting}
                      onClick={() => setDeleteDialogOpen(true)}
                      size="sm"
                      type="button"
                      variant="destructive"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                      {t('catalog.products.delete.button')}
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
                  {t('catalog.products.delete.confirmTitle', { name: product.name })}
                </DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                {t('catalog.products.delete.confirmBody')}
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
                    : t('catalog.products.delete.confirmAction')}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
