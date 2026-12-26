import { type Basket } from '../basket';
import { countCash, likelyCash, sellForCash } from '../sale';

it('counts change and what is missing', () => {
  expect(countCash(1234, 2000)).toEqual({ kind: 'enough', change: 766 });
  expect(countCash(1234, 1234)).toEqual({ kind: 'enough', change: 0 });
  expect(countCash(1234, 1000)).toEqual({ kind: 'short', missing: 234 });
});

it.each([
  [1234, [1500, 2000, 5000]],
  [320, [400, 500, 1000]],
  [2000, [5000, 10000, 20000]],
  [1, [2, 5, 10]],
])('suggests round amounts above %i', (total, expected) => {
  expect(likelyCash(total)).toEqual(expected);
});

it('suggests nothing for an empty basket', () => {
  expect(likelyCash(0)).toEqual([]);
});

it('keeps the basket lines and works out the total', () => {
  const soldAt = new Date('2026-01-02T03:04:05Z');
  const lines: Basket = [
    { kind: 'item', id: '1', productId: 'milk', name: 'Milk', price: 129, quantity: 2 },
    {
      kind: 'weight',
      id: '2',
      productId: 'figs',
      name: 'Figs',
      price: 800,
      unit: 'kg',
      weight: 125,
    },
    { kind: 'typed', id: '3', productId: null, name: 'Other item', amount: 50 },
  ];
  expect(sellForCash(lines, { id: 's1', soldAt, currencyCode: 'EUR', cashReceived: 500 })).toEqual({
    id: 's1',
    soldAt,
    currencyCode: 'EUR',
    cashReceived: 500,
    lines,
    total: 408,
  });
});
