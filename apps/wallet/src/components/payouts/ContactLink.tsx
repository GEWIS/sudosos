import type { ReactNode } from 'react';

export function ContactLink({ email, children }: { email: string; children?: ReactNode }) {
  return (
    <a
      className="rounded-sm font-medium wrap-anywhere text-accent-text underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
      href={`mailto:${email}`}
    >
      {children ?? email}
    </a>
  );
}
