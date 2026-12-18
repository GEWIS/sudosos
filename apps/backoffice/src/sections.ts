import type { SessionContextValue } from '@sudosos/api';
import type { LucideIcon } from 'lucide-react';

export const BACKOFFICE_DOMAINS = [
  'people',
  'catalog',
  'money-in',
  'money-out',
  'ledger',
  'operations',
] as const;

export type BackofficeDomain = (typeof BACKOFFICE_DOMAINS)[number];

export type SectionSession = Pick<SessionContextValue, 'can' | 'user'>;

export interface BackofficeSection {
  id: string;
  domain: BackofficeDomain;
  to: `/${string}`;
  labelKey: string;
  icon: LucideIcon;
  isVisible: (session: SectionSession) => boolean;
}

interface SectionModule {
  section: BackofficeSection;
}

const sectionModules = import.meta.glob<SectionModule>('./features/*/section.ts', { eager: true });

export const registeredSections: readonly BackofficeSection[] = Object.values(sectionModules).map(
  (mod) => mod.section,
);
