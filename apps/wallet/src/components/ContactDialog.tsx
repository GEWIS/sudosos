import {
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
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { contactAddresses } from '../lib/contact-addresses';

function Contact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-semibold text-foreground">{label}</span>
      {children}
    </div>
  );
}

function MailAddress({ email }: { email: string }) {
  return (
    <a className="underline underline-offset-2 transition-colors hover:text-accent-text" href={`mailto:${email}`}>
      {email}
    </a>
  );
}

function WebAddress({ url }: { url: string }) {
  return (
    <a
      className="break-all underline underline-offset-2 transition-colors hover:text-accent-text"
      href={url}
      rel="noopener noreferrer"
      target="_blank"
    >
      {url}
    </a>
  );
}

export function ContactDialog({ trigger }: { trigger: ReactNode }) {
  const { t } = useTranslation();
  const { financial, privacy, secretary } = contactAddresses();
  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-sm" closeLabel={t('app.close')}>
        <DialogHeader>
          <DialogTitle>{t('app.contact')}</DialogTitle>
          <DialogDescription className="sr-only">{t('app.contactDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-sm">
          <Contact label={t('app.contactMemberDetails')}>
            <MailAddress email={secretary} />
          </Contact>
          <Contact label={t('app.contactPrivacy')}>
            <MailAddress email={privacy} />
          </Contact>
          <Contact label={t('app.contactFinancial')}>
            <MailAddress email={financial} />
          </Contact>
          <Contact label={t('app.contactSecurity')}>
            <WebAddress url="https://gewis.nl/.well-known/security.txt" />
          </Contact>
          <Contact label={t('app.contactCode')}>
            <WebAddress url="https://github.com/GEWIS/sudosos" />
          </Contact>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button className="h-11">{t('app.ok')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
