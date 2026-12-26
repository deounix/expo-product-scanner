import { isNothingInSquare, ProductScanner } from 'expo-product-scanner';

import {
  discardPicture,
  discardTemporaryPhotos,
  discardUnnamedFiles,
  filesOf,
  hasTeachingPhoto,
  keepCutOut,
  keepListedPhoto,
  listPhoto,
  loadFileNames,
  loadLesson,
  loadPhotos,
  loadPhotosWithoutViews,
  loadProductsListedOtherwise,
  loadUnfinishedPhotos,
  markAsEmpty,
  openDatabase,
  replacePicture,
  savedPhotoUri,
  storeCutOut,
  storeEmbedding,
  storeTeachingPhoto,
  storeViews,
  type PhotoWithoutViews,
  type UnfinishedPhoto,
} from '@/storage';
import {
  inTurn,
  loadCatalogue,
  reloadScanner,
  show,
  teachProduct,
  usableVersions,
  useProductStore,
} from '@/store';

const listAsTaken = async (productId: string): Promise<void> => {
  const product = useProductStore.getState().catalogue.byId.get(productId);
  const listed = product?.picture ?? null;
  if (product === undefined || listed === null) return;
  const database = await openDatabase();
  const files = filesOf(await loadPhotos(database, usableVersions, productId));
  const photo = files.find(hasTeachingPhoto);
  if (photo === undefined || files.includes(listed)) return;
  await listPhoto(photo);
  await replacePicture(database, productId, listed, photo);
  show({ ...product, picture: photo });
  discardPicture(listed);
};

/** Older versions of the app listed a cut-out instead of the photo. This works without the model. */
const listPhotosAsTaken = async (): Promise<void> => {
  for (const id of await loadProductsListedOtherwise(await openDatabase())) {
    try {
      await inTurn(() => listAsTaken(id));
    } catch (error) {
      console.warn('Listing a photo as it was taken failed', error);
    }
  }
};

/** Once after the start. Whatever is being saved then has its turn before or after. */
const tidyFiles = (): Promise<void> =>
  inTurn(async () => {
    const { photos, pictures } = await loadFileNames(await openDatabase());
    discardUnnamedFiles(photos, pictures);
  });

/** The photo itself, if it is still on the phone. */
const originalOf = async (photo: UnfinishedPhoto): Promise<string | null> => {
  const { id, productId, teachingPhoto, listPicture } = photo;
  if (teachingPhoto !== null) return hasTeachingPhoto(teachingPhoto) ? teachingPhoto : null;
  const product = useProductStore.getState().catalogue.byId.get(productId);
  if (listPicture === null || product?.picture !== listPicture) return null;
  await keepListedPhoto(listPicture);
  await storeTeachingPhoto(await openDatabase(), id, listPicture);
  return listPicture;
};

/** In turn, so that the photo cannot be deleted halfway. Whatever is cut short is done over. */
const keepBoth = async (photo: UnfinishedPhoto, cutOut: string | null): Promise<void> => {
  const teachingPhoto = await originalOf(photo);
  if (teachingPhoto === null) return;
  const kept = cutOut === null ? null : await keepCutOut(cutOut, teachingPhoto);
  const { modelVersion } = ProductScanner;
  await storeCutOut(await openDatabase(), { id: photo.id, teachingPhoto }, modelVersion, kept);
};

const photoToRead = ({ isOutdated, ...photo }: UnfinishedPhoto): string | null => {
  const { teachingPhoto } = photo;
  // Without the original there is nothing to cut out: the listed picture may be a cut-out itself.
  const isLost = teachingPhoto !== null && !hasTeachingPhoto(teachingPhoto);
  return isLost && !isOutdated ? null : savedPhotoUri(photo);
};

/** Resolves with whether the scanner has something new to learn. */
const finish = async (photo: UnfinishedPhoto): Promise<boolean> => {
  const uri = photoToRead(photo);
  if (uri === null) return false;
  let hasNews = false;
  try {
    const { embedding, cutOut } = await ProductScanner.describePhoto(uri);
    try {
      if (photo.isOutdated) {
        // First, because a full phone may have no room for the rest.
        const database = await openDatabase();
        await storeEmbedding(database, photo.id, ProductScanner.modelVersion, embedding);
        hasNews = true;
      }
      if (photo.needsCutOut) await inTurn(() => keepBoth(photo, cutOut));
    } finally {
      if (cutOut !== null) discardTemporaryPhotos([cutOut]);
    }
  } catch (error) {
    console.warn('Reading a saved photo again failed', error);
  }
  return hasNews;
};

/** After an app update, describes and cuts out saved photos the way new ones are. */
const finishSavedPhotos = async (): Promise<void> => {
  await listPhotosAsTaken();
  const photos = await loadUnfinishedPhotos(await openDatabase(), ProductScanner.modelVersion);
  let hasNews = false;
  for (const photo of photos) {
    if (await finish(photo)) hasNews = true;
  }
  if (!hasNews) return;
  await inTurn(async () => {
    await reloadScanner();
    await loadCatalogue();
  });
};

/** Null when there is nothing in the photo. Older versions of the app could save an empty counter. */
const viewsOf = async (uri: string): Promise<Uint8Array | null> => {
  try {
    return await ProductScanner.describeViews(uri);
  } catch (error) {
    if (isNothingInSquare(error)) return null;
    throw error;
  }
};

const learnFrom = async (photo: PhotoWithoutViews): Promise<void> => {
  const uri = savedPhotoUri({ teachingPhoto: photo.picture, listPicture: null });
  if (uri === null) return;
  try {
    const views = await viewsOf(uri);
    const database = await openDatabase();
    if (views === null) await markAsEmpty(database, photo);
    else await storeViews(database, photo, ProductScanner.modelVersion, views);
    await inTurn(async () => {
      await teachProduct(
        photo.productId,
        await loadLesson(database, usableVersions, photo.productId),
      );
      if (views === null) await loadCatalogue();
    });
  } catch (error) {
    console.warn('Describing a photo from other sides failed', error);
  }
};

const learnFromAll = async (): Promise<void> => {
  const photos = await loadPhotosWithoutViews(await openDatabase(), ProductScanner.modelVersion);
  for (const photo of photos) await learnFrom(photo);
};

let learning: Promise<void> = Promise.resolve();

/**
 * Lets the camera also know products that lie another way round, lean or stand in dim light. It takes
 * seconds for each product, so nobody waits for it. What is cut short goes on at the next start.
 */
const learnOtherViews = (): Promise<void> => {
  learning = learning.then(learnFromAll).catch((error: unknown) => {
    console.error('Describing photos from other sides failed', error);
  });
  return learning;
};

export { finishSavedPhotos, learnOtherViews, tidyFiles };
