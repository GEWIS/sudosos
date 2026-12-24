import { Button, EmptyState, PageHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '@sudosos/ui';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import type { TransactionsTransfersTab } from '../hooks/searchParams.pure';

export interface TransactionsTransfersWorkspaceContentProps {
  availableTabs: readonly TransactionsTransfersTab[];
  activeTab: TransactionsTransfersTab | null;
  canCreateTransfer: boolean;
  transactionsContent: ReactNode;
  transfersContent: ReactNode;
  trail?: readonly BreadcrumbCrumb[];
  onTabChange: (tab: TransactionsTransfersTab) => void;
  onOpenNewTransfer: () => void;
}

export function TransactionsTransfersWorkspaceContent({
  availableTabs,
  activeTab,
  canCreateTransfer,
  transactionsContent,
  transfersContent,
  trail = [],
  onTabChange,
  onOpenNewTransfer,
}: TransactionsTransfersWorkspaceContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const headerAction =
    activeTab === 'transfers' && canCreateTransfer ? (
      <Button onClick={onOpenNewTransfer} type="button">
        <Plus aria-hidden="true" className="size-4" />
        {t('actions.newTransfer')}
      </Button>
    ) : null;

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid="transactions-transfers-workspace"
      data-viewport-fit={activeTab !== null ? '' : undefined}
    >
      {trail[0] ? <BackofficeBreadcrumb fallback={trail[0]} /> : null}
      <PageHeader actions={headerAction} className="shrink-0" title={t('title')} />

      {activeTab === null ? (
        <EmptyState description={t('noAccess.description')} title={t('noAccess.title')} />
      ) : (
        <Tabs
          className="lg:min-h-0 lg:flex-1"
          onValueChange={(value) => onTabChange(value as TransactionsTransfersTab)}
          value={activeTab}
          variant="underline"
        >
          <TabsList className="-mb-px w-auto">
            {availableTabs.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {t(`tabs.${tab}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="transactions">
            {activeTab === 'transactions' ? transactionsContent : null}
          </TabsContent>
          <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="transfers">
            {activeTab === 'transfers' ? transfersContent : null}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
