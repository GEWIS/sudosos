import { useUser, useUsersList, type UserResponse } from '@sudosos/api';
import { Combobox, type ComboboxStatus } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatUserName } from '../hooks/payment-requests.pure';

const MATCHES_LIMIT = 15;

export interface UserFilterProps {
  label: string;
  placeholder: string;
  userId: number | undefined;
  onChange: (userId: number | undefined) => void;
}

export function UserFilter({ label, placeholder, userId, onChange }: UserFilterProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const [typed, setTyped] = useState<string | null>(null);
  const [seenId, setSeenId] = useState(userId);

  if (seenId !== userId) {
    setSeenId(userId);
    if (userId !== undefined) setTyped(null);
  }

  const search = userId === undefined ? (typed ?? '').trim() : '';
  const list = useUsersList({ page: 1, pageSize: MATCHES_LIMIT, search }, search !== '');
  const chosen = useUser(userId ?? 0, userId !== undefined);
  const found: UserResponse[] = list.data?.records ?? [];

  let chosenName = '';
  if (userId !== undefined) {
    chosenName = chosen.data ? formatUserName(chosen.data) : `#${userId}`;
  }

  let status: ComboboxStatus = 'idle';
  if (search !== '') {
    if (list.data) status = 'ready';
    else status = list.isFetching ? 'loading' : 'error';
  }

  return (
    <Combobox
      emptyText={t('filters.noMatch')}
      errorText={t('filters.searchError')}
      inputValue={typed ?? chosenName}
      label={label}
      loadingText={t('filters.searching')}
      onInputChange={setTyped}
      onRetry={() => void list.refetch()}
      onValueChange={(value) => onChange(value === null ? undefined : Number(value))}
      options={found.map((user) => ({
        value: String(user.id),
        label: formatUserName(user),
        description: user.active ? undefined : t('table.inactive'),
      }))}
      placeholder={placeholder}
      retryLabel={t('actions.retry')}
      status={status}
      value={userId === undefined ? null : String(userId)}
    />
  );
}
