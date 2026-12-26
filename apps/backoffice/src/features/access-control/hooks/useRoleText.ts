import { useTranslation } from 'react-i18next';
import { usePermissionActionName } from '../../../lib/usePermissionActionName';
import { isKnownScope, type PermissionKey } from './permission-rows.pure';
import type { SelfLockout } from './self-lockout.pure';

export interface PermissionText {
  action: string;
  scope: string;
  resource: string;
  label: string;
}

export function usePermissionText(): (key: PermissionKey) => PermissionText {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const actionName = usePermissionActionName();
  return (key) => {
    const action = actionName(key.action);
    const scope = isKnownScope(key.relation) ? t(`scopes.${key.relation}`) : key.relation;
    return { action, scope, resource: key.entity, label: `${action} · ${scope} · ${key.entity}` };
  };
}

export function useSelfLockoutText(): (lockout: SelfLockout, roleName: string) => string {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const permissionText = usePermissionText();
  return ({ what }, roleName) => {
    const [onlyLost] = what;
    const subject =
      what.length === 1 && onlyLost
        ? permissionText(onlyLost).label
        : t('selfLockout.whatMany', { count: what.length, role: roleName });
    return t('selfLockout.body', { what: subject });
  };
}

export function useJoinNames(): (names: readonly string[]) => string {
  const { i18n } = useTranslation();
  return (names) =>
    new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(names);
}
