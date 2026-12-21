import {
  queryOptions,
  useQuery,
} from '@tanstack/react-query';
import {
  getAllRolesOptions,
  getRoleUsersOptions,
  getSingleRoleOptions,
} from '../generated/@tanstack/react-query.gen';
import {
  getAllPointsOfSale,
} from '../generated/sdk.gen';
import type { PointOfSaleResponse } from '../generated/types.gen';

export const ROLE_PEOPLE_PAGE_SIZE = 20;
export const POINTS_OF_SALE_PAGE_SIZE = 500;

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
