import type { FineRoundCandidate } from '@sudosos/api';
import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatUserName, moneyLocale } from '../../hooks/debt.pure';
import { mergeExcludedIds, planFineRound } from '../../hooks/fine-round.pure';
import { Amount } from '../shared/Amount';
import { CandidateTable } from '../shared/CandidateTable';
import type { DebtColumn, DebtListState } from '../shared/DebtListCard';
import { WizardNav } from '../shared/WizardNav';

export interface ReviewStepProps {
  state: DebtListState;
  fined: readonly FineRoundCandidate[];
  warned: readonly FineRoundCandidate[];
  measuredInPast: boolean;
  excludedIds: ReadonlySet<number>;
  onExcludedChange: (excludedIds: ReadonlySet<number>) => void;
  onRetry: () => void;
  onBack: () => void;
  onContinue: () => void;
}

export function ReviewStep({
  state,
  fined,
  warned,
  measuredInPast,
  excludedIds,
  onExcludedChange,
  onRetry,
  onBack,
  onContinue,
}: ReviewStepProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });
  const locale = moneyLocale(i18n.language);
  const plan = planFineRound({ fined, warned }, excludedIds);

  const balances: DebtColumn<FineRoundCandidate>[] = [
    {
      id: 'name',
      sortValue: ({ user }) => formatUserName(user),
      header: t('fields.name'),
      skeleton: 'w-28',
      cell: ({ user }) => <span className="font-medium">{formatUserName(user)}</span>,
    },
    {
      id: 'previousBalance',
      sortValue: ({ previousBalance }) => previousBalance?.amount,
      header: t('fields.previousBalance'),
      skeleton: 'w-16',
      align: 'right',
      cell: ({ previousBalance }) => <Amount cents={previousBalance?.amount} />,
    },
    {
      id: 'currentBalance',
      sortValue: ({ currentBalance }) => currentBalance.amount,
      header: t(measuredInPast ? 'fields.measuredBalance' : 'fields.currentBalance'),
      skeleton: 'w-16',
      align: 'right',
      cell: ({ currentBalance }) => <Amount cents={currentBalance.amount} />,
    },
  ];

  const shared = {
    state,
    excludedIds,
    nameOf: ({ user }: FineRoundCandidate) => formatUserName(user),
    errorMessage: t('review.failed'),
    onRetry,
  };

  return (
    <>
      <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-rows-2 xl:grid-cols-2 xl:grid-rows-1">
        <div className="flex min-w-0 flex-col lg:min-h-0">
          <CandidateTable
            {...shared}
            columns={[
              ...balances,
              {
                id: 'fine',
                sortValue: ({ fineAmount }) => fineAmount.amount,
                firstSort: 'desc',
                header: t('fields.fine'),
                skeleton: 'w-12',
                align: 'right',
                cell: ({ fineAmount }) => <Amount cents={fineAmount.amount} strong />,
              },
            ]}
            explanation={t(
              measuredInPast ? 'review.finedDescriptionPast' : 'review.finedDescription',
            )}
            emptyMessage={t('review.finedEmpty')}
            onExcludedChange={(next) =>
              onExcludedChange(mergeExcludedIds(excludedIds, fined, next))
            }
            rows={fined}
            selectAllLabel={t('review.fineEveryone')}
            selectLabel={(name) => t('review.finePerson', { name })}
            selectedSummary={t('review.finedSummary', {
              selected: plan.fineUserIds.length,
              count: fined.length,
              amount: formatMoney(plan.totalCents, locale),
            })}
            testId="fine-round-fined"
            title={t('review.fined')}
          />
        </div>
        <div className="flex min-w-0 flex-col lg:min-h-0">
          <CandidateTable
            {...shared}
            columns={balances}
            explanation={t(
              measuredInPast ? 'review.warnedDescriptionPast' : 'review.warnedDescription',
            )}
            emptyMessage={t('review.warnedEmpty')}
            onExcludedChange={(next) =>
              onExcludedChange(mergeExcludedIds(excludedIds, warned, next))
            }
            rows={warned}
            selectAllLabel={t('review.warnEveryone')}
            selectLabel={(name) => t('review.warnPerson', { name })}
            selectedSummary={t('review.warnedSummary', {
              selected: plan.warnUserIds.length,
              count: warned.length,
            })}
            testId="fine-round-warned"
            title={t('review.warned')}
          />
        </div>
      </div>
      <WizardNav continueDisabled={state !== 'loaded'} onBack={onBack} onContinue={onContinue} />
    </>
  );
}
