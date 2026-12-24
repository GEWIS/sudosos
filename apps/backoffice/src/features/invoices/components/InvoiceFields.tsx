import { FormField, Input } from '@sudosos/ui';
import { useId } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { EditInvoiceFormValues } from '../hooks/forms.pure';

export const INVOICE_FIELDS = [
  { name: 'reference', type: 'text', wide: false },
  { name: 'date', type: 'date', wide: false },
  { name: 'description', type: 'text', wide: true },
  { name: 'addressee', type: 'text', wide: false },
  { name: 'attention', type: 'text', wide: false },
  { name: 'street', type: 'text', wide: false },
  { name: 'postalCode', type: 'text', wide: false },
  { name: 'city', type: 'text', wide: false },
  { name: 'country', type: 'text', wide: false },
] as const;

export interface InvoiceFieldsProps {
  form: UseFormReturn<EditInvoiceFormValues>;
  referenceHint?: string | null;
}

export function InvoiceFields({ form, referenceHint }: InvoiceFieldsProps) {
  const { t } = useTranslation();
  const id = useId();
  const { errors } = form.formState;

  return INVOICE_FIELDS.map(({ name, type, wide }) => {
    const code = errors[name]?.message;
    return (
      <FormField
        className={wide ? 'gap-1 sm:col-span-2' : 'gap-1'}
        description={name === 'reference' && referenceHint ? referenceHint : undefined}
        error={code ? t(`invoices.validation.${code}`) : undefined}
        id={`${id}-${name}`}
        key={name}
        label={t(`invoices.detail.form.${name}`)}
      >
        <Input className="h-9" maxLength={255} type={type} {...form.register(name)} />
      </FormField>
    );
  });
}
