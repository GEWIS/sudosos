import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { ApiKeyFields } from '../hooks/key-form.pure';
import { ApiKeyForm, type ApiKeyFormContext } from './ApiKeyForm';
import { SecretStep } from './SecretStep';

export interface CreateApiKeyDialogProps extends ApiKeyFormContext {
  secret: string | undefined;
  onSubmit: (fields: ApiKeyFields) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function CreateApiKeyDialog({
  secret,
  onSubmit,
  onCloseAutoFocus,
  ...form
}: CreateApiKeyDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const showsSecret = secret !== undefined;

  return (
    <Dialog busy={form.pending || showsSecret} onOpenChange={form.onCancel} open>
      <DialogContent
        className={showsSecret ? undefined : 'max-w-2xl'}
        closeClassName={showsSecret ? 'hidden' : undefined}
        closeLabel={t('close')}
        onCloseAutoFocus={onCloseAutoFocus}
        {...(showsSecret ? {} : { 'aria-describedby': undefined })}
      >
        {showsSecret ? (
          <SecretStep onDone={form.onCancel} secret={secret} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('create.title')}</DialogTitle>
            </DialogHeader>
            <ApiKeyForm {...form} onSubmit={onSubmit} submitLabel={t('create.submit')} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
