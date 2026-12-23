import { Alert, Button } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface RefreshFailedProps {
  message: string;
  onRetry: () => void;
}

export function RefreshFailed({ message, onRetry }: RefreshFailedProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  return (
    <Alert className="shrink-0" role="alert" variant="warning">
      <div className="flex flex-wrap items-center gap-3">
        <span>{message}</span>
        <Button onClick={onRetry} size="sm" type="button" variant="outline">
          {t('actions.retry')}
        </Button>
      </div>
    </Alert>
  );
}
