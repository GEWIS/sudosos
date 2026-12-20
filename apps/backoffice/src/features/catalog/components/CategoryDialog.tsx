import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreateProductCategory,
  useUpdateProductCategory,
  type ProductCategoryResponse,
} from '@sudosos/api';
import {
  Alert,
  Button,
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
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  buildCategoryTree,
  catalogErrorMessage,
  categoryFormSchema,
  selectableParentCategories,
  type CategoryFormValues,
} from '../hooks/catalog.pure';

export interface CategoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: readonly ProductCategoryResponse[];
  editingCategory: ProductCategoryResponse | null;
}

const ROOT_VALUE = '__root__';

function CategoryDialogForm({
  categories,
  editingCategory,
  onClose,
}: {
  categories: readonly ProductCategoryResponse[];
  editingCategory: ProductCategoryResponse | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const createCategory = useCreateProductCategory();
  const updateCategory = useUpdateProductCategory(editingCategory?.id ?? 0);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const tree = buildCategoryTree(categories);
  const parentOptions = selectableParentCategories(tree, editingCategory?.id);

  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: editingCategory?.name ?? '',
      parentCategoryId: editingCategory?.parent?.id
        ? String(editingCategory.parent.id)
        : ROOT_VALUE,
    },
  });

  const isPending = createCategory.isPending || updateCategory.isPending;

  function translateError(code: string | undefined): string | undefined {
    if (!code) return undefined;
    return t(`catalog.categories.validation.${code}`, { defaultValue: code });
  }

  async function onSubmit(values: CategoryFormValues) {
    setSubmitError(null);
    const parentId =
      values.parentCategoryId === ROOT_VALUE || values.parentCategoryId === ''
        ? null
        : Number.parseInt(values.parentCategoryId, 10);

    try {
      if (editingCategory) {
        await updateCategory.mutateAsync({
          path: { id: editingCategory.id },
          body: {
            name: values.name,
            parentCategoryId: parentId,
          },
        });
      } else {
        await createCategory.mutateAsync({
          body: {
            name: values.name,
            ...(parentId !== null ? { parentCategoryId: parentId } : {}),
          },
        });
      }
      onClose();
    } catch (error) {
      setSubmitError(catalogErrorMessage(error, t('catalog.categories.errorTitle')));
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
    >
      <FormField
        error={translateError(form.formState.errors.name?.message)}
        id={`${id}-name`}
        label={t('catalog.categories.dialog.name')}
      >
        <Input
          className="h-9"
          maxLength={64}
          placeholder={t('catalog.categories.dialog.namePlaceholder')}
          {...form.register('name')}
        />
      </FormField>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-parent`}>{t('catalog.categories.dialog.parent')}</Label>
        <Controller
          control={form.control}
          name="parentCategoryId"
          render={({ field }) => (
            <Select onValueChange={field.onChange} value={field.value}>
              <SelectTrigger
                aria-label={t('catalog.categories.dialog.parent')}
                className="h-9"
                id={`${id}-parent`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ROOT_VALUE}>{t('catalog.categories.noParent')}</SelectItem>
                {parentOptions.map((node) => (
                  <SelectItem key={node.category.id} value={String(node.category.id)}>
                    {node.path}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      {submitError ? <Alert variant="destructive">{submitError}</Alert> : null}

      <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
        <Button onClick={onClose} type="button" variant="outline">
          {t('catalog.actions.cancel')}
        </Button>
        <Button aria-busy={isPending || undefined} disabled={isPending} type="submit">
          {isPending ? (
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : null}
          {editingCategory
            ? isPending
              ? t('catalog.actions.saving')
              : t('catalog.actions.save')
            : isPending
              ? t('catalog.actions.creating')
              : t('catalog.actions.create')}
        </Button>
      </div>
    </form>
  );
}

export function CategoryDialog({
  open,
  onOpenChange,
  categories,
  editingCategory,
}: CategoryDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editingCategory
              ? t('catalog.categories.dialog.editTitle')
              : t('catalog.categories.dialog.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editingCategory
              ? t('catalog.categories.dialog.editDescription')
              : t('catalog.categories.dialog.createDescription')}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <CategoryDialogForm
            categories={categories}
            editingCategory={editingCategory}
            key={editingCategory ? `edit-${editingCategory.id}-${editingCategory.name}-${editingCategory.parent?.id ?? 'root'}` : 'create'}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
