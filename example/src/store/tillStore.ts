import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';

import { ProductScanner, type Sighting } from 'expo-product-scanner';

import {
  ONE_UNIT,
  roomFor,
  withoutProduct,
  type BasketLine,
  type Catalogue,
  type PricedProduct,
  type Product,
} from '@/shop';
import {
  addableOn,
  barcodesOn,
  besideOn,
  candidatesIn,
  choosePieces,
  hasFewer,
  isCounted,
  isIn,
  losesRows,
  namedOn,
  newPacks,
  nextShown,
  packsOnReturn,
  piecesRead,
  productsOn,
  scanPacks,
  seePacks,
  sellPacks,
  shownAfterAdding,
  showNamed,
  shownBehind,
  shownOnReturn,
  TOO_SOON_MS,
  vibrateForAdding,
  waitingIn,
  withPacks,
  type AllPacks,
  type Looks,
  type Packs,
  type Shown,
} from '@/utils';

import { addToBasket, useBasketStore } from './basketStore';
import { useProductStore } from './productStore';
import { useWeightUnitStore } from './weightUnitStore';

type TillStore = Readonly<{
  shown: Shown;
  shownAt: number;
  /** How many of each product were seen, and how many of those are sold. */
  packs: AllPacks;
  /** The scanner's last word on looks since it started over. It will not say it twice. */
  looks: Looks | null;
  /** The products turned down since the last sale. The camera may well make the same mistake again. */
  turnedDown: readonly string[];
  /** Those on the card just turned down that were still in view, until the camera sees anything else. */
  justTurnedDown: readonly string[];
  /** When Add was last tapped for each product. */
  addedAt: ReadonlyMap<string, number>;
}>;

/** How long fewer packs or products must be in view before the card follows. */
const SETTLE_MS: number = 400;

const useTillStore = create<TillStore>(() => ({
  shown: { kind: 'nothing' },
  shownAt: 0,
  packs: new Map<string, Packs>(),
  looks: null,
  turnedDown: [],
  justTurnedDown: [],
  addedAt: new Map<string, number>(),
}));

/** Equal for two cards that have the same buttons in the same places. */
const buttonsOn = (shown: Shown): string => {
  switch (shown.kind) {
    case 'nothing':
    case 'added':
    case 'stranger':
      return '';
    case 'product':
      return [shown.id, ...besideOn(shown).flat()].join();
    case 'choices':
    case 'several':
      return [shown.kind, ...shown.ids, ...besideOn(shown).flat()].join();
    case 'newBarcode':
      return shown.code;
  }
};

const show = (shown: Shown, change: Partial<TillStore> = {}): void => {
  const { shown: before, shownAt } = useTillStore.getState();
  useTillStore.setState({
    ...change,
    shown,
    shownAt: buttonsOn(shown) === buttonsOn(before) ? shownAt : performance.now(),
  });
};

/**
 * While a product picked instead is on show, those turned down do not count as seen. Nor are they
 * worth another guess.
 */
const catalogueFor = (
  shown: Shown,
  turnedDown: readonly string[],
  looks: Looks | null,
): Catalogue => {
  const { catalogue } = useProductStore.getState();
  const named = namedOn(shown);
  if (named === null && looks?.kind !== 'guess') return catalogue;
  return turnedDown.filter((id) => id !== named).reduce(withoutProduct, catalogue);
};

/** Whether the product that was turned down is gone, so that the camera may name it again. */
const isGone = (looks: Looks): boolean => {
  const { shown, looks: before, turnedDown } = useTillStore.getState();
  // The camera starts empty while the cashier picks up again what was put down to search for it.
  if (looks.kind === 'empty') return before !== null && before.kind !== 'empty';
  if (looks.kind === 'guess') return false;
  const others = candidatesIn(looks).filter(({ productId }) => productId !== namedOn(shown));
  return others.length > 0 && !others.some(({ productId }) => turnedDown.includes(productId));
};

let settling: ReturnType<typeof setTimeout> | undefined;

/**
 * Whatever came into view shows at once. A hand can hide packs for a moment, so rows only go, and
 * numbers only drop, once the view has stayed `settled`.
 */
