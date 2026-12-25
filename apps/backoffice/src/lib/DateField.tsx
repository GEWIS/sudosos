import { DatePicker, type DatePickerProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface DateFieldProps extends Omit<DatePickerProps, 'labels' | 'locale'> {
  label: string;
}

export function DateField({ label, ...props }: DateFieldProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'datePicker' });
  return (
    <DatePicker
      {...props}
      labels={{
        placeholder: t(props.withTime ? 'dateTimePlaceholder' : 'datePlaceholder'),
        open: t('open', { field: label }),
        calendar: t('calendar'),
        previousYear: t('previousYear'),
        previousMonth: t('previousMonth'),
        nextMonth: t('nextMonth'),
        nextYear: t('nextYear'),
        time: t('time'),
      }}
      locale={i18n.language}
    />
  );
}
