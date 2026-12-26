import { ProductScanner, type Candidate, type Sighting } from 'expo-product-scanner';

import { catalogueOf, quantityOf, type PricedProduct } from '@/shop';
import { waitingIn, type Shown } from '@/utils';

import { emptyBasket, removeFromBasket, useBasketStore } from '../basketStore';
import { useProductStore } from '../productStore';
import {
  addShown,
  clearForNextCustomer,
  dismissShown,
  scanAgain,
  see,
  sell,
  showChosen,
  unlessTooSoon,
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

const COLA_CODE: string = '4006381333931';
const NEW_CODE: string = '73513537';

const cola: PricedProduct = {
  id: 'cola',
  name: 'Cola',
  pricing: { kind: 'item', price: 150 },
  barcode: COLA_CODE,
  picture: null,
  photos: 'taught',
};
const milk: PricedProduct = { ...cola, id: 'milk', name: 'Milk', barcode: null };
const bread: PricedProduct = { ...milk, id: 'bread', name: 'Bread', photos: 'none' };
const tea: PricedProduct = { ...milk, id: 'tea', name: 'Tea' };

const EMPTY: Sighting = { kind: 'empty', hint: null };
const STRANGER: Sighting = { kind: 'unknown', hint: null };
const candidates = (ids: readonly string[]): readonly Candidate[] =>
  ids.map((productId) => ({ productId, score: 0.9 }));
const sure = (...ids: readonly string[]): Sighting => ({
  kind: 'sure',
  products: candidates(ids).map((candidate) => ({ ...candidate, count: 1 })),
  doubtful: [],
});
const unsure = (...ids: readonly string[]): Sighting => ({
  kind: 'unsure',
  choices: candidates(ids),
});

const FRAME_MS: number = 120;
const GONE_AFTER_MS: number = 1000;

/**
 * What the phone reports: a barcode once while it stays in view, and looks only when they change. A
 * skipped barcode does not hide the looks.
 */
class Camera {
  private code: string | null = null;
  private codeSeenAt = -GONE_AFTER_MS;
  private readonly skipped = new Map<string, number>();
  private lastWord = '';

  readonly startOver = (): void => {
    this.code = null;
    this.codeSeenAt = -GONE_AFTER_MS;
    this.lastWord = '';
  };

  readonly skip = (code: string): void => {
    this.skipped.set(code, performance.now());
    if (code === this.code) this.code = null;
  };

  hold(frames: number, looks: Sighting, code: string | null = null): void {
    for (let frame = 0; frame < frames; frame += 1) this.look(looks, code);
  }

  private look(looks: Sighting, code: string | null): void {
    jest.advanceTimersByTime(FRAME_MS);
    const now = performance.now();
    if (now - this.codeSeenAt >= GONE_AFTER_MS) this.code = null;
    if (code !== null && this.isSkipped(code, now)) {
      this.skipped.set(code, now);
    } else if (code !== null) {
      this.codeSeenAt = now;
      if (code === this.code) return;
      this.code = code;
      this.lastWord = '';
      see({ kind: 'barcode', code });
      return;
    }
    const word = JSON.stringify(looks);
    if (this.code !== null || word === this.lastWord) return;
    this.lastWord = word;
    see(looks);
  }

  private isSkipped(code: string, now: number): boolean {
    return now - (this.skipped.get(code) ?? -Infinity) < GONE_AFTER_MS;
  }
}

let camera: Camera;
const shown = (): Shown => useTillStore.getState().shown;
const inBasket = (id: string): number => quantityOf(useBasketStore.getState().basket, id);

beforeEach(() => {
  jest.useFakeTimers();
  jest.advanceTimersByTime(10_000);
  camera = new Camera();
  jest.mocked(ProductScanner.scanNext).mockImplementation(camera.startOver);
  jest.mocked(ProductScanner.skipBarcode).mockImplementation(camera.skip);
  useTillStore.setState(useTillStore.getInitialState());
  useBasketStore.setState(useBasketStore.getInitialState());
  useProductStore.setState({ catalogue: catalogueOf([cola, milk, bread, tea]) });
});

afterEach(() => jest.useRealTimers());

describe('a card that was not added, when something else is held up', () => {
  it('offers both after a scan', () => {
    camera.hold(5, sure('cola'), COLA_CODE);
    camera.hold(50, sure('milk'));
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['cola', 'milk'] });
  });

  it('offers both after a product was picked by name or taught', () => {
    showChosen(bread);
    scanAgain();
    camera.hold(50, EMPTY);
    expect(shown()).toMatchObject({ kind: 'product', id: 'bread' });
    camera.hold(50, sure('milk'));
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['bread', 'milk'] });
  });

  it('offers all of them when the camera is not sure about the next one', () => {
    camera.hold(5, sure('cola'), COLA_CODE);
    camera.hold(20, unsure('milk', 'bread'));
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['cola', 'milk', 'bread'] });
  });

  it('keeps the picked one on offer however often the camera loses the other', () => {
    showChosen(bread);
    scanAgain();
    for (let i = 0; i < 5; i += 1) {
      camera.hold(4, sure('milk'));
      camera.hold(4, EMPTY);
    }
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['bread', 'milk'] });
    addShown(milk);
    expect(inBasket('milk')).toBe(1);
    expect(shown().kind).toBe('added');
  });

  it('shows none of the choices again once all are turned down', () => {
    showChosen(bread);
    camera.hold(4, sure('milk'));
    camera.hold(4, EMPTY);
    camera.hold(4, sure('milk'));
    dismissShown();
    expect(shown()).toEqual({ kind: 'nothing' });
  });

  it('lists both when both are in view', () => {
    camera.hold(5, sure('cola'), COLA_CODE);
    camera.hold(30, sure('cola', 'milk'));
    expect(shown()).toEqual({ kind: 'several', ids: ['cola', 'milk'], added: [] });
  });
});

