import { can, type PermissionEntry, type UserResponse } from '@sudosos/api';

export type AccountKind = 'member' | 'local' | 'invoice' | 'organ';

export type ProfileUser = Pick<UserResponse, 'id' | 'type'> &
  Partial<Pick<UserResponse, 'memberId' | 'nickname' | 'expiryDate' | 'tosRequired' | 'acceptedToS' | 'active'>>;

export interface ProfileSections {
  number: string;
  isMember: boolean;
  accountKind: AccountKind | null;
  showValidUntil: boolean;
  showTill: boolean;
  showUnlink: boolean;
  showReceipts: boolean;
  receiptsEditable: boolean;
  showEmailChange: boolean;
  showPassword: boolean;
  showConsent: boolean;
  showDataExport: boolean;
  showTosRow: boolean;
  showNickname: boolean;
}

const ACCOUNT_KINDS: Record<string, AccountKind> = {
  MEMBER: 'member',
  LOCAL_USER: 'local',
  LOCAL_ADMIN: 'local',
  INVOICE: 'invoice',
  ORGAN: 'organ',
};

const TERMS_TYPES: ReadonlySet<string> = new Set(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN']);
const DATA_EXPORT_TYPES: ReadonlySet<string> = new Set(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN']);

export function profileSections(user: ProfileUser, permissions: readonly PermissionEntry[]): ProfileSections {
  const isMember = user.type === 'MEMBER';
  const accountKind = ACCOUNT_KINDS[user.type] ?? null;
  return {
    number: isMember ? (user.memberId === undefined ? '' : String(user.memberId)) : `E${user.id}`,
    isMember,
    accountKind,
    showValidUntil: accountKind === 'local' && !!user.expiryDate,
    showTill: user.type !== 'ORGAN' && can(permissions, 'update', 'own', 'Authenticator', 'pin'),
    showUnlink: user.type !== 'ORGAN' && can(permissions, 'delete', 'own', 'Authenticator', 'nfcCode'),
    showReceipts: can(permissions, 'get', 'own', 'UserNotificationPreference', '*'),
    receiptsEditable: can(permissions, 'update', 'own', 'UserNotificationPreference', '*'),
    showEmailChange: user.type === 'LOCAL_USER' && can(permissions, 'update', 'own', 'User', 'email'),
    showPassword: accountKind === 'local' && can(permissions, 'update', 'own', 'Authenticator', 'password'),
    showConsent: TERMS_TYPES.has(user.type) && can(permissions, 'update', 'own', 'User', 'extensiveDataProcessing'),
    showDataExport: DATA_EXPORT_TYPES.has(user.type) && can(permissions, 'get', 'own', 'UserDataExport', '*'),
    showTosRow: TERMS_TYPES.has(user.type) && user.tosRequired !== false && user.acceptedToS !== 'NOT_REQUIRED',
    showNickname: !!user.nickname?.trim(),
  };
}

export function profileSectionsWhileLoading(
  user: Pick<UserResponse, 'id' | 'type'>,
  permissions: readonly PermissionEntry[],
): ProfileSections {
  const sections = profileSections(user, permissions);
  return { ...sections, showValidUntil: sections.accountKind === 'local', showNickname: false };
}

export type InactiveNotice = 'member' | 'since' | 'other';

export function inactiveNotice(user: ProfileUser, now: Date): InactiveNotice | null {
  if (user.active !== false) return null;
  if (user.type === 'MEMBER') return 'member';
  const expiry = user.expiryDate ? Date.parse(user.expiryDate) : Number.NaN;
  return ACCOUNT_KINDS[user.type] === 'local' && expiry <= now.getTime() ? 'since' : 'other';
}

export interface TosAcceptance {
  versionNumber: string;
  acceptedAt: string;
}

export function acceptedTerms(
  tos: { status: string; currentVersion: string; acceptances: readonly TosAcceptance[] } | undefined,
): TosAcceptance | null {
  if (!tos || tos.status === 'NOT_REQUIRED') return null;
  const current = tos.acceptances.filter((acceptance) => acceptance.versionNumber === tos.currentVersion);
  const pool = current.length > 0 ? current : tos.acceptances;
  return pool.reduce<TosAcceptance | null>(
    (latest, acceptance) => (!latest || Date.parse(acceptance.acceptedAt) > Date.parse(latest.acceptedAt) ? acceptance : latest),
    null,
  );
}

export function formatLongDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
}
