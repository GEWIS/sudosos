import { Fragment } from 'react';
import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import {
  describeChanges,
  isBlockValue,
  type ChangeField,
  type ChangeValue,
} from '../hooks/changes.pure';
import { formatDateTime } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';

interface Texts {
  t: ReturnType<typeof useTranslation>['t'];
  language: string;
}

function labelOf(field: string, { t }: Texts): string {
  return t(`changes.fields.${field}`, { defaultValue: field });
}

type ScalarChangeValue = Extract<
  ChangeValue,
  { kind: 'none' | 'changed' | 'money' | 'boolean' | 'option' | 'text' }
>;

function textOf(value: ScalarChangeValue, texts: Texts): string {
  const { t, language } = texts;
  switch (value.kind) {
    case 'none':
      return t('changes.none');
    case 'changed':
      return t('changes.changed');
    case 'money':
      return formatMoney(value.cents, language);
    case 'boolean':
      return t(value.value ? 'changes.yes' : 'changes.no');
    case 'option':
      return t(`changes.options.${value.field}.${value.option}`, { defaultValue: value.option });
    case 'text':
      return value.text;
  }
}

function RecordLine({ fields, texts }: { fields: readonly ChangeField[]; texts: Texts }) {
  return (
    <span className="flex flex-wrap gap-x-3">
      {fields.map(({ field, value }) => (
        <span className="min-w-0 break-words" key={field}>
          <span className="text-muted-foreground">{labelOf(field, texts)}:</span>{' '}
          <ValueView texts={texts} value={value} />
        </span>
      ))}
    </span>
  );
}

function ValueView({ value, texts }: { value: ChangeValue; texts: Texts }) {
  if (value.kind === 'moment') {
    return (
      <time dateTime={value.iso}>{formatDateTime(value.iso, texts.language, AMSTERDAM_TIME_ZONE)}</time>
    );
  }
  if (value.kind === 'reference') {
    return <span data-proof-mask="compact">{value.text}</span>;
  }
  if (value.kind === 'change') {
    if (!isBlockValue(value)) {
      return (
        <>
          <span className="text-muted-foreground">
            <ValueView texts={texts} value={value.before} />
          </span>
          {' → '}
          <span>
            <ValueView texts={texts} value={value.after} />
          </span>
        </>
      );
    }
    return (
      <span className="flex flex-col gap-2">
        {(['before', 'after'] as const).map((side) => (
          <span className="flex flex-col gap-0.5" key={side}>
            <span className="text-xs font-medium text-muted-foreground">
              {texts.t(`changes.${side}`)}
            </span>
            <ValueView texts={texts} value={value[side]} />
          </span>
        ))}
      </span>
    );
  }
  if (value.kind === 'record') return <RecordLine fields={value.fields} texts={texts} />;
  if (value.kind === 'list') {
    if (isBlockValue(value)) {
      return (
        <span className="flex flex-col gap-1">
          {value.items.map((item, index) => (
            <span className="block" key={index}>
              <ValueView texts={texts} value={item} />
            </span>
          ))}
        </span>
      );
    }
    return (
      <>
        {value.items.map((item, index) => (
          <Fragment key={index}>
            {index > 0 ? ', ' : null}
            <ValueView texts={texts} value={item} />
          </Fragment>
        ))}
      </>
    );
  }
  return textOf(value, texts);
}

export function AuditChangeList({ changes }: { changes: Record<string, unknown> | undefined }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'audit-log' });
  const texts: Texts = { t, language: i18n.language };
  const fields = describeChanges(changes);

  if (fields.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('changes.empty')}</p>;
  }

  return (
    <div className="@container text-sm">
      <dl className="grid gap-y-1.5 @md:grid-cols-[minmax(8rem,max-content)_minmax(0,1fr)] @md:gap-x-6">
        {fields.map(({ field, value }) => (
          <div className="flex min-w-0 flex-wrap gap-x-2 @md:contents" key={field}>
            <dt className="font-medium text-foreground">{labelOf(field, texts)}</dt>
            <dd className="min-w-0 break-words tabular-nums text-foreground">
              <ValueView texts={texts} value={value} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
