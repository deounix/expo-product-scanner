import { currencyOrDefault, losesDigits, priceIn } from '../currency';

const dollar = currencyOrDefault('USD');
const euro = currencyOrDefault('EUR');
const dinar = currencyOrDefault('KWD');
const yen = currencyOrDefault('JPY');

it('keeps the number on the price tag', () => {
  expect(priceIn(euro, 129, dollar)).toBe(129);
  expect(priceIn(dinar, 129, dollar)).toBe(1290);
  expect(priceIn(dollar, 250, yen)).toBe(25_000);
});

it('rounds when the new currency has fewer decimals, but never to free', () => {
  expect(priceIn(yen, 129, dollar)).toBe(1);
  expect(priceIn(yen, 150, dollar)).toBe(2);
  expect(priceIn(yen, 40, dollar)).toBe(1);
  expect(priceIn(yen, 0, dollar)).toBe(0);
});

it('knows which prices a change cannot keep', () => {
  expect(losesDigits(yen, 200, dollar)).toBe(false);
  expect(losesDigits(yen, 129, dollar)).toBe(true);
  expect(losesDigits(dinar, 129, dollar)).toBe(false);
});
