import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { alcoholTimeOptions } from '../domains/alcohol-time';
import {
  clearHomeOverrideSince,
  clearStoredHomeTill,
  consumeStartupHomeFlag,
  ensureHomeOverrideSince,
  nextHomeResetAtMs,
  readHomeOverrideSince,
  readHomeTill,
  renewStoredHomeTill,
  saveHomeTill,
  syncHomeTillToken,
  type HomeTillInfo,
  type HomeTillRenewalResult,
} from '../domains/home-till';
import {
  pointOfSaleIdOf,
  TILL_RELOAD_INTERVAL_MS,
  TILL_RENEW_INTERVAL_MS,
  usePosSession,
  type PosSession,
} from '../domains/pos-session';
import type { TillPerson } from '../domains/till-user';
import type {
  AuthenticationResponse,
  PointOfSaleWithContainersResponse,
} from '../generated/types.gen';
import { ApiError, unwrap } from '../http';
import { refreshSessionToken } from '../restore-session';
import { useSession } from '../session';
import {
  decodeSudososToken,
  getTokenFromStorage,
  getValidToken,
  setTokenInStorage,
} from '../token';
import { useTillPerson } from './use-till-person';

export type { HomeTillInfo } from '../domains/home-till';

export type TillWork = 'none' | 'order' | 'sale';
export type TillParting = 'unconfirmed' | 'terms' | 'maintenance' | 'sign-in';

export interface TillContextValue {
  posSession: PosSession;
  pointOfSale: PointOfSaleWithContainersResponse | null;
  unpair: () => void;
  person: TillPerson | null;
  visitId: string | null;
  enter: (person: TillPerson) => void;
  leave: (parting?: TillParting) => void;
  idleMsLeft: () => number | null;
  work: TillWork;
  parting: TillParting | null;
  clearParting: () => void;
  homeTill: HomeTillInfo | null;
  setCurrentAsHomeTill: () => boolean;
  clearHomeTill: () => void;
  returnToHomeTill: () => Promise<boolean>;
}

const TillContext = createContext<TillContextValue | null>(null);
const SetWorkContext = createContext<((work: TillWork) => void) | null>(null);

function fallbackAuthResponse(rawToken: string): AuthenticationResponse {
  const decoded = decodeSudososToken(rawToken);
  const { user } = decoded;
  return {
    token: rawToken,
    user: {
      id: user?.id ?? 0,
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      nickname: user?.nickname,
      email: user?.email,
      type: user?.type ?? 'POINT_OF_SALE',
      active: user?.active ?? true,
      deleted: false,
      canGoIntoDebt: false,
      extensiveDataProcessing: user?.extensiveDataProcessing,
    },
    organs: (decoded.organs ?? []).map((organ) => ({
      id: organ.id,
      firstName: organ.firstName ?? '',
      lastName: organ.lastName ?? '',
      nickname: organ.nickname,
      active: organ.active ?? true,
      deleted: organ.deleted ?? false,
      type: organ.type ?? 'ORGAN',
      canGoIntoDebt: false,
      productSelfService: organ.productSelfService,
    })),
    organBranding: [],
    acceptedToS: decoded.acceptedToS ?? 'NOT_REQUIRED',
    rolesWithPermissions: [],
  };
}

function useLastPointOfSale(
  posSession: PosSession,
  tillId: number | undefined,
  work: TillWork,
): PointOfSaleWithContainersResponse | null {
  const [last, setLast] = useState<PointOfSaleWithContainersResponse | null>(null);
  const current = last !== null && last.id === tillId ? last : null;
  if (posSession.state === 'paired' && posSession.pointOfSale !== last) {
    const loaded = posSession.pointOfSale;
    const changesMode =
      current !== null && current.useAuthentication !== loaded.useAuthentication;
    if (!changesMode || work === 'none') setLast(loaded);
  }
  return current;
}

