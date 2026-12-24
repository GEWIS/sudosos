import { useWriteOffs } from '@sudosos/api';
import { Alert } from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../../layouts/breadcrumb.pure';
import { dayEndExclusiveIso, dayStartIso, formatUserName } from '../../hooks/debt.pure';
import { matchesName } from '../../hooks/table.pure';
import { useDebtPdf } from '../../hooks/useDebtPdf';
import { listState } from '../shared/list-state.pure';
import type { DebtTabProps } from '../shared/tab-props';
import { WriteOffsCard } from './WriteOffsCard';

export function WriteOffsTab(props: DebtTabProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const navigate = useNavigate();
  const [pdfId, setPdfId] = useState<number | null>(null);
  const pdf = useDebtPdf();
  const { from, till, name } = props.search;
  const writeOffs = useWriteOffs({
    fromDate: from ? dayStartIso(from) : undefined,
    tillDate: till ? dayEndExclusiveIso(till) : undefined,
  });

  return (
    <>
      {pdf.error ? (
        <Alert className="shrink-0" variant="destructive">
          {t(`errors.${pdf.error}`)}
        </Alert>
      ) : null}
      <WriteOffsCard
        {...props}
        onDownloadPdf={(id) => {
          setPdfId(id);
          void pdf.download({ type: 'writeOff', id }, `write-off-${id}.pdf`);
        }}
        onOpen={(id) =>
          void navigate({
            to: '/write-offs/$writeOffId',
            params: { writeOffId: String(id) },
            state: breadcrumbLinkState(props.trail),
          })
        }
        onRetry={() => void writeOffs.refetch()}
        pendingPdfId={pdf.pending ? pdfId : null}
        state={listState(writeOffs)}
        writeOffs={(writeOffs.data ?? []).filter(({ to }) =>
          matchesName(formatUserName(to), name),
        )}
      />
    </>
  );
}
