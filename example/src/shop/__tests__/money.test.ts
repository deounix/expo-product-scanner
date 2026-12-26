import { currencyOrDefault } from '../currency';
import { HIGHEST_PRICE, moneyFormat, readAmount, splitPrice } from '../money';

const dollar = currencyOrDefault('USD');
const yen = currencyOrDefault('JPY');
const kuwaitiDinar = currencyOrDefault('KWD');

describe('formatting', () => {
  it('follows the number of decimals of the currency', () => {
    expect(moneyFormat('en-US', dollar).price(1250)).toBe('$12.50');
    expect(moneyFormat('en-US', yen).price(1250)).toBe('¥1,250');
    expect(moneyFormat('en-US', kuwaitiDinar).typed(1250)).toBe('1.250');
  });

  it('falls back to dollars for a region without a known currency', () => {
    expect(currencyOrDefault(null).code).toBe('USD');
    expect(currencyOrDefault('XXX').code).toBe('USD');
  });

  it('leaves decimals out for currencies that no longer use them', () => {
    expect(currencyOrDefault('IQD').decimals).toBe(0);
  });
});

describe('a price that reads from right to left', () => {
  /** What an isolate holds cannot mix with the text around it. */
  const isolate = (text: string): string => `\u2068${text}\u2069`;

  it('stays in one piece in an English sentence, and so does its sign', () => {
    const { price, parts } = moneyFormat('ar', dollar);
    expect(price(320)).toBe(isolate(`\u200f3.20\u00a0${isolate('US$')}`));
    expect(parts(320)).toMatchObject({ whole: '3', fraction: '20', after: 'US$' });
    expect(moneyFormat('fa-IR', dollar).price(320)).toBe(isolate('\u200e$۳٫۲۰'));
  });

  it('leaves other languages alone', () => {
    expect(moneyFormat('de-DE', currencyOrDefault('EUR')).price(320)).toBe('3,20\u00a0€');
  });
});

describe('splitting a price for the tag', () => {
  it('handles a currency before the number', () => {
    expect(splitPrice('$1,234.50', 2)).toEqual({
      before: '$',
      whole: '1,234',
      fraction: '50',
      after: '',
    });
  });

  it('handles a currency after the number', () => {
    expect(splitPrice('1.234,50\u00a0€', 2)).toEqual({
      before: '',
      whole: '1.234',
      fraction: '50',
      after: '€',
    });
  });

  it('handles currencies without decimals', () => {
    expect(splitPrice('¥1,250', 0)).toEqual({
      before: '¥',
      whole: '1,250',
      fraction: '',
      after: '',
    });
  });

  it.each([
    ['ar-EG', 'EGP', '\u062c.\u0645.'],
    ['ar-JO', 'JOD', '\u062f.\u0623.'],
    ['he-IL', 'ILS', '\u20aa'],
  ])('finds the sign in %s behind an invisible mark', (locale, code, symbol) => {
    const money = moneyFormat(locale, currencyOrDefault(code));
    const { before, after } = money.parts(1250);
    expect(before).toBe('');
    expect(after).toContain(symbol);
  });

  it('handles Arabic digits', () => {
    expect(splitPrice('١٢٫٥٠٠ د.ك', 3)).toMatchObject({
      whole: '١٢',
      fraction: '٥٠٠',
    });
  });
});

describe('typing an amount', () => {
  it('reads whole numbers and decimals as written', () => {
    expect(readAmount('5', 2)).toBe(500);
    expect(readAmount('1.5', 2)).toBe(150);
    expect(readAmount('12.50', 2)).toBe(1250);
    expect(readAmount('.99', 2)).toBe(99);
    expect(readAmount('1.250', 3)).toBe(1250);
    expect(readAmount('0', 2)).toBe(0);
  });

  it('accepts an amount that is still being typed', () => {
    expect(readAmount('1.', 2)).toBe(100);
  });

  it('takes a comma for a dot', () => {
    expect(readAmount('1,50', 2)).toBe(150);
  });

  it('reads thousands in currencies without decimals', () => {
    expect(readAmount('23950', 0)).toBe(23950);
    expect(readAmount('23,950', 0)).toBe(23950);
    expect(readAmount('1.250.000', 0)).toBe(1250000);
  });

  it('reads the digits of other scripts', () => {
    expect(readAmount('١٢٫٥٠', 2)).toBe(1250);
    expect(readAmount('۱۲', 2)).toBe(1200);
  });

  it('refuses what it would have to guess at', () => {
    for (const text of ['', '.', '1.505', '1.2.3', '1,250.00', '-5', '5 $']) {
      expect(readAmount(text, 2)).toBeNull();
    }
    expect(readAmount('12.5', 0)).toBeNull();
    expect(readAmount('10000000000000', 2)).toBeNull();
  });

  it('reads the cash for a basket that costs more than any one product', () => {
    const rial = moneyFormat('en-US', currencyOrDefault('IRR'));
    for (const total of [HIGHEST_PRICE + 1, 1_250_000_000, HIGHEST_PRICE * 9999]) {
      expect(rial.read(rial.typed(total))).toBe(total);
    }
  });

  it('is not put off by an Arabic comma or invisible marks', () => {
    expect(readAmount('\u200f\u0661\u066b\u0662\u0669', 2)).toBe(129);
    expect(readAmount('\u0661\u060c\u0665', 2)).toBe(150);
  });

  it('reads back what it writes', () => {
    for (const locale of ['en-US', 'de-DE', 'ar-EG', 'fa-IR']) {
      const money = moneyFormat(locale, dollar);
      expect(money.read(money.typed(123450))).toBe(123450);
    }
  });
});
