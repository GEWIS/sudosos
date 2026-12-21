import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type RoleChangeStatus =
  | { kind: 'permission-changed' }
  | { kind: 'assigned'; name: string }
  | { kind: 'person-removed'; name: string };

export interface ChangeStatusProps {
  status: RoleChangeStatus | null;
}

export function ChangeStatus({ status }: ChangeStatusProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });

  function message(current: RoleChangeStatus): string {
    switch (current.kind) {
      case 'permission-changed':
        return t('status.permissionChanged');
      case 'assigned':
        return t('status.assigned', { name: current.name });
      case 'person-removed':
        return t('status.personRemoved', { name: current.name });
    }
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
