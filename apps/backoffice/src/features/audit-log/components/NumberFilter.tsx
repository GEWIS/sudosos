import { Input, Label } from '@sudosos/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface NumberFilterProps {
  value: string | undefined;
  disabled: boolean;
  onCommit: (id: string | undefined) => void;
}

export function NumberFilter({ value = '', disabled, onCommit }: NumberFilterProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const id = useId();
  const [draft, setDraft] = useState({ text: value, source: value });
  if (draft.source !== value) setDraft({ text: value, source: value });

  function commit() {
    const next = draft.text.trim();
    if (next !== value) onCommit(next === '' ? undefined : next);
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{t('filters.number')}</Label>
      <Input
        autoComplete="off"
        disabled={disabled}
        id={id}
        maxLength={64}
        onBlur={commit}
        onChange={(event) => setDraft({ text: event.target.value, source: value })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
        }}
        placeholder={t(disabled ? 'filters.numberNeedsKind' : 'filters.numberPlaceholder')}
        value={disabled ? '' : draft.text}
      />
    </div>
  );
}
