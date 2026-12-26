import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type FC } from 'react';
import { Alert } from 'react-native';

import { ProductSearch } from '@/components';
import { saveBarcode } from '@/services';
import { type Product } from '@/shop';
import { showChosen, useProductStore } from '@/store';

const showOnTill = (product: Product): void => {
  showChosen(product);
  router.dismissTo('/');
};

const giveBarcode = async (product: Product, barcode: string): Promise<void> => {
  if (await saveBarcode(product, barcode)) showOnTill(product);
};

const chooseFor = (product: Product, barcode: string): void => {
  if (product.barcode === null) {
    void giveBarcode(product, barcode);
    return;
  }
  Alert.alert(
    `Replace the barcode of ${product.name}?`,
    `Till then no longer knows ${product.barcode}. If you sell both packs, add this one as a new product instead.`,
    [
      { text: 'Keep the old one', style: 'cancel' },
      { text: 'Replace it', onPress: (): void => void giveBarcode(product, barcode) },
    ],
  );
};

/** With a barcode nobody knows yet, which goes on the product that is chosen. */
const FindScreen: FC = () => {
  const { barcode } = useLocalSearchParams<{ barcode?: string }>();
  const products = [...useProductStore((store) => store.catalogue).byId.values()];
  return (
    <>
      {barcode !== undefined && <Stack.Screen options={{ title: 'Which product is it?' }} />}
      <ProductSearch
        products={products}
        autoFocus
        onChoose={(product) => {
          if (barcode === undefined) showOnTill(product);
          else chooseFor(product, barcode);
        }}
        onNew={() =>
          router.replace({
            pathname: '/products/new',
            params: barcode === undefined ? {} : { barcode },
          })
        }
      />
    </>
  );
};

export { FindScreen as default };
