import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  getAllRolesOptions,
  getAllRolesQueryKey,
  getRoleUsersOptions,
  getSingleRoleOptions,
  getSingleRoleQueryKey,
} from '../generated/@tanstack/react-query.gen';
import {
  createRole,
  getAllPointsOfSale,
  updateRole,
} from '../generated/sdk.gen';
import type { PointOfSaleResponse, RoleResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import { decodeSudososToken } from '../token';

export const ROLE_PEOPLE_PAGE_SIZE = 20;
export const POINTS_OF_SALE_PAGE_SIZE = 500;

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

export function sessionHoldsRole(token: string | null, roleId: number): boolean {
  if (!token) return false;
  try {
    const roleIds = decodeSudososToken(token).roleIds;
    return Array.isArray(roleIds) && roleIds.includes(roleId);
  } catch {
    return false;
  }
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

export function useCreateRole() {
  return useMutation(createRoleOptions(useQueryClient()));
}

export function useRenameRole() {
  return useMutation(renameRoleOptions(useQueryClient()));
}
