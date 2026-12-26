import { Alert, Button, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Input } from '@sudosos/ui';
import { Check, Copy } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface SecretStepProps {
  secret: string;
  onDone: () => void;
}

export function SecretStep({ secret, onDone }: SecretStepProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopy('copied');
    } catch {
      setCopy('failed');
      field.current?.select();
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('secret.title')}</DialogTitle>
        <DialogDescription>{t('secret.body')}</DialogDescription>
      </DialogHeader>
      <div className="flex items-end gap-2">
        <FormField className="min-w-0 flex-1" id={`${id}-secret`} label={t('secret.label')}>
          <Input
            className="font-mono text-xs"
            data-proof-mask=""
            onFocus={(event) => event.target.select()}
            readOnly
            ref={field}
            value={secret}
          />
        </FormField>
        <Button onClick={() => void copySecret()} type="button" variant="outline">
          {copy === 'copied' ? (
            <Check aria-hidden="true" className="size-4 text-success" />
          ) : (
            <Copy aria-hidden="true" className="size-4" />
          )}
          {t(copy === 'copied' ? 'secret.copied' : 'secret.copy')}
        </Button>
      </div>
      {copy === 'failed' ? <Alert variant="warning">{t('secret.copyFailed')}</Alert> : null}
      <DialogFooter>
        <Button onClick={onDone} type="button">
          {t('secret.done')}
        </Button>
      </DialogFooter>
    </>
  );
}
