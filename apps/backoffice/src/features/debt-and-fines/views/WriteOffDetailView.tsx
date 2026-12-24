import { ApiError, useSession, useWriteOff } from '@sudosos/api';
import { useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useBackofficeBreadcrumbTrail } from '../../../layouts/BackofficeBreadcrumb';
import { WriteOffDetailContent } from '../components/write-offs/WriteOffDetailContent';
import { parseId } from '../hooks/debt.pure';
import { useDebtPdf } from '../hooks/useDebtPdf';

export function WriteOffDetailView() {
  const { can } = useSession();
  const { writeOffId } = useParams({ strict: false }) as { writeOffId?: string };
  const id = parseId(writeOffId);
  if (!can('get', 'all', 'WriteOff', '*')) return <WriteOffDetailContent state="noAccess" />;
  if (id === null) return <WriteOffDetailContent state="notFound" />;
  return <WriteOffDetail id={id} key={id} />;
}

function WriteOffDetail({ id }: { id: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const { can } = useSession();
  const detail = useWriteOff(id);
  const pdf = useDebtPdf();
  const trail = useBackofficeBreadcrumbTrail({
    label: t('tabs.write-offs'),
    to: '/debt-and-fines',
    search: { tab: 'write-offs' },
  });

  const status = detail.error instanceof ApiError ? detail.error.status : undefined;
  if (status === 403) return <WriteOffDetailContent state="noAccess" />;
  if (status === 404) return <WriteOffDetailContent state="notFound" />;
  if (detail.data) {
    return (
      <WriteOffDetailContent
        canOpenTransfer={can('get', 'all', 'Transfer', '*')}
        onDownloadPdf={() => void pdf.download({ type: 'writeOff', id }, `write-off-${id}.pdf`)}
        pdfError={pdf.error}
        pdfPending={pdf.pending}
        state="ready"
        trail={trail}
        writeOff={detail.data}
      />
    );
  }
  if (detail.isError) {
    return <WriteOffDetailContent onRetry={() => void detail.refetch()} state="failed" />;
  }
  return <WriteOffDetailContent state="loading" />;
}
