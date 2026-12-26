import { create } from 'zustand';

type ScannerStatus = 'starting' | 'ready' | 'failed';

type ScannerStore = Readonly<{ status: ScannerStatus }>;

const useScannerStore = create<ScannerStore>(() => ({ status: 'starting' }));

export { useScannerStore };
