import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreateInvoice,
  useEligibleInvoiceTransactions,
  useInvoiceAccountsToInvoice,
  useInvoiceUserDefaults,
  useLatestInvoice,
  usePreviewInvoicePdf,
  useSession,
  useUpsertInvoiceUserDefaults,
  useUser,
  type BalanceResponse,
  type CreateInvoiceRequest,
  type InvoiceResponseTypes,
  type InvoiceUserResponse,
  type TransactionResponse,
  type UpdateInvoiceUserRequest,
  type UserResponse,
} from '@sudosos/api';
import { Alert, Button, cn, PageHeader } from '@sudosos/ui';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb, useBackofficeBreadcrumbTrail } from '../../../layouts/BackofficeBreadcrumb';
import { extendBreadcrumbTrail } from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { BillingDetailsForm } from '../components/create/BillingDetailsForm';
import { EligibleTransactionsCard, type EligibleState } from '../components/create/EligibleTransactionsCard';
import { InvoiceTotalsCard, type CreateProblem } from '../components/create/InvoiceTotalsCard';
import { PdfPreviewDialog } from '../components/create/PdfPreviewDialog';
import { RecipientPicker } from '../components/create/RecipientPicker';
import { DayInput } from '../components/DayInput';
import { createErrorKey, previewErrorKey, sortPurchases } from '../hooks/create.pure';
import {
  amsterdamToday,
  dayStartIso,
  formatDate,
  startOfMonth,
  tillDayToExclusiveIso,
} from '../hooks/days.pure';
import { createInvoiceSchema, toCreateInvoiceRequest, type CreateInvoiceFormValues } from '../hooks/forms.pure';
import { defaultRangeForRecipient, presetRange, type DatePreset } from '../hooks/heatmap.pure';
import { recipientName } from '../hooks/recipient.pure';
import { parseInvoiceCreateSearch } from '../hooks/search.pure';
import { linesFromTransactions, vatTotals } from '../hooks/vat.pure';

declare module '@tanstack/react-router' {
  interface HistoryState {
    invoiceDefaultsFailed?: boolean;
    fromTodo?: boolean;
  }
}

const LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

const ADDRESS_FIELDS = ['street', 'postalCode', 'city', 'country'] as const;

const RECIPIENT_FIELDS = ['addressee', 'attention', ...ADDRESS_FIELDS] as const;

export interface InvoicePeriod {
  from: string;
  till: string;
}

export interface InvoiceCreateFrameProps {
  recipient: UserResponse | null;
  onRecipientChange: (recipient: UserResponse | null) => void;
  period: InvoicePeriod;
  onPeriodChange: (period: InvoicePeriod) => void;
  activePreset?: DatePreset | null;
  onApplyPreset?: (preset: DatePreset) => void;
  latestRecipientInvoice?: InvoiceResponseTypes | null;
  latestReference?: string | null;
  todoAccounts?: readonly BalanceResponse[];
  onQuickPick?: (userId: number) => void;
  eligible: EligibleState;
  onRefresh: () => void;
  defaults: InvoiceUserResponse | null | undefined;
  defaultsFailed: boolean;
  onRetryDefaults: () => void;
  canUpdateDefaults: boolean;
  onPreview: (request: CreateInvoiceRequest) => Promise<Blob>;
  onCreate: (request: CreateInvoiceRequest, saveDefaults: UpdateInvoiceUserRequest | null) => Promise<void>;
}

function blankValues(today: string): CreateInvoiceFormValues {
  return {
    reference: '',
    date: today,
    description: '',
    addressee: '',
    attention: '',
    street: '',
    postalCode: '',
    city: '',
    country: '',
  };
}

function prefilledValues(
  recipient: UserResponse | null,
  defaults: InvoiceUserResponse | null | undefined,
): Partial<CreateInvoiceFormValues> {
  if (recipient?.type !== 'INVOICE') return {};
  return {
    addressee: recipientName(recipient),
    ...(defaults ? Object.fromEntries(ADDRESS_FIELDS.map((name) => [name, defaults[name] ?? ''])) : {}),
  };
}

function PageShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <BackofficeBreadcrumb fallback={{ label: t('invoices.title'), to: '/invoices' }} />
      <PageHeader title={t('invoices.create.title')} />
      {children}
    </div>
  );
}

