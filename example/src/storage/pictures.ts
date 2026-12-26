import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';

import { type ProductPhoto } from 'expo-product-scanner';

// Only the names are stored: iOS moves the documents directory on every app update.
const pictures = new Directory(Paths.document, 'pictures');
/** Several per product, so `plugins/withBackupRules.ts` keeps this folder out of Android's backup. */
const teachingPhotos = new Directory(Paths.document, 'teaching-photos');

/** As the scanner names them on Android and iOS. */
const TEMPORARY_PHOTO: RegExp = /^(product-)?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$/i;

/** A file left behind only takes up space, so failing to delete one is not worth an error. */
const discard = (files: readonly File[]): void => {
  for (const file of files) {
    try {
      if (file.exists) file.delete();
    } catch (error) {
      console.warn('Deleting a photo failed', error);
    }
  }
};

/** Overwrites what an interrupted copy left behind, and leaves nothing behind when it fails. */
const copy = async (from: File, folder: Directory, name: string): Promise<void> => {
  const to = new File(folder, name);
  try {
    folder.create({ idempotent: true, intermediates: true });
    await from.copy(to, { overwrite: true });
  } catch (error) {
    discard([to]);
    throw error;
  }
};

/** The name follows from the photo's, so the two are always deleted together. */
const cutOutName = (photo: string): string => `cut-out-${photo}`;

const pictureUri = (name: string): string => new File(pictures, name).uri;

/** Shows a kept photo in the product list, under the same name. */
const listPhoto = (photo: string): Promise<void> =>
  copy(new File(teachingPhotos, photo), pictures, photo);

/** For photos from the first version of the app, which only the product list had. */
const keepListedPhoto = (picture: string): Promise<void> =>
  copy(new File(pictures, picture), teachingPhotos, picture);

const discardPicture = (name: string): void => {
  discard([new File(pictures, name)]);
};

const keepTeachingPhoto = async (temporaryUri: string): Promise<string> => {
  const name = `${randomUUID()}.jpg`;
  await copy(new File(temporaryUri), teachingPhotos, name);
  return name;
};

const keepCutOut = async (temporaryUri: string, photo: string): Promise<string> => {
  const name = cutOutName(photo);
  await copy(new File(temporaryUri), teachingPhotos, name);
  return name;
};

const hasTeachingPhoto = (name: string | null): name is string =>
  name !== null && new File(teachingPhotos, name).exists;

/** With their cut-outs. */
const discardTeachingPhotos = (names: readonly string[]): void => {
  discard(
    names.flatMap((name) => [
      new File(teachingPhotos, name),
      new File(teachingPhotos, cutOutName(name)),
    ]),
  );
};

const discardTemporaryPhotos = (uris: readonly string[]): void => {
  discard(uris.map((uri) => new File(uri)));
};

/** With their cut-outs, once they are kept elsewhere or dropped. */
const discardTakenPhotos = (photos: readonly ProductPhoto[]): void => {
  discardTemporaryPhotos(
    photos.flatMap(({ uri, cutOut }) => (cutOut === null ? [uri] : [uri, cutOut])),
  );
};

/**
 * Deletes what no product or photo names, left behind when the app was closed while saving. Must not
 * run while something is being saved.
 */
const discardUnnamedFiles = (photos: ReadonlySet<string>, listed: ReadonlySet<string>): void => {
  const kept = new Set([...photos].flatMap((photo) => [photo, cutOutName(photo)]));
  discard(filesIn(teachingPhotos).filter(({ name }) => !kept.has(name)));
  discard(filesIn(pictures).filter(({ name }) => !listed.has(name)));
};

/** Photos that were taken and never saved. Only at the start, when nobody is taking any. */
const discardForgottenPhotos = (): void => {
  discard(filesIn(Paths.cache).filter(({ name }) => TEMPORARY_PHOTO.test(name)));
};

const filesIn = (folder: Directory): readonly File[] =>
  folder.exists ? folder.list().filter((entry) => entry instanceof File) : [];

type PhotoFiles = Readonly<{
  teachingPhoto: string | null;
  listPicture: string | null;
}>;

/** The list picture is a copy of the first photo, and unlike the original it survives a new phone. */
const savedPhotoUri = ({ teachingPhoto, listPicture }: PhotoFiles): string | null => {
  const files = [
    ...(teachingPhoto === null ? [] : [new File(teachingPhotos, teachingPhoto)]),
    ...(listPicture === null ? [] : [new File(pictures, listPicture)]),
  ];
  return files.find(({ exists }) => exists)?.uri ?? null;
};

export {
  discardForgottenPhotos,
  discardPicture,
  discardTakenPhotos,
  discardTeachingPhotos,
  discardTemporaryPhotos,
  discardUnnamedFiles,
  hasTeachingPhoto,
  keepCutOut,
  keepListedPhoto,
  keepTeachingPhoto,
  listPhoto,
  pictureUri,
  savedPhotoUri,
};
