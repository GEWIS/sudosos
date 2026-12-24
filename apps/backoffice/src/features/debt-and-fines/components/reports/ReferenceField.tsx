import { FormField, Input } from '@sudosos/ui';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { ReferenceFormValues } from '../../hooks/report-form.pure';

export interface ReferenceFieldProps {
  id: string;
  form: UseFormReturn<ReferenceFormValues>;
}

export function ReferenceField({ id, form }: ReferenceFieldProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.reports.reference' });
  const problem = form.formState.errors.reference?.message;
  return (
    <FormField error={problem ? t(`problems.${problem}`) : undefined} id={id} label={t('label')}>
      <Input autoComplete="off" {...form.register('reference')} />
    </FormField>
  );
}
