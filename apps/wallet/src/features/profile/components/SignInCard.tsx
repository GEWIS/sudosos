import { Card, CardTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { profileCardClass } from './profile-styles';

export function SignInCard({ method }: { method: 'gewis' }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('signIn.title')}</CardTitle>
      <p>{t(`signIn.${method}`)}</p>
    </Card>
  );
}
