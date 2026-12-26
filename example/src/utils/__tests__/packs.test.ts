import { catalogueOf, type Basket, type ItemProduct, type Product } from '@/shop';

import { type Looks } from '../looks';
import {
  addableOn,
  canAddTogether,
  choosePieces,
  piecesOf,
  piecesRead,
  scanPacks,
  seePacks,
  sellPacks,
  together,
  withPacks,
  type AllPacks,
  type Packs,
} from '../packs';
import { type Shown } from '../shown';

const kent: ItemProduct = {
  id: 'kent',
  name: 'Kent Silver',
  pricing: { kind: 'item', price: 250 },
  barcode: null,
  picture: null,
  photos: 'taught',
};
const cola: ItemProduct = {
  ...kent,
  id: 'cola',
  name: 'Cola',
  pricing: { kind: 'item', price: 99 },
};
const tomatoes: Product = { ...kent, id: 'tomatoes', pricing: { kind: 'weight', price: 249 } };
const rope: Product = { ...kent, id: 'rope', pricing: { kind: 'typed' } };
const catalogue = catalogueOf([kent, cola, tomatoes, rope]);

const NONE: AllPacks = new Map<string, Packs>();
const EMPTY: Looks = { kind: 'empty', hint: null };
const BLURRED: Looks = { kind: 'unknown', hint: null };
const card: Shown = { kind: 'product', id: 'kent', reason: 'seen' };
const list: Shown = { kind: 'several', ids: ['kent', 'cola'], added: [] };

const sure = (id: string, count: number): Looks => ({
  kind: 'sure',
  products: [{ productId: id, score: 0.9, count }],
  doubtful: [],
});
const soldKents = (quantity: number): Basket => [
  { kind: 'item', id: 'line', productId: 'kent', name: 'Kent Silver', price: 250, quantity },
];

interface Moment {
  readonly shown?: Shown;
  readonly basket?: Basket;
  readonly settled?: boolean;
}

const look = (packs: AllPacks, looks: Looks, at: number, moment: Moment = {}): AllPacks =>
  seePacks(packs, looks, {
    at,
    card: moment.shown ?? card,
    catalogue,
    basket: moment.basket ?? [],
    settled: moment.settled ?? false,
  });
const kents = (packs: AllPacks): number => piecesOf(packs.get('kent'));
const isAdded = (packs: AllPacks): boolean => withPacks(card, packs) !== card;

const two = look(NONE, sure('kent', 2), 0);
const twoSold = sellPacks(two, 'kent', 2);

describe('the number on a card', () => {
  it('follows the camera up at once, and down once the view has settled', () => {
    expect(kents(two)).toBe(2);
    expect(kents(look(two, sure('kent', 3), 1000))).toBe(3);
    const covered = look(two, sure('kent', 1), 1000);
    expect(kents(covered)).toBe(2);
    expect(kents(look(covered, sure('kent', 1), 1400, { settled: true }))).toBe(1);
  });

  it('stays when everything leaves, and when the picture is blurred', () => {
    expect(kents(look(two, EMPTY, 1000))).toBe(2);
    expect(look(two, BLURRED, 1000)).toBe(two);
  });

  it('starts from what is there when the product comes back', () => {
    const gone = look(two, EMPTY, 1000);
    expect(kents(look(gone, sure('kent', 1), 9000))).toBe(1);
  });

  it('stays as it was set by hand, until the product has been away', () => {
    const five = choosePieces(two, 'kent', 5);
    expect(kents(look(five, sure('kent', 3), 1000))).toBe(5);
    const gone = look(five, EMPTY, 1000);
    expect(kents(gone)).toBe(5);
    expect(kents(look(gone, sure('kent', 2), 2000))).toBe(5);
    expect(kents(look(gone, sure('kent', 2), 9000))).toBe(2);
  });

  it('follows the camera again after they were added', () => {
    const sold = sellPacks(choosePieces(two, 'kent', 3), 'kent', 3);
    expect(kents(look(sold, sure('kent', 5), 1000))).toBe(2);
  });

  it('is left alone by the count of something weighed', () => {
    expect(look(NONE, sure('tomatoes', 2), 0).size).toBe(0);
  });
});

