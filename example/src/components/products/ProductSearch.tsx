import { useState, type FC } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { searchProducts, type Product } from '@/shop';
import { spacing, typography } from '@/theme';

import { Button } from '../Button';
import { TextField } from '../TextField';
import { ProductRow } from './ProductRow';

interface ProductSearchProps {
  readonly products: readonly Product[];
  readonly autoFocus?: boolean;
  readonly onChoose: (product: Product) => void;
  readonly onNew: () => void;
}

const ProductSearch: FC<ProductSearchProps> = ({
  products,
  autoFocus = false,
  onChoose,
  onNew,
}) => {
  const [query, setQuery] = useState<string>('');
  const { bottom } = useSafeAreaInsets();

  return (
    <View style={styles.screen}>
      <TextField
        label="Name or barcode"
        value={query}
        onChangeText={setQuery}
        autoFocus={autoFocus}
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
      />
      <FlatList
        data={searchProducts(products, query)}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => <ProductRow product={item} onPress={onChoose} />}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListEmptyComponent={
          <Text style={[typography.body, styles.empty]}>
            {query === '' ? 'No products yet. Add the first one.' : `Nothing called “${query}”.`}
          </Text>
        }
        contentContainerStyle={styles.list}
      />
      <Button
        kind="outline"
        label="New product"
        onPress={onNew}
        style={{ marginBottom: Math.max(bottom, spacing.l) }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: spacing.l, paddingTop: spacing.m, gap: spacing.s },
  list: { paddingBottom: spacing.l },
  empty: { paddingVertical: spacing.xl },
});

export { ProductSearch };
