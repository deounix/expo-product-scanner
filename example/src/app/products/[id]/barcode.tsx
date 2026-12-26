import { router } from 'expo-router';
import { useState, type FC } from 'react';

import { BarcodeStep, WithProduct } from '@/components';
import { saveBarcode } from '@/services';
import { type Product } from '@/shop';

interface BarcodeChangeProps {
  readonly product: Product;
}

const BarcodeChange: FC<BarcodeChangeProps> = ({ product }) => {
  const [saving, setSaving] = useState<boolean>(false);

  const save = async (barcode: string | null): Promise<void> => {
    setSaving(true);
    if (await saveBarcode(product, barcode)) router.back();
    else setSaving(false);
  };

  return (
    <BarcodeStep
      productId={product.id}
      onBarcode={(code) => void save(code)}
      skipLabel={product.barcode === null ? 'It has no barcode' : 'Remove the barcode'}
      onSkip={() => void save(null)}
      saving={saving}
    />
  );
};

const ProductBarcodeScreen: FC = () => (
  <WithProduct>{(product) => <BarcodeChange product={product} />}</WithProduct>
);

export { ProductBarcodeScreen as default };
