import type { PublicPaymentRequestResponse } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, formatMoney, GewisCrest, Money, Skeleton, type AlertProps } from '@sudosos/ui';
import { Clock, LoaderCircle } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatExpiry, type MissingState, type PayPageState, type StartProblem } from '../hooks/pay-state.pure';

export interface PayPageProps {
  state: PayPageState;
  problem?: StartProblem;
  isStarting: boolean;
  isChecking: boolean;
  onPay: () => void;
  onCheck: () => void;
  payButton?: Ref<HTMLButtonElement>;
}

const NAMESPACE = 'public-pay';

function usePayTranslation() {
  return useTranslation(undefined, { keyPrefix: NAMESPACE });
}

export function PayPage(props: PayPageProps) {
  const { t } = usePayTranslation();
  const { state } = props;
  return (
    <div className="mt-[8dvh] mb-auto grid w-full min-w-0 gap-6">
      <GewisCrest className="h-14 justify-self-center text-accent-text" />
      <Card className="grid min-w-0 gap-6 p-6">
        <CardTitle level={1}>{t('title')}</CardTitle>
        {'request' in state || state.kind === 'loading' ? (
          <>
            <Summary request={'request' in state ? state.request : undefined} />
            <Action {...props} />
          </>
        ) : (
          <Missing kind={state.kind} onRetry={props.onCheck} />
        )}
      </Card>
    </div>
  );
}

function Summary({ request }: { request: PublicPaymentRequestResponse | undefined }) {
  const { t, i18n } = usePayTranslation();
  return (
    <div className="grid min-w-0 gap-6">
      {request ? (
        <p className="flex h-12 items-center">
          <Money cents={request.amount.amount} locale={i18n.language} variant="hero" />
        </p>
      ) : (
        <>
          <p className="sr-only" role="status">
            {t('loading')}
          </p>
          <Skeleton className="h-12 w-40" />
        </>
      )}
      <dl className="grid min-w-0 gap-4 text-sm">
        <Fact label={t('for')}>{request?.forDisplayName}</Fact>
        {request && !request.description ? null : <Fact label={t('description')}>{request?.description}</Fact>}
        <Fact label={t('validUntil')}>
          {request && <time dateTime={request.expiresAt}>{formatExpiry(request.expiresAt, i18n.language)}</time>}
        </Fact>
      </dl>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-h-6 min-w-0 text-base font-medium text-foreground [overflow-wrap:anywhere]">
        {children ?? <Skeleton className="h-6 w-3/5" />}
      </dd>
    </div>
  );
}

function Action(props: PayPageProps) {
  const { t } = usePayTranslation();
  const { state, problem } = props;
  switch (state.kind) {
    case 'checking':
      return <Progress title={t('status.checking.title')} />;
    case 'check-failed':
      return (
        <Notice body={t('status.checkFailed.body')} title={t('status.checkFailed.title')} variant="warning">
          <CheckButton {...props} />
        </Notice>
      );
    case 'underway': {
      const step = state.isWatchOver ? 'watchOver' : state.isReceived ? 'received' : 'processing';
      return (
        <Progress body={t(`status.${step}.body`)} isStill={state.isWatchOver} title={t(`status.${step}.title`)}>
          <CheckButton {...props} />
        </Progress>
      );
    }
    case 'paid':
      return <Notice body={t('status.paid.body')} title={t('status.paid.title')} variant="success" />;
    case 'cancelled':
    case 'expired':
      return (
        <Notice body={t(`status.${state.kind}.body`)} title={t(`status.${state.kind}.title`)} variant="warning">
          <Treasurer />
        </Notice>
      );
    case 'ready':
      if (problem === 'blocked' || problem === 'not-online') {
        return (
          <Notice title={t(`problem.${problem}.title`)} variant="warning">
            <Treasurer />
          </Notice>
        );
      }
      if (problem === 'in-progress') {
        return (
          <Notice body={t('problem.in-progress.body')} title={t('problem.in-progress.title')}>
            <CheckButton {...props} />
          </Notice>
        );
      }
      if (problem) {
        return (
          <Notice body={t(`problem.${problem}.body`)} title={t(`problem.${problem}.title`)} variant="destructive">
            <PayButton {...props} />
          </Notice>
        );
      }
      if (state.isRetry) {
        return (
          <Notice body={t('status.incomplete.body')} title={t('status.incomplete.title')} variant="warning">
            <PayButton {...props} />
          </Notice>
        );
      }
      return <PayButton {...props} />;
    default:
      return <PayButton {...props} />;
  }
}

function Missing({ kind, onRetry }: { kind: Exclude<MissingState['kind'], 'loading'>; onRetry: () => void }) {
  const { t } = usePayTranslation();
  return (
    <Notice
      body={t(`missing.${kind}.body`)}
      title={t(`missing.${kind}.title`)}
      variant={kind === 'failed' ? 'destructive' : 'warning'}
    >
      {kind === 'failed' ? (
        <Button className="h-11 justify-self-end" onClick={onRetry} variant="outline">
          {t('retry')}
        </Button>
      ) : null}
    </Notice>
  );
}

function Notice({
  title,
  body,
  variant = 'info',
  children,
}: Pick<AlertProps, 'variant'> & { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-4">
      <Alert title={title} variant={variant}>
        {body}
      </Alert>
      {children}
    </div>
  );
}

function Progress({
  title,
  body,
  isStill = false,
  children,
}: {
  title: string;
  body?: string;
  isStill?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex gap-3 rounded-xl border border-border bg-muted p-4 text-sm" role="status">
        {isStill ? (
          <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        ) : (
          <LoaderCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 motion-safe:animate-spin" />
        )}
        <div className="grid gap-1">
          <p className="font-semibold leading-tight">{title}</p>
          {body ? <p>{body}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}

function CheckButton({ isChecking, onCheck }: Pick<PayPageProps, 'isChecking' | 'onCheck'>) {
  const { t } = usePayTranslation();
  return (
    <Button aria-busy={isChecking} className="h-11 min-w-44 justify-self-end" onClick={onCheck} variant="outline">
      {t(isChecking ? 'checking' : 'checkAgain')}
    </Button>
  );
}

function PayButton({ state, isStarting, onPay, payButton }: PayPageProps) {
  const { t, i18n } = usePayTranslation();
  const amount = 'request' in state ? formatMoney(state.request.amount.amount, i18n.language) : undefined;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t('secure')}</p>
      <Button
        aria-busy={isStarting}
        className="ml-auto min-w-36"
        disabled={!amount || isStarting}
        onClick={onPay}
        ref={payButton}
        size="lg"
      >
        {isStarting ? t('starting') : amount ? t('pay', { amount }) : t('payLoading')}
      </Button>
    </div>
  );
}

function Treasurer() {
  const { t } = usePayTranslation();
  const { financial } = contactAddresses();
  return (
    <p className="text-sm text-muted-foreground">
      {t('treasurer')}
      <a
        className="flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 [overflow-wrap:anywhere]"
        href={`mailto:${financial}`}
      >
        {financial}
      </a>
    </p>
  );
}
