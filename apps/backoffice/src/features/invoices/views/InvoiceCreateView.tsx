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
import { DayInput } from '../../../lib/DayInput';
import { BillingDetailsForm } from '../components/create/BillingDetailsForm';
import {
  EligibleTransactionsCard,
  type EligibleState,
} from '../components/create/EligibleTransactionsCard';
import { InvoiceTotalsCard, type CreateProblem } from '../components/create/InvoiceTotalsCard';
import { PdfPreviewDialog } from '../components/create/PdfPreviewDialog';
import { RecipientPicker } from '../components/create/RecipientPicker';
import { createErrorKey, previewErrorKey, sortPurchases } from '../hooks/create.pure';
import {
  amsterdamToday,
  dayStartIso,
  formatDate,
  startOfMonth,
  tillDayToExclusiveIso,
} from '../hooks/days.pure';
import { createInvoiceSchema, toCreateInvoiceRequest, type CreateInvoiceFormValues } from '../hooks/forms.pure';
import {
  ALL_UNINVOICED_FROM,
  defaultRangeForRecipient,
  displayedPeriodRange,
  matchedPurchaseSpan,
  presetRange,
  type DatePreset,
} from '../hooks/heatmap.pure';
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

const EMPTY_TRANSACTIONS: readonly TransactionResponse[] = [];
const EMPTY_EXCLUDED: ReadonlySet<number> = new Set();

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
  onSelectCustomDates?: () => void;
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
      <BackofficeBreadcrumb
        current={t('invoices.create.title')}
        fallback={{ label: t('invoices.title'), to: '/invoices' }}
      />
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
  onSelectCustomDates,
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
  const [exclusions, setExclusions] = useState<{ scope: string; ids: ReadonlySet<number> }>({
    scope,
    ids: new Set(),
  });
  const [itemsOpen, setItemsOpen] = useState(false);
  const [expandedItemKey, setExpandedItemKey] = useState<string | null>(null);
  const [saveFor, setSaveFor] = useState<number | null>(null);
  const [problem, setProblem] = useState<CreateProblem | null>(null);
  const [preview, setPreview] = useState<Blob | null>(null);
  const [busy, setBusy] = useState<'create' | 'preview' | null>(null);
  const [submitted, setSubmitted] = useState<{
    transactions: readonly TransactionResponse[];
    selected: ReadonlySet<number>;
  } | null>(null);
  const busyRef = useRef(false);

  const shown: EligibleState = submitted
    ? { state: 'loaded', transactions: submitted.transactions, checking: false, refreshFailed: false }
    : eligible;
  const listed = shown.state === 'loaded' ? shown.transactions : null;
  const activeTransactions = listed ?? EMPTY_TRANSACTIONS;

  const excluded = exclusions.scope === scope ? exclusions.ids : EMPTY_EXCLUDED;
  if (exclusions.scope !== scope) {
    setExclusions({ scope, ids: new Set() });
    if (expandedItemKey !== null) setExpandedItemKey(null);
    if (problem !== null) setProblem(null);
  } else if (listed && exclusions.ids.size > 0) {
    const listedIds = new Set(listed.map((transaction) => transaction.id));
    if ([...exclusions.ids].some((txId) => !listedIds.has(txId))) {
      setExclusions({
        scope,
        ids: new Set([...exclusions.ids].filter((txId) => listedIds.has(txId))),
      });
    }
  }

  const selected = useMemo<ReadonlySet<number>>(
    () =>
      submitted
        ? submitted.selected
        : new Set(
            activeTransactions
              .filter((transaction) => !excluded.has(transaction.id))
              .map((transaction) => transaction.id),
          ),
    [submitted, activeTransactions, excluded],
  );
  const chosen = useMemo(
    () => activeTransactions.filter((transaction) => selected.has(transaction.id)),
    [activeTransactions, selected],
  );

  const matchedSpan = useMemo(() => (listed ? matchedPurchaseSpan(listed) : null), [listed]);
  const displayedPeriod = useMemo(
    () => displayedPeriodRange(period, activePreset, matchedSpan),
    [period, activePreset, matchedSpan],
  );

  const selectIds = useCallback(
    (nextSelected: ReadonlySet<number>) => {
      if (busyRef.current) return;
      setExclusions((current) => ({
        ...current,
        ids: new Set(
          activeTransactions
            .filter((transaction) => !nextSelected.has(transaction.id))
            .map((transaction) => transaction.id),
        ),
      }));
    },
    [activeTransactions],
  );

  const toggle = useCallback((purchaseId: number) => {
    if (busyRef.current) return;
    setExclusions((current) => {
      const ids = new Set(current.ids);
      if (!ids.delete(purchaseId)) ids.add(purchaseId);
      return { ...current, ids };
    });
  }, []);

  const parsed = createInvoiceSchema.safeParse(values);
  const missing = chosen.length === 0 ? 'selection' : parsed.success ? null : 'fields';
  const invoiceAccount = recipient?.type === 'INVOICE' ? recipient : null;
  const canSaveDefaults = canUpdateDefaults && defaults !== undefined && !defaultsFailed;
  const save = canSaveDefaults && saveFor === invoiceAccount?.id;

  function resetRecipientFields() {
    for (const name of RECIPIENT_FIELDS) form.resetField(name, { defaultValue: '' });
    setSaveFor(null);
  }

  function handleItemsOpenChange(next: boolean) {
    setItemsOpen(next);
    if (!next) setExpandedItemKey(null);
  }

  function changeRecipient(next: UserResponse | null) {
    resetRecipientFields();
    setItemsOpen(false);
    setExpandedItemKey(null);
    onRecipientChange(next);
  }

  function handleQuickPick(userId: number) {
    resetRecipientFields();
    setItemsOpen(false);
    setExpandedItemKey(null);
    onQuickPick?.(userId);
  }

  function applyPreset(preset: DatePreset) {
    setExclusions({ scope, ids: new Set() });
    setExpandedItemKey(null);
    onApplyPreset?.(preset);
  }

  function handleCustomDatesClick() {
    if (activePreset !== null) {
      onSelectCustomDates?.();
      setExclusions({ scope, ids: new Set(activeTransactions.map((tx) => tx.id)) });
      setExpandedItemKey(null);
    }
  }

  const presets: readonly DatePreset[] = latestRecipientInvoice
    ? ['all', 'sinceLast', 'thisMonth', 'lastMonth', 'last90']
    : ['all', 'thisMonth', 'lastMonth', 'last90'];

  async function submit(action: 'create' | 'preview') {
    if (busyRef.current || !recipient || missing !== null || !parsed.success) return;
    busyRef.current = true;
    setBusy(action);
    setProblem(null);
    if (action === 'create' && listed) {
      setSubmitted({ transactions: listed, selected: new Set(selected) });
    }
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
              <RecipientPicker disabled={busy !== null} onChange={changeRecipient} recipient={recipient} />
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
                        onClick={() => applyPreset(preset)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {t(`invoices.create.presets.${preset}`)}
                      </Button>
                    );
                  })}
                  <Button
                    aria-pressed={activePreset === null}
                    className={cn(
                      activePreset === null &&
                        'border-accent-text bg-primary-soft text-accent-text hover:bg-primary-soft',
                    )}
                    disabled={busy !== null}
                    onClick={handleCustomDatesClick}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t('invoices.create.presets.custom')}
                  </Button>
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
          dateControls={
            <div className="grid items-start gap-3 sm:grid-cols-2 lg:max-w-md">
              <DayInput
                id={`${id}-from`}
                label={t('invoices.filters.fromLabel')}
                onCommit={(from) => onPeriodChange({ from, till: displayedPeriod.till })}
                clearable={displayedPeriod.from === ''}
                value={displayedPeriod.from}
              />
              <DayInput
                id={`${id}-till`}
                label={t('invoices.filters.tillLabel')}
                onCommit={(till) =>
                  onPeriodChange({ from: displayedPeriod.from || period.from, till })
                }
                value={displayedPeriod.till}
              />
            </div>
          }
          datesOpen={activePreset === null && recipient !== null}
          disabled={busy !== null}
          eligible={shown}
          expandedItemKey={expandedItemKey}
          itemsOpen={itemsOpen}
          onExpandedItemKeyChange={setExpandedItemKey}
          onItemsOpenChange={handleItemsOpenChange}
          onQuickPick={onQuickPick ? handleQuickPick : undefined}
          onRefresh={onRefresh}
          onSelect={selectIds}
          onToggle={toggle}
          periodReversed={
            period.till !== '' && period.from !== ALL_UNINVOICED_FROM && period.till < period.from
          }
          selected={selected}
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
      onSelectCustomDates={() => setActivePreset(null)}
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