describe('a product turned down while its barcode stays in view', () => {
  it('does not replace the one picked by name instead, even if it was sold before', () => {
    camera.hold(5, sure('cola'), COLA_CODE);
    addShown(cola);
    camera.hold(5, sure('cola'), COLA_CODE);
    expect(shown()).toMatchObject({ id: 'cola', reason: 'seenAgain' });
    dismissShown();
    showChosen(bread);
    scanAgain();
    camera.hold(5, sure('cola'), COLA_CODE);
    expect(shown()).toMatchObject({ kind: 'product', id: 'bread' });
  });

  it('does not replace it after a list was turned down either', () => {
    camera.hold(5, sure('cola', 'milk'));
    camera.hold(5, sure('cola', 'milk'), COLA_CODE);
    expect(shown().kind).toBe('several');
    dismissShown();
    showChosen(bread);
    scanAgain();
    camera.hold(5, sure('cola', 'milk'), COLA_CODE);
    expect(shown()).toMatchObject({ kind: 'product', id: 'bread' });
  });
});

describe('several products, not all of them added', () => {
  beforeEach(() => camera.hold(5, sure('cola', 'milk')));

  it('stay listed when one is taken away', () => {
    camera.hold(5, sure('cola'));
    expect(shown()).toEqual({ kind: 'several', ids: ['cola', 'milk'], added: [] });
    addShown(cola);
    camera.hold(5, EMPTY);
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
  });

  it('keep the last one on offer next to whatever comes', () => {
    addShown(cola);
    camera.hold(5, EMPTY);
    camera.hold(5, sure('bread'));
    expect(shown()).toEqual({ kind: 'several', ids: ['milk', 'bread'], added: [] });
    camera.hold(5, unsure('cola'));
    expect(shown()).toMatchObject({ kind: 'several', ids: ['milk', 'bread'] });
  });

  it('are joined by a scanned one', () => {
    addShown(cola);
    camera.hold(5, EMPTY);
    camera.hold(5, EMPTY, COLA_CODE);
    expect(shown()).toEqual({ kind: 'several', ids: ['cola', 'milk'], added: [] });
  });

  it('come back after an unknown barcode was dealt with', () => {
    camera.hold(5, EMPTY, NEW_CODE);
    expect(shown()).toMatchObject({ kind: 'newBarcode', code: NEW_CODE });
    dismissShown();
    expect(shown()).toEqual({ kind: 'several', ids: ['cola', 'milk'], added: [] });

    camera.hold(10, EMPTY);
    camera.hold(5, EMPTY, NEW_CODE);
    sell({ kind: 'typed', id: 'o', productId: null, name: 'Other item', amount: 350 });
    expect(shown()).toEqual({ kind: 'several', ids: ['cola', 'milk'], added: [] });
  });

  it('can be added one right after the other, but not twice by a double tap', () => {
    addShown(cola);
    jest.advanceTimersByTime(100);
    addShown(cola);
    addShown(milk);
    expect([inBasket('cola'), inBasket('milk')]).toEqual([1, 1]);
  });

  describe('while the camera is not sure about the next one', () => {
    beforeEach(() => {
      addShown(cola);
      camera.hold(5, EMPTY);
      camera.hold(5, unsure('bread', 'tea'));
      expect(shown()).toMatchObject({ kind: 'choices', ids: ['milk', 'bread', 'tea'] });
    });

    it('come back after another choice was added', () => {
      addShown(bread);
      expect(inBasket('bread')).toBe(1);
      expect(shown()).toMatchObject({ kind: 'product', id: 'milk', reason: 'waiting' });
    });

    it('are listed with the next one that is certain', () => {
      camera.hold(5, sure('tea'));
      expect(shown()).toMatchObject({ kind: 'several', ids: ['milk', 'tea'], added: [] });
    });

    it('stay when another barcode is scanned', () => {
      camera.hold(5, EMPTY, COLA_CODE);
      expect(shown()).toMatchObject({ kind: 'several', ids: ['cola', 'milk'] });
    });

    it('come back after an unknown barcode was skipped', () => {
      camera.hold(5, EMPTY, NEW_CODE);
      dismissShown();
      expect(shown()).toMatchObject({ kind: 'product', id: 'milk', reason: 'waiting' });
    });

    it('stay when the camera then recognises them', () => {
      camera.hold(5, sure('milk'));
      camera.hold(5, sure('bread'));
      expect(shown()).toMatchObject({ kind: 'several', ids: ['milk', 'bread'] });
    });
  });

  it('stay after their own barcode was scanned behind an unknown one', () => {
    addShown(milk);
    camera.hold(5, EMPTY);
    camera.hold(5, EMPTY, NEW_CODE);
    camera.hold(5, EMPTY, COLA_CODE);
    camera.hold(12, sure('bread'));
    expect(shown()).toMatchObject({ kind: 'several', ids: ['cola', 'bread'] });
  });

  it('are not lost when an amount is added twice by a double tap', () => {
    addShown(cola);
    camera.hold(5, EMPTY);
    camera.hold(5, EMPTY, NEW_CODE);
    const amount = {
      kind: 'typed',
      id: 'o',
      productId: null,
      name: 'Other item',
      amount: 350,
    } as const;
    sell(amount);
    sell(amount);
    expect(useBasketStore.getState().basket).toHaveLength(2);
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk', reason: 'waiting' });
  });

  it('make room for a doubtful one once all are added', () => {
    camera.hold(5, unsure('bread', 'cola'));
    addShown(cola);
    addShown(milk);
    camera.hold(5, unsure('bread', 'cola'));
    expect(shown()).toEqual({ kind: 'choices', ids: ['bread', 'cola'] });
  });
});

