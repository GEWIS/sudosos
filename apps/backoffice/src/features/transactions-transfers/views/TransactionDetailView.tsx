import {
  ApiError,
  canOpenUsers,
  useAuditLogEntries,
  useDeleteTransaction,
  usePointOfSaleRevision,
  useSellerPayoutWarnings,
  useSession,
  useTransaction,
  useTransactionInvoices,
  useUpdateTransaction,
} from '@sudosos/api';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey } from '../../../layouts/breadcrumb.pure';
import { CorrectionDialog } from '../components/CorrectionDialog';
import { DeleteTransactionDialog } from '../components/DeleteTransactionDialog';
import {
  TransactionDetailContent,
  type PosRevisionState,
  type TransactionDetailState,
} from '../components/TransactionDetailContent';
import { isNotFoundResponse, transactionSellerIds } from '../hooks/correction.pure';
import { parsePositiveId, userFullName } from '../../../lib/format.pure';
import type { SellerPayoutWarningGroup } from '../components/SellerPayoutWarnings';
import { productKey } from '../hooks/history.pure';
import { useHistoryNames } from '../hooks/useHistoryNames';
import { usePdfDownload } from '../hooks/usePdfDownload';

function posState(error: unknown): PosRevisionState {
  if (error instanceof ApiError && error.status === 404) return 'notFound';
  return 'failed';
}

