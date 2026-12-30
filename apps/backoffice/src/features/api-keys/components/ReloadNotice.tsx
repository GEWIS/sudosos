import { Alert, Button } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function ReloadNotice({ onReload }: { onReload: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  return (
    <Alert variant="warning">
      <span className="flex flex-wrap items-center gap-3">
        {t('errors.notReloaded')}
        <Button onClick={onReload} size="sm" type="button" variant="outline">
          {t('actions.retry')}
        </Button>
      </span>
    </Alert>
  );
}
