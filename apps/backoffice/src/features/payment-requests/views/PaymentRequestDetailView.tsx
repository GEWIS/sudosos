import {
  ApiError,
  canOpenPaymentRequests,
  paymentRequestFailure,
  useCancelPaymentRequest,
  useMarkPaymentRequestPaid,
  usePaymentRequest,
  useSession,
  useUser,
} from '@sudosos/api';
import { useParams } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { ActionDialog, type RequestAction } from '../components/ActionDialogs';
import {
  PaymentRequestDetailContent,
  type AccountState,
} from '../components/PaymentRequestDetailContent';
import { ProblemNotice } from '../components/ProblemNotice';
import { actionProblem, reasonLimit, type ActionProblem } from '../hooks/payment-requests.pure';

export function PaymentRequestDetailView() {
  const { uuid = '' } = useParams({ strict: false }) as { uuid?: string };
  return <PaymentRequestDetail key={uuid} uuid={uuid} />;
}

function PaymentRequestDetail({ uuid }: { uuid: string }) {
  const { can, user } = useSession();
  const canRead = canOpenPaymentRequests(can);
  const canUpdate = can('update', 'all', 'PaymentRequest', '*');
  const canReadUser = can('get', 'all', 'User', '*');

  const detail = usePaymentRequest(uuid, canRead);
  const beneficiaryId = detail.data?.for.id;
  const account = useUser(beneficiaryId ?? 0, canReadUser && beneficiaryId !== undefined);
  const cancelMutation = useCancelPaymentRequest(uuid);
  const markPaidMutation = useMarkPaymentRequestPaid(uuid);

  const [action, setAction] = useState<RequestAction | null>(null);
  const [problem, setProblem] = useState<ActionProblem | null>(null);
  const [uncertain, setUncertain] = useState<RequestAction | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  if (!canRead) return <PaymentRequestDetailContent state="noAccess" />;

  if (detail.isError) {
    const failure = paymentRequestFailure(detail.error);
    if (failure.kind === 'forbidden') return <PaymentRequestDetailContent state="noAccess" />;
    if (failure.kind === 'not-enabled') {
      return <PaymentRequestDetailContent state="notEnabled" />;
    }
    if (failure.kind === 'code' && failure.code === 'PAYMENT_REQUEST_NOT_FOUND') {
      return <PaymentRequestDetailContent state="notFound" />;
    }
    if (!detail.data) {
      if (failure.kind === 'maintenance') {
        return <PaymentRequestDetailContent state="maintenance" />;
      }
      return (
        <PaymentRequestDetailContent onRetry={() => void detail.refetch()} state="failed" />
      );
    }
  }

  if (!detail.data) return <PaymentRequestDetailContent state="loading" />;

  const actorId = user?.id ?? 0;

  async function confirm(chosen: RequestAction, reason: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      if (chosen === 'cancel') await cancelMutation.mutateAsync({ path: { id: uuid } });
      else await markPaidMutation.mutateAsync({ path: { id: uuid }, body: { reason } });
      setUncertain(null);
      setAction(null);
    } catch (caught) {
      const next = actionProblem(caught);
      if (next.kind === 'unknown-outcome') setUncertain(chosen);
      else {
        setUncertain(null);
        setProblem(next);
      }
      const closed =
        (next.kind === 'translated' && next.key === 'notPending') ||
        (caught instanceof ApiError && caught.status === 404);
      if (closed) setAction(null);
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  let accountState: AccountState = 'unavailable';
  if (canReadUser) {
    if (account.data) accountState = 'loaded';
    else accountState = account.isError ? 'error' : 'loading';
  }

  return (
    <>
      <PaymentRequestDetailContent
        account={account.data}
        accountState={accountState}
        canUpdate={canUpdate}
        notice={action === null ? <ProblemNotice problem={problem} /> : null}
        onAction={(chosen) => {
          setProblem(null);
          setAction(chosen);
        }}
        onRetryAccount={() => void account.refetch()}
        onRetryRefresh={() => void detail.refetch()}
        refreshFailed={detail.isError}
        request={detail.data}
        state="ready"
      />
      <ActionDialog
        action={action}
        busy={busy}
        onClose={() => {
          setAction(null);
          setProblem(null);
          if (uncertain) void detail.refetch();
        }}
        onConfirm={(chosen, reason) => void confirm(chosen, reason)}
        problem={problem}
        reasonMax={reasonLimit(actorId)}
        request={detail.data}
        uncertain={uncertain}
      />
    </>
  );
}
