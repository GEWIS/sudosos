import type { ApiKeyErrorKind, ApiKeyResponse } from '@sudosos/api';
import { Alert, ConfirmDialog } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';
import { wasUsedRecently } from '../hooks/expiry.pure';

export interface RevokeApiKeyDialogProps {
  apiKey: ApiKeyResponse;
  today: string;
  pending: boolean;
  error: ApiKeyErrorKind | null;
  onConfirm: () => void;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function RevokeApiKeyDialog({
  apiKey,
  today,
  pending,
  error,
  onConfirm,
  onClose,
  onCloseAutoFocus,
}: RevokeApiKeyDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const { lastUsedAt, name } = apiKey;
  const lastUsed = wasUsedRecently(lastUsedAt, today)
    ? t('revoke.lastUsed', { date: formatDateTime(lastUsedAt, i18n.language, AMSTERDAM_TIME_ZONE) })
    : '';
  const alreadyRevoked = error === 'not-found';

  return (
    <ConfirmDialog
      busy={pending}
      cancelLabel={t('actions.cancel')}
      closeLabel={t('close')}
      confirmDisabled={alreadyRevoked}
      confirmLabel={t('revoke.submit')}
      description={`${t('revoke.body')} ${lastUsed}`.trim()}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={onConfirm}
      onOpenChange={onClose}
      open
      title={t('revoke.title', { name })}
    >
      {error ? (
        <Alert variant="destructive">
          {t(alreadyRevoked ? 'errors.notFound' : 'errors.failed')}
        </Alert>
      ) : null}
    </ConfirmDialog>
  );
}
