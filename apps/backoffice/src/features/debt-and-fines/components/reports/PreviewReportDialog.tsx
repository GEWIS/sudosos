import {
  useDebtReportPreview,
  useStoreDebtReport,
  type DebtReport,
  type DebtReportKind,
  type DebtReportRange,
} from '@sudosos/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { debtErrorKey, type DebtErrorKey } from '../../hooks/debt.pure';
import {
  checkReportPeriod,
  UNTOUCHED_PERIOD,
  type ReportPeriodProblem,
} from '../../hooks/report-form.pure';
import { PreviewReportContent, type ReportPreviewState } from './PreviewReportContent';

const NO_RANGE: DebtReportRange = { fromDate: '', toDate: '' };

export interface PreviewReportDialogProps {
  kind: DebtReportKind;
  lastEnd: string | null;
  open: boolean;
  canStore: boolean;
  onOpenChange: (open: boolean) => void;
  onStored: (report: DebtReport) => void;
}

interface PreviewReportProps {
  kind: DebtReportKind;
  lastEnd: string | null;
  canStore: boolean;
  store: ReturnType<typeof useStoreDebtReport>;
  onStored: (report: DebtReport) => void;
}

function PreviewReport({ kind, lastEnd, canStore, store, onStored }: PreviewReportProps) {
  const [initialLastEnd] = useState(lastEnd);
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());
  const [draft, setDraft] = useState(UNTOUCHED_PERIOD);
  const [problem, setProblem] = useState<ReportPeriodProblem | null>(null);
  const [range, setRange] = useState<DebtReportRange | null>(null);
  const [storeError, setStoreError] = useState<DebtErrorKey | null>(null);
  const query = useDebtReportPreview(kind, range ?? NO_RANGE, range !== null);

  let preview: ReportPreviewState = { status: 'idle' };
  if (range) {
    if (query.isError) preview = { status: 'error', error: debtErrorKey(query.error) };
    else if (query.data) preview = { status: 'loaded', figures: query.data };
    else preview = { status: 'loading' };
  }

  function showFigures() {
    setStoreError(null);
    const checked = checkReportPeriod(draft, initialLastEnd, Date.now());
    if ('problem' in checked) {
      setProblem(checked.problem);
      setRange(null);
      return;
    }
    setProblem(null);
    if (range?.fromDate === checked.range.fromDate && range.toDate === checked.range.toDate) {
      void query.refetch();
    } else {
      setRange(checked.range);
    }
  }

  async function handleStore(reference: string) {
    if (!range) return;
    setStoreError(null);
    try {
      onStored(await store.mutateAsync({ ...range, reference }));
    } catch (error) {
      setStoreError(debtErrorKey(error));
    }
  }

  return (
    <PreviewReportContent
      canStore={canStore}
      draft={draft}
      kind={kind}
      lastEnd={initialLastEnd}
      onDraftChange={(next) => {
        if (next.until === null && draft.until !== null) setOpenedAt(new Date().toISOString());
        setDraft(next);
        setProblem(null);
        setRange(null);
        setStoreError(null);
      }}
      onPreview={showFigures}
      onStore={(reference) => void handleStore(reference)}
      openedAt={openedAt}
      preview={preview}
      problem={problem}
      storeError={storeError}
      storing={store.isPending}
    />
  );
}

export function PreviewReportDialog({
  kind,
  lastEnd,
  open,
  canStore,
  onOpenChange,
  onStored,
}: PreviewReportDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const store = useStoreDebtReport(kind);

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!store.isPending) onOpenChange(next);
      }}
      open={open}
    >
      <DialogContent closeLabel={t('common.close')} layout="sheet">
        <div className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t(`reports.preview.${canStore ? 'make' : 'title'}`)}</DialogTitle>
            <DialogDescription>{t(`reports.preview.description.${kind}`)}</DialogDescription>
          </DialogHeader>
          <PreviewReport
            canStore={canStore}
            kind={kind}
            lastEnd={lastEnd}
            onStored={onStored}
            store={store}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
