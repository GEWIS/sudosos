import { cn } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { textLinkClass } from './profile-styles';

export function MailLink({ email, className, children }: { email: string; className?: string; children?: ReactNode }) {
  return (
    <a className={cn(textLinkClass, className)} href={`mailto:${email}`}>
      {children ?? email}
    </a>
  );
}

export function ExternalLink({ href, children, className }: { href: string; children?: ReactNode; className?: string }) {
  return (
    <a className={cn(textLinkClass, className)} href={href} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  );
}
