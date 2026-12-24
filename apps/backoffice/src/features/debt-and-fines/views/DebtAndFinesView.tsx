import { useSession } from '@sudosos/api';
import { Gavel } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ActiveDebtorsTab } from '../components/debtors/ActiveDebtorsTab';
import { FineRoundsTab } from '../components/fine-rounds/FineRoundsTab';
import { ReportsTab } from '../components/reports/ReportsTab';
import { DebtScreen } from '../components/shared/DebtScreen';
import type { DebtTabProps } from '../components/shared/tab-props';
import { canStartFineRound } from '../hooks/access.pure';

function FineReportsTab(props: DebtTabProps) {
  return <ReportsTab {...props} kind="fines" />;
}

const TABS = { debtors: ActiveDebtorsTab, rounds: FineRoundsTab, reports: FineReportsTab };

export function DebtAndFinesView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });
  const { can } = useSession();
  return (
    <DebtScreen
      screen="debt-and-fines"
      start={
        canStartFineRound(can)
          ? { label: t('start'), icon: Gavel, to: '/debt-and-fines/fine-rounds/new' }
          : undefined
      }
      tabs={TABS}
    />
  );
}
