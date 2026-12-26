import { ProductScanner, type Sighting } from 'expo-product-scanner';

import { catalogueOf, type PricedProduct } from '@/shop';

import { useBasketStore } from '../basketStore';
import { useProductStore } from '../productStore';
import {
  addShown,
  clearForNextCustomer,
  dismissShown,
  see,
  sell,
  showChosen,
  useTillStore,
} from '../tillStore';
import { useWeightUnitStore } from '../weightUnitStore';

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

const cola: PricedProduct = {
  id: 'cola',
  name: 'Cola',
  pricing: { kind: 'item', price: 150 },
  barcode: '4006381333931',
  picture: null,
  photos: 'none',
};
const milk: PricedProduct = { ...cola, id: 'milk', name: 'Milk', barcode: null, photos: 'taught' };
const tomatoes: PricedProduct = {
  ...milk,
  id: 'tomatoes',
  name: 'Tomatoes',
  pricing: { kind: 'weight', price: 249 },
};

const NEW_CODE: string = '73513537';

const sure = (...ids: readonly string[]): Sighting => ({
  kind: 'sure',
  products: ids.map((productId) => ({ productId, score: 0.9, count: 1 })),
  doubtful: [],
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useTillStore.setState(useTillStore.getInitialState());
  useBasketStore.setState(useBasketStore.getInitialState());
  useProductStore.setState({ catalogue: catalogueOf([cola, milk, tomatoes]) });
  see({ kind: 'barcode', code: '4006381333931' });
});

afterEach(() => jest.useRealTimers());

it('ignores a tap that lands as the card appears', () => {
  addShown(cola);
  expect(useBasketStore.getState().basket).toEqual([]);

  jest.advanceTimersByTime(300);
  addShown(cola);
  expect(useBasketStore.getState().basket).toHaveLength(1);
  expect(useTillStore.getState().shown.kind).toBe('added');
});

it('has the camera mark a product once for every one that is added', () => {
  addShown(cola);
  expect(ProductScanner.showAdded).not.toHaveBeenCalled();

  jest.advanceTimersByTime(300);
  addShown(cola);
  addShown(cola);
  expect(ProductScanner.showAdded).toHaveBeenCalledTimes(1);
  expect(ProductScanner.showAdded).toHaveBeenCalledWith('cola');
});

it('has nothing to mark for an amount that belongs to no product', () => {
  sell({ id: 'amount', productId: null, name: 'Other', kind: 'typed', amount: 200 });
  expect(useBasketStore.getState().basket).toHaveLength(1);
  expect(ProductScanner.showAdded).not.toHaveBeenCalled();
});

it('takes a tap when the barcode only confirms the product already on show', () => {
  clearForNextCustomer();
  see(sure('cola'));
  jest.advanceTimersByTime(300);
  see({ kind: 'barcode', code: '4006381333931' });
  addShown(cola);
  expect(useTillStore.getState().shown.kind).toBe('added');
});

describe('after an unknown barcode was skipped', () => {
  beforeEach(() => {
    see({ kind: 'barcode', code: NEW_CODE });
    dismissShown();
  });

  it('the scanner stays quiet about it', () => {
    expect(ProductScanner.skipBarcode).toHaveBeenLastCalledWith(NEW_CODE);
    expect(useTillStore.getState().shown).toEqual({ kind: 'nothing' });
  });

  it('lets another barcode replace the picked product', () => {
    showChosen(milk);
    see({ kind: 'barcode', code: '4006381333931' });
    expect(useTillStore.getState().shown).toMatchObject({ kind: 'product', id: 'cola' });
  });

  it('asks about it again when it comes back', () => {
    see({ kind: 'barcode', code: NEW_CODE });
    expect(useTillStore.getState().shown).toEqual({ kind: 'newBarcode', code: NEW_CODE });
  });
});

it('does not show a product again that was turned down by its barcode, until it was away', () => {
  dismissShown();
  expect(ProductScanner.skipBarcode).toHaveBeenLastCalledWith('4006381333931');
  see(sure('cola'));
  expect(useTillStore.getState().shown).toEqual({ kind: 'nothing' });
  see({ kind: 'empty', hint: null });
  see(sure('cola'));
  expect(useTillStore.getState().shown).toMatchObject({ kind: 'product', id: 'cola' });
});

it('shows a product again that was turned down when it had already been taken away', () => {
  see({ kind: 'empty', hint: null });
  dismissShown();
  see(sure('cola'));
  expect(useTillStore.getState().shown).toMatchObject({ kind: 'product', id: 'cola' });
});

it('shows a product again that was turned down from a list after it had left', () => {
  clearForNextCustomer();
  see(sure('cola', 'milk'));
  see(sure('milk'));
  dismissShown();
  expect(useTillStore.getState().shown).toEqual({ kind: 'nothing' });
  see(sure('milk'));
  expect(useTillStore.getState().shown).toEqual({ kind: 'nothing' });
  see(sure('cola'));
  expect(useTillStore.getState().shown).toMatchObject({ kind: 'product', id: 'cola' });
});

it('does not ask again about a guess that was turned down, until it was away', () => {
  const guess: Sighting = { kind: 'guess', choices: [{ productId: 'milk', score: 0.62 }] };
  clearForNextCustomer();
  see(guess);
  expect(useTillStore.getState().shown).toEqual({ kind: 'choices', ids: ['milk'] });
  dismissShown();
  see({ kind: 'unknown', hint: null });
  see(guess);
  expect(useTillStore.getState().shown).toEqual({ kind: 'stranger' });
  see({ kind: 'empty', hint: null });
  see(guess);
  expect(useTillStore.getState().shown).toEqual({ kind: 'choices', ids: ['milk'] });
});

