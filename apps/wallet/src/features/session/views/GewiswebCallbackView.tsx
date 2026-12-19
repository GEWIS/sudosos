import { useAuthTranslation } from '@sudosos/auth';
import { Alert, Button } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { isOtherAppPath } from '../../../layouts/route-access.pure';
import { createFeatureRouteApi } from '../../../route-trees';
import type { SessionRouter } from '../routes';
import { GewiswebCallbackCard } from './GewiswebCallbackPending';

const callbackRoute = createFeatureRouteApi<SessionRouter>()('/public/auth/gewisweb/callback');

export function GewiswebCallbackView() {
  const { t } = useTranslation();
  const authT = useAuthTranslation();
  const { failure, next } = callbackRoute.useLoaderData();
  return (
    <GewiswebCallbackCard>
      <Alert variant="destructive">{authT(failure)}</Alert>
      <Button asChild className="self-start" variant="link">
        {isOtherAppPath(next) ? (
          <a href="/backoffice/login">{t('session.login.back')}</a>
        ) : (
          <Link to="/login">{t('session.login.back')}</Link>
        )}
      </Button>
    </GewiswebCallbackCard>
  );
}
