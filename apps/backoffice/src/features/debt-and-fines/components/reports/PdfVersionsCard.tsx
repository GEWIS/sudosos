import type { PdfVersionResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
} from '@sudosos/ui';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../hooks/debt.pure';
import { numberPdfVersions, type NumberedPdfVersion } from '../../hooks/report-form.pure';

export type PdfVersionsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; versions: readonly PdfVersionResponse[] };

export interface PdfVersionsCardProps {
  versions: PdfVersionsState;
  downloading: boolean;
  onRetry: () => void;
  onDownload: (version: NumberedPdfVersion) => void;
}

const ROW = 'flex min-h-14 items-center justify-between gap-3 py-2';

export function PdfVersionsCard({
  versions,
  downloading,
  onRetry,
  onDownload,
}: PdfVersionsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });

  return (
    <Card data-testid="report-pdf-versions">
      <CardHeader>
        <CardTitle>{t('reports.versions.title')}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {versions.status === 'loading' ? (
          <div aria-busy="true" className={ROW}>
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-8 w-24" />
          </div>
        ) : versions.status === 'error' ? (
          <div className="grid justify-items-start gap-3">
            <Alert className="w-full" variant="destructive">
              {t('reports.versions.loadError')}
            </Alert>
            <Button onClick={onRetry} size="sm" type="button" variant="outline">
              {t('common.retry')}
            </Button>
          </div>
        ) : versions.versions.length === 0 ? (
          <p className="flex min-h-14 items-center text-muted-foreground">
            {t('reports.versions.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {numberPdfVersions(versions.versions).map((version) => (
              <li className={ROW} key={version.id}>
                <div className="grid">
                  <span className="font-medium">
                    {t('reports.versions.name', { version: version.version })}
                  </span>
                  <time
                    className="text-xs tabular-nums text-muted-foreground"
                    dateTime={version.createdAt}
                  >
                    {formatDateTime(version.createdAt, i18n.language)}
                  </time>
                </div>
                <Button
                  aria-label={t('reports.versions.downloadLabel', { version: version.version })}
                  disabled={downloading}
                  onClick={() => onDownload(version)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Download aria-hidden="true" className="size-4" />
                  {t('reports.versions.download')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
