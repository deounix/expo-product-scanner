import { type Candidate } from 'expo-product-scanner';

import { catalogueOf, type Basket, type Product } from '@/shop';

import { type Looks } from '../looks';
import { nextShown, shownAfterAdding, shownBehind, type Shown } from '../shown';

type Sure = Extract<Looks, { kind: 'sure' }>;

const cola: Product = {
  id: 'cola',
  name: 'Cola',
  pricing: { kind: 'item', price: 150 },
  barcode: '4006381333931',
  picture: null,
  photos: 'taught',
};
const catalogue = catalogueOf([
  cola,
  { ...cola, id: 'zero', name: 'Cola Zero', barcode: null },
  { ...cola, id: 'milk', name: 'Milk', barcode: null },
]);

const nothing: Shown = { kind: 'nothing' };
const colaCard: Shown = { kind: 'product', id: 'cola', reason: 'seen' };
const certainCola: Shown = { kind: 'product', id: 'cola', reason: 'certain' };
const newBarcode: Shown = { kind: 'newBarcode', code: '73513537' };

const candidates = (ids: readonly string[]): readonly Candidate[] =>
  ids.map((productId) => ({ productId, score: 0.9 }));
const looksLike = (...ids: readonly string[]): Sure => ({
  kind: 'sure',
  products: candidates(ids).map((candidate) => ({ ...candidate, count: 1 })),
  doubtful: [],
});
const besides = (ids: readonly string[], ...doubtful: readonly (readonly string[])[]): Sure => ({
  ...looksLike(...ids),
  doubtful: doubtful.map(candidates),
});
const empty: Looks = { kind: 'empty', hint: null };
const unknown: Looks = { kind: 'unknown', hint: null };
const between = (...ids: readonly string[]): Looks => ({
  kind: 'unsure',
  choices: candidates(ids),
});
const maybe = (...ids: readonly string[]): Looks => ({
  kind: 'guess',
  choices: candidates(ids),
});

it('shows the product a barcode belongs to', () => {
  const sighting = { kind: 'barcode', code: '4006381333931' } as const;
  expect(nextShown(nothing, sighting, catalogue, [])).toEqual(certainCola);
  expect(nextShown(colaCard, sighting, catalogue, [])).toEqual(certainCola);
});

it('offers to add a barcode nobody knows', () => {
  expect(nextShown(colaCard, { kind: 'barcode', code: '73513537' }, catalogue, [])).toEqual(
    newBarcode,
  );
});

it('does not guess by looks once a barcode is unknown', () => {
  expect(nextShown(newBarcode, looksLike('cola'), catalogue, [])).toEqual(newBarcode);
});

it('moves on to another product', () => {
  expect(nextShown(colaCard, looksLike('zero'), catalogue, [])).toEqual({
    kind: 'product',
    id: 'zero',
    reason: 'seen',
  });
});

it('keeps a scanned or picked product on offer next to what is seen, until another barcode comes', () => {
  const offered: Shown = { kind: 'choices', ids: ['cola', 'zero'], named: 'cola' };
  expect(nextShown(certainCola, looksLike('zero'), catalogue, [])).toEqual(offered);
  expect(nextShown(offered, looksLike('zero'), catalogue, [])).toBe(offered);
  expect(nextShown(offered, looksLike('cola'), catalogue, [])).toBe(offered);
  expect(nextShown(offered, { kind: 'barcode', code: '73513537' }, catalogue, [])).toEqual(
    newBarcode,
  );
  expect(nextShown(certainCola, between('zero', 'cola'), catalogue, [])).toBe(certainCola);
  expect(nextShown(certainCola, { kind: 'unknown', hint: null }, catalogue, [])).toBe(certainCola);
  expect(nextShown(certainCola, { kind: 'barcode', code: '73513537' }, catalogue, [])).toEqual(
    newBarcode,
  );
});

it('keeps the card when the product leaves the view', () => {
  expect(nextShown(colaCard, empty, catalogue, [])).toEqual(colaCard);
});

it('takes the card away when something unknown is held up instead', () => {
  const stranger: Shown = { kind: 'stranger' };
  expect(nextShown(colaCard, unknown, catalogue, [])).toEqual(stranger);
  expect(nextShown({ kind: 'choices', ids: ['cola', 'zero'] }, unknown, catalogue, [])).toEqual(
    stranger,
  );
  const waiting: Shown = { kind: 'product', id: 'cola', reason: 'waiting' };
  const offered: Shown = { kind: 'choices', ids: ['cola', 'zero'], named: 'cola' };
  for (const kept of [waiting, offered]) {
    expect(nextShown(kept, unknown, catalogue, [])).toBe(kept);
  }
});

