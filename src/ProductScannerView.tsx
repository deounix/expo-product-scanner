import { requireNativeView } from 'expo';
import { type ComponentType, type FC } from 'react';

import { readCameraError, readFraming, readSighting } from './nativeEvents';
import { type Framing, type ProductScannerViewProps, type Sighting } from './types';

type NativeEvent = Readonly<{ nativeEvent: unknown }>;

interface NativeViewProps extends Omit<
  ProductScannerViewProps,
  'onSighting' | 'onFraming' | 'onCameraError'
> {
  readonly onSighting: (event: NativeEvent) => void;
  readonly onFraming: (event: NativeEvent) => void;
  readonly onCameraError: (event: NativeEvent) => void;
}

const NativeView: ComponentType<NativeViewProps> =
  requireNativeView<NativeViewProps>('ProductScanner');

const ProductScannerView: FC<ProductScannerViewProps> = ({
  onSighting,
  onFraming,
  onCameraError,
  ...props
}) => {
  const handleSighting = ({ nativeEvent }: NativeEvent): void => {
    const sighting: Sighting | null = readSighting(nativeEvent);
    if (sighting !== null) onSighting?.(sighting);
  };

  const handleFraming = ({ nativeEvent }: NativeEvent): void => {
    const framing: Framing | null = readFraming(nativeEvent);
    if (framing !== null) onFraming?.(framing);
  };

  return (
    <NativeView
      {...props}
      onSighting={handleSighting}
      onFraming={handleFraming}
      onCameraError={({ nativeEvent }) => onCameraError?.(readCameraError(nativeEvent))}
    />
  );
};

export { ProductScannerView };
