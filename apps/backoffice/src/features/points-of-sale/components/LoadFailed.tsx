import { Alert, Button } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface LoadFailedProps {
  title: string;
  description?: string;
  onRetry: () => void;
}

export function LoadFailed({ title, description, onRetry }: LoadFailedProps) {
  const { t } = useTranslation();

  return (
    <Alert title={title} variant="destructive">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{description ?? t('points-of-sale.detail.errorDescription')}</span>
        <Button onClick={onRetry} size="sm" variant="outline">
          {t('points-of-sale.actions.retry')}
        </Button>
      </div>
    </Alert>
  );
}
