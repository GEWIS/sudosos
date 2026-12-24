import {
  canOpenUsers,
  DEBTOR_USER_TYPES,
  useDebtors,
  useSession,
  type WriteOffResponse,
} from '@sudosos/api';
import { Alert, formatMoney } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { formatUserName, moneyLocale } from '../../hooks/debt.pure';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { InactiveDebtorsCard } from './InactiveDebtorsCard';
import { WriteOffDialog } from './WriteOffDialog';
import type { WriteOffTarget } from './write-off.pure';

export function InactiveDebtorsTab(props: DebtTabProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.writeOffs.inactive' });
  const { can, user } = useSession();
  const [target, setTarget] = useState<WriteOffTarget | null>(null);
  const [writtenOff, setWrittenOff] = useState<WriteOffResponse | null>(null);
  const debtors = useDebtors({ userTypes: DEBTOR_USER_TYPES, active: false });
  const liveDebt = debtors.data?.find(({ id }) => id === target?.id);

  return (
    <>
      {writtenOff ? (
        <Alert className="shrink-0" variant="success">
          {t('done', {
            name: formatUserName(writtenOff.to),
            amount: formatMoney(writtenOff.amount.amount, moneyLocale(i18n.language)),
          })}{' '}
          <Link
            className="font-medium underline-offset-4 hover:text-accent-text hover:underline"
            params={{ writeOffId: String(writtenOff.id) }}
            state={breadcrumbLinkState(props.trail)}
            to="/write-offs/$writeOffId"
          >
            {t('open')}
          </Link>
        </Alert>
      ) : null}
      <InactiveDebtorsCard
        {...props}
        canOpenUser={canOpenUsers(can)}
        canWriteOff={can('create', 'all', 'WriteOff', '*')}
        debtors={debtors.data ?? []}
        onRetry={() => void debtors.refetch()}
        onWriteOff={(debtor) => {
          setWrittenOff(null);
          setTarget({
            id: debtor.id,
            name: formatUserName(debtor),
            debtCents: -debtor.amount.amount,
          });
        }}
        ownUserId={user?.id}
        state={listState(debtors)}
      />
      {target ? (
        <WriteOffDialog
          onClose={() => setTarget(null)}
          onWrittenOff={(writeOff) => {
            setTarget(null);
            setWrittenOff(writeOff);
          }}
          target={liveDebt ? { ...target, debtCents: -liveDebt.amount.amount } : target}
        />
      ) : null}
    </>
  );
}
