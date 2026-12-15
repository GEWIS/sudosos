import {
  useAcceptTermsOfService,
  useLatestTermsOfService,
  useSession,
  type SessionState,
} from '@sudosos/api';
import { Alert, Button, Checkbox, Label, LazyMarkdown } from '@sudosos/ui';
import { Component, Suspense, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { acceptTermsErrorKey } from '../errors';
import { useAuthTranslation } from '../i18n';
import type { AcceptTermsInput } from '../schemas';

export interface TermsOfServiceGateProps {
  onAccepted?: (session: SessionState) => void;
}

class TermsErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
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

  const loading = (
    <p className="text-sm text-muted-foreground" role="status">
      {t('common.loading')}
    </p>
  );
  const loadFailed = <Alert variant="destructive">{t('tos.loadFailed')}</Alert>;
  if (terms.isPending) return loading;
  if (terms.isError) return loadFailed;

  const { versionNumber, content } = terms.data;
  const onSubmit = handleSubmit(({ extensiveDataProcessing }) =>
    accept.mutate(
      { version: versionNumber, extensiveDataProcessing },
      {
        onSuccess(session) {
          if (session) onAccepted?.(session);
        },
      },
    ),
  );

  return (
    <TermsErrorBoundary fallback={loadFailed}>
      <Suspense fallback={loading}>
        <form className="flex flex-col gap-4" onSubmit={onSubmit}>
          <p className="text-xs text-muted-foreground">{t('tos.version', { version: versionNumber })}</p>
          <LazyMarkdown headingLevel={2} source={content} />
          {/* Pinned to the bottom of the screen while the terms scroll, so accepting never needs a
              scroll to the end. In a full-page screenshot it lands after the text. */}
          <div className="sticky bottom-0 flex flex-col gap-3 border-t border-border bg-background pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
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
          </div>
        </form>
      </Suspense>
    </TermsErrorBoundary>
  );
}