describe('packs in the basket', () => {
  it('are not offered again, but one put beside them is', () => {
    expect(isAdded(twoSold)).toBe(true);
    expect(isAdded(look(twoSold, sure('kent', 2), 1000))).toBe(true);
    const third = look(twoSold, sure('kent', 3), 1000);
    expect(isAdded(third)).toBe(false);
    expect(kents(third)).toBe(1);
  });

  it('are still the same when a hand covered them all', () => {
    const covered = look(twoSold, EMPTY, 1000);
    expect(isAdded(look(covered, sure('kent', 2), 1800))).toBe(true);
    expect(isAdded(look(covered, sure('kent', 1), 1800))).toBe(true);
    expect(kents(look(covered, sure('kent', 3), 1800))).toBe(1);
  });

  it('are others after a while, or when a single one was swapped', () => {
    const gone = look(twoSold, EMPTY, 1000);
    expect(kents(look(gone, sure('kent', 2), 9000))).toBe(2);
    const oneSold = look(sellPacks(look(NONE, sure('kent', 1), 0), 'kent', 1), EMPTY, 1000);
    expect(isAdded(look(oneSold, sure('kent', 1), 1800))).toBe(false);
  });

  it('count for a list they come back to', () => {
    const shown = { ...list, added: ['kent'] };
    const back = look(NONE, sure('kent', 2), 0, { shown, basket: soldKents(2) });
    expect(withPacks(shown, back)).toBe(shown);
    const more = look(NONE, sure('kent', 3), 0, { shown: list, basket: soldKents(2) });
    expect(kents(more)).toBe(1);
  });

  it('are all dealt with once the cashier took fewer of them', () => {
    const sold = sellPacks(choosePieces(two, 'kent', 1), 'kent', 1);
    expect(isAdded(look(sold, sure('kent', 2), 1000))).toBe(true);
    expect(kents(look(sold, sure('kent', 3), 1000))).toBe(1);
  });

  it('are not offered twice by their barcode', () => {
    expect(scanPacks(twoSold, 'kent', 1000)).toBe(twoSold);
    expect(kents(scanPacks(two, 'kent', 1000))).toBe(2);
    const gone = look(twoSold, EMPTY, 1000);
    expect(isAdded(scanPacks(gone, 'kent', 9000))).toBe(false);
  });

  it('swap places with new ones on a list', () => {
    const shown: Shown = { ...list, added: ['kent'] };
    expect(withPacks(shown, look(twoSold, sure('kent', 3), 1000))).toEqual(list);
    expect(withPacks(list, twoSold)).toEqual(shown);
  });
});

it('takes a tap for the number there was time to read', () => {
  const three = look(two, sure('kent', 3), 1000);
  expect(piecesRead(three.get('kent'), 1299)).toBe(2);
  expect(piecesRead(three.get('kent'), 1300)).toBe(3);
  const four = look(three, sure('kent', 4), 1200);
  expect(piecesRead(four.get('kent'), 1350)).toBe(2);
  expect(piecesRead(choosePieces(four, 'kent', 7).get('kent'), 1350)).toBe(7);
});

describe('the button for all of them', () => {
  const shown: Shown = { kind: 'several', ids: ['kent', 'cola', 'tomatoes', 'rope'], added: [] };

  it('leaves out weights, typed prices, doubts and what is in the basket', () => {
    expect(addableOn(shown, catalogue)).toEqual([kent, cola]);
    expect(addableOn({ ...shown, added: ['kent'] }, catalogue)).toEqual([cola]);
    expect(addableOn({ ...card, beside: [['cola']] }, catalogue)).toEqual([kent]);
    expect(addableOn({ kind: 'choices', ids: ['kent', 'cola'] }, catalogue)).toEqual([]);
  });

  it('counts pieces and money exactly', () => {
    const packs = look(two, sure('cola', 3), 0);
    expect(together([kent, cola], packs, [])).toEqual({ products: 2, pieces: 5, total: 797 });
  });

  it('puts no more in than the basket takes', () => {
    expect(together([kent], two, soldKents(9998))).toEqual({ products: 1, pieces: 1, total: 250 });
    expect(together([kent], two, soldKents(9999))).toMatchObject({ pieces: 0, total: 0 });
  });

  it('is there for two or more', () => {
    expect(canAddTogether([kent, tomatoes])).toBe(false);
    expect(canAddTogether([kent, cola])).toBe(true);
  });
});
