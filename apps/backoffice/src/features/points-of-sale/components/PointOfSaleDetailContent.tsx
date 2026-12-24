import type { PointOfSaleWithContainersResponse } from '@sudosos/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  crumbKey,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import {
  personName,
  toPosDetailSearchParams,
  type PosDetailSearch,
  type PosDetailTab,
} from '../hooks/pos.pure';
import { LoadFailed } from './LoadFailed';

export type PosDetailState = 'loading' | 'not-found' | 'error' | 'loaded';

export interface PointOfSaleDetailContentProps {
  state: PosDetailState;
  pointOfSale?: PointOfSaleWithContainersResponse;
  search: PosDetailSearch;
  tabs: readonly PosDetailTab[];
  canOpenUsers: boolean;
  onTabChange: (tab: PosDetailTab) => void;
  onRetry: () => void;
  renderTab: (tab: PosDetailTab, trail: readonly BreadcrumbCrumb[]) => ReactNode;
}

const TITLE =
  'min-w-0 text-2xl font-bold leading-tight tracking-[-0.025em] wrap-anywhere text-foreground sm:text-3xl';

const FITTED = 'lg:min-h-0 lg:flex-1';
const SCROLL_PANEL = 'relative rounded-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto';

function DetailSkeleton() {
  const { t } = useTranslation();

  return (
    <div
      aria-busy="true"
      className={cn('flex flex-col gap-4', FITTED)}
      data-testid="pos-detail-skeleton"
    >
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
        <h1 className={TITLE}>
          <span className="sr-only">{t('points-of-sale.title')}</span>
          <Skeleton className="block h-[1lh] w-56" />
        </h1>
        <Skeleton className="h-6 w-24 rounded-full" />
      </header>
      <div className={cn('flex flex-col', FITTED)}>
        <div className="flex shrink-0 items-center gap-1 border-b border-border">
          <span className="-mb-px border-b-2 border-foreground px-3.5 py-2.5 text-sm font-medium text-foreground">
            {t('points-of-sale.detail.tabs.overview')}
          </span>
          <span className="-mb-px border-b-2 border-transparent px-3.5 py-2.5 text-sm font-medium text-muted-foreground">
            {t('points-of-sale.detail.tabs.associates')}
          </span>
        </div>
        <div
          className={cn(
            'mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start',
            SCROLL_PANEL,
          )}
        >
          <Card>
            <CardHeader className="flex min-h-17 flex-row items-center pb-3">
              <CardTitle>{t('points-of-sale.containers.title')}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-border/60 pb-5">
              {[0, 1, 2].map((row) => (
                <div
                  className="flex min-h-12 items-center justify-between gap-3"
                  key={row}
                >
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex min-h-17 flex-row items-center pb-3">
              <CardTitle>{t('points-of-sale.settings.title')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pb-5">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-9 w-full rounded-lg" />
              </div>
              {[0, 1, 2].map((row) => (
                <div className="space-y-2 border-t border-border/70 pt-3" key={row}>
                  <Skeleton className="h-4 w-44" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function PointOfSaleDetailContent({
  state,
  pointOfSale,
  search,
  tabs,
  canOpenUsers,
  onTabChange,
  onRetry,
  renderTab,
}: PointOfSaleDetailContentProps) {
  const { t } = useTranslation();
  const root: BreadcrumbCrumb = { label: t('points-of-sale.title'), to: '/points-of-sale' };
  const target = pointOfSale
    ? { to: '/points-of-sale/$posId', params: { posId: String(pointOfSale.id) } }
    : undefined;
  const currentKey = target ? crumbKey(target) : undefined;
  const trail = useBackofficeBreadcrumbTrail(root, currentKey);
  const activeTab = tabs.includes(search.tab) ? search.tab : 'overview';
  const fit = state === 'loaded' || state === 'loading';
  const nextTrail =
    pointOfSale && target
      ? extendBreadcrumbTrail(trail, {
          ...target,
          label: pointOfSale.name,
          search: toPosDetailSearchParams({ ...search, tab: activeTab }),
        })
      : trail;

  return (
    <div
      className={cn('flex flex-col gap-3', fit && FITTED)}
      data-testid="pos-detail"
      data-viewport-fit={fit ? '' : undefined}
    >
      <BackofficeBreadcrumb
        current={pointOfSale?.name}
        currentKey={currentKey}
        fallback={root}
        isLoading={state === 'loading'}
      />

      {state === 'loading' ? (
        <DetailSkeleton />
      ) : state === 'error' ? (
        <LoadFailed onRetry={onRetry} title={t('points-of-sale.detail.errorTitle')} />
      ) : state === 'not-found' || !pointOfSale ? (
        <EmptyState
          action={
            <Button asChild size="sm" variant="outline">
              <Link to="/points-of-sale">{t('points-of-sale.actions.back')}</Link>
            </Button>
          }
          description={t('points-of-sale.detail.notFoundDescription')}
          title={t('points-of-sale.detail.notFoundTitle')}
        />
      ) : (
        <div className={cn('flex flex-col gap-4', FITTED)}>
          <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10">
            <h1 className={TITLE}>{pointOfSale.name}</h1>
            <Badge variant="neutral">
              {pointOfSale.useAuthentication
                ? t('points-of-sale.mode.selfService')
                : t('points-of-sale.mode.cashier')}
            </Badge>
            <span className="text-sm text-muted-foreground">
              {t('points-of-sale.detail.ownedBy')}{' '}
              {canOpenUsers ? (
                <Link
                  className="rounded-sm font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                  params={{ userId: String(pointOfSale.owner.id) }}
                  state={breadcrumbLinkState(nextTrail)}
                  to="/users/$userId"
                >
                  {personName(pointOfSale.owner)}
                </Link>
              ) : (
                personName(pointOfSale.owner)
              )}
            </span>
          </header>
          <Tabs
            className={FITTED}
            onValueChange={(value) => {
              const next = tabs.find((entry) => entry === value);
              if (next) onTabChange(next);
            }}
            value={activeTab}
            variant="underline"
          >
            <TabsList className="shrink-0">
              {tabs.map((entry) => (
                <TabsTrigger key={entry} value={entry}>
                  {t(`points-of-sale.detail.tabs.${entry}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            {tabs.map((entry) => (
              <TabsContent
                className={entry === 'transactions' ? cn('flex flex-col', FITTED) : SCROLL_PANEL}
                data-testid={`pos-${entry}-panel`}
                key={entry}
                value={entry}
              >
                {renderTab(entry, nextTrail)}
              </TabsContent>
            ))}
          </Tabs>
        </div>
      )}
    </div>
  );
}
