import type { AlcoholTime, HomeTillInfo, LiveStatus } from '@sudosos/api';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  useNow,
  type ColorMode,
} from '@sudosos/ui';
import {
  Home,
  KeyRound,
  LoaderCircle,
  Moon,
  RotateCw,
  Sun,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  formatTimeOfDay,
  formatTokenExpiry,
  formatTokenRemaining,
  tokenRemainingParts,
} from '../hooks/diagnostics.pure';

export type DiagnosticsAction = 'reconnect' | 'refresh' | 'reload';
export type DiagnosticsActionState = 'idle' | 'pending' | 'done' | 'failed';
export type DiagnosticsHomeReturnState = 'idle' | 'pending' | 'failed';

export interface DiagnosticsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  posId: number;
  posName: string;
  posRevision: number;
  selfService: boolean;
  ownerName: string;
  theme: string;
  version: string;
  tokenExpSeconds: number | undefined;
  liveStatus: LiveStatus;
  liveJoins: number;
  viewport: string;
  online: boolean;
  colorMode: ColorMode;
  onColorModeChange: (mode: ColorMode) => void;
  onReconnectLive: () => void;
  onRefreshToken: () => void;
  onReloadCatalog: () => void;
  onActionDoneShown: (action: DiagnosticsAction) => void;
  reconnectState: DiagnosticsActionState;
  refreshState: DiagnosticsActionState;
  reloadState: DiagnosticsActionState;
  alcoholTime: AlcoholTime;
  homeTill: HomeTillInfo | null;
  homeReturnState: DiagnosticsHomeReturnState;
  onSetHomeTill: () => void;
  onClearHomeTill: () => void;
  onReturnToHomeTill: () => void;
}

const liveDotClass: Record<LiveStatus, string> = {
  live: 'bg-success',
  joining: 'bg-warning',
  lost: 'bg-destructive',
};

function ActionButton({
  icon: Icon,
  label,
  doneLabel,
  state,
  onClick,
  onDoneShown,
}: {
  icon: LucideIcon;
  label: string;
  doneLabel: string;
  state: DiagnosticsActionState;
  onClick: () => void;
  onDoneShown: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Button
      className="h-11 w-full justify-between px-4 text-sm font-medium"
      disabled={state === 'pending'}
      onClick={onClick}
      variant="outline"
    >
      <span className="inline-flex items-center gap-2.5">
        {state === 'pending' ? (
          <LoaderCircle
            aria-hidden="true"
            className="size-4 text-muted-foreground motion-safe:animate-spin"
          />
        ) : (
          <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
        )}
        {label}
      </span>
      {state === 'done' ? (
        <span
          className="animate-[sudosos-fade-out_var(--duration-spring)_var(--ease-exit)_1s_forwards] text-xs font-semibold text-success"
          onAnimationEnd={onDoneShown}
        >
          {doneLabel}
        </span>
      ) : state === 'failed' ? (
        <span className="text-xs font-semibold text-destructive">
          {t('operator-unlock.diagnostics.failed')}
        </span>
      ) : null}
    </Button>
  );
}

function InfoschermAnswerText({ answer }: Pick<AlcoholTime, 'answer'>) {
  const { t, i18n } = useTranslation();
  if (answer === null) return t('operator-unlock.diagnostics.infoscherm.waiting');
  const { status, body, error, askedAt } = answer;
  const said =
    error ?? (body === '' ? t('operator-unlock.diagnostics.infoscherm.empty') : `"${body}"`);
  return t(
    status === null
      ? 'operator-unlock.diagnostics.infoscherm.noAnswer'
      : 'operator-unlock.diagnostics.infoscherm.answered',
    { status, said, at: formatTimeOfDay(askedAt, i18n.language) },
  );
}

