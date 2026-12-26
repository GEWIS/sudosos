import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreateProduct,
  type ProductCategoryResponse,
  type ProductResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatMoney,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  buildCategoryTree,
  catalogErrorMessage,
  computePriceExclVatCents,
  createProductSchema,
  parseAlcoholInput,
  parseEuroToCents,
  selectableVatGroups,
  suggestVatGroupId,
  type CreateProductFormValues,
  type OrganChoice,
} from '../hooks/catalog.pure';
import { CategorySelect } from './CategorySelect';

export interface CreateProductFormProps {
  organs: readonly OrganChoice[];
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  defaultOwnerId?: number;
  defaultCategoryId?: number;
  initialName?: string;
  cancelLabel?: string;
  submitLabel?: string;
  onBusyChange: (busy: boolean) => void;
  onCancel: () => void;
  onCreated: (product: ProductResponse) => void | Promise<void>;
}

export function CreateProductForm({
  organs,
  categories,
  vatGroups,
  defaultOwnerId,
  defaultCategoryId,
  initialName = '',
  cancelLabel,
  submitLabel,
  onBusyChange,
  onCancel,
  onCreated,
}: CreateProductFormProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const createProduct = useCreateProduct();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [vatTouchedByUser, setVatTouchedByUser] = useState(false);

  const visibleVatGroups = selectableVatGroups(vatGroups);
  const categoryTree = buildCategoryTree(categories);
  const defaultVatId = suggestVatGroupId(vatGroups, 0);
  const resolvedOwnerId =
    defaultOwnerId !== undefined && organs.some((organ) => organ.id === defaultOwnerId)
      ? String(defaultOwnerId)
      : organs.length === 1 && organs[0]
        ? String(organs[0].id)
        : '';

  const form = useForm<CreateProductFormValues>({
    resolver: zodResolver(createProductSchema),
    defaultValues: {
      ownerId: resolvedOwnerId,
      name: initialName,
      priceEuros: '',
      vatId: defaultVatId,
      categoryId: categories.some((category) => category.id === defaultCategoryId)
        ? String(defaultCategoryId)
        : '',
      alcoholPercentage: '0',
      featured: false,
      preferred: false,
      priceList: false,
    },
  });

  const alcoholRegistration = form.register('alcoholPercentage');

  const watchedPrice = useWatch({ control: form.control, name: 'priceEuros' });
  const watchedVatId = useWatch({ control: form.control, name: 'vatId' });
  const selectedVat = visibleVatGroups.find(
    (entry) => String(entry.group.id) === watchedVatId,
  )?.group;
  const parsedCents = parseEuroToCents(watchedPrice);
  const exclCents =
    parsedCents !== null && selectedVat
      ? computePriceExclVatCents(parsedCents, selectedVat.percentage)
      : null;

  function translateError(code: string | undefined): string | undefined {
    if (!code) return undefined;
    return t(`catalog.products.validation.${code}`, { defaultValue: code });
  }

  async function onSubmit(values: CreateProductFormValues) {
    const amount = parseEuroToCents(values.priceEuros);
    if (amount === null) return;
    setSubmitError(null);
    onBusyChange(true);
    try {
      const created = await createProduct.mutateAsync({
        body: {
          ownerId: Number.parseInt(values.ownerId, 10),
          name: values.name,
          priceInclVat: { amount, currency: 'EUR', precision: 2 },
          vat: Number.parseInt(values.vatId, 10),
          category: Number.parseInt(values.categoryId, 10),
          alcoholPercentage: parseAlcoholInput(values.alcoholPercentage),
          featured: values.featured,
          preferred: values.preferred,
          priceList: values.priceList,
        },
      });
      await onCreated(created);
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.products.errorTitle')));
    } finally {
      onBusyChange(false);
    }
  }

  const submitting = createProduct.isPending || form.formState.isSubmitting;
  const priceError = translateError(form.formState.errors.priceEuros?.message);
  const alcoholError = translateError(form.formState.errors.alcoholPercentage?.message);
  const priceDescribedBy =
    [exclCents !== null ? `${id}-price-description` : '', priceError ? `${id}-price-error` : '']
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-owner`}>{t('catalog.products.form.owner')}</Label>
          <Controller
            control={form.control}
            name="ownerId"
            render={({ field }) => (
              <Select onValueChange={field.onChange} value={field.value}>
                <SelectTrigger
                  aria-label={t('catalog.products.form.owner')}
                  className="h-9"
                  id={`${id}-owner`}
                >
                  <SelectValue placeholder={t('catalog.products.form.ownerPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {organs.map((organ) => (
                    <SelectItem key={organ.id} value={String(organ.id)}>
                      {organ.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {form.formState.errors.ownerId?.message ? (
            <p className="text-xs text-destructive">
              {translateError(form.formState.errors.ownerId.message)}
            </p>
          ) : null}
        </div>

        <FormField
          error={translateError(form.formState.errors.name?.message)}
          id={`${id}-name`}
          label={t('catalog.products.form.name')}
        >
          <Input
            className="h-9"
            maxLength={64}
            placeholder={t('catalog.products.form.namePlaceholder')}
            {...form.register('name')}
          />
        </FormField>
      </div>

      <div className="flex flex-col gap-3 border-t border-border/70 pt-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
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
                id={`${id}-price`}
                inputMode="decimal"
                placeholder="2.50"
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

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-alcohol`}>{t('catalog.products.form.alcoholPercentage')}</Label>
            <div className="relative">
              <Input
                aria-describedby={alcoholError ? `${id}-alcohol-error` : undefined}
                aria-invalid={Boolean(alcoholError) || undefined}
                className="h-9 pr-7 tabular-nums"
                id={`${id}-alcohol`}
                inputMode="decimal"
                placeholder="0"
                {...alcoholRegistration}
                onFocus={(event) => event.target.select()}
                onChange={(event) => {
                  void alcoholRegistration.onChange(event);
                  if (!vatTouchedByUser) {
                    const suggested = suggestVatGroupId(
                      vatGroups,
                      parseAlcoholInput(event.target.value),
                    );
                    if (suggested) {
                      form.setValue('vatId', suggested, { shouldValidate: true });
                    }
                  }
                }}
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
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-category`}>{t('catalog.products.form.category')}</Label>
            <Controller
              control={form.control}
              name="categoryId"
              render={({ field }) => (
                <CategorySelect
                  ariaLabel={t('catalog.products.form.category')}
                  id={`${id}-category`}
                  nodes={categoryTree}
                  onValueChange={field.onChange}
                  placeholder={t('catalog.products.form.categoryPlaceholder')}
                  triggerClassName="h-9"
                  value={field.value}
                />
              )}
            />
            {form.formState.errors.categoryId?.message ? (
              <p className="text-xs text-destructive">
                {translateError(form.formState.errors.categoryId.message)}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-vat`}>{t('catalog.products.form.vat')}</Label>
            <Controller
              control={form.control}
              name="vatId"
              render={({ field }) => (
                <Select
                  onValueChange={(value) => {
                    setVatTouchedByUser(true);
                    field.onChange(value);
                  }}
                  value={field.value}
                >
                  <SelectTrigger
                    aria-label={t('catalog.products.form.vat')}
                    className="h-9"
                    id={`${id}-vat`}
                  >
                    <SelectValue placeholder={t('catalog.products.form.vatPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {visibleVatGroups.map(({ group }) => (
                      <SelectItem key={group.id} value={String(group.id)}>
                        {t('catalog.products.form.vatOption', {
                          name: group.name,
                          percentage: group.percentage,
                        })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {form.formState.errors.vatId?.message ? (
              <p className="text-xs text-destructive">
                {translateError(form.formState.errors.vatId.message)}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="divide-y divide-border/60 border-t border-border/70 pt-3">
        <Controller
          control={form.control}
          name="featured"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-4 py-2">
              <Label className="flex-1 cursor-pointer font-normal" htmlFor={`${id}-featured`}>
                {t('catalog.products.form.featured')}
              </Label>
              <Checkbox
                checked={field.value}
                id={`${id}-featured`}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
            </div>
          )}
        />
        <Controller
          control={form.control}
          name="preferred"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-4 py-2">
              <Label className="flex-1 cursor-pointer font-normal" htmlFor={`${id}-preferred`}>
                {t('catalog.products.form.preferred')}
              </Label>
              <Checkbox
                checked={field.value}
                id={`${id}-preferred`}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
            </div>
          )}
        />
        <Controller
          control={form.control}
          name="priceList"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-4 py-2">
              <Label className="flex-1 cursor-pointer font-normal" htmlFor={`${id}-priceList`}>
                {t('catalog.products.form.priceList')}
              </Label>
              <Checkbox
                checked={field.value}
                id={`${id}-priceList`}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
            </div>
          )}
        />
      </div>

      {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

      <div className="sticky -bottom-6 -mb-6 flex justify-end gap-2 border-t border-border/70 bg-card pt-4 pb-6 max-sm:[&>button]:h-11">
        <Button disabled={submitting} onClick={onCancel} type="button" variant="outline">
          {cancelLabel ?? t('catalog.actions.cancel')}
        </Button>
        <Button aria-busy={submitting || undefined} disabled={submitting} type="submit">
          {submitting ? (
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : null}
          {submitting ? t('catalog.actions.creating') : (submitLabel ?? t('catalog.actions.create'))}
        </Button>
      </div>
    </form>
  );
}

export interface CreateProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organs: readonly OrganChoice[];
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  onCreated: (productId: number) => void;
}

export function CreateProductDialog({
  open,
  onOpenChange,
  organs,
  categories,
  vatGroups,
  onCreated,
}: CreateProductDialogProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  return (
    <Dialog onOpenChange={(next) => (busy ? undefined : onOpenChange(next))} open={open}>
      <DialogContent
        bodyClassName="flex flex-col gap-4 sm:p-6"
        closeLabel={t('catalog.actions.close')}
        layout="sheet"
      >
        <DialogHeader className="pr-10">
          <DialogTitle>{t('catalog.products.createDialog.title')}</DialogTitle>
          <DialogDescription>{t('catalog.products.createDialog.description')}</DialogDescription>
        </DialogHeader>
        {open ? (
          <CreateProductForm
            categories={categories}
            onBusyChange={setBusy}
            onCancel={() => onOpenChange(false)}
            onCreated={(product) => {
              onOpenChange(false);
              onCreated(product.id);
            }}
            organs={organs}
            vatGroups={vatGroups}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
