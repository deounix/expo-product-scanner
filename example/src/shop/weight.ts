import { cached } from './cached';
import { readAmount } from './money';

type WeightUnit = 'kg' | 'lb';

/** Weights are whole thousandths of the shop's unit, the finest step shop scales show. */
const ONE_UNIT: number = 1000;
const HEAVIEST: number = 999_999;

/** Counter scales rarely go higher, so more was probably meant as grams or ounces. */
const USUAL_MOST: Readonly<Record<WeightUnit, number>> = { kg: 15_000, lb: 30_000 };

const SMALLER: Readonly<Record<WeightUnit, Readonly<{ name: string; perUnit: number }>>> = {
  kg: { name: 'g', perUnit: 1000 },
  lb: { name: 'oz', perUnit: 16 },
};

type EnteredWeight =
  | Readonly<{ kind: 'weight'; weight: number }>
  | Readonly<{ kind: 'missing' }>
  | Readonly<{ kind: 'zero' }>
  | Readonly<{ kind: 'unreadable' }>
  | Readonly<{ kind: 'tooHeavy' }>;

const readWeight = (text: string): EnteredWeight => {
  if (text.trim() === '') return { kind: 'missing' };
  const weight = readAmount(text, 3);
  if (weight === null) return { kind: 'unreadable' };
  if (weight === 0) return { kind: 'zero' };
  return weight > HEAVIEST ? { kind: 'tooHeavy' } : { kind: 'weight', weight };
};

const isUnusual = (unit: WeightUnit, weight: number): boolean => weight > USUAL_MOST[unit];

/**
 * The weight if grams or ounces were typed by mistake: 350 kg becomes 0.350 kg. Null when that is no
 * whole number of thousandths.
 */
const meantAsSmaller = (unit: WeightUnit, weight: number): number | null => {
  const meant = weight / SMALLER[unit].perUnit;
  return Number.isInteger(meant) ? meant : null;
};

/** Rounds half up. Exact, as the highest price times HEAVIEST is only about a ninth of 2^53. */
const weightTotal = (pricePerUnit: number, weight: number): number =>
  Math.floor((pricePerUnit * weight + ONE_UNIT / 2) / ONE_UNIT);

type WeightFormat = Readonly<{
  /** "0.350 kg", and "1 kg" for a whole number. */
  full: (weight: number) => string;
  /** The same weight in grams or ounces. */
  small: (weight: number) => string;
  /** The way someone would type it. */
  typed: (weight: number) => string;
}>;

const createWeightFormat = (locale: string, unit: WeightUnit): WeightFormat => {
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: false });
  const thousandths = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
    useGrouping: false,
  });
  const small = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false });
  const { name, perUnit } = SMALLER[unit];

  const typed = (weight: number): string =>
    (weight % ONE_UNIT === 0 ? whole : thousandths).format(weight / ONE_UNIT);
  return {
    full: (weight) => `${typed(weight)} ${unit}`,
    small: (weight) => `${small.format((weight * perUnit) / ONE_UNIT)} ${name}`,
    typed,
  };
};

const formats = new Map<string, WeightFormat>();

const weightFormat = (locale: string, unit: WeightUnit): WeightFormat =>
  cached(formats, `${locale} ${unit}`, () => createWeightFormat(locale, unit));

export {
  isUnusual,
  meantAsSmaller,
  ONE_UNIT,
  readWeight,
  weightFormat,
  weightTotal,
  type EnteredWeight,
  type WeightFormat,
  type WeightUnit,
};
