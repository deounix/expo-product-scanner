import { isUnusual, meantAsSmaller, readWeight, weightFormat, weightTotal } from '../weight';

describe('typing a weight', () => {
  it('reads thousandths, with a dot, a comma or other digits', () => {
    for (const text of ['0.35', '0,350', '.350', '٠٫٣٥', ' 0.35 ']) {
      expect(readWeight(text)).toEqual({ kind: 'weight', weight: 350 });
    }
    expect(readWeight('1')).toEqual({ kind: 'weight', weight: 1000 });
    expect(readWeight('1,250')).toEqual({ kind: 'weight', weight: 1250 });
    expect(readWeight('999.999')).toEqual({ kind: 'weight', weight: 999_999 });
  });

  it('says what is wrong', () => {
    expect(readWeight('')).toEqual({ kind: 'missing' });
    expect(readWeight('0.000')).toEqual({ kind: 'zero' });
    for (const text of ['.', '1.2.3', '0.3505', '-1', '1 kg']) {
      expect(readWeight(text)).toEqual({ kind: 'unreadable' });
    }
    expect(readWeight('1500')).toEqual({ kind: 'tooHeavy' });
  });

  it('knows a weight that was probably meant as grams', () => {
    expect(isUnusual('kg', 350_000)).toBe(true);
    expect(isUnusual('kg', 15_000)).toBe(false);
    expect(isUnusual('lb', 30_000)).toBe(false);
    expect(isUnusual('lb', 30_001)).toBe(true);
    expect(meantAsSmaller('kg', 350_000)).toBe(350);
    expect(meantAsSmaller('lb', 350_000)).toBe(21_875);
    expect(meantAsSmaller('kg', 31_500)).toBeNull();
  });
});

describe('writing a weight', () => {
  it('has the unit, and the smaller unit', () => {
    const kilograms = weightFormat('en-US', 'kg');
    expect(kilograms.full(350)).toBe('0.350 kg');
    expect(kilograms.small(350)).toBe('350 g');
    expect(kilograms.full(1000)).toBe('1 kg');
    expect(kilograms.small(12_500)).toBe('12500 g');

    const pounds = weightFormat('en-US', 'lb');
    expect(pounds.full(1000)).toBe('1 lb');
    expect(pounds.small(1000)).toBe('16 oz');
    expect(pounds.small(350)).toBe('5.6 oz');
  });

  it('can be read back in every language', () => {
    for (const locale of ['en-US', 'de-DE', 'ar-EG', 'fa-IR']) {
      expect(readWeight(weightFormat(locale, 'kg').typed(1250))).toEqual({
        kind: 'weight',
        weight: 1250,
      });
    }
  });
});

describe('the price of a weight', () => {
  it('rounds half up', () => {
    expect(weightTotal(249, 350)).toBe(87);
    expect(weightTotal(100, 125)).toBe(13);
    expect(weightTotal(100, 124)).toBe(12);
    expect(weightTotal(249, 1000)).toBe(249);
    expect(weightTotal(129, 1)).toBe(0);
  });

  it('is exact up to the highest price and the heaviest weight', () => {
    const exact = (price: number, weight: number): number =>
      Number((BigInt(price) * BigInt(weight) + 500n) / 1000n);
    for (const price of [1, 7, 249, 99_999, 333_333_333, 999_999_998, 999_999_999]) {
      for (const weight of [1, 499, 500, 501, 1000, 12_345, 500_500, 999_998, 999_999]) {
        expect(price * weight + 500).toBeLessThan(Number.MAX_SAFE_INTEGER);
        expect(weightTotal(price, weight)).toBe(exact(price, weight));
      }
    }
  });
});
