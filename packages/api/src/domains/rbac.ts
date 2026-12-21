import {
  useQuery,
} from '@tanstack/react-query';
import {
  getAllRolesOptions,
  getRoleUsersOptions,
  getSingleRoleOptions,
} from '../generated/@tanstack/react-query.gen';

export const ROLE_PEOPLE_PAGE_SIZE = 20;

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

export function useRoles(options: { enabled: boolean }) {
  return useQuery({ ...rolesOptions(), enabled: options.enabled });
}

export function useRole(roleId: number, options: { enabled: boolean }) {
  return useQuery({ ...roleDetailOptions(roleId), enabled: options.enabled });
}

export function useRolePeople(roleId: number, page: number, options: { enabled: boolean }) {
  return useQuery({ ...rolePeopleOptions(roleId, page), enabled: options.enabled });
}
