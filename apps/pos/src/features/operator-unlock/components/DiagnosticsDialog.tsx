import type { HomeTillInfo, LiveStatus } from '@sudosos/api';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  isSeasonChoice,
  SEASON_CHOICES,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useNow,
  type ColorMode,
  type SeasonChoice,
} from '@sudosos/ui';
import { Check, Home, KeyRound, LoaderCircle, Moon, RotateCw, Sun, Wifi } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  formatTokenExpiry,
  formatTokenRemaining,
  tokenRemainingParts,
} from '../hooks/diagnostics.pure';

export type DiagnosticsRefreshState = 'idle' | 'pending' | 'done' | 'failed';
export type DiagnosticsReloadState = 'idle' | 'pending' | 'done';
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
  seasonChoice: SeasonChoice;
  onSeasonChoiceChange: (choice: SeasonChoice) => void;
  onReconnectLive: () => void;
  onRefreshToken: () => void;
  onReloadCatalog: () => void;
  refreshState: DiagnosticsRefreshState;
  reloadState: DiagnosticsReloadState;
  reconnected: boolean;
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

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      aria-label={label}
      className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted px-4 py-3"
      role="group"
    >
      <span className="text-sm font-medium text-foreground">{label}</span>
      {children}
    </div>
  );
}

function ChoiceButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors',
        active
          ? 'bg-primary text-primary-foreground shadow-xs'
          : 'text-muted-foreground hover:text-foreground',
      )}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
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
  seasonChoice,
  onSeasonChoiceChange,
  onReconnectLive,
  onRefreshToken,
  onReloadCatalog,
  refreshState,
  reloadState,
  reconnected,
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
        className="max-h-[90dvh] w-[500px] max-w-[calc(100vw-2rem)] gap-4 overflow-y-auto rounded-[20px] p-6 shadow-2xl outline-none"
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

        <SettingRow label={t('operator-unlock.diagnostics.appearance')}>
          <div className="inline-flex rounded-lg border border-border bg-card p-1">
            <ChoiceButton active={colorMode === 'light'} onClick={() => onColorModeChange('light')}>
              <Sun aria-hidden="true" className="size-4" />
              {t('operator-unlock.diagnostics.light')}
            </ChoiceButton>
            <ChoiceButton active={colorMode === 'dark'} onClick={() => onColorModeChange('dark')}>
              <Moon aria-hidden="true" className="size-4" />
              {t('operator-unlock.diagnostics.dark')}
            </ChoiceButton>
          </div>
        </SettingRow>

        <SettingRow label={t('operator-unlock.diagnostics.season.title')}>
          <Select
            onValueChange={(value) => {
              if (isSeasonChoice(value)) onSeasonChoiceChange(value);
            }}
            value={seasonChoice}
          >
            <SelectTrigger
              aria-label={t('operator-unlock.diagnostics.season.title')}
              className="h-11 w-44"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SEASON_CHOICES.map((choice) => (
                <SelectItem className="min-h-11" key={choice} value={choice}>
                  {t(`operator-unlock.diagnostics.season.${choice}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <div className="flex flex-col gap-2">
          <Button
            className="h-11 w-full justify-between px-4 text-sm font-medium"
            onClick={onReconnectLive}
            variant="outline"
          >
            <span className="inline-flex items-center gap-2.5">
              {reconnected ? (
                <Check aria-hidden="true" className="size-4 text-success" />
              ) : (
                <Wifi aria-hidden="true" className="size-4 text-muted-foreground" />
              )}
              {t('operator-unlock.diagnostics.reconnect')}
            </span>
            {reconnected ? (
              <span className="text-xs font-semibold text-success">
                {t('operator-unlock.diagnostics.reconnecting')}
              </span>
            ) : null}
          </Button>

          <Button
            className="h-11 w-full justify-between px-4 text-sm font-medium"
            disabled={refreshState === 'pending'}
            onClick={onRefreshToken}
            variant="outline"
          >
            <span className="inline-flex items-center gap-2.5">
              {refreshState === 'pending' ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 text-muted-foreground motion-safe:animate-spin"
                />
              ) : (
                <KeyRound aria-hidden="true" className="size-4 text-muted-foreground" />
              )}
              {t('operator-unlock.diagnostics.refreshToken')}
            </span>
            {refreshState === 'done' ? (
              <span className="text-xs font-semibold text-success">
                {t('operator-unlock.diagnostics.refreshed')}
              </span>
            ) : refreshState === 'failed' ? (
              <span className="text-xs font-semibold text-destructive">
                {t('operator-unlock.diagnostics.refreshFailed')}
              </span>
            ) : null}
          </Button>

          <Button
            className="h-11 w-full justify-between px-4 text-sm font-medium"
            disabled={reloadState === 'pending'}
            onClick={onReloadCatalog}
            variant="outline"
          >
            <span className="inline-flex items-center gap-2.5">
              {reloadState === 'pending' ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 text-muted-foreground motion-safe:animate-spin"
                />
              ) : (
                <RotateCw aria-hidden="true" className="size-4 text-muted-foreground" />
              )}
              {t('operator-unlock.diagnostics.reloadCatalog')}
            </span>
            {reloadState === 'done' ? (
              <span className="text-xs font-semibold text-success">
                {t('operator-unlock.diagnostics.reloaded')}
              </span>
            ) : null}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
