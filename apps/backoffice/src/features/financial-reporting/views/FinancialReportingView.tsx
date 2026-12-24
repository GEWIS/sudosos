import { canReadFinancialOverview, useSession } from '@sudosos/api';
import {
  EmptyState,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { amsterdamDayOf } from '../../../lib/period.pure';
import {
  parseFinancialReportingSearch,
  toFinancialReportingParams,
  type FinancialReportingSearch,
  type FinancialReportingTab,
} from '../hooks/search.pure';
import { OverviewTab } from './OverviewTab';
import { VatGroupsTab } from './VatGroupsTab';

export function FinancialReportingView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const { can } = useSession();
  const navigate = useNavigate();
  const [today] = useState(() => amsterdamDayOf(new Date())!);
  const search = parseFinancialReportingSearch(
    useSearch({ strict: false }) as Record<string, unknown>,
    today,
  );

  const canCreateVat = can('create', 'all', 'VatGroup', '*');
  const canUpdateVat = can('update', 'all', 'VatGroup', '*');
  const tabs: FinancialReportingTab[] = [
    ...(canReadFinancialOverview(can) ? (['overview'] as const) : []),
    ...(canCreateVat || canUpdateVat ? (['vat'] as const) : []),
  ];
  const activeTab = tabs.find((tab) => tab === search.tab) ?? tabs[0];

  function change(patch: Partial<FinancialReportingSearch>, replace = false) {
    void navigate({
      to: '/financial-reporting' as never,
      search: toFinancialReportingParams({ ...search, ...patch }, today) as never,
      replace,
      resetScroll: false,
    });
  }

  return (
    <div className="flex flex-col gap-4" data-testid="financial-reporting">
      <PageHeader title={t('title')} />
      {activeTab === undefined ? (
        <EmptyState description={t('noAccess.description')} title={t('noAccess.title')} />
      ) : (
        <Tabs
          onValueChange={(tab) => change({ tab: tab as FinancialReportingTab })}
          value={activeTab}
          variant="underline"
        >
          <TabsList className="-mb-px w-auto">
            {tabs.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {t(`tabs.${tab}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent className="mt-4 flex flex-col gap-4" value="overview">
            {activeTab === 'overview' ? (
              <OverviewTab onSearchChange={change} search={search} today={today} />
            ) : null}
          </TabsContent>
          <TabsContent className="mt-4 flex flex-col gap-4" value="vat">
            {activeTab === 'vat' ? (
              <VatGroupsTab
                canCreate={canCreateVat}
                canReadProducts={can('get', 'all', 'Product', '*')}
                canUpdate={canUpdateVat}
                onShowDeletedChange={(showDeleted) => change({ showDeleted }, true)}
                showDeleted={search.showDeleted}
              />
            ) : null}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
