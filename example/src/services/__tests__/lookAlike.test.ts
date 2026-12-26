import { ProductScanner, type Candidate, type ProductPhoto } from 'expo-product-scanner';

import { catalogueOf, type Product } from '@/shop';
import { useProductStore } from '@/store';

import { findLookAlike } from '../lookAlike';

jest.mock('expo-product-scanner', () => ({
  ProductScanner: {
    closestTo: jest.fn<Promise<Candidate | null>, [readonly Uint8Array[], string | null]>(),
    comparableVersions: [],
  },
}));
jest.mock('@/storage');

const cola: Product = {
  id: 'cola',
  name: 'Cola 330 ml',
  pricing: { kind: 'item', price: 150 },
  barcode: null,
  picture: null,
  photos: 'taught',
};
const photo: ProductPhoto = { uri: 'photo.jpg', cutOut: null, embedding: new Uint8Array(768) };
const closestTo = jest.mocked(ProductScanner.closestTo);

beforeEach(() => useProductStore.setState({ catalogue: catalogueOf([cola]) }));

it('finds the product that new photos look like', async () => {
  closestTo.mockResolvedValueOnce({ productId: 'cola', score: 0.9 });
  expect(await findLookAlike([photo, photo], 'milk')).toBe(cola);
  expect(closestTo).toHaveBeenCalledWith([photo.embedding, photo.embedding], 'milk');
});

it('does not hold up the lesson when there is none, or when comparing fails', async () => {
  closestTo.mockResolvedValueOnce(null);
  expect(await findLookAlike([photo], null)).toBeNull();
  jest.spyOn(console, 'warn').mockImplementationOnce(() => undefined);
  closestTo.mockRejectedValueOnce(new Error('wrong size'));
  expect(await findLookAlike([photo], null)).toBeNull();
});
