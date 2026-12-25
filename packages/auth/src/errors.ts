import { ApiError, MaintenanceModeError, TermsVersionChangedError } from '@sudosos/api';
import type { AuthMessageKey } from './i18n';

function genericKey(error: unknown): AuthMessageKey {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'common.network';
    if (error.status === 503) return 'maintenance.body';
  }
  return 'common.unexpected';
}

export function loginErrorKey(error: unknown, method: 'local' | 'ldap' = 'local'): AuthMessageKey {
  if (error instanceof MaintenanceModeError) return 'local.maintenanceBlocked';
  if (error instanceof ApiError && error.status === 401) {
    return method === 'ldap' ? 'ldap.invalidCredentials' : 'local.invalidCredentials';
  }
  return genericKey(error);
}

export function passwordResetErrorKey(error: unknown): AuthMessageKey {
  if (error instanceof ApiError && error.status === 401) {
    return error.message === 'Token expired.' ? 'reset.expired' : 'reset.invalid';
  }
  return genericKey(error);
}

export function acceptTermsErrorKey(error: unknown): AuthMessageKey {
  if (error instanceof TermsVersionChangedError) return 'tos.versionChanged';
  if (
    error instanceof ApiError &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'code' in error.details &&
    error.details.code === 'PAYOUT_REQUEST_OPEN'
  ) {
    return 'tos.payoutRequestOpen';
  }
  return genericKey(error);
}

export function gewiswebErrorKey(error: unknown): AuthMessageKey {
  if (error instanceof MaintenanceModeError) return 'local.maintenanceBlocked';
  if (error instanceof ApiError && error.status === 401) return 'gewisweb.failed';
  return genericKey(error);
}

export function qrErrorKey(error: unknown): AuthMessageKey {
  return genericKey(error);
}
