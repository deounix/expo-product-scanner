import { loadCurrencyCode, storeCurrencyCode } from '@/storage';

import { loadCurrency, useCurrencyStore } from '../currencyStore';

jest.mock('@/storage');
jest.mock('expo-localization', () => ({
  getLocales: (): readonly Readonly<{ currencyCode: string }>[] => [{ currencyCode: 'JPY' }],
}));

const stored = jest.mocked(loadCurrencyCode);
const store = jest.mocked(storeCurrencyCode);

beforeEach(() => store.mockClear());

it('keeps the currency of the phone from the first start', async () => {
  stored.mockResolvedValue(null);
  await loadCurrency();
  expect(useCurrencyStore.getState().currency.code).toBe('JPY');
  expect(store).toHaveBeenCalledWith(undefined, 'JPY');
});

it('does not follow the phone once a currency is stored', async () => {
  stored.mockResolvedValue('USD');
  await loadCurrency();
  expect(useCurrencyStore.getState().currency.code).toBe('USD');
  expect(store).not.toHaveBeenCalled();
});
