import { useCameraStore } from '@/store';

const useWithoutCamera = (): boolean =>
  useCameraStore(({ access }) => access === 'refused' || access === 'broken');

export { useWithoutCamera };