export function InvoiceCreateFrame({
  recipient,
  onRecipientChange,
  period,
  onPeriodChange,
  activePreset = null,
  onApplyPreset,
  latestRecipientInvoice = null,
  latestReference = null,
  todoAccounts = [],
  onQuickPick,
  eligible,
  onRefresh,
  defaults,
  defaultsFailed,
  onRetryDefaults,
  canUpdateDefaults,
  onPreview,
  onCreate,
}: InvoiceCreateFrameProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const trail = useBackofficeBreadcrumbTrail({ label: t('invoices.title'), to: '/invoices' });

  const [blank] = useState(() => blankValues(amsterdamToday()));
  const form = useForm<CreateInvoiceFormValues>({
    resolver: zodResolver(createInvoiceSchema),
    mode: 'onTouched',
    defaultValues: blank,
    values: { ...blank, ...prefilledValues(recipient, defaults) },
    resetOptions: { keepDirtyValues: true, keepTouched: true },
  });
  const { isDirty } = form.formState;
  const values = useWatch({ control: form.control });

  const scope = `${recipient?.id ?? ''}|${period.from}|${period.till}`;
  const [selection, setSelection] = useState({ scope, ids: new Set<number>() as ReadonlySet<number> });
  const [saveFor, setSaveFor] = useState<number | null>(null);
  const [problem, setProblem] = useState<CreateProblem | null>(null);
  const [preview, setPreview] = useState<Blob | null>(null);
  const [busy, setBusy] = useState<'create' | 'preview' | null>(null);
  const [submitted, setSubmitted] = useState<readonly TransactionResponse[] | null>(null);
  const busyRef = useRef(false);

  const selectAll = useCallback((ids: ReadonlySet<number>) => setSelection((current) => ({ ...current, ids })), []);
  const toggle = useCallback((purchaseId: number) => {
    if (busyRef.current) return;
    setSelection((current) => {
      const ids = new Set(current.ids);
      if (!ids.delete(purchaseId)) ids.add(purchaseId);
      return { ...current, ids };
    });
  }, []);

  const shown: EligibleState = submitted
    ? { state: 'loaded', transactions: submitted, checking: false, refreshFailed: false }
    : eligible;
  const listed = shown.state === 'loaded' ? shown.transactions : null;
  const chosen = listed?.filter((transaction) => selection.ids.has(transaction.id)) ?? [];
  if (selection.scope !== scope) {
    setSelection({ scope, ids: new Set() });
    setProblem(null);
  } else if (listed && chosen.length !== selection.ids.size) {
    setSelection({ scope, ids: new Set(chosen.map((transaction) => transaction.id)) });
  }

  const parsed = createInvoiceSchema.safeParse(values);
  const missing = chosen.length === 0 ? 'selection' : parsed.success ? null : 'fields';
  const invoiceAccount = recipient?.type === 'INVOICE' ? recipient : null;
  const canSaveDefaults = canUpdateDefaults && defaults !== undefined && !defaultsFailed;
  const save = canSaveDefaults && saveFor === invoiceAccount?.id;

  function resetRecipientFields() {
    for (const name of RECIPIENT_FIELDS) form.resetField(name, { defaultValue: '' });
    setSaveFor(null);
  }

  function changeRecipient(next: UserResponse | null) {
    resetRecipientFields();
    onRecipientChange(next);
  }

  function handleQuickPick(userId: number) {
    resetRecipientFields();
    onQuickPick?.(userId);
  }

  const presets: readonly DatePreset[] = latestRecipientInvoice
    ? ['all', 'sinceLast', 'thisMonth', 'lastMonth', 'last90']
    : ['all', 'thisMonth', 'lastMonth', 'last90'];

  async function submit(action: 'create' | 'preview') {
    if (busyRef.current || !recipient || missing !== null || !parsed.success) return;
    busyRef.current = true;
    setBusy(action);
    setProblem(null);
    if (action === 'create') setSubmitted(listed);
    const request = toCreateInvoiceRequest(parsed.data, recipient.id, chosen);
    try {
      if (action === 'preview') {
        setPreview(await onPreview(request));
      } else {
        const { street, postalCode, city, country } = parsed.data;
        await onCreate(
          request,
          save ? { street, postalCode, city, country, automatic: defaults?.automatic ?? false } : null,
        );
        return;
      }
    } catch (error) {
      const failure: CreateProblem =
        action === 'create' ? { action, key: createErrorKey(error) } : { action, key: previewErrorKey(error) };
      setProblem(failure);
      if (['refused', 'conflict', 'unknown'].includes(failure.key)) onRefresh();
    }
    busyRef.current = false;
    setBusy(null);
    setSubmitted(null);
  }

  return (
    <PageShell>
      <UnsavedChangesGuard dirty={recipient !== null || chosen.length > 0 || isDirty} />
      <fieldset className="flex min-w-0 flex-col gap-5" disabled={busy !== null}>
        <EligibleTransactionsCard
          controls={
            <div className="space-y-2.5">
              <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_11rem_11rem]">
                <div className="sm:col-span-2 lg:col-span-1">
                  <RecipientPicker disabled={busy !== null} onChange={changeRecipient} recipient={recipient} />
                </div>
                <DayInput
                  id={`${id}-from`}
                  label={t('invoices.filters.fromLabel')}
                  onCommit={(from) => onPeriodChange({ ...period, from })}
                  required
                  value={period.from}
                />
                <DayInput
                  id={`${id}-till`}
                  label={t('invoices.filters.tillLabel')}
                  onCommit={(till) => onPeriodChange({ ...period, till })}
                  value={period.till}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2" data-testid="date-presets">
                <div className="flex flex-wrap items-center gap-1.5">
                  {presets.map((preset) => {
                    const active = activePreset === preset;
                    return (
                      <Button
                        aria-pressed={active}
                        className={cn(
                          active &&
                            'border-accent-text bg-primary-soft text-accent-text hover:bg-primary-soft',
                        )}
                        disabled={busy !== null}
                        key={preset}
                        onClick={() => onApplyPreset?.(preset)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t(`invoices.create.presets.${preset}`)}
                      </Button>
                    );
                  })}
                </div>
                {latestRecipientInvoice ? (
                  <span className="text-xs text-muted-foreground" data-testid="last-invoice-hint">
                    {t('invoices.create.presets.lastInvoice', {
                      reference: latestRecipientInvoice.reference || `#${latestRecipientInvoice.id}`,
                      date: formatDate(latestRecipientInvoice.date, i18n.language),
                    })}
                  </span>
                ) : null}
              </div>
            </div>
          }
          disabled={busy !== null}
          eligible={shown}
          onQuickPick={onQuickPick ? handleQuickPick : undefined}
          onRefresh={onRefresh}
          onSelect={selectAll}
          onToggle={toggle}
          periodReversed={period.till !== '' && period.till < period.from}
          selected={selection.ids}
          todoAccounts={todoAccounts}
        />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start">
          <BillingDetailsForm
            account={
              invoiceAccount && canUpdateDefaults
                ? {
                    userId: invoiceAccount.id,
                    canSave: canSaveDefaults,
                    save,
                    trail: extendBreadcrumbTrail(trail, {
                      label: t('invoices.create.title'),
                      to: '/invoices/new',
                    }),
                    onSaveChange: (next) => setSaveFor(next ? invoiceAccount.id : null),
                  }
                : null
            }
            form={form}
            latestReference={latestReference}
            loadFailed={defaultsFailed}
            onRetry={onRetryDefaults}
          />
          <InvoiceTotalsCard
            busy={busy}
            missing={missing}
            onCreate={() => void submit('create')}
            onPreview={() => void submit('preview')}
            problem={problem}
            totals={vatTotals(linesFromTransactions(chosen))}
          />
        </div>
      </fieldset>
      <PdfPreviewDialog blob={preview} onClose={() => setPreview(null)} />
    </PageShell>
  );
}

