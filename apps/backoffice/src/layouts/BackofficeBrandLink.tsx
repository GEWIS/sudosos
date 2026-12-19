import { BrandLockup } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export function BackofficeBrandLink() {
  const { t } = useTranslation();

  return (
    <BrandLockup asChild label={t('app.name')}>
      <Link to="/" />
    </BrandLockup>
  );
}
