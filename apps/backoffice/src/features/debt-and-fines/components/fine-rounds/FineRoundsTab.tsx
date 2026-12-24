import { useAllFineRounds } from '@sudosos/api';
import { useNavigate } from '@tanstack/react-router';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { FineRoundsCard } from './FineRoundsCard';

export function FineRoundsTab(props: DebtTabProps) {
  const navigate = useNavigate();
  const rounds = useAllFineRounds();
  return (
    <FineRoundsCard
      {...props}
      onOpenRound={(handoutId) =>
        void navigate({
          to: '/debt-and-fines/fine-rounds/$handoutId',
          params: { handoutId: String(handoutId) },
          state: breadcrumbLinkState(props.trail),
        })
      }
      onRetry={() => void rounds.refetch()}
      rounds={rounds.data ?? []}
      state={listState(rounds)}
    />
  );
}
