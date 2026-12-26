import { useEffect } from 'react';

import { askForCamera, useCameraStore, type CameraAccess } from '@/store';

const useCameraAccess = (): CameraAccess => {
  useEffect(() => {
    if (useCameraStore.getState().access === 'asking') void askForCamera();
  }, []);
  return useCameraStore((store) => store.access);
};

export { useCameraAccess };
