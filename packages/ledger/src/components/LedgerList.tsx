import { EmptyState } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { LedgerEntry, LedgerKey, UnreadableEntry } from '../describe.pure';
import { groupByDay } from '../group.pure';
import { useLedgerTranslation } from '../i18n';
import { LedgerRow } from './LedgerRow';

export interface LedgerListProps {
  entries: Array<LedgerEntry | UnreadableEntry>;
  onOpen?: (key: LedgerKey) => void;
  /** Group rows under day headings. Defaults to true. */
  grouped?: boolean;
  /** Accessible name of the list. */
  label: string;
  /** The moment "today" is measured from. Defaults to the current time. */
  now?: Date;
  /** Time zone for day boundaries. Defaults to the runtime's zone. */
  timeZone?: string;
}

export function LedgerList({ entries, onOpen, grouped = true, label, now, timeZone }: LedgerListProps) {
  const t = useLedgerTranslation();
  const { i18n } = useTranslation();

  if (entries.length === 0) return <EmptyState title={t('empty')} />;

  if (!grouped) {
    return (
      <ul aria-label={label} className="divide-y divide-border">
        {entries.map((entry) => (
          <LedgerRow key={entry.key} entry={entry} onOpen={onOpen} showDate timeZone={timeZone} />
        ))}
      </ul>
    );
  }

  const groups = groupByDay(entries, now ?? new Date(), timeZone);
  return (
    <div role="group" aria-label={label} className="grid gap-6">
      {groups.map((group) => {
        const heading =
          group.label === 'today'
            ? t('today')
            : group.label === 'yesterday'
              ? t('yesterday')
              : group.day === ''
                ? undefined
                : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'full', timeZone: 'UTC' }).format(
                    new Date(`${group.day}T00:00:00Z`),
                  );
        return (
          <section key={`${group.day}-${group.entries[0]?.key}`} className="grid gap-1">
            {heading === undefined ? null : (
              <h3 className="text-sm font-semibold text-muted-foreground">{heading}</h3>
            )}
            <ul className="divide-y divide-border">
              {group.entries.map((entry) => (
                <LedgerRow key={entry.key} entry={entry} onOpen={onOpen} timeZone={timeZone} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
