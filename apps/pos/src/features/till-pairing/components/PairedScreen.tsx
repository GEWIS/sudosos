import { useTranslation } from 'react-i18next';
import { TillFrame } from '../../../layouts/TillFrame';

export interface PairedScreenProps {
  name: string;
  ownerName: string;
  selfService: boolean;
}

export function PairedScreen({ name, ownerName, selfService }: PairedScreenProps) {
  const { t } = useTranslation();
  return (
    <TillFrame>
      <div className="flex max-w-4xl flex-col items-center gap-4 text-center">
        <h1 className="text-6xl font-bold tracking-tight wrap-anywhere">{name}</h1>
        <p className="text-2xl">{ownerName}</p>
        <p className="text-xl text-muted-foreground">
          {t(selfService ? 'till-pairing.paired.selfService' : 'till-pairing.paired.cashier')}
        </p>
      </div>
    </TillFrame>
  );
}
