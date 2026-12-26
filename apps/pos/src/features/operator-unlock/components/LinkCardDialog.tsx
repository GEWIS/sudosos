import { linkCardFailure, useLinkCard, type LinkCardFailure, type TillPerson } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { CircleCheck, LoaderCircle, Nfc } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTillKeys } from '../../../layouts/useTillKeys';

export type LinkCardStatus = 'waiting' | 'linking' | 'linked' | LinkCardFailure;

export interface LinkCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: LinkCardStatus;
}

export function LinkCardDialog({ open, onOpenChange, status }: LinkCardDialogProps) {
  const { t } = useTranslation();
  const isFailure = status === 'in-use' || status === 'network' || status === 'unknown';

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        bodyClassName="gap-6 p-8 text-center"
        className="rounded-xl"
        closeLabel={t('operator-unlock.linkCard.close')}
      >
        <DialogHeader className="items-center gap-3 px-8 text-center">
          {status === 'linked' ? (
            <CircleCheck aria-hidden="true" className="size-14 text-success" />
          ) : status === 'linking' ? (
            <LoaderCircle
              aria-hidden="true"
              className="size-14 text-accent-text motion-safe:animate-spin"
            />
          ) : (
            <Nfc aria-hidden="true" className="size-14 text-accent-text" />
          )}
          <DialogTitle className="text-2xl">{t('operator-unlock.linkCard.title')}</DialogTitle>
          <DialogDescription className="text-lg">
            {t('operator-unlock.linkCard.warning')}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-14" role="status">
          {status === 'linking' ? (
            <p className="text-lg text-muted-foreground">{t('operator-unlock.linkCard.linking')}</p>
          ) : status === 'linked' ? (
            <Alert variant="success">{t('operator-unlock.linkCard.linked')}</Alert>
          ) : isFailure ? (
            <Alert variant="destructive">{t(`operator-unlock.linkCard.${status}`)}</Alert>
          ) : null}
        </div>
        <Button
          className="h-14 w-full text-lg"
          onClick={() => onOpenChange(false)}
          variant="secondary"
        >
          {t('operator-unlock.linkCard.close')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function ActiveLinkCard({
  person,
  onOpenChange,
}: {
  person: TillPerson;
  onOpenChange: (open: boolean) => void;
}) {
  const { mutateAsync, reset } = useLinkCard(person);
  const [status, setStatus] = useState<LinkCardStatus>('waiting');
  const pendingRef = useRef(false);

  const handleCard = useCallback(
    (code: string) => {
      if (pendingRef.current) return;
      pendingRef.current = true;
      setStatus('linking');
      void mutateAsync(code)
        .then(() => setStatus('linked'))
        .catch((error: unknown) => setStatus(linkCardFailure(error)))
        .finally(() => {
          pendingRef.current = false;
          reset();
        });
    },
    [mutateAsync, reset],
  );

  useTillKeys({ onCard: handleCard });

  return <LinkCardDialog onOpenChange={onOpenChange} open status={status} />;
}

export function TillLinkCard({
  open,
  person,
  onOpenChange,
}: {
  open: boolean;
  person: TillPerson;
  onOpenChange: (open: boolean) => void;
}) {
  if (!open) return null;
  return <ActiveLinkCard key={person.user.id} onOpenChange={onOpenChange} person={person} />;
}
