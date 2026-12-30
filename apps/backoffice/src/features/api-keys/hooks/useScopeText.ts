import type { ApiKeyScopeResponse } from '@sudosos/api';
import { useTranslation } from 'react-i18next';
import { usePermissionActionName } from '../../../lib/usePermissionActionName';

export function useScopeText(): (scope: Pick<ApiKeyScopeResponse, 'entity' | 'action'>) => string {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const actionName = usePermissionActionName();
  return ({ entity, action }) => t('scopes.name', { action: actionName(action), entity });
}
