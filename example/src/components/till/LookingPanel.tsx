import { router } from 'expo-router';
import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAnnouncement, useHint, useWithoutCamera } from '@/hooks';
import { unlessTooSoon, useProductStore, useScannerStore } from '@/store';
import { spacing, typography } from '@/theme';
import { type Shown } from '@/utils';

import { type ButtonProps } from '../Button';
import { ButtonPair } from '../ButtonPair';

interface LookingPanelProps {
  readonly shown: Extract<Shown, { kind: 'nothing' | 'added' | 'stranger' }>;
}

type Choice = Pick<ButtonProps, 'label' | 'onPress'>;

const opening =
  (path: '/find' | '/amount' | '/products/new' | '/products'): (() => void) =>
  (): void =>
    unlessTooSoon(() => router.push(path));

const FIND: Choice = { label: 'Find by name', onPress: opening('/find') };
const TYPE_AMOUNT: Choice = { label: 'Type an amount', onPress: opening('/amount') };
const NEW_PRODUCT: Choice = { label: 'New product', onPress: opening('/products/new') };
const PRODUCTS: Choice = { label: 'Products', onPress: opening('/products') };

const useHeadline = (shown: LookingPanelProps['shown'], empty: boolean): string => {
  const status = useScannerStore((store) => store.status);
  const withoutCamera = useWithoutCamera();
  const hint = useHint();
  if (shown.kind === 'added') return `${shown.name} added`;
  if (empty) return 'No products yet. Add your first one.';
  if (withoutCamera) return 'Find products by name';
  if (status === 'starting') return 'Getting ready to recognise products';
  if (status === 'failed')
    return 'The camera can’t recognise products right now. Find them by name.';
  if (hint === 'tooDark') return 'It’s too dark here to recognise anything';
  if (hint === 'tooFar') return 'Move closer to the product';
  return shown.kind === 'stranger'
    ? 'The camera doesn’t know this one'
    : 'Point the camera at a product';
};

const LookingPanel: FC<LookingPanelProps> = ({ shown }) => {
  const empty = useProductStore(({ catalogue }) => catalogue.byId.size === 0);
  const headline = useHeadline(shown, empty);
  useAnnouncement(headline);
  const outdated = useProductStore(
    ({ catalogue }) =>
      [...catalogue.byId.values()].filter(({ photos }) => photos === 'outdated').length,
  );

  return (
    <View style={styles.panel}>
      <View style={styles.message}>
        <Text numberOfLines={3} style={typography.heading}>
          {headline}
        </Text>
        {shown.kind === 'added' && shown.fromLabel && (
          <Text style={typography.quiet}>
            Take it away before you show the next one with the same label.
          </Text>
        )}
        {outdated > 0 && (
          <Text style={typography.quiet}>
            {outdated === 1 ? '1 product needs' : `${outdated} products need`} new photos. Until
            then the camera may miss {outdated === 1 ? 'it' : 'them'}. Look under Products.
          </Text>
        )}
      </View>
      <View style={styles.actions}>
        <ButtonPair
          first={empty ? { kind: 'main', ...NEW_PRODUCT } : { kind: 'outline', ...FIND }}
          second={{ kind: 'outline', ...TYPE_AMOUNT }}
        />
        <ButtonPair
          first={{ kind: 'plain', ...(empty ? FIND : NEW_PRODUCT) }}
          second={{ kind: 'plain', ...PRODUCTS }}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.l },
  message: { gap: spacing.xs },
  actions: { gap: spacing.s },
});

export { LookingPanel };
