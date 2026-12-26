import { getLocales } from 'expo-localization';
import { create } from 'zustand';

import { currencyOrDefault, findCurrency, type Currency } from '@/shop';
import { loadCurrencyCode, openDatabase, storeCurrencyCode } from '@/storage';

type CurrencyStore = Readonly<{ currency: Currency }>;

const useCurrencyStore = create<CurrencyStore>(() => ({ currency: currencyOrDefault(null) }));

const loadCurrency = async (): Promise<void> => {
  const database = await openDatabase();
  const stored = findCurrency(await loadCurrencyCode(database));
  if (stored !== undefined) {
    useCurrencyStore.setState({ currency: stored });
    return;
  }
  const [{ currencyCode }] = getLocales();
  const currency = currencyOrDefault(currencyCode);
  // Kept from the first start: the phone's region can change later, and the prices would not follow.
  await storeCurrencyCode(database, currency.code);
  useCurrencyStore.setState({ currency });
};

export { loadCurrency, useCurrencyStore };