export function DiagnosticsDialog({
  open,
  onOpenChange,
  posId,
  posName,
  posRevision,
  selfService,
  ownerName,
  theme,
  version,
  tokenExpSeconds,
  liveStatus,
  liveJoins,
  viewport,
  online,
  colorMode,
  onColorModeChange,
  onReconnectLive,
  onRefreshToken,
  onReloadCatalog,
  onActionDoneShown,
  reconnectState,
  refreshState,
  reloadState,
  alcoholTime,
  homeTill,
  homeReturnState,
  onSetHomeTill,
  onClearHomeTill,
  onReturnToHomeTill,
}: DiagnosticsDialogProps) {
  const { t, i18n } = useTranslation();
  const now = useNow();
  const tokenParts = tokenRemainingParts(tokenExpSeconds, now);
  const remainingText = formatTokenRemaining(tokenExpSeconds, now);
  const expiryText = formatTokenExpiry(tokenExpSeconds, i18n.language);
  const isTokenExpired = tokenParts.state === 'expired';
  const isTokenExpiringSoon = tokenParts.state === 'valid' && tokenParts.days < 1;

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        aria-describedby={undefined}
        className="w-[500px] max-w-[calc(100vw-2rem)] rounded-[20px] shadow-2xl outline-none"
        closeLabel={t('operator-unlock.diagnostics.close')}
      >
        <DialogHeader className="gap-1">
          <DialogTitle className="text-xl font-bold tracking-tight">
            {t('operator-unlock.diagnostics.title')}
          </DialogTitle>
          <p className="text-sm text-muted-foreground tabular-nums">
            {t('operator-unlock.diagnostics.subtitle', { posName, posId })}
          </p>
        </DialogHeader>

        <dl
          className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 rounded-xl border border-border bg-muted p-4 text-sm"
          data-testid="diagnostics-grid"
        >
          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.posId')}</dt>
          <dd className="text-right font-medium text-foreground tabular-nums">
            {t('operator-unlock.diagnostics.posIdValue', { posId, posRevision })}
          </dd>

          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.mode')}</dt>
          <dd className="text-right font-medium text-foreground">
            {selfService
              ? t('operator-unlock.diagnostics.modeSelfService')
              : t('operator-unlock.diagnostics.modeStaffed')}
          </dd>

          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.owner')}</dt>
          <dd className="truncate text-right font-medium text-foreground">{ownerName}</dd>

          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.token')}</dt>
          <dd className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-right font-medium text-foreground">
            {isTokenExpired || isTokenExpiringSoon ? (
              <Badge
                className="tabular-nums"
                variant={isTokenExpired ? 'destructive' : 'warning'}
              >
                {remainingText}
              </Badge>
            ) : (
              <span className="tabular-nums">{remainingText}</span>
            )}
            {expiryText !== null ? (
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {expiryText}
              </span>
            ) : null}
          </dd>

          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.websocket')}</dt>
          <dd className="flex flex-wrap items-center justify-end gap-1.5 text-right font-medium text-foreground">
            <span
              aria-hidden="true"
              className={cn('size-2 shrink-0 rounded-full', liveDotClass[liveStatus])}
              data-testid="diagnostics-live-dot"
            />
            <span>{t(`operator-unlock.diagnostics.liveStatus.${liveStatus}`)}</span>
            <span className="text-xs font-normal text-muted-foreground tabular-nums">
              {t('operator-unlock.diagnostics.joins', { count: liveJoins })}
            </span>
          </dd>

          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.alcoholTime')}</dt>
          <dd
            className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-right font-medium text-foreground tabular-nums"
            data-testid="diagnostics-alcohol-time"
          >
            <span>{alcoholTime.startsAt}</span>
            {alcoholTime.answer?.time ? null : (
              <Badge variant="warning">{t('operator-unlock.diagnostics.infoscherm.default')}</Badge>
            )}
            <span className="line-clamp-3 w-full text-xs font-normal wrap-anywhere text-muted-foreground">
              <InfoschermAnswerText answer={alcoholTime.answer} />
            </span>
          </dd>

          <dt className="text-muted-foreground">{t('operator-unlock.diagnostics.version')}</dt>
          <dd className="text-right font-medium text-foreground tabular-nums">{`v${version}`}</dd>

          <dt className="text-muted-foreground">
            {t('operator-unlock.diagnostics.themeAndScreen')}
          </dt>
          <dd className="flex flex-wrap items-center justify-end gap-2 text-right font-medium text-foreground tabular-nums">
            <span>
              {t('operator-unlock.diagnostics.themeAndScreenValue', { theme, viewport })}
            </span>
            {online ? null : (
              <Badge variant="warning">{t('operator-unlock.diagnostics.offline')}</Badge>
            )}
          </dd>
        </dl>

        <div
          className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted p-4"
          data-testid="diagnostics-home-till"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <Home aria-hidden="true" className="size-4 text-muted-foreground" />
              {t('operator-unlock.diagnostics.home.title')}
            </span>
            {homeTill === null ? (
              <span className="text-xs font-medium text-muted-foreground">
                {t('operator-unlock.diagnostics.home.notSet')}
              </span>
            ) : homeTill.isActive ? (
              <Badge variant="success">{t('operator-unlock.diagnostics.home.thisTill')}</Badge>
            ) : (
              <Badge className="tabular-nums" variant="warning">
                {t('operator-unlock.diagnostics.home.otherTill', {
                  name: homeTill.name,
                  id: homeTill.id,
                })}
              </Badge>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {homeTill === null
              ? t('operator-unlock.diagnostics.home.helperNotSet')
              : homeTill.isActive
                ? t('operator-unlock.diagnostics.home.helperActive')
                : t('operator-unlock.diagnostics.home.helperOverridden', {
                    name: homeTill.name,
                  })}
          </p>
          {homeTill !== null && !homeTill.isActive && homeReturnState === 'failed' ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {t('operator-unlock.diagnostics.home.returnFailed')}
            </p>
          ) : null}
          {homeTill === null ? (
            <Button
              className="h-10 w-full rounded-lg text-sm font-medium"
              onClick={onSetHomeTill}
              variant="outline"
            >
              {t('operator-unlock.diagnostics.home.setAsHome', { posName })}
            </Button>
          ) : homeTill.isActive ? (
            <Button
              className="h-10 w-full rounded-lg text-sm font-medium"
              onClick={onClearHomeTill}
              variant="outline"
            >
              {t('operator-unlock.diagnostics.home.clear')}
            </Button>
          ) : (
            <div className="flex flex-col gap-2">
              <Button
                className="h-10 w-full rounded-lg text-sm font-medium"
                disabled={homeReturnState === 'pending'}
                onClick={onReturnToHomeTill}
                variant="primary"
              >
                {homeReturnState === 'pending' ? (
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 motion-safe:animate-spin"
                  />
                ) : null}
                {t('operator-unlock.diagnostics.home.returnTo', { homeName: homeTill.name })}
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  className="h-10 rounded-lg px-3 text-sm font-medium"
                  disabled={homeReturnState === 'pending'}
                  onClick={onSetHomeTill}
                  variant="outline"
                >
                  <span className="truncate">
                    {t('operator-unlock.diagnostics.home.setAsHomeShort', { posName })}
                  </span>
                </Button>
                <Button
                  className="h-10 rounded-lg px-3 text-sm font-medium"
                  disabled={homeReturnState === 'pending'}
                  onClick={onClearHomeTill}
                  variant="outline"
                >
                  {t('operator-unlock.diagnostics.home.clearShort')}
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted px-4 py-3">
          <span className="text-sm font-medium text-foreground">
            {t('operator-unlock.diagnostics.appearance')}
          </span>
          <div className="inline-flex rounded-lg border border-border bg-card p-1">
            <button
              aria-pressed={colorMode === 'light'}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors',
                colorMode === 'light'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => onColorModeChange('light')}
              type="button"
            >
              <Sun aria-hidden="true" className="size-4" />
              {t('operator-unlock.diagnostics.light')}
            </button>
            <button
              aria-pressed={colorMode === 'dark'}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors',
                colorMode === 'dark'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => onColorModeChange('dark')}
              type="button"
            >
              <Moon aria-hidden="true" className="size-4" />
              {t('operator-unlock.diagnostics.dark')}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <ActionButton
            doneLabel={t('operator-unlock.diagnostics.reconnected')}
            icon={Wifi}
            label={t('operator-unlock.diagnostics.reconnect')}
            onClick={onReconnectLive}
            onDoneShown={() => onActionDoneShown('reconnect')}
            state={reconnectState}
          />
          <ActionButton
            doneLabel={t('operator-unlock.diagnostics.refreshed')}
            icon={KeyRound}
            label={t('operator-unlock.diagnostics.refreshToken')}
            onClick={onRefreshToken}
            onDoneShown={() => onActionDoneShown('refresh')}
            state={refreshState}
          />
          <ActionButton
            doneLabel={t('operator-unlock.diagnostics.reloaded')}
            icon={RotateCw}
            label={t('operator-unlock.diagnostics.reloadCatalog')}
            onClick={onReloadCatalog}
            onDoneShown={() => onActionDoneShown('reload')}
            state={reloadState}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
