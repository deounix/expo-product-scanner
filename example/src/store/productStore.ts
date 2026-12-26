import { create } from 'zustand';

import { ProductScanner } from 'expo-product-scanner';

import { catalogueOf, withoutProduct, withProduct, type Catalogue, type Product } from '@/shop';
import {
  discardPicture,
  discardTeachingPhotos,
  eraseProduct,
  filesOf,
  loadLessons,
  loadPhotos,
  loadProducts,
  openDatabase,
  storeProduct,
  type Lesson,
} from '@/storage';

import { refreshBasket } from './basketStore';

type ProductStore = Readonly<{ catalogue: Catalogue }>;

const useProductStore = create<ProductStore>(() => ({ catalogue: catalogueOf([]) }));

const usableVersions: readonly string[] = [
  ProductScanner.modelVersion,
  ...ProductScanner.comparableVersions,
];

const show = (product: Product): void => {
  useProductStore.setState(({ catalogue }) => ({ catalogue: withProduct(catalogue, product) }));
};

const loadCatalogue = async (): Promise<void> => {
  const products = await loadProducts(await openDatabase(), usableVersions);
  useProductStore.setState({ catalogue: catalogueOf(products) });
};

let lastTurn: Promise<unknown> = Promise.resolve();

/** Whoever loads everything again must not overwrite what is being saved meanwhile. */
const inTurn = (change: () => Promise<void>): Promise<void> => {
  const turn = lastTurn.then(change, change);
  lastTurn = turn;
  return turn;
};

/** Makes the scanner know exactly what is stored. */
const reloadScanner = async (): Promise<void> => {
  const lessons = await loadLessons(await openDatabase(), usableVersions);
  const unreadable = await ProductScanner.loadProducts(
    [...lessons].map(([id, lesson]) => ({ id, ...lesson })),
  );
  if (unreadable.length > 0) {
    console.error('The scanner could not read the photos of these products', unreadable);
  }
};

const teachScanner = (): Promise<void> => inTurn(reloadScanner);

/** A screen may have opened before an old photo was read again, and still have the old picture. */
const withListedPicture = (product: Product): Product => {
  const listed = useProductStore.getState().catalogue.byId.get(product.id);
  if (listed === undefined) return product;
  return { ...product, picture: listed.picture, photos: listed.photos };
};

/** Quick, however large the shop is. */
const teachProduct = (id: string, lesson: Lesson): Promise<void> => {
  if (lesson.embeddings.length === 0) return ProductScanner.removeProduct(id);
  return ProductScanner.putProduct({ id, ...lesson });
};

const saveProduct = (product: Product): Promise<void> =>
  inTurn(async () => {
    const saved = withListedPicture(product);
    await storeProduct(await openDatabase(), saved, null);
    show(saved);
    refreshBasket(saved);
  });

const deleteProduct = (product: Product): Promise<void> =>
  inTurn(() => forget(withListedPicture(product)));

const forget = async ({ id, picture }: Product): Promise<void> => {
  const photos = await loadPhotos(await openDatabase(), usableVersions, id);
  try {
    await ProductScanner.removeProduct(id);
    await eraseProduct(await openDatabase(), id);
  } catch (error) {
    await reloadScanner();
    throw error;
  }
  useProductStore.setState(({ catalogue }) => ({ catalogue: withoutProduct(catalogue, id) }));
  if (picture !== null) discardPicture(picture);
  discardTeachingPhotos(filesOf(photos));
};

export {
  deleteProduct,
  inTurn,
  loadCatalogue,
  reloadScanner,
  saveProduct,
  show,
  teachProduct,
  teachScanner,
  usableVersions,
  useProductStore,
  withListedPicture,
};
