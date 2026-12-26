import { router } from 'expo-router';
import { type FC } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { hasPrice, type Catalogue, type Product } from '@/shop';
import { addShown, dismissShown, unlessTooSoon, useProductStore, useTillStore } from '@/store';
import { spacing } from '@/theme';
import { addedIn, besideOn, listedOn, type Shown } from '@/utils';

import { LookingPanel } from './LookingPanel';
import { NewBarcode } from './NewBarcode';
import { ProductChoices } from './ProductChoices';
import { ProductTag } from './ProductTag';
import { SeveralProducts } from './SeveralProducts';

const tagged = (shown: Shown, { byId }: Catalogue): Product | null => {
  if (shown.kind !== 'product' || shown.beside !== undefined) return null;
  return byId.get(shown.id) ?? null;
};

const chosen = (ids: readonly string[], { byId }: Catalogue): readonly Product[] =>
  ids.map((id) => byId.get(id)).filter((product) => product !== undefined);

/** For the weight, or for a price that is not fixed. */
const openNumberPad = ({ id }: Product): void => {
  unlessTooSoon(() => router.push({ pathname: '/sell/[id]', params: { id } }));
};

const dismiss = (): void => {
  unlessTooSoon(dismissShown);
};

const add = (product: Product): void => {
  if (hasPrice(product)) addShown(product);
  else openNumberPad(product);
};

interface WithoutTagProps {
  readonly shown: Shown;
  readonly catalogue: Catalogue;
}

const Several: FC<WithoutTagProps> = ({ shown, catalogue }) => (
  <SeveralProducts
    products={chosen(listedOn(shown), catalogue)}
    added={addedIn(shown)}
    doubtful={besideOn(shown).map((choices) => chosen(choices, catalogue))}
    onAdd={add}
    onWeigh={openNumberPad}
    onDismiss={dismiss}
  />
);

const Message: FC<WithoutTagProps> = ({ shown, catalogue }) => {
  switch (shown.kind) {
    case 'choices':
      return (
        <ProductChoices
          products={chosen(shown.ids, catalogue)}
          onAdd={add}
          onWeigh={openNumberPad}
          onDismiss={dismiss}
        />
      );
    case 'product':
    case 'several':
      return null;
    case 'newBarcode':
      return <NewBarcode code={shown.code} onDismiss={dismiss} />;
    case 'nothing':
    case 'added':
    case 'stranger':
      return <LookingPanel shown={shown} />;
  }
};

/** Whether it is a list, of which only the products scroll. */
const isList = (shown: Shown): boolean =>
  shown.kind === 'several' || (shown.kind === 'product' && shown.beside !== undefined);

const SightingPanel: FC = () => {
  const shown = useTillStore((store) => store.shown);
  const catalogue = useProductStore((store) => store.catalogue);
  const product = tagged(shown, catalogue);

  return (
    <View style={styles.panel}>
      <ProductTag
        product={product}
        added={addedIn(shown).length > 0}
        onAdd={add}
        onWeigh={openNumberPad}
        onDismiss={dismiss}
      />
      {isList(shown) && <Several shown={shown} catalogue={catalogue} />}
      <ScrollView
        alwaysBounceVertical={false}
        style={product === null && !isList(shown) ? styles.panel : styles.hidden}
        contentContainerStyle={styles.content}
      >
        <Message shown={shown} catalogue={catalogue} />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { flex: 1 },
  hidden: { display: 'none' },
  content: { flexGrow: 1, padding: spacing.m },
});

export { SightingPanel };
