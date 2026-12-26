import { useState, type FC, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnouncement, useAskBeforeLeaving, useMoney } from '@/hooks';
import { HIGHEST_PRICE, namesake, type MoneyFormat, type Pricing } from '@/shop';
import { useProductStore, useWeightUnitStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { priceProblem } from '@/utils';

import { Button } from '../Button';
import { KeyboardScreen } from '../KeyboardScreen';
import { AmountField } from '../money/AmountField';
import { TextField } from '../TextField';
import { SoldByChoice, type SoldBy } from './SoldByChoice';

type NameAndPricing = Readonly<{ name: string; pricing: Pricing }>;

/** Nothing is chosen for the owner: a new product has no pricing until there is one. */
type Stored = Readonly<{ name: string; pricing: Pricing | null }>;

/** As it was typed, finished or not. */
type Draft = Readonly<{ name: string; soldBy: SoldBy | null; priceText: string }>;

interface ProductFormProps {
  /** Null while it is new. */
  readonly productId: string | null;
  /** What is stored now. */
  readonly saved: Stored;
  /** What was typed before the form was left for a moment. */
  readonly draft?: Draft;
  /** Photos that go with the product when it is saved, and are lost if it is not. */
  readonly hasNewPhotos?: boolean;
  readonly saveLabel: string;
  readonly onSave: (entered: NameAndPricing) => Promise<void>;
  readonly children?: ReactNode | ((entered: Draft) => ReactNode);
}

const NOT_SAVED: string = 'This product wasn’t saved. Try again.';

type Saving = 'idle' | 'saving' | 'failed';

const pricingOf = (soldBy: SoldBy | null, price: number): Pricing | null => {
  if (soldBy === 'typed') return { kind: soldBy };
  return soldBy === null || price === 0 || price > HIGHEST_PRICE ? null : { kind: soldBy, price };
};

const draftOf = ({ name, pricing }: Stored, money: MoneyFormat): Draft => {
  const priceText = pricing === null || pricing.kind === 'typed' ? '' : money.typed(pricing.price);
  return { name, soldBy: pricing?.kind ?? null, priceText };
};

const missingFrom = (
  name: string,
  soldBy: SoldBy | null,
  pricing: Pricing | null,
): string | null => {
  const missing = [
    ...(name === '' ? ['the name'] : []),
    ...(soldBy === null ? ['how it is sold'] : []),
    ...(soldBy !== null && pricing === null ? ['the price'] : []),
  ];
  return missing.length === 0 ? null : `Still missing: ${missing.join(', ')}`;
};

const ProductForm: FC<ProductFormProps> = ({
  productId,
  saved,
  draft,
  hasNewPhotos = false,
  saveLabel,
  onSave,
  children,
}) => {
  const money = useMoney();
  const { bottom } = useSafeAreaInsets();
  const before = draftOf(saved, money);
  const [start] = useState<Draft>(draft ?? before);
  const [name, setName] = useState<string>(start.name);
  const [soldBy, setSoldBy] = useState<SoldBy | null>(start.soldBy);
  const [priceText, setPriceText] = useState<string>(start.priceText);
  const [saving, setSaving] = useState<Saving>('idle');
  useAnnouncement(saving === 'failed' ? NOT_SAVED : null);
  const unit = useWeightUnitStore((store) => store.unit);
  const price = money.read(priceText);
  const pricing = pricingOf(soldBy, price ?? 0);
  const wrongPrice = price === null || soldBy === 'typed' ? null : priceProblem(price, money);
  const missing = wrongPrice ?? missingFrom(name.trim(), soldBy, pricing);
  const twin = useProductStore(({ catalogue }) => namesake(catalogue, name, productId));
  const sameName =
    twin === undefined
      ? null
      : `You already have a product called ${twin.name}. Add the size or flavour.`;
  useAnnouncement(sameName);
  const changed =
    name !== before.name || soldBy !== before.soldBy || priceText !== before.priceText;
  useAskBeforeLeaving(
    (changed || hasNewPhotos) && saving !== 'saving',
    hasNewPhotos
      ? 'The photos and everything you typed will be lost.'
      : 'What you changed will be lost.',
  );

  const choose = (chosen: SoldBy): void => {
    if (chosen === soldBy) return;
    setSoldBy(chosen);
    // A price for one piece says nothing about the price of a kilogram.
    setPriceText(chosen === before.soldBy ? before.priceText : '');
  };

  const save = async (entered: NameAndPricing): Promise<void> => {
    setSaving('saving');
    try {
      // Stays on "saving" afterwards, as the screen is closing.
      await onSave(entered);
    } catch (error) {
      console.error('Saving a product failed', error);
      setSaving('failed');
    }
  };

  return (
    <KeyboardScreen>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: bottom + spacing.l }]}
      >
        <View style={styles.name}>
          <TextField
            label="Name"
            value={name}
            onChangeText={setName}
            autoFocus={start.name === ''}
            autoCapitalize="sentences"
            maxLength={120}
          />
          {sameName !== null && <Text style={typography.strong}>{sameName}</Text>}
        </View>
        <SoldByChoice chosen={soldBy} unit={unit} onChoose={choose} />
        {(soldBy === 'item' || soldBy === 'weight') && (
          <AmountField
            label={soldBy === 'item' ? 'Price each' : `Price per ${unit}`}
            text={priceText}
            onChangeText={setPriceText}
          />
        )}
        {saving === 'failed' && <Text style={[typography.strong, styles.failed]}>{NOT_SAVED}</Text>}
        <View style={styles.save}>
          {missing !== null && <Text style={typography.strong}>{missing}</Text>}
          <Button
            label={saveLabel}
            spokenLabel={missing === null ? saveLabel : `${saveLabel}. ${missing}`}
            disabled={missing !== null || saving === 'saving'}
            onPress={() => {
              if (pricing !== null) void save({ name: name.trim(), pricing });
            }}
          />
        </View>
        {typeof children === 'function' ? children({ name, soldBy, priceText }) : children}
      </ScrollView>
    </KeyboardScreen>
  );
};

const styles = StyleSheet.create({
  content: { padding: spacing.l, gap: spacing.xl },
  name: { gap: spacing.xs },
  save: { gap: spacing.s },
  failed: { color: colors.removal },
});

export { ProductForm, type Draft, type NameAndPricing };
