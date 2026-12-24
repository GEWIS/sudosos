import { Nfc } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TillFrame } from '../../../layouts/TillFrame';
import type { Unlock } from '../hooks/useUnlock';
import { RefusalNotice } from './RefusalNotice';
import { UnlockPad } from './UnlockPad';

export interface LockedScreenProps {
  tillName: string;
  selfService: boolean;
  unlock: Unlock;
}

export function LockedScreen({ tillName, selfService, unlock }: LockedScreenProps) {
  const { t } = useTranslation();
  return (
    <TillFrame>
      <div className="absolute top-[52px] left-1/2 -ml-[155px]">
        <UnlockPad selfService={selfService} unlock={unlock} />
      </div>
      <div className="absolute bottom-8 left-8 flex w-100 flex-col gap-4">
        <p className="flex items-center gap-4 text-2xl font-semibold">
          <Nfc aria-hidden="true" className="size-10 shrink-0 text-accent-text" />
          {t('operator-unlock.tapCard')}
        </p>
        <p className="line-clamp-2 text-xl wrap-anywhere text-muted-foreground">{tillName}</p>
      </div>
      {unlock.refusal === null ? null : (
        <RefusalNotice onClose={unlock.closeRefusal} refusal={unlock.refusal} />
      )}
    </TillFrame>
  );
}
