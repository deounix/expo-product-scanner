import { ProductScanner, type ProductPhoto } from 'expo-product-scanner';

import { type PhotoState, type Product } from '@/shop';
import {
  discardPicture,
  discardTakenPhotos,
  discardTeachingPhotos,
  filesOf,
  hasTeachingPhoto,
  keepCutOut,
  keepTeachingPhoto,
  listPhoto,
  loadLesson,
  loadPhotos,
  openDatabase,
  photoState,
  savedPhotoUri,
  storeProduct,
  type StoredPhoto,
  type TaughtPhoto,
} from '@/storage';
import {
  inTurn,
  refreshBasket,
  reloadScanner,
  show,
  teachProduct,
  usableVersions,
  withListedPicture,
} from '@/store';

import { learnOtherViews } from './photoUpkeep';

type SavedPhoto = Readonly<{
  id: number;
  /** Null when the file did not come along to a new phone. What the camera learnt from it did. */
  uri: string | null;
  /** False when nothing is on it, or when it can never be compared with what the camera sees. */
  isUseful: boolean;
}>;

const loadSavedPhotos = async (productId: string): Promise<readonly SavedPhoto[]> => {
  const photos = await loadPhotos(await openDatabase(), usableVersions, productId);
  return photos.map((photo) => {
    const uri = savedPhotoUri(photo);
    // One that an earlier model described is read again as long as there is a file.
    return {
      id: photo.id,
      uri,
      isUseful: photo.isUsable || (!photo.showsNothing && uri !== null),
    };
  });
};

type PhotoChange = Readonly<{
  added: readonly ProductPhoto[];
  removedIds: readonly number[];
}>;

/** Adds photos to those the product has, except for the ones to remove. */
const saveTaughtProduct = (product: Product, change: PhotoChange): Promise<void> => {
  const teaching = inTurn(() => teach(withListedPicture(product), change));
  void teaching.then(learnOtherViews, () => undefined);
  return teaching;
};

/** A photo teaches as well without its cut-out, which can be made again later. */
const cutOutOf = async (
  { cutOut }: ProductPhoto,
  picture: string,
): Promise<TaughtPhoto['cutOut']> => {
  if (cutOut === null) return { file: null };
  try {
    return { file: await keepCutOut(cutOut, picture) };
  } catch (error) {
    console.warn('Keeping a cut-out failed', error);
    return null;
  }
};

const keepPhoto = async (photo: ProductPhoto): Promise<TaughtPhoto> => {
  const picture = await keepTeachingPhoto(photo.uri);
  return {
    embedding: photo.embedding,
    picture,
    cutOut: await cutOutOf(photo, picture),
  };
};

/**
 * The first photo on the phone. The listed one stays while it is all that is left of its photo, and
 * goes with it, or the strip would show it for the photo after.
 */
const pictureToList = (
  listed: string | null,
  before: readonly StoredPhoto[],
  kept: readonly StoredPhoto[],
  taken: readonly TaughtPhoto[],
): string | null => {
  const files = [...filesOf(kept), ...taken.map(({ picture }) => picture)];
  const first = files.find(hasTeachingPhoto) ?? null;
  const own =
    before.find(({ teachingPhoto }) => teachingPhoto !== null && teachingPhoto === listed) ??
    before.find(({ listPicture }) => listPicture !== null);
  if (own === undefined) return first ?? listed;
  if (!kept.includes(own)) return first;
  // Earlier versions listed a cut-out, under another name.
  const isCutOut = own.teachingPhoto !== null && own.teachingPhoto !== listed;
  return isCutOut || hasTeachingPhoto(own.teachingPhoto) ? (first ?? listed) : listed;
};

const stateOf = (kept: readonly StoredPhoto[], added: number): PhotoState => {
  const usable = kept.filter(({ isUsable }) => isUsable).length;
  const empty = kept.filter(({ showsNothing }) => showsNothing).length;
  return photoState(kept.length + added, usable + added, empty);
};

const teach = async (product: Product, { added, removedIds }: PhotoChange): Promise<void> => {
  const database = await openDatabase();
  const { modelVersion } = ProductScanner;
  const before = await loadPhotos(database, usableVersions, product.id);
  const kept = before.filter(({ id }) => !removedIds.includes(id));
  const photos = stateOf(kept, added.length);
  const taken: TaughtPhoto[] = [];
  let { picture } = product;
  try {
    for (const photo of added) taken.push(await keepPhoto(photo));
    picture = pictureToList(product.picture, before, kept, taken);
    if (picture !== null && picture !== product.picture) await listPhoto(picture);
    const known = await loadLesson(database, usableVersions, product.id, removedIds);
    const embeddings = [...known.embeddings, ...taken.map(({ embedding }) => embedding)];
    await teachProduct(product.id, { embeddings, views: known.views });
    const change = { modelVersion, taken, removedIds };
    await storeProduct(database, { ...product, picture, photos }, change);
  } catch (error) {
    if (picture !== null && picture !== product.picture) discardPicture(picture);
    discardTeachingPhotos(taken.map((photo) => photo.picture));
    await reloadScanner();
    throw error;
  }
  const taught: Product = { ...product, picture, photos };
  show(taught);
  refreshBasket(taught);
  if (product.picture !== null && picture !== product.picture) discardPicture(product.picture);
  discardTeachingPhotos(filesOf(before.filter(({ id }) => removedIds.includes(id))));
  discardTakenPhotos(added);
};

export { loadSavedPhotos, saveTaughtProduct, type PhotoChange, type SavedPhoto };
