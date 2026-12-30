import { useSession, useTill, useTillPairingSession, type PosSession } from '@sudosos/api';
import type { ReactNode } from 'react';
import { NoticeScreen } from '../components/NoticeScreen';
import { UnpairedScreen } from '../components/UnpairedScreen';
import { Coverable } from '../../../layouts/covered';

function UnpairedTill({ posSession }: { posSession: PosSession }) {
  const pairing = useTillPairingSession();
  if (posSession.state === 'offline' || posSession.state === 'maintenance') {
    return <NoticeScreen state={posSession.state} />;
  }
  if (pairing.state === 'failed') return <NoticeScreen state="failed" />;
  return (
    <UnpairedScreen
      lostPairing={posSession.state === 'unpaired' && posSession.lostPairing}
      pairing={pairing}
    />
  );
}

export function TillView({ children }: { children?: ReactNode }) {
  const { token } = useSession();
  const { posSession, pointOfSale, person, work } = useTill();
  if (token === null || posSession.state === 'unpaired') {
    return <UnpairedTill posSession={posSession} />;
  }
  const isInUse = pointOfSale !== null && (person !== null || work !== 'none');
  const isFinishingSale = isInUse && work === 'sale' && person !== null;
  const notice = posSession.state === 'paired' || isFinishingSale ? null : posSession.state;
  return (
    <>
      {notice === null ? null : <NoticeScreen state={notice} />}
      {notice === null || isInUse ? (
        <Coverable covered={notice !== null}>{children}</Coverable>
      ) : null}
    </>
  );
}
