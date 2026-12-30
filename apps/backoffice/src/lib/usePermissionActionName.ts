import { useTranslation } from 'react-i18next';
import { isKnownAction } from './permission-actions.pure';

export function usePermissionActionName(): (action: string) => string {
  const { t } = useTranslation(undefined, { keyPrefix: 'permissionActions' });
  return (action) => (isKnownAction(action) ? t(action) : action);
}
