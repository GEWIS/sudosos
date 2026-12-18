import {
  BACKOFFICE_DOMAINS,
  type BackofficeDomain,
  type BackofficeSection,
  type SectionSession,
} from '../sections';

export interface DomainGroup {
  domain: BackofficeDomain;
  sections: readonly BackofficeSection[];
}

export function visibleSections(
  sections: readonly BackofficeSection[],
  session: SectionSession,
): BackofficeSection[] {
  return sections.filter((section) => section.isVisible(session));
}

export function groupByDomain(sections: readonly BackofficeSection[]): DomainGroup[] {
  return BACKOFFICE_DOMAINS.map((domain) => ({
    domain,
    sections: sections.filter((section) => section.domain === domain),
  })).filter((group) => group.sections.length > 0);
}

export function sectionAt(
  pathname: string,
  sections: readonly BackofficeSection[],
): BackofficeSection | undefined {
  return sections.find((section) => pathname === section.to || pathname.startsWith(`${section.to}/`));
}

export type BackofficeAccess =
  | 'maintenance'
  | 'checking'
  | 'unknown'
  | 'refused'
  | 'no-sections-yet'
  | 'no-access'
  | 'granted';

export function backofficeAccess(input: {
  backofficeSession: boolean;
  maintenanceBlocks: boolean;
  maintenancePending: boolean;
  hydrated: boolean;
  hydrationFailed: boolean;
  registered: number;
  visible: number;
}): BackofficeAccess {
  if (!input.backofficeSession) return 'refused';
  if (input.maintenanceBlocks) return 'maintenance';
  if (!input.hydrated) return input.hydrationFailed && !input.maintenancePending ? 'unknown' : 'checking';
  if (input.registered === 0) return 'no-sections-yet';
  return input.visible === 0 ? 'no-access' : 'granted';
}
