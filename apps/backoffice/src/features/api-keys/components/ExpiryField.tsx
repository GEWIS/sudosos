import {
  FormField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField } from '../../../lib/DateField';
import {
  chooseExpiry,
  EXPIRY_CHOICES,
  expiryDay,
  formatDay,
  type ExpiryChoice,
  type ExpiryValue,
} from '../hooks/expiry.pure';

export interface ExpiryFieldProps {
  value: ExpiryValue;
  today: string;
  error?: string;
  disabled: boolean;
  onChange: (value: ExpiryValue) => void;
}

export function ExpiryField({ value, today, error, disabled, onChange }: ExpiryFieldProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const id = useId();
  const day = expiryDay(value, today);
  const date = day === null ? '' : formatDay(day, i18n.language);

  function description() {
    if (day === null) return t('expiry.forever');
    return date === '' ? t('expiry.pickDay') : t('expiry.until', { date });
  }

  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Select
        disabled={disabled}
        onValueChange={(choice) => onChange(chooseExpiry(value, choice as ExpiryChoice, today))}
        value={value.choice}
      >
        <FormField description={description()} id={`${id}-choice`} label={t('expiry.label')}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
        </FormField>
        <SelectContent>
          {EXPIRY_CHOICES.map((choice) => (
            <SelectItem key={choice} value={choice}>
              {t(`expiry.choices.${choice}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value.choice === 'date' ? (
        <FormField error={error} id={`${id}-date`} label={t('expiry.date')}>
          <DateField
            disabled={disabled}
            label={t('expiry.date')}
            onValueChange={(next) => onChange({ choice: 'date', date: next })}
            value={value.date}
          />
        </FormField>
      ) : null}
    </div>
  );
}
