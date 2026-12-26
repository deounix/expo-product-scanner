import { catalogueOf, currencyOrDefault, type Product } from '@/shop';
import { storeCurrency } from '@/storage';
import { useCurrencyStore, useProductStore } from '@/store';

import { changeCurrency } from '../changeCurrency';

jest.mock('expo-product-scanner', () => ({ ProductScanner: { comparableVersions: [] } }));
jest.mock('@/storage');

const milk: Product = {
  id: 'milk',
  name: 'Milk',
  pricing: { kind: 'item', price: 129 },
  barcode: null,
  picture: null,
  photos: 'none',
};
const figs: Product = { ...milk, id: 'figs', pricing: { kind: 'weight', price: 800 } };
const bread: Product = { ...milk, id: 'bread', pricing: { kind: 'typed' } };

it('keeps how each product is sold', async () => {
  useCurrencyStore.setState({ currency: currencyOrDefault('USD') });
  useProductStore.setState({ catalogue: catalogueOf([milk, figs, bread]) });
  const dinar = currencyOrDefault('JOD');
  await changeCurrency(dinar);
  expect(storeCurrency).toHaveBeenCalledWith(undefined, dinar, [
    { id: 'milk', price: 1290 },
    { id: 'figs', price: 8000 },
  ]);
  expect(
    [...useProductStore.getState().catalogue.byId.values()].map(({ pricing }) => pricing),
  ).toEqual([{ kind: 'item', price: 1290 }, { kind: 'weight', price: 8000 }, { kind: 'typed' }]);
});
