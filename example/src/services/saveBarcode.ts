import { Alert } from 'react-native';

import { type Product } from '@/shop';
import { saveProduct } from '@/store';

/** Resolves with whether it was saved. When it was not, the user has been told. */
const saveBarcode = async (product: Product, barcode: string | null): Promise<boolean> => {
  try {
    await saveProduct({ ...product, barcode });
    return true;
  } catch (error) {
    console.error('Saving a barcode failed', error);
    Alert.alert('The barcode wasn’t saved', 'Try again.');
    return false;
  }
};

export { saveBarcode };
