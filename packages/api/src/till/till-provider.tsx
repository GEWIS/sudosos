import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { pointOfSaleIdOf, usePosSession, type PosSession } from '../domains/pos-session';
import type { TillPerson } from '../domains/till-user';
import type { PointOfSaleWithContainersResponse } from '../generated/types.gen';
import { useSession } from '../session';
import { useTillPerson } from './use-till-person';

export type TillWork = 'none' | 'order' | 'sale';

export interface TillContextValue {
  posSession: PosSession;
  pointOfSale: PointOfSaleWithContainersResponse | null;
  unpair: () => void;
  person: TillPerson | null;
  visitId: string | null;
  enter: (person: TillPerson) => void;
  leave: () => void;
  work: TillWork;
  setWork: (work: TillWork) => void;
}

const TillContext = createContext<TillContextValue | null>(null);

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
  const { token } = useSession();
  const { posSession, unpair } = usePosSession();
  const [work, setWork] = useState<TillWork>('none');
  const tillId = pointOfSaleIdOf(token);
  const pointOfSale = useLastPointOfSale(posSession, tillId, work);
  const selfService = pointOfSale?.useAuthentication;
  const { person, visitId, enter, leave } = useTillPerson({
    lifetime: selfService === false ? 'renewed' : 'idle',
    idleLockWaits: work === 'sale',
  });

  useLayoutEffect(() => leave, [tillId, selfService, leave]);

  return (
    <TillContext.Provider
      value={{ posSession, pointOfSale, unpair, person, visitId, enter, leave, work, setWork }}
    >
      {children}
    </TillContext.Provider>
  );
}

export function useTill(): TillContextValue {
  const till = useContext(TillContext);
  if (!till) throw new Error('useTill() must be called inside <TillProvider>.');
  return till;
}

export function useEndWorkOnUnmount(): void {
  const { setWork } = useTill();
  useLayoutEffect(() => () => setWork('none'), [setWork]);
}
