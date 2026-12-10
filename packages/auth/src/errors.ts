import { ApiError, MaintenanceModeError, TermsVersionChangedError } from '@sudosos/api';
import type { AuthMessageKey } from './i18n';

function genericKey(error: unknown): AuthMessageKey {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'common.network';
    if (error.status === 503) return 'maintenance.body';
  }
  return 'common.unexpected';
}

/** Local and LDAP login: every 403 is the same message, so accounts cannot be enumerated. */
export function loginErrorKey(error: unknown, method: 'local' | 'ldap' = 'local'): AuthMessageKey {
  if (error instanceof MaintenanceModeError) return 'local.maintenanceBlocked';
  if (error instanceof ApiError && error.status === 403) {
    return method === 'ldap' ? 'ldap.invalidCredentials' : 'local.invalidCredentials';
  }
  return genericKey(error);
}

/** `PUT /authentication/local`: `403 Token expired.` or `403 Invalid request.` */
export function passwordResetErrorKey(error: unknown): AuthMessageKey {
  if (error instanceof ApiError && error.status === 403) {
    return error.message === 'Token expired.' ? 'reset.expired' : 'reset.invalid';
  }
  return genericKey(error);
}

export function acceptTermsErrorKey(error: unknown): AuthMessageKey {
  if (error instanceof TermsVersionChangedError) return 'tos.versionChanged';
  return genericKey(error);
}

export function gewiswebErrorKey(error: unknown): AuthMessageKey {
  if (error instanceof MaintenanceModeError) return 'local.maintenanceBlocked';
  if (error instanceof ApiError && error.status === 403) return 'gewisweb.failed';
  return genericKey(error);
}

/** A failed QR status check or confirm that `qrStatusView` did not map to a view of its own. */
export function qrErrorKey(error: unknown): AuthMessageKey {
  return genericKey(error);
}
