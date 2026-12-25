import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
} from 'lucide-react';
import { Popover } from 'radix-ui';
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import {
  formatDateText,
  formatDay,
  monthDays,
  parseDateText,
  parseTime,
  shiftDays,
  shiftMonths,
} from '../lib/calendar.pure';
import { cn } from '../lib/cn';
import { Button } from './Button';
import { Input } from './Input';
import { Label } from './Label';

export interface DatePickerLabels {
  placeholder: string;
  open: string;
  calendar: string;
  previousYear: string;
  previousMonth: string;
  nextMonth: string;
  nextYear: string;
  time: string;
}

export interface DatePickerProps extends Omit<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'type' | 'max' | 'placeholder'
> {
  value: string;
  onValueChange: (value: string) => void;
  labels: DatePickerLabels;
  locale: string;
  withTime?: boolean;
  clearable?: boolean;
  max?: string;
}

interface DraftInputProps extends Omit<ComponentProps<'input'>, 'value' | 'onChange'> {
  value: string;
  format: (value: string) => string;
  parse: (text: string) => string | null;
  onValueChange: (value: string) => void;
}

function DraftInput({
  value,
  format,
  parse,
  onValueChange,
  onBlur,
  onKeyDown,
  ...props
}: DraftInputProps) {
  const [draft, setDraft] = useState({ text: format(value), source: value });
  if (draft.source !== value) setDraft({ text: format(value), source: value });

  return (
    <Input
      {...props}
      autoComplete="off"
      onBlur={(event) => {
        setDraft({ text: format(value), source: value });
        onBlur?.(event);
      }}
      onChange={(event) => {
        const text = event.target.value;
        const next = parse(text);
        setDraft({ text, source: next ?? value });
        if (next !== null && next !== value) onValueChange(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && parse(draft.text) === null) event.preventDefault();
        onKeyDown?.(event);
      }}
      value={draft.text}
    />
  );
}

const DAY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};
const MONTH_STEPS: Record<string, number> = { PageUp: -1, PageDown: 1 };

function localDay(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10);
}

function clampDay(day: string, maxDay: string | undefined): string {
  return maxDay !== undefined && day > maxDay ? maxDay : day;
}

interface CalendarProps {
  selected: string;
  locale: string;
  labels: DatePickerLabels;
  maxDay: string | undefined;
  onSelect: (day: string) => void;
}

