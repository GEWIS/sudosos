import { formatPayoutReference, groupIban, type PayoutRequestResponse } from '@sudosos/api';
import { Alert, ConfirmDialog, Money } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatUserName } from '../hooks/member-payouts.pure';

export type PayoutConfirmAction = 'approve' | 'deny' | 'cancel';

export interface ConfirmPayoutActionDialogProps {
  action: PayoutConfirmAction | null;
  payout: PayoutRequestResponse;
  amountChanged: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (action: PayoutConfirmAction) => void;
}

export function ConfirmPayoutActionDialog({
  action,
  payout,
  amountChanged,
  busy,
  onOpenChange,
  onConfirm,
}: ConfirmPayoutActionDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  if (action === null) return null;
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const requester = formatUserName(payout.requestedBy);

  const titleKey =
    action === 'approve'
      ? 'confirm.approveTitle'
      : action === 'deny'
        ? 'confirm.denyTitle'
        : 'confirm.cancelTitle';
  const descriptionKey =
    action === 'approve'
      ? 'confirm.approveDescription'
      : action === 'deny'
        ? 'confirm.denyDescription'
        : 'confirm.cancelDescription';
  const confirmLabelKey =
    action === 'approve'
      ? 'actions.confirmApprove'
      : action === 'deny'
        ? 'actions.confirmDeny'
        : 'actions.confirmCancel';

  return (
    <ConfirmDialog
      busy={busy}
      cancelLabel={
        action === 'cancel' ? t('actions.keepRequest') : t('actions.dialogCancel')
      }
      closeLabel={t('actions.close')}
      confirmLabel={t(confirmLabelKey)}
      description={t(descriptionKey, { requester })}
      onConfirm={() => onConfirm(action)}
      onOpenChange={onOpenChange}
      open
      pendingLabel={t('actions.working')}
      title={t(titleKey)}
      tone={action === 'approve' ? 'primary' : 'destructive'}
    >
      {action === 'approve' && amountChanged ? (
        <Alert role="alert" variant="warning">
          {t('confirm.amountChanged')}
        </Alert>
      ) : null}
      {action === 'approve' && payout.closeAccount ? (
        <Alert variant="warning">{t('confirm.closesAccount')}</Alert>
      ) : null}

      <dl className="divide-y divide-border rounded-lg border border-border bg-muted/30 px-4 text-sm">
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-muted-foreground">{t('detail.reference')}</dt>
          <dd className="font-medium tabular-nums" data-proof-mask="compact">
            {formatPayoutReference(payout.id)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-muted-foreground">{t('detail.requesterName')}</dt>
          <dd className="font-medium">{requester}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-muted-foreground">{t('detail.amount')}</dt>
          <dd className="font-semibold">
            <Money cents={payout.amount.amount} locale={locale} />
          </dd>
        </div>
        {action === 'approve' ? (
          <>
            <div className="flex items-center justify-between gap-4 py-2">
              <dt className="text-muted-foreground">{t('detail.accountName')}</dt>
              <dd className="font-medium">{payout.bankAccountName}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2">
              <dt className="text-muted-foreground">{t('detail.iban')}</dt>
              <dd className="font-mono font-medium">{groupIban(payout.bankAccountNumber)}</dd>
            </div>
          </>
        ) : null}
      </dl>
    </ConfirmDialog>
  );
}
