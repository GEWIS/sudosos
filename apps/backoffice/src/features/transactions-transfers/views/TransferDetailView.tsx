import { useAuditLogEntries, useDeleteTransfer, useSession, useTransfer } from '@sudosos/api';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey } from '../../../layouts/breadcrumb.pure';
import { DeleteTransferDialog } from '../components/DeleteTransferDialog';
import { TransferDetailContent, type TransferDetailState } from '../components/TransferDetailContent';
import { isNotFoundResponse } from '../hooks/correction.pure';
import { parsePositiveId, userFullName } from '../../../lib/format.pure';
import { useHistoryNames } from '../hooks/useHistoryNames';
import { usePdfDownload } from '../hooks/usePdfDownload';

export function TransferDetailView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const { can } = useSession();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as Record<string, unknown>;
  const transferId = parsePositiveId(params.transferId);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const canListAudit = can('get', 'all', 'AuditLog', '*');
  const canDelete = can('delete', 'all', 'Transfer', '*');
  const transferQuery = useTransfer(transferId ?? 0, transferId !== null);
  const transfer = transferQuery.data;
  const auditQuery = useAuditLogEntries(
    'Transfer',
    transferId ?? 0,
    transferId !== null && canListAudit && transferQuery.isSuccess,
  );
  const auditEntries = auditQuery.data?.records ?? [];
  const history = useHistoryNames(auditEntries, {
    users: new Map(
      [transfer?.from, transfer?.to].flatMap((user) => (user ? [[user.id, userFullName(user)] as const] : [])),
    ),
    products: new Map(),
    pointsOfSale: new Map(),
  });
  const deleteTransfer = useDeleteTransfer();
  const pdf = usePdfDownload('transfer');

  let state: TransferDetailState = 'loading';
  if (transferId === null) state = 'notFound';
  else if (transferQuery.isError) {
    state = isNotFoundResponse(transferQuery.error) ? 'notFound' : 'failed';
  } else if (transferQuery.isSuccess) state = 'loaded';

  const currentCrumbKey =
    transferId !== null
      ? crumbKey({
          to: '/transactions-transfers/transfers/$transferId',
          params: { transferId: String(transferId) },
        })
      : undefined;
  const fallbackCrumb = {
    label: t('title'),
    to: '/transactions-transfers',
    search: { tab: 'transfers' },
  };
  const trail = useBackofficeBreadcrumbTrail(fallbackCrumb, currentCrumbKey);
  const breadcrumb = (
    <BackofficeBreadcrumb
      current={state === 'loaded' ? t('transferDetail.heading', { id: transferId }) : undefined}
      currentKey={currentCrumbKey}
      fallback={fallbackCrumb}
      isLoading={state === 'loading'}
      proofMask
    />
  );

  return (
    <>
      <TransferDetailContent
        auditEntries={auditEntries}
        breadcrumb={breadcrumb}
        auditState={auditQuery.isError ? 'error' : auditQuery.isSuccess && !history.isLoading ? 'loaded' : 'loading'}
        canDelete={canDelete}
        canDownloadPdf
        canListAudit={canListAudit}
        historyNames={history.names}
        onDownloadPdf={() => {
          if (transferId !== null) void pdf.download(transferId);
        }}
        onOpenDelete={() => setDeleteOpen(true)}
        onRetry={() => void transferQuery.refetch()}
        onRetryAudit={() => void auditQuery.refetch()}
        pdfFailed={pdf.failed}
        pdfPending={pdf.pending}
        state={state}
        trail={trail}
        transfer={transfer}
      />
      {deleteOpen && transfer ? (
        <DeleteTransferDialog
          onClose={() => setDeleteOpen(false)}
          onConfirm={async () => {
            const affectedUserIds = [transfer.from?.id, transfer.to?.id].filter((id): id is number => id !== undefined);
            await deleteTransfer.mutateAsync({
              id: transfer.id,
              affectedUserIds,
            });
            setDeleteOpen(false);
            void navigate({
              to: '/transactions-transfers',
              search: { tab: 'transfers' },
            });
          }}
          transfer={transfer}
        />
      ) : null}
    </>
  );
}
