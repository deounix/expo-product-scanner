import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';

import {
  addLine,
  EMPTY_BASKET,
  refreshProduct,
  removeLine,
  restoreLine,
  sellForCash,
  setQuantity,
  setWeight,
  type Basket,
  type BasketLine,
  type Product,
} from '@/shop';
import {
  loadBasket as readStoredBasket,
  openDatabase,
  storeBasket,
  storeSale,
  type Shop,
} from '@/storage';

import { useCurrencyStore } from './currencyStore';
import { useWeightUnitStore } from './weightUnitStore';

type RemovedLine = Readonly<{ line: BasketLine; position: number }>;

type BasketStore = Readonly<{
  basket: Basket;
  removed: RemovedLine | null;
  /** Set by the first try to pay. A sale can be stored and still be reported as failed. */
  saleId: string | null;
}>;

const EMPTY: BasketStore = { basket: EMPTY_BASKET, removed: null, saleId: null };

const useBasketStore = create<BasketStore>(() => EMPTY);

const shopNow = (): Shop => ({
  currencyCode: useCurrencyStore.getState().currency.code,
  weightUnit: useWeightUnitStore.getState().unit,
});

let saving: Promise<void> = Promise.resolve();

/** One after the other and always the newest, so that an older basket is never written last. */
const saveBasket = (): void => {
  saving = saving.then(async () => {
    try {
      await storeBasket(await openDatabase(), useBasketStore.getState().basket, shopNow());
    } catch (error) {
      console.error('Saving the basket failed', error);
    }
  });
};

/** Needs the currency and the weight unit first. From then on every change is saved. */
const loadBasket = async (): Promise<void> => {
  const basket = await readStoredBasket(await openDatabase(), shopNow());
  useBasketStore.setState({ basket, removed: null });
  useBasketStore.subscribe((now, before) => {
    if (now.basket !== before.basket) saveBasket();
  });
};

const addToBasket = (line: BasketLine): void => {
  useBasketStore.setState(({ basket, saleId }) => ({
    basket: addLine(basket, line),
    removed: null,
    saleId: basket.length === 0 ? null : saleId,
  }));
};

const changeQuantity = (id: string, quantity: number): void => {
  if (quantity < 1) {
    removeFromBasket(id);
    return;
  }
  useBasketStore.setState(({ basket }) => ({ basket: setQuantity(basket, id, quantity) }));
};

const changeWeight = (id: string, weight: number): void => {
  useBasketStore.setState(({ basket }) => ({ basket: setWeight(basket, id, weight) }));
};

const removeFromBasket = (id: string): void => {
  useBasketStore.setState(({ basket, removed }) => {
    const position = basket.findIndex((line) => line.id === id);
    const line = basket[position];
    return {
      basket: removeLine(basket, id),
      removed: line === undefined ? removed : { line, position },
    };
  });
};

const undoRemoval = (): void => {
  useBasketStore.setState(({ basket, removed }) =>
    removed === null
      ? { basket }
      : { basket: restoreLine(basket, removed.line, removed.position), removed: null },
  );
};

const forgetRemoval = (): void => {
  useBasketStore.setState({ removed: null });
};

const emptyBasket = (): void => {
  useBasketStore.setState(EMPTY);
};

const refreshBasket = (product: Product): void => {
  useBasketStore.setState(({ basket }) => ({ basket: refreshProduct(basket, product) }));
};

const payCash = async (cashReceived: number): Promise<void> => {
  await saving;
  const { basket, saleId } = useBasketStore.getState();
  const id = saleId ?? randomUUID();
  useBasketStore.setState({ saleId: id });
  const sale = sellForCash(basket, {
    id,
    soldAt: new Date(),
    currencyCode: useCurrencyStore.getState().currency.code,
    cashReceived,
  });
  await storeSale(await openDatabase(), sale);
  useBasketStore.setState(EMPTY);
};

export {
  addToBasket,
  changeQuantity,
  changeWeight,
  emptyBasket,
  forgetRemoval,
  loadBasket,
  payCash,
  refreshBasket,
  removeFromBasket,
  undoRemoval,
  useBasketStore,
};