const follow = (looks: Looks, settled: boolean): void => {
  const { shown, packs: before, turnedDown } = useTillStore.getState();
  const { basket } = useBasketStore.getState();
  const catalogue = catalogueFor(shown, turnedDown, looks);
  const card = nextShown(shown, looks, catalogue, basket);
  const look = { at: performance.now(), card, catalogue, basket, settled };
  const packs = seePacks(before, looks, look);
  const isShorter = !settled && losesRows(shown, card);
  if (!settled && (isShorter || hasFewer(packs, looks))) {
    settling = setTimeout(settle, SETTLE_MS);
  }
  show(withPacks(isShorter ? shown : card, packs), { packs });
};

const settle = (): void => {
  const { looks } = useTillStore.getState();
  if (looks !== null) follow(looks, true);
};

const seeLooks = (looks: Looks): void => {
  const { turnedDown, justTurnedDown } = useTillStore.getState();
  clearTimeout(settling);
  const seen = candidatesIn(looks);
  const isTheSame =
    seen.length > 0 && seen.every(({ productId }) => justTurnedDown.includes(productId));
  const gone = isGone(looks);
  if (!isTheSame) follow(looks, false);
  useTillStore.setState({
    looks,
    turnedDown: gone ? [] : turnedDown,
    justTurnedDown: isTheSame ? justTurnedDown : [],
  });
};

const see = (sighting: Sighting): void => {
  if (sighting.kind !== 'barcode') {
    seeLooks(sighting);
    return;
  }
  clearTimeout(settling);
  const { shown, packs: before } = useTillStore.getState();
  const { catalogue } = useProductStore.getState();
  const product = catalogue.byBarcode.get(sighting.code);
  const packs =
    product?.pricing.kind === 'item' ? scanPacks(before, product.id, performance.now()) : before;
  const card = nextShown(shown, sighting, catalogue, useBasketStore.getState().basket);
  show(withPacks(card, packs), { packs, looks: null, justTurnedDown: [] });
};

const showChosen = ({ id, pricing }: Product): void => {
  const { shown, packs } = useTillStore.getState();
  const known = packs.get(id);
  // Picking a product that was just added means another one of it.
  const isAnother = pricing.kind === 'item' && known !== undefined && newPacks(known) === 0;
  const card =
    shown.kind === 'added' || (shown.kind === 'product' && shown.reason === 'seenAgain')
      ? showNamed({ kind: 'nothing' }, id)
      : showNamed(shown, id);
  const chosen = isAnother ? choosePieces(packs, id, 1) : packs;
  show(withPacks(card, chosen), { packs: chosen });
};

/** Without scanNext(), or whatever was dismissed would come straight back while it is in view. */
const dismissShown = (): void => {
  const { shown, looks, turnedDown } = useTillStore.getState();
  for (const code of barcodesOn(shown, useProductStore.getState().catalogue)) {
    ProductScanner.skipBarcode(code);
  }
  clearTimeout(settling);
  const onCard = productsOn(shown);
  const packs = new Map([...useTillStore.getState().packs].filter(([id]) => !onCard.includes(id)));
  useTillStore.setState({
    packs,
    turnedDown: [...turnedDown, ...onCard],
    justTurnedDown: onCard.filter((id) => looks === null || isIn(looks, id)),
  });
  const catalogue = catalogueFor(shown, turnedDown, looks);
  const behind = shownBehind(shown, looks, catalogue, useBasketStore.getState().basket);
  show(withPacks(behind, packs));
};

const clearForNextCustomer = (): void => {
  clearTimeout(settling);
  show({ kind: 'nothing' }, { turnedDown: [], packs: new Map<string, Packs>() });
};

/** The scanner will report whatever is in view, even if it did before. */
const scanAgain = (): void => {
  clearTimeout(settling);
  const { shown, packs } = useTillStore.getState();
  const { basket } = useBasketStore.getState();
  const card = shownOnReturn(shown, basket, useProductStore.getState().catalogue);
  show(card, { packs: packsOnReturn(packs, basket), looks: null, justTurnedDown: [] });
  ProductScanner.scanNext();
};

