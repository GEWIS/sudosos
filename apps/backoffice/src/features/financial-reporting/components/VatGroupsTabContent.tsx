import type { VatGroupResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  Label,
  Skeleton,
  Switch,
  type ColumnDef,
} from '@sudosos/ui';
import { Plus } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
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

const SKELETON_GROUPS = [1, 2, 3].map(
  (id): VatGroupResponse => ({ id: -id, name: '', percentage: 0, hidden: false, deleted: false }),
);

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
  const loading = state === 'loading';
  const rows = loading ? SKELETON_GROUPS : visibleVatGroups(groups, showDeleted);

  const columns: ColumnDef<VatGroupResponse>[] = [
    {
      id: 'name',
      header: t('vat.columns.name'),
      cell: ({ row }) =>
        loading ? (
          <Skeleton className="h-5 w-40" />
        ) : (
          <span className="font-medium break-words">{row.original.name}</span>
        ),
    },
    {
      id: 'rate',
      header: () => <span className="block text-right">{t('vat.columns.rate')}</span>,
      cell: ({ row }) => (
        <span className="flex justify-end tabular-nums">
          {loading ? (
            <Skeleton className="h-5 w-10" />
          ) : (
            t('vat.rate', { rate: formatRate(row.original.percentage, i18n.language) })
          )}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('vat.columns.status'),
      cell: ({ row: { original: group } }) => {
        if (loading) return <Skeleton className="h-6 w-28" />;
        const status = group.deleted ? 'deleted' : group.hidden ? 'hidden' : 'active';
        return (
          <Badge variant={status === 'deleted' ? 'outline' : status === 'hidden' ? 'neutral' : 'success'}>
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
              <div className="flex min-h-9 items-center justify-end gap-1">
                {loading ? null : group.deleted ? (
                  <Button
                    aria-label={t('vat.restoreGroup', { name: group.name })}
                    disabled={restoringId !== undefined}
                    onClick={() => onRestore(group)}
                    size="sm"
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
                      variant="outline"
                    >
                      {t('vat.edit')}
                    </Button>
                    <Button
                      aria-label={t('vat.deleteGroup', { name: group.name })}
                      className="text-destructive hover:text-destructive"
                      onClick={() => onDelete(group)}
                      size="sm"
                      variant="ghost"
                    >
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
    <Card className="overflow-hidden" data-testid="vat-groups-card">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <CardTitle>{t('vat.title')}</CardTitle>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-2">
            <Switch checked={showDeleted} id={`${id}-deleted`} onCheckedChange={onShowDeletedChange} />
            <Label className="font-normal" htmlFor={`${id}-deleted`}>
              {t('vat.showDeleted')}
            </Label>
          </span>
          {canCreate ? (
            <Button onClick={onCreate}>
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
      {state === 'error' ? (
        <div className="px-4 pb-6 sm:px-6">
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center gap-3">
              <span>{t('vat.loadError')}</span>
              <Button onClick={onRetry} size="sm" variant="outline">
                {t('actions.retry')}
              </Button>
            </div>
          </Alert>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState description={t('vat.emptyDescription')} title={t('vat.emptyTitle')} />
      ) : (
        <div aria-busy={loading || undefined}>
          <DataTable
            className="rounded-none border-x-0 border-b-0"
            columnClassNames={{ name: 'sm:pl-6', rate: 'w-24', status: 'w-px whitespace-nowrap', actions: 'w-px whitespace-nowrap sm:pr-6' }}
            columns={columns}
            data={rows}
            dense
          />
        </div>
      )}
    </Card>
  );
}