describe('products that were sold and pass the camera again', () => {
  const sellAlone = (product: PricedProduct): void => {
    camera.hold(5, sure(product.id));
    addShown(product);
    camera.hold(5, EMPTY);
  };

  it('can be added again, but do not stay, as when they go into the bag', () => {
    sellAlone(cola);
    sellAlone(milk);
    sellAlone(bread);
    camera.hold(5, sure('cola', 'milk'));
    expect(shown()).toMatchObject({ kind: 'several', ids: ['cola', 'milk'] });
    expect(waitingIn(shown())).toEqual([]);

    camera.hold(5, EMPTY);
    expect(shown()).toMatchObject({ kind: 'added', name: 'Bread' });
    camera.hold(5, sure('tea'));
    expect(shown()).toMatchObject({ kind: 'product', id: 'tea' });
  });

  it('do not stay after a hand covered their list', () => {
    camera.hold(5, sure('cola', 'milk'));
    addShown(cola);
    addShown(milk);
    camera.hold(5, EMPTY);
    camera.hold(5, sure('cola', 'milk'));
    camera.hold(5, EMPTY);
    expect(shown()).toMatchObject({ kind: 'added', name: 'Milk' });
  });

  it('leave only the one that was not added when the list comes back', () => {
    camera.hold(5, sure('cola', 'milk'));
    addShown(cola);
    camera.hold(5, EMPTY, NEW_CODE);
    dismissShown();
    camera.hold(12, sure('cola', 'milk'));
    expect(shown()).toMatchObject({ kind: 'several', ids: ['milk', 'cola'], added: ['cola'] });
    camera.hold(5, EMPTY);
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
  });

  it('do not stay on the list of a scanned one', () => {
    sellAlone(milk);
    camera.hold(5, sure('cola'), COLA_CODE);
    camera.hold(12, sure('cola', 'milk'));
    expect(shown()).toMatchObject({ kind: 'several', ids: ['cola', 'milk'], added: ['milk'] });
    camera.hold(5, EMPTY);
    expect(shown()).toMatchObject({ kind: 'product', id: 'cola' });
  });

  it('are new again for the next customer', () => {
    sellAlone(cola);
    emptyBasket();
    clearForNextCustomer();
    scanAgain();
    camera.hold(5, sure('cola', 'milk'));
    expect(waitingIn(shown())).toEqual(['cola', 'milk']);
  });
});

