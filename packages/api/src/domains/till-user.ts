import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { activeOrgans, type CanCheck } from '../backoffice-access';
import { fetchAllPages } from '../fetch-all-pages';
import {
  authenticatePointOfSale,
  getPointOfSaleAssociates,
  getUsersPointsOfSale,
  memberPinAuthentication,
  nfcAuthentication,
  pinAuthentication,
  updateUserNfc,
} from '../generated/sdk.gen';
import type {
  AuthenticationResponse,
  PointOfSaleAssociateUsersResponse,
  PointOfSaleResponse,
} from '../generated/types.gen';
import { ApiError, unwrap } from '../http';
import { can } from '../rbac';
import { useSession } from '../session';
import { sessionFromAuthResponse, type SessionState, type SessionUser } from '../session-state';
import { decodeSudososToken } from '../token';
import { mayPairTill } from './till-pairing';

export type TillCredentials =
  | { method: 'member-pin'; memberId: number; pin: string }
  | { method: 'user-pin'; userId: number; pin: string }
  | { method: 'card'; code: string };

export type TillPerson = SessionState & {
  token: string;
  user: SessionUser;
  endsAt: number;
};

export type TillSignInFailure = 'wrong' | 'network' | 'maintenance' | 'unknown';
export type TillRefusal = 'inactive' | 'terms';
export type LinkCardFailure = 'in-use' | 'network' | 'unknown';

const WRONG_CREDENTIALS_CODES: ReadonlySet<unknown> = new Set([
  'INVALID_CREDENTIALS',
  'USER_NOT_FOUND',
]);

export function tillPersonFrom(response: AuthenticationResponse, now: number): TillPerson {
  const session = sessionFromAuthResponse(response);
  const { exp = 0, iat = 0 } = decodeSudososToken(response.token);
  return {
    ...session,
    token: response.token,
    user: session.user as SessionUser,
    endsAt: now + (exp - iat) * 1000,
  };
}

export function tillRefusal(person: TillPerson): TillRefusal | null {
  if (person.user.active === false) return 'inactive';
  if (person.acceptedToS === 'NOT_ACCEPTED') return 'terms';
  return null;
}

function detail(error: ApiError, key: string): unknown {
  const { details } = error;
  return typeof details === 'object' && details !== null
    ? (details as Record<string, unknown>)[key]
    : undefined;
}

export function tillSignInFailure(error: unknown): TillSignInFailure {
  if (!(error instanceof ApiError)) return 'unknown';
  if (error.status === 0) return 'network';
  if (error.status === 503) return 'maintenance';
  if (error.status === 401 && WRONG_CREDENTIALS_CODES.has(detail(error, 'code'))) return 'wrong';
  return 'unknown';
}

export function linkCardFailure(error: unknown): LinkCardFailure {
  if (!(error instanceof ApiError)) return 'unknown';
  if (error.status === 0) return 'network';
  if (error.status === 409 && detail(error, 'code') === 'NFC_ALREADY_IN_USE') return 'in-use';
  return 'unknown';
}

function canCheckOf({ permissions }: TillPerson): CanCheck {
  return (action, relation, resource, attribute) =>
    can(permissions, action, relation, resource, attribute);
}

export function isTillAdmin(person: TillPerson): boolean {
  return canCheckOf(person)('authenticate', 'all', 'User', 'pointOfSale');
}

export function mayUnpairTill(person: TillPerson, ownerId: number): boolean {
  const { user, organs } = person;
  return mayPairTill({ user, organs, can: canCheckOf(person) }, ownerId);
}

export function tillUserKey(userId: number): readonly ['till-user', number] {
  return ['till-user', userId];
}

function asPerson({ token }: TillPerson) {
  return { Authorization: `Bearer ${token}` };
}

function requestSignIn(posId: number, credentials: TillCredentials) {
  switch (credentials.method) {
    case 'member-pin': {
      const { memberId, pin } = credentials;
      return memberPinAuthentication({ body: { memberId, pin, posId } });
    }
    case 'user-pin': {
      const { userId, pin } = credentials;
      return pinAuthentication({ body: { userId, pin, posId } });
    }
    case 'card':
      return nfcAuthentication({ body: { nfcCode: credentials.code, posId } });
  }
}

export function useTillSignIn(posId: number) {
  const { mutateAsync, reset } = useMutation<TillPerson, ApiError, TillCredentials>({
    mutationFn: async (credentials) =>
      tillPersonFrom(await unwrap(requestSignIn(posId, credentials)), Date.now()),
    gcTime: 0,
    networkMode: 'always',
  });
  const signIn = useCallback(
    async (credentials: TillCredentials) => {
      try {
        return await mutateAsync(credentials);
      } finally {
        reset();
      }
    },
    [mutateAsync, reset],
  );
  return { signIn };
}

export function useTillAssociates(posId: number) {
  const load = useCallback(
    (): Promise<PointOfSaleAssociateUsersResponse> =>
      unwrap(getPointOfSaleAssociates({ path: { id: posId } })),
    [posId],
  );
  return { load };
}

export function useOwnTills(person: TillPerson) {
  const inOrgan = activeOrgans(person.organs).length > 0;
  const { data, isError, refetch } = useQuery<PointOfSaleResponse[], ApiError>({
    queryKey: [...tillUserKey(person.user.id), 'tills'],
    queryFn: ({ signal }) =>
      fetchAllPages((take, skip) =>
        unwrap(
          getUsersPointsOfSale({
            path: { id: person.user.id },
            query: { take, skip },
            headers: asPerson(person),
            signal,
          }),
        ),
      ),
    enabled: inOrgan,
    staleTime: 0,
  });
  return {
    tills: inOrgan ? data : [],
    isError: inOrgan && isError,
    refetch: () => {
      if (inOrgan) void refetch();
    },
  };
}

export function useSwitchTill(person: TillPerson) {
  const { setSession } = useSession();
  return useMutation<void, ApiError, number>({
    mutationFn: async (posId) => {
      setSession(
        await unwrap(authenticatePointOfSale({ path: { id: posId }, headers: asPerson(person) })),
      );
    },
    gcTime: 0,
    networkMode: 'always',
  });
}

export function useLinkCard(person: TillPerson) {
  return useMutation<void, ApiError, string>({
    mutationFn: async (nfcCode) => {
      await unwrap(
        updateUserNfc({
          path: { id: person.user.id },
          body: { nfcCode },
          headers: asPerson(person),
        }),
      );
    },
    gcTime: 0,
    networkMode: 'always',
  });
}
