import { IOSConfig, withGradleProperties, type ConfigPlugin } from 'expo/config-plugins';

type ProductScannerPluginProps = Readonly<{
  /** Shown by iOS when it asks for the camera. */
  cameraPermission?: string;
}>;

/** When undefined, the app's own text or the default below is used. */
type CameraPermission = Readonly<{ NSCameraUsageDescription: string | undefined }>;

const KOTLIN_VERSION_KEY: string = 'android.kotlinVersion';

// LiteRT and ZXing are built with Kotlin 2.4, which 2.2, the default of Expo 58, cannot read.
const KOTLIN_VERSION: string = '2.3.21';

const withCameraPermission: ConfigPlugin<CameraPermission> =
  IOSConfig.Permissions.createPermissionsPlugin({
    NSCameraUsageDescription: 'Allow $(PRODUCT_NAME) to use the camera',
  });

const withKotlinVersion: ConfigPlugin = (config) =>
  withGradleProperties(config, (gradle) => {
    const isSet: boolean = gradle.modResults.some(
      (item) => item.type === 'property' && item.key === KOTLIN_VERSION_KEY,
    );
    if (!isSet) {
      gradle.modResults.push({ type: 'property', key: KOTLIN_VERSION_KEY, value: KOTLIN_VERSION });
    }
    return gradle;
  });

const withProductScanner: ConfigPlugin<ProductScannerPluginProps | void> = (config, props) => {
  const { cameraPermission } = props ?? {};
  return withKotlinVersion(
    withCameraPermission(config, { NSCameraUsageDescription: cameraPermission }),
  );
};

export { withProductScanner as default, type ProductScannerPluginProps };
