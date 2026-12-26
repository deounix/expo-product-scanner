import {
  quantityOf,
  roomFor,
  type Basket,
  type Catalogue,
  type ItemProduct,
  type Product,
} from '@/shop';

import { countIn, isIn, type Looks } from './looks';
import { addedIn, besideOn, listedOn, type Shown } from './shown';

/** The packs of one product sold by the item, since the last customer. */
type Packs = Readonly<{
  /** Side by side at the last look. Stays when they leave the view. */
  inView: number;
  /** In the basket already. With more than these in view, the others are new. */
  sold: number;
  /** Set on the card by hand. From then on the camera does not change it. */
  chosen: number | null;
  leftAt: number | null;
  /** When one pack came back right after one was sold. It may be the same one. */
  returnedAt: number | null;
  /** The number the cashier had time to read before it last changed. */
  before: number;
  changedAt: number;
}>;

type AllPacks = ReadonlyMap<string, Packs>;

/** Faster than anyone reacts: a tap this soon was meant for what was there before. */
const TOO_SOON_MS: number = 300;
/** As long as a hand covers packs while it puts another one beside them. */
const COVERED_MS: number = 2000;

const firstLook = (inView: number, sold: number): Packs => ({
  inView,
  sold,
  chosen: null,
  leftAt: null,
  returnedAt: null,
  before: 0,
  changedAt: -Infinity,
});

/** None once all of them are in the basket. */
const newPacks = ({ inView, sold, chosen }: Packs): number => chosen ?? Math.max(0, inView - sold);

/** What the next tap on Add puts in. After that it is one more each time. */
const piecesOf = (packs: Packs | undefined): number =>
  packs === undefined ? 1 : Math.max(1, newPacks(packs));

/** The same for a tap at this moment, which can come just after the number changed. */
const piecesRead = (packs: Packs | undefined, at: number): number => {
  if (packs === undefined || at - packs.changedAt >= TOO_SOON_MS) return piecesOf(packs);
  return Math.max(1, packs.before);
};

const changed = (before: Packs, after: Packs, at: number): Packs => {
  const number = newPacks(before);
  if (number === newPacks(after)) return after;
  const wasRead = at - before.changedAt >= TOO_SOON_MS;
  return { ...after, before: wasRead ? number : before.before, changedAt: at };
};

/** One pack that comes back is taken for the next one. Two or more are the ones a hand covered. */
const wasCovered = ({ sold, leftAt }: Packs, count: number, at: number): boolean =>
  leftAt !== null && at - leftAt <= COVERED_MS && (sold !== 1 || count > 1);

/** The camera often sees one pack before the others. The sold one is among those a hand covered. */
const isAmongMore = ({ inView, sold, returnedAt }: Packs, count: number, at: number): boolean =>
  sold === 0 && count > inView && returnedAt !== null && at - returnedAt <= COVERED_MS;

/** Products already sold pass the camera again in a list with others, on their way into the bag. */
const soldBefore = (id: string, count: number, card: Shown, basket: Basket): number => {
  if (card.kind !== 'several') return 0;
  const quantity = quantityOf(basket, id);
  return card.added.includes(id) ? Math.max(quantity, count) : Math.min(quantity, count - 1);
};

interface Look {
  readonly at: number;
  /** What will be shown now. */
  readonly card: Shown;
  readonly catalogue: Catalogue;
  readonly basket: Basket;
  /** Whether it stayed like this for a while, so that fewer packs are not just a hand in front. */
  readonly settled: boolean;
}

const lookAgain = (id: string, known: Packs | undefined, count: number, look: Look): Packs => {
  const { at, card, basket, settled } = look;
  if (known === undefined) return firstLook(count, soldBefore(id, count, card, basket));
  if (known.leftAt === null || wasCovered(known, count, at)) {
    const inView = settled ? count : Math.max(count, known.inView);
    const sold = isAmongMore(known, count, at) ? 1 : known.sold;
    return { ...known, inView, sold, leftAt: null };
  }
  if (newPacks(known) === 0) {
    const isBackSoon = known.sold === 1 && at - known.leftAt <= COVERED_MS;
    const next = firstLook(count, soldBefore(id, count, card, basket));
    return isBackSoon ? { ...next, returnedAt: at } : next;
  }
  return firstLook(count, count > known.sold ? known.sold : 0);
};

const seePacks = (packs: AllPacks, looks: Looks, look: Look): AllPacks => {
  // A blurred picture does not say that anything has left.
  if (looks.kind === 'unknown' || looks.kind === 'guess') return packs;
  const next = new Map<string, Packs>(packs);
  for (const [id, known] of packs) {
    if (known.leftAt === null && !isIn(looks, id)) next.set(id, { ...known, leftAt: look.at });
  }
  if (looks.kind !== 'sure') return next;
  for (const { productId: id, count } of looks.products) {
    if (look.catalogue.byId.get(id)?.pricing.kind !== 'item') continue;
    const known = packs.get(id);
    const now = lookAgain(id, known, count, look);
    // One, on a card for a product that was picked by name.
    next.set(id, changed(known ?? firstLook(1, 0), now, look.at));
  }
  return next;
};

