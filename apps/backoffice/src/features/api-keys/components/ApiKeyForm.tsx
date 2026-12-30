import { zodResolver } from '@hookform/resolvers/zod';
import type {
  ApiKeyErrorKind,
  ApiKeyResponse,
  ApiKeyScopeOptionResponse,
  CanCheck,
} from '@sudosos/api';
import { Alert, Button, DialogFooter, FormField, Input } from '@sudosos/ui';
import { useId } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  apiKeyFields,
  apiKeyFormSchema,
  apiKeyFormValues,
  closesKey,
  EMPTY_API_KEY_FORM,
  isApiKeyNameTaken,
  saveErrorKey,
  type ApiKeyFields,
  type ApiKeyFormValues,
} from '../hooks/key-form.pure';
import { scopeGroups } from '../hooks/scopes.pure';
import { ExpiryField } from './ExpiryField';
import { ReloadNotice } from './ReloadNotice';
import { ScopePicker, type ScopePickerState } from './ScopePicker';
import { SubmitButton } from './SubmitButton';

export interface ApiKeyFormContext {
  apiKeys: readonly ApiKeyResponse[];
  scopeOptions: readonly ApiKeyScopeOptionResponse[];
  scopeState: ScopePickerState;
  today: string;
  can: CanCheck;
  pending: boolean;
  error: ApiKeyErrorKind | null;
  onRetryScopes: () => void;
  onCancel: () => void;
}

export interface ApiKeyFormProps extends ApiKeyFormContext {
  apiKey?: ApiKeyResponse;
  submitLabel: string;
  isUnchanged?: (fields: ApiKeyFields) => boolean;
  notReloaded?: boolean;
  onReload?: () => void;
  onSubmit: (fields: ApiKeyFields) => void;
}

const NEVER_UNCHANGED = () => false;
const NO_RELOAD = () => {};

export function ApiKeyForm({
  apiKey,
  apiKeys,
  scopeOptions,
  scopeState,
  today,
  can,
  pending,
  error,
  submitLabel,
  isUnchanged = NEVER_UNCHANGED,
  notReloaded = false,
  onReload = NO_RELOAD,
  onRetryScopes,
  onSubmit,
  onCancel,
}: ApiKeyFormProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const id = useId();
  const defaultValues = apiKey ? apiKeyFormValues(apiKey) : EMPTY_API_KEY_FORM;
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ApiKeyFormValues>({ resolver: zodResolver(apiKeyFormSchema), defaultValues });
  const values = useWatch({ control, defaultValue: defaultValues }) as ApiKeyFormValues;
  const blocked = isUnchanged(apiKeyFields(values, today)) || notReloaded || closesKey(error);

  function submit(submitted: ApiKeyFormValues) {
    if (isApiKeyNameTaken(apiKeys, submitted.name, apiKey?.id)) {
      setError('name', { message: 'nameTaken' }, { shouldFocus: true });
      return;
    }
    onSubmit(apiKeyFields(submitted, today));
  }

  const message = (key: string | undefined) => (key ? t(`validation.${key}`) : undefined);
  const nameError = errors.name?.message ?? (error === 'duplicate-name' ? 'nameTaken' : undefined);

  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      noValidate
      onSubmit={(event) => {
        if (pending || blocked) event.preventDefault();
        else void handleSubmit(submit)(event);
      }}
    >
      <FormField
        description={t('form.nameHelp')}
        error={message(nameError)}
        id={`${id}-name`}
        label={t('form.name')}
      >
        <Input autoComplete="off" readOnly={pending} {...register('name')} />
      </FormField>

      <Controller
        control={control}
        name="expiry"
        render={({ field }) => (
          <ExpiryField
            disabled={pending}
            error={message(errors.expiry?.date?.message)}
            onChange={field.onChange}
            today={today}
            value={field.value}
          />
        )}
      />

      <Controller
        control={control}
        name="scopes"
        render={({ field }) => (
          <ScopePicker
            disabled={pending}
            error={message(errors.scopes?.message)}
            groups={scopeGroups(scopeOptions, apiKey?.scopes ?? [], can)}
            onChange={field.onChange}
            onRetry={onRetryScopes}
            state={scopeState}
            value={field.value}
          />
        )}
      />

      <DialogFooter className="items-stretch" sticky>
        {error && error !== 'duplicate-name' ? (
          <Alert
            className="sm:mr-auto sm:flex-1"
            variant={error === 'changed' ? 'warning' : 'destructive'}
          >
            {t(saveErrorKey(error))}
          </Alert>
        ) : null}
        {notReloaded ? <ReloadNotice onReload={onReload} /> : null}
        <Button disabled={pending} onClick={onCancel} type="button" variant="outline">
          {t('actions.cancel')}
        </Button>
        <SubmitButton disabled={blocked} label={submitLabel} pending={pending} />
      </DialogFooter>
    </form>
  );
}
