import { type Basket, type BasketLine } from '@/shop';
import { loadBasket as readStoredBasket, storeBasket, storeSale } from '@/storage';

import {
  addToBasket,
  changeQuantity,
  changeWeight,
  emptyBasket,
  loadBasket,
  payCash,
  removeFromBasket,
  undoRemoval,
  useBasketStore,
} from '../basketStore';

let mockSales: number = 0;
jest.mock('@/storage');
jest.mock('expo-crypto', () => ({ randomUUID: (): string => `sale-${++mockSales}` }));

const milk: BasketLine = {
  kind: 'item',
  id: '1',
  productId: 'milk',
  name: 'Milk',
  price: 129,
  quantity: 1,
};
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
  id: 'o',
  productId: null,
  name: 'Other item',
  amount: 50,
};
const lines = [milk, bag('a', 350), bag('b', 1000), other];

const basket = (): Basket => useBasketStore.getState().basket;

beforeEach(() => {
  useBasketStore.setState(useBasketStore.getInitialState());
  lines.forEach(addToBasket);
});

it.each(lines)('puts a removed line back where it was: $kind $id', ({ id }) => {
  removeFromBasket(id);
  expect(basket()).toHaveLength(3);
  undoRemoval();
  expect(basket()).toEqual(lines);
});

it('offers to undo when the last piece is taken off', () => {
  changeQuantity('1', 0);
  expect(basket()).toHaveLength(3);
  undoRemoval();
  expect(basket()).toEqual(lines);
});

it('changes the weight of one bag', () => {
  changeWeight('a', 400);
  expect(basket()).toEqual([milk, bag('a', 400), bag('b', 1000), other]);
});

it('stores every kind of line with the sale, and empties the basket', async () => {
  await payCash(1000);
  expect(storeSale).toHaveBeenCalledWith(
    undefined,
    expect.objectContaining({ lines, total: 129 + 87 + 249 + 50, cashReceived: 1000 }),
  );
  expect(basket()).toEqual([]);
});

it('keeps the basket when the sale cannot be stored', async () => {
  jest.mocked(storeSale).mockRejectedValueOnce(new Error('disk full'));
  await expect(payCash(1000)).rejects.toThrow('disk full');
  expect(basket()).toEqual(lines);
});

describe('a sale that was reported as failed', () => {
  const store = jest.mocked(storeSale);
  const saleIds = (): string[] => store.mock.calls.map(([, { id }]) => id);

  beforeEach(async () => {
    store.mockClear();
    store.mockRejectedValueOnce(new Error('no answer'));
    await expect(payCash(1000)).rejects.toThrow('no answer');
  });

  it('stays the same sale when it is paid later, also with another basket', async () => {
    removeFromBasket('a');
    await payCash(500);
    const [first, second] = saleIds();
    expect(second).toBe(first);
  });

  it.each([
    ['paid', (): Promise<void> => payCash(1000)],
    ['emptied', async (): Promise<void> => emptyBasket()],
    ['taken apart', async (): Promise<void> => lines.forEach(({ id }) => removeFromBasket(id))],
  ])('is not the sale of the next basket, once this one is %s', async (_, finish) => {
    await finish();
    addToBasket(milk);
    await payCash(1000);
    expect(saleIds().at(-1)).not.toBe(saleIds()[0]);
  });
});

it('can be emptied in one go, without an offer to put one line back', () => {
  removeFromBasket('a');
  emptyBasket();
  undoRemoval();
  expect(basket()).toEqual([]);
});

describe('after the app was closed', () => {
  const store = jest.mocked(storeBasket);

  it('starts with the basket as it was, and saves every change, the newest last', async () => {
    jest.mocked(readStoredBasket).mockResolvedValue([milk, other]);
    await loadBasket();
    expect(basket()).toEqual([milk, other]);
    expect(store).not.toHaveBeenCalled();

    const written: number[] = [];
    store.mockImplementation(async (_, saved) => {
      await new Promise((done) => setTimeout(done, written.length === 0 ? 20 : 0));
      written.push(saved.length);
    });
    addToBasket(bag('a', 350));
    await new Promise((done) => setTimeout(done, 5));
    addToBasket(bag('b', 1000));
    removeFromBasket('1');
    await payCash(1000);
    expect(written).toEqual([3, 3, 3]);
    expect(store).toHaveBeenNthCalledWith(1, undefined, [milk, other, bag('a', 350)], {
      currencyCode: 'USD',
      weightUnit: 'kg',
    });
    expect(store).toHaveBeenNthCalledWith(3, undefined, [other, bag('a', 350), bag('b', 1000)], {
      currencyCode: 'USD',
      weightUnit: 'kg',
    });
  });
});
