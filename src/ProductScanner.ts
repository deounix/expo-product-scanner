import { NativeModule, requireNativeModule } from 'expo';

import { type Candidate, type ProductPhoto, type TaughtProduct } from './types';

declare class ProductScannerModule extends NativeModule<Record<never, never>> {
  /** Changes whenever photos should be described again. */
  readonly modelVersion: string;
  /** Earlier versions whose embeddings can still be compared with new ones. */
  readonly comparableVersions: readonly string[];
  /** Loads the model. Until then the camera reads barcodes but recognises no products. */
  prepare(): Promise<void>;
  /**
   * Describes a saved square photo again after a model change. Unlike `takePhoto`, it does not reject
   * when there is nothing in the photo.
   */
  describePhoto(uri: string): Promise<ProductPhoto>;
  /**
   * Describes a saved photo as it would look with the product turned, leaned or in dim light. Takes a
   * second or so, more on a warm phone, and the camera keeps looking meanwhile. Rejects like
   * `takePhoto` when there is nothing in it.
   */
  describeViews(uri: string): Promise<Uint8Array>;
  /** Replaces everything the scanner knows. Resolves with the ids of those it could not read. */
  loadProducts(products: readonly TaughtProduct[]): Promise<readonly string[]>;
  putProduct(product: TaughtProduct): Promise<void>;
  removeProduct(productId: string): Promise<void>;
  /**
   * The taught product these photos look so much like that it may be the same one. Leaves out
   * `exceptId`, the product they were taken for.
   */
  closestTo(embeddings: readonly Uint8Array[], exceptId: string | null): Promise<Candidate | null>;
  /** Lets the same product be reported again. */
  scanNext(): void;
  /** Draws a tick on a product in the camera picture, if it is still lit there. */
  showAdded(productId: string): void;
  /** Stays quiet about a barcode until it has been out of view for a second. */
  skipBarcode(code: string): void;
  requestCameraAccess(): Promise<boolean>;
}

const ProductScanner: ProductScannerModule =
  requireNativeModule<ProductScannerModule>('ProductScanner');

export { ProductScanner };
