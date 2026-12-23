import type { PayoutRequestResponse } from '@sudosos/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Money,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatPayoutReference, formatUserName } from '../hooks/member-payouts.pure';

export type PayoutConfirmAction = 'approve' | 'deny' | 'cancel';

export interface ConfirmPayoutActionDialogProps {
  action: PayoutConfirmAction | null;
  payout: PayoutRequestResponse;
  liveBalanceCents?: number;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (action: PayoutConfirmAction) => void;
}

export function ConfirmPayoutActionDialog({
  action,
  payout,
  liveBalanceCents,
  busy,
  onOpenChange,
  onConfirm,
}: ConfirmPayoutActionDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const requester = formatUserName(payout.requestedBy);
  const amountCents = payout.amount.amount;
  const formattedAmount = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
  }).format(amountCents / 100);
  const projectedBalance =
    liveBalanceCents === undefined ? undefined : liveBalanceCents - amountCents;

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
    <Dialog onOpenChange={onOpenChange} open={action !== null}>
      <DialogContent>
        {action ? (
          <>
            <DialogHeader>
              <DialogTitle>{t(titleKey)}</DialogTitle>
              <DialogDescription>
                {t(descriptionKey, { requester, amount: formattedAmount })}
              </DialogDescription>
            </DialogHeader>

            <dl className="divide-y divide-border rounded-lg border border-border bg-muted/30 px-4 text-sm">
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-muted-foreground">{t('detail.reference')}</dt>
                <dd className="font-medium tabular-nums">{formatPayoutReference(payout.id)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-muted-foreground">{t('detail.requesterName')}</dt>
                <dd className="font-medium">{requester}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2">
                <dt className="text-muted-foreground">{t('detail.amount')}</dt>
                <dd className="font-semibold">
                  <Money cents={amountCents} locale={locale} />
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
                    <dd className="font-mono font-medium">{payout.bankAccountNumber}</dd>
                  </div>
                  {liveBalanceCents !== undefined && projectedBalance !== undefined ? (
                    <>
                      <div className="flex items-center justify-between gap-4 py-2">
                        <dt className="text-muted-foreground">{t('detail.liveBalance')}</dt>
                        <dd className="font-medium">
                          <Money cents={liveBalanceCents} locale={locale} />
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4 py-2">
                        <dt className="text-muted-foreground">{t('detail.projectedBalance')}</dt>
                        <dd className="font-medium">
                          <Money cents={projectedBalance} locale={locale} />
                        </dd>
                      </div>
                    </>
                  ) : null}
                </>
              ) : null}
            </dl>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                disabled={busy}
                onClick={() => onOpenChange(false)}
                type="button"
                variant="outline"
              >
                {t('actions.keep')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => onConfirm(action)}
                type="button"
                variant={action === 'approve' ? 'primary' : 'destructive'}
              >
                {busy ? t('actions.working') : t(confirmLabelKey)}
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
