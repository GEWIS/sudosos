import { cn, DatePicker, Label } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

export interface DateRangeFieldsProps {
  since?: string;
  until?: string;
  className?: string;
  onChange: (patch: { since?: string } | { until?: string }) => void;
}

export function DateRangeFields({ since, until, className, onChange }: DateRangeFieldsProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers.filters' });
  const id = useId();
  const errorId = `${id}-error`;
  const reversed = since !== undefined && until !== undefined && since > until;

  function dateField(name: 'since' | 'until', value: string | undefined) {
    const fieldId = `${id}-${name}`;
    const label = t(name);
    return (
      <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
        <Label className="whitespace-nowrap" htmlFor={fieldId}>
          {label}
        </Label>
        <DatePicker
          aria-describedby={reversed ? errorId : undefined}
          aria-invalid={reversed || undefined}
          className="min-w-0"
          id={fieldId}
          labels={{
            placeholder: t('datePicker.placeholder'),
            open: t('datePicker.open', { field: label }),
            calendar: t('datePicker.calendar'),
            previousYear: t('datePicker.previousYear'),
            previousMonth: t('datePicker.previousMonth'),
            nextMonth: t('datePicker.nextMonth'),
            nextYear: t('datePicker.nextYear'),
            time: t('datePicker.time'),
          }}
          locale={i18n.language}
          onValueChange={(next) => onChange({ [name]: next || undefined })}
          value={value ?? ''}
        />
      </div>
    );
  }

  return (
    <>
      {dateField('since', since)}
      {dateField('until', until)}
      {reversed ? (
        <p className="order-last col-span-full basis-full text-sm text-destructive" id={errorId} role="alert">
          {t('periodReversed')}
        </p>
      ) : null}
    </>
  );
}
