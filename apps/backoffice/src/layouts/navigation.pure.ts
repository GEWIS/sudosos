import type { BackofficeAccessInput } from '@sudosos/api';
import type { ComponentType } from 'react';
import { BACKOFFICE_BASE } from './route-access.pure';

export const BACKOFFICE_DOMAINS = [
  { id: 'people', labelKey: 'shell.domains.people' },
  { id: 'catalog', labelKey: 'shell.domains.catalog' },
  { id: 'money-in', labelKey: 'shell.domains.money-in' },
  { id: 'money-out', labelKey: 'shell.domains.money-out' },
  { id: 'ledger', labelKey: 'shell.domains.ledger' },
  { id: 'operations', labelKey: 'shell.domains.operations' },
] as const;

export type BackofficeDomainDefinition = (typeof BACKOFFICE_DOMAINS)[number];
export type BackofficeDomainId = BackofficeDomainDefinition['id'];

export type BackofficeNavIcon = ComponentType<{
  'aria-hidden'?: boolean | 'true' | 'false';
  className?: string;
}>;

export interface BackofficeNavItem {
  readonly id: string;
  readonly domain: BackofficeDomainId;
  readonly order: number;
  readonly to: string;
  readonly labelKey: string;
  readonly icon?: BackofficeNavIcon;
  readonly isAllowed: (access: BackofficeAccessInput) => boolean;
}

export interface BackofficeNavGroup {
  readonly domain: BackofficeDomainDefinition;
  readonly items: readonly BackofficeNavItem[];
}

export function toRelativeBackofficePath(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? '/';
  const withoutBase =
    pathname === BACKOFFICE_BASE
      ? '/'
      : pathname.startsWith(`${BACKOFFICE_BASE}/`)
        ? pathname.slice(BACKOFFICE_BASE.length)
        : pathname;
  if (withoutBase.length > 1) return withoutBase.replace(/\/+$/, '');
  return withoutBase || '/';
}

export function isOverviewPath(pathname: string): boolean {
  return toRelativeBackofficePath(pathname) === '/';
}

export function isNavItemActive(currentPathname: string, itemTo: string): boolean {
  const current = toRelativeBackofficePath(currentPathname);
  const target = toRelativeBackofficePath(itemTo);
  if (target === '/') return current === '/';
  return current === target || current.startsWith(`${target}/`);
}

export function groupVisibleNavItems(
  items: readonly BackofficeNavItem[],
  access: BackofficeAccessInput,
): BackofficeNavGroup[] {
  const visible = items.filter((item) => item.isAllowed(access));
  const groups: BackofficeNavGroup[] = [];
  for (const domain of BACKOFFICE_DOMAINS) {
    const domainItems = visible
      .filter((item) => item.domain === domain.id)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    if (domainItems.length > 0) {
      groups.push({ domain, items: domainItems });
    }
  }
  return groups;
}
