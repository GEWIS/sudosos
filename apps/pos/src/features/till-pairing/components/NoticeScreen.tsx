import type { PosSession } from '@sudosos/api';
import { CloudOff, Construction, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TillFrame } from '../../../layouts/TillFrame';

export type NoticeState = Exclude<PosSession['state'], 'paired' | 'unpaired'>;

const icons = {
  checking: LoaderCircle,
  offline: CloudOff,
  maintenance: Construction,
  failed: TriangleAlert,
} as const;

export function NoticeScreen({ state }: { state: NoticeState }) {
  const { t } = useTranslation();
  const Icon = icons[state];
  return (
    <TillFrame>
      <div className="flex max-w-xl flex-col items-center gap-4 text-center" role="status">
        <Icon aria-hidden="true" className="size-16 text-muted-foreground" />
        <h1 className="text-4xl font-bold tracking-tight">{t(`till-pairing.notice.${state}.title`)}</h1>
        <p className="text-xl text-balance text-muted-foreground">{t(`till-pairing.notice.${state}.body`)}</p>
      </div>
    </TillFrame>
  );
}
