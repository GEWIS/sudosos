import { useGewiswebPublicToken } from '@sudosos/api';
import { Button, GewisCrest } from '@sudosos/ui';
import { buildGewiswebLoginUrl, createNonce, storeGewiswebLogin } from '../gewisweb';
import { useAuthTranslation } from '../i18n';

export interface GewiswebSignInButtonProps {
  next: string;
  navigate: (href: string) => void;
}

export function GewiswebSignInButton({ next, navigate }: GewiswebSignInButtonProps) {
  const t = useAuthTranslation();
  const { data: appToken } = useGewiswebPublicToken();
  if (!appToken) return null;

  const start = () => {
    const nonce = createNonce();
    storeGewiswebLogin({ nonce, next });
    navigate(buildGewiswebLoginUrl(appToken, nonce));
  };

  return (
    <Button className="w-full" onClick={start} size="lg">
      <GewisCrest className="h-5 w-auto" />
      {t('gewisweb.signIn')}
    </Button>
  );
}