describe('loose pieces that were sold together', () => {
  const seenPieces = (count: number, ...others: readonly string[]): Sighting => ({
    kind: 'sure',
    products: [
      { productId: 'apples', score: 0.9, count },
      ...others.map((productId) => ({ productId, score: 0.9, count: 1 })),
    ],
    doubtful: [],
  });
  const apples: PricedProduct = {
    ...milk,
    id: 'apples',
    name: 'Apples',
    pricing: { kind: 'weight', price: 249 },
  };
  const line = { id: 'a', productId: 'apples', name: 'Apples' };

  beforeEach(() => {
    useProductStore.setState({ catalogue: catalogueOf([cola, milk, apples]) });
  });

  it.each([
    { ...line, kind: 'weight', price: 249, unit: 'kg', weight: 620 } as const,
    { ...line, kind: 'typed', amount: 150 } as const,
  ])('do not stay on offer on their way into the bag, $kind', (sold) => {
    camera.hold(10, seenPieces(3));
    sell(sold);
    camera.hold(10, EMPTY);
    camera.hold(10, sure('cola'));
    addShown(cola);
    camera.hold(10, seenPieces(3, 'cola'));
    expect(waitingIn(shown())).toEqual([]);
    camera.hold(10, EMPTY);
    expect(shown().kind).toBe('added');
  });
});

