import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnouncement } from '@/hooks';
import { type Product } from '@/shop';
import { spacing, typography } from '@/theme';

import { Button } from '../Button';
import { ProductChoice } from './ProductChoice';

interface ProductChoicesProps {
  readonly products: readonly Product[];
  readonly onAdd: (product: Product) => void;
  readonly onWeigh: (product: Product) => void;
  readonly onDismiss: () => void;
}

const ProductChoices: FC<ProductChoicesProps> = ({ products, onAdd, onWeigh, onDismiss }) => {
  const single = products.length === 1;
  const heading = single ? 'Not sure. Is it this one?' : 'Not sure, pick one';
  useAnnouncement(`${heading} ${products.map(({ name }) => name).join(', ')}`);
  return (
    <View style={styles.choices}>
      <Text style={typography.heading}>{heading}</Text>
      <View style={styles.list}>
        {products.map((product) => (
          <ProductChoice key={product.id} product={product} onAdd={onAdd} onWeigh={onWeigh} />
        ))}
      </View>
      <Button kind="plain" label={single ? 'Not this one' : 'None of these'} onPress={onDismiss} />
    </View>
  );
};

const styles = StyleSheet.create({
  choices: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.s },
  list: { gap: spacing.s },
});

export { ProductChoices };
