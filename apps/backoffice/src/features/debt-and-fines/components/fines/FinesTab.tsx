import {
  canOpenUsers,
  DEBTOR_USER_TYPES,
  useAllFineRounds,
  useDebtors,
  useSession,
} from '@sudosos/api';
import { Alert } from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { canStartFineRound } from '../../hooks/access.pure';
import { formatUserName } from '../../hooks/debt.pure';
import { matchesName } from '../../hooks/table.pure';
import { ActiveDebtorsCard } from '../debtors/ActiveDebtorsCard';
import { ReminderDialog } from '../debtors/ReminderDialog';
import { FineRoundsCard } from '../fine-rounds/FineRoundsCard';
import { ReportsSection } from '../reports/ReportsSection';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { FinesActions } from './FinesActions';

const FINEABLE_BALANCE_CENTS = -500;
const NOBODY: ReadonlyMap<number, string> = new Map();

export function FinesTab({ search, trail, onSearchChange }: DebtTabProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const { can } = useSession();
  const navigate = useNavigate();
  const filterKey = `${search.type}|${search.hasFine}|${search.hideSmall}`;
  const [selection, setSelection] = useState({ filterKey, people: NOBODY });
  const [reminding, setReminding] = useState<'selected' | 'everyone' | null>(null);
  const [reminded, setReminded] = useState(false);

  if (selection.filterKey !== filterKey) setSelection({ filterKey, people: NOBODY });

  const canReadRounds = can('get', 'all', 'Fine', '*');
  const canReadDebtors = can('get', 'all', 'Balance', '*');
  const debtors = useDebtors(
    {
      userTypes: search.type ? [search.type] : DEBTOR_USER_TYPES,
      hasFine: search.hasFine || undefined,
      active: true,
    },
    canReadDebtors,
  );
  const rounds = useAllFineRounds(canReadRounds);
  const listed = (debtors.data ?? []).filter(
    (debtor) =>
      (!search.hideSmall || debtor.amount.amount <= FINEABLE_BALANCE_CENTS) &&
      matchesName(formatUserName(debtor), search.name),
  );
  const activeIds = debtors.data ? new Set(debtors.data.map(({ id }) => id)) : null;
  const people = activeIds
    ? new Map([...selection.people].filter(([id]) => activeIds.has(id)))
    : selection.people;
  const recipients =
    reminding === 'selected'
      ? people
      : new Map(listed.map((debtor) => [debtor.id, formatUserName(debtor)]));

  return (
    <>
      <FinesActions
        canRemind={canReadDebtors && can('notify', 'all', 'Fine', '*')}
        canStart={canStartFineRound(can)}
        debtorCount={listed.length}
        onClearSelection={() => setSelection({ filterKey, people: NOBODY })}
        onRemind={() => {
          setReminded(false);
          setReminding(people.size > 0 ? 'selected' : 'everyone');
        }}
        selectedCount={people.size}
        trail={trail}
      />
      {reminded ? <Alert variant="success">{t('debtors.reminder.sent')}</Alert> : null}
      {canReadDebtors ? (
        <ActiveDebtorsCard
          canOpenUser={canOpenUsers(can)}
          debtors={listed}
          onRetry={() => void debtors.refetch()}
          onSearchChange={onSearchChange}
          onSelectedChange={(selected) => setSelection({ filterKey, people: selected })}
          search={search}
          selectable={can('notify', 'all', 'Fine', '*')}
          selected={people}
          state={listState(debtors)}
          trail={trail}
        />
      ) : null}
      {canReadRounds ? (
        <FineRoundsCard
          onOpenRound={(handoutId) =>
            void navigate({
              to: '/debt-and-fines/fine-rounds/$handoutId',
              params: { handoutId: String(handoutId) },
              state: breadcrumbLinkState(trail),
            })
          }
          onPageChange={(roundsPage) => onSearchChange({ roundsPage, page: search.page })}
          onRetry={() => void rounds.refetch()}
          onSortChange={(roundsSort) =>
            onSearchChange({ roundsSort, roundsPage: 1, page: search.page })
          }
          page={search.roundsPage}
          rounds={rounds.data ?? []}
          sort={search.roundsSort}
          state={listState(rounds)}
          trail={trail}
        />
      ) : null}
      {canReadRounds ? (
        <ReportsSection
          kind="fines"
          onSearchChange={onSearchChange}
          search={search}
          trail={trail}
        />
      ) : null}
      {reminding ? (
        <ReminderDialog
          everyone={reminding === 'everyone'}
          onClose={() => setReminding(null)}
          onSent={() => {
            setReminding(null);
            setSelection({ filterKey, people: NOBODY });
            setReminded(true);
          }}
          people={recipients}
        />
      ) : null}
    </>
  );
}
