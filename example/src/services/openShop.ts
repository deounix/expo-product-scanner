import { loadBasket, loadCatalogue, loadCurrency, loadWeightUnit } from '@/store';

import { startScanner } from './startScanner';

type ShopState = 'open' | 'failed';

/** Loads what is stored. The scanner gets ready meanwhile, as the till also works without it. */
const openShop = async (): Promise<ShopState> => {
  try {
    await Promise.all([loadCurrency(), loadWeightUnit(), loadCatalogue()]);
    await loadBasket();
    void startScanner();
    return 'open';
  } catch (error) {
    console.error('Opening the product list failed', error);
    return 'failed';
  }
};

export { openShop, type ShopState };
