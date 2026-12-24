import { Button, cn, Input, Label } from '@sudosos/ui';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  currentMonthKey,
  formatIsoDateForDisplay,
  monthCalendar,
  monthKeyOfIso,
  monthLabel,
  normalizeDateRange,
  shiftMonthKey,
  weekdayLabels,
} from './date-range.pure';
import { periodEdgeDay } from './period.pure';

export interface DateRangePickerProps {
  id: string;
  keyPrefix: string;
  since?: string;
  until?: string;
  className?: string;
  onChange: (range: { since?: string; until?: string }) => void;
}

type DateField = 'from' | 'until';

export function DateRangePicker({
  id,
  keyPrefix,
  since: sinceEdge,
  until: untilEdge,
  className,
  onChange,
}: DateRangePickerProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix });
  const since = periodEdgeDay(sinceEdge);
  const until = periodEdgeDay(untilEdge);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => monthKeyOfIso(since ?? until) ?? currentMonthKey());
  const [pendingStart, setPendingStart] = useState<string | undefined>(since && !until ? since : undefined);
  const fromId = `${id}-from`;
  const untilId = `${id}-until`;
  const popupId = `${id}-calendar`;
  const activeStart = pendingStart ?? since;
  const activeEnd = pendingStart ? undefined : until;

  function openPicker(field: DateField = 'from') {
    const seed = field === 'until' ? (until ?? since) : (since ?? until);
    setViewMonth(monthKeyOfIso(seed) ?? currentMonthKey());
    setPendingStart(since && !until ? since : undefined);
    setOpen(true);
  }

  function closePicker() {
    setOpen(false);
    setPendingStart(undefined);
  }

  function togglePicker() {
    if (open) {
      closePicker();
      return;
    }
    setViewMonth(monthKeyOfIso(since ?? until) ?? currentMonthKey());
    setPendingStart(since && !until ? since : undefined);
    setOpen(true);
  }

  function chooseDay(iso: string) {
    if (!pendingStart) {
      setPendingStart(iso);
      return;
    }
    onChange(normalizeDateRange(pendingStart, iso));
    closePicker();
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    closePicker();
  }

  function handleEscapeKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    closePicker();
  }

  function handleFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      handleEscapeKey(event);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault();
      openPicker('from');
    }
  }

  const helperText = pendingStart
    ? t('periodSelectEnd', { start: formatIsoDateForDisplay(pendingStart) })
    : since && until
      ? t('periodSelected', {
          since: formatIsoDateForDisplay(since),
          until: formatIsoDateForDisplay(until),
        })
      : t('periodSelectStart');

  return (
    <div className={cn('relative', className)} onBlur={handleBlur}>
      <div className="flex items-end gap-1.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label className="whitespace-nowrap text-xs" htmlFor={fromId}>
            {t('since')}
          </Label>
          <Input
            className="cursor-pointer"
            id={fromId}
            onClick={() => openPicker('from')}
            onKeyDown={handleFieldKeyDown}
            placeholder="dd/mm/yyyy"
            readOnly
            value={formatIsoDateForDisplay(since)}
          />
        </div>
        <Button
          aria-controls={open ? popupId : undefined}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={t('openDatePicker')}
          className="size-10 shrink-0 px-0"
          onClick={togglePicker}
          onKeyDown={handleEscapeKey}
          type="button"
          variant="outline"
        >
          <CalendarDays aria-hidden="true" className="size-4" />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label className="whitespace-nowrap text-xs" htmlFor={untilId}>
            {t('until')}
          </Label>
          <Input
            className="cursor-pointer"
            id={untilId}
            onClick={() => openPicker('until')}
            onKeyDown={handleFieldKeyDown}
            placeholder="dd/mm/yyyy"
            readOnly
            value={formatIsoDateForDisplay(until)}
          />
        </div>
      </div>
      {open ? (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes the date popup from any focused day or month button inside it.
        <div
          aria-label={t('periodDialogTitle')}
          className="absolute top-full left-1/2 z-50 mt-2 w-[19rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border border-border bg-card p-3 text-card-foreground shadow-lg"
          data-testid="date-range-popover"
          id={popupId}
          onKeyDown={handleEscapeKey}
          role="dialog"
          tabIndex={-1}
        >
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Button
                aria-label={t('previousMonth')}
                onClick={() => setViewMonth((month) => shiftMonthKey(month, -1))}
                size="sm"
                variant="ghost"
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </Button>
              <h2 className="text-sm font-medium" data-month={viewMonth} data-testid="date-range-month">
                {monthLabel(viewMonth, i18n.language)}
              </h2>
              <Button
                aria-label={t('nextMonth')}
                onClick={() => setViewMonth((month) => shiftMonthKey(month, 1))}
                size="sm"
                variant="ghost"
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{helperText}</p>
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
              {weekdayLabels(i18n.language).map((label, index) => (
                <span key={`${label}-${index}`}>{label}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {monthCalendar(viewMonth).map((cell) => {
                const isStart = cell.iso === activeStart;
                const isEnd = cell.iso === activeEnd;
                const isEndpoint = isStart || isEnd;
                const inRange =
                  activeStart !== undefined &&
                  activeEnd !== undefined &&
                  cell.iso > activeStart &&
                  cell.iso < activeEnd;
                return (
                  <button
                    aria-label={formatIsoDateForDisplay(cell.iso)}
                    aria-pressed={isEndpoint}
                    className={cn(
                      'flex h-9 w-full items-center justify-center rounded-md text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      isEndpoint
                        ? 'bg-primary text-primary-foreground hover:bg-primary-hover'
                        : inRange
                          ? 'bg-primary-soft text-foreground hover:bg-primary-soft'
                          : cell.inMonth
                            ? 'text-foreground hover:bg-muted'
                            : 'text-muted-foreground/50 hover:bg-muted',
                    )}
                    data-date={cell.iso}
                    key={cell.iso}
                    onClick={() => chooseDay(cell.iso)}
                    type="button"
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
            {since || until ? (
              <div className="flex justify-end border-t border-border pt-2">
                <Button
                  className="h-auto p-0 text-xs"
                  onClick={() => {
                    onChange({});
                    closePicker();
                  }}
                  size="sm"
                  type="button"
                  variant="link"
                >
                  {t('clearDate')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
