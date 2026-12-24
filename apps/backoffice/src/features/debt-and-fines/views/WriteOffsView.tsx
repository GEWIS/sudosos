import { DebtScreen } from '../components/shared/DebtScreen';
import { InactiveDebtorsTab } from '../components/write-offs/InactiveDebtorsTab';
import { WriteOffsTab } from '../components/write-offs/WriteOffsTab';

const TABS = { inactive: InactiveDebtorsTab, history: WriteOffsTab };

export function WriteOffsView() {
  return <DebtScreen screen="write-offs" tabs={TABS} />;
}
