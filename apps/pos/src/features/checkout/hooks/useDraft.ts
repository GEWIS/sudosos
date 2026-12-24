import { useTillWork } from '@sudosos/api';
import { useLatest } from '@sudosos/ui';
import { useRef, useState } from 'react';
import { useIsCovered } from '../../../layouts/covered';
import { draftAfterCover, emptyDraft, workOf, type Draft } from './draft.pure';
import { nextSaleState, type SaleStateEvent } from './sale-state.pure';

function useCoverCount(): number {
  const isCovered = useIsCovered();
  const [cover, setCover] = useState({ isCovered, count: 0 });
  if (cover.isCovered !== isCovered) setCover({ isCovered, count: cover.count + 1 });
  return cover.count;
}

export interface Drafts {
  draft: Draft;
  latest: () => Draft;
  change: (next: Draft) => void;
  next: (event: SaleStateEvent) => Draft;
  send: (event: SaleStateEvent) => void;
}

export function useDraft(selfService: boolean, onChange?: () => void): Drafts {
  const setWork = useTillWork();
  const cover = useCoverCount();
  const readCover = useLatest(cover);
  const [stored, setStored] = useState(() => emptyDraft(cover));
  const latestRef = useRef(stored);

  const latest = () => draftAfterCover(latestRef.current, readCover(), selfService);

  const change = (next: Draft) => {
    latestRef.current = next;
    setStored(next);
    setWork(workOf(next));
    onChange?.();
  };

  const next = (event: SaleStateEvent): Draft => {
    const draft = latest();
    return { ...draft, sale: nextSaleState(draft.sale, event, selfService) };
  };

  return {
    draft: draftAfterCover(stored, cover, selfService),
    latest,
    change,
    next,
    send: (event) => change(next(event)),
  };
}
