import type { PointOfSaleWithContainersResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Trash2, Unplug } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import {
  crumbKey,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import {
  DetailColumns,
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import {
  posErrorKey,
  toPosDetailSearchParams,
  type PosDetailSearch,
  type PosDetailTab,
} from '../hooks/pos.pure';
import { PosPairedDevices } from './PosPairedDevices';

export type PosDetailState = 'loading' | 'not-found' | 'error' | 'loaded';

export interface PointOfSaleDetailContentProps {
  state: PosDetailState;
  pointOfSale?: PointOfSaleWithContainersResponse;
  search: PosDetailSearch;
  tabs: readonly PosDetailTab[];
  canEdit?: boolean;
  canDelete?: boolean;
  isSaving?: boolean;
  isDeleting?: boolean;
  isUnpairing?: boolean;
  onTabChange: (tab: PosDetailTab) => void;
  onRetry: () => void;
  onUnpair?: () => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
  renderTab: (
    tab: PosDetailTab,
    trail: readonly BreadcrumbCrumb[],
    deleting: boolean,
  ) => ReactNode;
}

function DetailSkeleton({ breadcrumb }: { breadcrumb: ReactNode }) {
  const { t } = useTranslation();

  return (
    <DetailPage
      breadcrumb={breadcrumb}
      busy
      data-testid="pos-detail"
      status=""
      title={<DetailTitleSkeleton label={t('points-of-sale.title')} />}
      badge={<Skeleton className="h-6 w-24 rounded-full" />}
    >
      <div data-testid="pos-detail-skeleton">
        <div className="flex items-center gap-1 border-b border-border">
          <span className="-mb-px border-b-2 border-foreground px-3.5 py-2.5 text-sm font-medium text-foreground">
            {t('points-of-sale.detail.tabs.overview')}
          </span>
          <span className="-mb-px border-b-2 border-transparent px-3.5 py-2.5 text-sm font-medium text-muted-foreground">
            {t('points-of-sale.detail.tabs.associates')}
          </span>
        </div>
        <div className="mt-4">
          <DetailColumns
            rail={
              <Card>
                <CardHeader className="flex min-h-17 flex-row items-center pb-3">
                  <CardTitle>{t('points-of-sale.settings.title')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 pb-5">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-14" />
                    <Skeleton className="h-9 w-full rounded-lg" />
                  </div>
                  {[0, 1, 2].map((row) => (
                    <div className="space-y-2 border-t border-border/70 pt-4" key={row}>
                      <Skeleton className="h-4 w-44" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                  ))}
                </CardContent>
              </Card>
            }
            railLabel={t('points-of-sale.settings.title')}
          >
            <Card>
              <CardHeader className="flex min-h-17 flex-row items-center pb-3">
                <CardTitle>{t('points-of-sale.containers.title')}</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border/60 pb-5">
                {[0, 1, 2].map((row) => (
                  <div className="flex min-h-12 items-center justify-between gap-3" key={row}>
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                ))}
              </CardContent>
            </Card>
          </DetailColumns>
        </div>
      </div>
    </DetailPage>
  );
}

export function PointOfSaleDetailContent({
  state,
  pointOfSale,
  search,
  tabs,
  canEdit = false,
  canDelete = false,
  isSaving = false,
  isDeleting = false,
  isUnpairing = false,
  onTabChange,
  onRetry,
  onUnpair,
  onDelete,
  renderTab,
}: PointOfSaleDetailContentProps) {
  const { t } = useTranslation();
  const [unpairOpen, setUnpairOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [unpaired, setUnpaired] = useState(false);
  const [unpairError, setUnpairError] = useState<unknown>(null);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [leaving, setLeaving] = useState(false);
  const root: BreadcrumbCrumb = { label: t('points-of-sale.title'), to: '/points-of-sale' };
  const target = pointOfSale
    ? { to: '/points-of-sale/$posId', params: { posId: String(pointOfSale.id) } }
    : undefined;
  const currentKey = target ? crumbKey(target) : undefined;
  const trail = useBackofficeBreadcrumbTrail(root, currentKey);
  const activeTab = tabs.includes(search.tab) ? search.tab : 'overview';
  const fit = state === 'loaded' && activeTab === 'transactions';
  const nextTrail =
    pointOfSale && target
      ? extendBreadcrumbTrail(trail, {
          ...target,
          label: pointOfSale.name,
          search: toPosDetailSearchParams({ ...search, tab: activeTab }),
        })
      : trail;
  const breadcrumb = (
    <BackofficeBreadcrumb
      current={pointOfSale?.name}
      currentKey={currentKey}
      fallback={root}
      isLoading={state === 'loading'}
    />
  );

  if (state === 'loading') {
    return <DetailSkeleton breadcrumb={breadcrumb} />;
  }

  if (state === 'error') {
    return (
      <DetailPageFailed
        breadcrumb={breadcrumb}
        data-testid="pos-detail"
        message={t('points-of-sale.detail.errorDescription')}
        onRetry={onRetry}
        title={t('points-of-sale.detail.errorTitle')}
      />
    );
  }

  if (state === 'not-found' || !pointOfSale) {
    return (
      <DetailPageUnavailable
        back={
          <Button asChild size="sm" variant="outline">
            <Link to="/points-of-sale">{t('points-of-sale.actions.back')}</Link>
          </Button>
        }
        breadcrumb={breadcrumb}
        data-testid="pos-detail"
        description={t('points-of-sale.detail.notFoundDescription')}
        title={t('points-of-sale.detail.notFoundTitle')}
      />
    );
  }

  const deleting = isDeleting || leaving;

  function askUnpair() {
    setUnpaired(false);
    setUnpairError(null);
    setUnpairOpen(true);
  }

  async function confirmUnpair() {
    if (!onUnpair) return;
    try {
      await onUnpair();
      setUnpaired(true);
    } catch (failure) {
      setUnpairError(failure);
    }
    setUnpairOpen(false);
  }

  async function confirmDelete() {
    if (!onDelete) return;
    setDeleteError(null);
    setLeaving(true);
    try {
      await onDelete();
    } catch (error) {
      setLeaving(false);
      setDeleteError(error);
      setDeleteOpen(false);
    }
  }

  const actions: DetailAction[] = [
    ...(canEdit && onUnpair
      ? [
          {
            id: 'unpair',
            label: t('points-of-sale.actions.unpair'),
            icon: Unplug,
            tone: 'other' as const,
            disabled: isDeleting || isUnpairing,
            onSelect: askUnpair,
          },
        ]
      : []),
    ...(canDelete && onDelete
      ? [
          {
            id: 'delete',
            label: t('points-of-sale.actions.delete'),
            icon: Trash2,
            tone: 'destructive' as const,
            disabled: isDeleting || isSaving,
            onSelect: () => {
              setDeleteError(null);
              setDeleteOpen(true);
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <DetailPage
        actions={actions}
        badge={
          <Badge variant="neutral">
            {pointOfSale.useAuthentication
              ? t('points-of-sale.mode.selfService')
              : t('points-of-sale.mode.cashier')}
          </Badge>
        }
        breadcrumb={breadcrumb}
        data-testid="pos-detail"
        fit={fit}
        status={unpaired ? t('points-of-sale.unpair.done') : ''}
        title={pointOfSale.name}
      >
        {unpairError ? (
          <Alert variant="destructive">
            {t(`points-of-sale.errors.${posErrorKey(unpairError)}`)}
          </Alert>
        ) : null}
        {deleteError ? (
          <Alert variant="destructive">
            {t(`points-of-sale.errors.${posErrorKey(deleteError)}`)}
          </Alert>
        ) : null}
        <Tabs
          className={cn(fit && 'lg:min-h-0 lg:flex-1')}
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
              className={cn(entry === 'transactions' && 'flex flex-col lg:min-h-0 lg:flex-1')}
              key={entry}
              value={entry}
            >
              {renderTab(entry, nextTrail, deleting)}
            </TabsContent>
          ))}
        </Tabs>
      </DetailPage>

      {canEdit && onUnpair ? (
        <PosPairedDevices
          isUnpairing={isUnpairing}
          name={pointOfSale.name}
          onConfirm={confirmUnpair}
          onOpenChange={setUnpairOpen}
          open={unpairOpen}
        />
      ) : null}

      {canDelete && onDelete ? (
        <Dialog
          onOpenChange={(next) => (isDeleting ? undefined : setDeleteOpen(next))}
          open={deleteOpen}
        >
          <DialogContent closeLabel={t('app.close')}>
            <DialogHeader>
              <DialogTitle className="pr-8 leading-snug">
                {t('points-of-sale.delete.confirmTitle', { name: pointOfSale.name })}
              </DialogTitle>
              <DialogDescription>{t('points-of-sale.delete.confirmBody')}</DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button
                disabled={isDeleting}
                onClick={() => setDeleteOpen(false)}
                variant="outline"
              >
                {t('points-of-sale.actions.cancel')}
              </Button>
              <Button
                aria-busy={isDeleting || undefined}
                disabled={isDeleting}
                onClick={() => void confirmDelete()}
                variant="destructive"
              >
                {isDeleting
                  ? t('points-of-sale.actions.deleting')
                  : t('points-of-sale.delete.confirmAction')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
