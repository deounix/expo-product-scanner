import { ProductScanner } from 'expo-product-scanner';

import { discardForgottenPhotos } from '@/storage';
import { teachScanner, useScannerStore } from '@/store';

import { finishSavedPhotos, learnOtherViews, tidyFiles } from './photoUpkeep';

const startScanner = async (): Promise<void> => {
  try {
    discardForgottenPhotos();
  } catch (error) {
    console.warn('Deleting photos that were not saved failed', error);
  }
  try {
    await Promise.all([ProductScanner.prepare(), teachScanner()]);
    useScannerStore.setState({ status: 'ready' });
  } catch (error) {
    console.error('The scanner did not start', error);
    useScannerStore.setState({ status: 'failed' });
    return;
  }
  try {
    await tidyFiles();
  } catch (error) {
    console.error('Deleting forgotten files failed', error);
  }
  try {
    await finishSavedPhotos();
  } catch (error) {
    console.error('Reading the old photos again failed', error);
  }
  await learnOtherViews();
};

export { startScanner };
