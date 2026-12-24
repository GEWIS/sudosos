import { cn } from '@sudosos/ui';
import { CircleAlert, KeyRound, LoaderCircle, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PIN_LENGTH, type KeypadState } from '../hooks/keypad.pure';
import type { Unlock, UnlockStatus } from '../hooks/useUnlock';
import { Keypad } from './Keypad';

export interface UnlockPadProps {
  unlock: Pick<Unlock, 'keypad' | 'status' | 'press' | 'selectField'>;
  selfService: boolean;
  compact?: boolean;
}

const failureTexts = {
  wrong: 'wrong',
  network: 'network',
  maintenance: 'maintenance',
  unknown: 'unknown',
} as const;

function Field({
  name,
  active,
  className,
  onSelect,
  children,
}: {
  name: KeypadState['field'];
  active: boolean;
  className: string;
  onSelect: Unlock['selectField'];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <button
      aria-pressed={active}
      className={cn(
        'relative w-full cursor-pointer touch-manipulation overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      data-testid={`${name}-field`}
      onClick={() => onSelect(name)}
      onPointerDown={(event) => event.preventDefault()}
      type="button"
    >
      <span className="sr-only">{t(`operator-unlock.pad.${name}`)} </span>
      {children}
    </button>
  );
}

const box = 'rounded-lg border-2 bg-muted transition-colors duration-100';

function InFieldStatus({
  status,
  selfService,
  compact = false,
}: {
  status: Exclude<UnlockStatus, 'typing'>;
  selfService: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const overlayRadius = compact ? 'pointer-events-none rounded-xl' : 'rounded-lg';
  if (status === 'checking') {
    return (
      <span
        className={cn(
          'absolute inset-0 flex items-center justify-center gap-3 border-2 border-border bg-muted/95 px-4 text-muted-foreground',
          compact ? 'text-lg' : 'text-xl',
          overlayRadius,
        )}
        role="status"
      >
        <LoaderCircle aria-hidden="true" className="size-6 shrink-0 motion-safe:animate-spin" />
        <span>{t('operator-unlock.message.checking')}</span>
      </span>
    );
  }
  const text =
    status === 'unknown-card'
      ? t(`operator-unlock.message.${selfService ? 'unknownCard' : 'unknownCardStaffed'}`)
      : t(`operator-unlock.message.${failureTexts[status]}`);
  return (
    <span
      className={cn(
        'absolute inset-0 flex items-center gap-2.5 border-2 border-destructive bg-destructive-bg px-3.5 py-2 text-left text-foreground',
        overlayRadius,
      )}
      role="status"
    >
      <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-destructive" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          className={cn(
            'font-semibold',
            status === 'unknown-card' ? 'text-xs leading-tight' : 'text-base leading-snug',
          )}
        >
          {text}
        </span>
        {status === 'wrong' ? (
          <span className="text-xs leading-tight text-muted-foreground">
            {t('operator-unlock.message.noPin')}
          </span>
        ) : null}
      </span>
    </span>
  );
}

export function UnlockPad({ unlock, selfService, compact = false }: UnlockPadProps) {
  const { t } = useTranslation();
  const { keypad, status, press, selectField } = unlock;
  const onPin = keypad.field === 'pin';
  const statusInNumber = status !== 'typing' && !onPin && keypad.number.length === 0;
  const statusInPin =
    status !== 'typing' &&
    (onPin ? status === 'checking' || keypad.pin.length === 0 : keypad.number.length > 0);

  if (compact) {
    const showStatus = status !== 'typing' && (statusInNumber || (statusInPin && onPin));
    return (
      <div className="flex w-full flex-col gap-4">
        <div className="relative flex flex-col gap-2.5">
          <Field
            active={!onPin}
            className={cn(
              'grid h-14 grid-cols-[1.25rem_1fr_1.25rem] items-center gap-3 rounded-xl border-2 px-4 text-center transition-colors duration-100',
              !onPin ? 'border-primary bg-card' : 'border-border bg-muted',
            )}
            name="number"
            onSelect={selectField}
          >
            <UserRound
              aria-hidden="true"
              className={cn(
                'size-5 shrink-0 transition-colors duration-100',
                !onPin ? 'text-accent-text' : 'text-muted-foreground',
              )}
            />
            <span className="flex min-w-0 items-center justify-center">
              <span
                className={cn(
                  'text-2xl font-semibold tracking-wider whitespace-nowrap tabular-nums',
                  keypad.number.length === 0 && 'sr-only',
                )}
                data-testid="number-value"
              >
                {keypad.number}
              </span>
              {keypad.number.length === 0 ? (
                <span aria-hidden="true" className="text-base font-medium text-muted-foreground">
                  {t('operator-unlock.pad.number')}
                </span>
              ) : null}
            </span>
          </Field>
          <Field
            active={onPin}
            className={cn(
              'grid h-14 grid-cols-[1.25rem_1fr_1.25rem] items-center gap-3 rounded-xl border-2 px-4 transition-colors duration-100',
              onPin ? 'border-primary bg-card' : 'border-border bg-muted',
            )}
            name="pin"
            onSelect={selectField}
          >
            <KeyRound
              aria-hidden="true"
              className={cn(
                'size-5 shrink-0 transition-colors duration-100',
                onPin ? 'text-accent-text' : 'text-muted-foreground',
              )}
            />
            <span className="sr-only">
              {t('operator-unlock.pad.pinTyped', { typed: keypad.pin.length, length: PIN_LENGTH })}
            </span>
            <span aria-hidden="true" className="flex items-center justify-center gap-3">
              {Array.from({ length: PIN_LENGTH }, (_, index) => (
                <span
                  className={cn(
                    'grid size-8 place-items-center rounded-lg border-2 transition-colors duration-100',
                    onPin && index === keypad.pin.length
                      ? 'border-primary bg-card'
                      : 'border-border bg-muted/60',
                  )}
                  key={index}
                >
                  {index < keypad.pin.length ? (
                    <span className="size-3 rounded-full bg-foreground" data-testid="pin-dot" />
                  ) : null}
                </span>
              ))}
            </span>
          </Field>
          {showStatus ? (
            <InFieldStatus compact selfService={selfService} status={status} />
          ) : null}
        </div>
        <Keypad busy={status === 'checking'} compact onPress={press} />
      </div>
    );
  }

  return (
    <div className="flex w-[309px] flex-col">
      <div className="relative h-[180px] w-[309px]">
        <div
          className={cn(
            'grid w-[658px] grid-cols-[309px_309px] grid-rows-[64px_96px] gap-x-10 transition-transform duration-200 ease-out motion-reduce:transition-none',
            onPin && '-translate-x-[349px]',
          )}
        >
          <UserRound
            aria-hidden="true"
            className={cn(
              'mb-3 size-10 self-end justify-self-center transition-colors duration-200',
              onPin ? 'text-muted-foreground' : 'text-accent-text',
            )}
          />
          <KeyRound
            aria-hidden="true"
            className={cn(
              'mb-3 size-10 self-end justify-self-center transition-colors duration-200',
              onPin ? 'text-accent-text' : 'text-muted-foreground',
            )}
          />
          <Field
            active={!onPin}
            className={cn(
              'h-24',
              statusInNumber ? 'rounded-lg' : box,
              !statusInNumber && (onPin ? 'border-border opacity-60' : 'border-ring'),
            )}
            name="number"
            onSelect={selectField}
          >
            <span
              className="text-5xl font-bold tracking-wide whitespace-nowrap tabular-nums"
              data-testid="number-value"
            >
              {keypad.number}
            </span>
            {statusInNumber ? <InFieldStatus selfService={selfService} status={status} /> : null}
          </Field>
          <Field
            active={onPin}
            className={cn(
              'grid h-24 grid-cols-4 gap-3 rounded-lg',
              !onPin && !statusInPin && 'opacity-60',
            )}
            name="pin"
            onSelect={selectField}
          >
            <span className="sr-only">
              {t('operator-unlock.pad.pinTyped', { typed: keypad.pin.length, length: PIN_LENGTH })}
            </span>
            {Array.from({ length: PIN_LENGTH }, (_, index) => (
              <span
                aria-hidden="true"
                className={cn(
                  box,
                  'grid h-24 place-items-center',
                  onPin && index === keypad.pin.length ? 'border-ring' : 'border-border',
                )}
                key={index}
              >
                {index < keypad.pin.length ? (
                  <span className="size-5 rounded-full bg-foreground" data-testid="pin-dot" />
                ) : null}
              </span>
            ))}
            {statusInPin ? <InFieldStatus selfService={selfService} status={status} /> : null}
          </Field>
        </div>
      </div>
      <Keypad busy={status === 'checking'} onPress={press} />
    </div>
  );
}