function Calendar({ selected, locale, labels, maxDay, onSelect }: CalendarProps) {
  const [today] = useState(localDay);
  const [active, setActive] = useState(() => clampDay(selected || today, maxDay));
  const moveFocus = useRef(false);
  const days = monthDays(active);

  function handleKeyDown(event: KeyboardEvent) {
    const dayStep = DAY_STEPS[event.key];
    const monthStep = MONTH_STEPS[event.key];
    if (dayStep === undefined && monthStep === undefined) return;
    event.preventDefault();
    const target =
      dayStep !== undefined ? shiftDays(active, dayStep) : shiftMonths(active, monthStep!);
    const next = clampDay(target, maxDay);
    if (next === active) return;
    moveFocus.current = true;
    setActive(next);
  }

  const step = (label: string, months: number, Icon: typeof ChevronLeft) => {
    const shifted = shiftMonths(active, months);
    const disabled =
      months > 0 && maxDay !== undefined && shifted.slice(0, 7) > maxDay.slice(0, 7);
    return (
      <Button
        aria-label={label}
        className="size-8 px-0"
        disabled={disabled}
        onClick={() => setActive(clampDay(shifted, maxDay))}
        size="sm"
        variant="ghost"
      >
        <Icon aria-hidden="true" className="size-4" />
      </Button>
    );
  };

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <div className="flex">
          {step(labels.previousYear, -12, ChevronsLeft)}
          {step(labels.previousMonth, -1, ChevronLeft)}
        </div>
        <p aria-live="polite" className="text-sm font-medium first-letter:uppercase">
          {formatDay(active, locale, { month: 'long', year: 'numeric' })}
        </p>
        <div className="flex">
          {step(labels.nextMonth, 1, ChevronRight)}
          {step(labels.nextYear, 12, ChevronsRight)}
        </div>
      </div>
      <div
        aria-hidden="true"
        className="grid grid-cols-7 text-center text-xs text-muted-foreground"
      >
        {days.slice(0, 7).map((day) => (
          <span key={day}>{formatDay(day, locale, { weekday: 'short' })}</span>
        ))}
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Arrow keys move between the day buttons inside. */}
      <div className="grid grid-cols-7 gap-0.5" onKeyDown={handleKeyDown}>
        {days.map((day) => (
          <button
            aria-current={day === today ? 'date' : undefined}
            aria-label={formatDay(day, locale, { dateStyle: 'full' })}
            aria-pressed={day === selected}
            className={cn(
              'flex h-9 cursor-pointer items-center justify-center rounded-lg text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none',
              day === selected
                ? 'bg-primary font-semibold text-primary-foreground'
                : 'enabled:hover:bg-muted',
              day !== selected && day.slice(0, 7) !== active.slice(0, 7) && 'text-muted-foreground',
              day === today && day !== selected && 'font-semibold ring-1 ring-inset ring-border',
            )}
            data-active={day === active || undefined}
            disabled={maxDay !== undefined && day > maxDay}
            key={day}
            onClick={() => {
              setActive(day);
              onSelect(day);
            }}
            ref={(node) => {
              if (node && day === active && moveFocus.current) {
                moveFocus.current = false;
                node.focus();
              }
            }}
            tabIndex={day === active ? 0 : -1}
            type="button"
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DatePicker({
  value,
  onValueChange,
  labels,
  locale,
  withTime = false,
  clearable = true,
  max,
  className,
  disabled,
  ...props
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const timeId = useId();
  const [day = '', time = '00:00'] = value.split('T');

  return (
    <Popover.Root onOpenChange={setOpen} open={open}>
      <Popover.Anchor asChild>
        <div
          className={cn('relative h-10 w-full', withTime ? 'min-w-48' : 'min-w-36', className)}
        >
          <DraftInput
            {...props}
            className="h-full pr-10 tabular-nums aria-invalid:border-destructive"
            disabled={disabled}
            format={formatDateText}
            onValueChange={onValueChange}
            parse={(text) =>
              clearable && text.trim() === '' ? '' : parseDateText(text, withTime)
            }
            placeholder={labels.placeholder}
            value={value}
          />
          <Popover.Trigger asChild>
            <button
              aria-label={labels.open}
              className="absolute inset-y-1 right-1 flex w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
              disabled={disabled}
              type="button"
            >
              <CalendarDays aria-hidden="true" className="size-4" />
            </button>
          </Popover.Trigger>
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          aria-label={labels.calendar}
          className="sudosos-popover z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-xl border border-border bg-card p-3 text-card-foreground shadow-lg"
          collisionPadding={8}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content.current?.querySelector<HTMLElement>('[data-active]')?.focus();
          }}
          ref={content}
          sideOffset={6}
        >
          <Calendar
            labels={labels}
            locale={locale}
            maxDay={max?.slice(0, 10)}
            onSelect={(next) => {
              onValueChange(withTime ? `${next}T${time}` : next);
              if (!withTime) setOpen(false);
            }}
            selected={day}
          />
          {withTime ? (
            <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
              <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
              <Label htmlFor={timeId}>{labels.time}</Label>
              <DraftInput
                className="ml-auto h-8 w-20 text-center tabular-nums"
                disabled={day === ''}
                format={(text) => text}
                id={timeId}
                inputMode="numeric"
                onValueChange={(next) => onValueChange(`${day}T${next}`)}
                parse={parseTime}
                value={time}
              />
            </div>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
