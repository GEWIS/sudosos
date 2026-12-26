import type { RoleWithPermissionsResponse } from '@sudosos/api';
import { Button, Card, CardContent, cn, EmptyState, Skeleton } from '@sudosos/ui';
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

type Edge = 'first' | 'middle' | 'last';

const HEADER_CELL =
  'h-9 whitespace-nowrap text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground';
const GROUP_CELL =
  'whitespace-nowrap bg-muted/40 px-6 py-2 text-left text-xs font-semibold tracking-[0.02em] text-foreground';

function horizontalPadding(edge: Edge): string {
  if (edge === 'first') return 'pl-6 pr-4';
  if (edge === 'last') return 'pr-6 pl-4';
  return 'px-4';
}

function headerClass(edge: Edge): string {
  return cn(HEADER_CELL, horizontalPadding(edge));
}

function bodyClass(tall: boolean, edge: Edge): string {
  return cn(
    tall ? 'h-14' : 'h-11',
    horizontalPadding(edge),
    'whitespace-nowrap py-1 align-middle',
  );
}

function PermissionsTableHead({ withRemove }: { withRemove: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (
    <thead className="border-b border-border">
      <tr>
        <th className={cn(headerClass('first'), 'w-1/4')} scope="col">
          {t('permissions.columns.action')}
        </th>
        <th className={cn(headerClass('middle'), 'w-1/4')} scope="col">
          {t('permissions.columns.scope')}
        </th>
        <th className={headerClass(withRemove ? 'middle' : 'last')} scope="col">
          {t('permissions.columns.fields')}
        </th>
        {withRemove ? (
          <th className={cn(headerClass('last'), 'w-24')} scope="col">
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
          <div className="overflow-x-auto">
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
                        <td className={bodyClass(canRemove, 'first')}>{text.action}</td>
                        <td className={bodyClass(canRemove, 'middle')}>{text.scope}</td>
                        <td
                          className={cn(
                            bodyClass(canRemove, canRemove ? 'middle' : 'last'),
                            'min-w-40 whitespace-normal text-muted-foreground',
                          )}
                        >
                          {row.attributes.includes('*')
                            ? t('permissions.allFields')
                            : row.attributes.join(', ')}
                        </td>
                        {canRemove ? (
                          <td
                            className={cn(bodyClass(true, 'last'), 'text-right')}
                          >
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
          </div>
        )}
        {addButton && groups.length > 0 ? (
          <div className="border-t border-border px-6 py-3">{addButton}</div>
        ) : null}
      </CardContent>
    </Card>
  );
}

const SKELETON_GROUPS = [
  { key: 'first', rows: [0, 1, 2] },
  { key: 'second', rows: [0, 1] },
] as const;

export function RolePermissionsSkeleton({ withRemove = true }: { withRemove?: boolean }) {
  return (
    <Card className="overflow-hidden" data-testid="role-permissions-card">
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <PermissionsTableHead withRemove={withRemove} />
          {SKELETON_GROUPS.map((group) => (
            <tbody className="divide-y divide-border" key={group.key}>
              <tr>
                <td className={GROUP_CELL} colSpan={withRemove ? 4 : 3}>
                  <Skeleton className="h-4 w-24" />
                </td>
              </tr>
              {group.rows.map((rowIndex) => (
                <tr key={rowIndex}>
                  <td className={bodyClass(withRemove, 'first')}>
                    <Skeleton className="h-5 w-16" />
                  </td>
                  <td className={bodyClass(withRemove, 'middle')}>
                    <Skeleton className="h-5 w-24" />
                  </td>
                  <td className={bodyClass(withRemove, withRemove ? 'middle' : 'last')}>
                    <Skeleton className="h-5 w-20" />
                  </td>
                  {withRemove ? (
                    <td className={cn(bodyClass(true, 'last'), 'text-right')}>
                      <Skeleton className="ml-auto h-8 w-20" />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </CardContent>
    </Card>
  );
}
