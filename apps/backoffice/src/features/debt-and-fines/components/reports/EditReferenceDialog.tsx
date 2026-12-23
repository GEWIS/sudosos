import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DebtErrorKey } from '../../hooks/debt.pure';
import { referenceFormSchema, type ReferenceFormValues } from '../../hooks/report-form.pure';
import { ReferenceField } from './ReferenceField';

export interface EditReferenceDialogProps {
  open: boolean;
  reference: string;
  busy: boolean;
  error: DebtErrorKey | null;
  onOpenChange: (open: boolean) => void;
  onSave: (reference: string) => void;
}

function EditReferenceForm({
  reference,
  busy,
  error,
  onOpenChange,
  onSave,
}: Omit<EditReferenceDialogProps, 'open'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const id = useId();
  const form = useForm<ReferenceFormValues>({
    resolver: zodResolver(referenceFormSchema),
    defaultValues: { reference },
  });

  function save(values: ReferenceFormValues) {
    if (values.reference === reference) onOpenChange(false);
    else onSave(values.reference);
  }

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => void form.handleSubmit(save)(event)}
    >
      <ReferenceField form={form} id={id} />
      {error ? <Alert variant="destructive">{t(`errors.${error}`)}</Alert> : null}
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <Button disabled={busy} onClick={() => onOpenChange(false)} type="button" variant="outline">
          {t('common.back')}
        </Button>
        <Button disabled={busy} type="submit">
          <Save aria-hidden="true" className="size-4" />
          {busy ? t('common.working') : t('reports.reference.save')}
        </Button>
      </div>
    </form>
  );
}

export function EditReferenceDialog({ open, ...props }: EditReferenceDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!props.busy) props.onOpenChange(next);
      }}
      open={open}
    >
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('reports.reference.edit')}</DialogTitle>
          <DialogDescription>{t('reports.reference.editDescription')}</DialogDescription>
        </DialogHeader>
        <EditReferenceForm {...props} />
      </DialogContent>
    </Dialog>
  );
}
