import { canOpenUsers, DEBTOR_USER_TYPES, useDebtors, useSession } from '@sudosos/api';
import { Alert } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatUserName } from '../../hooks/debt.pure';
import { matchesName } from '../../hooks/table.pure';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { ActiveDebtorsCard } from './ActiveDebtorsCard';
import { ReminderDialog } from './ReminderDialog';

const FINEABLE_BALANCE_CENTS = -500;
const NOBODY: ReadonlyMap<number, string> = new Map();

export function ActiveDebtorsTab(props: DebtTabProps) {
  const { search } = props;
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.debtors' });
  const { can } = useSession();
  const filterKey = `${search.type}|${search.hasFine}|${search.hideSmall}`;
  const [selection, setSelection] = useState({ filterKey, people: NOBODY });
  const [reminding, setReminding] = useState<'selected' | 'everyone' | null>(null);
  const [reminded, setReminded] = useState(false);

  if (selection.filterKey !== filterKey) setSelection({ filterKey, people: NOBODY });

  const debtors = useDebtors({
    userTypes: search.type ? [search.type] : DEBTOR_USER_TYPES,
    hasFine: search.hasFine || undefined,
    active: true,
  });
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
      {reminded ? (
        <Alert className="shrink-0" variant="success">
          {t('reminder.sent')}
        </Alert>
      ) : null}
      <ActiveDebtorsCard
        {...props}
        canOpenUser={canOpenUsers(can)}
        canRemind={can('notify', 'all', 'Fine', '*')}
        debtors={listed}
        onRemind={() => {
          setReminded(false);
          setReminding(people.size > 0 ? 'selected' : 'everyone');
        }}
        onRetry={() => void debtors.refetch()}
        onSelectedChange={(selected) => setSelection({ filterKey, people: selected })}
        selected={people}
        state={listState(debtors)}
      />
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
