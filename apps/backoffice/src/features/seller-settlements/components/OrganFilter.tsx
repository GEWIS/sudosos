import { useUser, useUsersList, type SessionOrgan, type UserResponse } from '@sudosos/api';
import {
  Combobox,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ComboboxStatus,
} from '@sudosos/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatOrganName } from '../hooks/seller-settlements.pure';

const MATCHES_LIMIT = 15;

export interface OrganFilterProps {
  label: string;
  placeholder: string;
  organId: number | undefined;
  onChange: (organId: number | undefined) => void;
  scopedOrgans?: readonly SessionOrgan[];
  className?: string;
}

export function OrganFilter({
  label,
  placeholder,
  organId,
  onChange,
  scopedOrgans,
  className,
}: OrganFilterProps) {
  const id = useId();
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(null);
  const [seenId, setSeenId] = useState(organId);

  if (seenId !== organId) {
    setSeenId(organId);
    if (organId !== undefined) setTyped(null);
  }

  const isScoped = scopedOrgans !== undefined;
  const search = !isScoped && organId === undefined ? (typed ?? '').trim() : '';
  const list = useUsersList(
    { page: 1, pageSize: MATCHES_LIMIT, search, type: 'ORGAN', deleted: false },
    !isScoped && search !== '',
  );
  const chosen = useUser(organId ?? 0, !isScoped && organId !== undefined);

  if (isScoped) {
    const activeValue = organId !== undefined ? String(organId) : String(scopedOrgans[0]?.id ?? '');
    return (
      <div className={className ? `grid gap-1.5 ${className}` : 'grid gap-1.5'}>
        <Label htmlFor={id}>{label}</Label>
        <Select
          onValueChange={(value) => {
            const parsed = Number(value);
            if (Number.isInteger(parsed) && parsed > 0) onChange(parsed);
          }}
          value={activeValue}
        >
          <SelectTrigger id={id}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {scopedOrgans.map((organ) => (
              <SelectItem key={organ.id} value={String(organ.id)}>
                {formatOrganName(organ)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  const found: UserResponse[] = list.data?.records ?? [];

  let chosenName = '';
  if (organId !== undefined) {
    if (picked?.id === organId) chosenName = picked.name;
    else chosenName = chosen.data ? formatOrganName(chosen.data) : `#${organId}`;
  }

  let status: ComboboxStatus = 'idle';
  if (search !== '') {
    if (list.data) status = 'ready';
    else status = list.isFetching ? 'loading' : 'error';
  }

  return (
    <Combobox
      className={className}
      emptyText={t('filters.noMatch')}
      errorText={t('filters.searchError')}
      inputValue={typed ?? chosenName}
      label={label}
      loadingText={t('filters.searching')}
      onInputChange={setTyped}
      onRetry={() => void list.refetch()}
      onValueChange={(value) => {
        const user = found.find((candidate) => String(candidate.id) === value);
        setPicked(user ? { id: user.id, name: formatOrganName(user) } : null);
        onChange(user?.id);
      }}
      options={found.map((user) => ({
        value: String(user.id),
        label: formatOrganName(user),
        description: user.active ? undefined : t('create.inactiveBadge'),
      }))}
      placeholder={placeholder}
      retryLabel={t('actions.retry')}
      status={status}
      value={organId === undefined ? null : String(organId)}
    />
  );
}
