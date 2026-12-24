import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  createUserMutation,
  deleteUserKeyMutation,
  deleteUserMutation,
  deleteUserNfcMutation,
  getAllUsersOptions,
  getBalanceIdQueryKey,
  getIndividualUserOptions,
  getIndividualUserQueryKey,
  getOrganMembersOptions,
  getUserRolesOptions,
  getUserTosOptions,
  patchUserTypeMutation,
  reopenUserMutation,
  updateUserKeyMutation,
  updateUserLocalPasswordMutation,
  updateUserMutation,
  updateUserNfcMutation,
  updateUserPinMutation,
  waiveUserFinesMutation,
} from '../generated/@tanstack/react-query.gen';
import type { GetAllUsersData } from '../generated/types.gen';

export const USERS_PAGE_SIZE = 20;

export interface UsersListParams {
  page: number;
  pageSize?: number;
  search?: string;
  type?: string;
  active?: boolean;
  ofAge?: boolean;
  deleted?: boolean;
}

type UsersListTypeFilter = NonNullable<NonNullable<GetAllUsersData['query']>['type']>;

const USERS_LIST_PREFIX = [{ _id: 'getAllUsers' }] as const;
const INDIVIDUAL_USER_PREFIX = [{ _id: 'getIndividualUser' }] as const;
const BALANCE_ID_PREFIX = [{ _id: 'getBalanceId' }] as const;
const FINANCIAL_MUTATIONS_PREFIX = [{ _id: 'getUsersFinancialMutations' }] as const;

export function usersListOptions(params: UsersListParams) {
  const pageSize = params.pageSize ?? USERS_PAGE_SIZE;
  return {
    ...getAllUsersOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        search: params.search || undefined,
        type: params.type ? (params.type as UsersListTypeFilter) : undefined,
        active: params.active,
        ofAge: params.ofAge,
        deleted: params.deleted,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useUsersList(params: UsersListParams, enabled = true) {
  return useQuery({ ...usersListOptions(params), enabled });
}

export function userDetailOptions(id: number) {
  return {
    ...getIndividualUserOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useUser(id: number, enabled = true) {
  return useQuery({ ...userDetailOptions(id), enabled });
}

export function organMembersOptions(id: number, page: number) {
  return {
    ...getOrganMembersOptions({
      path: { id },
      query: { take: USERS_PAGE_SIZE, skip: (page - 1) * USERS_PAGE_SIZE },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useOrganMembers(id: number, page: number, enabled = true) {
  return useQuery({ ...organMembersOptions(id, page), enabled });
}

export function userTosOptions(id: number) {
  return {
    ...getUserTosOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useUserTos(id: number, enabled = true) {
  return useQuery({ ...userTosOptions(id), enabled });
}

export function userRolesOptions(id: number) {
  return {
    ...getUserRolesOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useUserRoles(id: number, enabled = true) {
  return useQuery({ ...userRolesOptions(id), enabled });
}

export const createUserOptions = (client: QueryClient) => ({
  ...createUserMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: USERS_LIST_PREFIX }),
});

export function useCreateUser() {
  return useMutation(createUserOptions(useQueryClient()));
}

export const updateUserOptions = (client: QueryClient, id: number) => ({
  ...updateUserMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: USERS_LIST_PREFIX }),
    ]),
});

export function useUpdateUser(id: number) {
  return useMutation(updateUserOptions(useQueryClient(), id));
}

export const deleteUserOptions = (client: QueryClient) => ({
  ...deleteUserMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: USERS_LIST_PREFIX }),
      client.invalidateQueries({ queryKey: INDIVIDUAL_USER_PREFIX }),
      client.invalidateQueries({ queryKey: BALANCE_ID_PREFIX }),
    ]),
});

export function useDeleteUser() {
  return useMutation(deleteUserOptions(useQueryClient()));
}

export const reopenUserOptions = (client: QueryClient, id: number) => ({
  ...reopenUserMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: USERS_LIST_PREFIX }),
    ]),
});

export function useReopenUser(id: number) {
  return useMutation(reopenUserOptions(useQueryClient(), id));
}

export const patchUserTypeOptions = (client: QueryClient, id: number) => ({
  ...patchUserTypeMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: USERS_LIST_PREFIX }),
    ]),
});

export function usePatchUserType(id: number) {
  return useMutation(patchUserTypeOptions(useQueryClient(), id));
}

export const waiveUserFinesOptions = (client: QueryClient, id: number) => ({
  ...waiveUserFinesMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getBalanceIdQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: FINANCIAL_MUTATIONS_PREFIX }),
      client.invalidateQueries({ queryKey: USERS_LIST_PREFIX }),
    ]),
});

export function useWaiveUserFines(id: number) {
  return useMutation(waiveUserFinesOptions(useQueryClient(), id));
}

export const setUserPinOptions = (client: QueryClient, id: number) => ({
  ...updateUserPinMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export function useSetUserPin(id: number) {
  return useMutation(setUserPinOptions(useQueryClient(), id));
}

export const linkUserNfcOptions = (client: QueryClient, id: number) => ({
  ...updateUserNfcMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export function useLinkUserNfc(id: number) {
  return useMutation(linkUserNfcOptions(useQueryClient(), id));
}

export const unlinkUserNfcOptions = (client: QueryClient, id: number) => ({
  ...deleteUserNfcMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export function useUnlinkUserNfc(id: number) {
  return useMutation(unlinkUserNfcOptions(useQueryClient(), id));
}

export const setUserLocalPasswordOptions = (client: QueryClient, id: number) => ({
  ...updateUserLocalPasswordMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export function useSetUserLocalPassword(id: number) {
  return useMutation(setUserLocalPasswordOptions(useQueryClient(), id));
}

export const generateUserApiKeyOptions = (client: QueryClient, id: number) => ({
  ...updateUserKeyMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export function useGenerateUserApiKey(id: number) {
  return useMutation(generateUserApiKeyOptions(useQueryClient(), id));
}

export const revokeUserApiKeyOptions = (client: QueryClient, id: number) => ({
  ...deleteUserKeyMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export function useRevokeUserApiKey(id: number) {
  return useMutation(revokeUserApiKeyOptions(useQueryClient(), id));
}
