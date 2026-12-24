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
  EmptyState,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@sudosos/ui';
import { Link, useLocation, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  BackofficeBreadcrumb,
  useBackofficeBreadcrumbTrail,
} from '../../../layouts/BackofficeBreadcrumb';
import { crumbKey, extendBreadcrumbTrail } from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { InvoiceEntriesTab, type InvoiceSources } from '../components/detail/InvoiceEntriesTab';
import { InvoiceHeader, type InvoiceAction } from '../components/detail/InvoiceHeader';
import { InvoiceOverviewTab } from '../components/detail/InvoiceOverviewTab';
import { SummaryRow } from '../components/detail/InvoiceSummaryCard';
import { INVOICE_FIELDS } from '../components/InvoiceFields';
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

const SKELETON_ACTIONS = [
  { label: 'download', bordered: true },
  { label: 'mark.SENT', bordered: false },
  { label: 'mark.PAID', bordered: true },
  { label: 'cancel', bordered: true },
] as const;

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
}: InvoiceWorkspaceProps) {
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

  async function save(values: EditInvoiceFormValues) {
    const edited = FIELD_NAMES.filter((name) => dirtyFields[name]);
    const patch = toUpdateInvoiceRequest(values, edited);
    if (!patch || !(await onSave(patch))) return;
    for (const name of edited) form.resetField(name, { defaultValue: values[name] });
  }

  return (
    <div className={cn('flex flex-col gap-3', FITTED)}>
      <UnsavedChangesGuard dirty={dirty} />
      <InvoiceHeader
        actionError={actionError}
        busy={busy}
        canDelete={canDelete}
        canUpdate={canUpdate}
        dirty={dirty}
        invoice={invoice}
        onCancel={onCancel}
        onChangeState={onChangeState}
        pdf={pdf}
      />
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
  );
}

function InvoiceDetailSkeleton() {
  const { t } = useTranslation();
  const tabClass = 'inline-flex items-center border-b-2 px-3.5 py-2.5 text-sm font-medium -mb-px';

  return (
    <div
      aria-busy="true"
      className={cn('flex flex-col gap-3', FITTED)}
      data-testid="invoice-detail-skeleton"
    >
      <header className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-start lg:gap-x-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 sm:min-h-10 lg:flex-1 lg:basis-72">
          <h1 className="text-2xl font-bold leading-tight tracking-[-0.025em] text-foreground sm:text-3xl">
            <span className="sr-only">{t('invoices.detail.title')}</span>
            <Skeleton className="block h-[1lh] w-48" />
          </h1>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
        <div className="flex shrink-0 flex-col gap-1 lg:items-end">
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {SKELETON_ACTIONS.map(({ label, bordered }) => (
              <Skeleton className="rounded-lg" key={label}>
                <span
                  className={cn(
                    'invisible flex h-10 items-center pr-4 pl-10 text-sm font-medium',
                    bordered && 'border',
                  )}
                >
                  {t(`invoices.detail.actions.${label}`)}
                </span>
              </Skeleton>
            ))}
          </div>
          <p className="min-h-4 text-xs" />
        </div>
      </header>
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
    </div>
  );
}

export function InvoiceDetailFrame(props: InvoiceDetailFrameProps) {
  const { t } = useTranslation();
  const fromTodo = useLocation({
    select: (location) => location.state.fromTodo === true,
  });
  const fallback = { label: t('invoices.title'), to: '/invoices' };
  const fit = props.state === 'ready' || props.state === 'loading';

  return (
    <div
      className={cn('flex flex-col gap-3', fit && FITTED)}
      data-testid="invoice-detail-root"
      data-viewport-fit={fit ? '' : undefined}
    >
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
      {props.state === 'loading' ? (
        <InvoiceDetailSkeleton />
      ) : props.state === 'notFound' ? (
        <div className="flex flex-col gap-4">
          <PageHeader title={t('invoices.detail.notFoundTitle')} />
          <EmptyState
            action={
              <Button asChild variant="outline">
                <Link to="/invoices">{t('invoices.detail.backToInvoices')}</Link>
              </Button>
            }
            description={t('invoices.detail.notFoundBody')}
            title={t('invoices.detail.notFoundTitle')}
          />
        </div>
      ) : props.state === 'failed' ? (
        <div className="flex flex-col gap-4">
          <PageHeader title={t('invoices.detail.title')} />
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('invoices.detail.loadError')}</span>
              <Button onClick={props.onRetry} size="sm" variant="outline">
                {t('invoices.actions.retry')}
              </Button>
            </div>
          </Alert>
        </div>
      ) : props.state === 'noAccess' ? (
        <div className="flex flex-col gap-4">
          <PageHeader title={t('invoices.detail.title')} />
          <Alert variant="info">{t('invoices.detail.noAccess')}</Alert>
        </div>
      ) : (
        <InvoiceWorkspace key={props.invoice.id} {...props} />
      )}
    </div>
  );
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
