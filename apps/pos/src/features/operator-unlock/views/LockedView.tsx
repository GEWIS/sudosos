import { useTill, type PointOfSaleResponse, type TillPerson } from '@sudosos/api';
import { LockedBannerStrip } from '../components/BannerStrip';
import { LockedScreen } from '../components/LockedScreen';
import { useUnlock } from '../hooks/useUnlock';
import { useUnlockKeys } from '../hooks/useUnlockKeys';

function LockedTill({
  pointOfSale: { id, name, useAuthentication: selfService },
  enter,
}: {
  pointOfSale: Pick<PointOfSaleResponse, 'id' | 'name' | 'useAuthentication'>;
  enter: (person: TillPerson) => void;
}) {
  const unlock = useUnlock({
    posId: id,
    purpose: selfService ? 'buy' : 'open',
    onEnter: enter,
  });
  useUnlockKeys(unlock);
  return (
    <LockedScreen
      banner={<LockedBannerStrip />}
      selfService={selfService}
      tillName={name}
      unlock={unlock}
    />
  );
}

export function LockedView() {
  const { posSession, pointOfSale, enter } = useTill();
  if (posSession.state !== 'paired' || pointOfSale === null) return null;
  const { id, useAuthentication } = pointOfSale;
  return (
    <LockedTill
      enter={enter}
      key={`${id}:${useAuthentication}`}
      pointOfSale={pointOfSale}
    />
  );
}
