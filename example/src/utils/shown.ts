import { type Candidate, type Sighting } from 'expo-product-scanner';

import { quantityOf, withoutProduct, type Basket, type BasketLine, type Catalogue } from '@/shop';

import { countIn, type Looks } from './looks';

type Reason =
  | 'seen'
  /** Still in view after it was added. */
  | 'seenAgain'
  /** The last one of a list that was not added. */
  | 'waiting'
  /** Named by its barcode or by the cashier. */
  | 'certain';

/** Things the camera is not sure about, each with the products it could be. */
type Doubtful = readonly (readonly string[])[];

type Shown =
  | Readonly<{ kind: 'nothing' }>
  /**
   * `id` is null for an amount that belongs to no product, and `fromLabel` says it was typed for a
   * barcode nobody knows. `line` is missing when the card came back without another sale. Once it has
   * `left` the view, the next one like it is another pack.
   */
  | Readonly<{
      kind: 'added';
      id: string | null;
      name: string;
      line?: string;
      fromLabel?: true;
      left?: true;
    }>
  | Readonly<{ kind: 'stranger' }>
  | Readonly<{ kind: 'product'; id: string; reason: Reason; beside?: Doubtful }>
  /**
   * One thing that could be any of these. The first may come from the card before: `named` was scanned
   * or picked, `waiting` was listed and not added.
   */
  | Readonly<{ kind: 'choices'; ids: readonly string[]; named?: string; waiting?: string }>
  /** Two or more products side by side. `added` are in the basket, the last one added at the end. */
  | Readonly<{
      kind: 'several';
      ids: readonly string[];
      added: readonly string[];
      beside?: Doubtful;
    }>
  /** `waiting` were on the list when the barcode came up, and not added yet. */
  | Readonly<{ kind: 'newBarcode'; code: string; waiting?: readonly string[] }>;

const NOTHING: Shown = { kind: 'nothing' };
const MOST_CHOICES: number = 3;

const showProduct = (current: Shown, id: string, reason: 'seen' | 'certain'): Shown => {
  if (current.kind === 'product' && current.id === id) {
    return current.reason === 'seen' && reason === 'certain' ? { ...current, reason } : current;
  }
  if (current.kind === 'added' && current.id === id && current.left === undefined) {
    return { kind: 'product', id, reason: 'seenAgain' };
  }
  return { kind: 'product', id, reason: waitingIn(current).includes(id) ? 'waiting' : reason };
};

const addedIn = (shown: Shown): readonly string[] => {
  if (shown.kind === 'several') return shown.added;
  if (shown.kind === 'added') return shown.id === null ? [] : [shown.id];
  return shown.kind === 'product' && shown.reason === 'seenAgain' ? [shown.id] : [];
};

/** Listed, but not added. Each of these stays until the cashier adds it or turns it down. */
const waitingIn = (shown: Shown): readonly string[] => {
  switch (shown.kind) {
    case 'several':
      return shown.ids.filter((id) => !shown.added.includes(id));
    case 'product':
      return shown.reason === 'waiting' ? [shown.id] : [];
    case 'newBarcode':
      return shown.waiting ?? [];
    case 'choices':
      return shown.waiting === undefined ? [] : [shown.waiting];
    case 'nothing':
    case 'added':
    case 'stranger':
      return [];
  }
};

const showWaiting = (ids: readonly string[]): Shown => {
  const [first, ...others] = ids;
  if (first === undefined) return NOTHING;
  return others.length === 0
    ? { kind: 'product', id: first, reason: 'waiting' }
    : { kind: 'several', ids, added: [] };
};

const showSeen = (current: Shown, ids: readonly string[], catalogue: Catalogue): Shown => {
  if (ids.length === 0) return showStranger(current, catalogue);
  const waiting = waitingIn(current);
  // Rows keep their place, or a tap could land on another product.
  const listed =
    current.kind === 'several'
      ? current.ids.filter((id) => ids.includes(id) || waiting.includes(id))
      : waiting;
  const joined = ids.filter((id) => !listed.includes(id));
  const all = [...listed, ...joined];
  const [first, ...others] = all;
  if (current.kind === 'several' && others.length > 0 && all.join() === current.ids.join()) {
    return current;
  }
  const added = addedIn(current);
  if (first === undefined || others.length > 0) return { kind: 'several', ids: all, added };
  return current.kind === 'several' && added.includes(first)
    ? { kind: 'product', id: first, reason: 'seenAgain' }
    : showProduct(current, first, 'seen');
};

