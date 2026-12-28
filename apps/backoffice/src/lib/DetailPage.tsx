import {
  Alert,
  Button,
  Card,
  CardContent,
  cn,
  EmptyState,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import { useId, type ComponentType, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { orderDetailActions, type DetailActionTone } from './detail-actions.pure';

interface DetailActionBase {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  tone: DetailActionTone;
}

export interface DetailButtonAction extends DetailActionBase {
  onSelect: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
  blockedReason?: string | null;
}

export interface DetailLinkAction extends DetailActionBase {
  href: string;
}

export type DetailAction = DetailButtonAction | DetailLinkAction;

export interface DetailPageProps {
  breadcrumb: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  badge?: ReactNode;
  actions?: readonly DetailAction[];
  status?: string;
  fit?: boolean | 'always';
  busy?: boolean;
  children: ReactNode;
  'data-testid'?: string;
}

function ActionButton({ action, reasonId }: { action: DetailAction; reasonId: string }) {
  const Icon = action.icon;
  const variant = action.tone === 'primary' ? 'primary' : 'outline';
  const content = (
    <>
      <Icon
        aria-hidden="true"
        className={cn('size-4', action.tone === 'destructive' && 'text-destructive')}
      />
      {action.label}
    </>
  );
  if ('href' in action) {
    return (
      <Button asChild variant={variant}>
        <a href={action.href}>{content}</a>
      </Button>
    );
  }
  return (
    <Button
      aria-describedby={action.blockedReason ? reasonId : undefined}
      disabled={action.disabled || Boolean(action.blockedReason)}
      onClick={(event) => action.onSelect(event.currentTarget)}
      variant={variant}
    >
      {content}
    </Button>
  );
}

function DetailActions({
  actions,
  status,
}: {
  actions: readonly DetailAction[];
  status: string | undefined;
}) {
  const id = useId();
  const ordered = orderDetailActions(actions);
  const reasonId = (action: DetailAction) => `${id}-${action.id}-reason`;
  return (
    <div className="flex max-w-full flex-col gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-2 sm:min-h-10 sm:justify-end">
        {ordered.map((action) => (
          <ActionButton action={action} key={action.id} reasonId={reasonId(action)} />
        ))}
      </div>
      {ordered.map((action) =>
        'href' in action || !action.blockedReason ? null : (
          <p
            className="max-w-md text-xs text-muted-foreground sm:text-right"
            id={reasonId(action)}
            key={action.id}
          >
            {action.blockedReason}
          </p>
        ),
      )}
      {status === undefined ? null : (
        <p className="min-h-4 text-xs text-muted-foreground" role="status">
          {status}
        </p>
      )}
    </div>
  );
}

export function DetailPage({
  breadcrumb,
  title,
  titleRef,
  badge,
  actions = [],
  status,
  fit = false,
  busy = false,
  children,
  'data-testid': testId,
}: DetailPageProps) {
  return (
    <div
      aria-busy={busy || undefined}
      className={cn(
        'flex flex-col gap-4',
        fit === 'always' ? 'min-h-0 flex-1' : fit && 'lg:min-h-0 lg:flex-1',
      )}
      data-testid={testId}
      data-viewport-fit={fit === 'always' ? 'always' : fit ? '' : undefined}
    >
      <div className="flex shrink-0 flex-col gap-2">
        {breadcrumb}
        <PageHeader
          actions={
            actions.length > 0 || status !== undefined ? (
              <DetailActions actions={actions} status={status} />
            ) : undefined
          }
          badge={badge}
          className="sm:items-start"
          title={title}
          titleRef={titleRef}
        />
      </div>
      {children}
    </div>
  );
}

export function DetailTitleSkeleton({ label }: { label: string }) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <Skeleton className="block h-[1lh] w-56" />
    </>
  );
}

export interface DetailColumnsProps {
  rail: ReactNode;
  railLabel?: string;
  children: ReactNode;
}

export function DetailColumns({ rail, railLabel, children }: DetailColumnsProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <div className="grid min-w-0 gap-6">{children}</div>
      <aside aria-label={railLabel} className="grid min-w-0 gap-6 lg:sticky lg:top-6">
        {rail}
      </aside>
    </div>
  );
}

export interface DetailPageUnavailableProps {
  breadcrumb: ReactNode;
  title: string;
  description?: string;
  back: ReactNode;
  'data-testid'?: string;
}

export function DetailPageUnavailable({
  breadcrumb,
  title,
  description,
  back,
  'data-testid': testId,
}: DetailPageUnavailableProps) {
  return (
    <div className="flex flex-col gap-4" data-testid={testId}>
      {breadcrumb}
      <Card>
        <CardContent className="p-8">
          <EmptyState action={back} description={description} title={title} titleAs="h1" />
        </CardContent>
      </Card>
    </div>
  );
}

export interface DetailPageFailedProps {
  breadcrumb: ReactNode;
  title: string;
  message: string;
  onRetry?: () => void;
  'data-testid'?: string;
}

export function DetailPageFailed({
  breadcrumb,
  title,
  message,
  onRetry,
  'data-testid': testId,
}: DetailPageFailedProps) {
  const { t } = useTranslation();
  return (
    <DetailPage breadcrumb={breadcrumb} data-testid={testId} title={title}>
      <Card>
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <Alert className="w-full" role="alert" variant="destructive">
            {message}
          </Alert>
          {onRetry ? (
            <Button onClick={onRetry} variant="outline">
              {t('app.retry')}
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </DetailPage>
  );
}
