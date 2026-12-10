import { useGewiswebPublicToken } from '@sudosos/api';
import { Button, GewisCrest } from '@sudosos/ui';
import { buildGewiswebLoginUrl, createNonce, storeGewiswebLogin } from '../gewisweb';
import { useAuthTranslation } from '../i18n';

export interface GewiswebSignInButtonProps {
  /** Same-origin path to return to after signing in. */
  next: string;
  /** Leave the app for the GEWIS Web login page, for example with the router's `navigate`. */
  navigate: (href: string) => void;
}

/** Starts GEWIS Web SSO. Renders nothing when the backend has no GEWIS Web app configured. */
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
