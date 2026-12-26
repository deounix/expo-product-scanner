import { randomUUID } from 'expo-crypto';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState, type FC } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { type ProductPhoto } from 'expo-product-scanner';

import {
  BarcodeStep,
  Button,
  PhotoStep,
  ProductForm,
  type Draft,
  type NameAndPricing,
} from '@/components';
import { findLookAlike, saveTaughtProduct } from '@/services';
import { type Product } from '@/shop';
import { saveProduct, showChosen } from '@/store';
import { spacing, typography } from '@/theme';

type Lesson =
  | Readonly<{ step: 'barcode' }>
  | Readonly<{ step: 'photos'; barcode: string | null; draft: Draft }>
  | Readonly<{
      step: 'details';
      barcode: string | null;
      draft: Draft;
      photos: readonly ProductPhoto[] | null;
    }>;

const BLANK: Draft = { name: '', soldBy: null, priceText: '' };

const TITLES: Readonly<Record<Lesson['step'], string>> = {
  barcode: 'Barcode',
  photos: 'Photos',
  details: 'Name and price',
};

const saveNew = async (
  { name, pricing }: NameAndPricing,
  barcode: string | null,
  photos: readonly ProductPhoto[] | null,
): Promise<void> => {
  const product: Product = {
    id: randomUUID(),
    name,
    pricing,
    barcode,
    picture: null,
    photos: 'none',
  };
  if (photos === null) await saveProduct(product);
  else await saveTaughtProduct(product, { added: photos, removedIds: [] });
  showChosen(product);
  router.dismissTo('/');
};

interface PhotosProps {
  readonly lesson: Extract<Lesson, { step: 'photos' }>;
  readonly onNext: (lesson: Lesson) => void;
}

const Photos: FC<PhotosProps> = ({ lesson, onNext }) => {
  const [comparing, setComparing] = useState<boolean>(false);
  const { barcode, draft } = lesson;

  /** The product may already be in the list. The camera is never sure of one that was taught twice. */
  const check = async (photos: readonly ProductPhoto[]): Promise<void> => {
    const goOn = (): void => onNext({ ...lesson, step: 'details', photos });
    setComparing(true);
    const other = await findLookAlike(photos, null);
    // Two flavours look much the same, but have a barcode each.
    if (other === null || (barcode !== null && other.barcode !== null)) {
      goOn();
      return;
    }
    const { id, name } = other;
    Alert.alert(`This looks like ${name}`, 'Is it the same product?', [
      {
        text: 'Yes, open it',
        onPress: (): void => router.replace({ pathname: '/products/[id]', params: { id } }),
      },
      { text: 'No, it’s another one', onPress: goOn },
    ]);
  };

  return (
    <PhotoStep
      doneLabel="Next, name and price"
      onDone={(photos) => void check(photos)}
      onSkip={() => onNext({ ...lesson, step: 'details', photos: null })}
      typed={draft.name !== '' || draft.soldBy !== null}
      saving={comparing}
    />
  );
};

interface DetailsProps {
  readonly lesson: Extract<Lesson, { step: 'details' }>;
  readonly onNext: (lesson: Lesson) => void;
}

const howToFindIt = ({ barcode, photos }: DetailsProps['lesson']): string => {
  if (barcode !== null && photos !== null) return `Barcode ${barcode}`;
  if (barcode !== null) return `Barcode ${barcode}. No photos, so show the barcode to the camera.`;
  if (photos !== null) return 'No barcode. The camera knows it by its looks.';
  return 'No barcode and no photos. You can only find it by name.';
};

const Details: FC<DetailsProps> = ({ lesson, onNext }) => {
  const { barcode, draft, photos } = lesson;
  return (
    <ProductForm
      productId={null}
      saved={{ name: '', pricing: null }}
      draft={draft}
      hasNewPhotos={photos !== null}
      saveLabel="Save product"
      onSave={(entered) => saveNew(entered, barcode, photos)}
    >
      {(entered) => (
        <>
          <Text style={typography.quiet}>{howToFindIt(lesson)}</Text>
          {photos === null && (
            <Button
              kind="plain"
              label="Take photos after all"
              onPress={() => onNext({ step: 'photos', barcode, draft: entered })}
            />
          )}
        </>
      )}
    </ProductForm>
  );
};

interface LessonStepProps {
  readonly lesson: Lesson;
  readonly onNext: (lesson: Lesson) => void;
}

const LessonStep: FC<LessonStepProps> = ({ lesson, onNext }) => {
  switch (lesson.step) {
    case 'barcode':
      return (
        <BarcodeStep
          productId={null}
          onBarcode={(barcode) => onNext({ step: 'photos', barcode, draft: BLANK })}
          skipLabel="It has no barcode"
          onSkip={() => onNext({ step: 'photos', barcode: null, draft: BLANK })}
        />
      );
    case 'photos':
      return <Photos lesson={lesson} onNext={onNext} />;
    case 'details':
      return <Details lesson={lesson} onNext={onNext} />;
  }
};

const NewProductScreen: FC = () => {
  const { barcode } = useLocalSearchParams<{ barcode?: string }>();
  const [lesson, setLesson] = useState<Lesson>(
    barcode === undefined ? { step: 'barcode' } : { step: 'photos', barcode, draft: BLANK },
  );

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: TITLES[lesson.step] }} />
      <LessonStep lesson={lesson} onNext={setLesson} />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, gap: spacing.s },
});

export { NewProductScreen as default };
