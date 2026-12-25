import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreatePaymentRequest,
  useUserBalance,
  useUsersList,
  type CreatedPaymentRequestResponse,
  type UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Money,
  type ComboboxStatus,
} from '@sudosos/ui';
import { useId, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DateField } from '../../../lib/DateField';
import {
  actionProblem,
  createFormSchema,
  debtPrefillCents,
  DEFAULT_EXPIRY_DAYS,
  defaultExpiry,
  EXPIRY_PRESET_DAYS,
  formatCentsForInput,
  formatEuro,
  formatUserName,
  isEligibleBeneficiary,
  parseEuroCents,
  type ActionProblem,
  type CreateFormValues,
} from '../hooks/payment-requests.pure';
import { ProblemNotice, UnknownOutcomeNotice } from './ProblemNotice';
import { ShareLink } from './ShareLink';

const MATCHES_LIMIT = 15;

export interface CreatePaymentRequestDialogProps {
  open: boolean;
  canReadBalance: boolean;
  listFetchedAt: number;
  onOpenChange: (open: boolean) => void;
  onUnknownOutcome: (unknown: boolean) => void;
  onViewList: () => void;
}

interface Created {
  request: CreatedPaymentRequestResponse;
  beneficiary: UserResponse;
}

export function CreatePaymentRequestDialog({
  open,
  canReadBalance,
  listFetchedAt,
  onOpenChange,
  onUnknownOutcome,
  onViewList,
}: CreatePaymentRequestDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const id = useId();
  const createMutation = useCreatePaymentRequest();

  const [typed, setTyped] = useState('');
  const [selected, setSelected] = useState<UserResponse | null>(null);
  const [problem, setProblem] = useState<ActionProblem | null>(null);
  const [checked, setChecked] = useState(false);
  const [failedAt, setFailedAt] = useState(0);
  const [created, setCreated] = useState<Created | null>(null);
  const sending = useRef(false);
  const prefilledFor = useRef<string | null>(null);
  const prefilledDescription = useRef<string | null>(null);

  const form = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: {
      forId: 0,
      amount: '',
      expiresAt: defaultExpiry(new Date(), DEFAULT_EXPIRY_DAYS),
      description: '',
    },
  });
  const description = useWatch({ control: form.control, name: 'description' });

  const search = selected === null ? typed.trim() : '';
  const usersQuery = useUsersList(
    { page: 1, pageSize: MATCHES_LIMIT, search, deleted: false },
    open && search !== '',
  );
  const balanceQuery = useUserBalance(
    selected?.id ?? 0,
    open && canReadBalance && selected !== null,
  );

  const found: UserResponse[] = (usersQuery.data?.records ?? []).filter((user) => !user.deleted);
  let comboStatus: ComboboxStatus = 'idle';
  if (search !== '') {
    if (usersQuery.data) comboStatus = 'ready';
    else comboStatus = usersQuery.isFetching ? 'loading' : 'error';
  }

  const balanceIsFresh = balanceQuery.isFetchedAfterMount && !balanceQuery.isError;
  const balanceCents = balanceIsFresh ? balanceQuery.data?.amount.amount : undefined;
  const debtCents = debtPrefillCents(balanceCents);
  const inactive = selected !== null && !selected.active;
  const amountFixed = inactive && debtCents !== null;
  const nothingToPay = inactive && balanceCents !== undefined && debtCents === null;
  const uncertain = problem?.kind === 'unknown-outcome';
  const listRefreshed = listFetchedAt >= failedAt;
  const confirmed = checked && listRefreshed;

  function fillDebt(cents: number) {
    const description = t('create.debtDescription');
    prefilledDescription.current = description;
    form.setValue('amount', formatCentsForInput(cents));
    form.setValue('description', description);
  }

  function leaveBeneficiary() {
    form.setValue('amount', '');
    if (form.getValues('description') === prefilledDescription.current) {
      form.setValue('description', '');
    }
    prefilledDescription.current = null;
    prefilledFor.current = null;
  }

  function prefillOnce(node: HTMLButtonElement | null) {
    if (!node || !selected || debtCents === null) return;
    const prefill = inactive ? `${selected.id}:${debtCents}` : String(selected.id);
    if (prefilledFor.current === prefill) return;
    prefilledFor.current = prefill;
    const { amount, description } = form.getValues();
    if (!description && (inactive || !amount)) fillDebt(debtCents);
    else if (inactive) form.setValue('amount', formatCentsForInput(debtCents));
  }

  function handleOpenChange(next: boolean) {
    if (!next && sending.current) return;
    onOpenChange(next);
  }

  async function onSubmit(values: CreateFormValues) {
    const cents = parseEuroCents(values.amount);
    if (cents === null || !selected || sending.current || (uncertain && !confirmed)) return;
    sending.current = true;
    if (!uncertain) setProblem(null);
    try {
      const request = await createMutation.mutateAsync({
        body: {
          forId: values.forId,
          amount: { amount: cents, currency: 'EUR', precision: 2 },
          expiresAt: new Date(values.expiresAt).toISOString(),
          description: values.description.trim() || undefined,
        },
      });
      onUnknownOutcome(false);
      setProblem(null);
      setCreated({ request, beneficiary: selected });
    } catch (caught) {
      const next = actionProblem(caught);
      onUnknownOutcome(next.kind === 'unknown-outcome');
      setProblem(next);
      setFailedAt(Date.now());
      if (canReadBalance && next.kind === 'translated' && next.key === 'userInactive') {
        void balanceQuery.refetch();
      }
    } finally {
      setChecked(false);
      sending.current = false;
    }
  }

  function fieldError(message: string | undefined): string | undefined {
    return message ? t(`create.validation.${message}`) : undefined;
  }

  const errors = form.formState.errors;

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        closeLabel={t('actions.close')}
      >
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('create.createdTitle')}</DialogTitle>
              <DialogDescription>
                {t('create.createdSummary', {
                  amount: formatEuro(created.request.amount.amount, i18n.language),
                  name: formatUserName(created.beneficiary),
                })}
              </DialogDescription>
            </DialogHeader>
            {created.request.emailSent ? (
              <Alert variant="success">
                {t('create.emailSent', {
                  recipient: created.beneficiary.email || formatUserName(created.beneficiary),
                })}
              </Alert>
            ) : (
              <Alert variant="warning">
                {t('create.emailNotSent', { name: formatUserName(created.beneficiary) })}
              </Alert>
            )}
            <ShareLink uuid={created.request.uuid} />
            <div className="flex justify-end">
              <Button onClick={() => handleOpenChange(false)} type="button">
                {t('actions.done')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('create.title')}</DialogTitle>
              <DialogDescription>{t('create.description')}</DialogDescription>
            </DialogHeader>
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
            >
              <ProblemNotice problem={problem} />
              {uncertain ? (
                <UnknownOutcomeNotice
                  body={t('unknown.createBody')}
                  checked={confirmed}
                  checkLabel={t('actions.viewList')}
                  confirmLabel={t('unknown.createConfirm')}
                  disabledHint={listRefreshed ? undefined : t('unknown.listNotRefreshed')}
                  onCheck={onViewList}
                  onCheckedChange={setChecked}
                />
              ) : null}

              <div className="grid gap-1.5">
                <Combobox
                  emptyText={t('filters.noMatch')}
                  errorText={t('filters.searchError')}
                  id={`${id}-beneficiary`}
                  inputValue={selected ? formatUserName(selected) : typed}
                  label={t('create.beneficiaryLabel')}
                  loadingText={t('filters.searching')}
                  onInputChange={(next) => {
                    setTyped(next);
                    if (selected) {
                      leaveBeneficiary();
                      setSelected(null);
                      form.setValue('forId', 0);
                    }
                  }}
                  onRetry={() => void usersQuery.refetch()}
                  onValueChange={(value) => {
                    const picked = found.find((user) => String(user.id) === value) ?? null;
                    if (selected && selected.id !== picked?.id) leaveBeneficiary();
                    setSelected(picked);
                    setTyped(picked ? formatUserName(picked) : '');
                    form.setValue('forId', picked?.id ?? 0, { shouldValidate: picked !== null });
                  }}
                  options={found.map((user) => ({
                    value: String(user.id),
                    label: formatUserName(user),
                    description: user.active ? undefined : t('create.inactive'),
                    disabledReason: isEligibleBeneficiary(user.type)
                      ? undefined
                      : t('create.ineligible'),
                  }))}
                  placeholder={t('create.beneficiaryPlaceholder')}
                  retryLabel={t('actions.retry')}
                  status={comboStatus}
                  value={selected ? String(selected.id) : null}
                />
                {errors.forId?.message ? (
                  <p className="text-xs text-destructive" role="alert">
                    {fieldError(errors.forId.message)}
                  </p>
                ) : null}
              </div>

              {selected ? (
                <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{formatUserName(selected)}</span>
                    {!selected.active ? (
                      <Badge variant="neutral">{t('create.inactive')}</Badge>
                    ) : null}
                    {balanceCents !== undefined ? (
                      <span className="text-muted-foreground">
                        {t('create.balanceLabel')}: <Money cents={balanceCents} locale={locale} />
                      </span>
                    ) : null}
                  </div>
                  {debtCents !== null ? (
                    <Button
                      onClick={() => fillDebt(debtCents)}
                      ref={prefillOnce}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {t('create.payOffDebt', { amount: formatEuro(debtCents, i18n.language) })}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {selected && canReadBalance && balanceQuery.isError ? (
                <Alert role="alert" variant="warning">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>{t('create.balanceError')}</span>
                    <Button
                      onClick={() => void balanceQuery.refetch()}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {t('actions.retry')}
                    </Button>
                  </div>
                </Alert>
              ) : null}

              {nothingToPay ? (
                <Alert variant="warning">{t('create.inactiveWithoutDebt')}</Alert>
              ) : null}

              <FormField
                description={
                  inactive && !nothingToPay ? t('create.inactiveExactDebt') : undefined
                }
                error={fieldError(errors.amount?.message)}
                id={`${id}-amount`}
                label={t('create.amountLabel')}
              >
                <Input
                  className={amountFixed ? 'bg-muted/50' : undefined}
                  inputMode="decimal"
                  placeholder={t('create.amountPlaceholder')}
                  readOnly={amountFixed}
                  {...form.register('amount')}
                />
              </FormField>

              <div className="grid gap-2">
                <Controller
                  control={form.control}
                  name="expiresAt"
                  render={({ field: { onChange, ...field } }) => (
                    <FormField
                      error={fieldError(errors.expiresAt?.message)}
                      id={`${id}-expiry`}
                      label={t('create.expiryLabel')}
                    >
                      <DateField
                        {...field}
                        data-proof-mask=""
                        label={t('create.expiryLabel')}
                        onValueChange={onChange}
                        withTime
                      />
                    </FormField>
                  )}
                />
                <div aria-label={t('create.presets')} className="flex flex-wrap gap-2" role="group">
                  {EXPIRY_PRESET_DAYS.map((days) => (
                    <Button
                      key={days}
                      onClick={() =>
                        form.setValue('expiresAt', defaultExpiry(new Date(), days), {
                          shouldValidate: form.formState.isSubmitted,
                        })
                      }
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {t('create.preset', { days })}
                    </Button>
                  ))}
                </div>
              </div>

              <FormField
                description={`${description.trim().length} / 255`}
                error={fieldError(errors.description?.message)}
                id={`${id}-description`}
                label={t('create.descriptionLabel')}
              >
                <Input {...form.register('description')} />
              </FormField>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  disabled={createMutation.isPending}
                  onClick={() => handleOpenChange(false)}
                  type="button"
                  variant="outline"
                >
                  {t('actions.dialogCancel')}
                </Button>
                <Button
                  disabled={createMutation.isPending || nothingToPay || (uncertain && !confirmed)}
                  type="submit"
                >
                  {createMutation.isPending ? t('actions.submitting') : t('actions.submit')}
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