function InvoiceCreate({
  canList,
  canUpdateDefaults,
  canSeeBalances,
  canLookUpUsers,
}: {
  canList: boolean;
  canUpdateDefaults: boolean;
  canSeeBalances: boolean;
  canLookUpUsers: boolean;
}) {
  const navigate = useNavigate();
  const search = parseInvoiceCreateSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const fromTodo = search.from === 'todo';
  const [today] = useState(() => amsterdamToday());
  const [recipient, setRecipient] = useState<UserResponse | null>(null);
  const [pendingRecipientId, setPendingRecipientId] = useState<number | null>(
    search.recipientId ?? null,
  );
  const [period, setPeriod] = useState<InvoicePeriod>(() => ({
    from: startOfMonth(today),
    till: '',
  }));
  const [activePreset, setActivePreset] = useState<DatePreset | null>('thisMonth');

  const pendingUser = useUser(
    pendingRecipientId ?? 0,
    canLookUpUsers && pendingRecipientId !== null,
  );
  const resolvedUser =
    pendingRecipientId !== null && pendingUser.data?.id === pendingRecipientId
      ? pendingUser.data
      : null;
  if (resolvedUser) {
    const range = defaultRangeForRecipient(resolvedUser.type, today);
    setPendingRecipientId(null);
    setRecipient(resolvedUser);
    setPeriod({ from: range.from, till: range.till });
    setActivePreset(range.preset);
  }

  const transactions = useEligibleInvoiceTransactions(
    {
      forId: recipient?.id ?? 0,
      fromDate: dayStartIso(period.from),
      tillDate: period.till ? tillDayToExclusiveIso(period.till) : undefined,
    },
    recipient !== null,
  );
  const invoiceAccount = recipient?.type === 'INVOICE';
  const defaults = useInvoiceUserDefaults(recipient?.id ?? 0, invoiceAccount);
  const latestRecipient = useLatestInvoice(
    { toId: recipient?.id, excludeDeleted: true },
    canList && recipient !== null,
  );
  const latestGlobal = useLatestInvoice(undefined, canList);
  const todo = useInvoiceAccountsToInvoice(canSeeBalances);
  const create = useCreateInvoice();
  const upsert = useUpsertInvoiceUserDefaults(recipient?.id ?? 0);
  const preview = usePreviewInvoicePdf();

  function handleRecipientChange(next: UserResponse | null) {
    setPendingRecipientId(null);
    setRecipient(next);
    if (next) {
      const range = defaultRangeForRecipient(next.type, today);
      setPeriod({ from: range.from, till: range.till });
      setActivePreset(range.preset);
    } else {
      setPeriod({ from: startOfMonth(today), till: '' });
      setActivePreset('thisMonth');
    }
  }

  function handlePeriodChange(next: InvoicePeriod) {
    setPeriod(next);
    setActivePreset(null);
  }

  function handleApplyPreset(preset: DatePreset) {
    setPeriod(presetRange(preset, today, latestRecipient.data?.date));
    setActivePreset(preset);
  }

  async function createInvoice(request: CreateInvoiceRequest, saveDefaults: UpdateInvoiceUserRequest | null) {
    const invoice = await create.mutateAsync({ body: request });
    let defaultsNotSaved = false;
    if (saveDefaults) {
      try {
        await upsert.mutateAsync({ path: { id: request.forId }, body: saveDefaults });
      } catch {
        defaultsNotSaved = true;
      }
    }
    const nextState: { invoiceDefaultsFailed?: boolean; fromTodo?: boolean } = {};
    if (defaultsNotSaved) nextState.invoiceDefaultsFailed = true;
    if (fromTodo) nextState.fromTodo = true;
    await navigate({
      to: '/invoices/$invoiceId',
      params: { invoiceId: String(invoice.id) },
      state: nextState,
      replace: true,
      ignoreBlocker: true,
    });
  }

  const purchases = useMemo(() => (transactions.data ? sortPurchases(transactions.data) : null), [transactions.data]);

  const resolvingRecipient = pendingRecipientId !== null && !pendingUser.isError;
  const eligible: EligibleState = !recipient
    ? resolvingRecipient
      ? { state: 'loading' }
      : { state: 'idle' }
    : purchases
      ? {
          state: 'loaded',
          transactions: purchases,
          checking: transactions.isFetching,
          refreshFailed: transactions.isError,
        }
      : transactions.isError
        ? { state: 'failed', onRetry: () => void transactions.refetch() }
        : { state: 'loading' };

  return (
    <InvoiceCreateFrame
      activePreset={activePreset}
      canUpdateDefaults={canUpdateDefaults}
      defaults={invoiceAccount ? defaults.data : undefined}
      defaultsFailed={invoiceAccount && defaults.isError}
      eligible={eligible}
      latestRecipientInvoice={recipient ? (latestRecipient.data ?? null) : null}
      latestReference={latestGlobal.data?.reference ?? null}
      onApplyPreset={handleApplyPreset}
      onCreate={createInvoice}
      onPeriodChange={handlePeriodChange}
      onPreview={(request) => preview.mutateAsync(request)}
      onQuickPick={(userId) => setPendingRecipientId(userId)}
      onRecipientChange={handleRecipientChange}
      onRefresh={() => void transactions.refetch()}
      onRetryDefaults={() => void defaults.refetch()}
      period={period}
      recipient={recipient}
      todoAccounts={todo.data ?? []}
    />
  );
}

export function InvoiceCreateView() {
  const { t } = useTranslation();
  const { can } = useSession();
  const canCreate = can('create', 'all', 'Invoice', '*');
  const canList = can('get', 'all', 'Invoice', '*');
  const canLookUpUsers = LOOKUP_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );
  const blocked = !canCreate
    ? 'noCreate'
    : !canList
      ? 'noPurchases'
      : !canLookUpUsers
        ? 'noLookup'
        : null;

  if (blocked) {
    return (
      <PageShell>
        <Alert variant="info">{t(`invoices.create.${blocked}`)}</Alert>
      </PageShell>
    );
  }
  return (
    <InvoiceCreate
      canList={canList}
      canLookUpUsers={canLookUpUsers}
      canSeeBalances={can('get', 'all', 'Balance', '*')}
      canUpdateDefaults={can('update', 'all', 'Invoice', '*')}
    />
  );
}
