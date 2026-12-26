import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState, type ComponentProps, type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components';
import { openShop, type ShopState } from '@/services';
import { colors, spacing, typography } from '@/theme';

void SplashScreen.preventAutoHideAsync();

type Opening = 'opening' | ShopState;

const navigationTheme: ComponentProps<typeof ThemeProvider>['value'] = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.ground,
    card: colors.ground,
    primary: colors.ink,
    text: colors.ink,
    border: colors.line,
  },
};

const Screens: FC = () => {
  return (
    <ThemeProvider value={navigationTheme}>
      <Stack
        screenOptions={{
          headerTitleStyle: { fontFamily: 'Barlow', fontWeight: '600', fontSize: 20 },
          headerBackButtonDisplayMode: 'minimal',
          headerShadowVisible: false,
          headerTransparent: false,
          statusBarStyle: 'dark',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, statusBarStyle: 'light' }} />
        <Stack.Screen name="find" options={{ title: 'Find by name' }} />
        <Stack.Screen name="sell/[id]" options={{ title: '' }} />
        <Stack.Screen name="amount" options={{ title: 'Type an amount' }} />
        <Stack.Screen name="basket" options={{ title: 'Basket' }} />
        <Stack.Screen name="weight/[line]" options={{ title: '' }} />
        <Stack.Screen name="quantity/[line]" options={{ title: '' }} />
        <Stack.Screen name="payment" options={{ title: 'Cash payment' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="licences" options={{ title: 'Licences' }} />
        <Stack.Screen name="products/index" options={{ title: 'Products' }} />
        <Stack.Screen name="products/new" options={{ title: 'New product' }} />
        <Stack.Screen name="products/[id]/index" options={{ title: 'Change product' }} />
        <Stack.Screen name="products/[id]/photos" options={{ title: 'Photos' }} />
        <Stack.Screen name="products/[id]/barcode" options={{ title: 'Barcode' }} />
      </Stack>
    </ThemeProvider>
  );
};

const RootLayout: FC = () => {
  const [opening, setOpening] = useState<Opening>('opening');

  useEffect(() => {
    void openShop().then(setOpening);
  }, []);

  useEffect(() => {
    if (opening !== 'opening') void SplashScreen.hideAsync();
  }, [opening]);

  switch (opening) {
    case 'opening':
      return null;
    case 'failed':
      return (
        <View style={styles.failed}>
          <Text style={typography.heading}>Till couldn’t open your products</Text>
          <Text style={typography.body}>Nothing is lost. Check that the phone has free space.</Text>
          <Button label="Try again" onPress={() => void openShop().then(setOpening)} />
        </View>
      );
    case 'open':
      return <Screens />;
  }
};

const styles = StyleSheet.create({
  failed: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.l },
});

export { RootLayout as default };
