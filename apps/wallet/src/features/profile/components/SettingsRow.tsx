import { cn, Collapse, collapseEase, Dialog, DialogContent, DialogTitle, DialogTrigger } from '@sudosos/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { quietControlClass } from './profile-styles';

const rowGridClass =
  'grid h-16 w-[calc(100%+1.5rem)] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-left md:h-14 md:grid-cols-[8.5rem_minmax(0,1fr)_auto] md:gap-x-4 lg:grid-cols-[10rem_minmax(0,1fr)_auto]';

const settingsPanelClass = 'pt-1 pb-5';

export function keepFocusOnExpandedRow(button: HTMLButtonElement | null) {
  const active = document.activeElement;
  const focusLost = !active || active === document.body || !active.isConnected;
  if (button?.getAttribute('aria-expanded') === 'true' && focusLost) button.focus();
}

function RowText({ name, value }: { name: string; value: ReactNode }) {
  return (
    <span className="grid min-w-0 md:contents">
      <span className="truncate text-sm leading-5 text-muted-foreground md:text-base md:leading-6">{name}</span>
      <span className="truncate leading-6 font-medium text-foreground">{value}</span>
    </span>
  );
}

export interface SettingsRowButtonProps extends Omit<ComponentProps<'button'>, 'value'> {
  name: string;
  value: ReactNode;
  chevron: 'down' | 'up' | 'right';
}

export function SettingsRowButton({ name, value, chevron, className, ...props }: SettingsRowButtonProps) {
  const Chevron = chevron === 'right' ? ChevronRight : ChevronDown;
  return (
    <button className={cn(quietControlClass, rowGridClass, 'cursor-pointer', className)} type="button" {...props}>
      <RowText name={name} value={value} />
      <Chevron
        aria-hidden="true"
        className={cn(
          'size-5 shrink-0 text-muted-foreground transition-transform duration-[450ms] motion-reduce:transition-none',
          collapseEase,
          chevron === 'up' && 'rotate-180',
        )}
      />
    </button>
  );
}

export function SettingsRowWithAction({ name, value, action }: { name: string; value: ReactNode; action: ReactNode }) {
  return (
    <div className={cn('-mx-3 px-3', rowGridClass)}>
      <RowText name={name} value={value} />
      {action}
    </div>
  );
}

export interface SettingsRowProps {
  name: string;
  value: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wide: boolean;
  disabled?: boolean;
  children: ReactNode;
}

export function SettingsRow({ name, value, open, onOpenChange, wide, disabled, children }: SettingsRowProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const panelId = useId();
  if (wide) {
    return (
      <div>
        <SettingsRowButton
          aria-controls={open ? panelId : undefined}
          aria-expanded={open}
          chevron={open ? 'up' : 'down'}
          disabled={disabled}
          name={name}
          onClick={() => onOpenChange(!open)}
          ref={keepFocusOnExpandedRow}
          value={value}
        />
        <Collapse className={settingsPanelClass} id={panelId} open={open}>
          {children}
        </Collapse>
      </div>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <SettingsRowButton chevron="right" disabled={disabled} name={name} value={value} />
      </DialogTrigger>
      <DialogContent layout="sheet" aria-describedby={undefined} closeLabel={t('close')}>
        <DialogTitle className="pr-10">{name}</DialogTitle>
        <div className="mt-5">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
