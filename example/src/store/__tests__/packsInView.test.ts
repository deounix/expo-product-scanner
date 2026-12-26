import { ProductScanner, type Sighting } from 'expo-product-scanner';

import { basketTotal, catalogueOf, quantityOf, type PricedProduct } from '@/shop';
import { piecesOf, waitingIn, type Shown } from '@/utils';

import { addToBasket, removeFromBasket, useBasketStore } from '../basketStore';
import { useProductStore } from '../productStore';
import {
  addAllShown,
  addShown,
  changePieces,
  clearForNextCustomer,
  dismissShown,
  scanAgain,
  see,
  showChosen,
  useTillStore,
} from '../tillStore';

let mockLines: number = 0;
jest.mock('expo-product-scanner', () => ({
  ProductScanner: {
    scanNext: jest.fn<void, []>(),
    showAdded: jest.fn<void, [string]>(),
    skipBarcode: jest.fn<void, [string]>(),
    comparableVersions: [],
  },
}));
jest.mock('@/storage');
jest.mock('expo-crypto', () => ({ randomUUID: (): string => `line-${++mockLines}` }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn<undefined, [string]>(),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));

const KENT_CODE: string = '4006381333931';

const kent: PricedProduct = {
  id: 'kent',
  name: 'Kent Silver',
  pricing: { kind: 'item', price: 250 },
  barcode: KENT_CODE,
  picture: null,
  photos: 'taught',
};
const cola: PricedProduct = { ...kent, id: 'cola', name: 'Cola', barcode: null };
const tea: PricedProduct = { ...cola, id: 'tea', name: 'Tea' };
const tomatoes: PricedProduct = {
  ...cola,
  id: 'tomatoes',
  name: 'Tomatoes',
  pricing: { kind: 'weight', price: 249 },
};

const EMPTY: Sighting = { kind: 'empty', hint: null };
const sure = (counts: Readonly<Record<string, number>>, doubtful?: string): Sighting => ({
  kind: 'sure',
  products: Object.entries(counts).map(([productId, count]) => ({ productId, score: 0.9, count })),
  doubtful: doubtful === undefined ? [] : [[{ productId: doubtful, score: 0.7 }]],
});

/** Reports it, and leaves the cashier the time to look. */
const hold = (sighting: Sighting, ms: number = 1000): void => {
  see(sighting);
  jest.advanceTimersByTime(ms);
};

const shown = (): Shown => useTillStore.getState().shown;
const offered = (id: string): number => piecesOf(useTillStore.getState().packs.get(id));
const inBasket = (id: string): number => quantityOf(useBasketStore.getState().basket, id);

beforeEach(() => {
  jest.useFakeTimers();
  jest.advanceTimersByTime(10_000);
  jest.clearAllMocks();
  useTillStore.setState(useTillStore.getInitialState());
  useBasketStore.setState(useBasketStore.getInitialState());
  useProductStore.setState({ catalogue: catalogueOf([kent, cola, tea, tomatoes]) });
});

afterEach(() => jest.useRealTimers());

describe('a single pack', () => {
  beforeEach(() => hold(sure({ kent: 1 })));

  it('stays one after a hand covered everything', () => {
    hold(EMPTY, 800);
    hold(sure({ kent: 1 }), 0);
    expect(offered('kent')).toBe(1);
    hold(EMPTY, 1500);
    hold(sure({ kent: 1 }));
    expect(offered('kent')).toBe(1);
  });

  it('is not charged again when a second one is put beside it under the hand', () => {
    addShown(kent);
    hold(EMPTY, 800);
    hold(sure({ kent: 1 }), 270);
    hold(sure({ kent: 2 }));
    expect(offered('kent')).toBe(1);
    addShown(kent);
    expect(inBasket('kent')).toBe(2);
    hold(sure({ kent: 2 }));
    expect(shown()).toMatchObject({ reason: 'seenAgain' });
  });

  it('makes room for two others once it has been away', () => {
    addShown(kent);
    hold(EMPTY, 3000);
    hold(sure({ kent: 1 }), 270);
    hold(sure({ kent: 2 }));
    expect(offered('kent')).toBe(2);
  });
});

