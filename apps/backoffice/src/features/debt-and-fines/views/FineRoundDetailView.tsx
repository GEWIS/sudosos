import {
  ApiError,
  canOpenUsers,
  useDeleteFine,
  useDeleteFineRound,
  useFineRound,
  useSendFineWarnings,
  useSession,
} from '@sudosos/api';
import { useLocation, useNavigate, useParams } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBackofficeBreadcrumbTrail } from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey } from '../../../layouts/breadcrumb.pure';
import { FineRoundDetailContent } from '../components/fine-rounds/FineRoundDetailContent';
import { debtErrorKey, parseId } from '../hooks/debt.pure';
import { readFineRoundOutcome } from '../hooks/fine-round.pure';

const DETAIL_ROUTE = '/debt-and-fines/fine-rounds/$handoutId';

export function FineRoundDetailView() {
  const { handoutId } = useParams({ strict: false }) as { handoutId?: string };
  const id = parseId(handoutId);
  const { can } = useSession();
  if (!can('get', 'all', 'Fine', '*')) return <FineRoundDetailContent state="noAccess" />;
  if (id === null) return <FineRoundDetailContent state="notFound" />;
  return <FineRoundDetail id={id} key={id} />;
}

function FineRoundDetail({ id }: { id: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });
  const { can } = useSession();
  const navigate = useNavigate();
  const params = { handoutId: String(id) };
  const trail = useBackofficeBreadcrumbTrail(
    { label: t('title'), to: '/debt-and-fines', search: { tab: 'fines' } },
    crumbKey({ to: DETAIL_ROUTE, params }),
  );
  const outcome = readFineRoundOutcome(useLocation({ select: (location) => location.state }));
  const detail = useFineRound(id);
  const deleteFine = useDeleteFine();
  const deleteRound = useDeleteFineRound();
  const sendWarnings = useSendFineWarnings();
  const sendingWarnings = useRef(false);
  const [warningsSent, setWarningsSent] = useState(false);
  const canDelete = can('delete', 'all', 'Fine', '*');

  const status = detail.error instanceof ApiError ? detail.error.status : null;
  if (detail.isError && status === 404) return <FineRoundDetailContent state="notFound" />;
  if (detail.isError && status === 403) return <FineRoundDetailContent state="noAccess" />;
  if (!detail.data) {
    return detail.isError ? (
      <FineRoundDetailContent onRetry={() => void detail.refetch()} state="failed" />
    ) : (
      <FineRoundDetailContent canDelete={canDelete} state="loading" />
    );
  }

  async function handleDeleteFine(fineId: number): Promise<boolean> {
    try {
      await deleteFine.mutateAsync({ id: fineId });
      return true;
    } catch {
      return false;
    }
  }

  async function handleDeleteRound(): Promise<boolean> {
    try {
      await deleteRound.mutateAsync({ id });
    } catch {
      return false;
    }
    await navigate({
      to: '/debt-and-fines',
      search: { tab: 'fines' } as never,
      replace: true,
    });
    return true;
  }

  async function handleSendWarnings() {
    if (sendingWarnings.current) return;
    sendingWarnings.current = true;
    try {
      await sendWarnings.mutateAsync({ userIds: outcome.unsentWarningIds });
    } catch {
      sendingWarnings.current = false;
      return;
    }
    setWarningsSent(true);
    sendingWarnings.current = false;
    await navigate({
      to: DETAIL_ROUTE,
      params,
      state: (previous) => ({
        ...previous,
        fineRoundOutcome: { ...outcome, unsentWarningIds: [] },
      }),
      replace: true,
      resetScroll: false,
    });
  }

  const deleteError = deleteFine.error ?? deleteRound.error;

  return (
    <FineRoundDetailContent
      canDelete={canDelete}
      canOpenUsers={canOpenUsers(can)}
      deletion={{
        busy: deleteFine.isPending || deleteRound.isPending,
        error: deleteError ? debtErrorKey(deleteError) : null,
        onDeleteFine: handleDeleteFine,
        onDeleteRound: handleDeleteRound,
        onReset: () => {
          deleteFine.reset();
          deleteRound.reset();
        },
      }}
      round={detail.data}
      skippedCount={outcome.skippedCount}
      state="ready"
      trail={trail}
      warnings={{
        unsentCount: outcome.unsentWarningIds.length,
        sent: warningsSent,
        busy: sendWarnings.isPending,
        error: sendWarnings.error ? debtErrorKey(sendWarnings.error) : null,
        onSend: () => void handleSendWarnings(),
      }}
    />
  );
}
