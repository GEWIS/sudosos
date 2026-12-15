export const EURO_SYMBOL = '\u20AC';

export interface FormatMoneyOptions {
  showPlusSign?: boolean;
}

export interface MoneyParts {
  sign: '-' | '+' | '';
  currency: string;
  currencySeparator: string;
  integer: string;
  decimal: string;
  fraction: string;
  amount: string;
}

interface LocaleMoneyFormat {
  integerFormatter: Intl.NumberFormat;
  decimal: string;
  currencySeparator: string;
}

const localeFormatCache = new Map<string, LocaleMoneyFormat>();

function getLocaleFormat(locale: string): LocaleMoneyFormat {
  const cached = localeFormatCache.get(locale);
  if (cached) return cached;

  const integerFormatter = new Intl.NumberFormat(locale, { useGrouping: true });
  const numberParts = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).formatToParts(0);
  const decimal = numberParts.find((part) => part.type === 'decimal')?.value ?? ',';

  const currencyParts = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
  }).formatToParts(0);
  const currencyIndex = currencyParts.findIndex((part) => part.type === 'currency');
  const nextPart = currencyIndex >= 0 ? currencyParts[currencyIndex + 1] : undefined;
  const currencySeparator = nextPart?.type === 'literal' ? nextPart.value : '';

  const entry: LocaleMoneyFormat = { integerFormatter, decimal, currencySeparator };
  localeFormatCache.set(locale, entry);
  return entry;
}

/**
 * Split integer Euro cents into localized parts without floating-point division.
 */
export function formatMoneyParts(
  cents: number,
  locale = 'nl-NL',
  options: FormatMoneyOptions = {},
): MoneyParts {
  const safeCents = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const isNegative = safeCents < 0;
  const absCents = Math.abs(safeCents);

  const whole = Math.floor(absCents / 100);
  const remainder = absCents % 100;

  const { integerFormatter, decimal, currencySeparator } = getLocaleFormat(locale);
  const integer = integerFormatter.format(whole);
  const fraction = String(remainder).padStart(2, '0');
  const sign: MoneyParts['sign'] = isNegative
    ? '-'
    : options.showPlusSign && safeCents > 0
      ? '+'
      : '';

  return {
    sign,
    currency: EURO_SYMBOL,
    currencySeparator,
    integer,
    decimal,
    fraction,
    amount: `${integer}${decimal}${fraction}`,
  };
}

export function formatMoney(
  cents: number,
  locale = 'nl-NL',
  options: FormatMoneyOptions = {},
): string {
  const parts = formatMoneyParts(cents, locale, options);
  return `${parts.sign}${parts.currency}${parts.currencySeparator}${parts.amount}`;
}
