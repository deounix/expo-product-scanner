import { AppState } from 'react-native';

import { ProductScanner } from 'expo-product-scanner';

import { askForCamera, reportBrokenCamera, useCameraStore, type CameraStore } from '../cameraStore';

jest.mock('expo-product-scanner', () => ({
  ProductScanner: { requestCameraAccess: jest.fn<Promise<boolean>, []>() },
}));

const camera = (): CameraStore => useCameraStore.getState();
const onAppState = jest.mocked(AppState.addEventListener).mock.calls[0]?.[1];

beforeEach(() => {
  jest.mocked(ProductScanner.requestCameraAccess).mockResolvedValue(true);
  reportBrokenCamera('Another app is using the camera');
});

it('remembers why the camera stopped', () => {
  expect(camera()).toEqual({ access: 'broken', problem: 'Another app is using the camera' });
});

it('tries again when the cashier comes back from the other app', async () => {
  onAppState?.('background');
  expect(camera().access).toBe('broken');
  onAppState?.('active');
  await Promise.resolve();
  expect(camera()).toEqual({ access: 'allowed', problem: null });
});

it('says so if camera access was taken away meanwhile', async () => {
  jest.mocked(ProductScanner.requestCameraAccess).mockResolvedValue(false);
  onAppState?.('active');
  await Promise.resolve();
  expect(camera().access).toBe('refused');
});

it('offers another try when asking for the camera fails', async () => {
  jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
  jest.mocked(ProductScanner.requestCameraAccess).mockRejectedValueOnce(new Error('no camera'));
  await askForCamera();
  expect(camera()).toEqual({ access: 'broken', problem: null });
});
