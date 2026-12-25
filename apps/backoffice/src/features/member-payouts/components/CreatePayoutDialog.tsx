import { zodResolver } from '@hookform/resolvers/zod';
import {
  isEligiblePayoutRequesterType,
  payoutErrorKey,
  useCreatePayoutRequest,
  useUserBalance,
  useUsersList,
  type PayoutErrorKey,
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
  Skeleton,
  type ComboboxStatus,
} from '@sudosos/ui';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  createPayoutFormSchema,
  formatUserName,
  type CreatePayoutFormInput,
  type CreatePayoutFormValues,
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

  const form = useForm<CreatePayoutFormInput, unknown, CreatePayoutFormValues>({
    resolver: zodResolver(createPayoutFormSchema),
    defaultValues: {
      forId: 0,
      bankAccountName: '',
      bankAccountNumber: '',
    },
  });

  const nameEdited = form.formState.dirtyFields.bankAccountName === true;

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

  const balanceCents = selectedUser ? balanceQuery.data?.amount.amount : undefined;
  const nothingToPayOut = balanceCents !== undefined && balanceCents <= 0;

  function resetAll() {
    form.reset({ forId: 0, bankAccountName: '', bankAccountNumber: '' });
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
    setServerError(null);
    try {
      const created = await createMutation.mutateAsync({
        body: values,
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

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent closeLabel={t('actions.close')}>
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
                if (picked && !nameEdited) {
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
              </div>
              {canReadBalance ? (
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{t('create.payoutLabel')}</span>
                  {balanceCents !== undefined ? (
                    <span className="font-semibold">
                      <Money cents={balanceCents} locale={locale} />
                    </span>
                  ) : balanceQuery.isError ? (
                    <span className="text-destructive">{t('create.balanceError')}</span>
                  ) : (
                    <Skeleton className="h-5 w-16" />
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {nothingToPayOut ? (
            <Alert role="alert" variant="warning">
              {t('create.noPositiveBalance')}
            </Alert>
          ) : selectedUser?.active ? (
            <Alert variant="warning">{t('create.becomesInactive')}</Alert>
          ) : null}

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
            <Button
              disabled={createMutation.isPending || nothingToPayOut}
              type="submit"
              variant="primary"
            >
              {createMutation.isPending ? t('actions.creating') : t('actions.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
