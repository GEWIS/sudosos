import { zodResolver } from '@hookform/resolvers/zod';
import {
  useCreatePayoutRequest,
  useUserBalance,
  useUsersList,
  type PayoutRequestResponse,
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
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  createPayoutFormSchema,
  formatCentsForInput,
  formatUserName,
  isEligiblePayoutRequesterType,
  parseEuroCents,
  payoutErrorKey,
  type CreatePayoutFormValues,
  type PayoutErrorKey,
} from '../hooks/member-payouts.pure';

const MATCHES_LIMIT = 15;

export interface CreatePayoutDialogProps {
  open: boolean;
  canReadBalance: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (created: PayoutRequestResponse) => void;
}

export function CreatePayoutDialog({
  open,
  canReadBalance,
  onOpenChange,
  onCreated,
}: CreatePayoutDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const id = useId();
  const createMutation = useCreatePayoutRequest();

  const [typed, setTyped] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserResponse | null>(null);
  const [serverError, setServerError] = useState<PayoutErrorKey | null>(null);

  const form = useForm<CreatePayoutFormValues>({
    resolver: zodResolver(createPayoutFormSchema),
    defaultValues: {
      forId: 0,
      amount: '',
      bankAccountName: '',
      bankAccountNumber: '',
    },
  });

  const search = selectedUser === null ? typed.trim() : '';
  const usersQuery = useUsersList(
    { page: 1, pageSize: MATCHES_LIMIT, search },
    open && search !== '',
  );
  const balanceQuery = useUserBalance(
    selectedUser?.id ?? 0,
    open && canReadBalance && selectedUser !== null,
  );

  const found: UserResponse[] = usersQuery.data?.records ?? [];
  let comboStatus: ComboboxStatus = 'idle';
  if (search !== '') {
    if (usersQuery.data) comboStatus = 'ready';
    else comboStatus = usersQuery.isFetching ? 'loading' : 'error';
  }

  const liveBalanceCents = balanceQuery.data?.amount.amount;

  function resetAll() {
    form.reset({ forId: 0, amount: '', bankAccountName: '', bankAccountNumber: '' });
    setTyped('');
    setSelectedUser(null);
    setServerError(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && !createMutation.isPending) {
      resetAll();
    }
    onOpenChange(nextOpen);
  }

  async function onSubmit(values: CreatePayoutFormValues) {
    const cents = parseEuroCents(values.amount);
    if (cents === null) return;
    setServerError(null);
    try {
      const created = await createMutation.mutateAsync({
        body: {
          forId: values.forId,
          amount: { amount: cents, currency: 'EUR', precision: 2 },
          bankAccountName: values.bankAccountName.trim(),
          bankAccountNumber: values.bankAccountNumber.trim(),
        },
      });
      resetAll();
      onCreated(created);
    } catch (caught) {
      setServerError(payoutErrorKey(caught));
    }
  }

  function fieldError(message: string | undefined): string | undefined {
    if (!message) return undefined;
    return t(`create.validation.${message}`);
  }

  const fullBalanceLabel =
    liveBalanceCents !== undefined && liveBalanceCents > 0
      ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(
          liveBalanceCents / 100,
        )
      : null;

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('create.title')}</DialogTitle>
          <DialogDescription>{t('create.description')}</DialogDescription>
        </DialogHeader>

        <form className="grid gap-4" noValidate onSubmit={(e) => void form.handleSubmit(onSubmit)(e)}>
          {serverError ? (
            <Alert role="alert" variant="destructive">
              {t(`errors.${serverError}`)}
            </Alert>
          ) : null}

          <div className="grid gap-1.5">
            <Combobox
              emptyText={t('filters.noMatch')}
              errorText={t('filters.searchError')}
              id={`${id}-requester`}
              inputValue={selectedUser ? formatUserName(selectedUser) : typed}
              label={t('create.requesterLabel')}
              loadingText={t('filters.searching')}
              onInputChange={(next) => {
                setTyped(next);
                if (selectedUser) {
                  setSelectedUser(null);
                  form.setValue('forId', 0, { shouldValidate: false });
                }
              }}
              onRetry={() => void usersQuery.refetch()}
              onValueChange={(value) => {
                const picked = found.find((candidate) => String(candidate.id) === value) ?? null;
                setSelectedUser(picked);
                setTyped(picked ? formatUserName(picked) : '');
                form.setValue('forId', picked?.id ?? 0, { shouldValidate: true });
                if (picked && !form.getValues('bankAccountName').trim()) {
                  form.setValue('bankAccountName', formatUserName(picked), {
                    shouldValidate: false,
                  });
                }
              }}
              options={found.map((user) => {
                const eligible = isEligiblePayoutRequesterType(user.type);
                return {
                  value: String(user.id),
                  label: formatUserName(user),
                  description: !user.active ? t('create.inactive') : undefined,
                  disabledReason: eligible ? undefined : t('create.ineligible'),
                };
              })}
              placeholder={t('create.requesterPlaceholder')}
              retryLabel={t('actions.retry')}
              status={comboStatus}
              value={selectedUser ? String(selectedUser.id) : null}
            />
            {form.formState.errors.forId?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {fieldError(form.formState.errors.forId.message)}
              </p>
            ) : null}
          </div>

          {selectedUser ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{formatUserName(selectedUser)}</span>
                {!selectedUser.active ? (
                  <Badge variant="neutral">{t('create.inactive')}</Badge>
                ) : null}
                {canReadBalance && liveBalanceCents !== undefined ? (
                  <span className="text-muted-foreground">
                    {t('create.balanceLabel')}:{' '}
                    <Money cents={liveBalanceCents} locale={locale} />
                  </span>
                ) : null}
              </div>
              {fullBalanceLabel && liveBalanceCents !== undefined ? (
                <Button
                  onClick={() =>
                    form.setValue('amount', formatCentsForInput(liveBalanceCents), {
                      shouldValidate: true,
                    })
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t('actions.useFullBalance', { amount: fullBalanceLabel })}
                </Button>
              ) : canReadBalance && liveBalanceCents !== undefined && liveBalanceCents <= 0 ? (
                <span className="text-xs text-muted-foreground">
                  {t('create.noPositiveBalance')}
                </span>
              ) : null}
            </div>
          ) : null}

          <FormField
            error={fieldError(form.formState.errors.amount?.message)}
            id={`${id}-amount`}
            label={t('create.amountLabel')}
          >
            <Input
              inputMode="decimal"
              placeholder={t('create.amountPlaceholder')}
              {...form.register('amount')}
            />
          </FormField>

          <FormField
            error={fieldError(form.formState.errors.bankAccountName?.message)}
            id={`${id}-account-name`}
            label={t('create.accountNameLabel')}
          >
            <Input
              placeholder={t('create.accountNamePlaceholder')}
              {...form.register('bankAccountName')}
            />
          </FormField>

          <FormField
            error={fieldError(form.formState.errors.bankAccountNumber?.message)}
            id={`${id}-iban`}
            label={t('create.ibanLabel')}
          >
            <Input
              autoCapitalize="characters"
              placeholder={t('create.ibanPlaceholder')}
              {...form.register('bankAccountNumber')}
            />
          </FormField>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              disabled={createMutation.isPending}
              onClick={() => handleOpenChange(false)}
              type="button"
              variant="outline"
            >
              {t('actions.keep')}
            </Button>
            <Button disabled={createMutation.isPending} type="submit" variant="primary">
              {createMutation.isPending ? t('actions.creating') : t('actions.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
