import { router } from 'expo-router';
import { type FC } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button, ProductForm, ProductPicture, WithProduct } from '@/components';
import { type PhotoState, type Product } from '@/shop';
import { deleteProduct, saveProduct } from '@/store';
import { spacing, typography } from '@/theme';

const photoAdvice = (photos: PhotoState): string => {
  switch (photos) {
    case 'taught':
      return 'The camera knows this product.';
    case 'outdated':
      return 'The camera can’t use all of the old photos any more. Add some new ones.';
    case 'none':
      return 'The camera doesn’t know what this looks like yet.';
  }
};

const deleteAndLeave = async (product: Product): Promise<void> => {
  try {
    await deleteProduct(product);
    router.back();
  } catch (error) {
    console.error('Deleting a product failed', error);
    Alert.alert(`${product.name} wasn’t deleted`, 'Try again.');
  }
};

const confirmDelete = (product: Product): void => {
  Alert.alert(`Delete ${product.name}?`, 'Its photos and price are deleted too.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: (): void => void deleteAndLeave(product) },
  ]);
};

interface EditProductProps {
  readonly product: Product;
}

const EditProduct: FC<EditProductProps> = ({ product }) => {
  const { id, name, pricing, barcode, photos } = product;

  return (
    <ProductForm
      productId={id}
      saved={{ name, pricing }}
      saveLabel="Save changes"
      onSave={async (entered) => {
        await saveProduct({ ...product, ...entered });
        router.back();
      }}
    >
      <View style={styles.section}>
        <View style={styles.photos}>
          <ProductPicture product={product} size={72} />
          <Text style={[typography.body, styles.advice]}>{photoAdvice(photos)}</Text>
        </View>
        <Button
          kind="outline"
          label={photos === 'none' ? 'Take photos' : 'Add or remove photos'}
          onPress={() => router.push({ pathname: '/products/[id]/photos', params: { id } })}
        />
      </View>
      <View style={styles.section}>
        <Text style={typography.body}>
          {barcode === null ? 'No barcode' : `Barcode ${barcode}`}
        </Text>
        <Button
          kind="outline"
          label={barcode === null ? 'Scan its barcode' : 'Change barcode'}
          onPress={() => router.push({ pathname: '/products/[id]/barcode', params: { id } })}
        />
      </View>
      <Button kind="removal" label="Delete product" onPress={() => confirmDelete(product)} />
    </ProductForm>
  );
};

const EditProductScreen: FC = () => (
  <WithProduct>{(product) => <EditProduct product={product} />}</WithProduct>
);

const styles = StyleSheet.create({
  section: { gap: spacing.m },
  photos: { flexDirection: 'row', alignItems: 'center', gap: spacing.m },
  advice: { flex: 1 },
});

export { EditProductScreen as default };