it('asks for a product instead of calling an empty counter unknown', () => {
  expect(nextShown(nothing, empty, catalogue, [])).toEqual(nothing);
  expect(nextShown({ kind: 'stranger' }, empty, catalogue, [])).toEqual(nothing);
  expect(nextShown(nothing, unknown, catalogue, [])).toEqual({ kind: 'stranger' });
});

it('takes the next pack for another one once the added one has left', () => {
  const added: Shown = { kind: 'added', id: 'cola', name: 'Cola' };
  const left = nextShown(added, empty, catalogue, []);
  expect(left).toEqual({ ...added, left: true });
  expect(nextShown(left, empty, catalogue, [])).toBe(left);
  expect(nextShown(left, looksLike('cola'), catalogue, [])).toEqual(colaCard);
  expect(nextShown(left, unknown, catalogue, [])).toEqual({ kind: 'stranger' });
  expect(nextShown(added, unknown, catalogue, [])).toBe(added);
});

it('takes the card away once an added product leaves the view', () => {
  const added: Shown = { kind: 'added', id: 'cola', name: 'Cola' };
  const again = nextShown(added, looksLike('cola'), catalogue, []);
  expect(again).toEqual({ kind: 'product', id: 'cola', reason: 'seenAgain' });
  expect(nextShown(again, empty, catalogue, [])).toEqual({ ...added, left: true });
  expect(nextShown(again, between('zero', 'cola'), catalogue, [])).toEqual({
    kind: 'choices',
    ids: ['zero', 'cola'],
  });
});

it('keeps a product only while it leads the doubtful ones', () => {
  expect(nextShown(colaCard, between('cola', 'zero'), catalogue, [])).toEqual(colaCard);
  expect(nextShown(colaCard, between('zero', 'cola'), catalogue, [])).toEqual({
    kind: 'choices',
    ids: ['zero', 'cola'],
  });
});

it('leaves out deleted products', () => {
  expect(nextShown(nothing, between('zero', 'gone'), catalogue, [])).toEqual({
    kind: 'choices',
    ids: ['zero'],
  });
  expect(nextShown(nothing, between('gone'), catalogue, [])).toEqual({ kind: 'stranger' });
  expect(nextShown(nothing, looksLike('gone'), catalogue, [])).toEqual({ kind: 'stranger' });
});

it('offers the choice again after adding, as the next product may be the lookalike', () => {
  const added: Shown = { kind: 'added', id: 'cola', name: 'Cola' };
  expect(nextShown(added, between('cola', 'zero'), catalogue, [])).toEqual({
    kind: 'choices',
    ids: ['cola', 'zero'],
  });
});

it('shows what was seen behind a dismissed card, but not the dismissed product', () => {
  expect(shownBehind(newBarcode, looksLike('cola'), catalogue, [])).toEqual(colaCard);
  expect(shownBehind(certainCola, looksLike('cola'), catalogue, [])).toEqual(nothing);
  expect(shownBehind(certainCola, between('cola', 'zero'), catalogue, [])).toEqual({
    kind: 'choices',
    ids: ['zero'],
  });
  expect(shownBehind(newBarcode, { kind: 'unknown', hint: null }, catalogue, [])).toEqual(nothing);
});

describe('with several products in view', () => {
  const both: Shown = { kind: 'several', ids: ['cola', 'milk'], added: [] };
  const colaAdded = shownAfterAdding(both, { id: '1', productId: 'cola', name: 'Cola' });

  it('lists them, in the order they were first seen', () => {
    expect(nextShown(nothing, looksLike('cola', 'milk'), catalogue, [])).toEqual(both);
    expect(nextShown(both, looksLike('milk', 'cola'), catalogue, [])).toBe(both);
    expect(nextShown(both, looksLike('zero', 'milk', 'cola'), catalogue, [])).toEqual({
      kind: 'several',
      ids: ['cola', 'milk', 'zero'],
      added: [],
    });
  });

  it('keeps the list after adding one of them', () => {
    expect(colaAdded).toEqual({ ...both, added: ['cola'] });
    const added: Shown = { kind: 'added', id: 'cola', name: 'Cola' };
    expect(nextShown(added, looksLike('cola', 'milk'), catalogue, [])).toEqual(colaAdded);
  });

  it('keeps the list when something else is added', () => {
    expect(shownAfterAdding(both, { id: '1', productId: null, name: 'Other item' })).toBe(both);
  });

  it('keeps what was not added when everything leaves the view', () => {
    expect(nextShown(both, empty, catalogue, [])).toBe(both);
    expect(nextShown(colaAdded, empty, catalogue, [])).toEqual({
      kind: 'product',
      id: 'milk',
      reason: 'waiting',
    });
    const allAdded: Shown = { ...both, added: ['cola', 'milk'] };
    expect(nextShown(allAdded, empty, catalogue, [])).toEqual({
      kind: 'added',
      id: 'milk',
      name: 'Milk',
      left: true,
    });
  });

  it('shows the last one left as a card', () => {
    expect(nextShown(colaAdded, looksLike('milk'), catalogue, [])).toEqual({
      kind: 'product',
      id: 'milk',
      reason: 'waiting',
    });
    const allAdded: Shown = { ...both, added: ['cola', 'milk'] };
    expect(nextShown(allAdded, looksLike('cola'), catalogue, [])).toEqual({
      kind: 'product',
      id: 'cola',
      reason: 'seenAgain',
    });
  });

  it('lists a scanned product with the others', () => {
    expect(nextShown(certainCola, looksLike('milk', 'cola'), catalogue, [])).toEqual(both);
  });

  it('shows none of them again once they are turned down', () => {
    expect(shownBehind(both, looksLike('milk'), catalogue, [])).toEqual(nothing);
    expect(shownBehind(both, looksLike('zero'), catalogue, [])).toEqual({
      kind: 'product',
      id: 'zero',
      reason: 'seen',
    });
  });
});