const isSold = (basket: Basket, id: string, inView: number): boolean => {
  // Loose pieces are weighed together, and one typed price can be for all of them.
  if (basket.some(({ productId, kind }) => productId === id && kind !== 'item')) return true;
  // With more in view than in the basket, one of them is new.
  return quantityOf(basket, id) >= Math.max(1, inView);
};

/**
 * Products already sold pass the camera again on their way into the bag. They can be added once more,
 * but do not wait for it like those that were never added.
 */
const withSoldAsAdded = (before: Shown, after: Shown, looks: Looks, basket: Basket): Shown => {
  if (after.kind !== 'several') return after;
  const offered = [...waitingIn(before), ...after.added, namedOn(before)];
  const sold = after.ids.filter(
    (id) => !offered.includes(id) && isSold(basket, id, countIn(looks, id)),
  );
  return sold.length === 0 ? after : { ...after, added: [...sold, ...after.added] };
};

/** A product named by its barcode or by the cashier. It goes on top of what is still waiting. */
const showNamed = (current: Shown, id: string): Shown => {
  if (current.kind === 'several' && current.ids.includes(id)) return current;
  const waiting = waitingIn(current).filter((other) => other !== id);
  if (waiting.length === 0) return showProduct(current, id, 'certain');
  return { kind: 'several', ids: [id, ...waiting], added: [] };
};

const showBarcode = (current: Shown, code: string, { byBarcode }: Catalogue): Shown => {
  const product = byBarcode.get(code);
  if (product !== undefined) return showNamed(current, product.id);
  const waiting = waitingIn(current);
  return waiting.length === 0
    ? { kind: 'newBarcode', code }
    : { kind: 'newBarcode', code, waiting };
};

const showChoices = (current: Shown, ids: readonly string[], catalogue: Catalogue): Shown => {
  if (ids.length === 0) return showStranger(current, catalogue);
  // Doubt must not undo a product already told apart while it is still the best match. After it was
  // added the doubt is news: the next product may be the lookalike.
  if (current.kind === 'product' && current.reason === 'seen' && current.id === ids[0]) {
    return current;
  }
  const [waiting] = waitingIn(current);
  if (waiting === undefined) return { kind: 'choices', ids };
  return current.kind === 'several' ? current : offerBeside(current, waiting, ids);
};

/** Too little to go by for a card that already names something, but better than nothing. */
const showGuess = (current: Shown, ids: readonly string[], catalogue: Catalogue): Shown => {
  const [first] = ids;
  if (first === undefined) return showStranger(current, catalogue);
  if (waitingIn(current).length > 0) return current;
  // Covered by a hand on its way into the bag, or half out of view.
  const wasSold = addedIn(current).includes(first) && !(current.kind === 'added' && current.left);
  return wasSold ? current : showChoices(current, ids, catalogue);
};

/** The product that was scanned, or picked by name. */
const namedOn = (card: Shown): string | null => {
  if (card.kind === 'choices') return card.named ?? null;
  return card.kind === 'product' && card.reason === 'certain' ? card.id : null;
};

const offerBeside = (current: Shown, first: string, seen: readonly string[]): Shown => {
  if (seen.length === 0 || seen.includes(first)) return current;
  const ids = [first, ...seen.slice(0, MOST_CHOICES - 1)];
  if (current.kind === 'choices' && ids.join() === current.ids.join()) return current;
  return waitingIn(current).includes(first)
    ? { kind: 'choices', ids, waiting: first }
    : { kind: 'choices', ids, named: first };
};

/**
 * The next tap must not sell what was scanned, picked or taught before if something else is held up
 * now. Its looks alone cannot settle it, so both stay on offer.
 */
const besideNamed = (
  current: Shown,
  named: string,
  sighting: Looks,
  catalogue: Catalogue,
): Shown => {
  switch (sighting.kind) {
    case 'unknown':
    case 'empty':
    case 'guess':
      return current;
    case 'unsure':
      return offerBeside(current, named, knownIds(sighting.choices, catalogue));
    case 'sure': {
      const seen = knownIds(sighting.products, catalogue);
      return seen.includes(named) && seen.length > 1
        ? { kind: 'several', ids: [named, ...seen.filter((id) => id !== named)], added: [] }
        : offerBeside(current, named, seen);
    }
  }
};

type Several = Extract<Shown, { kind: 'several' }>;

