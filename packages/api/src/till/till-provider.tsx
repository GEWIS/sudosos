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
import { useSession } from '../session';
import { useTillPerson } from './use-till-person';

export interface TillContextValue {
  posSession: PosSession;
  unpair: () => void;
  person: TillPerson | null;
  enter: (person: TillPerson) => void;
  leave: () => void;
}

const TillContext = createContext<TillContextValue | null>(null);

function useSelfService(posSession: PosSession, tillId: number | undefined): boolean | undefined {
  const [lastPaired, setLastPaired] = useState<{ id: number; useAuthentication: boolean }>();
  if (posSession.state === 'paired') {
    const { id, useAuthentication } = posSession.pointOfSale;
    if (lastPaired?.id !== id || lastPaired.useAuthentication !== useAuthentication) {
      setLastPaired({ id, useAuthentication });
    }
  }
  return lastPaired?.id === tillId ? lastPaired?.useAuthentication : undefined;
}

export function TillProvider({ children }: { children: ReactNode }): ReactElement {
  const { token } = useSession();
  const { posSession, unpair } = usePosSession();
  const tillId = pointOfSaleIdOf(token);
  const selfService = useSelfService(posSession, tillId);
  const { person, enter, leave } = useTillPerson({
    lifetime: selfService === false ? 'renewed' : 'idle',
  });

  useLayoutEffect(() => leave, [tillId, selfService, leave]);

  return (
    <TillContext.Provider value={{ posSession, unpair, person, enter, leave }}>
      {children}
    </TillContext.Provider>
  );
}

export function useTill(): TillContextValue {
  const till = useContext(TillContext);
  if (!till) throw new Error('useTill() must be called inside <TillProvider>.');
  return till;
}
