import {
  rbacErrorKind,
  ROLE_PEOPLE_PAGE_SIZE,
  type RoleResponse,
  type UserResponse,
} from '@sudosos/api';

export type RolePerson = Pick<
  UserResponse,
  'id' | 'firstName' | 'lastName' | 'nickname' | 'type' | 'memberId' | 'active'
>;

export const ACCOUNT_TYPES = [
  'MEMBER',
  'ORGAN',
  'LOCAL_USER',
  'LOCAL_ADMIN',
  'INVOICE',
  'INTEGRATION',
  'VOUCHER',
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export type PersonChangeError =
  | 'changed-concurrently'
  | 'management-lockout'
  | 'escalation'
  | 'failed';

export type AssignObstacle = 'has-role' | 'out-of-scope';

export interface PersonChoice {
  id: number;
  name: string;
  number: string;
  active: boolean;
  obstacle: AssignObstacle | null;
}

export type PersonSearchStatus = 'idle' | 'loading' | 'error' | 'ready';

export function isAccountType(type: string): type is AccountType {
  return (ACCOUNT_TYPES as readonly string[]).includes(type);
}

export function personName(
  person: Pick<RolePerson, 'firstName' | 'lastName' | 'nickname'>,
): string {
  const nickname = person.nickname ? `"${person.nickname}"` : '';
  return [person.firstName, nickname, person.lastName].filter(Boolean).join(' ');
}

export function personNumber(person: Pick<RolePerson, 'id' | 'type' | 'memberId'>): string {
  if (typeof person.memberId === 'number') return `m${person.memberId}`;
  return person.type === 'MEMBER' ? '' : `E${person.id}`;
}

export function takesManualAssignments(
  role: Pick<RoleResponse, 'systemDefault' | 'ldapGroup'>,
): boolean {
  return !role.systemDefault && !role.ldapGroup;
}

export function peoplePageCount(totalCount: number): number {
  return Math.max(1, Math.ceil(totalCount / ROLE_PEOPLE_PAGE_SIZE));
}

export function personChoices(
  found: readonly RolePerson[],
  holders: readonly Pick<RolePerson, 'id'>[],
  mayAssign: (userId: number) => boolean,
): PersonChoice[] {
  const holderIds = new Set(holders.map((holder) => holder.id));
  return found.map((person) => ({
    id: person.id,
    name: personName(person),
    number: personNumber(person),
    active: person.active,
    obstacle: holderIds.has(person.id)
      ? 'has-role'
      : mayAssign(person.id)
        ? null
        : 'out-of-scope',
  }));
}

export function personSearchStatus(
  searchText: string,
  reads: readonly { data: unknown; isFetching: boolean }[],
): PersonSearchStatus {
  if (searchText === '') return 'idle';
  if (reads.every((read) => read.data !== undefined)) return 'ready';
  return reads.some((read) => read.isFetching) ? 'loading' : 'error';
}

export function personChangeError(error: unknown): PersonChangeError {
  const kind = rbacErrorKind(error);
  switch (kind) {
    case 'user-not-found':
      return 'changed-concurrently';
    case 'changed-concurrently':
    case 'management-lockout':
    case 'escalation':
      return kind;
    default:
      return 'failed';
  }
}
