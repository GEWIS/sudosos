import {
  canOpenUsers,
  useAdministrativeCosts,
  useDeleteAdministrativeCost,
  useSession,
  type InactiveAdministrativeCostResponse,
} from '@sudosos/api';
import { formatMoney } from '@sudosos/ui';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  debtErrorKey,
  formatUserName,
  moneyLocale,
  type DebtErrorKey,
} from '../../hooks/debt.pure';
import { matchesName } from '../../hooks/table.pure';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { HandedOutCostsCard } from './HandedOutCostsCard';

const FINAL_ERRORS: readonly DebtErrorKey[] = ['REPORTED_COST', 'USER_DELETED', 'COST_NOT_FOUND'];

export function HandedOutTab(props: DebtTabProps) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: 'debt-and-fines.administrativeCosts',
  });
  const { can } = useSession();
  const fees = useAdministrativeCosts();
  const deletion = useDeleteAdministrativeCost();
  const [chosen, setChosen] = useState<InactiveAdministrativeCostResponse | null>(null);
  const [deleted, setDeleted] = useState('');

  const error = deletion.error ? debtErrorKey(deletion.error) : null;

  const describe = (fee: InactiveAdministrativeCostResponse) => ({
    name: formatUserName(fee.from),
    amount: formatMoney(fee.amount.amount, moneyLocale(i18n.language)),
  });

  return (
    <>
      <p className="sr-only" role="status">
        {deleted}
      </p>
      <HandedOutCostsCard
        {...props}
        canDelete={can('delete', 'all', 'InactiveAdministrativeCost', '*')}
        fees={(fees.data ?? []).filter(({ from }) =>
          matchesName(formatUserName(from), props.search.name),
        )}
        linkUsers={canOpenUsers(can)}
        onDelete={(fee) => {
          deletion.reset();
          setDeleted('');
          setChosen(fee);
        }}
        onRetry={() => void fees.refetch()}
        state={listState(fees)}
      />
      {chosen ? (
        <ConfirmDialog
          busy={deletion.isPending}
          confirmDisabled={error !== null && FINAL_ERRORS.includes(error)}
          destructive
          icon={Trash2}
          confirmLabel={t('delete.action')}
          consequences={[t('delete.balance'), t('delete.listedAgain'), t('delete.noEmail')]}
          summary={t('delete.description', describe(chosen))}
          error={error}
          onConfirm={() =>
            deletion.mutate(
              { id: chosen.id },
              {
                onSuccess: () => {
                  setDeleted(t('delete.done', describe(chosen)));
                  setChosen(null);
                },
              },
            )
          }
          onOpenChange={(open) => {
            if (!open) setChosen(null);
          }}
          open
          title={t('delete.title')}
        />
      ) : null}
    </>
  );
}