describe('a product the camera took for another one', () => {
  beforeEach(() => {
    camera.hold(5, sure('cola'));
    dismissShown();
    showChosen(milk);
    scanAgain();
  });

  it('does not come back beside the one picked instead', () => {
    camera.hold(5, sure('cola'));
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
    camera.hold(5, unsure('cola', 'bread'));
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['milk', 'bread'] });
  });

  it('does not come back when the camera wavers between the two', () => {
    camera.hold(5, sure('milk'));
    camera.hold(5, sure('cola'));
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
  });

  it('does not come back either when the picked one is turned down too', () => {
    camera.hold(5, sure('cola'));
    dismissShown();
    expect(shown()).toEqual({ kind: 'nothing' });
  });

  it('is offered again after the next sale', () => {
    camera.hold(5, sure('cola'));
    addShown(milk);
    camera.hold(5, sure('cola'));
    expect(shown()).toMatchObject({ kind: 'product', id: 'cola' });
    showChosen(bread);
    camera.hold(5, EMPTY);
    camera.hold(5, sure('cola'));
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['bread', 'cola'] });
  });

  it('is offered again once something else was held up', () => {
    camera.hold(5, sure('bread'));
    camera.hold(5, sure('cola'));
    expect(shown()).toMatchObject({ kind: 'choices', ids: ['milk', 'cola'] });
  });

  it('can still be picked itself', () => {
    dismissShown();
    showChosen(cola);
    scanAgain();
    camera.hold(5, sure('cola', 'tea'));
    expect(shown()).toMatchObject({ kind: 'several', ids: ['cola', 'tea'] });
  });
});

describe('a product taken out of the basket again', () => {
  beforeEach(() => {
    camera.hold(5, sure('milk'));
    addShown(milk);
    camera.hold(5, EMPTY);
    expect(shown().kind).toBe('added');
    removeFromBasket('line-' + mockLines);
    scanAgain();
  });

  it('is no longer shown as added', () => {
    camera.hold(5, EMPTY);
    expect(shown().kind).not.toBe('added');
  });

  it('keeps its card like any other when it is put down', () => {
    camera.hold(5, sure('milk'));
    camera.hold(5, EMPTY);
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
  });
});

it('says an amount was added only while that very line is in the basket', () => {
  const amount = { kind: 'typed', productId: null, amount: 350 } as const;
  sell({ ...amount, id: 'rope', name: 'Rope' });
  sell({ ...amount, id: 'bread', name: 'Bread' });
  scanAgain();
  expect(shown()).toMatchObject({ kind: 'added', name: 'Bread' });
  removeFromBasket('bread');
  scanAgain();
  expect(shown()).toEqual({ kind: 'nothing' });
});

it('still says a piece was added when it joined a line', () => {
  for (let i = 0; i < 2; i += 1) {
    camera.hold(5, sure('milk'));
    addShown(milk);
  }
  camera.hold(5, EMPTY);
  scanAgain();
  expect(inBasket('milk')).toBe(2);
  expect(shown()).toMatchObject({ kind: 'added', id: 'milk' });
});

it('forgets what was added, also in a list, once the basket is emptied', () => {
  camera.hold(5, sure('cola', 'milk'));
  addShown(cola);
  emptyBasket();
  scanAgain();
  expect(shown()).toEqual({ kind: 'several', ids: ['cola', 'milk'], added: [] });
});

it('has no empty card for a product that was deleted meanwhile', () => {
  camera.hold(5, sure('milk'));
  useProductStore.setState({ catalogue: catalogueOf([cola]) });
  scanAgain();
  expect(shown()).toEqual({ kind: 'nothing' });
});

it('does not take the second half of a double tap on Add for a tap on the next button', () => {
  const openProducts = jest.fn<void, []>();
  camera.hold(5, sure('milk'));
  camera.hold(5, EMPTY);
  addShown(milk);
  jest.advanceTimersByTime(150);
  unlessTooSoon(openProducts);
  expect(openProducts).not.toHaveBeenCalled();

  see(EMPTY);
  jest.advanceTimersByTime(150);
  unlessTooSoon(openProducts);
  expect(openProducts).toHaveBeenCalledTimes(1);
});

