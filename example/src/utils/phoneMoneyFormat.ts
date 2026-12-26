import { getLocales } from 'expo-localization';

import { moneyFormat, type Currency, type MoneyFormat } from '@/shop';

/** Outside a component, where `useMoney` cannot be used. */
const phoneMoneyFormat = (currency: Currency): MoneyFormat => {
  const [{ languageTag }] = getLocales();
  return moneyFormat(languageTag, currency);
};

export { phoneMoneyFormat };
