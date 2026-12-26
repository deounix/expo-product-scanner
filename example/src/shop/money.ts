import { cached } from './cached';
import { type Currency } from './currency';
import { isDigit, isolated, withoutDirectionMarks, withPlainDigits } from './digits';

type PriceParts = Readonly<{
  before: string;
  whole: string;
  fraction: string;
  after: string;
}>;

/** All amounts are integers in the currency's smallest unit. */
type MoneyFormat = Readonly<{
  /** With the currency, for reading. */
  price: (minor: number) => string;
  /** The way someone would type it: no currency, no grouping. */
  typed: (minor: number) => string;
  /** What someone typed, or null while it is not an amount. */
  read: (text: string) => number | null;
  parts: (minor: number) => PriceParts;
}>;

const HIGHEST_PRICE: number = 999_999_999;
/** Far above any price, because a whole basket has to be paid too. Still exact in every sum. */
const MAX_MINOR: number = 999_999_999_999_999;
const GROUPED: RegExp = /^\d{1,3}(?:\.\d{3})+$/;

/** Takes a dot or a comma, whatever the phone's language, because number pads offer either. */
const readAmount = (text: string, decimals: Currency['decimals']): number | null => {
  const plain = withPlainDigits(withoutDirectionMarks(text).trim()).replace(
    /[,\u060c\u066b]/g,
    '.',
  );
  // Without decimals a separator can only group thousands.
  const ungrouped = decimals === 0 && GROUPED.test(plain) ? plain.replaceAll('.', '') : plain;
  const [, whole = '', fraction = ''] = /^(\d*)\.?(\d*)$/.exec(ungrouped) ?? [];
  if (whole + fraction === '' || fraction.length > decimals) return null;

  const minor = Number(whole + fraction.padEnd(decimals, '0'));
  return minor > MAX_MINOR ? null : minor;
};

/** Empty if there is nothing to see. */
const sign = (text: string): string =>
  withoutDirectionMarks(text).trim() === '' ? '' : text.trim();

// Hermes on iOS has no NumberFormat.formatToParts.
const splitPrice = (text: string, decimals: Currency['decimals']): PriceParts => {
  const digits = Array.from(text, isDigit);
  const start = digits.indexOf(true);
  if (start === -1) return { before: '', whole: text, fraction: '', after: '' };

  const end = digits.lastIndexOf(true) + 1;
  const fractionStart = end - decimals;
  return {
    before: sign(text.slice(0, start)),
    whole: text.slice(start, decimals === 0 ? end : fractionStart - 1),
    fraction: text.slice(fractionStart, end),
    after: sign(text.slice(end)),
  };
};

/**
 * Arabic and Hebrew prices read from right to left. Inside an English sentence the number and its
 * currency would drift apart, and US$ at the end of one would turn into $US.
 */
const inOnePiece = (price: string, decimals: Currency['decimals']): string => {
  if (withoutDirectionMarks(price) === price) return price;
  const { after } = splitPrice(price, decimals);
  return isolated(after === '' ? price : price.replace(after, () => isolated(after)));
};

const createMoneyFormat = (locale: string, { code, decimals }: Currency): MoneyFormat => {
  const digits = {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  };
  const withCurrency = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    ...digits,
  });
  const plain = new Intl.NumberFormat(locale, {
    ...digits,
    useGrouping: false,
  });
  const unit = 10 ** decimals;

  const formatted = (minor: number): string => withCurrency.format(minor / unit);
  return {
    price: (minor) => inOnePiece(formatted(minor), decimals),
    typed: (minor) => plain.format(minor / unit),
    read: (text) => readAmount(text, decimals),
    parts: (minor) => splitPrice(formatted(minor), decimals),
  };
};

const formats = new Map<string, MoneyFormat>();

const moneyFormat = (locale: string, currency: Currency): MoneyFormat =>
  cached(formats, `${locale} ${currency.code}`, () => createMoneyFormat(locale, currency));

export { HIGHEST_PRICE, moneyFormat, readAmount, splitPrice, type MoneyFormat, type PriceParts };
