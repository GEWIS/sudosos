import { cn, Label } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField } from './DateField';
import { periodEdgeDay } from './period.pure';

export interface DateRangeFieldsProps {
  keyPrefix: string;
  since?: string;
  until?: string;
  className?: string;
  onChange: (patch: { since?: string } | { until?: string }) => void;
}

export function DateRangeFields({
  keyPrefix,
  since: sinceEdge,
  until: untilEdge,
  className,
  onChange,
}: DateRangeFieldsProps) {
  const { t } = useTranslation(undefined, { keyPrefix });
  const since = periodEdgeDay(sinceEdge);
  const until = periodEdgeDay(untilEdge);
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
        <DateField
          aria-describedby={reversed ? errorId : undefined}
          aria-invalid={reversed || undefined}
          className="min-w-0"
          id={fieldId}
          label={label}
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