describe('two packs of one product', () => {
  beforeEach(() => hold(sure({ kent: 2 })));

  it('go in with one tap, and then show as added', () => {
    addShown(kent);
    expect(inBasket('kent')).toBe(2);
    expect(shown()).toEqual({ kind: 'product', id: 'kent', reason: 'seenAgain' });
    expect(ProductScanner.showAdded).toHaveBeenCalledTimes(1);
    hold(sure({ kent: 2 }));
    expect(shown()).toMatchObject({ reason: 'seenAgain' });
  });

  it('leave one to add when a third is put beside them', () => {
    addShown(kent);
    hold(sure({ kent: 2 }));
    hold(EMPTY, 500);
    hold(sure({ kent: 3 }));
    expect(shown()).toMatchObject({ kind: 'product', id: 'kent', reason: 'seen' });
    expect(offered('kent')).toBe(1);
    addShown(kent);
    expect(inBasket('kent')).toBe(3);
  });

  it('stay two on the card after they were put down', () => {
    hold(EMPTY);
    addShown(kent);
    expect(inBasket('kent')).toBe(2);
    expect(shown().kind).toBe('added');
  });

  it('are not added twice by their barcode', () => {
    hold({ kind: 'barcode', code: KENT_CODE });
    expect(offered('kent')).toBe(2);
    addShown(kent);
    hold({ kind: 'barcode', code: KENT_CODE });
    expect(shown()).toMatchObject({ reason: 'seenAgain' });
    hold(sure({ kent: 2 }));
    expect(shown()).toMatchObject({ reason: 'seenAgain' });
    expect(inBasket('kent')).toBe(2);
  });

  it('do not turn into one while a hand is in front', () => {
    hold(sure({ kent: 1 }), 300);
    expect(offered('kent')).toBe(2);
    hold(sure({ kent: 2 }));
    expect(offered('kent')).toBe(2);
    hold(sure({ kent: 1 }));
    expect(offered('kent')).toBe(1);
  });

  it('are looked at once more after a hand, not again and again', () => {
    dismissShown();
    showChosen(cola);
    hold(sure({ kent: 3 }));
    hold(sure({ kent: 1 }));
    expect(jest.getTimerCount()).toBe(0);
  });

  it('go in as the number that was on the button when it changed just before the tap', () => {
    see(sure({ kent: 3 }));
    jest.advanceTimersByTime(100);
    addShown(kent);
    expect(inBasket('kent')).toBe(2);
    expect(shown()).toMatchObject({ reason: 'seen' });
    expect(offered('kent')).toBe(1);
  });

  it('are all new for the next customer', () => {
    addShown(kent);
    useBasketStore.setState(useBasketStore.getInitialState());
    clearForNextCustomer();
    scanAgain();
    hold(sure({ kent: 2 }));
    expect(shown()).toMatchObject({ reason: 'seen' });
    expect(offered('kent')).toBe(2);
  });

  it('are new again once they were taken out of the basket', () => {
    addShown(kent);
    hold(sure({ kent: 2 }));
    removeFromBasket(`line-${mockLines}`);
    scanAgain();
    hold(sure({ kent: 2 }));
    expect(shown()).toMatchObject({ reason: 'seen' });
    expect(offered('kent')).toBe(2);
  });

  it('are one more when the product is picked by name after that', () => {
    addShown(kent);
    hold(sure({ kent: 2 }));
    showChosen(kent);
    hold(sure({ kent: 2 }));
    expect(shown()).toMatchObject({ kind: 'product', reason: 'certain' });
    addShown(kent);
    expect(inBasket('kent')).toBe(3);
  });

  it('can still be turned down', () => {
    dismissShown();
    hold(sure({ kent: 2 }));
    expect(shown()).toEqual({ kind: 'nothing' });
  });
});

