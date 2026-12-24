import { useSession } from '@sudosos/api';
import { Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { HandedOutTab } from '../components/administrative-costs/HandedOutTab';
import { ReportsTab } from '../components/reports/ReportsTab';
import { DebtScreen } from '../components/shared/DebtScreen';
import type { DebtTabProps } from '../components/shared/tab-props';
import { canRunAdministrativeCosts } from '../hooks/access.pure';

function CostReportsTab(props: DebtTabProps) {
  return <ReportsTab {...props} kind="administrativeCosts" />;
}

const TABS = { 'handed-out': HandedOutTab, reports: CostReportsTab };

export function AdministrativeCostsView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.administrativeCosts' });
  const { can } = useSession();
  return (
    <DebtScreen
      screen="administrative-costs"
      start={
        canRunAdministrativeCosts(can)
          ? { label: t('start'), icon: Hourglass, to: '/administrative-costs/new' }
          : undefined
      }
      tabs={TABS}
    />
  );
}
