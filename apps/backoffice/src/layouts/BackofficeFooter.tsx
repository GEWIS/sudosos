import { useSaveBetaPreference, useSession } from '@sudosos/api';
import {
  AppFooter,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { financialContactEmail } from '../lib/contact-addresses';

function ReturnToClassicButton({ userId, label }: { userId: number; label: string }) {
  const { t } = useTranslation();
  const preference = useSaveBetaPreference(userId);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        className="text-xs text-muted-foreground no-underline hover:text-foreground"
        disabled={preference.pending}
        onClick={() => preference.save(false, () => window.location.assign('/disable-beta'))}
        variant="link"
      >
        {label}
      </Button>
      {preference.failed ? (
        <span className="text-sm text-destructive" role="alert">
          {t('shell.betaSaveFailed')}
        </span>
      ) : null}
    </span>
  );
}

export interface BackofficeFooterProps {
  className?: string;
  containerClassName?: string;
}

export function BackofficeFooter({
  className,
  containerClassName = 'max-w-none',
}: BackofficeFooterProps) {
  const { t } = useTranslation();
  const { status, user } = useSession();
  const financialEmail = financialContactEmail();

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
        <div className="flex justify-end pt-1">
          <DialogClose asChild>
            <Button size="sm">{t('app.ok')}</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );

  const links = [contactTrigger];

  if (import.meta.env.VITE_WALLET_TRIAL === 'true') {
    if (status === 'authenticated' && user) {
      links.push(
        <ReturnToClassicButton key={user.id} label={t('app.returnToClassic')} userId={user.id} />,
      );
    } else if (status === 'anonymous') {
      links.push(
        <a
          key="leave-trial"
          className="transition-colors hover:text-foreground"
          href="/disable-beta"
        >
          {t('app.returnToClassic')}
        </a>,
      );
    }
  }

  return (
    <AppFooter
      className={className}
      containerClassName={containerClassName}
      links={links}
      navLabel={t('app.footerNav')}
    />
  );
}
