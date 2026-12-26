import type * as Scanner from 'expo-product-scanner';
import { ProductScanner } from 'expo-product-scanner';

import { changeCurrency, finishSavedPhotos, learnOtherViews, saveTaughtProduct } from '@/services';
import { catalogueOf, currencyOrDefault, type Product } from '@/shop';
import {
  filesOf,
  keepTeachingPhoto,
  loadLesson,
  loadLessons,
  loadPhotos,
  loadPhotosWithoutViews,
  loadProducts,
  loadProductsListedOtherwise,
  loadUnfinishedPhotos,
  markAsEmpty,
  savedPhotoUri,
  storeProduct,
  storeViews,
} from '@/storage';

import { useCurrencyStore } from '../currencyStore';
import { deleteProduct, saveProduct, useProductStore } from '../productStore';

jest.mock('expo-product-scanner', () => ({
  ...jest.requireActual<typeof Scanner>('expo-product-scanner'),
  ProductScanner: {
    modelVersion: 'model-3',
    comparableVersions: [],
    describePhoto: jest.fn<Promise<Scanner.ProductPhoto>, [string]>(),
    describeViews: jest.fn<Promise<Uint8Array>, [string]>(),
    loadProducts: jest.fn<Promise<readonly string[]>, [readonly Scanner.TaughtProduct[]]>(),
    putProduct: jest.fn<Promise<void>, [Scanner.TaughtProduct]>(),
    removeProduct: jest.fn<Promise<void>, [string]>(),
  },
}));
jest.mock('@/storage');

const milk: Product = {
  id: 'milk',
  name: 'Milk',
  pricing: { kind: 'item', price: 129 },
  barcode: null,
  picture: null,
  photos: 'outdated',
};
const cola: Product = { ...milk, id: 'cola', name: 'Cola', photos: 'taught' };
const photo: Scanner.ProductPhoto = {
  uri: 'photo.jpg',
  cutOut: null,
  embedding: new Uint8Array(768),
};

let stored: ReadonlyMap<string, Product>;
let known: Set<string>;
const later = (): Promise<void> => new Promise<void>((done) => setTimeout(done, 5));

/** Loading everything takes a moment, as it does on a phone. */
beforeEach(() => {
  jest.clearAllMocks();
  stored = new Map([[milk.id, milk]]);
  known = new Set([milk.id]);
  useProductStore.setState({ catalogue: catalogueOf([milk]) });
  useCurrencyStore.setState({ currency: currencyOrDefault('USD') });

  const scanner = jest.mocked(ProductScanner);
  scanner.describePhoto.mockResolvedValue(photo);
  scanner.loadProducts.mockImplementation(async (products) => {
    await later();
    known = new Set(products.map(({ id }) => id));
    return [];
  });
  scanner.putProduct.mockImplementation(async ({ id }) => {
    known.add(id);
  });
  scanner.removeProduct.mockImplementation(async (id) => {
    known.delete(id);
  });

  jest.mocked(savedPhotoUri).mockReturnValue('photo.jpg');
  jest.mocked(keepTeachingPhoto).mockResolvedValue('kept.jpg');
  jest.mocked(loadPhotos).mockResolvedValue([]);
  jest.mocked(filesOf).mockReturnValue([]);
  jest.mocked(loadLesson).mockResolvedValue({ embeddings: [], views: [] });
  jest.mocked(loadUnfinishedPhotos).mockResolvedValue([
    {
      id: 1,
      productId: 'milk',
      teachingPhoto: null,
      listPicture: null,
      isOutdated: true,
      needsCutOut: false,
    },
  ]);
  jest.mocked(loadPhotosWithoutViews).mockResolvedValue([]);
  jest.mocked(loadProductsListedOtherwise).mockResolvedValue([]);
  jest.mocked(loadLessons).mockImplementation(async () => {
    const taught = new Map(
      [...stored.keys()].map((id) => [id, { embeddings: [photo.embedding], views: [] }]),
    );
    await later();
    return taught;
  });
  jest.mocked(loadProducts).mockImplementation(async () => {
    const products = [...stored.values()];
    await later();
    return products;
  });
  jest.mocked(storeProduct).mockImplementation(async (_, product) => {
    stored = new Map(stored).set(product.id, product);
  });
});

type Watched = Readonly<{
  mock: Readonly<{ calls: readonly unknown[] }>;
  mockClear: () => void;
}>;