/** A barcode says which product it is, but not how many there are. */
const scanPacks = (packs: AllPacks, id: string, at: number): AllPacks => {
  const known = packs.get(id);
  if (known === undefined) return new Map(packs).set(id, firstLook(1, 0));
  if (known.leftAt === null) return packs;
  const isSame = newPacks(known) > 0 || wasCovered(known, 1, at);
  return new Map(packs).set(id, isSame ? { ...known, leftAt: null } : firstLook(1, 0));
};

/** Fewer than before are in view, which has to last before the number goes down. */
const hasFewer = (packs: AllPacks, looks: Looks): boolean => {
  if (looks.kind !== 'sure') return false;
  return looks.products.some(({ productId }) => {
    const known = packs.get(productId);
    return known !== undefined && countIn(looks, productId) < known.inView;
  });
};

const choosePieces = (packs: AllPacks, id: string, pieces: number): AllPacks => {
  const known = packs.get(id) ?? firstLook(1, 0);
  return new Map(packs).set(id, { ...known, chosen: pieces, changedAt: -Infinity });
};

/** With a number set by hand the cashier has decided about everything in view. */
const sellPacks = (packs: AllPacks, id: string, quantity: number): AllPacks => {
  const known = packs.get(id) ?? firstLook(0, 0);
  const sold = known.sold + quantity;
  return new Map(packs).set(id, {
    ...known,
    sold: known.chosen === null ? sold : Math.max(sold, known.inView),
    chosen: null,
    changedAt: -Infinity,
  });
};

/** Without the products that were taken out of the basket meanwhile. */
const packsOnReturn = (packs: AllPacks, basket: Basket): AllPacks =>
  new Map([...packs].filter(([id, { sold }]) => sold === 0 || quantityOf(basket, id) > 0));

/** Marks what is in the basket, and offers a product again when more of it came into view. */
const withPacks = (card: Shown, packs: AllPacks): Shown => {
  const isDone = (id: string): boolean | null => {
    const known = packs.get(id);
    return known === undefined ? null : newPacks(known) === 0;
  };
  if (card.kind === 'product') {
    const done = isDone(card.id);
    if (done === null || done === (card.reason === 'seenAgain')) return card;
    return { ...card, reason: done ? 'seenAgain' : 'seen' };
  }
  if (card.kind !== 'several') return card;
  const kept = card.added.filter((id) => isDone(id) !== false);
  const done = card.ids.filter((id) => !card.added.includes(id) && isDone(id) === true);
  if (done.length === 0 && kept.length === card.added.length) return card;
  return { ...card, added: [...done, ...kept] };
};

/** Of what the camera is not sure about, and of what is weighed, one goes in at a time. */
const isCounted = (card: Shown, id: string): boolean => {
  if (card.kind === 'choices') return id === (card.named ?? card.waiting);
  return !besideOn(card).flat().includes(id);
};

/** What one tap can add together: no weights, no typed prices, nothing the camera is unsure about. */
const addableOn = (card: Shown, { byId }: Catalogue): readonly ItemProduct[] => {
  if (card.kind !== 'several' && card.kind !== 'product') return [];
  const added = addedIn(card);
  return listedOn(card)
    .filter((id) => !added.includes(id))
    .map((id) => byId.get(id))
    .filter((product): product is ItemProduct => product?.pricing.kind === 'item');
};

/** One tap for all is worth a button from two such products on. */
const canAddTogether = (products: readonly Product[]): boolean =>
  products.filter(({ pricing }) => pricing.kind === 'item').length > 1;

type Together = Readonly<{ products: number; pieces: number; total: number }>;

const together = (products: readonly ItemProduct[], packs: AllPacks, basket: Basket): Together => {
  const amounts = products.map(({ id, pricing }) => {
    const pieces = Math.min(piecesOf(packs.get(id)), roomFor(basket, id));
    return { pieces, total: pieces * pricing.price };
  });
  return {
    products: products.length,
    pieces: amounts.reduce((sum, { pieces }) => sum + pieces, 0),
    total: amounts.reduce((sum, { total }) => sum + total, 0),
  };
};

export {
  addableOn,
  canAddTogether,
  choosePieces,
  hasFewer,
  isCounted,
  newPacks,
  packsOnReturn,
  piecesOf,
  piecesRead,
  scanPacks,
  seePacks,
  sellPacks,
  together,
  TOO_SOON_MS,
  withPacks,
  type AllPacks,
  type Packs,
  type Together,
};
