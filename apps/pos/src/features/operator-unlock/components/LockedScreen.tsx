import type { TillParting } from '@sudosos/api';
import { Nfc } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsCovered } from '../../../layouts/covered';
import { TillFrame } from '../../../layouts/TillFrame';
import type { Unlock } from '../hooks/useUnlock';
import { PartingNotice, RefusalNotice } from './RefusalNotice';
import { UnlockPad } from './UnlockPad';

export interface LockedScreenProps {
  tillName: string;
  selfService: boolean;
  unlock: Unlock;
  parting?: TillParting | null;
  onCloseParting?: () => void;
  banner?: ReactNode;
}

export function LockedScreen({
  tillName,
  selfService,
  unlock,
  parting = null,
  onCloseParting,
  banner,
}: LockedScreenProps) {
  const { t } = useTranslation();
  const covered = useIsCovered();
  return (
    <TillFrame>
      <div className="absolute inset-0" data-sudosos-till-lock-pad={covered ? undefined : ''}>
        <p className="absolute top-6 left-8 max-w-80 line-clamp-2 text-base font-medium wrap-anywhere text-muted-foreground">
          {tillName}
        </p>
        <div className="absolute top-[52px] left-1/2 -ml-[155px]">
          <UnlockPad selfService={selfService} unlock={unlock} />
        </div>
        {banner}
        <p className="absolute inset-x-0 top-[680px] hidden items-center justify-center gap-3 text-2xl font-semibold [@media(min-width:1280px)_and_(min-height:950px)]:flex">
          <Nfc aria-hidden="true" className="size-9 shrink-0 text-accent-text" />
          {t('operator-unlock.tapCard')}
        </p>
      </div>
      {unlock.refusal === null ? null : (
        <RefusalNotice onClose={unlock.closeRefusal} refusal={unlock.refusal} />
      )}
      {unlock.refusal === null && parting !== null && onCloseParting ? (
        <PartingNotice onClose={onCloseParting} parting={parting} />
      ) : null}
    </TillFrame>
  );
}
