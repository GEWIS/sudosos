import { useSession } from '@sudosos/api';
import { DocumentTitle } from '@sudosos/ui';
import { useCanGoBack, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { createFeatureRouteApi } from '../../../route-trees';
import { WrappedPage } from '../components/WrappedPage';
import { useWrappedPage } from '../hooks/useWrappedPage';
import type { WrappedRouter } from '../routes';

const wrappedRoute = createFeatureRouteApi<WrappedRouter>()('/authenticated/wrapped');

export function WrappedView() {
  const { user, status } = useSession();
  if (!user || status !== 'authenticated') return null;
  return <MyWrapped firstName={user.firstName ?? ''} id={user.id} key={user.id} />;
}

function MyWrapped({ id, firstName }: { id: number; firstName: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'wrapped' });
  const { card } = wrappedRoute.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const page = useWrappedPage(id);
  return (
    <>
      <DocumentTitle name={t('menu')} />
      <WrappedPage
        {...page}
        card={card}
        firstName={firstName}
        onCardChange={(next) => void navigate({ to: '/wrapped', search: { card: next }, replace: true, resetScroll: false })}
        onClose={() => {
          if (canGoBack) router.history.back();
          else void navigate({ to: '/' });
        }}
      />
    </>
  );
}
