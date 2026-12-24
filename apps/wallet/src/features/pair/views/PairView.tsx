import { usePairableTills } from '@sudosos/api';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { createFeatureRouteApi } from '../../../route-trees';
import { PairForm, type PairFormProps } from '../components/PairForm';
import type { PairableTill } from '../hooks/till-groups.pure';
import { useTillApproval, type ApprovedTill } from '../hooks/useTillApproval';
import type { PairRouter } from '../routes';

const pairRoute = createFeatureRouteApi<PairRouter>()('/authenticated/pair');

export function PairView() {
  const { session } = pairRoute.useSearch();
  return <PairTill key={session} sessionId={session} />;
}

export function PairTill({ sessionId }: { sessionId: string | undefined }) {
  const { tills, isError, isFetching, refetch } = usePairableTills();
  const reload = () => void refetch();
  const { approve, approvedTill } = useTillApproval({
    linkedSessionId: sessionId,
    tills: tills ?? [],
    onTillGone: reload,
  });

  if (approvedTill !== null) return <PairPage state="approved" till={approvedTill} />;
  if (!tills) {
    return isError && !isFetching ? <PairPage onRetry={reload} state="failed" /> : <PairPage state="loading" />;
  }
  if (tills.length === 0) return <PairPage state="empty" />;
  return <PairPage onSubmit={approve} state="ready" tills={tills} />;
}

export type PairPageProps =
  | { state: 'loading' }
  | { state: 'failed'; onRetry: () => void }
  | { state: 'empty' }
  | { state: 'ready'; tills: readonly PairableTill[]; onSubmit: PairFormProps['onSubmit'] }
  | { state: 'approved'; till: ApprovedTill };

export function PairPage(props: PairPageProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle level={1}>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <PairPageContent {...props} />
      </CardContent>
    </Card>
  );
}

const nothingToSubmit: PairFormProps['onSubmit'] = () => Promise.resolve(null);

function PairPageContent(props: PairPageProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  switch (props.state) {
    case 'loading':
      return (
        <>
          <p className="sr-only" role="status">
            {t('loading')}
          </p>
          <PairForm key="loading" onSubmit={nothingToSubmit} tills={null} />
        </>
      );
    case 'failed':
      return (
        <div className="grid gap-4">
          <Alert variant="destructive">{t('loadFailed')}</Alert>
          <Button className="h-11 justify-self-end" onClick={props.onRetry} variant="outline">
            {t('retry')}
          </Button>
        </div>
      );
    case 'empty':
      return <EmptyState description={t('empty.description')} title={t('empty.title')} />;
    case 'ready':
      return <PairForm key="ready" onSubmit={props.onSubmit} tills={props.tills} />;
    case 'approved':
      return (
        <Alert variant="success">
          {t(props.till.selfService ? 'approved' : 'approvedStaffed', { till: props.till.name })}
        </Alert>
      );
  }
}
