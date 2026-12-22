import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type RoleChangeStatus =
  | { kind: 'permission-changed' }
  | { kind: 'assigned'; name: string; usedByCashiers: boolean }
  | { kind: 'person-removed'; name: string; usedByCashiers: boolean };

export interface ChangeStatusProps {
  status: RoleChangeStatus | null;
}

export function ChangeStatus({ status }: ChangeStatusProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });

  function message(current: RoleChangeStatus): string {
    if (current.kind === 'permission-changed') return t('status.permissionChanged');
    const { name, usedByCashiers } = current;
    const timing =
      current.kind === 'assigned'
        ? t('status.assigned', { name })
        : t('status.personRemoved', { name });
    return usedByCashiers ? `${timing} ${t('status.tillAccess')}` : timing;
  }

  return (
    <div
      className={
        status
          ? 'flex gap-3 rounded-xl border border-success/30 bg-success-bg p-4 text-sm text-foreground'
          : 'sr-only'
      }
      data-testid="role-change-status"
      role="status"
    >
      {status ? (
        <>
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          <p>{message(status)}</p>
        </>
      ) : null}
    </div>
  );
}
