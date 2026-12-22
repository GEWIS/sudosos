import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@sudosos/ui';
import type { FormEventHandler } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { EditInvoiceFormValues } from '../../hooks/forms.pure';
import { InvoiceFields } from '../InvoiceFields';

const REPLACE_EDITS = { keepDirtyValues: false, keepFieldsRef: true };

export interface InvoiceEditFormProps {
  form: UseFormReturn<EditInvoiceFormValues>;
  editable: boolean;
  readOnlyReason: string | null;
  saving: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
}

export function InvoiceEditForm({
  form,
  editable,
  readOnlyReason,
  saving,
  onSubmit,
}: InvoiceEditFormProps) {
  const { t } = useTranslation();
  const { isDirty } = form.formState;

  return (
    <Card data-testid="invoice-form-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('invoices.detail.form.title')}</CardTitle>
      </CardHeader>
      <CardContent className="pb-5">
        <form className="space-y-4" noValidate onSubmit={onSubmit}>
          {readOnlyReason ? <Alert variant="info">{readOnlyReason}</Alert> : null}
          <fieldset className="grid gap-3 sm:grid-cols-2" disabled={!editable || saving}>
            <InvoiceFields form={form} />
          </fieldset>
          {editable ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
              {isDirty ? (
                <Button
                  disabled={saving}
                  onClick={() => form.reset(undefined, REPLACE_EDITS)}
                  size="sm"
                  variant="ghost"
                >
                  {t('invoices.detail.form.undo')}
                </Button>
              ) : null}
              <Button disabled={!isDirty || saving} size="sm" type="submit">
                {t('invoices.detail.form.save')}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