export function TransactionDetailView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const session = useSession();
  const { can } = session;
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as Record<string, unknown>;
  const transactionId = parsePositiveId(params.transactionId);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const canUpdate = can('update', 'all', 'Transaction', '*');
  const canDelete = can('delete', 'all', 'Transaction', '*');
  const canListPointsOfSale = can('get', 'all', 'PointOfSale', '*');
  const canListInvoices = can('get', 'all', 'Invoice', '*');
  const canListAudit = can('get', 'all', 'AuditLog', '*');
  const canCheckSellerPayouts = can('get', 'all', 'SellerPayout', '*');

  const transactionQuery = useTransaction(transactionId ?? 0, transactionId !== null);
  const transaction = transactionQuery.data;
  const invoicesQuery = useTransactionInvoices(
    transactionId ?? 0,
    transactionId !== null && canListInvoices && transactionQuery.isSuccess,
  );
  const posRevisionQuery = usePointOfSaleRevision(
    transaction?.pointOfSale.id ?? 0,
    transaction?.pointOfSale.revision ?? 0,
    transaction !== undefined && canUpdate && canListPointsOfSale && !transaction.paidByTerminal,
  );
  const auditQuery = useAuditLogEntries(
    'Transaction',
    transactionId ?? 0,
    transactionId !== null && canListAudit && transactionQuery.isSuccess,
  );
  const auditEntries = auditQuery.data?.records ?? [];
  const history = useHistoryNames(auditEntries, {
    users: new Map(
      transaction
        ? [transaction.from, transaction.createdBy, ...transaction.subTransactions.map((sub) => sub.to)].flatMap(
            (user) => (user ? [[user.id, userFullName(user)] as const] : []),
          )
        : [],
    ),
    products: new Map(
      transaction?.subTransactions.flatMap((sub) =>
        sub.subTransactionRows.map((row) => [productKey(row.product), row.product.name] as const),
      ),
    ),
    pointsOfSale: new Map(transaction ? [[transaction.pointOfSale.id, transaction.pointOfSale.name]] : []),
  });
  const sellerIds = transaction ? transactionSellerIds(transaction) : [];
  const payoutWarnings = useSellerPayoutWarnings(
    sellerIds,
    transaction?.createdAt,
    canCheckSellerPayouts && transactionQuery.isSuccess,
  );
  const sellerNames = new Map(transaction?.subTransactions.map((sub) => [sub.to.id, userFullName(sub.to)]) ?? []);
  const warnings: SellerPayoutWarningGroup[] = payoutWarnings.map((warning) => ({
    sellerId: warning.sellerId,
    sellerName: sellerNames.get(warning.sellerId) ?? `#${warning.sellerId}`,
    payouts: warning.payouts.map((payout) => ({
      id: payout.id,
      reference: payout.reference,
    })),
  }));

  const updateTransaction = useUpdateTransaction();
  const deleteTransaction = useDeleteTransaction();
  const pdf = usePdfDownload('transaction');

  let state: TransactionDetailState = 'loading';
  if (transactionId === null) state = 'notFound';
  else if (transactionQuery.isError) {
    state = isNotFoundResponse(transactionQuery.error) ? 'notFound' : 'failed';
  } else if (transactionQuery.isSuccess) state = 'loaded';

  let posRevisionState: PosRevisionState = 'idle';
  if (transaction && canUpdate && canListPointsOfSale && !transaction.paidByTerminal) {
    posRevisionState = posRevisionQuery.isError
      ? posState(posRevisionQuery.error)
      : posRevisionQuery.isSuccess
        ? 'loaded'
        : 'loading';
  }

  const currentCrumbKey =
    transactionId !== null
      ? crumbKey({
          to: '/transactions-transfers/transactions/$transactionId',
          params: { transactionId: String(transactionId) },
        })
      : undefined;
  const fallbackCrumb = {
    label: t('title'),
    to: '/transactions-transfers',
    search: { tab: 'transactions' },
  };
  const trail = useBackofficeBreadcrumbTrail(fallbackCrumb, currentCrumbKey);
  const breadcrumb = (
    <BackofficeBreadcrumb
      current={
        state === 'loaded' ? t('transactionDetail.heading', { id: transactionId }) : undefined
      }
      currentKey={currentCrumbKey}
      fallback={fallbackCrumb}
      isLoading={state === 'loading'}
      proofMask
    />
  );

  return (
    <>
      <TransactionDetailContent
        auditEntries={auditEntries}
        breadcrumb={breadcrumb}
        auditState={auditQuery.isError ? 'error' : auditQuery.isSuccess && !history.isLoading ? 'loaded' : 'loading'}
        canDelete={canDelete}
        canDownloadPdf
        canListAudit={canListAudit}
        canListInvoices={canListInvoices}
        canOpenUsers={canOpenUsers(can)}
        canUpdate={canUpdate && canListPointsOfSale}
        historyNames={history.names}
        invoices={invoicesQuery.data ?? []}
        invoicesState={
          !canListInvoices ? 'idle' : invoicesQuery.isError ? 'error' : invoicesQuery.isSuccess ? 'loaded' : 'loading'
        }
        onDownloadPdf={() => {
          if (transactionId !== null) void pdf.download(transactionId);
        }}
        onOpenCorrection={() => setCorrectionOpen(true)}
        onOpenDelete={() => setDeleteOpen(true)}
        onRetry={() => void transactionQuery.refetch()}
        onRetryAudit={() => void auditQuery.refetch()}
        onRetryInvoices={() => void invoicesQuery.refetch()}
        pdfFailed={pdf.failed}
        pdfPending={pdf.pending}
        posRevision={posRevisionQuery.data}
        posRevisionState={posRevisionState}
        sellerPayoutWarnings={warnings}
        state={state}
        trail={trail}
        transaction={transaction}
      />

      {correctionOpen && transaction && posRevisionQuery.data ? (
        <CorrectionDialog
          canListUsers={['id', 'firstName', 'lastName'].every((attribute) => can('get', 'all', 'User', attribute))}
          onClose={() => setCorrectionOpen(false)}
          onSave={async (request, affectedUserIds) => {
            await updateTransaction.mutateAsync({
              id: transaction.id,
              body: request,
              affectedUserIds,
              pointOfSaleId: transaction.pointOfSale.id,
            });
            setCorrectionOpen(false);
          }}
          revision={posRevisionQuery.data}
          sellerPayoutWarnings={warnings}
          transaction={transaction}
        />
      ) : null}

      {deleteOpen && transaction ? (
        <DeleteTransactionDialog
          onClose={() => setDeleteOpen(false)}
          onConfirm={async () => {
            const affectedUserIds = [transaction.from.id, ...transactionSellerIds(transaction)];
            await deleteTransaction.mutateAsync({
              id: transaction.id,
              affectedUserIds,
              pointOfSaleId: transaction.pointOfSale.id,
            });
            setDeleteOpen(false);
            void navigate({
              to: '/transactions-transfers',
              search: { tab: 'transactions' },
            });
          }}
          sellerPayoutWarnings={warnings}
          transaction={transaction}
        />
      ) : null}
    </>
  );
}
