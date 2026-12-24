import { DatePicker, type DatePickerProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export type DateFieldProps = Omit<DatePickerProps, 'labels' | 'locale'>;

export function DateField(props: DateFieldProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.datePicker' });
  return (
    <DatePicker
      {...props}
      labels={{
        placeholder: t(props.withTime ? 'dateTimePlaceholder' : 'datePlaceholder'),
        open: t('open'),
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
