import { Alert } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface SellerPayoutWarningItem {
  id: number;
  reference: string;
}

export interface SellerPayoutWarningGroup {
  sellerId: number;
  sellerName: string;
  payouts: readonly SellerPayoutWarningItem[];
}

export function SellerPayoutWarnings({ warnings }: { warnings: readonly SellerPayoutWarningGroup[] }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  if (warnings.length === 0) return null;
  return (
    <div className="flex shrink-0 flex-col gap-2" data-testid="seller-payout-warnings">
      {warnings.map((warning) => (
        <Alert key={warning.sellerId} variant="warning">
          {warning.payouts
            .map((payout) =>
              t('sellerPayoutWarning', {
                seller: warning.sellerName,
                payoutId: payout.id,
                reference: payout.reference,
              }),
            )
            .join(' ')}
        </Alert>
      ))}
    </div>
  );
}
