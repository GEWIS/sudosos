import { Badge } from '@sudosos/ui';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ApiKeyStatus } from '../hooks/expiry.pure';

const VARIANT = {
  active: 'success',
  expiring: 'warning',
  expired: 'destructive',
  inactive: 'secondary',
} as const;

export function ApiKeyStatusBadge({ status }: { status: ApiKeyStatus }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  return (
    <Badge className="whitespace-nowrap" variant={VARIANT[status]}>
      {status === 'expired' ? <CircleAlert aria-hidden="true" className="size-3.5" /> : null}
      {t(`status.${status}`)}
    </Badge>
  );
}
