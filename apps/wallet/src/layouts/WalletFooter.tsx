import { useSession } from '@sudosos/api';
import {
  AppFooter,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BetaPreferenceButton } from '../components/BetaPreferenceButton';
import { contactAddresses } from '../lib/contact-addresses';

export interface WalletFooterProps {
  className?: string;
  showTerms?: boolean;
}

export function WalletFooter({ className, showTerms = true }: WalletFooterProps) {
  const { t } = useTranslation();
  const { status, user } = useSession();
  const { financial: financialEmail } = contactAddresses();

  const contactTrigger = (
    <Dialog key="contact">
      <DialogTrigger asChild>
        <button
          className="cursor-pointer transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          type="button"
        >
          {t('app.contact')}
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-sm" closeLabel={t('app.close')}>
        <DialogHeader>
          <DialogTitle>{t('app.contact')}</DialogTitle>
          <DialogDescription className="sr-only">{t('app.contactDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-foreground">{t('app.contactFinancial')}</span>
            <a
              className="underline underline-offset-2 transition-colors hover:text-accent-text"
              href={`mailto:${financialEmail}`}
            >
              {financialEmail}
            </a>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-foreground">{t('app.contactSecurity')}</span>
            <a
              className="break-all underline underline-offset-2 transition-colors hover:text-accent-text"
              href="https://gewis.nl/.well-known/security.txt"
              rel="noopener noreferrer"
              target="_blank"
            >
              https://gewis.nl/.well-known/security.txt
            </a>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-foreground">{t('app.contactCode')}</span>
            <a
              className="break-all underline underline-offset-2 transition-colors hover:text-accent-text"
              href="https://github.com/GEWIS/sudosos"
              rel="noopener noreferrer"
              target="_blank"
            >
              https://github.com/GEWIS/sudosos
            </a>
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button className="h-11">{t('app.ok')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
