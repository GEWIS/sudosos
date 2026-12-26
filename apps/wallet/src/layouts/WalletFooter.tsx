import { useSession } from '@sudosos/api';
import { AppFooter } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BetaPreferenceButton } from '../components/BetaPreferenceButton';
import { ContactDialog } from '../components/ContactDialog';

export interface WalletFooterProps {
  className?: string;
  showTerms?: boolean;
}

export function WalletFooter({ className, showTerms = true }: WalletFooterProps) {
  const { t } = useTranslation();
  const { status, user } = useSession();

  const contactTrigger = (
    <ContactDialog
      key="contact"
      trigger={
        <button
          className="cursor-pointer transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          type="button"
        >
          {t('app.contact')}
        </button>
      }
    />
  );

  const links = showTerms
    ? [
        <Link key="terms" className="transition-colors hover:text-foreground" to="/terms">
          {t('app.terms')}
        </Link>,
        contactTrigger,
      ]
    : [contactTrigger];

  if (import.meta.env.VITE_WALLET_TRIAL === 'true') {
    if (status === 'authenticated' && user) {
      links.push(
        <BetaPreferenceButton key={user.id} userId={user.id} enabled={false} label={t('app.returnToClassic')} footer />,
      );
    } else if (status === 'anonymous') {
      links.push(
        <a key="leave-trial" className="transition-colors hover:text-foreground" href="/disable-beta">
          {t('app.returnToClassic')}
        </a>,
      );
    }
  }

  return <AppFooter className={className} links={links} navLabel={t('app.footerNav')} />;
}
