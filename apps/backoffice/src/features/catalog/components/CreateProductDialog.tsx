import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreateProduct,
  type ProductCategoryResponse,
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
  type CreateProductFormValues,
  type OrganChoice,
} from '../hooks/catalog.pure';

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
  const { t, i18n } = useTranslation();
  const id = useId();
  const createProduct = useCreateProduct();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const visibleVatGroups = selectableVatGroups(vatGroups);
  const categoryTree = buildCategoryTree(categories);
  const defaultOwnerId = organs.length === 1 && organs[0] ? String(organs[0].id) : '';

  const form = useForm<CreateProductFormValues>({
    resolver: zodResolver(createProductSchema),
    defaultValues: {
      ownerId: defaultOwnerId,
      name: '',
      priceEuros: '',
      vatId: '',
      categoryId: '',
      alcoholPercentage: '0',
      featured: false,
      preferred: false,
      priceList: false,
    },
  });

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

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setSubmitError(null);
      form.reset({
        ownerId: defaultOwnerId,
        name: '',
        priceEuros: '',
        vatId: '',
        categoryId: '',
        alcoholPercentage: '0',
        featured: false,
        preferred: false,
        priceList: false,
      });
    }
    onOpenChange(nextOpen);
  }

  async function onSubmit(values: CreateProductFormValues) {
    const amount = parseEuroToCents(values.priceEuros);
    if (amount === null) return;
    setSubmitError(null);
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
      handleOpenChange(false);
      onCreated(created.id);
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.products.errorTitle')));
    }
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('catalog.products.createDialog.title')}</DialogTitle>
          <DialogDescription>{t('catalog.products.createDialog.description')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
          {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-owner`}>{t('catalog.products.form.owner')}</Label>
            <Controller
              control={form.control}
              name="ownerId"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger
                    aria-label={t('catalog.products.form.owner')}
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
              maxLength={64}
              placeholder={t('catalog.products.form.namePlaceholder')}
              {...form.register('name')}
            />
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
              <Input inputMode="decimal" placeholder="2.50" {...form.register('priceEuros')} />
            </FormField>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-vat`}>{t('catalog.products.form.vat')}</Label>
              <Controller
                control={form.control}
                name="vatId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger aria-label={t('catalog.products.form.vat')} id={`${id}-vat`}>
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-category`}>{t('catalog.products.form.category')}</Label>
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger
                      aria-label={t('catalog.products.form.category')}
                      id={`${id}-category`}
                    >
                      <SelectValue placeholder={t('catalog.products.form.categoryPlaceholder')} />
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
              <Input inputMode="decimal" placeholder="0" {...form.register('alcoholPercentage')} />
            </FormField>
          </div>

          <div className="space-y-2.5 rounded-xl border border-border p-3">
            <Controller
              control={form.control}
              name="featured"
              render={({ field }) => (
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    checked={field.value}
                    id={`${id}-featured`}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                  <Label htmlFor={`${id}-featured`}>{t('catalog.products.form.featured')}</Label>
                </div>
              )}
            />
            <Controller
              control={form.control}
              name="preferred"
              render={({ field }) => (
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    checked={field.value}
                    id={`${id}-preferred`}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                  <Label htmlFor={`${id}-preferred`}>{t('catalog.products.form.preferred')}</Label>
                </div>
              )}
            />
            <Controller
              control={form.control}
              name="priceList"
              render={({ field }) => (
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    checked={field.value}
                    id={`${id}-priceList`}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                  <Label htmlFor={`${id}-priceList`}>{t('catalog.products.form.priceList')}</Label>
                </div>
              )}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button onClick={() => handleOpenChange(false)} type="button" variant="outline">
              {t('catalog.actions.cancel')}
            </Button>
            <Button disabled={createProduct.isPending} type="submit">
              {createProduct.isPending
                ? t('catalog.actions.creating')
                : t('catalog.actions.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