it('shows what the camera recognised while an unknown barcode was on show', () => {
  see({ kind: 'barcode', code: NEW_CODE });
  see(sure('milk'));
  expect(useTillStore.getState().shown.kind).toBe('newBarcode');
  dismissShown();
  expect(useTillStore.getState().shown).toMatchObject({ kind: 'product', id: 'milk' });
});

it('counts a quick tap on another row, but a double tap only once', () => {
  dismissShown();
  see(sure('cola', 'milk'));
  addShown(cola);
  expect(useBasketStore.getState().basket).toEqual([]);

  jest.advanceTimersByTime(300);
  addShown(cola);
  jest.advanceTimersByTime(100);
  addShown(milk);
  jest.advanceTimersByTime(100);
  addShown(cola);
  addShown(milk);
  expect(useBasketStore.getState().basket).toMatchObject([
    { productId: 'cola', quantity: 1 },
    { productId: 'milk', quantity: 1 },
  ]);
  expect(useTillStore.getState().shown).toEqual({
    kind: 'several',
    ids: ['cola', 'milk'],
    added: ['cola', 'milk'],
  });

  jest.advanceTimersByTime(100);
  addShown(cola);
  expect(useBasketStore.getState().basket).toMatchObject([
    { productId: 'cola', quantity: 2 },
    { productId: 'milk', quantity: 1 },
  ]);
});

it('ignores a tap that lands as another product joins the list', () => {
  dismissShown();
  see(sure('cola'));
  jest.advanceTimersByTime(300);
  see(sure('milk', 'cola'));
  addShown(milk);
  expect(useBasketStore.getState().basket).toEqual([]);

  jest.advanceTimersByTime(300);
  see(sure('milk', 'cola', 'tomatoes'));
  addShown(tomatoes);
  expect(useBasketStore.getState().basket).toEqual([]);

  jest.advanceTimersByTime(300);
  addShown(tomatoes);
  expect(useBasketStore.getState().basket).toHaveLength(1);
});

describe('a product sold by weight', () => {
  const seeTomatoes = (): void => {
    see(sure('tomatoes'));
    jest.advanceTimersByTime(300);
  };

  beforeEach(() => {
    dismissShown();
    seeTomatoes();
  });

  it.each(['kg', 'lb'] as const)('goes in as 1 %s with one tap', (unit) => {
    useWeightUnitStore.setState({ unit });
    addShown(tomatoes);
    expect(useBasketStore.getState().basket).toMatchObject([
      { kind: 'weight', productId: 'tomatoes', price: 249, unit, weight: 1000 },
    ]);
    expect(useTillStore.getState().shown).toMatchObject({ kind: 'added', id: 'tomatoes' });
  });

  it('starts at 1 again after another weight was sold', () => {
    const { id: productId, name } = tomatoes;
    sell({ kind: 'weight', id: 'a', productId, name, price: 249, unit: 'kg', weight: 350 });
    seeTomatoes();
    expect(useTillStore.getState().shown).toMatchObject({ kind: 'product', reason: 'seenAgain' });
    addShown(tomatoes);
    expect(useBasketStore.getState().basket).toMatchObject([{ weight: 350 }, { weight: 1000 }]);
  });
});

describe('an amount typed for a barcode nobody knows', () => {
  const label = '2012345003502';

  beforeEach(() => {
    see({ kind: 'barcode', code: label });
    sell({ kind: 'typed', id: 'o', productId: null, name: 'Other item', amount: 350 });
  });

  it('says it was added, and has the scanner stay quiet about that label', () => {
    const added = { kind: 'added', id: null, name: 'Other item', line: 'o', fromLabel: true };
    expect(useTillStore.getState().shown).toEqual(added);
    const [skipped] = jest.mocked(ProductScanner.skipBarcode).mock.invocationCallOrder;
    const [startedOver] = jest.mocked(ProductScanner.scanNext).mock.invocationCallOrder;
    expect(ProductScanner.skipBarcode).toHaveBeenCalledWith(label);
    expect(skipped).toBeLessThan(startedOver ?? 0);
  });

  it('asks about a second pack with the same label', () => {
    see({ kind: 'barcode', code: label });
    expect(useTillStore.getState().shown).toEqual({ kind: 'newBarcode', code: label });
    sell({ kind: 'typed', id: 'p', productId: null, name: 'Other item', amount: 350 });
    expect(useBasketStore.getState().basket).toHaveLength(2);
  });

  it('asks about the next label', () => {
    see({ kind: 'barcode', code: '2012345007500' });
    expect(useTillStore.getState().shown.kind).toBe('newBarcode');
  });
});

it('knows an amount without a label from one with a label', () => {
  dismissShown();
  sell({ kind: 'typed', id: 'o', productId: null, name: 'Other item', amount: 350 });
  expect(useTillStore.getState().shown).toEqual({
    kind: 'added',
    id: null,
    name: 'Other item',
    line: 'o',
  });
});

it('still asks about an unknown barcode that came up while a product was being weighed', () => {
  const { id: productId, name } = tomatoes;
  see({ kind: 'barcode', code: NEW_CODE });
  sell({ kind: 'weight', id: 'a', productId, name, price: 249, unit: 'kg', weight: 350 });
  see({ kind: 'barcode', code: NEW_CODE });
  expect(useTillStore.getState().shown).toEqual({ kind: 'newBarcode', code: NEW_CODE });
});