/** The products are no longer in view. What the cashier has not added yet stays. */
const withoutAdded = (current: Several, catalogue: Catalogue): Shown => {
  const waiting = waitingIn(current);
  if (waiting.length === 0) return showSold(current.added.at(-1), catalogue);
  return current.added.length === 0 ? current : showWaiting(waiting);
};

const showSold = (id: string | undefined, { byId }: Catalogue): Shown => {
  const product = byId.get(id ?? '');
  return product === undefined ? NOTHING : { kind: 'added', id: product.id, name: product.name };
};

/**
 * The cashier often puts the product down before tapping, so its card stays. Once it is in the
 * basket the card has to go, or the next tap could add it again.
 */
const showEmpty = (current: Shown, catalogue: Catalogue): Shown => {
  switch (current.kind) {
    case 'stranger':
      return NOTHING;
    case 'added':
      return current.left ? current : { ...current, left: true };
    case 'several':
      return withLeft(withoutAdded(current, catalogue));
    case 'product':
      return current.reason === 'seenAgain' ? withLeft(showSold(current.id, catalogue)) : current;
    case 'nothing':
    case 'choices':
    case 'newBarcode':
      return current;
  }
};

const withLeft = (card: Shown): Shown => (card.kind === 'added' ? { ...card, left: true } : card);

/**
 * Something else is held up now, so a tap must not sell what was there before. Only what was named, or
 * is still to be added, stays.
 */
const showStranger = (current: Shown, catalogue: Catalogue): Shown => {
  switch (current.kind) {
    case 'nothing':
    case 'stranger':
      return { kind: 'stranger' };
    case 'added':
      return current.left ? { kind: 'stranger' } : current;
    case 'several':
      return withoutAdded(current, catalogue);
    case 'product':
      if (current.reason === 'seenAgain') return showSold(current.id, catalogue);
      return current.reason === 'seen' ? { kind: 'stranger' } : current;
    case 'choices':
      return current.named === undefined && current.waiting === undefined
        ? { kind: 'stranger' }
        : current;
    case 'newBarcode':
      return current;
  }
};

const knownIds = (candidates: readonly Candidate[], { byId }: Catalogue): readonly string[] =>
  candidates.map(({ productId }) => productId).filter((id) => byId.has(id));

/** Puts what the camera is not sure about on the card of what it is sure about. */
const withDoubtful = (card: Shown, looks: Looks, catalogue: Catalogue): Shown => {
  if (looks.kind !== 'sure' || (card.kind !== 'product' && card.kind !== 'several')) return card;
  const listed = card.kind === 'several' ? card.ids : [card.id];
  const beside = looks.doubtful
    .map((choices) => knownIds(choices, catalogue).filter((id) => !listed.includes(id)))
    .filter((ids) => ids.length > 0);
  if (sameDoubtful(card.beside ?? [], beside)) return card;
  const { beside: _, ...alone } = card;
  return beside.length === 0 ? alone : { ...alone, beside };
};

const sameDoubtful = (a: Doubtful, b: Doubtful): boolean =>
  a.map((ids) => ids.join()).join(';') === b.map((ids) => ids.join()).join(';');

/** The cashier said what one of the doubtful things is. The products beside it are still to be added. */
const afterAddingDoubtful = (
  { beside = [], ...card }: Extract<Shown, { kind: 'product' | 'several' }>,
  id: string,
): Shown => {
  const left = beside.filter((ids) => !ids.includes(id));
  const ids = [...(card.kind === 'several' ? card.ids : [card.id]), id];
  const list: Shown = { kind: 'several', ids, added: [...addedIn(card), id] };
  return left.length === 0 ? list : { ...list, beside: left };
};

/** The card after a tap on Add. A list stays, so that the rest can be added too. */
const shownAfterAdding = (
  current: Shown,
  { id: line, productId: id, name }: Pick<BasketLine, 'id' | 'productId' | 'name'>,
): Shown => {
  if (current.kind === 'product' || current.kind === 'several') {
    if (id !== null && besideOn(current).flat().includes(id))
      return afterAddingDoubtful(current, id);
  }
  if (current.kind === 'several') {
    if (id === null) return current;
    return { ...current, added: [...current.added.filter((other) => other !== id), id] };
  }
  const waiting = waitingIn(current).filter((other) => other !== id);
  if (waiting.length > 0) return showWaiting(waiting);
  const beside = besideOn(current);
  if (id !== null && beside.length > 0) return { kind: 'several', ids: [id], added: [id], beside };
  const added = { kind: 'added', id, name, line } as const;
  return current.kind === 'newBarcode' && id === null ? { ...added, fromLabel: true } : added;
};

