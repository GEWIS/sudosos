import type { SessionContextValue } from '@sudosos/api';
import { isWalletSession } from '../../layouts/route-access.pure';

export const WRAPPED_PATH = '/wrapped';

type WrappedSession = Pick<SessionContextValue, 'user' | 'token' | 'can' | 'hydrated' | 'status'>;

export interface WrappedPermissions {
  preview: boolean;
  open: boolean;
  giveConsent: boolean;
}

const NO_PERMISSIONS: WrappedPermissions = { preview: false, open: false, giveConsent: false };

export function wrappedPermissions({ user, token, can, hydrated, status }: WrappedSession): WrappedPermissions {
  if (!user || !token || !hydrated || status !== 'authenticated' || !isWalletSession(user, token)) return NO_PERMISSIONS;
  return {
    preview: can('get', 'own', 'Wrapped', '*'),
    open: can('update', 'own', 'Wrapped', '*'),
    giveConsent: can('update', 'own', 'User', 'extensiveDataProcessing'),
  };
}

export interface WrappedAvailability {
  isOn: boolean;
  year: number | null;
}

export function showsWrappedMenuItem({ isOn, year }: WrappedAvailability, permissions: WrappedPermissions): boolean {
  return isOn && permissions.open && (year !== null || permissions.giveConsent);
}

export function showsWrappedAnnouncement(
  { isOn, year }: WrappedAvailability,
  permissions: WrappedPermissions,
  account: { active?: boolean; dismissedYear: number | null },
): boolean {
  return isOn && permissions.open && year !== null && account.active === true && account.dismissedYear !== year;
}
