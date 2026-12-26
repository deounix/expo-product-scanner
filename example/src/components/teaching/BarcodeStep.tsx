import { router } from 'expo-router';
import { useEffect, useState, type FC } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProductScanner, type Sighting } from 'expo-product-scanner';

import { useAnnouncement, useTeachingCameraHeight } from '@/hooks';
import { type Product } from '@/shop';
import { useProductStore } from '@/store';
import { spacing, typography } from '@/theme';

import { Button } from '../Button';
import { CameraFrame } from '../camera/CameraFrame';

interface BarcodeStepProps {
  /** The product being changed, which may keep its own barcode. */
  readonly productId: string | null;
  readonly onBarcode: (code: string) => void;
  readonly skipLabel: string;
  readonly onSkip: () => void;
  /** Ignores the camera and the button while the last answer is being stored. */
  readonly saving?: boolean;
}

const BarcodeStep: FC<BarcodeStepProps> = ({
  productId,
  onBarcode,
  skipLabel,
  onSkip,
  saving = false,
}) => {
  const height = useTeachingCameraHeight();
  const { bottom } = useSafeAreaInsets();
  const [owner, setOwner] = useState<Product | null>(null);
  useAnnouncement(owner === null ? null : `That barcode is already on ${owner.name}`);

  useEffect(() => {
    ProductScanner.scanNext();
  }, []);

  const check = (sighting: Sighting): void => {
    if (saving || sighting.kind !== 'barcode') return;
    const known = useProductStore.getState().catalogue.byBarcode.get(sighting.code);
    if (known === undefined || known.id === productId) onBarcode(sighting.code);
    else setOwner(known);
  };

  return (
    <View style={styles.screen}>
      <CameraFrame
        task="barcode"
        onSighting={check}
        withoutCamera="The barcode can’t be read without it."
        height={height}
      />
      <ScrollView contentContainerStyle={[styles.below, { paddingBottom: bottom + spacing.l }]}>
        {owner === null ? (
          <Text style={typography.heading}>Show the barcode to the camera</Text>
        ) : (
          <View style={styles.warning}>
            <Text style={typography.heading}>That barcode is already on {owner.name}</Text>
            <Text style={typography.body}>Show another one, or change {owner.name} instead.</Text>
            <Button
              kind="outline"
              label={`Open ${owner.name}`}
              onPress={() =>
                router.replace({ pathname: '/products/[id]', params: { id: owner.id } })
              }
            />
          </View>
        )}
        <Button
          kind={owner === null ? 'outline' : 'plain'}
          label={skipLabel}
          disabled={saving}
          onPress={onSkip}
        />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  below: { flexGrow: 1, justifyContent: 'space-between', padding: spacing.l, gap: spacing.l },
  warning: { gap: spacing.s },
});

export { BarcodeStep };