const listedOn = (card: Shown): readonly string[] => {
  if (card.kind === 'several' || card.kind === 'choices') return card.ids;
  return card.kind === 'product' ? [card.id] : [];
};

/** Whether rows go away and none come. Those below would move up under a finger. */
const losesRows = (before: Shown, after: Shown): boolean => {
  if (before.kind !== 'several') return false;
  const left = listedOn(after);
  return left.length < before.ids.length && left.every((id) => before.ids.includes(id));
};

const besideOn = (card: Shown): Doubtful =>
  card.kind === 'product' || card.kind === 'several' ? (card.beside ?? []) : [];

const productsOn = (card: Shown): readonly string[] => [
  ...listedOn(card),
  ...besideOn(card).flat(),
];

const nextShown = (
  current: Shown,
  sighting: Sighting,
  catalogue: Catalogue,
  basket: Basket,
): Shown => {
  if (sighting.kind === 'barcode') return showBarcode(current, sighting.code, catalogue);
  // An unknown barcode is certain. Whatever it looks like would be a guess at the wrong price.
  if (current.kind === 'newBarcode') return current;
  const next = nextByLooks(current, sighting, catalogue);
  return withDoubtful(withSoldAsAdded(current, next, sighting, basket), sighting, catalogue);
};

const nextByLooks = (current: Shown, sighting: Looks, catalogue: Catalogue): Shown => {
  const named = namedOn(current);
  if (named !== null) return besideNamed(current, named, sighting, catalogue);

  switch (sighting.kind) {
    case 'sure':
      return showSeen(current, knownIds(sighting.products, catalogue), catalogue);
    case 'unsure':
      return showChoices(current, knownIds(sighting.choices, catalogue), catalogue);
    case 'guess':
      return showGuess(current, knownIds(sighting.choices, catalogue), catalogue);
    case 'unknown':
      return showStranger(current, catalogue);
    case 'empty':
      return showEmpty(current, catalogue);
  }
};

/** What the camera saw behind a card the cashier turns down, without the products on that card. */
const shownBehind = (
  card: Shown,
  looks: Looks | null,
  catalogue: Catalogue,
  basket: Basket,
): Shown => {
  const left = card.kind === 'newBarcode' ? showWaiting(waitingIn(card)) : NOTHING;
  if (looks === null) return left;
  const others = productsOn(card).reduce(withoutProduct, catalogue);
  const behind = nextShown(left, looks, others, basket);
  return behind.kind === 'stranger' ? NOTHING : behind;
};

/** Pieces join the line of their product, so theirs may have another id. */
const isStillAdded = (card: Extract<Shown, { kind: 'added' }>, basket: Basket): boolean =>
  basket.some(({ id, productId, kind }) =>
    card.line === undefined || kind === 'item' ? productId === card.id : id === card.line,
  );

/** Products can be deleted, or taken out of the basket, while another screen is open. */
const shownOnReturn = (card: Shown, basket: Basket, { byId }: Catalogue): Shown => {
  if (card.kind === 'added') return isStillAdded(card, basket) ? card : NOTHING;
  const isInBasket = (id: string): boolean => quantityOf(basket, id) > 0;
  if ([...productsOn(card), ...waitingIn(card)].some((id) => !byId.has(id))) return NOTHING;
  if (addedIn(card).every(isInBasket)) return card;
  return card.kind === 'several' ? { ...card, added: card.added.filter(isInBasket) } : NOTHING;
};

/** The barcodes of what is on this card. They are often still in view when it is turned down. */
const barcodesOn = (card: Shown, { byId }: Catalogue): readonly string[] => {
  if (card.kind === 'newBarcode') return [card.code];
  // Of several choices, only the one from an earlier card can have had its barcode read.
  return listedOn(card)
    .filter((id) => card.kind !== 'choices' || id === card.named || id === card.waiting)
    .map((id) => byId.get(id)?.barcode ?? null)
    .filter((code) => code !== null);
};

export {
  addedIn,
  barcodesOn,
  besideOn,
  listedOn,
  losesRows,
  namedOn,
  nextShown,
  productsOn,
  shownAfterAdding,
  showNamed,
  shownBehind,
  shownOnReturn,
  waitingIn,
  type Shown,
};
