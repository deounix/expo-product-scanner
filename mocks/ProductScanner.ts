import { type FC } from 'react';

import { type Candidate, type ProductPhoto } from 'expo-product-scanner';

const modelVersion: string = 'mock';
const comparableVersions: readonly string[] = [];

const prepare = async (): Promise<void> => {};

const describePhoto = async (uri: string): Promise<ProductPhoto> => ({
  uri,
  cutOut: null,
  embedding: new Uint8Array(768),
});

const describeViews = async (): Promise<Uint8Array> => new Uint8Array();

const loadProducts = async (): Promise<readonly string[]> => [];

const putProduct = async (): Promise<void> => {};

const removeProduct = async (): Promise<void> => {};

const closestTo = async (): Promise<Candidate | null> => null;

const scanNext = (): void => {};

const showAdded = (): void => {};

const skipBarcode = (): void => {};

const requestCameraAccess = async (): Promise<boolean> => true;

const View: FC = () => null;

export {
  closestTo,
  comparableVersions,
  describePhoto,
  describeViews,
  loadProducts,
  modelVersion,
  prepare,
  putProduct,
  removeProduct,
  requestCameraAccess,
  scanNext,
  showAdded,
  skipBarcode,
  View,
};
