import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  cn,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  ServiceMessageAlert,
  Skeleton,
  Textarea,
} from '@sudosos/ui';
import { CheckCircle2, LoaderCircle } from 'lucide-react';
import { Suspense, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import {
  SERVICE_MESSAGE_MAX_LENGTH,
  serviceMessageFormSchema,
  type ServiceMessageFormValues,
  type SettingsReadState,
} from '../hooks/server-settings.pure';

export interface ServiceMessageCardProps {
  state: SettingsReadState;
  stored: string | null;
  loadError: string | null;
  canChange: boolean;
  saving: boolean;
  saveError: string | null;
  onRetryLoad: () => void;
  onSave: (message: string) => Promise<boolean>;
}

type ServiceMessageFormProps = Pick<
  ServiceMessageCardProps,
  'canChange' | 'saving' | 'saveError' | 'onSave'
> & { stored: string; loading: boolean };

function ServiceMessageForm({
  stored,
  loading,
  canChange,
  saving,
  saveError,
  onSave,
}: ServiceMessageFormProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'operations.serverSettings' });
  const id = useId();
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors, dirtyFields },
  } = useForm<ServiceMessageFormValues>({
    resolver: zodResolver(serviceMessageFormSchema),
    mode: 'onChange',
    values: { message: stored },
    resetOptions: { keepDirtyValues: true },
  });
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const draft = useWatch({ control, name: 'message' }).trim();
  const unchanged = !dirtyFields.message || draft === stored;

  async function save({ message }: ServiceMessageFormValues) {
    if (!(await onSave(message))) return;
    reset({ message }, { keepDirtyValues: false });
    setSavedMessage(message);
  }

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        if (saving || unchanged) event.preventDefault();
        else void handleSubmit(save)(event);
      }}
    >
      <UnsavedChangesGuard dirty={!unchanged} />
      <FormField
        description={t(canChange ? 'serviceMessage.hint' : 'serviceMessage.permissionHint')}
        error={
          errors.message ? t('serviceMessage.tooLong', { max: SERVICE_MESSAGE_MAX_LENGTH }) : undefined
        }
        id={`${id}-message`}
        label={t('serviceMessage.label')}
        labelAction={
          <span className={cn('text-xs tabular-nums text-muted-foreground', loading && 'invisible')}>
            {t('serviceMessage.length', { used: draft.length, max: SERVICE_MESSAGE_MAX_LENGTH })}
          </span>
        }
      >
        <Textarea
          className={cn(
            loading && 'animate-pulse bg-muted disabled:opacity-100 motion-reduce:animate-none',
          )}
          disabled={!canChange || loading}
          readOnly={saving}
          {...register('message')}
        />
      </FormField>
      <section aria-labelledby={`${id}-preview`} className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium leading-none" id={`${id}-preview`}>
          {t('serviceMessage.preview')}
        </h3>
        {loading ? (
          <Skeleton className="h-14 rounded-xl" />
        ) : draft === '' ? (
          <p className="flex min-h-14 items-center rounded-xl border border-dashed border-border px-4 text-sm text-muted-foreground">
            {t('serviceMessage.empty')}
          </p>
        ) : (
          <Suspense fallback={<Skeleton className="h-14 rounded-xl" />}>
            <ServiceMessageAlert className="min-h-14" message={draft} role="note" />
          </Suspense>
        )}
      </section>
      {saveError ? (
        <Alert title={t('errors.saveServiceMessage')} variant="destructive">
          {saveError}
        </Alert>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-sm font-medium text-success" role="status">
          {savedMessage !== null && draft === savedMessage ? (
            <>
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              {t(savedMessage === '' ? 'status.serviceMessageRemoved' : 'status.serviceMessageSaved')}
            </>
          ) : null}
        </p>
        <Button
          aria-busy={saving || undefined}
          aria-disabled={saving || undefined}
          className="shrink-0 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          disabled={!canChange || unchanged}
          type="submit"
        >
          {saving ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
          {t('serviceMessage.save')}
        </Button>
      </div>
    </form>
  );
}

export function ServiceMessageCard({
  state,
  stored,
  loadError,
  onRetryLoad,
  ...form
}: ServiceMessageCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'operations.serverSettings' });
  return (
    <Card
      aria-busy={state === 'loading' || undefined}
      className="md:col-span-2"
      data-testid="service-message-card"
    >
      <CardHeader>
        <CardTitle>{t('serviceMessage.title')}</CardTitle>
        <CardDescription>{t('serviceMessage.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loadError ? (
          <Alert title={t('errors.loadServiceMessage')} variant="destructive">
            <div className="flex flex-col items-start gap-2">
              <span>{loadError}</span>
              <Button onClick={onRetryLoad} size="sm" variant="outline">
                {t('retry')}
              </Button>
            </div>
          </Alert>
        ) : null}
        {state === 'error' ? null : (
          <ServiceMessageForm loading={state === 'loading'} stored={stored ?? ''} {...form} />
        )}
      </CardContent>
    </Card>
  );
}
