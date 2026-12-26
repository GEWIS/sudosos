import { zodResolver } from '@hookform/resolvers/zod';
import { useCreateVatGroup, useUpdateVatGroup, type VatGroupResponse } from '@sudosos/api';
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
} from '@sudosos/ui';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  formatRate,
  parseRate,
  vatGroupErrorKey,
  vatGroupFormSchema,
  type VatGroupErrorKey,
  type VatGroupFormValues,
} from '../hooks/vat-groups.pure';

export interface VatGroupDialogProps {
  group?: VatGroupResponse;
  onClose: () => void;
}

export function VatGroupDialog({ group, onClose }: VatGroupDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const id = useId();
  const create = useCreateVatGroup();
  const update = useUpdateVatGroup();
  const [error, setError] = useState<VatGroupErrorKey>();
  const isPending = create.isPending || update.isPending;
  const {
    control,
    formState: { dirtyFields, errors },
    handleSubmit,
    register,
  } = useForm<VatGroupFormValues>({
    resolver: zodResolver(vatGroupFormSchema),
    defaultValues: {
      name: group?.name ?? '',
      percentage: group ? String(group.percentage) : '',
      hidden: group?.hidden ?? false,
    },
  });

  function fieldError(message: string | undefined): string | undefined {
    return message ? t(`vat.validation.${message}`) : undefined;
  }

  async function save({ name, percentage, hidden }: VatGroupFormValues) {
    setError(undefined);
    try {
      if (group) {
        await update.mutateAsync({
          id: group.id,
          patch: {
            ...(dirtyFields.name ? { name } : {}),
            ...(dirtyFields.hidden ? { hidden } : {}),
          },
        });
      } else {
        await create.mutateAsync({
          body: { name, percentage: parseRate(percentage), hidden, deleted: false },
        });
      }
      onClose();
    } catch (failure) {
      setError(vatGroupErrorKey(failure));
    }
  }

  return (
    <Dialog busy={isPending} onOpenChange={(open) => (open ? undefined : onClose())} open>
      <DialogContent closeLabel={t('actions.close')}>
        <DialogHeader>
          <DialogTitle>{t(group ? 'vat.form.editTitle' : 'vat.form.createTitle')}</DialogTitle>
          <DialogDescription>{t('vat.form.rateFixed')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => void handleSubmit(save)(event)}
        >
          <FormField
            error={fieldError(errors.name?.message)}
            id={`${id}-name`}
            label={t('vat.form.name')}
          >
            <Input autoComplete="off" {...register('name')} />
          </FormField>
          {group ? (
            <div className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t('vat.form.rate')}</span>
              <span className="tabular-nums" data-testid="vat-group-rate">
                {t('vat.rate', { rate: formatRate(group.percentage, i18n.language) })}
              </span>
            </div>
          ) : (
            <FormField
              error={fieldError(errors.percentage?.message)}
              id={`${id}-rate`}
              label={t('vat.form.rate')}
            >
              <Input
                autoComplete="off"
                className="w-28 text-right tabular-nums"
                inputMode="decimal"
                {...register('percentage')}
              />
            </FormField>
          )}
          <div className="flex items-start gap-3">
            <Controller
              control={control}
              name="hidden"
              render={({ field }) => (
                <Checkbox
                  aria-describedby={`${id}-hidden-hint`}
                  checked={field.value}
                  id={`${id}-hidden`}
                  onBlur={field.onBlur}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
              )}
            />
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-hidden`}>{t('vat.form.hidden')}</Label>
              <p className="text-xs text-muted-foreground" id={`${id}-hidden-hint`}>
                {t('vat.form.hiddenHint')}
              </p>
            </div>
          </div>
          {error ? <Alert variant="destructive">{t(`vat.errors.${error}`)}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button disabled={isPending} onClick={onClose} type="button" variant="outline">
              {t('actions.cancel')}
            </Button>
            <Button aria-busy={isPending || undefined} disabled={isPending} type="submit">
              {isPending ? t('actions.saving') : t(group ? 'actions.save' : 'vat.form.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