describe('while the old photos are read again', () => {
  /** Makes the change when `read` has what is stored, but nobody has used it yet. */
  const justAfter = async (read: Watched, change: () => Promise<void>): Promise<void> => {
    read.mockClear();
    const refreshing = finishSavedPhotos();
    while (read.mock.calls.length === 0) await new Promise((done) => setImmediate(done));
    await Promise.all([refreshing, change()]);
  };

  it('a new product is not forgotten', async () => {
    await justAfter(jest.mocked(loadLessons), () =>
      saveTaughtProduct(cola, { added: [photo], removedIds: [] }),
    );
    expect([...known]).toEqual(['milk', 'cola']);
    expect(useProductStore.getState().catalogue.byId.has('cola')).toBe(true);
  });

  it('a new price is not taken back', async () => {
    const dearer: Product = { ...milk, pricing: { kind: 'item', price: 139 } };
    await justAfter(jest.mocked(loadProducts), () => saveProduct(dearer));
    expect(useProductStore.getState().catalogue.byId.get('milk')).toEqual(dearer);
  });

  it('prices follow a new currency', async () => {
    await justAfter(jest.mocked(loadProducts), () => changeCurrency(currencyOrDefault('JOD')));
    expect(useProductStore.getState().catalogue.byId.get('milk')?.pricing).toEqual({
      kind: 'item',
      price: 1290,
    });
  });
});

it('goes on after a change that failed', async () => {
  jest.mocked(ProductScanner.removeProduct).mockRejectedValueOnce(new Error('no scanner'));
  await expect(deleteProduct(milk)).rejects.toThrow('no scanner');
  await saveProduct(cola);
  expect([...useProductStore.getState().catalogue.byId.keys()]).toEqual(['milk', 'cola']);
});

describe('the other views of the photos', () => {
  const front = { id: 1, productId: 'milk', picture: 'front.jpg' };
  const back = { id: 2, productId: 'milk', picture: 'back.jpg' };
  const views = new Uint8Array(24);
  const lesson = { embeddings: [photo.embedding], views: [views] };
  const describeViews = jest.mocked(ProductScanner.describeViews);

  beforeEach(() => {
    jest.mocked(loadPhotosWithoutViews).mockResolvedValueOnce([front, back]);
    jest.mocked(loadLesson).mockResolvedValue(lesson);
    describeViews.mockResolvedValue(views);
  });

  it('are described once a product is saved, and taught one by one', async () => {
    await saveTaughtProduct(cola, { added: [photo], removedIds: [] });
    jest.mocked(ProductScanner.putProduct).mockClear();
    await learnOtherViews();
    expect(storeViews).toHaveBeenCalledTimes(2);
    expect(storeViews).toHaveBeenLastCalledWith(undefined, back, 'model-3', views);
    expect(ProductScanner.putProduct).toHaveBeenCalledTimes(2);
    expect(ProductScanner.putProduct).toHaveBeenLastCalledWith({ id: 'milk', ...lesson });
    expect(ProductScanner.loadProducts).not.toHaveBeenCalled();
  });

  it('can fail for one photo without losing the others', async () => {
    jest.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
    describeViews.mockRejectedValueOnce(new Error('unreadable'));
    await learnOtherViews();
    expect(storeViews).toHaveBeenCalledTimes(1);
    expect(storeViews).toHaveBeenCalledWith(undefined, back, 'model-3', views);
    expect(markAsEmpty).not.toHaveBeenCalled();
  });

  it('are not made of an empty counter, which no longer stands for the product', async () => {
    const nothing = Object.assign(new Error('nothing'), { code: 'ERR_NOTHING_IN_SQUARE' });
    describeViews.mockRejectedValue(nothing);
    jest
      .mocked(loadLesson)
      .mockResolvedValueOnce(lesson)
      .mockResolvedValueOnce({ embeddings: [], views: [] });
    jest.mocked(markAsEmpty).mockImplementation(async () => {
      stored = new Map([['milk', milk]]);
    });
    useProductStore.setState({ catalogue: catalogueOf([{ ...milk, photos: 'taught' }]) });
    await learnOtherViews();
    expect(markAsEmpty).toHaveBeenLastCalledWith(undefined, back);
    expect(storeViews).not.toHaveBeenCalled();
    expect(ProductScanner.putProduct).toHaveBeenCalledWith({ id: 'milk', ...lesson });
    expect(known).toEqual(new Set());
    expect(useProductStore.getState().catalogue.byId.get('milk')?.photos).toBe('outdated');
  });
});
