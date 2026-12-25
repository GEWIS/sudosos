import { FormField, Input } from '@sudosos/ui';
import { useId } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DateField } from '../../../lib/DateField';
import type { EditInvoiceFormValues } from '../hooks/forms.pure';

export const INVOICE_FIELDS = [
  { name: 'reference', wide: false },
  { name: 'date', wide: false },
  { name: 'description', wide: true },
  { name: 'addressee', wide: false },
  { name: 'attention', wide: false },
  { name: 'street', wide: false },
  { name: 'postalCode', wide: false },
  { name: 'city', wide: false },
  { name: 'country', wide: false },
] as const;

export interface InvoiceFieldsProps {
  form: UseFormReturn<EditInvoiceFormValues>;
  referenceHint?: string | null;
  maskDate?: boolean;
}

export function InvoiceFields({ form, referenceHint, maskDate = false }: InvoiceFieldsProps) {
  const { t } = useTranslation();
  const id = useId();
  const { errors } = form.formState;

  return INVOICE_FIELDS.map(({ name, wide }) => {
    const code = errors[name]?.message;
    const label = t(`invoices.detail.form.${name}`);
    const error = code ? t(`invoices.validation.${code}`) : undefined;
    if (name === 'date') {
      return (
        <Controller
          control={form.control}
          key={name}
          name={name}
          render={({ field: { onChange, ...field } }) => (
            <FormField className="gap-1" error={error} id={`${id}-${name}`} label={label}>
              <DateField
                {...field}
                className="h-9"
                data-proof-mask={maskDate ? '' : undefined}
                label={label}
                onValueChange={onChange}
              />
            </FormField>
          )}
        />
      );
    }
    return (
      <FormField
        className={wide ? 'gap-1 sm:col-span-2' : 'gap-1'}
        description={name === 'reference' && referenceHint ? referenceHint : undefined}
        error={error}
        id={`${id}-${name}`}
        key={name}
        label={label}
      >
        <Input className="h-9" maxLength={255} {...form.register(name)} />
      </FormField>
    );
  });
}
