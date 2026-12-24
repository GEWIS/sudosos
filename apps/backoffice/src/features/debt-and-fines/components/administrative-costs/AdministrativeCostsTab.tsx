import { canOpenUsers, useAdministrativeCostCandidates, useSession } from '@sudosos/api';
import { canRunAdministrativeCosts } from '../../hooks/access.pure';
import { sumCents } from '../../hooks/debt.pure';
import { ReportsSection } from '../reports/ReportsSection';
import type { DebtTabProps } from '../shared/tab-props';
import { AdministrativeCostsActions } from './AdministrativeCostsActions';
import { HandedOutSection } from './HandedOutSection';

export function AdministrativeCostsTab({ search, trail, onSearchChange }: DebtTabProps) {
  const { can } = useSession();
  const canRun = canRunAdministrativeCosts(can);
  const notification = useAdministrativeCostCandidates('notification', canRun);
  const handout = useAdministrativeCostCandidates('handout', canRun);
  const handoutUsers = handout.data?.users ?? [];
  return (
    <>
      {canRun ? (
        <AdministrativeCostsActions
          handoutCents={sumCents(handoutUsers.map(({ chargeAmount }) => chargeAmount))}
          handoutCount={handoutUsers.length}
          notificationCount={notification.data?.users.length ?? 0}
          onRetry={() => {
            if (notification.isError) void notification.refetch();
            if (handout.isError) void handout.refetch();
          }}
          state={
            notification.data && handout.data
              ? 'loaded'
              : notification.isError || handout.isError
                ? 'error'
                : 'loading'
          }
          trail={trail}
        />
      ) : null}
      <HandedOutSection
        canDelete={can('delete', 'all', 'InactiveAdministrativeCost', '*')}
        linkUsers={canOpenUsers(can)}
        onSearchChange={onSearchChange}
        search={search}
        trail={trail}
      />
      <ReportsSection
        kind="administrativeCosts"
        onSearchChange={onSearchChange}
        search={search}
        trail={trail}
      />
    </>
  );
}
