import { useConfirmQrSession, useQrSessionStatus } from '@sudosos/api';
import { Alert, Button } from '@sudosos/ui';
import { qrErrorKey } from '../errors';
import { useAuthTranslation } from '../i18n';
import { qrStatusView } from '../qr-view';

export interface QrConfirmPanelProps {
  sessionId: string;
}

/**
 * Confirm a till's QR sign-in. The page names the till and warns before the button; it never
 * confirms on load. The till receives a token scoped to itself, not the wallet session.
 * Render it with `key={sessionId}`, so a second request starts without the first one's result.
 */
export function QrConfirmPanel({ sessionId }: QrConfirmPanelProps) {
  const t = useAuthTranslation();
  const normalizedId = sessionId.trim();
  const status = useQrSessionStatus(normalizedId);
  const confirm = useConfirmQrSession();
  const till = status.data?.pointOfSale.name ?? '';
  const view = !normalizedId
    ? 'not-found'
    : qrStatusView({
        status: status.data?.status,
        statusError: status.error,
        confirmed: confirm.isSuccess,
        confirmError: confirm.error,
      });

  switch (view) {
    case 'loading':
      return <p className="text-sm text-muted-foreground">{t('common.loading')}</p>;
    case 'confirmed':
      return <Alert variant="success">{t('qr.confirmed', { till })}</Alert>;
    case 'used':
      return <Alert>{t('qr.used')}</Alert>;
    case 'cancelled':
      return <Alert>{t('qr.cancelled')}</Alert>;
    case 'expired':
      return <Alert>{t('qr.expired')}</Alert>;
    case 'not-found':
      return <Alert variant="destructive">{t('qr.notFound')}</Alert>;
    case 'error':
      return <Alert variant="destructive">{t(qrErrorKey(status.error))}</Alert>;
    case 'confirmable':
      return (
        <div className="flex flex-col gap-4">
          <p className="text-base font-medium">{t('qr.request', { till })}</p>
          <Alert variant="warning">{t('qr.warning')}</Alert>
          {confirm.error ? (
            <Alert variant="destructive">{t(qrErrorKey(confirm.error))}</Alert>
          ) : null}
          <Button
            disabled={confirm.isPending}
            onClick={() => confirm.mutate({ path: { sessionId: normalizedId } })}
          >
            {confirm.isPending ? t('qr.confirming') : t('qr.confirm')}
          </Button>
        </div>
      );
    default:
      return null;
  }
}
