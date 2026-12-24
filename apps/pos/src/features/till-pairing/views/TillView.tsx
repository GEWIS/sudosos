import { useSession, useTill, useTillPairingSession, type PosSession } from '@sudosos/api';
import type { ReactNode } from 'react';
import { NoticeScreen } from '../components/NoticeScreen';
import { UnpairedScreen } from '../components/UnpairedScreen';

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
  const { posSession } = useTill();
  if (token === null || posSession.state === 'unpaired') {
    return <UnpairedTill posSession={posSession} />;
  }
  if (posSession.state !== 'paired') return <NoticeScreen state={posSession.state} />;
  return <>{children}</>;
}
