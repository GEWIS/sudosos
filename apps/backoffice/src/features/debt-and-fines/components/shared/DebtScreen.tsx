import { useSession } from '@sudosos/api';
import {
  Button,
  EmptyState,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import {
  availableDebtTabs,
  DEBT_SCREEN_ROUTE,
  type DebtScreen as DebtScreenId,
  type DebtTab,
} from '../../hooks/access.pure';
import {
  parseDebtSearch,
  resolveDebtSearch,
  toDebtSearchParams,
  type DebtSearch,
} from '../../hooks/search.pure';
import type { DebtTabProps } from './tab-props';

const TYPED_FILTERS = ['from', 'till', 'name'] as const;

export interface DebtScreenProps {
  screen: DebtScreenId;
  tabs: Partial<Record<DebtTab, ComponentType<DebtTabProps>>>;
  start?: {
    label: string;
    icon: LucideIcon;
    to: '/debt-and-fines/fine-rounds/new' | '/administrative-costs/new';
  };
}

export function DebtScreen({ screen, tabs: components, start }: DebtScreenProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const { can } = useSession();
  const navigate = useNavigate();
  const tabs = availableDebtTabs(screen, can);
  const search = resolveDebtSearch(useSearch({ strict: false }) as Record<string, unknown>, tabs);
  const title = t(`screens.${screen}`);
  const trail = [
    { label: title, to: DEBT_SCREEN_ROUTE[screen], search: toDebtSearchParams(search) },
  ];

  function show(next: DebtSearch, replace = false) {
    void navigate({
      to: DEBT_SCREEN_ROUTE[screen],
      search: toDebtSearchParams(next) as never,
      resetScroll: false,
      replace,
    });
  }

  if (!search.tab) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={title} />
        <EmptyState
          description={t('noAccess.description')}
          title={t('noAccess.title', { screen: title })}
        />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid={screen}
      data-viewport-fit=""
    >
      <PageHeader
        actions={
          start ? (
            <Button asChild>
              <Link state={breadcrumbLinkState(trail)} to={start.to}>
                <start.icon aria-hidden="true" className="size-4" />
                {start.label}
              </Link>
            </Button>
          ) : undefined
        }
        className="min-h-10 shrink-0"
        title={title}
      />
      <Tabs
        className="lg:min-h-0 lg:flex-1"
        onValueChange={(tab) => show({ ...parseDebtSearch({ tab }), pageSize: search.pageSize })}
        value={search.tab}
        variant="underline"
      >
        <TabsList className="shrink-0">
          {tabs.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => {
          const Tab = components[tab];
          return (
            <TabsContent
              className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
              key={tab}
              value={tab}
            >
              {Tab && search.tab === tab ? (
                <Tab
                  onSearchChange={(patch) =>
                    show(
                      { ...search, page: 1, ...patch },
                      TYPED_FILTERS.some((key) => key in patch),
                    )
                  }
                  search={search}
                  trail={trail}
                />
              ) : null}
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}
