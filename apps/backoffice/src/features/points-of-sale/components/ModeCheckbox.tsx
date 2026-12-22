import { Checkbox, Label } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

export interface ModeCheckboxProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function ModeCheckbox({ checked, disabled = false, onChange }: ModeCheckboxProps) {
  const { t } = useTranslation();
  const id = useId();

  return (
    <div className="flex items-start gap-3">
      <Checkbox
        aria-describedby={`${id}-hint`}
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <div className="space-y-0.5">
        <Label
          className={disabled ? 'block leading-5' : 'block cursor-pointer leading-5'}
          htmlFor={id}>
          {t('points-of-sale.mode.checkbox')}
        </Label>
        <p className="text-xs text-muted-foreground" id={`${id}-hint`}>
          {checked
            ? t('points-of-sale.mode.selfServiceHint')
            : t('points-of-sale.mode.cashierHint')}
        </p>
      </div>
    </div>
  );
}
