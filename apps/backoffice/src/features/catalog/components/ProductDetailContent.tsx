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
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FormField,
  Input,
  Label,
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
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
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

function ProductSwitchRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 last:pb-0">
      <div className="space-y-0.5">
        <Label className={disabled ? 'cursor-not-allowed' : 'cursor-pointer'} htmlFor={id}>
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

export function ProductDetailSkeleton() {
  const { t } = useTranslation();

  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="product-detail-skeleton">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
          <span className="sr-only">{t('catalog.products.form.cardTitle')}</span>
          <Skeleton className="block h-[1lh] w-52" />
        </h1>
        <Skeleton className="h-4 w-8 rounded" />
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t('catalog.products.form.cardTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pb-5">
            <div className="grid gap-6 md:grid-cols-2 md:items-start">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <Skeleton className="h-4 w-16 rounded" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
                <div className="flex flex-col gap-1">
                  <Skeleton className="h-4 w-32 rounded" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                  <Skeleton className="h-3.5 w-36 rounded" />
                </div>
                <div className="flex flex-col gap-1">
                  <Skeleton className="h-4 w-20 rounded" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
                <div className="flex flex-col gap-1">
                  <Skeleton className="h-4 w-20 rounded" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
                <div className="flex flex-col gap-1">
                  <Skeleton className="h-4 w-36 rounded" />
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
              </div>

              <div className="flex flex-col divide-y divide-border/60 border-t border-border pt-4 md:border-t-0 md:border-l md:border-border/70 md:pt-0 md:pl-6">
                <div className="space-y-1.5 pb-3">
                  <Skeleton className="h-3.5 w-12 rounded" />
                  <Skeleton className="h-4 w-24 rounded" />
                  <Skeleton className="h-3.5 w-48 rounded" />
                </div>
                <div className="flex items-start justify-between gap-4 py-2.5">
                  <div className="space-y-1">
                    <Skeleton className="h-4 w-20 rounded" />
                    <Skeleton className="h-3.5 w-40 rounded" />
                  </div>
                  <Skeleton className="h-6 w-11 rounded-full" />
                </div>
                <div className="flex items-start justify-between gap-4 py-2.5">
                  <div className="space-y-1">
                    <Skeleton className="h-4 w-20 rounded" />
                    <Skeleton className="h-3.5 w-44 rounded" />
                  </div>
                  <Skeleton className="h-6 w-11 rounded-full" />
                </div>
                <div className="flex items-start justify-between gap-4 py-2.5 pb-0">
                  <div className="space-y-1">
                    <Skeleton className="h-4 w-28 rounded" />
                    <Skeleton className="h-3.5 w-48 rounded" />
                  </div>
                  <Skeleton className="h-6 w-11 rounded-full" />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
              <Skeleton className="h-9 w-28 rounded-lg" />
              <Skeleton className="h-3.5 w-64 rounded" />
            </div>
          </CardContent>
        </Card>

        <aside className="lg:sticky lg:top-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>{t('catalog.products.image.cardTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5 pb-5">
              <Skeleton className="mx-auto aspect-square w-full max-w-[13.5rem] rounded-xl" />
              <div className="space-y-2">
                <Skeleton className="h-8 w-28 rounded-lg" />
                <Skeleton className="h-7 w-full rounded" />
              </div>
              <div className="space-y-1.5 border-t border-border/70 pt-3.5">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3.5 w-16 rounded" />
                  <Skeleton className="h-3.5 w-8 rounded" />
                </div>
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3.5 w-14 rounded" />
                  <Skeleton className="h-3.5 w-28 rounded" />
                </div>
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3.5 w-16 rounded" />
                  <Skeleton className="h-3.5 w-28 rounded" />
                </div>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ProductEditForm({
  product,
  categories,
  vatGroups,
  canEdit,
  canListCategories,
  canOpenUsers,
  isSaving,
  savedRevision,
  onSave,
}: {
  product: ProductResponse;
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  canEdit: boolean;
  canListCategories: boolean;
  canOpenUsers: boolean;
  isSaving: boolean;
  savedRevision: number | null;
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
      <CardContent className="pb-5">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => void form.handleSubmit(handleSubmit)(event)}
        >
          {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

          <div className="grid gap-6 md:grid-cols-2 md:items-start">
            <div className="flex flex-col gap-3">
              <FormField
                className="gap-1"
                error={translateError(form.formState.errors.name?.message)}
                id={`${id}-name`}
                label={t('catalog.products.form.name')}
              >
                <Input
                  className="h-9"
                  disabled={!canEdit}
                  maxLength={64}
                  {...form.register('name')}
                />
              </FormField>

              <FormField
                className="gap-1"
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
                <Input
                  className="h-9 tabular-nums"
                  disabled={!canEdit}
                  inputMode="decimal"
                  {...form.register('priceEuros')}
                />
              </FormField>

              <div className="flex flex-col gap-1">
                {vatOptions.length > 0 ? (
                  <>
                    <Label htmlFor={`${id}-vat`}>{t('catalog.products.form.vat')}</Label>
                    <Controller
                      control={form.control}
                      name="vatId"
                      render={({ field }) => (
                        <Select
                          disabled={!canEdit}
                          onValueChange={field.onChange}
                          value={field.value}
                        >
                          <SelectTrigger
                            aria-label={t('catalog.products.form.vat')}
                            className="h-9"
                            id={`${id}-vat`}
                          >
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
                  </>
                ) : (
                  <>
                    <span className="text-sm font-medium leading-none text-foreground">
                      {t('catalog.products.form.vat')}
                    </span>
                    <p className="flex min-h-9 items-center text-sm tabular-nums text-muted-foreground">
                      {`${product.vat.percentage}%`}
                    </p>
                  </>
                )}
                {form.formState.errors.vatId?.message ? (
                  <p className="text-xs text-destructive">
                    {translateError(form.formState.errors.vatId.message)}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1">
                {canListCategories && categoryTree.length > 0 ? (
                  <>
                    <Label htmlFor={`${id}-category`}>
                      {t('catalog.products.form.category')}
                    </Label>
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
                            className="h-9"
                            id={`${id}-category`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {categoryTree.map((node) => (
                              <SelectItem
                                key={node.category.id}
                                value={String(node.category.id)}
                              >
                                {node.path}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </>
                ) : (
                  <>
                    <span className="text-sm font-medium leading-none text-foreground">
                      {t('catalog.products.form.category')}
                    </span>
                    <p className="flex min-h-9 items-center text-sm text-foreground">
                      {product.category.name}
                    </p>
                    {!canListCategories ? (
                      <p className="text-xs text-muted-foreground">
                        {t('catalog.products.form.categoryReadOnlyHint')}
                      </p>
                    ) : null}
                  </>
                )}
                {form.formState.errors.categoryId?.message ? (
                  <p className="text-xs text-destructive">
                    {translateError(form.formState.errors.categoryId.message)}
                  </p>
                ) : null}
              </div>

              <FormField
                className="gap-1"
                error={translateError(form.formState.errors.alcoholPercentage?.message)}
                id={`${id}-alcohol`}
                label={t('catalog.products.form.alcoholPercentage')}
              >
                <Input
                  className="h-9 tabular-nums"
                  disabled={!canEdit}
                  inputMode="decimal"
                  {...form.register('alcoholPercentage')}
                />
              </FormField>
            </div>

            <div className="flex flex-col divide-y divide-border/60 border-t border-border pt-4 md:border-t-0 md:border-l md:border-border/70 md:pt-0 md:pl-6">
              <div className="space-y-1 pb-3">
                <span className="block text-xs font-medium text-muted-foreground">
                  {t('catalog.products.form.owner')}
                </span>
                <div className="text-sm font-medium text-foreground">
                  {canOpenUsers ? (
                    <Link
                      className="underline-offset-4 transition-colors hover:text-accent-text hover:underline"
                      params={{ userId: String(product.owner.id) }}
                      to="/users/$userId"
                    >
                      {ownerName}
                    </Link>
                  ) : (
                    <span>{ownerName}</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('catalog.products.form.ownerImmutable')}
                </p>
              </div>

              <Controller
                control={form.control}
                name="featured"
                render={({ field }) => (
                  <ProductSwitchRow
                    checked={field.value}
                    disabled={!canEdit}
                    hint={t('catalog.products.form.featuredHint')}
                    id={`${id}-featured`}
                    label={t('catalog.products.form.featured')}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
              <Controller
                control={form.control}
                name="preferred"
                render={({ field }) => (
                  <ProductSwitchRow
                    checked={field.value}
                    disabled={!canEdit}
                    hint={t('catalog.products.form.preferredHint')}
                    id={`${id}-preferred`}
                    label={t('catalog.products.form.preferred')}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
              <Controller
                control={form.control}
                name="priceList"
                render={({ field }) => (
                  <ProductSwitchRow
                    checked={field.value}
                    disabled={!canEdit}
                    hint={t('catalog.products.form.priceListHint')}
                    id={`${id}-priceList`}
                    label={t('catalog.products.form.priceList')}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
            </div>
          </div>

          {canEdit ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
              <Button className="h-9" disabled={!form.formState.isDirty || isSaving} type="submit">
                {isSaving ? t('catalog.actions.saving') : t('catalog.actions.save')}
              </Button>
              {savedRevision !== null && !form.formState.isDirty ? (
                <p
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-success"
                  role="status"
                >
                  <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                  {t('catalog.products.form.saved')}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t('catalog.products.form.revisionNotice')}
                </p>
              )}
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
    <div className="flex flex-col gap-3" data-testid="catalog-product-detail">
      <div>
        <Link
          className="group inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          search={{ tab: 'products' }}
          to="/catalog"
        >
          <ArrowLeft
            aria-hidden="true"
            className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none"
          />
          {t('catalog.breadcrumb')}
        </Link>
      </div>

      {state === 'loading' ? (
        <ProductDetailSkeleton />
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
        <EmptyState
          action={
            <Button asChild size="sm" variant="outline">
              <Link search={{ tab: 'products' }} to="/catalog">
                {t('catalog.breadcrumb')}
              </Link>
            </Button>
          }
          description={t('catalog.products.detail.notFoundDescription')}
          title={t('catalog.products.detail.notFoundTitle')}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
              {product.name}
            </h1>
            {product.alcoholPercentage > 0 ? (
              <Badge className="tracking-[0.01em]" variant="warning">
                {t('catalog.products.badges.alcohol')}
              </Badge>
            ) : null}
          </header>

          {lockedOrganName && !canEdit ? (
            <Alert className="px-3.5 py-2.5 text-xs" variant="info">
              {t('catalog.selfService.lockedItemNotice', { organ: lockedOrganName })}
            </Alert>
          ) : null}

          {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
            <ProductEditForm
              canEdit={canEdit}
              canListCategories={canListCategories}
              canOpenUsers={canOpenUsers}
              categories={categories}
              isSaving={isSaving}
              key={`${product.id}-${product.revision}`}
              onSave={handleSave}
              product={product}
              savedRevision={savedRevision}
              vatGroups={vatGroups}
            />

            <aside className="lg:sticky lg:top-6">
              <ProductImageCard
                canManageImage={canEdit}
                footer={
                  <>
                    <dl className="space-y-1.5 border-t border-border/70 pt-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-muted-foreground">
                          {t('catalog.products.summary.created')}
                        </dt>
                        <dd className="tabular-nums text-muted-foreground">
                          <time className="inline-block min-w-[9rem] text-right" dateTime={product.createdAt}>
                            {formatCatalogDate(product.createdAt, i18n.language, true)}
                          </time>
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-muted-foreground">
                          {t('catalog.products.summary.updated')}
                        </dt>
                        <dd className="tabular-nums text-muted-foreground">
                          <time className="inline-block min-w-[9rem] text-right" dateTime={product.updatedAt}>
                            {formatCatalogDate(product.updatedAt, i18n.language, true)}
                          </time>
                        </dd>
                      </div>
                    </dl>

                    {canDelete ? (
                      <div className="space-y-2.5 border-t border-border/70 pt-3.5">
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {t('catalog.products.delete.description')}
                        </p>
                        <Button
                          disabled={isDeleting}
                          onClick={() => setDeleteDialogOpen(true)}
                          size="sm"
                          type="button"
                          variant="destructive"
                        >
                          {t('catalog.products.delete.button')}
                        </Button>
                      </div>
                    ) : null}
                  </>
                }
                imageFilename={product.image}
                isRemoving={isRemovingImage}
                isUploading={isUploadingImage}
                onRemove={onRemoveImage}
                onUpload={onUploadImage}
                productName={product.name}
              />
            </aside>
          </div>

          <Dialog onOpenChange={setDeleteDialogOpen} open={deleteDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {t('catalog.products.delete.confirmTitle', { name: product.name })}
                </DialogTitle>
                <DialogDescription>{t('catalog.products.delete.confirmBody')}</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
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
                    : t('catalog.products.delete.confirmAction')}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}
