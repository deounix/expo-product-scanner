import { Alert } from 'react-native';

import { useBasketStore } from '@/store';

/** The basket holds prices in the current currency and weight unit, so neither can change under it. */
const refuseDuringSale = (reason: string): boolean => {
  if (useBasketStore.getState().basket.length === 0) return false;
  Alert.alert('Finish this sale first', reason);
  return true;
};

export { refuseDuringSale };
