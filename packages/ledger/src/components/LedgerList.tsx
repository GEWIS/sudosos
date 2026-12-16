import { cn, EmptyState } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { LedgerEntry, LedgerKey, UnreadableEntry } from '../describe.pure';
import { groupByDay } from '../group.pure';
import { useLedgerTranslation } from '../i18n';
import { ledgerRowInset, LedgerRow } from './LedgerRow';

const columns = 'grid grid-cols-[minmax(0,1fr)_max-content] gap-x-3';
const sharedColumns = 'col-span-full grid grid-cols-subgrid';

export interface LedgerListProps {
  entries: Array<LedgerEntry | UnreadableEntry>;
  onOpen?: (key: LedgerKey) => void;
  /** Align row text with surrounding card content while keeping the padded interaction surface. */
  alignToCard?: boolean;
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

export function LedgerList({ entries, onOpen, alignToCard, grouped = true, dayHeadingLevel = 3, label, now, timeZone }: LedgerListProps) {
  const t = useLedgerTranslation();
  const { i18n } = useTranslation();

  if (entries.length === 0) return <EmptyState title={t('empty')} className="border-0 bg-transparent px-0 py-5" />;

  const listColumns = cn(columns, alignToCard && '-mx-3');
  if (!grouped) {
    return (
      <ul aria-label={label} className={`${listColumns} divide-y divide-border`} data-ledger-list="">
        {entries.map((entry) => (
          <LedgerRow key={entry.key} entry={entry} onOpen={onOpen} showDate timeZone={timeZone} />
        ))}
      </ul>
    );
  }

  const groups = groupByDay(entries, now ?? new Date(), timeZone);
  const DayHeading = `h${dayHeadingLevel}` as const;
  return (
    <div role={label ? 'group' : undefined} aria-label={label} className={`${listColumns} gap-y-4`} data-ledger-list="">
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
          <section key={`${group.day}-${group.entries[0]?.key}`} className={`${sharedColumns} gap-y-1 border-t border-border pt-4 first:border-t-0 first:pt-0`}>
            {heading === undefined ? null : (
              <DayHeading className={cn('col-span-full text-sm font-semibold leading-snug text-foreground wrap-anywhere', ledgerRowInset)}>
                {heading}
              </DayHeading>
            )}
            <ul className={`${sharedColumns} divide-y divide-border`}>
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