describe('a number set by hand', () => {
  beforeEach(() => {
    hold(sure({ kent: 2 }));
    changePieces('kent', 4);
  });

  it('is what goes in, at once and whatever the camera counts', () => {
    see(sure({ kent: 3 }));
    addShown(kent);
    expect(inBasket('kent')).toBe(4);
  });

  it('stays between one and what the basket takes', () => {
    changePieces('kent', 0);
    expect(offered('kent')).toBe(4);
    addToBasket({
      kind: 'item',
      id: 'many',
      productId: 'kent',
      name: 'Kent Silver',
      price: 250,
      quantity: 9996,
    });
    changePieces('kent', 5);
    expect(offered('kent')).toBe(4);
    addShown(kent);
    expect(inBasket('kent')).toBe(9999);
  });

  it('gives way to the camera after a while out of view', () => {
    hold(EMPTY, 5000);
    expect(offered('kent')).toBe(4);
    hold(sure({ kent: 1 }));
    expect(offered('kent')).toBe(1);
  });
});

describe('several products', () => {
  const all = { kent: 2, cola: 3 };

  it('go in together, each with its number', () => {
    hold(sure(all));
    addAllShown();
    expect([inBasket('kent'), inBasket('cola')]).toEqual([2, 3]);
    expect(basketTotal(useBasketStore.getState().basket)).toBe(1250);
    expect(waitingIn(shown())).toEqual([]);
    hold(sure(all));
    addAllShown();
    expect(basketTotal(useBasketStore.getState().basket)).toBe(1250);
  });

  it('go in without weights and without what the camera is not sure about', () => {
    hold(sure({ ...all, tomatoes: 2 }, 'tea'));
    addAllShown();
    expect([inBasket('tomatoes'), inBasket('tea')]).toEqual([0, 0]);
    expect(waitingIn(shown())).toEqual(['tomatoes']);
    addShown(tea);
    expect(inBasket('tea')).toBe(1);
    addShown(tomatoes);
    expect(useBasketStore.getState().basket).toMatchObject([
      { productId: 'kent' },
      { productId: 'cola' },
      { productId: 'tea' },
      { productId: 'tomatoes', kind: 'weight', weight: 1000 },
    ]);
  });

  it('leave out what was already added one by one', () => {
    hold(sure(all));
    addShown(kent);
    addAllShown();
    expect([inBasket('kent'), inBasket('cola')]).toEqual([2, 3]);
  });

  it('are ignored by a tap that lands as another one joins', () => {
    hold(sure({ kent: 2, cola: 1 }));
    see(sure({ kent: 2, cola: 1, tea: 1 }));
    addAllShown();
    expect(useBasketStore.getState().basket).toEqual([]);
  });

  it('keep their rows while a hand covers one that was added', () => {
    hold(sure(all));
    addShown(kent);
    const before = shown();
    hold(sure({ cola: 3 }), 300);
    expect(shown()).toBe(before);
    hold(sure({ cola: 3 }));
    expect(shown()).toMatchObject({ kind: 'product', id: 'cola', reason: 'waiting' });
    expect(offered('cola')).toBe(3);
  });

  it('offer one more of a product on the list that was added', () => {
    hold(sure(all));
    addShown(kent);
    hold(sure({ kent: 3, cola: 3 }));
    expect(waitingIn(shown())).toEqual(['kent', 'cola']);
    expect([offered('kent'), offered('cola')]).toEqual([1, 3]);
  });

  it('do not redraw the card of a product whose number stays', () => {
    hold(sure(all));
    const card = shown();
    hold(sure({ kent: 3, cola: 3 }));
    expect(shown()).toBe(card);
    expect(offered('kent')).toBe(3);
  });
});
