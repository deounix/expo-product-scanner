import { AppState, Linking } from 'react-native';
import { create } from 'zustand';

import { ProductScanner } from 'expo-product-scanner';

type CameraAccess = 'asking' | 'allowed' | 'refused' | 'broken';

type CameraStore = Readonly<{
  access: CameraAccess;
  /** Why it is broken, in words for the cashier. */
  problem: string | null;
}>;

const useCameraStore = create<CameraStore>(() => ({ access: 'asking', problem: null }));

const askForCamera = async (): Promise<void> => {
  try {
    const allowed = await ProductScanner.requestCameraAccess();
    useCameraStore.setState({ access: allowed ? 'allowed' : 'refused', problem: null });
  } catch (error) {
    console.error('Asking for the camera failed', error);
    useCameraStore.setState({ access: 'broken', problem: null });
  }
};

const reportBrokenCamera = (problem: string): void => {
  useCameraStore.setState({ access: 'broken', problem });
};

const tryCameraAgain = (): void => {
  void askForCamera();
};

// Another app had the camera, and the cashier is back from it.
AppState.addEventListener('change', (state) => {
  if (state === 'active' && useCameraStore.getState().access === 'broken') tryCameraAgain();
});

/** Looks again when the cashier comes back. Asking on every return would nag. */
const allowCameraInSettings = (): void => {
  let away = false;
  const watching = AppState.addEventListener('change', (state) => {
    if (state !== 'active') {
      away = true;
      return;
    }
    // React Native can report 'active' once more before the settings open.
    if (!away) return;
    watching.remove();
    void askForCamera();
  });
  Linking.openSettings().catch((error: unknown) => {
    console.error('Opening the settings failed', error);
  });
};

export {
  allowCameraInSettings,
  askForCamera,
  reportBrokenCamera,
  tryCameraAgain,
  useCameraStore,
  type CameraAccess,
  type CameraStore,
};
