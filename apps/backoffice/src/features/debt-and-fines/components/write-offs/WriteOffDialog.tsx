import { zodResolver } from '@hookform/resolvers/zod';
import { useCreateWriteOff, type WriteOffResponse } from '@sudosos/api';
import { Checkbox, formatMoney, Label } from '@sudosos/ui';
import { useId } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { FileX2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { debtErrorKey, moneyLocale, type DebtErrorKey } from '../../hooks/debt.pure';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { writeOffFormSchema, type WriteOffFormValues, type WriteOffTarget } from './write-off.pure';

export interface WriteOffDialogContentProps {
  target: WriteOffTarget;
  busy: boolean;
  error: DebtErrorKey | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function WriteOffDialogContent({
  target,
  busy,
  error,
  onConfirm,
  onClose,
}: WriteOffDialogContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.writeOffs.confirm' });
  const id = useId();
  const { control, handleSubmit } = useForm<WriteOffFormValues>({
    resolver: zodResolver(writeOffFormSchema),
    defaultValues: { understood: false },
  });
  const understood = useWatch({ control, name: 'understood' });

  return (
    <ConfirmDialog
      busy={busy}
      confirmDisabled={!understood}
      icon={FileX2}
      confirmLabel={t('submit')}
      consequences={[t('accountClosed'), t('noSignIn'), t('topUpsCancelled'), t('noEmail')]}
      summary={t('description', {
        name: target.name,
        amount: formatMoney(target.debtCents, moneyLocale(i18n.language)),
      })}
      destructive
      error={error}
      onConfirm={() => void handleSubmit(onConfirm)()}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open
      title={t('title')}
    >
      <div className="flex items-center gap-2.5">
        <Controller
          control={control}
          name="understood"
          render={({ field }) => (
            <Checkbox
              checked={field.value}
              disabled={busy}
              id={`${id}-understood`}
              onBlur={field.onBlur}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              ref={field.ref}
            />
          )}
        />
        <Label htmlFor={`${id}-understood`}>{t('understood')}</Label>
      </div>
    </ConfirmDialog>
  );
}

export interface WriteOffDialogProps {
  target: WriteOffTarget;
  onWrittenOff: (writeOff: WriteOffResponse) => void;
  onClose: () => void;
}

export function WriteOffDialog({ target, onWrittenOff, onClose }: WriteOffDialogProps) {
  const create = useCreateWriteOff();
  return (
    <WriteOffDialogContent
      busy={create.isPending}
      error={create.error ? debtErrorKey(create.error) : null}
      onClose={onClose}
      onConfirm={() => create.mutate({ toId: target.id }, { onSuccess: onWrittenOff })}
      target={target}
    />
  );
}