/** The card stays while its packs are in view, and only says that they are in the basket. */
const shownAfterSelling = (card: Shown, line: BasketLine): Shown => {
  const next = shownAfterAdding(card, line);
  if (next.kind !== 'added' || line.kind !== 'item') return next;
  const { looks } = useTillStore.getState();
  const isInView = looks !== null && isIn(looks, line.productId);
  return isInView ? { kind: 'product', id: line.productId, reason: 'seenAgain' } : next;
};

const sellTogether = (lines: readonly BasketLine[]): void => {
  const { shown, packs } = useTillStore.getState();
  const { basket } = useBasketStore.getState();
  lines.forEach(addToBasket);
  // A second tap on Add, before its screen has closed.
  if (useBasketStore.getState().basket === basket) return;
  for (const { productId } of lines) {
    if (productId !== null) ProductScanner.showAdded(productId);
    // The label the amount was typed for is often still in view.
    else if (shown.kind === 'newBarcode') ProductScanner.skipBarcode(shown.code);
  }
  const sold = lines
    .filter((line) => line.kind === 'item')
    .reduce((all, { productId, quantity }) => sellPacks(all, productId, quantity), packs);
  const next = withPacks(lines.reduce(shownAfterSelling, shown), sold);
  show(next, { packs: sold, turnedDown: [] });
  // While something is waiting, whatever else the scanner sees would only join the list.
  if (waitingIn(next).length === 0 && besideOn(next).length === 0) scanAgain();
  vibrateForAdding();
};

const sell = (line: BasketLine): void => {
  sellTogether([line]);
};

/** As many pieces as the button said, or a weighing of 1 kg or 1 lb. Null when no more fit in. */
const lineOf = ({ id: productId, name, pricing }: PricedProduct): BasketLine | null => {
  const line = { id: randomUUID(), productId, name };
  if (pricing.kind === 'weight') {
    return { ...line, ...pricing, unit: useWeightUnitStore.getState().unit, weight: ONE_UNIT };
  }
  const { shown, packs } = useTillStore.getState();
  const pieces = isCounted(shown, productId)
    ? piecesRead(packs.get(productId), performance.now())
    : 1;
  const quantity = Math.min(pieces, roomFor(useBasketStore.getState().basket, productId));
  return quantity === 0 ? null : { ...line, ...pricing, quantity };
};

/** For every button on the panel: a tap that lands as the buttons change was meant for the old ones. */
const unlessTooSoon = (action: () => void): void => {
  if (performance.now() - useTillStore.getState().shownAt >= TOO_SOON_MS) action();
};

const addTogether = (products: readonly PricedProduct[]): void => {
  unlessTooSoon(() => {
    const { addedAt } = useTillStore.getState();
    const at = performance.now();
    const wanted = products.filter(({ id }) => at - (addedAt.get(id) ?? -Infinity) >= TOO_SOON_MS);
    const lines = wanted.map(lineOf).filter((line) => line !== null);
    if (lines.length === 0) return;
    const times = wanted.map(({ id }) => [id, at] as const);
    useTillStore.setState({ addedAt: new Map([...addedAt, ...times]) });
    sellTogether(lines);
  });
};

const addShown = (product: PricedProduct): void => {
  addTogether([product]);
};

/** Everything on the list that has a price and is not in the basket yet. */
const addAllShown = (): void => {
  addTogether(addableOn(useTillStore.getState().shown, useProductStore.getState().catalogue));
};

/** The number on a card, changed by hand. */
const changePieces = (id: string, pieces: number): void => {
  if (pieces < 1 || pieces > roomFor(useBasketStore.getState().basket, id)) return;
  unlessTooSoon(() =>
    useTillStore.setState(({ packs }) => ({ packs: choosePieces(packs, id, pieces) })),
  );
};

export {
  addAllShown,
  addShown,
  changePieces,
  clearForNextCustomer,
  dismissShown,
  scanAgain,
  see,
  sell,
  showChosen,
  unlessTooSoon,
  useTillStore,
};
