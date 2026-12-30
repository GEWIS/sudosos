import type { ApiKeyScopeResponse } from '@sudosos/api';
import { useTranslation } from 'react-i18next';
import { usePermissionActionName } from '../../../lib/usePermissionActionName';
import { groupByEntity } from '../hooks/scopes.pure';

export function ScopeList({ scopes }: { scopes: readonly ApiKeyScopeResponse[] }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const actionName = usePermissionActionName();
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{t('scopes.label')}</h3>
      <dl className="rounded-lg border border-border text-sm">
        {groupByEntity(scopes).map(({ entity, choices }) => (
          <div
            className="grid gap-x-4 gap-y-1 border-b border-border p-3 last:border-b-0 sm:grid-cols-[13rem_1fr]"
            key={entity}
          >
            <dt className="font-medium wrap-anywhere">{entity}</dt>
            <dd>
              {choices.map(({ action }) => actionName(action)).join(', ')}
              {choices.some(({ attributes }) => attributes.includes('email')) ? (
                <span className="block text-xs text-muted-foreground">
                  {t('scopes.attributes.email')}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
