import { zodResolver } from '@hookform/resolvers/zod';
import {
  ApiError,
  useDeleteInvoice,
  useInvoice,
  useInvoiceTransactions,
  useSession,
  useUpdateInvoice,
  type InvoiceResponse,
  type UpdateInvoiceRequest,
} from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link, useLocation, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Ban, CheckCircle2, Download, Send } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey, extendBreadcrumbTrail } from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import {
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../lib/DetailPage';
import { CancelInvoiceDialog } from '../components/detail/CancelInvoiceDialog';
import { InvoiceEntriesTab, type InvoiceSources } from '../components/detail/InvoiceEntriesTab';
import { useInvoiceHeader, type InvoiceAction } from '../hooks/useInvoiceHeader';
import { InvoiceOverviewTab } from '../components/detail/InvoiceOverviewTab';
import { SummaryRow } from '../components/detail/InvoiceSummaryCard';
import { INVOICE_FIELDS } from '../components/InvoiceFields';
import { InvoiceStateBadge } from '../components/InvoiceStateBadge';
import { invoiceErrorKey, type InvoiceErrorKey } from '../hooks/detail.pure';
import {
  editInvoiceSchema,
  toInvoiceFormValues,
  toUpdateInvoiceRequest,
  type EditInvoiceFormValues,
} from '../hooks/forms.pure';
import { canEditInvoice } from '../hooks/invoice-state.pure';
import {
  parseInvoiceDetailSearch,
  parseInvoiceId,
  toInvoiceDetailSearchParams,
  type InvoiceDetailTab,
} from '../hooks/search.pure';
import { useInvoicePdf, type InvoicePdfControl } from '../hooks/useInvoicePdf';

const FIELD_NAMES = INVOICE_FIELDS.map((field) => field.name);

const FITTED = 'lg:min-h-0 lg:flex-1';
const OVERVIEW_PANEL = 'relative rounded-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto';

const LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

const SUMMARY_ROWS = [
  'recipient.label',
  'detail.summary.customerNumber',
  'detail.summary.sequenceNumber',
  'detail.summary.issueDate',
  'detail.summary.dueDate',
  'detail.summary.status',
  'detail.summary.changedBy',
  'detail.summary.transfer',
] as const;

interface InvoiceWorkspaceProps {
  invoice: InvoiceResponse;
  canUpdate: boolean;
  canDelete: boolean;
  canLookUp: boolean;
  tab: InvoiceDetailTab;
  busy: InvoiceAction | null;
  actionError: InvoiceErrorKey | null;
  pdf: InvoicePdfControl;
  sources: InvoiceSources;
  onTabChange: (tab: InvoiceDetailTab) => void;
  onSave: (body: UpdateInvoiceRequest) => Promise<boolean>;
  onChangeState: (state: 'SENT' | 'PAID') => void;
  onCancel: () => Promise<boolean>;
}

export type InvoiceDetailFrameProps =
  | ({ state: 'ready' } & InvoiceWorkspaceProps)
  | { state: 'loading' }
  | { state: 'notFound' }
  | { state: 'noAccess' }
  | { state: 'failed'; onRetry: () => void };

function invoiceCrumbKey(invoiceId: number): string {
  return crumbKey({ to: '/invoices/$invoiceId', params: { invoiceId: String(invoiceId) } });
}

function InvoiceWorkspace({
  invoice,
  canUpdate,
  canDelete,
  canLookUp,
  tab,
  busy,
  actionError,
  pdf,
  sources,
  onTabChange,
  onSave,
  onChangeState,
  onCancel,
  breadcrumb,
}: InvoiceWorkspaceProps & { breadcrumb: ReactNode }) {
  const { t } = useTranslation();
  const defaultsNotSaved = useLocation({
    select: (location) => location.state.invoiceDefaultsFailed === true,
  });
  const trail = useBackofficeBreadcrumbTrail(
    { label: t('invoices.title'), to: '/invoices' },
    invoiceCrumbKey(invoice.id),
  );
  const state = invoice.currentState.state;
  const editable = canUpdate && canEditInvoice(state);
  const initial = toInvoiceFormValues(invoice);
  const form = useForm<EditInvoiceFormValues>({
    resolver: zodResolver(editInvoiceSchema),
    defaultValues: initial,
    values: initial,
    resetOptions: { keepDirtyValues: true },
  });
  const lockedForm = useForm<EditInvoiceFormValues>({ defaultValues: initial, values: initial });
  const { isDirty, dirtyFields } = form.formState;
  const dirty = editable && isDirty;
  const dropped = !editable && isDirty;
  const { actions, status, titleRef, cancelOpen, onCancelOpenChange, cancelTriggerRef } =
    useInvoiceHeader({
      invoice,
      canUpdate,
      canDelete,
      dirty,
      busy,
      pdf,
      onChangeState,
    });

  async function save(values: EditInvoiceFormValues) {
    const edited = FIELD_NAMES.filter((name) => dirtyFields[name]);
    const patch = toUpdateInvoiceRequest(values, edited);
    if (!patch || !(await onSave(patch))) return;
    for (const name of edited) form.resetField(name, { defaultValue: values[name] });
  }

  return (
    <>
      <DetailPage
        actions={actions}
        badge={<InvoiceStateBadge state={state} />}
        breadcrumb={breadcrumb}
        busy={busy !== null}
        data-testid="invoice-detail-root"
        fit
        status={status}
        title={invoice.reference || `#${invoice.id}`}
        titleRef={titleRef}
      >
        <div className={cn('flex flex-col gap-3', FITTED)}>
          <UnsavedChangesGuard dirty={dirty} />
          {actionError ? (
            <Alert variant="destructive">{t(`invoices.detail.errors.${actionError}`)}</Alert>
          ) : null}
          {pdf.error ? (
            <Alert variant="destructive">{t(`invoices.detail.pdf.errors.${pdf.error}`)}</Alert>
          ) : null}
          {defaultsNotSaved ? (
            <Alert className="shrink-0" variant="warning">
              {t('invoices.detail.defaultsNotSaved')}
            </Alert>
          ) : null}
          {dropped ? (
            <Alert className="shrink-0" variant="warning">
              {t('invoices.detail.unsavedDropped')}
            </Alert>
          ) : null}
          <Tabs
            className={FITTED}
            data-testid="invoice-detail-tabs"
            onValueChange={(value) => onTabChange(value === 'entries' ? 'entries' : 'overview')}
            value={tab}
            variant="underline"
          >
            <TabsList className="shrink-0">
              <TabsTrigger value="overview">{t('invoices.detail.tabs.overview')}</TabsTrigger>
              <TabsTrigger value="entries">{t('invoices.detail.tabs.entries')}</TabsTrigger>
            </TabsList>
            <TabsContent
              className={OVERVIEW_PANEL}
              data-testid="invoice-overview-panel"
              value="overview"
            >
              <InvoiceOverviewTab
                canLookUp={canLookUp}
                editable={editable}
                form={editable ? form : lockedForm}
                invoice={invoice}
                key={String(editable)}
                onSubmit={(event) => void form.handleSubmit(save)(event)}
                readOnlyReason={
                  state !== 'CREATED'
                    ? t(`invoices.detail.readOnly.${state}`)
                    : canUpdate
                      ? null
                      : t('invoices.detail.readOnly.permission')
                }
                recipientTrail={extendBreadcrumbTrail(trail, {
                  label: invoice.reference || `#${invoice.id}`,
                  to: '/invoices/$invoiceId',
                  params: { invoiceId: String(invoice.id) },
                })}
                saving={busy === 'save'}
              />
            </TabsContent>
            <TabsContent
              className="flex flex-col data-[state=inactive]:hidden lg:min-h-0 lg:flex-1"
              value="entries"
            >
              <InvoiceEntriesTab invoice={invoice} sources={sources} />
            </TabsContent>
          </Tabs>
        </div>
      </DetailPage>
      {canDelete ? (
        <CancelInvoiceDialog
          invoice={invoice}
          onConfirm={onCancel}
          onOpenChange={onCancelOpenChange}
          open={cancelOpen}
          pending={busy === 'cancel'}
          titleRef={titleRef}
          triggerRef={cancelTriggerRef}
        />
      ) : null}
    </>
  );
}

function InvoiceDetailSkeleton() {
  const { t } = useTranslation();
  const tabClass = 'inline-flex items-center border-b-2 px-3.5 py-2.5 text-sm font-medium -mb-px';

  return (
    <div className={cn('flex flex-col', FITTED)} data-testid="invoice-detail-tabs">
      <div className="flex w-full shrink-0 items-center gap-1 border-b border-border text-muted-foreground">
        <span className={`${tabClass} border-accent-text text-foreground`}>
          {t('invoices.detail.tabs.overview')}
        </span>
        <span className={`${tabClass} border-transparent`}>
          {t('invoices.detail.tabs.entries')}
        </span>
      </div>
      <div
        className={cn(
          'mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start',
          OVERVIEW_PANEL,
        )}
      >
        <Card data-testid="invoice-form-card">
          <CardHeader className="pb-3">
            <CardTitle>{t('invoices.detail.form.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pb-5">
            <div className="grid gap-3 sm:grid-cols-2">
              {INVOICE_FIELDS.map(({ name, wide }) => (
                <div
                  className={wide ? 'flex flex-col gap-1 sm:col-span-2' : 'flex flex-col gap-1'}
                  key={name}
                >
                  <span className="text-sm font-medium leading-none">
                    {t(`invoices.detail.form.${name}`)}
                  </span>
                  <Skeleton className="h-9 w-full rounded-lg" />
                </div>
              ))}
            </div>
            <div className="flex justify-end border-t border-border/70 pt-3">
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
          </CardContent>
        </Card>
        <Card data-testid="invoice-summary-card">
          <CardHeader className="pb-3">
            <CardTitle>{t('invoices.detail.summary.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pb-5 text-sm">
            <dl className="space-y-1.5">
              {SUMMARY_ROWS.map((row) => (
                <SummaryRow key={row} label={t(`invoices.${row}`)}>
                  <Skeleton className="h-4 w-24" />
                </SummaryRow>
              ))}
            </dl>
            <Skeleton className="h-20 w-full" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function InvoiceDetailFrame(props: InvoiceDetailFrameProps) {
  const { t } = useTranslation();
  const fromTodo = useLocation({
    select: (location) => location.state.fromTodo === true,
  });
  const fallback = { label: t('invoices.title'), to: '/invoices' };
  const loadingActions: DetailAction[] = [
    {
      id: 'download',
      label: t('invoices.detail.actions.download'),
      icon: Download,
      tone: 'safe',
      onSelect: () => {},
      disabled: true,
    },
    {
      id: 'state-SENT',
      label: t('invoices.detail.actions.mark.SENT'),
      icon: Send,
      tone: 'primary',
      onSelect: () => {},
      disabled: true,
    },
    {
      id: 'state-PAID',
      label: t('invoices.detail.actions.mark.PAID'),
      icon: CheckCircle2,
      tone: 'other',
      onSelect: () => {},
      disabled: true,
    },
    {
      id: 'cancel',
      label: t('invoices.detail.actions.cancel'),
      icon: Ban,
      tone: 'destructive',
      onSelect: () => {},
      disabled: true,
    },
  ];
  const breadcrumb = (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
      <BackofficeBreadcrumb
        current={
          props.state === 'ready'
            ? props.invoice.reference || `#${props.invoice.id}`
            : undefined
        }
        currentKey={props.state === 'ready' ? invoiceCrumbKey(props.invoice.id) : undefined}
        fallback={fallback}
        isLoading={props.state === 'loading'}
      />
      {fromTodo ? (
        <Button asChild size="sm" variant="outline">
          <Link search={{ tab: 'todo' } as never} to="/invoices">
            {t('invoices.detail.backToTodo')}
          </Link>
        </Button>
      ) : null}
    </div>
  );
  const back = (
    <Button asChild variant="outline">
      <Link to="/invoices">{t('invoices.detail.backToInvoices')}</Link>
    </Button>
  );

  if (props.state === 'loading') {
    return (
      <DetailPage
        actions={loadingActions}
        badge={<Skeleton className="h-6 w-16 rounded-full" />}
        breadcrumb={breadcrumb}
        busy
        data-testid="invoice-detail-skeleton"
        fit
        status=""
        title={<DetailTitleSkeleton label={t('invoices.detail.title')} />}
      >
        <InvoiceDetailSkeleton />
      </DetailPage>
    );
  }
  if (props.state === 'notFound') {
    return (
      <DetailPageUnavailable
        back={back}
        breadcrumb={breadcrumb}
        description={t('invoices.detail.notFoundBody')}
        title={t('invoices.detail.notFoundTitle')}
      />
    );
  }
  if (props.state === 'failed') {
    return (
      <DetailPageFailed
        breadcrumb={breadcrumb}
        message={t('invoices.detail.loadError')}
        onRetry={props.onRetry}
        title={t('invoices.detail.title')}
      />
    );
  }
  if (props.state === 'noAccess') {
    return (
      <DetailPageUnavailable
        back={back}
        breadcrumb={breadcrumb}
        description={t('invoices.detail.noAccess')}
        title={t('invoices.detail.title')}
      />
    );
  }
  return <InvoiceWorkspace breadcrumb={breadcrumb} key={props.invoice.id} {...props} />;
}

function InvoiceDetail({ invoiceId }: { invoiceId: number | null }) {
  const { can } = useSession();
  const navigate = useNavigate();
  const search = parseInvoiceDetailSearch(useSearch({ strict: false }) as Record<string, unknown>);

  const canGet = can('get', 'all', 'Invoice', '*');
  const query = useInvoice(invoiceId ?? 0, invoiceId !== null && canGet);
  const invoice = query.data;
  const canListSources = can('get', 'all', 'Transaction', '*');
  const showSources =
    canListSources && invoice !== undefined && invoice.currentState.state !== 'DELETED';
  const transactions = useInvoiceTransactions(invoiceId ?? 0, showSources);

  const update = useUpdateInvoice(invoiceId ?? 0);
  const remove = useDeleteInvoice(invoiceId ?? 0);
  const pdf = useInvoicePdf();
  const [busy, setBusy] = useState<InvoiceAction | null>(null);
  const [actionError, setActionError] = useState<InvoiceErrorKey | null>(null);
  const busyRef = useRef(false);

  async function run(action: InvoiceAction, mutate: () => Promise<unknown>): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(action);
    setActionError(null);
    try {
      await mutate();
      return true;
    } catch (error) {
      setActionError(invoiceErrorKey(error));
      void query.refetch();
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  const notFound =
    invoiceId === null ||
    (!invoice && query.error instanceof ApiError && query.error.status === 404);
  if (notFound) return <InvoiceDetailFrame state="notFound" />;
  if (!canGet) return <InvoiceDetailFrame state="noAccess" />;
  if (!invoice) {
    return query.isError ? (
      <InvoiceDetailFrame onRetry={() => void query.refetch()} state="failed" />
    ) : (
      <InvoiceDetailFrame state="loading" />
    );
  }

  const sources: InvoiceSources = !showSources
    ? { state: 'hidden' }
    : transactions.data
      ? { state: 'loaded', transactions: transactions.data }
      : transactions.isError
        ? { state: 'failed', onRetry: () => void transactions.refetch() }
        : { state: 'loading' };

  return (
    <InvoiceDetailFrame
      actionError={actionError}
      busy={busy}
      canDelete={can('delete', 'all', 'Invoice', '*')}
      canLookUp={LOOKUP_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute))}
      canUpdate={can('update', 'all', 'Invoice', '*')}
      invoice={invoice}
      onCancel={() => run('cancel', () => remove.mutateAsync({ path: { id: invoice.id } }))}
      onChangeState={(next) =>
        void run('state', () =>
          update.mutateAsync({ path: { id: invoice.id }, body: { state: next } }),
        )
      }
      onSave={(body) => run('save', () => update.mutateAsync({ path: { id: invoice.id }, body }))}
      onTabChange={(tab) =>
        void navigate({
          to: '/invoices/$invoiceId',
          params: { invoiceId: String(invoice.id) },
          search: toInvoiceDetailSearchParams({ tab }),
          state: (previous) => previous,
          replace: true,
          ignoreBlocker: true,
        })
      }
      pdf={pdf}
      sources={sources}
      state="ready"
      tab={search.tab}
    />
  );
}

export function InvoiceDetailView() {
  const params = useParams({ strict: false }) as { invoiceId?: string };
  const invoiceId = parseInvoiceId(params.invoiceId);
  return <InvoiceDetail invoiceId={invoiceId} key={invoiceId ?? 'invalid'} />;
}
