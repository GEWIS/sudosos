import { LedgerEntryDialog, type LedgerEntry, type LedgerKey, type UnreadableEntry } from '@sudosos/ledger';
import { PAGE_MAIN_SCROLL_SELECTOR } from '@sudosos/ui';
import { useRef, type RefObject } from 'react';
import { ReportPurchaseLink } from './ReportPurchaseLink';

export interface ActivityOrigin {
  key: LedgerKey;
  scrollY: number;
  listScrollY?: number;
}

export function readPageScrollY(): number {
  return document.querySelector<HTMLElement>(PAGE_MAIN_SCROLL_SELECTOR)?.scrollTop ?? window.scrollY;
}

interface ActivityEntryDialogProps {
  accountId: number;
  entries: readonly (LedgerEntry | UnreadableEntry)[];
  entry?: LedgerKey;
  origin?: ActivityOrigin;
  fallbackFocus: RefObject<HTMLHeadingElement | null>;
  listRef?: RefObject<HTMLElement | null>;
  onOpenEntry: (key: LedgerKey) => void;
  onClose: () => void;
}

export function ActivityEntryDialog({
  accountId, entries, entry, origin, fallbackFocus, listRef, onOpenEntry, onClose,
}: ActivityEntryDialogProps) {
  const returnTo = useRef<ActivityOrigin>(undefined);
  const listed = entry
    ? entries.find((candidate): candidate is LedgerEntry => candidate.key === entry && candidate.kind !== 'unreadable')
    : undefined;

  return (
    <LedgerEntryDialog
      accountId={accountId}
      entry={listed}
      entryKey={entry}
      onClose={onClose}
      onOpenEntry={onOpenEntry}
      renderPurchaseAction={(receipt) => (
        <ReportPurchaseLink email={import.meta.env.WALLET_FINANCIAL_RESPONSIBLE} receipt={receipt} />
      )}
      onOpenAutoFocus={() => {
        returnTo.current = origin;
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const source = returnTo.current;
        const row = source && document.querySelector<HTMLElement>(`[data-entry-key="${source.key}"]`);
        (row ?? fallbackFocus.current)?.focus({ preventScroll: true });
        if (source) {
          const main = document.querySelector<HTMLElement>(PAGE_MAIN_SCROLL_SELECTOR);
          if (main) main.scrollTop = source.scrollY;
          else window.scrollTo(0, source.scrollY);
          listRef?.current?.scrollTo(0, source.listScrollY ?? 0);
        }
        returnTo.current = undefined;
      }}
    />
  );
}
