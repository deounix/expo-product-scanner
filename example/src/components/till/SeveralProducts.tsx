import { type FC } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnouncement } from '@/hooks';
import { type Product } from '@/shop';
import { useTillStore } from '@/store';
import { spacing, typography } from '@/theme';
import { canAddTogether, listLayout, piecesOf } from '@/utils';

import { ListActions } from './ListActions';
import { ProductCard } from './ProductCard';
import { ProductChoice } from './ProductChoice';

const SOMETHING_ELSE: string = 'Something else is there. It could be:';
const SETTLE_MS: number = 700;

interface SeveralProductsProps {
  readonly products: readonly Product[];
  /** Ids of those in the basket. */
  readonly added: readonly string[];
  /** Things beside them that the camera is not sure about, each with what it could be. */
  readonly doubtful: readonly (readonly Product[])[];
  readonly onAdd: (product: Product) => void;
  readonly onWeigh: (product: Product) => void;
  readonly onDismiss: () => void;
}

/** "Seen: 2 Cola, 1 Milk. Something else is there. It could be: Tea" */
const useSpokenList = ({
  products,
  added,
  doubtful,
}: Pick<SeveralProductsProps, 'products' | 'added' | 'doubtful'>): string => {
  const seen = useTillStore(({ packs }) =>
    products
      .filter(({ id }) => !added.includes(id))
      .map(({ id, name, pricing }) =>
        pricing.kind === 'item' ? `${piecesOf(packs.get(id))} ${name}` : name,
      )
      .join(', '),
  );
  const others = doubtful.map(
    (choices) => `${SOMETHING_ELSE} ${choices.map(({ name }) => name).join(', ')}`,
  );
  return [seen === '' ? 'Already in the basket' : `Seen: ${seen}`, ...others].join('. ');
};

/** Unlike the choices, these are all there, so each one can go into the basket. */
const SeveralProducts: FC<SeveralProductsProps> = ({
  products,
  added,
  doubtful,
  onAdd,
  onWeigh,
  onDismiss,
}) => {
  const { columns, narrow } = listLayout(useWindowDimensions(), useSafeAreaInsets());
  useAnnouncement(useSpokenList({ products, added, doubtful }), SETTLE_MS);
  return (
    <View style={styles.panel}>
      <ScrollView
        alwaysBounceVertical={false}
        style={styles.panel}
        contentContainerStyle={styles.list}
      >
        <View style={styles.cards}>
          {products.map((product) => (
            <View key={product.id} style={columns === 2 ? styles.half : styles.whole}>
              <ProductCard
                product={product}
                added={added.includes(product.id)}
                withOthers={canAddTogether(products)}
                narrow={narrow}
                onAdd={onAdd}
                onWeigh={onWeigh}
              />
            </View>
          ))}
        </View>
        {doubtful.map((choices) => (
          <View key={choices.map(({ id }) => id).join()} style={styles.doubtful}>
            <Text style={typography.strong}>{SOMETHING_ELSE}</Text>
            {choices.map((product) => (
              <ProductChoice key={product.id} product={product} onAdd={onAdd} onWeigh={onWeigh} />
            ))}
          </View>
        ))}
      </ScrollView>
      <ListActions
        products={products}
        added={added}
        doubtful={doubtful.length}
        onDismiss={onDismiss}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { flex: 1 },
  list: { paddingHorizontal: spacing.m, paddingBottom: spacing.s },
  cards: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  whole: { width: '100%' },
  half: { width: '49%' },
  doubtful: { marginTop: spacing.m, gap: spacing.s },
});

export { SeveralProducts };
