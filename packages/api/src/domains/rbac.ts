import {
  matchQuery,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type Query,
} from '@tanstack/react-query';
import {
  getAllRolesOptions,
  getAllRolesQueryKey,
  getAllUsersQueryKey,
  getPermissionVocabularyOptions,
  getRoleUsersOptions,
  getSingleRoleOptions,
  getSingleRoleQueryKey,
} from '../generated/@tanstack/react-query.gen';
import {
  addPermissions,
  addUserRole,
  createRole,
  deletePermission,
  deleteRole,
  deleteUserRole,
  getAllPointsOfSale,
  getAllUsers,
  updateRole,
} from '../generated/sdk.gen';
import type { PointOfSaleResponse, RoleResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import type { RbacRelation } from '../rbac';
import { useSession, type SessionContextValue } from '../session';
import { decodeSudososToken, getValidToken, type DecodedSudososToken } from '../token';
import { refreshSessionClaims } from './profile';
import { userRolesOptions } from './users';

export const ROLE_PEOPLE_PAGE_SIZE = 20;
export const POINTS_OF_SALE_PAGE_SIZE = 500;
export const PERSON_SEARCH_SIZE = 20;
export const PERSON_SEARCH_DELAY_MS = 250;

type ClaimsSession = Pick<SessionContextValue, 'updateSessionClaims'>;

export type RbacErrorKind =
  | 'duplicate-name'
  | 'duplicate-permission'
  | 'escalation'
  | 'management-lockout'
  | 'changed-concurrently'
  | 'user-not-found'
  | 'failed';

export interface RenameRoleVariables {
  roleId: number;
  name: string;
}

export interface DeleteRoleVariables {
  roleId: number;
}

export interface AddPermissionsVariables {
  roleId: number;
  permissions: readonly {
    entity: string;
    action: string;
    relation: string;
    attributes: readonly string[];
  }[];
}

export interface RemovePermissionVariables {
  roleId: number;
  entity: string;
  action: string;
  relation: string;
}

export interface RoleAssignmentVariables {
  userId: number;
  roleId: number;
}

interface HeldRoleContext {
  heldRole: boolean;
}

interface AssignmentContext {
  isSelf: boolean;
}

function tokenClaims(token: string | null): DecodedSudososToken | null {
  if (!token) return null;
  try {
    return decodeSudososToken(token);
  } catch {
    return null;
  }
}

export function sessionHoldsRole(token: string | null, roleId: number): boolean {
  const roleIds = tokenClaims(token)?.roleIds;
  return Array.isArray(roleIds) && roleIds.includes(roleId);
}

export function isSessionUser(token: string | null, userId: number): boolean {
  return tokenClaims(token)?.user?.id === userId;
}

export function sessionRelationTo(token: string | null, userId: number): RbacRelation {
  if (tokenClaims(token)?.organs?.some((organ) => organ.id === userId)) return 'organ';
  return isSessionUser(token, userId) ? 'own' : 'all';
}

export function rbacErrorKind(error: unknown): RbacErrorKind {
  if (!(error instanceof ApiError)) return 'failed';
  const details = error.details;
  const code =
    typeof details === 'object' && details !== null && 'code' in details ? details.code : undefined;
  switch (code) {
    case 'DUPLICATE_ROLE_NAME':
    case 'RESERVED_ROLE_NAME':
      return 'duplicate-name';
    case 'DUPLICATE_PERMISSIONS':
      return 'duplicate-permission';
    case 'ROLE_ESCALATION':
      return 'escalation';
    case 'ROLE_MANAGEMENT_LOCKOUT':
      return 'management-lockout';
    case 'ROLE_NOT_FOUND':
    case 'PERMISSION_NOT_FOUND':
      return 'changed-concurrently';
    case 'USER_NOT_FOUND':
      return 'user-not-found';
    default:
      return 'failed';
  }
}

export const rolesListKey = () => getAllRolesQueryKey();
export const roleDetailKey = (roleId: number) => getSingleRoleQueryKey({ path: { id: roleId } });

export function rolesOptions() {
  return getAllRolesOptions();
}

export function roleDetailOptions(roleId: number) {
  return getSingleRoleOptions({ path: { id: roleId } });
}

export function rolePeopleOptions(roleId: number, page: number) {
  return getRoleUsersOptions({
    path: { id: roleId },
    query: { take: ROLE_PEOPLE_PAGE_SIZE, skip: (page - 1) * ROLE_PEOPLE_PAGE_SIZE },
  });
}

export function isRolePeopleQuery(query: Pick<Query, 'queryKey'>, roleId: number): boolean {
  const [head] = query.queryKey;
  if (typeof head !== 'object' || head === null || !('_id' in head) || head._id !== 'getRoleUsers') return false;
  if (!('path' in head) || typeof head.path !== 'object' || head.path === null) return false;
  return 'id' in head.path && head.path.id === roleId;
}

export const cashierPointsOfSaleKey = () => ['rbac', 'cashierPointsOfSale'] as const;

async function fetchAllPointsOfSale(): Promise<PointOfSaleResponse[]> {
  const pointsOfSale: PointOfSaleResponse[] = [];
  for (;;) {
    const { data } = await getAllPointsOfSale({
      query: { take: POINTS_OF_SALE_PAGE_SIZE, skip: pointsOfSale.length },
      throwOnError: true,
    });
    pointsOfSale.push(...data.records);
    if (data.records.length === 0 || pointsOfSale.length >= data._pagination.count) return pointsOfSale;
  }
}

export function roleCashierPointsOfSaleOptions(roleId: number) {
  return queryOptions({
    queryKey: cashierPointsOfSaleKey(),
    queryFn: fetchAllPointsOfSale,
    select: (pointsOfSale: PointOfSaleResponse[]) =>
      pointsOfSale.filter((pointOfSale) => pointOfSale.cashierRoles.some((role) => role.id === roleId)),
  });
}

export function personSearchOptions(q: string, assignedRoleId?: number) {
  const query = {
    search: q.trim(),
    take: PERSON_SEARCH_SIZE,
    skip: 0,
    ...(assignedRoleId === undefined ? {} : { assignedRoleIds: [assignedRoleId] }),
  };
  return queryOptions({
    queryKey: getAllUsersQueryKey({ query }),
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, PERSON_SEARCH_DELAY_MS));
      signal.throwIfAborted();
      const { data } = await getAllUsers({ query, signal, throwOnError: true });
      return data;
    },
    gcTime: 0,
    retry: false,
  });
}

