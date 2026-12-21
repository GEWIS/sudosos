import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreateProductCategory,
  useDeleteProductCategory,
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
  categoryDeleteErrorKey,
  categoryFormSchema,
  selectableParentCategories,
  type CategoryFormValues,
} from '../hooks/catalog.pure';

export interface CategoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: readonly ProductCategoryResponse[];
  editingCategory: ProductCategoryResponse | null;
  canDelete?: boolean;
}

const ROOT_VALUE = '__root__';

function CategoryDialogForm({
  categories,
  editingCategory,
  canDelete,
  onClose,
}: {
  categories: readonly ProductCategoryResponse[];
  editingCategory: ProductCategoryResponse | null;
  canDelete: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const createCategory = useCreateProductCategory();
  const updateCategory = useUpdateProductCategory(editingCategory?.id ?? 0);
  const deleteCategory = useDeleteProductCategory();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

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

  const isSaving = createCategory.isPending || updateCategory.isPending;
  const isDeleting = deleteCategory.isPending;
  const isPending = isSaving || isDeleting;

  async function handleConfirmDelete() {
    if (!editingCategory) return;
    setSubmitError(null);
    try {
      await deleteCategory.mutateAsync({ path: { id: editingCategory.id } });
      onClose();
    } catch (error) {
      const errorKey = categoryDeleteErrorKey(error);
      setSubmitError(
        errorKey === 'failed'
          ? catalogErrorMessage(error, t('catalog.categories.delete.failed'))
          : t(`catalog.categories.delete.${errorKey}`),
      );
      setConfirmingDelete(false);
    }
  }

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

      {confirmingDelete && editingCategory ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
          <p className="text-xs text-muted-foreground">
            {t('catalog.categories.delete.confirmPrompt', { name: editingCategory.name })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              disabled={isDeleting}
              onClick={() => setConfirmingDelete(false)}
              size="sm"
              type="button"
              variant="outline"
            >
              {t('catalog.actions.cancel')}
            </Button>
            <Button
              aria-busy={isDeleting || undefined}
              disabled={isDeleting}
              onClick={() => void handleConfirmDelete()}
              size="sm"
              type="button"
              variant="destructive"
            >
              {isDeleting
                ? t('catalog.actions.deleting')
                : t('catalog.categories.delete.confirmAction')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
          <div>
            {editingCategory && canDelete ? (
              <Button
                className="text-destructive hover:bg-destructive-bg hover:text-destructive"
                disabled={isPending}
                onClick={() => {
                  setSubmitError(null);
                  setConfirmingDelete(true);
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                {t('catalog.categories.delete.button')}
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button disabled={isPending} onClick={onClose} type="button" variant="outline">
              {t('catalog.actions.cancel')}
            </Button>
            <Button aria-busy={isSaving || undefined} disabled={isPending} type="submit">
              {isSaving ? (
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : null}
              {editingCategory
                ? isSaving
                  ? t('catalog.actions.saving')
                  : t('catalog.actions.save')
                : isSaving
                  ? t('catalog.actions.creating')
                  : t('catalog.actions.create')}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}

export function CategoryDialog({
  open,
  onOpenChange,
  categories,
  editingCategory,
  canDelete = false,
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
            canDelete={canDelete}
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
