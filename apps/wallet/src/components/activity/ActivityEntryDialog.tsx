import { LedgerEntryDetail, type LedgerEntry, type LedgerKey, type UnreadableEntry } from '@sudosos/ledger';
import { Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { ReportPurchaseLink } from './ReportPurchaseLink';

export interface ActivityOrigin {
  key: LedgerKey;
  scrollY: number;
}

interface ActivityEntryDialogProps {
  accountId: number;
  entries: readonly (LedgerEntry | UnreadableEntry)[];
  entry?: LedgerKey;
  origin?: ActivityOrigin;
  fallbackFocus: RefObject<HTMLHeadingElement | null>;
  onOpenEntry: (key: LedgerKey) => void;
  onClose: () => void;
}

export function ActivityEntryDialog({
  accountId, entries, entry, origin, fallbackFocus, onOpenEntry, onClose,
}: ActivityEntryDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'activity' });
  const returnTo = useRef<ActivityOrigin>(undefined);
  const listed = entry
    ? entries.find((candidate): candidate is LedgerEntry => candidate.key === entry && candidate.kind !== 'unreadable')
    : undefined;

  return (
    <Dialog open={entry !== undefined} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl p-5 sm:p-8"
        closeLabel={t('close')}
        closeClassName="top-2 right-2 grid size-11 place-items-center rounded-lg hover:bg-muted active:bg-muted sm:top-4 sm:right-4"
        onOpenAutoFocus={() => {
          // Keep the initiating row even if a linked purchase replaces the selected entry.
          returnTo.current = origin;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const source = returnTo.current;
          const row = source && document.querySelector<HTMLElement>(`[data-entry-key="${source.key}"]`);
          (row ?? fallbackFocus.current)?.focus({ preventScroll: true });
          if (source) window.scrollTo(0, source.scrollY);
          returnTo.current = undefined;
        }}
      >
        {entry ? (
          <LedgerEntryDetail
            accountId={accountId}
            entry={listed}
            entryKey={entry}
            onOpenEntry={onOpenEntry}
            renderPurchaseAction={(receipt) => (
              <ReportPurchaseLink email={import.meta.env.WALLET_FINANCIAL_RESPONSIBLE} receipt={receipt} />
            )}
            titleAs={DialogTitle}
          />
        ) : <DialogTitle className="sr-only">{t('title')}</DialogTitle>}
      </DialogContent>
    </Dialog>
  );
}
