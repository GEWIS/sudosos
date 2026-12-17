import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Skeleton,
  Switch,
} from '@sudosos/ui';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConsentControl } from '../hooks/useConsentSwitch';

export type ConsentSwitchProps = { state: 'loading' } | ({ state: 'ready' } & ConsentControl);

const rowClass = 'flex min-h-11 items-center justify-between gap-4';

export function ConsentSwitch(props: ConsentSwitchProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const id = useId();
  const errorId = `${id}-error`;
  const switchRef = useRef<HTMLButtonElement>(null);

  if (props.state === 'loading') {
    return (
      <div aria-busy="true" className={rowClass}>
        <span className="leading-6">{t('privacy.consent')}</span>
        <Skeleton className="h-6 w-11 shrink-0 rounded-full" />
      </div>
    );
  }

  const { checked, pending, failed, confirming, onCheckedChange, onKeep, onStop } = props;
  return (
    <div>
      <div className={rowClass}>
        <label className="leading-6" htmlFor={id}>
          {t('privacy.consent')}
        </label>
        <Switch
          aria-describedby={failed ? errorId : undefined}
          checked={checked}
          id={id}
          onCheckedChange={onCheckedChange}
          pending={pending}
          ref={switchRef}
        />
      </div>
      {failed ? (
        <p className="text-sm text-destructive" id={errorId} role="alert">
          {t('saveFailed')}
        </p>
      ) : null}
      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) onKeep();
        }}
      >
        <DialogContent
          layout="sheet"
          closeLabel={t('close')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            switchRef.current?.focus();
          }}
        >
          <DialogTitle className="pr-10 leading-snug">{t('privacy.stopTitle')}</DialogTitle>
          <DialogDescription className="mt-3 text-base text-foreground">{t('privacy.stopDescription')}</DialogDescription>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <DialogClose asChild>
              <Button className="h-11" variant="outline">
                {t('privacy.keep')}
              </Button>
            </DialogClose>
            <Button className="h-11" onClick={onStop} variant="destructive">
              {t('privacy.stop')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