describe('with a doubtful thing beside a sure one', () => {
  const beside = [['cola', 'zero']];
  const milkCard: Shown = { kind: 'product', id: 'milk', reason: 'seen' };
  const withCola = nextShown(milkCard, besides(['milk'], ['cola', 'zero']), catalogue, []);
  const add = (card: Shown, id: string): Shown =>
    shownAfterAdding(card, { id: 'line', productId: id, name: id });

  it('offers what it could be until it is gone', () => {
    expect(withCola).toEqual({ ...milkCard, beside });
    expect(nextShown(withCola, besides(['milk'], ['cola', 'zero']), catalogue, [])).toBe(withCola);
    expect(nextShown(withCola, looksLike('milk'), catalogue, [])).toEqual(milkCard);
  });

  it('keeps it on offer after the sure one was added', () => {
    const added = add(withCola, 'milk');
    expect(added).toEqual({ kind: 'several', ids: ['milk'], added: ['milk'], beside });
    expect(nextShown(added, looksLike('milk'), catalogue, [])).toEqual({
      ...milkCard,
      reason: 'seenAgain',
    });
  });

  it('lists the sure one with the choice that was added', () => {
    const list = { kind: 'several', ids: ['milk', 'zero'], added: ['zero'] };
    expect(add(withCola, 'zero')).toEqual(list);
    expect(nextShown(add(withCola, 'zero'), empty, catalogue, [])).toEqual({
      ...milkCard,
      reason: 'waiting',
    });
  });

  it('leaves out products that are gone or listed already', () => {
    const looks = besides(['milk'], ['milk', 'gone'], ['cola']);
    expect(nextShown(milkCard, looks, catalogue, [])).toEqual({ ...milkCard, beside: [['cola']] });
  });
});

it('keeps a sold product on offer when more of it are in view than in the basket', () => {
  const sold: Basket = [
    { kind: 'item', id: 'line', productId: 'cola', name: 'Cola', price: 150, quantity: 1 },
  ];
  const one = looksLike('milk', 'cola');
  const two = { ...one, products: one.products.map((seen) => ({ ...seen, count: 2 })) };
  expect(nextShown(nothing, one, catalogue, sold)).toMatchObject({ added: ['cola'] });
  expect(nextShown(nothing, two, catalogue, sold)).toMatchObject({ added: [] });
});

describe('a guess', () => {
  const see = (card: Shown, ...ids: readonly string[]): Shown =>
    nextShown(card, maybe(...ids), catalogue, []);
  const added: Shown = { kind: 'added', id: 'cola', name: 'Cola', line: 'line' };

  it('is asked about, and takes the place of a card for something else', () => {
    const question: Shown = { kind: 'choices', ids: ['milk'] };
    expect(see(nothing, 'milk')).toEqual(question);
    expect(see({ kind: 'stranger' }, 'milk')).toEqual(question);
    expect(see(colaCard, 'milk')).toEqual(question);
    expect(see(colaCard, 'gone')).toEqual({ kind: 'stranger' });
  });

  it('does not undo what is already known', () => {
    const waiting: Shown = { kind: 'several', ids: ['cola', 'milk'], added: ['cola'] };
    for (const card of [colaCard, certainCola, added, waiting, newBarcode]) {
      expect(see(card, 'cola')).toBe(card);
    }
    for (const card of [certainCola, waiting, newBarcode]) expect(see(card, 'zero')).toBe(card);
  });

  it('may be the next pack once the one that was sold has left', () => {
    expect(see({ ...added, left: true }, 'cola')).toEqual({ kind: 'choices', ids: ['cola'] });
  });
});