export function useRbacVocabulary(options: { enabled: boolean }) {
  return useQuery({ ...getPermissionVocabularyOptions(), enabled: options.enabled });
}

export function useRoles(options: { enabled: boolean }) {
  return useQuery({ ...rolesOptions(), enabled: options.enabled });
}

export function useRole(roleId: number, options: { enabled: boolean }) {
  return useQuery({ ...roleDetailOptions(roleId), enabled: options.enabled });
}

export function useRolePeople(roleId: number, page: number, options: { enabled: boolean }) {
  return useQuery({ ...rolePeopleOptions(roleId, page), enabled: options.enabled });
}

export function useRoleCashierPointsOfSale(roleId: number, options: { enabled: boolean }) {
  return useQuery({ ...roleCashierPointsOfSaleOptions(roleId), enabled: options.enabled });
}

export function usePersonSearch(
  q: string,
  options: { enabled: boolean; assignedRoleId?: number },
) {
  return useQuery({
    ...personSearchOptions(q, options.assignedRoleId),
    enabled: options.enabled && q.trim() !== '',
  });
}

function holdsRoleNow(roleId: number): HeldRoleContext {
  return { heldRole: sessionHoldsRole(getValidToken(), roleId) };
}

async function refreshWhenHeld(session: ClaimsSession, context: HeldRoleContext | undefined) {
  if (context?.heldRole) await refreshSessionClaims(session);
}

export const createRoleOptions = (client: QueryClient) => ({
  mutationFn: async ({ name }: { name: string }): Promise<RoleResponse> => {
    const { data } = await createRole({ body: { name }, throwOnError: true });
    return data as RoleResponse;
  },
  retry: false,
  networkMode: 'always' as const,
  onSuccess: (role: RoleResponse) =>
    Promise.all([
      client.invalidateQueries({ queryKey: rolesListKey() }),
      client.invalidateQueries({ queryKey: roleDetailKey(role.id) }),
    ]),
});

export const renameRoleOptions = (client: QueryClient) => ({
  mutationFn: async ({ roleId, name }: RenameRoleVariables): Promise<RoleResponse> => {
    const { data } = await updateRole({ path: { id: roleId }, body: { name }, throwOnError: true });
    return data as RoleResponse;
  },
  retry: false,
  networkMode: 'always' as const,
  onSuccess: (_role: RoleResponse, { roleId }: RenameRoleVariables) =>
    Promise.all([
      client.invalidateQueries({ queryKey: rolesListKey() }),
      client.invalidateQueries({ queryKey: roleDetailKey(roleId) }),
    ]),
});

function removeWhenUnobserved(client: QueryClient, isTarget: (query: Query) => boolean): void {
  const cache = client.getQueryCache();
  const removeIdle = (): boolean => {
    const targets = cache.findAll({ predicate: isTarget });
    for (const query of targets) {
      if (query.getObserversCount() === 0) cache.remove(query);
    }
    return targets.every((query) => query.getObserversCount() === 0);
  };
  if (removeIdle()) return;
  const unsubscribe = cache.subscribe((event) => {
    if (event.type === 'observerRemoved' && isTarget(event.query) && removeIdle()) unsubscribe();
  });
}

