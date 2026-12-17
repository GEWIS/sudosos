import { Alert, Card, CardTitle } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { PasswordChange } from '../hooks/usePasswordChange';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { profileCardClass } from './profile-styles';

export type SignInCardProps = { state: 'loading' | 'ready' } & PasswordChange;

export function SignInCard({ state, password, changed }: SignInCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('signIn.title')}</CardTitle>
      <div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <ChangePasswordDialog {...password} />
        </div>
        {state === 'loading' ? null : (
          <div role="status">
            {changed ? (
              <Alert className="mt-4" role="none" variant="success">
                {t('signIn.passwordChanged')}
              </Alert>
            ) : null}
          </div>
        )}
      </div>
    </Card>
  );
}
