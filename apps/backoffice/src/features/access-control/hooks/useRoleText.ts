import { useTranslation } from 'react-i18next';
import { isKnownAction, isKnownScope, type PermissionKey } from './permission-rows.pure';

export interface PermissionText {
  action: string;
  scope: string;
  resource: string;
  label: string;
}

export function usePermissionText(): (key: PermissionKey) => PermissionText {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (key) => {
    const action = isKnownAction(key.action) ? t(`actionNames.${key.action}`) : key.action;
    const scope = isKnownScope(key.relation) ? t(`scopes.${key.relation}`) : key.relation;
    return { action, scope, resource: key.entity, label: `${action} · ${scope} · ${key.entity}` };
  };
}

export function useJoinNames(): (names: readonly string[]) => string {
  const { i18n } = useTranslation();
  return (names) =>
    new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(names);
}