export const deleteRoleOptions = (client: QueryClient, session: ClaimsSession) => ({
  mutationFn: async ({ roleId }: DeleteRoleVariables): Promise<void> => {
    await deleteRole({ path: { id: roleId }, throwOnError: true });
  },
  retry: false,
  networkMode: 'always' as const,
  onMutate: ({ roleId }: DeleteRoleVariables): HeldRoleContext => holdsRoleNow(roleId),
  onSuccess: async (
    _result: void,
    { roleId }: DeleteRoleVariables,
    context: HeldRoleContext | undefined,
  ) => {
    const detailKey = roleDetailKey(roleId);
    removeWhenUnobserved(
      client,
      (query) =>
        matchQuery({ queryKey: detailKey, exact: true }, query) || isRolePeopleQuery(query, roleId),
    );
    await Promise.all([
      client.invalidateQueries({ queryKey: rolesListKey() }),
      client.invalidateQueries({ queryKey: cashierPointsOfSaleKey() }),
    ]);
    await refreshWhenHeld(session, context);
  },
});

export const addPermissionsOptions = (client: QueryClient, session: ClaimsSession) => ({
  mutationFn: async ({ roleId, permissions }: AddPermissionsVariables): Promise<void> => {
    await addPermissions({
      path: { id: roleId },
      body: permissions.map(({ entity, action, relation, attributes }) => ({
        entity,
        action,
        relation,
        attributes: [...attributes],
      })),
      throwOnError: true,
    });
  },
  retry: false,
  networkMode: 'always' as const,
  onMutate: ({ roleId }: AddPermissionsVariables): HeldRoleContext => holdsRoleNow(roleId),
  onSuccess: async (
    _result: void,
    { roleId }: AddPermissionsVariables,
    context: HeldRoleContext | undefined,
  ) => {
    await client.invalidateQueries({ queryKey: roleDetailKey(roleId) });
    await refreshWhenHeld(session, context);
  },
});

export const removePermissionOptions = (client: QueryClient, session: ClaimsSession) => ({
  mutationFn: async ({ roleId, entity, action, relation }: RemovePermissionVariables): Promise<void> => {
    await deletePermission({ path: { id: roleId, entity, action, relation }, throwOnError: true });
  },
  retry: false,
  networkMode: 'always' as const,
  onMutate: ({ roleId }: RemovePermissionVariables): HeldRoleContext => holdsRoleNow(roleId),
  onSuccess: async (
    _result: void,
    { roleId }: RemovePermissionVariables,
    context: HeldRoleContext | undefined,
  ) => {
    await client.invalidateQueries({ queryKey: roleDetailKey(roleId) });
    await refreshWhenHeld(session, context);
  },
});

async function followAssignment(
  client: QueryClient,
  session: ClaimsSession,
  { userId, roleId }: RoleAssignmentVariables,
  context: AssignmentContext | undefined,
) {
  await Promise.all([
    client.invalidateQueries({ predicate: (query) => isRolePeopleQuery(query, roleId) }),
    client.invalidateQueries({ queryKey: userRolesOptions(userId).queryKey }),
  ]);
  if (context?.isSelf) await refreshSessionClaims(session);
}

export const assignRoleOptions = (client: QueryClient, session: ClaimsSession) => ({
  mutationFn: async ({ userId, roleId }: RoleAssignmentVariables): Promise<void> => {
    await addUserRole({ path: { id: userId }, body: { roleId }, throwOnError: true });
  },
  retry: false,
  networkMode: 'always' as const,
  onMutate: ({ userId }: RoleAssignmentVariables): AssignmentContext => ({
    isSelf: isSessionUser(getValidToken(), userId),
  }),
  onSuccess: (
    _result: void,
    variables: RoleAssignmentVariables,
    context: AssignmentContext | undefined,
  ) => followAssignment(client, session, variables, context),
});

export const unassignRoleOptions = (client: QueryClient, session: ClaimsSession) => ({
  ...assignRoleOptions(client, session),
  mutationFn: async ({ userId, roleId }: RoleAssignmentVariables): Promise<void> => {
    await deleteUserRole({ path: { id: userId, roleId }, throwOnError: true });
  },
});

export function useCreateRole() {
  return useMutation(createRoleOptions(useQueryClient()));
}

export function useRenameRole() {
  return useMutation(renameRoleOptions(useQueryClient()));
}

export function useDeleteRole() {
  return useMutation(deleteRoleOptions(useQueryClient(), useSession()));
}

export function useAddPermissions() {
  return useMutation(addPermissionsOptions(useQueryClient(), useSession()));
}

export function useRemovePermission() {
  return useMutation(removePermissionOptions(useQueryClient(), useSession()));
}

export function useAssignRole() {
  return useMutation(assignRoleOptions(useQueryClient(), useSession()));
}

export function useUnassignRole() {
  return useMutation(unassignRoleOptions(useQueryClient(), useSession()));
}
