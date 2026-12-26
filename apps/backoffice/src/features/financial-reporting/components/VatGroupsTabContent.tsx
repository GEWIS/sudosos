import type { VatGroupResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  CardHeader,
  CardTitle,
  Label,
  Switch,
  type ColumnDef,
} from '@sudosos/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { TableCard } from '../../../lib/TableCard';
import { formatRate, visibleVatGroups, type VatGroupErrorKey } from '../hooks/vat-groups.pure';

export interface VatGroupsTabContentProps {
  state: 'loading' | 'error' | 'loaded';
  groups: readonly VatGroupResponse[];
  showDeleted: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  restoringId?: number;
  restoreError?: VatGroupErrorKey;
  onShowDeletedChange: (showDeleted: boolean) => void;
  onCreate: () => void;
  onEdit: (group: VatGroupResponse) => void;
  onDelete: (group: VatGroupResponse) => void;
  onRestore: (group: VatGroupResponse) => void;
  onRetry: () => void;
}

export function VatGroupsTabContent({
  state,
  groups,
  showDeleted,
  canCreate,
  canUpdate,
  restoringId,
  restoreError,
  onShowDeletedChange,
  onCreate,
  onEdit,
  onDelete,
  onRestore,
  onRetry,
}: VatGroupsTabContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const id = useId();
  const rows = visibleVatGroups(groups, showDeleted);

  const columns: ColumnDef<VatGroupResponse>[] = [
    {
      id: 'name',
      header: t('vat.columns.name'),
      cell: ({ row }) => (
        <span className="block max-w-64 truncate font-medium" title={row.original.name}>
          {row.original.name}
        </span>
      ),
    },
    {
      id: 'rate',
      header: t('vat.columns.rate'),
      cell: ({ row }) => (
        <span className="tabular-nums">
          {t('vat.rate', { rate: formatRate(row.original.percentage, i18n.language) })}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('vat.columns.status'),
      cell: ({ row: { original: group } }) => {
        const status = group.deleted ? 'deleted' : group.hidden ? 'hidden' : 'active';
        return (
          <Badge
            variant={status === 'deleted' ? 'outline' : status === 'hidden' ? 'neutral' : 'success'}
          >
            {t(`vat.status.${status}`)}
          </Badge>
        );
      },
    },
    ...(canUpdate
      ? [
          {
            id: 'actions',
            header: () => <span className="sr-only">{t('vat.columns.actions')}</span>,
            cell: ({ row: { original: group } }) => (
              <div className="flex items-center justify-end gap-1">
                {group.deleted ? (
                  <Button
                    aria-label={t('vat.restoreGroup', { name: group.name })}
                    disabled={restoringId !== undefined}
                    onClick={() => onRestore(group)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t('vat.restore')}
                  </Button>
                ) : (
                  <>
                    <Button
                      aria-label={t('vat.editGroup', { name: group.name })}
                      onClick={() => onEdit(group)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {t('vat.edit')}
                    </Button>
                    <Button
                      aria-label={t('vat.deleteGroup', { name: group.name })}
                      onClick={() => onDelete(group)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5 text-destructive" />
                      {t('vat.delete')}
                    </Button>
                  </>
                )}
              </div>
            ),
          } satisfies ColumnDef<VatGroupResponse>,
        ]
      : []),
  ];

  return (
    <TableCard
      columnClassNames={{
        rate: 'w-24 whitespace-nowrap text-right',
        status: 'w-px whitespace-nowrap',
        actions: 'w-px whitespace-nowrap',
      }}
      columns={columns}
      data-testid="vat-groups-card"
      empty={{ title: t('vat.emptyTitle'), description: t('vat.emptyDescription') }}
      errorMessage={t('vat.loadError')}
      header={
        <>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
            <CardTitle>{t('vat.title')}</CardTitle>
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-2">
                <Switch
                  checked={showDeleted}
                  id={`${id}-deleted`}
                  onCheckedChange={onShowDeletedChange}
                />
                <Label className="font-normal" htmlFor={`${id}-deleted`}>
                  {t('vat.showDeleted')}
                </Label>
              </span>
              {canCreate ? (
                <Button onClick={onCreate} type="button">
                  <Plus aria-hidden="true" className="size-4" />
                  {t('vat.new')}
                </Button>
              ) : null}
            </div>
          </CardHeader>
          {restoreError ? (
            <div className="px-4 pb-4 sm:px-6">
              <Alert variant="destructive">{t(`vat.errors.${restoreError}`)}</Alert>
            </div>
          ) : null}
        </>
      }
      onRetry={onRetry}
      rows={rows}
      skeletonClassNames={{
        name: 'h-5 w-40',
        rate: 'h-5 w-10',
        status: 'h-6 w-28',
        actions: 'h-8 w-28',
      }}
      skeletonRows={3}
      state={state}
      tallRows
    />
  );
}
