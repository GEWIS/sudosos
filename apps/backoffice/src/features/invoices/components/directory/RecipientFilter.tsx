import { useUser, useUsersList, type UserResponse } from '@sudosos/api';
import { Combobox, type ComboboxStatus } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { recipientName, recipientNumber } from '../../hooks/recipient.pure';

const MATCHES_PER_LIST = 10;

export interface RecipientFilterProps {
  toId: number | undefined;
  onChange: (toId: number | undefined) => void;
  className?: string;
}

export function RecipientFilter({ toId, onChange, className }: RecipientFilterProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.recipient' });
  const { t: tRoot } = useTranslation();
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(null);
  const [seenToId, setSeenToId] = useState(toId);

  if (seenToId !== toId) {
    setSeenToId(toId);
    if (toId !== undefined) setTyped(null);
  }

  const search = toId === undefined ? (typed ?? '').trim() : '';
  const list = { page: 1, pageSize: MATCHES_PER_LIST, search };
  const current = useUsersList(list, search !== '');
  const deleted = useUsersList({ ...list, deleted: true }, search !== '');
  const chosen = useUser(toId ?? 0, toId !== undefined);

  const found: UserResponse[] = [
    ...(current.data?.records ?? []),
    ...(deleted.data?.records ?? []),
  ];

  let chosenName = '';
  if (toId !== undefined) {
    if (picked?.id === toId) chosenName = picked.name;
    else chosenName = chosen.data ? recipientName(chosen.data) : `#${toId}`;
  }

  let status: ComboboxStatus = 'idle';
  if (search !== '') {
    if (current.data && deleted.data) status = 'ready';
    else status = current.isFetching || deleted.isFetching ? 'loading' : 'error';
  }

  return (
    <Combobox
      className={className}
      emptyText={t('noMatch')}
      errorText={t('searchError')}
      inputValue={typed ?? chosenName}
      label={t('label')}
      loadingText={t('searching')}
      onInputChange={setTyped}
      onRetry={() => {
        void current.refetch();
        void deleted.refetch();
      }}
      onValueChange={(value) => {
        const user = found.find((candidate) => String(candidate.id) === value);
        setPicked(user ? { id: user.id, name: recipientName(user) } : null);
        onChange(user?.id);
      }}
      options={found.map((user) => ({
        value: String(user.id),
        label: recipientName(user),
        description: [recipientNumber(user), user.deleted ? t('deleted') : '']
          .filter(Boolean)
          .join(' · '),
      }))}
      placeholder={t('placeholder')}
      retryLabel={tRoot('invoices.actions.retry')}
      status={status}
      value={toId === undefined ? null : String(toId)}
    />
  );
}
