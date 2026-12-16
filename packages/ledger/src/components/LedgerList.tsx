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
  /** Level for day headings in the surrounding page. Defaults to 3. */
  dayHeadingLevel?: 2 | 3 | 4 | 5 | 6;
  /** Accessible name when the surrounding content does not already identify the list. */
  label?: string;
  /** The moment "today" is measured from. Defaults to the current time. */
  now?: Date;
  /** Time zone for day boundaries. Defaults to the runtime's zone. */
  timeZone?: string;
}

export function LedgerList({ entries, onOpen, grouped = true, dayHeadingLevel = 3, label, now, timeZone }: LedgerListProps) {
  const t = useLedgerTranslation();
  const { i18n } = useTranslation();

  if (entries.length === 0) return <EmptyState title={t('empty')} className="border-0 bg-transparent px-0 py-5" />;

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
  const DayHeading = `h${dayHeadingLevel}` as const;
  return (
    <div role={label ? 'group' : undefined} aria-label={label} className="grid gap-4">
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
          <section key={`${group.day}-${group.entries[0]?.key}`} className="grid gap-1 border-t border-border pt-4 first:border-t-0 first:pt-0">
            {heading === undefined ? null : (
              <DayHeading className="text-sm font-semibold leading-snug text-foreground wrap-anywhere">{heading}</DayHeading>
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
