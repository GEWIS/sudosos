import { ApiError, usePayoutPdf, usePayoutRequest, type PayoutErrorKey } from '@sudosos/api';
import { Dialog, DialogContent, DialogTitle, type DialogContentProps } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CancelPayoutButton } from '../../../components/payouts/CancelPayoutButton';
import { PayoutDetail } from './PayoutDetail';

export interface PayoutDetailDialogProps {
  requestId?: number;
  userId: number;
  canCancel: boolean;
  onClose: () => void;
  onCloseAutoFocus: DialogContentProps['onCloseAutoFocus'];
}

export function PayoutDetailDialog({ requestId, userId, canCancel, onClose, onCloseAutoFocus }: PayoutDetailDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  return (
    <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open={requestId !== undefined}>
      <DialogContent
        aria-describedby={undefined}
        closeLabel={t('close')}
        layout="sheet"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {requestId === undefined ? (
          <DialogTitle className="sr-only">{t('detail.title')}</DialogTitle>
        ) : (
          <LoadedPayoutDetail canCancel={canCancel} key={requestId} requestId={requestId} userId={userId} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function LoadedPayoutDetail({ requestId, userId, canCancel }: { requestId: number; userId: number; canCancel: boolean }) {
  const detail = usePayoutRequest(requestId);
  const pdf = usePayoutPdf();
  const [notice, setNotice] = useState<PayoutErrorKey | null>(null);
  const request = detail.data;
  const refused = detail.error instanceof ApiError && [403, 404].includes(detail.error.status);

  if (refused || (request && request.requestedBy.id !== userId)) return <PayoutDetail state="notFound" />;
  if (!request && detail.isError) return <PayoutDetail onRetry={() => void detail.refetch()} state="failed" />;
  if (!request) return <PayoutDetail state="loading" />;
  return (
    <PayoutDetail
      cancelButton={
        canCancel ? (
          <CancelPayoutButton
            onCancelled={() => setNotice(null)}
            onFailed={(error) => setNotice(error === 'invalidStateTransition' ? null : error)}
            requestId={requestId}
          />
        ) : null
      }
      notice={notice}
      pdf={pdf}
      request={request}
      state="ready"
      userId={userId}
    />
  );
}
