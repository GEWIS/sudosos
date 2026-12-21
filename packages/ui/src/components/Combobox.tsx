import { Check, Search } from 'lucide-react';
import { DismissableLayer, Popper } from 'radix-ui/internal';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';
import { Button } from './Button';
import { Input } from './Input';
import { Label } from './Label';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
  disabledReason?: string;
}

export type ComboboxStatus = 'idle' | 'loading' | 'error' | 'ready';

export interface ComboboxProps {
  label: string;
  inputValue: string;
  onInputChange: (value: string) => void;
  options: readonly ComboboxOption[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  status: ComboboxStatus;
  loadingText: string;
  emptyText: string;
  errorText: string;
  retryLabel?: string;
  onRetry?: () => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

type Direction = 1 | -1;

function isPickable(option: ComboboxOption) {
  return !option.disabledReason;
}

function nextPickableIndex(options: readonly ComboboxOption[], fromIndex: number, direction: Direction) {
  const count = options.length;
  const start = fromIndex === -1 && direction === -1 ? count : fromIndex;
  for (let step = 1; step <= count; step += 1) {
    const index = (((start + direction * step) % count) + count) % count;
    const option = options[index];
    if (option && isPickable(option)) return index;
  }
  return -1;
}

function revealInList(option: HTMLLIElement | null) {
  const list = option?.parentElement;
  if (!option || !list) return;
  const optionBottom = option.offsetTop + option.offsetHeight;
  if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
  else if (optionBottom > list.scrollTop + list.clientHeight) list.scrollTop = optionBottom - list.clientHeight;
}

function popupMessage(status: ComboboxStatus, texts: Pick<ComboboxProps, 'loadingText' | 'emptyText' | 'errorText'>) {
  if (status === 'loading') return texts.loadingText;
  if (status === 'error') return texts.errorText;
  return texts.emptyText;
}

export function Combobox({
  label,
  inputValue,
  onInputChange,
  options,
  value,
  onValueChange,
  status,
  loadingText,
  emptyText,
  errorText,
  retryLabel,
  onRetry,
  placeholder,
  id,
  disabled = false,
  className,
}: ComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const labelId = `${inputId}-label`;
  const popupId = `${inputId}-popup`;
  const listboxId = `${inputId}-listbox`;
  const optionId = (index: number) => `${inputId}-option-${index}`;

  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [popupRequested, setPopupRequested] = useState(false);
  const [activeValue, setActiveValue] = useState<string | null>(null);

  const open = popupRequested && status !== 'idle' && !disabled;
  const showsOptions = status === 'ready' && options.length > 0;
  const activeIndex = showsOptions
    ? options.findIndex((option) => option.value === activeValue && isPickable(option))
    : -1;

  function closePopup() {
    setPopupRequested(false);
    setActiveValue(null);
  }

  function pick(option: ComboboxOption) {
    if (!isPickable(option)) return;
    closePopup();
    onValueChange(option.value);
    onInputChange(option.label);
  }

  function moveActive(direction: Direction) {
    setPopupRequested(true);
    if (!showsOptions) return;
    const nextIndex = nextPickableIndex(options, activeIndex, direction);
    const nextOption = options[nextIndex];
    if (nextOption) setActiveValue(nextOption.value);
  }

  function clearInput() {
    closePopup();
    if (inputValue !== '') onInputChange('');
    if (value !== null) onValueChange(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (status === 'idle') return;
      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter') {
      const activeOption = open ? options[activeIndex] : undefined;
      if (!activeOption) return;
      event.preventDefault();
      pick(activeOption);
      return;
    }
    if (event.key === 'Escape' && !event.nativeEvent.defaultPrevented) clearInput();
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={inputId} id={labelId}>
        {label}
      </Label>
      <Popper.Root>
        <Popper.Anchor asChild>
          <div className="relative" ref={anchorRef}>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-activedescendant={open && activeIndex !== -1 ? optionId(activeIndex) : undefined}
              aria-autocomplete="list"
              aria-controls={showsOptions ? listboxId : popupId}
              aria-expanded={open}
              autoComplete="off"
              className="pl-9"
              disabled={disabled}
              id={inputId}
              onChange={(event) => {
                setPopupRequested(true);
                setActiveValue(null);
                if (value !== null) onValueChange(null);
                onInputChange(event.target.value);
              }}
              onClick={() => {
                if (status !== 'idle') setPopupRequested(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              ref={inputRef}
              role="combobox"
              spellCheck={false}
              value={inputValue}
            />
          </div>
        </Popper.Anchor>
        {open ? (
          <DismissableLayer.Root
            asChild
            onDismiss={closePopup}
            onEscapeKeyDown={() => inputRef.current?.focus()}
            onInteractOutside={(event) => {
              if (event.target instanceof Node && anchorRef.current?.contains(event.target)) event.preventDefault();
            }}
          >
            <Popper.Content
              align="start"
              className="sudosos-popover z-50 w-(--radix-popper-anchor-width) origin-(--radix-popper-transform-origin) overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-lg"
              data-state="open"
              id={popupId}
              sideOffset={4}
            >
              {showsOptions ? (
                <ul
                  aria-labelledby={labelId}
                  className="relative max-h-[min(20rem,var(--radix-popper-available-height))] overflow-y-auto p-1"
                  id={listboxId}
                  role="listbox"
                >
                  {options.map((option, index) => {
                    const pickable = isPickable(option);
                    const active = index === activeIndex;
                    const selected = option.value === value;
                    return (
                      // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keys reach options through the combobox input and aria-activedescendant, so options take neither focus nor key events
                      <li
                        aria-disabled={pickable ? undefined : true}
                        aria-selected={selected}
                        className={cn(
                          'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm select-none',
                          pickable ? 'cursor-pointer text-foreground' : 'cursor-not-allowed text-muted-foreground',
                          active && 'bg-muted',
                        )}
                        data-active={active || undefined}
                        id={optionId(index)}
                        key={option.value}
                        onClick={() => pick(option)}
                        onMouseDown={(event) => event.preventDefault()}
                        onPointerMove={pickable && !active ? () => setActiveValue(option.value) : undefined}
                        ref={active ? revealInList : undefined}
                        role="option"
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">{option.label}</span>
                          {option.description ? (
                            <span className="truncate text-xs text-muted-foreground">{option.description}</span>
                          ) : null}
                        </span>
                        {option.disabledReason ? (
                          <span className="shrink-0 text-xs text-muted-foreground">{option.disabledReason}</span>
                        ) : null}
                        {selected ? <Check aria-hidden="true" className="size-4 shrink-0 text-accent-text" /> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <p
                    className={cn('text-sm', status === 'error' ? 'text-destructive' : 'text-muted-foreground')}
                    role="status"
                  >
                    {popupMessage(status, { loadingText, emptyText, errorText })}
                  </p>
                  {status === 'error' && onRetry && retryLabel ? (
                    <Button
                      onClick={() => {
                        onRetry();
                        inputRef.current?.focus();
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                      size="sm"
                      variant="outline"
                    >
                      {retryLabel}
                    </Button>
                  ) : null}
                </div>
              )}
            </Popper.Content>
          </DismissableLayer.Root>
        ) : null}
      </Popper.Root>
    </div>
  );
}
