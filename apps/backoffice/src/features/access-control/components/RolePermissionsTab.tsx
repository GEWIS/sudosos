import type { RoleWithPermissionsResponse } from '@sudosos/api';
import { Button, Card, CardContent, EmptyState, Skeleton } from '@sudosos/ui';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  groupPermissionRows,
  permissionRowId,
  permissionRows,
  type PermissionRow,
} from '../hooks/permission-rows.pure';
import { usePermissionText } from '../hooks/useRoleText';

export interface RolePermissionsTabProps {
  role: RoleWithPermissionsResponse;
  canAdd: boolean;
  canRemove: boolean;
  onAdd: () => void;
  onRemove: (permission: PermissionRow) => void;
}

const HEADER_CELL =
  'h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground';
const GROUP_CELL =
  'bg-muted/40 px-4 py-2 text-left text-xs font-semibold tracking-[0.02em] text-foreground';
const BODY_CELL = 'h-11 px-4 py-1 align-middle';

function PermissionsTableHead({ withRemove }: { withRemove: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (
    <thead className="border-b border-border">
      <tr>
        <th className={`${HEADER_CELL} w-1/4`} scope="col">
          {t('permissions.columns.action')}
        </th>
        <th className={`${HEADER_CELL} w-1/4`} scope="col">
          {t('permissions.columns.scope')}
        </th>
        <th className={HEADER_CELL} scope="col">
          {t('permissions.columns.fields')}
        </th>
        {withRemove ? (
          <th className={`${HEADER_CELL} w-24`} scope="col">
            <span className="sr-only">{t('actions.remove')}</span>
          </th>
        ) : null}
      </tr>
    </thead>
  );
}

export function RolePermissionsTab({
  role,
  canAdd,
  canRemove,
  onAdd,
  onRemove,
}: RolePermissionsTabProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const permissionText = usePermissionText();
  const groups = groupPermissionRows(permissionRows(role.permissions));
  const addButton = canAdd ? (
    <Button onClick={onAdd} size="sm" type="button" variant="outline">
      {t('actions.addPermission')}
    </Button>
  ) : null;

  return (
    <Card className="overflow-hidden" data-testid="role-permissions-card">
      <CardContent className="p-0">
        {groups.length === 0 ? (
          <div className="p-4">
            <EmptyState action={addButton} title={t('permissions.empty')} />
          </div>
        ) : (
          <table className="w-full text-sm">
            <PermissionsTableHead withRemove={canRemove} />
            {groups.map((group) => (
              <tbody className="divide-y divide-border" key={group.entity}>
                <tr>
                  <th className={GROUP_CELL} colSpan={canRemove ? 4 : 3} scope="rowgroup">
                    {group.entity}
                  </th>
                </tr>
                {group.rows.map((row) => {
                  const text = permissionText(row);
                  return (
                    <tr key={permissionRowId(row)}>
                      <td className={BODY_CELL}>{text.action}</td>
                      <td className={BODY_CELL}>{text.scope}</td>
                      <td className={`${BODY_CELL} text-muted-foreground`}>
                        {row.attributes.includes('*')
                          ? t('permissions.allFields')
                          : row.attributes.join(', ')}
                      </td>
                      {canRemove ? (
                        <td className={`${BODY_CELL} text-right`}>
                          <Button
                            aria-label={t('permissions.removeLabel', { permission: text.label })}
                            onClick={() => onRemove(row)}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <Trash2 aria-hidden="true" className="size-3.5 text-destructive" />
                            {t('actions.remove')}
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        )}
        {addButton && groups.length > 0 ? (
          <div className="border-t border-border px-4 py-3">{addButton}</div>
        ) : null}
      </CardContent>
    </Card>
  );
}

const SKELETON_GROUPS = [
  { key: 'first', rows: [0, 1, 2] },
  { key: 'second', rows: [0, 1] },
] as const;

export function RolePermissionsSkeleton() {
  return (
    <Card className="overflow-hidden" data-testid="role-permissions-card">
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <PermissionsTableHead withRemove={false} />
          {SKELETON_GROUPS.map((group) => (
            <tbody className="divide-y divide-border" key={group.key}>
              <tr>
                <td className={GROUP_CELL} colSpan={3}>
                  <Skeleton className="h-4 w-24" />
                </td>
              </tr>
              {group.rows.map((rowIndex) => (
                <tr key={rowIndex}>
                  <td className={BODY_CELL}>
                    <Skeleton className="h-5 w-16" />
                  </td>
                  <td className={BODY_CELL}>
                    <Skeleton className="h-5 w-24" />
                  </td>
                  <td className={BODY_CELL}>
                    <Skeleton className="h-5 w-20" />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </CardContent>
    </Card>
  );
}
