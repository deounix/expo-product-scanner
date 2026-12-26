import { router } from 'expo-router';
import { useEffect, useState, type FC } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { type ProductPhoto } from 'expo-product-scanner';

import { Button, PhotoStep, whatIsLost, WithProduct } from '@/components';
import { useAskBeforeLeaving } from '@/hooks';
import {
  findLookAlike,
  loadSavedPhotos,
  saveTaughtProduct,
  type PhotoChange,
  type SavedPhoto,
} from '@/services';
import { type Product } from '@/shop';
import { spacing, typography } from '@/theme';

type Loaded = 'loading' | 'failed' | readonly SavedPhoto[];

const load = async (productId: string): Promise<Loaded> => {
  try {
    return await loadSavedPhotos(productId);
  } catch (error) {
    console.error('Loading the photos of a product failed', error);
    return 'failed';
  }
};

interface FailedProps {
  readonly what: string;
  readonly disabled: boolean;
  readonly onRetry: () => void;
}

const Failed: FC<FailedProps> = ({ what, disabled, onRetry }) => {
  return (
    <View style={styles.failed}>
      <Text style={typography.heading}>{what}</Text>
      <Button label="Try again" disabled={disabled} onPress={onRetry} />
    </View>
  );
};

interface ChangePhotosProps {
  readonly product: Product;
  readonly saved: readonly SavedPhoto[];
}

const ChangePhotos: FC<ChangePhotosProps> = ({ product, saved }) => {
  const [droppedIds, setDroppedIds] = useState<readonly number[]>([]);
  const [unsaved, setUnsaved] = useState<PhotoChange | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  useAskBeforeLeaving(unsaved !== null && !saving, whatIsLost(false, unsaved?.added.length ?? 0));
  const useless = saved.filter(({ isUseful }) => !isUseful);
  const kept = saved.filter(({ id, isUseful }) => isUseful && !droppedIds.includes(id));

  const save = async (change: PhotoChange): Promise<void> => {
    setSaving(true);
    try {
      await saveTaughtProduct(product, change);
      router.back();
    } catch (error) {
      console.error('Saving photos failed', error);
      setUnsaved(change);
      setSaving(false);
    }
  };

  const check = async (added: readonly ProductPhoto[]): Promise<void> => {
    const change = {
      added,
      removedIds: [...droppedIds, ...useless.map(({ id }) => id)],
    };
    setSaving(true);
    const other = added.length === 0 ? null : await findLookAlike(added, product.id);
    if (other === null) {
      await save(change);
      return;
    }
    Alert.alert(`This looks like ${other.name}`, `You are taking photos of ${product.name}.`, [
      { text: 'Go back to the photos', style: 'cancel', onPress: (): void => setSaving(false) },
      { text: 'Save them anyway', onPress: (): void => void save(change) },
    ]);
  };

  const drop = ({ id }: SavedPhoto): void => {
    Alert.alert('Remove this photo?', 'It is deleted when you save.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: (): void => setDroppedIds((dropped) => [...dropped, id]),
      },
    ]);
  };

  const startAgain = (): void => {
    Alert.alert(
      'Start again with new photos?',
      'Do this when the package looks different now. The old photos are deleted when you save the new ones.',
      [
        { text: 'Keep the old photos', style: 'cancel' },
        {
          text: 'Start again',
          style: 'destructive',
          onPress: (): void => setDroppedIds(saved.map(({ id }) => id)),
        },
      ],
    );
  };

  if (unsaved !== null) {
    return (
      <Failed
        what="The photos weren’t saved"
        disabled={saving}
        onRetry={() => void save(unsaved)}
      />
    );
  }
  return (
    <PhotoStep
      earlier={{
        kept,
        useless,
        isChanged: droppedIds.length > 0,
        onDrop: drop,
        onStartAgain: startAgain,
      }}
      doneLabel="Save photos"
      saving={saving}
      onDone={(added) => void check(added)}
    />
  );
};

interface ProductPhotosProps {
  readonly product: Product;
}

const ProductPhotos: FC<ProductPhotosProps> = ({ product }) => {
  const { id } = product;
  const [saved, setSaved] = useState<Loaded>('loading');

  useEffect(() => {
    void load(id).then(setSaved);
  }, [id]);

  switch (saved) {
    case 'loading':
      return null;
    case 'failed':
      return (
        <Failed
          what="The photos didn’t open"
          disabled={false}
          onRetry={() => void load(id).then(setSaved)}
        />
      );
    default:
      return <ChangePhotos product={product} saved={saved} />;
  }
};

const NewPhotosScreen: FC = () => (
  <WithProduct>{(product) => <ProductPhotos product={product} />}</WithProduct>
);

const styles = StyleSheet.create({
  failed: { flex: 1, justifyContent: 'center', padding: spacing.l, gap: spacing.l },
});

export { NewPhotosScreen as default };
