import { useRouteContext } from '@tanstack/react-router';
import type { BackofficeNavItem } from './navigation.pure';

export function useBackofficeNavItems(): readonly BackofficeNavItem[] {
  const context = useRouteContext({ strict: false }) as Partial<{
    navItems: readonly BackofficeNavItem[];
  }>;
  return context.navItems ?? [];
}
