import {
  ApiError,
  canOpenMemberPayouts,
  useApprovePayoutRequest,
  useCancelPayoutRequest,
  useDenyPayoutRequest,
  usePayoutRequest,
  useSession,
  useUser,
  useUserBalance,
} from '@sudosos/api';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBackofficeBreadcrumbTrail } from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey } from '../../../layouts/breadcrumb.pure';
import type { PayoutConfirmAction } from '../components/ConfirmPayoutActionDialog';
import { MemberPayoutDetailContent } from '../components/MemberPayoutDetailContent';
import {
  detailSecondaryAccess,
  parsePayoutId,
  payoutErrorKey,
  type PayoutErrorKey,
} from '../hooks/member-payouts.pure';
import { usePayoutPdf } from '../hooks/usePayoutPdf';

export function MemberPayoutDetailView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const { can, user } = useSession();
  const { payoutId: rawId } = useParams({ strict: false }) as { payoutId?: string };
  const payoutId = parsePayoutId(rawId ?? '');

  const canRead = canOpenMemberPayouts(can);
  const canUpdateAll = can('update', 'all', 'PayoutRequest', '*');
  const canUpdateOwn = can('update', 'own', 'PayoutRequest', '*');

  const trail = useBackofficeBreadcrumbTrail(
    { label: t('title'), to: '/member-payouts' },
    payoutId === null
      ? undefined
      : crumbKey({ to: '/member-payouts/$payoutId', params: { payoutId: String(payoutId) } }),
  );

  const detail = usePayoutRequest(payoutId ?? 0, canRead && payoutId !== null);
  const requestedById = detail.data?.requestedBy.id;
  const secondary = detailSecondaryAccess(can, user?.id, requestedById);

  const requesterQuery = useUser(
    requestedById ?? 0,
    canRead && detail.data !== undefined && secondary.canReadUser,
  );
  const balanceQuery = useUserBalance(
    requestedById ?? 0,
    canRead && detail.data !== undefined && secondary.canReadBalance,
  );

  const approveMutation = useApprovePayoutRequest(payoutId ?? 0);
  const denyMutation = useDenyPayoutRequest(payoutId ?? 0);
  const cancelMutation = useCancelPayoutRequest(payoutId ?? 0);
  const pdf = usePayoutPdf();

  const [busyAction, setBusyAction] = useState<PayoutConfirmAction | null>(null);
  const [actionError, setActionError] = useState<PayoutErrorKey | null>(null);

  if (!canRead) {
    return <MemberPayoutDetailContent state="noAccess" trail={trail} />;
  }

  if (payoutId === null) {
    return <MemberPayoutDetailContent state="notFound" trail={trail} />;
  }

  if (detail.isError) {
    if (detail.error instanceof ApiError && detail.error.status === 404) {
      return <MemberPayoutDetailContent state="notFound" trail={trail} />;
    }
    if (detail.error instanceof ApiError && detail.error.status === 403) {
      return <MemberPayoutDetailContent state="noAccess" trail={trail} />;
    }
    return (
      <MemberPayoutDetailContent
        onRetry={() => void detail.refetch()}
        state="failed"
        trail={trail}
      />
    );
  }

  if (!detail.data) {
    return <MemberPayoutDetailContent state="loading" trail={trail} />;
  }

  const liveBalanceState = !secondary.canReadBalance
    ? 'hidden'
    : balanceQuery.data
      ? 'loaded'
      : balanceQuery.isError
        ? 'error'
        : 'loading';

  async function handleAction(action: PayoutConfirmAction): Promise<boolean> {
    if (payoutId === null) return false;
    setBusyAction(action);
    setActionError(null);
    try {
      if (action === 'approve') {
        await approveMutation.mutateAsync({ path: { id: payoutId } });
      } else if (action === 'deny') {
        await denyMutation.mutateAsync({ path: { id: payoutId } });
      } else {
        await cancelMutation.mutateAsync({ path: { id: payoutId } });
      }
      return true;
    } catch (caught) {
      setActionError(payoutErrorKey(caught));
      return false;
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <MemberPayoutDetailContent
      actionError={actionError}
      busyAction={busyAction}
      canReadBalance={secondary.canReadBalance}
      canReadUser={secondary.canReadUser}
      canUpdateAll={canUpdateAll}
      canUpdateOwn={canUpdateOwn}
      isOwnRequest={user?.id !== undefined && user.id === detail.data.requestedBy.id}
      liveBalanceCents={balanceQuery.data?.amount.amount}
      liveBalanceState={liveBalanceState}
      onAction={handleAction}
      payout={detail.data}
      pdf={pdf}
      requesterAccount={requesterQuery.data}
      state="ready"
      trail={trail}
    />
  );
}
