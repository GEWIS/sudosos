import {
  useAcceptTermsOfService,
  useLatestTermsOfService,
  useSession,
  type SessionState,
} from '@sudosos/api';
import { Alert, Button, Checkbox, Label, Markdown } from '@sudosos/ui';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { acceptTermsErrorKey } from '../errors';
import { useAuthTranslation } from '../i18n';
import type { AcceptTermsInput } from '../schemas';

export interface TermsOfServiceGateProps {
  onAccepted?: (session: SessionState) => void;
}

/**
 * Accept the current Terms of Service, then refresh the token (`acceptTos` returns none).
 * The consent box starts at the user's stored choice: unchecked for new users, and accepting a
 * new version does not silently withdraw earlier consent.
 */
export function TermsOfServiceGate({ onAccepted }: TermsOfServiceGateProps) {
  const t = useAuthTranslation();
  const terms = useLatestTermsOfService();
  const accept = useAcceptTermsOfService();
  const { user } = useSession();
  const previouslyConsented = user?.extensiveDataProcessing === true;
  const { control, handleSubmit } = useForm<AcceptTermsInput>({
    defaultValues: { extensiveDataProcessing: previouslyConsented },
  });
  const consent = useWatch({ control, name: 'extensiveDataProcessing' });

  if (terms.isPending) {
    return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>;
  }
  if (terms.isError) {
    return <Alert variant="destructive">{t('tos.loadFailed')}</Alert>;
  }

  const { versionNumber, content } = terms.data;
  const onSubmit = handleSubmit(({ extensiveDataProcessing }) =>
    accept.mutate({ version: versionNumber, extensiveDataProcessing }, { onSuccess: onAccepted }),
  );

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <p className="text-xs text-muted-foreground">{t('tos.version', { version: versionNumber })}</p>
      <Markdown
        className="rounded-md border border-border p-4"
        headingLevel={2}
        loadingLabel={t('common.loading')}
        source={content}
      />
      <div className="flex items-start gap-2">
        <Controller
          control={control}
          name="extensiveDataProcessing"
          render={({ field }) => (
            <Checkbox
              checked={field.value}
              id="tos-extensive-data-processing"
              onBlur={field.onBlur}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              ref={field.ref}
            />
          )}
        />
        <Label className="leading-snug" htmlFor="tos-extensive-data-processing">
          {t('tos.extensiveDataProcessing')}
        </Label>
      </div>
      {previouslyConsented && !consent ? (
        <Alert variant="warning">{t('tos.withdrawWarning')}</Alert>
      ) : null}
      {accept.error ? (
        <Alert variant="destructive">{t(acceptTermsErrorKey(accept.error))}</Alert>
      ) : null}
      <Button disabled={accept.isPending} type="submit">
        {accept.isPending ? t('tos.accepting') : t('tos.accept')}
      </Button>
    </form>
  );
}
