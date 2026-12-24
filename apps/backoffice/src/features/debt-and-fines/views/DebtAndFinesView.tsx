import { useSession } from '@sudosos/api';
import { EmptyState, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@sudosos/ui';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { FinesTab } from '../components/fines/FinesTab';
import { AdministrativeCostsTab } from '../components/administrative-costs/AdministrativeCostsTab';
import { WriteOffsTab } from '../components/write-offs/WriteOffsTab';
import { availableDebtTabs, type DebtTab } from '../hooks/access.pure';
import {
  parseDebtSearch,
  resolveDebtSearch,
  toDebtSearchParams,
  type DebtSearch,
} from '../hooks/search.pure';
import type { DebtTabProps } from '../components/shared/tab-props';

const TYPED_FILTERS = ['from', 'till', 'name'] as const;

const TAB_COMPONENTS: Record<DebtTab, ComponentType<DebtTabProps>> = {
  fines: FinesTab,
  'write-offs': WriteOffsTab,
  'administrative-costs': AdministrativeCostsTab,
};

export function DebtAndFinesView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const { can } = useSession();
  const navigate = useNavigate();
  const tabs = availableDebtTabs(can);
  const search = resolveDebtSearch(useSearch({ strict: false }) as Record<string, unknown>, tabs);

  function show(next: DebtSearch, replace = false) {
    void navigate({
      to: '/debt-and-fines',
      search: toDebtSearchParams(next) as never,
      resetScroll: false,
      replace,
    });
  }

  if (!search.tab) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('title')} />
        <EmptyState description={t('noAccess.description')} title={t('noAccess.title')} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-testid="debt-and-fines">
      <PageHeader className="shrink-0" title={t('title')} />
      <Tabs
        className="lg:min-h-0 lg:flex-1"
        onValueChange={(tab) => show({ ...parseDebtSearch({ tab }), pageSize: search.pageSize })}
        value={search.tab}
        variant="underline"
      >
        <TabsList className="-mb-px w-auto overflow-x-auto">
          {tabs.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => {
          const Tab = TAB_COMPONENTS[tab];
          return (
            <TabsContent
              className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1"
              key={tab}
              value={tab}
            >
              {search.tab === tab ? (
                <Tab
                  onSearchChange={(patch) =>
                    show(
                      { ...search, page: 1, ...patch },
                      TYPED_FILTERS.some((key) => key in patch),
                    )
                  }
                  search={search}
                  trail={[
                    {
                      label: t(`tabs.${tab}`),
                      to: '/debt-and-fines',
                      search: toDebtSearchParams(search),
                    },
                  ]}
                />
              ) : null}
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}
