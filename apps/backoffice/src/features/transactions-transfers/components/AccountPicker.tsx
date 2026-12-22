import { useAccountLookup } from '@sudosos/api';
import { Combobox } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { userFullName } from '../hooks/format.pure';

export interface AccountPickerProps {
  label: string;
  value: number | undefined;
  onChange: (id: number | undefined) => void;
  onPickUser?: (user: { id: number; label: string }) => void;
  enabled: boolean;
  allowedTypes: readonly string[];
  excludeIds?: readonly number[];
  selectedLabel?: string;
  placeholder?: string;
  id?: string;
  className?: string;
}

export function AccountPicker({
  label,
  value,
  onChange,
  onPickUser,
  enabled,
  allowedTypes,
  excludeIds = [],
  selectedLabel,
  placeholder,
  id,
  className,
}: AccountPickerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const query = useAccountLookup(search, enabled);
  const users = query.data?.records ?? [];
  const eligible = users.filter(
    (user) =>
      !user.deleted && (user.type === undefined || allowedTypes.includes(user.type)) && !excludeIds.includes(user.id),
  );
  const options = eligible.map((user) => ({
    value: String(user.id),
    label: userFullName(user),
  }));
  const selected = value !== undefined ? eligible.find((user) => user.id === value) : undefined;
  const derived =
    selected !== undefined ? userFullName(selected) : (selectedLabel ?? (value !== undefined ? `#${value}` : ''));
  const inputValue = text !== '' ? text : derived;
  const status = !enabled ? 'idle' : query.isError ? 'error' : query.isPending ? 'loading' : 'ready';

  return (
    <Combobox
      className={className}
      emptyText={t('pickers.empty')}
      errorText={t('pickers.error')}
      id={id}
      inputValue={inputValue}
      label={label}
      loadingText={t('pickers.loading')}
      onInputChange={(next) => {
        setText(next);
        setSearch(next);
      }}
      onRetry={() => void query.refetch()}
      onValueChange={(next) => {
        if (next === null) {
          setText('');
          onChange(undefined);
          return;
        }
        const userId = Number.parseInt(next, 10);
        const option = options.find((candidate) => candidate.value === next);
        if (option) onPickUser?.({ id: userId, label: option.label });
        onChange(userId);
      }}
      options={options}
      placeholder={placeholder ?? t('pickers.placeholder')}
      retryLabel={t('actions.retry')}
      status={status}
      value={value !== undefined ? String(value) : null}
    />
  );
}
