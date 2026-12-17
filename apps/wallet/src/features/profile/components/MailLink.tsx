import type { ReactNode } from 'react';
import { textLinkClass } from './profile-styles';

export function MailLink({ email, children }: { email: string; children?: ReactNode }) {
  return (
    <a className={textLinkClass} href={`mailto:${email}`}>
      {children ?? email}
    </a>
  );
}

export function ExternalLink({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a className={textLinkClass} href={href} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  );
}
