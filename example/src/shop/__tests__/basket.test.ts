import {
  addLine,
  basketTotal,
  EMPTY_BASKET,
  itemCount,
  lineTotal,
  quantityOf,
  refreshProduct,
  removeLine,
  restoreLine,
  setQuantity,
  setWeight,
  type Basket,
  type BasketLine,
} from '../basket';
import { type Product } from '../product';

const milk: Product = {
  id: 'milk',
  name: 'Milk',
  pricing: { kind: 'item', price: 129 },
  barcode: null,
  picture: null,
  photos: 'taught',
};
const apples: Product = {
  ...milk,
  id: 'apples',
  name: 'Apples',
  pricing: { kind: 'weight', price: 249 },
};

const piece = (id: string, productId: string, price: number): BasketLine => ({
  kind: 'item',
  id,
  productId,
  name: productId,
  price,
  quantity: 1,
});
const bag = (id: string, weight: number): BasketLine => ({
  kind: 'weight',
  id,
  productId: 'apples',
  name: 'Apples',
  price: 249,
  unit: 'kg',
  weight,
});
const other: BasketLine = {
  kind: 'typed',
  id: 'o1',
  productId: null,
  name: 'Other item',
  amount: 500,
};

const filled = (...lines: readonly BasketLine[]): Basket => lines.reduce(addLine, EMPTY_BASKET);

describe('pieces', () => {
  const basket = filled(piece('1', 'milk', 129), piece('2', 'bread', 250), piece('3', 'milk', 129));

  it('of one product share a line', () => {
    expect(basket.map(({ id }) => id)).toEqual(['1', '2']);
    expect(quantityOf(basket, 'milk')).toBe(2);
    expect(itemCount(basket)).toBe(3);
    expect(basketTotal(basket)).toBe(508);
  });

  it('lose their line when the quantity reaches zero', () => {
    expect(setQuantity(basket, '1', 0)).toEqual(removeLine(basket, '1'));
  });

  it('come back where they were', () => {
    const [line] = basket;
    expect(line === undefined ? null : restoreLine(removeLine(basket, '1'), line, 0)).toEqual(
      basket,
    );
  });

  it('join the ones added since they were removed', () => {
    const again = addLine(removeLine(basket, '1'), piece('4', 'milk', 129));
    expect(quantityOf(restoreLine(again, piece('1', 'milk', 129), 0), 'milk')).toBe(2);
  });
});

describe('weighings', () => {
  const basket = filled(bag('a1', 350), piece('1', 'milk', 129), bag('a2', 1000));

  it('each keep their own line and count as one item', () => {
    expect(basket.map(({ id }) => id)).toEqual(['a1', '1', 'a2']);
    expect(itemCount(basket)).toBe(3);
    expect(quantityOf(basket, 'apples')).toBe(2);
  });

  it('are added once, even when Add is tapped twice', () => {
    expect(addLine(basket, bag('a2', 1000))).toBe(basket);
  });

  it('are rounded one by one, so the total is what the lines add up to', () => {
    const halves = filled(bag('a1', 350), bag('a2', 350), bag('a3', 350));
    expect(halves.map(lineTotal)).toEqual([87, 87, 87]);
    expect(basketTotal(halves)).toBe(261);
  });

  it('can be weighed again without touching the other bag', () => {
    expect(setWeight(basket, 'a1', 500).map(lineTotal)).toEqual([125, 129, 249]);
  });

  it('come back as they were, next to a new weighing of the same product', () => {
    const removed = addLine(removeLine(basket, 'a1'), bag('a3', 200));
    expect(restoreLine(removed, bag('a1', 350), 0).map(({ id }) => id)).toEqual([
      'a1',
      '1',
      'a2',
      'a3',
    ]);
  });
});

it('adds up every kind of line', () => {
  const basket = filled(bag('a1', 350), other, { ...other, id: 'o2' }, piece('1', 'milk', 129));
  expect(basketTotal(basket)).toBe(87 + 500 + 500 + 129);
  expect(itemCount(basket)).toBe(4);
  expect(itemCount(removeLine(basket, 'o1'))).toBe(3);
});

describe('a corrected product', () => {
  const basket = filled(piece('1', 'milk', 129), bag('a1', 1000), bag('a2', 2000), other);

  it('has its new price on every line', () => {
    const cheaper: Product = {
      ...apples,
      name: 'Red apples',
      pricing: { kind: 'weight', price: 200 },
    };
    const refreshed = refreshProduct(basket, cheaper);
    expect(refreshed.map(lineTotal)).toEqual([129, 200, 400, 500]);
    expect(refreshed.map(({ name }) => name)).toEqual([
      'milk',
      'Red apples',
      'Red apples',
      'Other item',
    ]);
  });

  it('never has a price per piece read as a price per kilogram, or the other way round', () => {
    const byItem: Product = { ...apples, pricing: { kind: 'item', price: 50 } };
    const byWeight: Product = { ...milk, pricing: { kind: 'weight', price: 900 } };
    expect(refreshProduct(basket, byItem).map(lineTotal)).toEqual([129, 249, 498, 500]);
    expect(refreshProduct(basket, byWeight).map(lineTotal)).toEqual([129, 249, 498, 500]);
    expect(refreshProduct(basket, { ...milk, pricing: { kind: 'typed' } })).toEqual(
      filled({ ...piece('1', 'milk', 129), name: 'Milk' }, bag('a1', 1000), bag('a2', 2000), other),
    );
  });
});
