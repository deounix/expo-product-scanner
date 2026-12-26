import { router } from 'expo-router';
import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnouncement } from '@/hooks';
import { isScaleLabel } from '@/shop';
import { unlessTooSoon } from '@/store';
import { spacing, typography } from '@/theme';

import { Button } from '../Button';
import { ButtonPair } from '../ButtonPair';

interface NewBarcodeProps {
  readonly code: string;
  readonly onDismiss: () => void;
}

const NewBarcode: FC<NewBarcodeProps> = ({ code, onDismiss }) => {
  const scaleLabel = isScaleLabel(code);
  useAnnouncement(
    scaleLabel ? 'This looks like a label from a scale' : `This barcode is new, ${code}`,
  );
  const params = { barcode: code };
  const addProduct = (): void =>
    unlessTooSoon(() => router.push({ pathname: '/products/new', params }));
  const findProduct = (): void => unlessTooSoon(() => router.push({ pathname: '/find', params }));

  if (scaleLabel) {
    return (
      <View style={styles.panel}>
        <View style={styles.message}>
          <Text style={typography.heading}>This looks like a label from a scale</Text>
          <Text style={typography.body}>
            Till can’t read the price or weight in its barcode. Type the price printed on the label.
          </Text>
        </View>
        <View style={styles.message}>
          <Button
            label="Type an amount"
            onPress={() => unlessTooSoon(() => router.push('/amount'))}
          />
          <ButtonPair
            first={{ kind: 'plain', label: 'Add as product', onPress: addProduct }}
            second={{ kind: 'plain', label: 'Skip it', onPress: onDismiss }}
          />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.panel}>
      <View style={styles.message}>
        <Text style={typography.heading}>This barcode is new</Text>
        <Text style={typography.body}>{code}</Text>
      </View>
      <View style={styles.message}>
        <Button kind="outline" label="Add this product" onPress={addProduct} />
        <ButtonPair
          first={{ kind: 'plain', label: 'I already sell this', onPress: findProduct }}
          second={{ kind: 'plain', label: 'Skip it', onPress: onDismiss }}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.l },
  message: { gap: spacing.s },
});

export { NewBarcode };
