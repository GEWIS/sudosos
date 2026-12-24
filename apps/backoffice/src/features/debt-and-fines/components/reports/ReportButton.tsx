import { useSession, type DebtReportKind } from '@sudosos/api';
import { Button } from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { REPORT_ENTITY } from '../../hooks/access.pure';
import { REPORT_ROUTE } from '../../hooks/report-form.pure';
import { PreviewReportDialog } from './PreviewReportDialog';

export interface ReportButtonProps {
  kind: DebtReportKind;
  lastEnd: string | null | undefined;
  trail: readonly BreadcrumbCrumb[];
}

export function ReportButton({ kind, lastEnd, trail }: ReportButtonProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.reports.preview' });
  const { can } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const canStore = can('create', 'all', REPORT_ENTITY[kind], '*');
  return (
    <>
      <Button
        disabled={lastEnd === undefined}
        onClick={() => setOpen(true)}
        type="button"
        variant="outline"
      >
        <FileText aria-hidden="true" className="size-4" />
        {t(canStore ? 'make' : 'title')}
      </Button>
      <PreviewReportDialog
        canStore={canStore}
        kind={kind}
        lastEnd={lastEnd ?? null}
        onOpenChange={setOpen}
        onStored={(report) =>
          void navigate({
            to: REPORT_ROUTE[kind],
            params: { reportId: String(report.id) },
            state: breadcrumbLinkState(trail),
          })
        }
        open={open}
      />
    </>
  );
}
