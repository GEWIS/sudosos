import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Input,
} from '@sudosos/ui';
import { useId, type FormEventHandler } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { EditInvoiceFormValues } from '../../hooks/forms.pure';

export const INVOICE_FIELDS = [
  { name: 'reference', type: 'text', wide: false },
  { name: 'date', type: 'date', wide: false },
  { name: 'description', type: 'text', wide: true },
  { name: 'addressee', type: 'text', wide: false },
  { name: 'attention', type: 'text', wide: false },
  { name: 'street', type: 'text', wide: true },
  { name: 'postalCode', type: 'text', wide: false },
  { name: 'city', type: 'text', wide: false },
  { name: 'country', type: 'text', wide: false },
] as const;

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
  const id = useId();
  const { errors, isDirty } = form.formState;

  return (
    <Card data-testid="invoice-form-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('invoices.detail.form.title')}</CardTitle>
      </CardHeader>
      <CardContent className="pb-5">
        <form className="space-y-4" noValidate onSubmit={onSubmit}>
          {readOnlyReason ? <Alert variant="info">{readOnlyReason}</Alert> : null}
          <fieldset className="grid gap-3 sm:grid-cols-2" disabled={!editable || saving}>
            {INVOICE_FIELDS.map(({ name, type, wide }) => {
              const code = errors[name]?.message;
              return (
                <FormField
                  className={wide ? 'gap-1 sm:col-span-2' : 'gap-1'}
                  error={code ? t(`invoices.validation.${code}`) : undefined}
                  id={`${id}-${name}`}
                  key={name}
                  label={t(`invoices.detail.form.${name}`)}
                >
                  <Input className="h-9" maxLength={255} type={type} {...form.register(name)} />
                </FormField>
              );
            })}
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
