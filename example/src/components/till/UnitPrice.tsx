import { type FC } from 'react';
import { StyleSheet, Text } from 'react-native';

import { useMoney } from '@/hooks';
import { type Pricing } from '@/shop';
import { useWeightUnitStore } from '@/store';
import { colors, typography } from '@/theme';

interface UnitPriceProps {
  readonly pricing: Pricing;
  /** As far as the text follows the text size of the phone. */
  readonly textScale: number;
}

/** "$2.50 each", or per kilogram or pound. */
const UnitPrice: FC<UnitPriceProps> = ({ pricing, textScale }) => {
  const money = useMoney();
  const unit = useWeightUnitStore((store) => store.unit);
  if (pricing.kind === 'typed') {
    return (
      <Text maxFontSizeMultiplier={textScale} style={typography.quiet}>
        No fixed price
      </Text>
    );
  }
  return (
    <Text maxFontSizeMultiplier={textScale} style={typography.price}>
      {money.price(pricing.price)}
      <Text style={[typography.quiet, styles.unit]}>
        {pricing.kind === 'item' ? ' each' : ` per ${unit}`}
      </Text>
    </Text>
  );
};

const styles = StyleSheet.create({
  unit: { color: colors.softInk },
});

export { UnitPrice };
