import {
  ApiError,
  canOpenSellerSettlements,
  useDeleteSellerPayout,
  useSellerPayout,
  useSellerPayoutPdfVersions,
  useSellerPayoutReport,
  useSession,
  useUpdateSellerPayout,
  useUser,
  useUserBalance,
} from '@sudosos/api';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import type { SettlementConfirmAction } from '../components/ConfirmSettlementActionDialog';
import {
  SellerSettlementDetailContent,
  type OrganBalanceState,
  type SettlementReportState,
} from '../components/SellerSettlementDetailContent';
import {
  canReadOrganBalance,
  canReadOrganUsers,
  parseSettlementDetailSearch,
  sellerPayoutErrorKey,
  toSettlementDetailSearchParams,
  type SellerPayoutErrorKey,
} from '../hooks/seller-settlements.pure';
import { useSellerPayoutPdf } from '../hooks/useSellerPayoutPdf';

function parsePayoutId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function SellerSettlementDetailView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const { can, organs } = useSession();
  const params = useParams({ strict: false }) as { settlementId?: string };
  const settlementId = parsePayoutId(params.settlementId ?? '');
  const navigate = useNavigate();
  const { tab } = parseSettlementDetailSearch(
    useSearch({ strict: false }) as Record<string, unknown>,
  );

  const [busyAction, setBusyAction] = useState<SettlementConfirmAction | null>(null);
  const [actionError, setActionError] = useState<SellerPayoutErrorKey | null>(null);

  const canOpen = canOpenSellerSettlements(can, organs);
  const canUpdate = can('update', 'all', 'SellerPayout', '*');
  const canDelete = can('delete', 'all', 'SellerPayout', '*');
  const canReadUsers = canReadOrganUsers(can);

  const detail = useSellerPayout(settlementId ?? 0, canOpen && settlementId !== null);
  const isReversed = detail.data?.reversedAt != null;
  const report = useSellerPayoutReport(
    settlementId ?? 0,
    canOpen && settlementId !== null && detail.data !== undefined && !isReversed,
  );
  const pdfVersions = useSellerPayoutPdfVersions(
    settlementId ?? 0,
    canOpen && settlementId !== null && detail.data !== undefined,
  );

  const organId = detail.data?.requestedBy.id;
  const isOwnOrgan = organId !== undefined && organs.some((o) => !o.deleted && o.id === organId);
  const canReadBalance = organId !== undefined && canReadOrganBalance(can, isOwnOrgan);

  const organQuery = useUser(organId ?? 0, canOpen && canReadUsers && organId !== undefined);
  const balanceQuery = useUserBalance(organId ?? 0, canOpen && canReadBalance);

  const updateMutation = useUpdateSellerPayout(settlementId ?? 0);
  const deleteMutation = useDeleteSellerPayout(settlementId ?? 0);
  const pdf = useSellerPayoutPdf();

  const trail: readonly BreadcrumbCrumb[] = [{ label: t('title'), to: '/seller-settlements' }];

  if (!canOpen) {
    return <SellerSettlementDetailContent state="noAccess" trail={trail} />;
  }

  if (settlementId === null) {
    return <SellerSettlementDetailContent state="notFound" trail={trail} />;
  }

  if (detail.isError) {
    if (detail.error instanceof ApiError && detail.error.status === 404) {
      return <SellerSettlementDetailContent state="notFound" trail={trail} />;
    }
    if (detail.error instanceof ApiError && detail.error.status === 403) {
      return <SellerSettlementDetailContent state="noAccess" trail={trail} />;
    }
    return (
      <SellerSettlementDetailContent
        onRetry={() => void detail.refetch()}
        state="failed"
        trail={trail}
      />
    );
  }

  if (!detail.data) {
    return (
      <SellerSettlementDetailContent
        canDelete={canDelete}
        state="loading"
        trail={trail}
      />
    );
  }

  const reportState: SettlementReportState = isReversed
    ? 'unavailable'
    : report.data
      ? 'loaded'
      : report.isError
        ? 'error'
        : 'loading';

  const balanceState: OrganBalanceState = !canReadBalance
    ? 'hidden'
    : balanceQuery.data
      ? 'loaded'
      : balanceQuery.isError
        ? 'error'
        : 'loading';

  async function handleAction(action: SettlementConfirmAction): Promise<boolean> {
    if (settlementId === null) return false;
    setBusyAction(action);
    setActionError(null);
    try {
      if (action === 'reconcile') {
        if (!report.data) return false;
        await updateMutation.mutateAsync({
          path: { id: settlementId },
          body: {},
        });
      } else {
        await deleteMutation.mutateAsync({ path: { id: settlementId } });
      }
      return true;
    } catch (caught) {
      setActionError(sellerPayoutErrorKey(caught));
      return false;
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <SellerSettlementDetailContent
      actionError={actionError}
      balanceState={balanceState}
      busyAction={busyAction}
      canDelete={canDelete}
      canReadUser={canReadUsers}
      canUpdate={canUpdate}
      onAction={handleAction}
      onTabChange={(next) =>
        void navigate({
          to: '/seller-settlements/$settlementId',
          params: { settlementId: String(settlementId) },
          search: toSettlementDetailSearchParams({ tab: next }),
          state: (previous) => previous,
          replace: true,
        })
      }
      organAccount={organQuery.data}
      organBalanceCents={balanceQuery.data?.amount.amount}
      payout={detail.data}
      pdf={pdf}
      pdfVersions={pdfVersions.data ?? []}
      report={report.data}
      reportState={reportState}
      state="ready"
      tab={tab}
      trail={trail}
    />
  );
}
