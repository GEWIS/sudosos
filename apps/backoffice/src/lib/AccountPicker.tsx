import { useAccountLookup } from '@sudosos/api';
import { Combobox, type ComboboxStatus } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { userFullName } from './format.pure';

export interface AccountPickerProps {
  keyPrefix: string;
  label: string;
  value: number | undefined;
  onChange: (id: number | undefined) => void;
  onPickUser?: (user: { id: number; label: string }) => void;
  enabled: boolean;
  allowedTypes?: readonly string[];
  excludeIds?: readonly number[];
  includeClosed?: boolean;
  searchOnly?: boolean;
  selectedLabel?: string;
  placeholder?: string;
  id?: string;
  className?: string;
}

export function AccountPicker({
  keyPrefix,
  label,
  value,
  onChange,
  onPickUser,
  enabled,
  allowedTypes,
  excludeIds = [],
  includeClosed = false,
  searchOnly = false,
  selectedLabel,
  placeholder,
  id,
  className,
}: AccountPickerProps) {
  const { t } = useTranslation(undefined, { keyPrefix });
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    if (value !== undefined) {
      setText('');
      if (searchOnly) setSearch('');
    }
  }

  const asks = enabled && (!searchOnly || search.trim() !== '');
  const open = useAccountLookup(search, asks);
  const closed = useAccountLookup(search, asks && includeClosed, true);
  const queries = includeClosed ? [open, closed] : [open];
  const users = [
    ...(open.data?.records ?? []).filter((user) => !user.deleted),
    ...(includeClosed ? (closed.data?.records ?? []) : []),
  ];
  const eligible = users.filter(
    (user) =>
      (user.type === undefined || !allowedTypes || allowedTypes.includes(user.type)) &&
      !excludeIds.includes(user.id),
  );
  const options = eligible.map((user) => ({
    value: String(user.id),
    label: userFullName(user),
    description: user.deleted ? t('pickers.closed') : undefined,
  }));
  const selected = value !== undefined ? eligible.find((user) => user.id === value) : undefined;
  const derived =
    selected !== undefined ? userFullName(selected) : (selectedLabel ?? (value !== undefined ? `#${value}` : ''));
  const inputValue = text !== '' ? text : derived;

  let status: ComboboxStatus = 'ready';
  if (!asks) status = 'idle';
  else if (queries.some((query) => query.isError)) status = 'error';
  else if (queries.some((query) => query.isPending)) status = 'loading';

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
        const alreadyFound = options.some((option) => option.label === next);
        if (!searchOnly || !alreadyFound) setSearch(next);
      }}
      onRetry={() => {
        for (const query of queries) void query.refetch();
      }}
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
