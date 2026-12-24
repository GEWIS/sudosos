import type {
  AdministrativeCostCandidateKind,
  UserToInactiveAdministrativeCostResponse,
} from '@sudosos/api';
import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatDate, formatUserName, moneyLocale, sumCents } from '../../hooks/debt.pure';
import { Amount } from '../shared/Amount';
import { CandidateTable } from '../shared/CandidateTable';
import type { DebtColumn, DebtListState } from '../shared/DebtListCard';
import { WizardNav } from '../shared/WizardNav';

export interface CostCandidatesStepProps {
  kind: AdministrativeCostCandidateKind;
  state: DebtListState;
  users: readonly UserToInactiveAdministrativeCostResponse[];
  excludedIds: ReadonlySet<number>;
  onExcludedChange: (excludedIds: ReadonlySet<number>) => void;
  onRetry: () => void;
  onBack?: () => void;
  onContinue: () => void;
}

export function CostCandidatesStep({
  kind,
  state,
  users,
  excludedIds,
  onExcludedChange,
  onRetry,
  onBack,
  onContinue,
}: CostCandidatesStepProps) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: 'debt-and-fines.administrativeCosts',
  });
  const selected = users.filter(({ id }) => !excludedIds.has(id));

  const columns: DebtColumn<UserToInactiveAdministrativeCostResponse>[] = [
    {
      id: 'name',
      sortValue: formatUserName,
      header: t('columns.name'),
      skeleton: 'w-40',
      cell: (user) => <span className="font-medium">{formatUserName(user)}</span>,
    },
    {
      id: 'lastActivity',
      sortValue: ({ lastActivityAt }) => lastActivityAt,
      header: t('columns.lastActivity'),
      skeleton: 'w-24',
      cell: ({ lastActivityAt }) => (
        <time
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          dateTime={lastActivityAt}
        >
          {formatDate(lastActivityAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'balance',
      sortValue: ({ balance }) => balance.amount,
      firstSort: 'desc',
      header: t('columns.balance'),
      skeleton: 'w-14',
      align: 'right',
      cell: ({ balance }) => <Amount cents={balance.amount} strong={kind !== 'handout'} />,
    },
  ];
  if (kind === 'handout') {
    columns.push({
      id: 'costs',
      sortValue: ({ chargeAmount }) => chargeAmount.amount,
      firstSort: 'desc',
      header: t('columns.costs'),
      skeleton: 'w-14',
      align: 'right',
      cell: ({ chargeAmount }) => <Amount cents={chargeAmount.amount} strong />,
    });
  }

  return (
    <>
      <CandidateTable
        columns={columns}
        emptyMessage={t(`${kind}.empty`)}
        errorMessage={t(`${kind}.loadError`)}
        excludedIds={excludedIds}
        explanation={t(`${kind}.explanation`)}
        nameOf={formatUserName}
        onExcludedChange={onExcludedChange}
        onRetry={onRetry}
        rows={users}
        selectAllLabel={t(`${kind}.selectAll`)}
        selectLabel={(name) => t('select', { name })}
        selectedSummary={t(kind === 'handout' ? 'selectedAmount' : 'selected', {
          selected: selected.length,
          count: users.length,
          amount: formatMoney(
            sumCents(selected.map(({ chargeAmount }) => chargeAmount)),
            moneyLocale(i18n.language),
          ),
        })}
        state={state}
        testId={`administrative-costs-${kind}`}
        title={t(`${kind}.title`)}
      />
      <WizardNav continueDisabled={state !== 'loaded'} onBack={onBack} onContinue={onContinue} />
    </>
  );
}
