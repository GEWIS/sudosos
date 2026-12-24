import { usePosSession, useSession, useTillPairingSession, type PosSession } from '@sudosos/api';
import { NoticeScreen } from '../components/NoticeScreen';
import { PairedScreen } from '../components/PairedScreen';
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

export function TillView() {
  const { token } = useSession();
  const { posSession } = usePosSession();
  if (token === null || posSession.state === 'unpaired') {
    return <UnpairedTill posSession={posSession} />;
  }
  if (posSession.state !== 'paired') return <NoticeScreen state={posSession.state} />;
  const { name, owner, useAuthentication } = posSession.pointOfSale;
  return (
    <PairedScreen
      name={name}
      ownerName={[owner.firstName, owner.lastName].filter(Boolean).join(' ')}
      selfService={useAuthentication}
    />
  );
}
