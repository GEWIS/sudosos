import { parseInstant } from '../../../lib/period.pure';

export const CHANGE_OPTIONS = {
  action: [
    'get',
    'create',
    'update',
    'delete',
    'acceptToS',
    'authenticate',
    'override',
    'notify',
    'approve',
    'retry',
    'cancel',
  ],
  attributes: ['*'],
  authenticator: ['pin', 'local', 'key', 'nfc', 'ldap'],
  channel: ['EMAIL'],
  language: ['nl-NL', 'en-US'],
  method: ['token_exchange', 'pairing_code'],
  mode: ['auto', 'default', 'organ'],
  reason: ['already_closed', 'deleted_beneficiary'],
  relation: ['own', 'organ', 'all'],
  state: ['CREATED', 'SENT', 'PAID', 'DELETED', 'APPROVED', 'DENIED', 'CANCELLED'],
  status: ['PENDING', 'PAID', 'EXPIRED', 'CANCELLED'],
  themeTier: ['fraternity', 'committee'],
  type: [
    'MEMBER',
    'ORGAN',
    'LOCAL_USER',
    'LOCAL_ADMIN',
    'INVOICE',
    'POINT_OF_SALE',
    'INTEGRATION',
    'ChangedPin',
    'InactiveAdministrativeCostNotification',
    'MembershipExpiryNotification',
    'PasswordReset',
    'PaymentRequestCreated',
    'PayoutRequestApproved',
    'PayoutRequestDenied',
    'UserDebtNotification',
    'UserDebtReminder',
    'UserGotFined',
    'UserGotInactiveAdministrativeCost',
    'UserWillGetFined',
    'WelcomeToSudosos',
    'WelcomeWithReset',
    'TransactionNotificationSelf',
    'TransactionNotificationChargedByOther',
    'UserTypeUpdated',
    'UserTypeUpdatedWithReset',
    'UserNearExpiration',
    'UserAccountExpired',
  ],
} as const satisfies Record<string, readonly string[]>;

type OptionField = keyof typeof CHANGE_OPTIONS;

export type ChangeValue =
  | { kind: 'none' }
  | { kind: 'changed' }
  | { kind: 'money'; cents: number }
  | { kind: 'moment'; iso: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'option'; field: OptionField; option: string }
  | { kind: 'reference'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'list'; items: readonly ChangeValue[] }
  | { kind: 'change'; before: ChangeValue; after: ChangeValue }
  | { kind: 'record'; fields: readonly ChangeField[] };

export interface ChangeField {
  field: string;
  value: ChangeValue;
}

const NONE: ChangeValue = { kind: 'none' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactly(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key));
}

function euroCents(record: Record<string, unknown>): number | undefined {
  if (!hasExactly(record, ['amount', 'currency', 'precision'])) return undefined;
  const { amount, currency, precision } = record;
  if (!Number.isInteger(amount) || currency !== 'EUR' || precision !== 2) return undefined;
  return Number(amount);
}

function isOptionField(field: string): field is OptionField {
  return Object.hasOwn(CHANGE_OPTIONS, field);
}

function describeText(field: string, text: string): ChangeValue {
  if (text === '') return NONE;
  const options: readonly string[] = isOptionField(field) ? CHANGE_OPTIONS[field] : [];
  if (isOptionField(field) && options.includes(text)) return { kind: 'option', field, option: text };
  const iso = parseInstant(text);
  return iso === undefined ? { kind: 'text', text } : { kind: 'moment', iso };
}

function describeNumber(field: string, value: number, inList: boolean): ChangeValue {
  const refersToObject = (inList || field.endsWith('Id')) && Number.isInteger(value) && value > 0;
  return refersToObject
    ? { kind: 'reference', text: `#${value}` }
    : { kind: 'text', text: String(value) };
}

function describeRecord(field: string, record: Record<string, unknown>): ChangeValue {
  if (Object.keys(record).length === 0) return NONE;
  if (hasExactly(record, ['changed']) && record.changed === true) return { kind: 'changed' };
  if (hasExactly(record, ['before', 'after'])) {
    return {
      kind: 'change',
      before: describeValue(field, record.before),
      after: describeValue(field, record.after),
    };
  }
  const cents = euroCents(record);
  if (cents !== undefined) return { kind: 'money', cents };
  return { kind: 'record', fields: describeChanges(record) };
}

function describeValue(field: string, value: unknown, inList = false): ChangeValue {
  if (value === null || value === undefined) return NONE;
  if (Array.isArray(value)) {
    if (value.length === 0) return NONE;
    return { kind: 'list', items: value.map((item) => describeValue(field, item, true)) };
  }
  if (isRecord(value)) return describeRecord(field, value);
  if (typeof value === 'boolean') return { kind: 'boolean', value };
  if (typeof value === 'number') return describeNumber(field, value, inList);
  return describeText(field, String(value));
}

export function describeChanges(changes: Record<string, unknown> | undefined): readonly ChangeField[] {
  return Object.entries(changes ?? {}).map(([field, value]) => ({
    field: field === 'amount' && typeof value === 'number' ? 'quantity' : field,
    value: describeValue(field, value),
  }));
}

export function isBlockValue(value: ChangeValue): boolean {
  if (value.kind === 'record') return true;
  if (value.kind === 'list') return value.items.some(isBlockValue);
  if (value.kind === 'change') return isBlockValue(value.before) || isBlockValue(value.after);
  return false;
}
