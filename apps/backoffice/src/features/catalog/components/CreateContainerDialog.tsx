import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreateContainer,
  useProductsList,
  type ProductResponse,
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
  Money,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { LoaderCircle, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  catalogErrorMessage,
  createContainerSchema,
  organDisplayName,
  type CreateContainerFormValues,
  type OrganChoice,
} from '../hooks/catalog.pure';

export interface CreateContainerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organs: readonly OrganChoice[];
  canListProducts: boolean;
  onCreated: (containerId: number) => void;
}

export function CreateContainerDialog({
  open,
  onOpenChange,
  organs,
  canListProducts,
  onCreated,
}: CreateContainerDialogProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const createContainer = useCreateContainer();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [productQuery, setProductQuery] = useState('');
  const [selectedProducts, setSelectedProducts] = useState<readonly ProductResponse[]>([]);

  const productsQuery = useProductsList(
    { page: 1, pageSize: 20, productName: productQuery.trim() || undefined },
    open && canListProducts,
  );

  const defaultOwnerId = organs.length === 1 && organs[0] ? String(organs[0].id) : '';
  const form = useForm<CreateContainerFormValues>({
    resolver: zodResolver(createContainerSchema),
    defaultValues: {
      ownerId: defaultOwnerId,
      name: '',
      isPublic: false,
    },
  });

  const selectedIds = new Set(selectedProducts.map((product) => product.id));
  const candidateProducts = (productsQuery.data?.records ?? []).filter(
    (product) => !selectedIds.has(product.id),
  );

  function translateError(code: string | undefined): string | undefined {
    if (!code) return undefined;
    return t(`catalog.containers.validation.${code}`, { defaultValue: code });
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setSubmitError(null);
      setProductQuery('');
      setSelectedProducts([]);
      form.reset({
        ownerId: defaultOwnerId,
        name: '',
        isPublic: false,
      });
    }
    onOpenChange(nextOpen);
  }

  async function onSubmit(values: CreateContainerFormValues) {
    setSubmitError(null);
    try {
      const created = await createContainer.mutateAsync({
        body: {
          ownerId: Number.parseInt(values.ownerId, 10),
          name: values.name,
          public: values.isPublic,
          products: selectedProducts.map((product) => product.id),
        },
      });
      handleOpenChange(false);
      onCreated(created.id);
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.containers.errorTitle')));
    }
  }

  const submitting = createContainer.isPending;

  return (
    <Dialog onOpenChange={(next) => (submitting ? undefined : handleOpenChange(next))} open={open}>
      <DialogContent closeLabel={t('catalog.actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('catalog.containers.createDialog.title')}</DialogTitle>
          <DialogDescription>
            {t('catalog.containers.createDialog.description')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-owner`}>{t('catalog.containers.form.owner')}</Label>
              <Controller
                control={form.control}
                name="ownerId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger
                      aria-label={t('catalog.containers.form.owner')}
                      className="h-9"
                      id={`${id}-owner`}
                    >
                      <SelectValue placeholder={t('catalog.containers.form.ownerPlaceholder')} />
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
              label={t('catalog.containers.form.name')}
            >
              <Input
                className="h-9"
                maxLength={64}
                placeholder={t('catalog.containers.form.namePlaceholder')}
                {...form.register('name')}
              />
            </FormField>
          </div>

          <Controller
            control={form.control}
            name="isPublic"
            render={({ field }) => (
              <div className="flex items-start justify-between gap-4 border-t border-border/70 pt-3">
                <div className="space-y-0.5">
                  <Label className="cursor-pointer font-normal" htmlFor={`${id}-public`}>
                    {t('catalog.containers.form.publicLabel')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t('catalog.containers.form.publicHint')}
                  </p>
                </div>
                <Checkbox
                  checked={field.value}
                  id={`${id}-public`}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
              </div>
            )}
          />

          {canListProducts ? (
            <div className="flex flex-col gap-2.5 border-t border-border/70 pt-3">
              <Label htmlFor={`${id}-add-product`}>
                {t('catalog.containers.productsCard.addLabel')}
              </Label>
              <Input
                className="h-9"
                id={`${id}-add-product`}
                onChange={(event) => setProductQuery(event.target.value)}
                placeholder={t('catalog.containers.productsCard.addPlaceholder')}
                type="search"
                value={productQuery}
              />
              {selectedProducts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {selectedProducts.map((product) => (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground"
                      key={product.id}
                    >
                      {product.name}
                      <button
                        aria-label={`${t('catalog.actions.remove')} ${product.name}`}
                        className="text-muted-foreground transition-colors hover:text-foreground"
                        onClick={() =>
                          setSelectedProducts((prev) =>
                            prev.filter((item) => item.id !== product.id),
                          )
                        }
                        type="button"
                      >
                        <X aria-hidden="true" className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              {candidateProducts.length > 0 ? (
                <ul className="max-h-48 divide-y divide-border/60 overflow-y-auto border-t border-b border-border/70">
                  {candidateProducts.slice(0, 6).map((product) => (
                    <li
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                      key={product.id}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{product.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {organDisplayName(product.owner)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <Money
                          cents={product.priceInclVat.amount}
                          className="text-xs text-muted-foreground"
                          locale={i18n.language}
                        />
                        <Button
                          aria-label={`${t('catalog.containers.productsCard.addAction')} ${product.name}`}
                          className="h-7 px-2.5 text-xs text-accent-text"
                          onClick={() => setSelectedProducts((prev) => [...prev, product])}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          {t('catalog.containers.productsCard.addAction')}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              disabled={submitting}
              onClick={() => handleOpenChange(false)}
              type="button"
              variant="outline"
            >
              {t('catalog.actions.cancel')}
            </Button>
            <Button aria-busy={submitting || undefined} disabled={submitting} type="submit">
              {submitting ? (
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : null}
              {submitting ? t('catalog.actions.creating') : t('catalog.actions.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
