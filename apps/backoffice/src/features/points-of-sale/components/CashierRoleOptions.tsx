import type { RoleResponse } from '@sudosos/api';
import { Checkbox, Skeleton } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { PosListState } from '../hooks/pos.pure';

export interface CashierRoleOptionsProps {
  state: PosListState;
  roles: readonly RoleResponse[];
  selectedIds: readonly number[];
  disabled?: boolean;
  onToggle: (roleId: number) => void;
}

export function CashierRoleOptions({
  state,
  roles,
  selectedIds,
  disabled = false,
  onToggle,
}: CashierRoleOptionsProps) {
  const { t } = useTranslation();
  const id = useId();

  if (state === 'loading') {
    return (
      <div aria-busy="true" className="flex items-center gap-3 py-1.5">
        <Skeleton className="size-5" />
        <Skeleton className="h-5 w-32" />
      </div>
    );
  }
  if (state === 'error') {
    return (
      <p className="text-xs text-muted-foreground" role="alert">
        {t('points-of-sale.roles.loadError')}
      </p>
    );
  }
  if (roles.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">{t('points-of-sale.roles.noneAvailable')}</p>
    );
  }

  return (
    <ul className="-mx-2 max-h-44 overflow-y-auto overscroll-contain">
      {roles.map((role) => (
        <li key={role.id}>
          <label
            className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm text-foreground transition-colors duration-100 hover:bg-muted/45 active:bg-muted/75 motion-reduce:transition-none"
            htmlFor={`${id}-${role.id}`}
          >
            <Checkbox
              checked={selectedIds.includes(role.id)}
              disabled={disabled}
              id={`${id}-${role.id}`}
              onCheckedChange={() => onToggle(role.id)}
            />
            <span className="min-w-0 truncate">{role.name}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