export function TillProvider({ children }: { children: ReactNode }): ReactElement {
  const { token, setSession } = useSession();
  const { posSession, unpair: unpairSession } = usePosSession();
  const [work, setWork] = useState<TillWork>('none');
  const [parting, setParting] = useState<TillParting | null>(null);
  const [homeRevision, setHomeRevision] = useState(0);
  const tillId = pointOfSaleIdOf(token);
  const pointOfSale = useLastPointOfSale(posSession, tillId, work);
  const selfService = pointOfSale?.useAuthentication;
  const workRef = useRef(work);
  const selfServiceRef = useRef(selfService);
  const tillIdRef = useRef(tillId);
  const mountedRef = useRef(true);
  const returningRef = useRef<Promise<boolean> | null>(null);
  const startupHomeCheckedRef = useRef(false);

  const bumpHome = useCallback(() => setHomeRevision((count) => count + 1), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    workRef.current = work;
    selfServiceRef.current = selfService;
    tillIdRef.current = tillId;
  });

  const {
    person,
    visitId,
    enter: enterPerson,
    leave: leavePerson,
    idleMsLeft,
  } = useTillPerson({
    lifetime: selfService === false ? 'renewed' : 'idle',
    idleLockWaits: work === 'sale',
    onInvalidated: () => {
      if (selfServiceRef.current === true && workRef.current === 'sale') {
        setParting('unconfirmed');
      }
    },
  });

  const enter = useCallback(
    (nextPerson: TillPerson) => {
      setParting(null);
      enterPerson(nextPerson);
    },
    [enterPerson],
  );

  const leave = useCallback(
    (nextParting?: TillParting) => {
      if (nextParting) setParting(nextParting);
      leavePerson();
    },
    [leavePerson],
  );

  const clearParting = useCallback(() => setParting(null), []);

  useLayoutEffect(
    () => () => {
      setParting(null);
      leavePerson();
    },
    [tillId, selfService, leavePerson],
  );

  const homeTill = useMemo<HomeTillInfo | null>(() => {
    void homeRevision;
    void token;
    const stored = readHomeTill();
    if (!stored) return null;
    const isActive = tillId !== undefined && stored.id === tillId;
    if (isActive) {
      clearHomeOverrideSince();
      const loadedName =
        pointOfSale !== null && pointOfSale.id === stored.id && pointOfSale.name.length > 0
          ? pointOfSale.name
          : stored.name;
      const activeStored = getTokenFromStorage('pos_jwt_token');
      const activeExp = activeStored ? Number(activeStored.expires) : NaN;
      const expiresAtSeconds =
        Number.isFinite(activeExp) && activeExp > 0 ? activeExp : stored.expiresAtSeconds;
      return {
        id: stored.id,
        name: loadedName,
        expiresAtSeconds,
        isActive: true,
        nextResetAtMs: null,
      };
    }
    const overrideSince =
      tillId !== undefined ? ensureHomeOverrideSince() : readHomeOverrideSince();
    return {
      id: stored.id,
      name: stored.name,
      expiresAtSeconds: stored.expiresAtSeconds,
      isActive: false,
      nextResetAtMs: overrideSince !== null ? nextHomeResetAtMs(overrideSince) : null,
    };
  }, [homeRevision, token, tillId, pointOfSale]);

  useEffect(() => {
    if (tillId === undefined) return;
    const stored = readHomeTill();
    if (!stored || stored.id !== tillId) return;
    const activeToken = getValidToken('pos_jwt_token');
    const loadedName =
      pointOfSale !== null && pointOfSale.id === tillId ? pointOfSale.name : undefined;
    const tokenChanged = activeToken !== null && activeToken !== stored.token;
    const nameChanged =
      loadedName !== undefined && loadedName.length > 0 && loadedName !== stored.name;
    if (tokenChanged || nameChanged) {
      syncHomeTillToken(activeToken ?? stored.token, loadedName);
    }
  }, [tillId, token, pointOfSale, homeRevision]);

  const setCurrentAsHomeTill = useCallback((): boolean => {
    const currentToken = getValidToken('pos_jwt_token');
    if (!currentToken) return false;
    const name =
      pointOfSale !== null && pointOfSale.id === tillId ? pointOfSale.name : undefined;
    try {
      saveHomeTill(currentToken, name);
      bumpHome();
      return true;
    } catch {
      return false;
    }
  }, [pointOfSale, tillId, bumpHome]);

  const clearHomeTill = useCallback(() => {
    clearStoredHomeTill();
    bumpHome();
  }, [bumpHome]);

  const returnToHomeTill = useCallback((): Promise<boolean> => {
    if (returningRef.current) return returningRef.current;
    const run = (async (): Promise<boolean> => {
      const stored = readHomeTill();
      if (!stored) {
        bumpHome();
        return false;
      }
      if (stored.id === tillIdRef.current) {
        clearHomeOverrideSince();
        bumpHome();
        return true;
      }
      let nextSession: AuthenticationResponse;
      try {
        const fresh = await unwrap(refreshSessionToken(stored.token));
        if (readHomeTill()?.id !== stored.id) {
          bumpHome();
          return false;
        }
        setTokenInStorage(fresh.token, 'pos_home_jwt_token');
        nextSession = fresh;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          if (getTokenFromStorage('pos_home_jwt_token')?.token === stored.token) {
            clearStoredHomeTill();
          }
          bumpHome();
          return false;
        }
        if (readHomeTill()?.id !== stored.id) {
          bumpHome();
          return false;
        }
        nextSession = fallbackAuthResponse(stored.token);
      }
      if (!mountedRef.current || workRef.current === 'sale') return false;
      clearHomeOverrideSince();
      setSession(nextSession);
      bumpHome();
      return true;
    })().finally(() => {
      returningRef.current = null;
    });
    returningRef.current = run;
    return run;
  }, [setSession, bumpHome]);

  const unpair = useCallback(() => {
    clearStoredHomeTill();
    bumpHome();
    unpairSession();
  }, [unpairSession, bumpHome]);

  useEffect(() => {
    if (startupHomeCheckedRef.current) return;
    startupHomeCheckedRef.current = true;
    if (!consumeStartupHomeFlag()) return;
    const stored = readHomeTill();
    if (stored && stored.id !== tillIdRef.current) {
      void returnToHomeTill();
    }
  }, [returnToHomeTill]);

  const homeOverridden = homeTill !== null && !homeTill.isActive;
  const nextResetAtMs = homeOverridden ? homeTill.nextResetAtMs : null;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!homeOverridden || nextResetAtMs === null || work === 'sale') return;
    let timerId: number | undefined;
    let active = true;

    const check = () => {
      if (!active) return;
      const remaining = nextResetAtMs - Date.now();
      if (remaining <= 0) {
        void returnToHomeTill();
        return;
      }
      const delay = Math.min(Math.max(remaining, 250), 60_000);
      timerId = window.setTimeout(check, delay);
    };

    check();
    return () => {
      active = false;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [homeOverridden, nextResetAtMs, work, returnToHomeTill]);

  useQuery({ ...alcoholTimeOptions(), enabled: tillId !== undefined });

  useQuery<HomeTillRenewalResult>({
    queryKey: ['pos-session', 'home-till-renew', homeTill?.id ?? null],
    queryFn: async () => {
      const result = await renewStoredHomeTill();
      if (result === 'refreshed' || result === 'revoked') {
        bumpHome();
      }
      return result;
    },
    enabled: homeOverridden,
    initialData: 'none',
    staleTime: TILL_RENEW_INTERVAL_MS,
    refetchInterval: (query) =>
      query.state.data === 'failed' ? TILL_RELOAD_INTERVAL_MS : TILL_RENEW_INTERVAL_MS,
    refetchIntervalInBackground: true,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: false,
  });

  return (
    <TillContext.Provider
      value={{
        posSession,
        pointOfSale,
        unpair,
        person,
        visitId,
        enter,
        leave,
        idleMsLeft,
        work,
        parting,
        clearParting,
        homeTill,
        setCurrentAsHomeTill,
        clearHomeTill,
        returnToHomeTill,
      }}
    >
      <SetWorkContext.Provider value={setWork}>{children}</SetWorkContext.Provider>
    </TillContext.Provider>
  );
}

export function useTill(): TillContextValue {
  const till = useContext(TillContext);
  if (!till) throw new Error('useTill() must be called inside <TillProvider>.');
  return till;
}

export function useTillWork(): (work: TillWork) => void {
  const setWork = useContext(SetWorkContext);
  if (!setWork) throw new Error('useTillWork() must be called inside <TillProvider>.');
  const isMountedRef = useRef(false);
  useLayoutEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      setWork('none');
    };
  }, [setWork]);
  return useCallback(
    (work) => {
      if (isMountedRef.current) setWork(work);
    },
    [setWork],
  );
}
