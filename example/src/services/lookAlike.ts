import { ProductScanner, type ProductPhoto } from 'expo-product-scanner';

import { type Product } from '@/shop';
import { useProductStore } from '@/store';

/** The product these photos may show already. Null if there is none, or if comparing them fails. */
const findLookAlike = async (
  photos: readonly ProductPhoto[],
  exceptId: string | null,
): Promise<Product | null> => {
  try {
    const embeddings = photos.map(({ embedding }) => embedding);
    const closest = await ProductScanner.closestTo(embeddings, exceptId);
    if (closest === null) return null;
    return useProductStore.getState().catalogue.byId.get(closest.productId) ?? null;
  } catch (error) {
    console.warn('Comparing the photos with other products failed', error);
    return null;
  }
};

export { findLookAlike };
