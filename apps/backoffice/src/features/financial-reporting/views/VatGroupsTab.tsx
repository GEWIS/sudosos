import { useUpdateVatGroup, useVatGroups, type VatGroupResponse } from '@sudosos/api';
import { useState } from 'react';
import { DeleteVatGroupDialog } from '../components/DeleteVatGroupDialog';
import { VatGroupDialog } from '../components/VatGroupDialog';
import { VatGroupsTabContent } from '../components/VatGroupsTabContent';
import { vatGroupErrorKey } from '../hooks/vat-groups.pure';

export interface VatGroupsTabProps {
  canCreate: boolean;
  canUpdate: boolean;
  canReadProducts: boolean;
  showDeleted: boolean;
  onShowDeletedChange: (showDeleted: boolean) => void;
}

type OpenDialog =
  | { kind: 'create' }
  | { kind: 'edit'; group: VatGroupResponse }
  | { kind: 'delete'; group: VatGroupResponse };

export function VatGroupsTab({
  canCreate,
  canUpdate,
  canReadProducts,
  showDeleted,
  onShowDeletedChange,
}: VatGroupsTabProps) {
  const groups = useVatGroups();
  const restore = useUpdateVatGroup();
  const [dialog, setDialog] = useState<OpenDialog>();
  const close = () => setDialog(undefined);

  return (
    <>
      <VatGroupsTabContent
        canCreate={canCreate}
        canUpdate={canUpdate}
        groups={groups.data ?? []}
        onCreate={() => setDialog({ kind: 'create' })}
        onDelete={(group) => setDialog({ kind: 'delete', group })}
        onEdit={(group) => setDialog({ kind: 'edit', group })}
        onRestore={({ id }) => restore.mutate({ id, patch: { deleted: false } })}
        onRetry={() => void groups.refetch()}
        onShowDeletedChange={onShowDeletedChange}
        restoreError={restore.isError ? vatGroupErrorKey(restore.error) : undefined}
        restoringId={restore.isPending ? restore.variables.id : undefined}
        showDeleted={showDeleted}
        state={groups.isError ? 'error' : groups.data ? 'loaded' : 'loading'}
      />
      {dialog?.kind === 'delete' ? (
        <DeleteVatGroupDialog
          canReadProducts={canReadProducts}
          group={dialog.group}
          onClose={close}
        />
      ) : dialog ? (
        <VatGroupDialog group={dialog.kind === 'edit' ? dialog.group : undefined} onClose={close} />
      ) : null}
    </>
  );
}
