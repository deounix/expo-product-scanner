import { router, Stack } from 'expo-router';
import { useState, type FC } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, ProductSearch } from '@/components';
import { type Product } from '@/shop';
import { useProductStore } from '@/store';
import { colors, spacing } from '@/theme';

const openProduct = ({ id }: Product): void => {
  router.push({ pathname: '/products/[id]', params: { id } });
};

const ProductsScreen: FC = () => {
  const products = [...useProductStore((store) => store.catalogue).byId.values()];
  const outdated = products.filter(({ photos }) => photos === 'outdated');
  const [onlyOutdated, setOnlyOutdated] = useState<boolean>(false);
  const filtered = onlyOutdated && outdated.length > 0;

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Button kind="header" label="Settings" onPress={() => router.push('/settings')} />
          ),
        }}
      />
      {outdated.length > 0 && (
        <Button
          kind="outline"
          label={
            filtered ? 'Show all products' : `Only those that need new photos (${outdated.length})`
          }
          onPress={() => setOnlyOutdated(!filtered)}
          style={styles.outdated}
        />
      )}
      <ProductSearch
        products={filtered ? outdated : products}
        onChoose={openProduct}
        onNew={() => router.push('/products/new')}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  outdated: { marginHorizontal: spacing.l, marginTop: spacing.m },
});

export { ProductsScreen as default };
