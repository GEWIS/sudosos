import {
  ApiError,
  canOpenMemberPayouts,
  payoutErrorKey,
  useApprovePayoutRequest,
  useCancelPayoutRequest,
  useDenyPayoutRequest,
  usePayoutPdf,
  usePayoutRequest,
  useSession,
  useUser,
  type PayoutErrorKey,
} from '@sudosos/api';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBackofficeBreadcrumbTrail } from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey } from '../../../layouts/breadcrumb.pure';
import type { PayoutConfirmAction } from '../components/ConfirmPayoutActionDialog';
import { MemberPayoutDetailContent } from '../components/MemberPayoutDetailContent';
import { canReadRequester, parsePayoutId } from '../hooks/member-payouts.pure';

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
  const canReadUser = canReadRequester(can, user?.id, requestedById);

  const requesterQuery = useUser(
    requestedById ?? 0,
    canRead && detail.data !== undefined && canReadUser,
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

  const payout = detail.data;

  async function handleAction(action: PayoutConfirmAction): Promise<PayoutErrorKey | null> {
    if (payoutId === null) return null;
    setBusyAction(action);
    setActionError(null);
    try {
      if (action === 'approve') {
        await approveMutation.mutateAsync({
          path: { id: payoutId },
          body: { amount: payout.amount },
        });
      } else if (action === 'deny') {
        await denyMutation.mutateAsync({ path: { id: payoutId } });
      } else {
        await cancelMutation.mutateAsync({ path: { id: payoutId } });
      }
      return null;
    } catch (caught) {
      const error = payoutErrorKey(caught);
      setActionError(error);
      return error;
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <MemberPayoutDetailContent
      actionError={actionError}
      busyAction={busyAction}
      canReadUser={canReadUser}
      canUpdateAll={canUpdateAll}
      canUpdateOwn={canUpdateOwn}
      isOwnRequest={user?.id !== undefined && user.id === payout.requestedBy.id}
      onAction={handleAction}
      payout={payout}
      pdf={pdf}
      requesterAccount={requesterQuery.data}
      state="ready"
      trail={trail}
    />
  );
}