describe('a label whose price was typed', () => {
  const sellLabel = (id: string): void =>
    sell({ kind: 'typed', id, productId: null, name: 'Other item', amount: 350 });

  beforeEach(() => {
    camera.hold(5, EMPTY, NEW_CODE);
    sellLabel('first');
  });

  it('is not asked about again, however long it stays in view', () => {
    camera.hold(60, EMPTY, NEW_CODE);
    expect(shown()).toMatchObject({ kind: 'added', name: 'Other item' });
  });

  it('is asked about on the next pack that has the same one', () => {
    camera.hold(10, EMPTY);
    camera.hold(5, EMPTY, NEW_CODE);
    expect(shown()).toMatchObject({ kind: 'newBarcode', code: NEW_CODE });
  });

  it('does not hide a product that is recognised by its looks', () => {
    camera.hold(5, sure('milk'), NEW_CODE);
    expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
  });
});

describe('something the camera does not know', () => {
  it('takes away the card of the product before it', () => {
    camera.hold(5, sure('milk'));
    camera.hold(5, STRANGER);
    expect(shown()).toEqual({ kind: 'stranger' });
    camera.hold(5, EMPTY);
    expect(shown()).toEqual({ kind: 'nothing' });
  });

  it('leaves alone what was scanned, picked or is still to be added', () => {
    camera.hold(5, EMPTY, COLA_CODE);
    camera.hold(15, STRANGER);
    expect(shown()).toMatchObject({ kind: 'product', id: 'cola' });
    addShown(cola);
    camera.hold(5, sure('milk', 'tea'));
    addShown(milk);
    camera.hold(5, STRANGER);
    expect(shown()).toMatchObject({ kind: 'product', id: 'tea', reason: 'waiting' });
  });
});

it('keeps a second pack of the same product on offer after it was put down', () => {
  camera.hold(5, sure('milk'));
  addShown(milk);
  camera.hold(5, EMPTY);
  camera.hold(5, sure('milk'));
  camera.hold(5, EMPTY);
  expect(shown()).toMatchObject({ kind: 'product', id: 'milk', reason: 'seen' });
  addShown(milk);
  expect(inBasket('milk')).toBe(2);
});

describe('a thing the camera is not sure about beside a product', () => {
  const milkAndMore: Sighting = {
    kind: 'sure',
    products: [{ productId: 'milk', score: 0.9, count: 1 }],
    doubtful: [candidates(['cola', 'tea'])],
  };

  beforeEach(() => {
    camera.hold(5, sure('milk'));
    camera.hold(5, milkAndMore);
  });

  it('is still on offer after the product was added', () => {
    addShown(milk);
    camera.hold(5, milkAndMore);
    expect(shown()).toMatchObject({ added: ['milk'], beside: [['cola', 'tea']] });
    jest.advanceTimersByTime(300);
    addShown(tea);
    expect([inBasket('milk'), inBasket('tea')]).toEqual([1, 1]);
  });

  it('ignores a tap that lands as it comes up', () => {
    camera.hold(3, sure('milk'));
    see(milkAndMore);
    addShown(cola);
    expect(inBasket('cola')).toBe(0);
  });

  it('is turned down together with the product', () => {
    dismissShown();
    expect(shown()).toEqual({ kind: 'nothing' });
    camera.hold(5, sure('milk'));
    expect(shown()).toEqual({ kind: 'nothing' });
  });
});

it('offers a product that was turned down again once the picked one has left', () => {
  camera.hold(5, sure('cola'));
  dismissShown();
  showChosen(milk);
  scanAgain();
  camera.hold(5, EMPTY);
  camera.hold(5, sure('cola'));
  expect(shown()).toMatchObject({ kind: 'product', id: 'milk' });
  camera.hold(5, EMPTY);
  camera.hold(5, sure('cola'));
  expect(shown()).toMatchObject({ kind: 'choices', ids: ['milk', 'cola'] });
});
