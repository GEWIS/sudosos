import {
  Alert,
  Button,
  Combobox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PersonChangeError, PersonChoice, PersonSearchStatus } from '../hooks/people.pure';
import { PersonChangeAlert } from './PersonChangeAlert';

export interface AssignPersonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleName: string;
  givesFullControl: boolean;
  searchText: string;
  onSearchTextChange: (text: string) => void;
  searchStatus: PersonSearchStatus;
  onRetrySearch: () => void;
  choices: readonly PersonChoice[];
  person: PersonChoice | null;
  onPersonChange: (person: PersonChoice | null) => void;
  pending: boolean;
  error: PersonChangeError | null;
  onSubmit: () => void;
}

export function AssignPersonDialog({
  open,
  onOpenChange,
  roleName,
  givesFullControl,
  searchText,
  onSearchTextChange,
  searchStatus,
  onRetrySearch,
  choices,
  person,
  onPersonChange,
  pending,
  error,
  onSubmit,
}: AssignPersonDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });

  function obstacleText(choice: PersonChoice): string | undefined {
    if (choice.obstacle === null) return undefined;
    return choice.obstacle === 'has-role' ? t('assign.hasRole') : t('assign.outOfScope');
  }

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!pending) onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent aria-describedby={undefined} closeLabel={t('close')}>
        <DialogHeader>
          <DialogTitle>{t('assign.title', { role: roleName })}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (person && !pending) onSubmit();
          }}
        >
          <Combobox
            disabled={pending}
            emptyText={t('assign.noMatch')}
            errorText={t('assign.searchError')}
            inputValue={searchText}
            label={t('assign.search')}
            loadingText={t('assign.searching')}
            onInputChange={onSearchTextChange}
            onRetry={onRetrySearch}
            onValueChange={(value) =>
              onPersonChange(choices.find((choice) => String(choice.id) === value) ?? null)
            }
            options={choices.map((choice) => ({
              value: String(choice.id),
              label: choice.name,
              description: [choice.number, choice.active ? '' : t('people.inactive')]
                .filter(Boolean)
                .join(' · '),
              disabledReason: obstacleText(choice),
            }))}
            retryLabel={t('actions.retry')}
            status={searchStatus}
            value={person ? String(person.id) : null}
          />

          {person && givesFullControl ? (
            <Alert variant="warning">
              {t('assign.fullControl', { role: roleName, name: person.name })}
            </Alert>
          ) : null}
          <PersonChangeAlert error={error} />

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              disabled={pending}
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              {t('actions.cancel')}
            </Button>
            <Button
              aria-busy={pending || undefined}
              aria-disabled={pending || undefined}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
              disabled={person === null}
              type="submit"
            >
              {pending ? (
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : null}
              {t('assign.submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
