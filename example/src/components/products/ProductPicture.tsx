import { Image } from 'expo-image';
import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type Product } from '@/shop';
import { pictureUri } from '@/storage';
import { colors, typography } from '@/theme';

interface ProductPictureProps {
  readonly product: Product;
  readonly size: number;
}

const ProductPicture: FC<ProductPictureProps> = ({ product: { name, picture }, size }) => {
  const square = { width: size, height: size };
  if (picture !== null) {
    return (
      <Image source={pictureUri(picture)} style={[styles.picture, square]} accessible={false} />
    );
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.picture, styles.missing, square]}
    >
      <Text allowFontScaling={false} style={[typography.heading, styles.initial]}>
        {Array.from(name)[0]}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  picture: { borderRadius: 2 },
  missing: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
  initial: { color: colors.softInk },
});

export { ProductPicture };
