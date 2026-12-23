import {
  canOpenUsers,
  DEBTOR_USER_TYPES,
  useDebtors,
  useSession,
  useWriteOffs,
  type WriteOffResponse,
} from '@sudosos/api';
import { Alert, formatMoney } from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import {
  dayEndExclusiveIso,
  dayStartIso,
  formatUserName,
  moneyLocale,
} from '../../hooks/debt.pure';
import { matchesName } from '../../hooks/table.pure';
import { useDebtPdf } from '../../hooks/useDebtPdf';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { InactiveDebtorsCard } from './InactiveDebtorsCard';
import { WriteOffDialog } from './WriteOffDialog';
import { WriteOffsCard } from './WriteOffsCard';
import type { WriteOffTarget } from './write-off.pure';

export function WriteOffsTab({ search, trail, onSearchChange }: DebtTabProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const { can, user } = useSession();
  const navigate = useNavigate();
  const [target, setTarget] = useState<WriteOffTarget | null>(null);
  const [writtenOff, setWrittenOff] = useState<WriteOffResponse | null>(null);
  const [pdfId, setPdfId] = useState<number | null>(null);
  const pdf = useDebtPdf();

  const canReadDebtors = can('get', 'all', 'Balance', '*');
  const debtors = useDebtors({ userTypes: DEBTOR_USER_TYPES, active: false }, canReadDebtors);
  const writeOffs = useWriteOffs({
    fromDate: search.from ? dayStartIso(search.from) : undefined,
    tillDate: search.till ? dayEndExclusiveIso(search.till) : undefined,
  });
  const found = (writeOffs.data ?? []).filter(({ to }) =>
    matchesName(formatUserName(to), search.name),
  );
  const liveDebt = debtors.data?.find(({ id }) => id === target?.id);

  return (
    <>
      {writtenOff ? (
        <Alert variant="success">
          {t('writeOffs.inactive.done', {
            name: formatUserName(writtenOff.to),
            amount: formatMoney(writtenOff.amount.amount, moneyLocale(i18n.language)),
          })}{' '}
          <Link
            className="font-medium underline-offset-4 hover:text-accent-text hover:underline"
            params={{ writeOffId: String(writtenOff.id) }}
            state={breadcrumbLinkState(trail)}
            to="/debt-and-fines/write-offs/$writeOffId"
          >
            {t('writeOffs.inactive.open')}
          </Link>
        </Alert>
      ) : null}
      {canReadDebtors ? (
        <InactiveDebtorsCard
          canOpenUser={canOpenUsers(can)}
          canWriteOff={can('create', 'all', 'WriteOff', '*')}
          debtors={debtors.data ?? []}
          onPageChange={(inactivePage) => onSearchChange({ inactivePage, page: search.page })}
          onRetry={() => void debtors.refetch()}
          onSortChange={(inactiveSort) =>
            onSearchChange({ inactiveSort, inactivePage: 1, page: search.page })
          }
          onWriteOff={(debtor) => {
            setWrittenOff(null);
            setTarget({
              id: debtor.id,
              name: formatUserName(debtor),
              debtCents: -debtor.amount.amount,
            });
          }}
          ownUserId={user?.id}
          page={search.inactivePage}
          sort={search.inactiveSort}
          state={listState(debtors)}
          trail={trail}
        />
      ) : null}
      {pdf.error ? <Alert variant="destructive">{t(`errors.${pdf.error}`)}</Alert> : null}
      <WriteOffsCard
        onDownloadPdf={(id) => {
          setPdfId(id);
          void pdf.download({ type: 'writeOff', id }, `write-off-${id}.pdf`);
        }}
        pendingPdfId={pdf.pending ? pdfId : null}
        onOpen={(id) =>
          void navigate({
            to: '/debt-and-fines/write-offs/$writeOffId',
            params: { writeOffId: String(id) },
            state: breadcrumbLinkState(trail),
          })
        }
        onRetry={() => void writeOffs.refetch()}
        onSearchChange={onSearchChange}
        search={search}
        state={listState(writeOffs)}
        trail={trail}
        writeOffs={found}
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
