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
  Checkbox,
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
  formatMoney,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { CheckCircle2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import {
  breadcrumbLinkState,
  crumbKey,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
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
import { CategorySelect } from './CategorySelect';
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

function ProductCheckboxRow({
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
      <Checkbox
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
    </div>
  );
}

export function ProductDetailSkeleton() {
  const { t } = useTranslation();

  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="product-detail-skeleton">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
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

        <aside className="lg:sticky lg:top-20">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>{t('catalog.products.image.cardTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5 pb-5">
              <Skeleton className="mx-auto aspect-square w-full max-w-[13.5rem] rounded-xl" />
              <div className="space-y-2">
                <Skeleton className="h-22 w-full rounded-lg" />
                <Skeleton className="h-10 w-full rounded" />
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
  nextTrail,
  suppressLeaveGuard,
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
  nextTrail: readonly BreadcrumbCrumb[];
  suppressLeaveGuard: boolean;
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

  const priceError = translateError(form.formState.errors.priceEuros?.message);
  const alcoholError = translateError(form.formState.errors.alcoholPercentage?.message);
  const priceDescribedBy =
    [exclCents !== null ? `${id}-price-description` : '', priceError ? `${id}-price-error` : '']
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <Card>
      <UnsavedChangesGuard dirty={canEdit && form.formState.isDirty && !suppressLeaveGuard} />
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

              <div className="flex flex-col gap-1">
                <Label htmlFor={`${id}-price`}>{t('catalog.products.form.priceInclVat')}</Label>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground select-none"
                  >
                    {'\u20ac'}
                  </span>
                  <Input
                    aria-describedby={priceDescribedBy}
                    aria-invalid={Boolean(priceError) || undefined}
                    className="h-9 pl-7 tabular-nums"
                    disabled={!canEdit}
                    id={`${id}-price`}
                    inputMode="decimal"
                    {...form.register('priceEuros')}
                  />
                </div>
                {exclCents !== null ? (
                  <p className="text-xs text-muted-foreground" id={`${id}-price-description`}>
                    {t('catalog.products.form.priceExclPreview', {
                      amount: formatMoney(exclCents, i18n.language),
                    })}
                  </p>
                ) : null}
                {priceError ? (
                  <p className="text-xs text-destructive" id={`${id}-price-error`}>
                    {priceError}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor={`${id}-alcohol`}>
                  {t('catalog.products.form.alcoholPercentage')}
                </Label>
                <div className="relative">
                  <Input
                    aria-describedby={alcoholError ? `${id}-alcohol-error` : undefined}
                    aria-invalid={Boolean(alcoholError) || undefined}
                    className="h-9 pr-7 tabular-nums"
                    disabled={!canEdit}
                    id={`${id}-alcohol`}
                    inputMode="decimal"
                    {...form.register('alcoholPercentage')}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground select-none"
                  >
                    %
                  </span>
                </div>
                {alcoholError ? (
                  <p className="text-xs text-destructive" id={`${id}-alcohol-error`}>
                    {alcoholError}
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
                        <CategorySelect
                          ariaLabel={t('catalog.products.form.category')}
                          disabled={!canEdit}
                          id={`${id}-category`}
                          nodes={categoryTree}
                          onValueChange={field.onChange}
                          triggerClassName="h-9"
                          value={field.value}
                        />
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
                      state={breadcrumbLinkState(nextTrail)}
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
                  <ProductCheckboxRow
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
                  <ProductCheckboxRow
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
                  <ProductCheckboxRow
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
              <Button
                className="ml-auto h-9"
                disabled={!form.formState.isDirty || isSaving}
                type="submit"
              >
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
  const [leavingAfterDelete, setLeavingAfterDelete] = useState(false);

  async function handleSave(body: UpdateProductRequest) {
    setSavedRevision(null);
    const updated = await onSave(body);
    setSavedRevision(updated.revision);
    return updated;
  }

  async function handleConfirmDelete() {
    setDeleteError(null);
    setLeavingAfterDelete(true);
    try {
      await onDelete();
      setDeleteDialogOpen(false);
    } catch (error) {
      setLeavingAfterDelete(false);
      setDeleteError(catalogErrorMessage(error, t('catalog.products.delete.failed')));
      setDeleteDialogOpen(false);
    }
  }

  const fallbackCrumb: BreadcrumbCrumb = {
    label: t('catalog.breadcrumb'),
    to: '/catalog',
    search: { tab: 'products' },
  };
  const currentCrumbKey = product
    ? crumbKey({ to: '/catalog/products/$productId', params: { productId: String(product.id) } })
    : undefined;
  const trail = useBackofficeBreadcrumbTrail(fallbackCrumb, currentCrumbKey);
  const nextTrail = product
    ? extendBreadcrumbTrail(trail, {
        label: product.name,
        to: '/catalog/products/$productId',
        params: { productId: String(product.id) },
      })
    : trail;

  return (
    <div className="flex flex-col gap-3" data-testid="catalog-product-detail">
      <BackofficeBreadcrumb
        current={product?.name}
        currentKey={currentCrumbKey}
        fallback={fallbackCrumb}
        isLoading={state === 'loading'}
      />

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
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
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
              nextTrail={nextTrail}
              onSave={handleSave}
              product={product}
              savedRevision={savedRevision}
              suppressLeaveGuard={isDeleting || leavingAfterDelete}
              vatGroups={vatGroups}
            />

            <aside className="lg:sticky lg:top-20">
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
                        <div className="flex justify-end">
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

          <Dialog onOpenChange={(next) => (isDeleting ? undefined : setDeleteDialogOpen(next))} open={deleteDialogOpen}>
            <DialogContent closeLabel={t('catalog.actions.close')}>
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
