import { Badge } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface RoleKindBadgeProps {
  systemDefault: boolean;
}

export function RoleKindBadge({ systemDefault }: RoleKindBadgeProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  return (
    <Badge className="tracking-[0.01em]" variant={systemDefault ? 'neutral' : 'outline'}>
      {systemDefault ? t('kinds.system') : t('kinds.custom')}
    </Badge>
  );
}
