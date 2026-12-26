# expo-product-scanner

An Expo module that recognises products and barcodes with the camera. You teach it a product with a few photos, and it reports the product when it comes into view. The image model and the matcher run on the phone, so it needs no network.

The app in [example](example/README.md) is a till for small shops that uses all of it.

## Requirements

- Expo SDK 58 with a development build. Expo Go does not include the native code.
- iOS 16.4 or later. The simulator needs a Mac with Apple silicon, because there is no x86_64 build.
- Android on arm64-v8a, armeabi-v7a or x86_64. There is no 32-bit x86 build.
- Kotlin 2.3 or later. The config plugin sets `android.kotlinVersion` to 2.3.21 unless the project already sets it.

## Install

The package is not on npm. Clone it, pack it and install the file in your app:

```sh
git clone https://github.com/deounix/expo-product-scanner.git
cd expo-product-scanner
npm install
npm pack
cd ../your-app
npm install ../expo-product-scanner/expo-product-scanner-1.0.0.tgz
npx expo install expo-build-properties
```

Add the plugins to `app.json`, and leave `x86` out of the Android build:

```json
{
  "expo": {
    "plugins": [
      ["expo-product-scanner", { "cameraPermission": "Used to recognise products" }],
      ["expo-build-properties", {
        "ios": { "deploymentTarget": "16.4" },
        "android": { "buildArchs": ["arm64-v8a", "armeabi-v7a", "x86_64"] }
      }]
    ]
  }
}
```

Then build the app with `npx expo run:ios` or `npx expo run:android`.

## Example

This screen takes five photos of a product and then shows a message when the camera sees it.

```tsx
import {
  isNothingInSquare,
  ProductScanner,
  ProductScannerView,
  type ProductScannerViewRef,
  type Sighting,
} from 'expo-product-scanner';
import { useEffect, useRef, useState, type FC } from 'react';
import { Button, Text, View } from 'react-native';

const PHOTOS_NEEDED = 5;

const App: FC = () => {
  const camera = useRef<ProductScannerViewRef>(null);
  const [ready, setReady] = useState<boolean>(false);
  const [embeddings, setEmbeddings] = useState<readonly Uint8Array[]>([]);
  const [message, setMessage] = useState<string>('Starting');
  const taught = embeddings.length === PHOTOS_NEEDED;

  useEffect(() => {
    const start = async (): Promise<void> => {
      try {
        const allowed = await ProductScanner.requestCameraAccess();
        if (allowed) await ProductScanner.prepare();
        setReady(allowed);
        setMessage(allowed ? 'Put a product in the middle' : 'The camera is not allowed');
      } catch (error) {
        setMessage(String(error));
      }
    };
    void start();
  }, []);

  const takePhoto = async (): Promise<void> => {
    if (camera.current === null) return;
    try {
      const { embedding } = await camera.current.takePhoto();
      const all = [...embeddings, embedding];
      if (all.length === PHOTOS_NEEDED) {
        await ProductScanner.putProduct({ id: 'my-product', embeddings: all, views: [] });
      }
      setEmbeddings(all);
      setMessage(`${all.length} of ${PHOTOS_NEEDED} photos`);
    } catch (error) {
      setMessage(isNothingInSquare(error) ? 'Nothing in the square' : String(error));
    }
  };

  const show = (sighting: Sighting): void => {
    if (sighting.kind === 'barcode') setMessage(`Barcode ${sighting.code}`);
    else if (sighting.kind === 'sure') {
      setMessage(sighting.products.map(({ productId, count }) => `${count} x ${productId}`).join(', '));
    } else setMessage(sighting.kind);
  };

  return (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      {ready && (
        <ProductScannerView
          ref={camera}
          active
          task={taught ? 'scan' : 'teach'}
          lightColor="#FFD400"
          shadeColor="#0E1B3D"
          onSighting={show}
          onCameraError={setMessage}
          style={{ width: '100%', aspectRatio: 1 }}
        />
      )}
      <Text>{message}</Text>
      <Button title="Take photo" disabled={!ready || taught} onPress={() => void takePhoto()} />
    </View>
  );
};

export { App as default };
```

The scanner forgets its products when the app closes. Store the embeddings with `modelVersion`, and pass them to `loadProducts` at the next start.

## API

### ProductScanner

| | |
| --- | --- |
| `requestCameraAccess()` | Resolves with whether the camera may be used. |
| `prepare()` | Loads the model. Before that the camera only reads barcodes. |
| `loadProducts(products)` | Replaces every taught product. Resolves with the ids it could not read. |
| `putProduct(product)`, `removeProduct(id)` | Change one product. |
| `closestTo(embeddings, exceptId)` | The taught product that new photos could be mistaken for, or null. |
| `describePhoto(uri)` | A new embedding and cut-out of a saved square photo, for after a model change. |
| `describeViews(uri)` | What the product on a saved photo looks like turned, leaned or in dim light. Takes about a second. Pass the result in `views`. |
| `scanNext()` | Reports what is in view once more, even if it has not changed. |
| `skipBarcode(code)` | Ignores a barcode until it has been out of view for a second. |
| `showAdded(id)` | Draws a tick on a product in the camera picture. |
| `modelVersion`, `comparableVersions` | The current model version, and the older ones whose embeddings still work with it. Others cannot be used. |

A product is `{ id, embeddings, views }`, with one embedding per photo. An embedding is a `Uint8Array` of 192 little-endian float32 values.

### ProductScannerView

| Prop | |
| --- | --- |
| `active` | Whether the camera runs. Only one view can have it at a time. |
| `task` | `scan`, `barcode` or `teach`. |
| `lightColor`, `shadeColor` | Hex colours of the light on a product and of the shade around it. |
| `onSighting(sighting)` | What is in view, when it changes. |
| `onFraming(framing)` | While teaching: `empty`, `oneThing` or `severalThings`. |
| `onCameraError(message)` | The camera stopped. The message is in English. |
| `ref` | Has `takePhoto()`, which resolves with `{ uri, cutOut, embedding }`. The files are in the cache directory. Move or delete them when you are done. |

The scanner looks at a square in the middle of the view. Its side is `GUIDE_SHARE` (0.7) of the view's width, as long as the view is no taller than 4:3.

| `sighting.kind` | |
| --- | --- |
| `barcode` | `code`, an EAN-13 or EAN-8. A UPC-A comes as EAN-13. Other codes, such as QR, are not read. |
| `sure` | `products` in view, each with a `count` of the packs that can be told apart. `doubtful` lists other things beside them with what they could be. |
| `unsure` | One thing that could be any of `choices`. |
| `guess` | One thing that looks a little like `choices`. |
| `unknown` | Something that was not taught. `hint` can be `tooDark` or `tooFar`. |
| `empty` | Nothing. Has the same `hint`. |

`takePhoto` and `describeViews` reject when nothing is in the square. `isNothingInSquare(error)` tells that from other errors.

With `jest-expo`, the native module is replaced by the one in `mocks`.

## Limits

- Teach at least five photos: the front, the back, the front from further away, and the front turned a little in another place. With photos of the front only, about 1 in 5 products is recognised from the back.
- Teach every flavour of a brand. One that was not taught is easily taken for one that was.
- Sizes of the same package look alike. Tell them apart by barcode.
- `count` is often too low with four or more packs in view, with packs far away, and with packs that hide each other. Let the user correct it.
- A flavour that was not taught can be counted as one more of the taught one beside it. In a test with very similar flavours, that happened in 9 percent of cases.
- Two packs that lie on different sides can count as one.
- Loose fruit and vegetables are mostly reported as `unsure`.
- On patterned counters the outline often takes in some of the counter.
- On a hot phone the camera looks less often, and the light on products goes off.
- Packages with Arabic print were not part of the tests.

## Results

Measured on a Mac with cut-out product photos placed on computer-drawn counters, not with a phone camera. Expect lower numbers in a real shop.

With one product in view, it depends on how much of the square the product fills:

| Longest side, as a share of the square | Recognised, percent |
| --- | --- |
| 50 to 65 percent | 96 |
| 36 to 50 percent | 96 |
| 26 to 36 percent | 94 |
| 18 to 26 percent | 73 |
| 12 to 18 percent | 29 |

With several packs in view for four seconds, this is how often every product and every count was right at the end:

| In view | Percent |
| --- | --- |
| Two of one product, near | 74 |
| Two of one product, far away | 46 |
| Three of one product | 48 |
| Four of one product | 18 |
| Two of one product and one of another | 34 |
| Two each of two products | 15 |
| Three different products | 38 |
| Two of one product and something not taught | 50 |

When the result was wrong, the count was almost always too low. A correct count of two usually appeared within half a second.

Brands the model was not trained on do worse. In one test, 74 percent of those products were found, and 12 percent of the ones that had not been taught were shown as another product.

## Development

Needs Node 22.13 or later.

```sh
npm install
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

| Folder | |
| --- | --- |
| `src` | TypeScript API |
| `plugin` | Config plugin |
| `ios`, `android` | Camera, barcode reader and image model |
| `rust` | Matcher: compares what the camera sees with the taught products |
| `mocks` | Mock of the native module for `jest-expo` |
| `scripts` | Builds the matcher |
| `licences` | Notices for the image model and the matcher |

### Matcher

The built libraries and bindings are in the repository. After a change in `rust`:

```sh
cd rust && cargo test && cargo clippy --all-targets -- -D warnings && cd ..
scripts/build-rust.sh           # or: scripts/build-rust.sh ios
```

This needs Rust 1.95 with the iOS and Android targets, `cargo-ndk`, Xcode, and Android NDK 27.1. Update `licences/matcher.txt` when the crates in `rust/Cargo.lock` change.

### Image model

`ios/Resources/ProductEncoder.mlpackage` and `android/src/main/assets/product_encoder.tflite` hold the same model. It is [PE-Core-T/16 384](https://huggingface.co/timm/vit_pe_core_tiny_patch16_384.fb), trained further to describe a product the same way on any counter, with an added part that outlines the things in the square.

To use another model, replace both files and:

- Change the version in `ios/ProductRecogniser.swift` and `ProductScanner.kt`, and list the earlier versions that can still be compared.
- Pick new thresholds in `rust/ffi/src/lib.rs`.
- If the number of values changes, change the sizes in `ProductEncoder.swift`, `ProductEncoder.kt` and `example/src/storage/products.ts`.

## Licences

The code is under the [MIT licence](LICENSE). Two parts of the package build on the work of others, and an app that ships them has to show their notices:

- `licences/image-model.txt` for the image model: [PE-Core-T/16 384](https://huggingface.co/timm/vit_pe_core_tiny_patch16_384.fb) by Meta, converted by timm (Apache-2.0), [Amazon Berkeley Objects](https://amazon-berkeley-objects.s3.amazonaws.com/index.html) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and [GroceryStoreDataset](https://github.com/marcusklasson/GroceryStoreDataset) by Marcus Klasson (MIT).
- `licences/matcher.txt` for the matcher: [UniFFI](https://github.com/mozilla/uniffi-rs) (MPL-2.0) and the Rust crates and standard library compiled into it.

The Amazon Berkeley Objects images are by Amazon.com. The dataset is by Matthieu Guillaumin, Thomas Dideriksen, Kenan Deng, Himanshu Arora, Arnab Dhua, Xi (Brian) Zhang and Tomas Yago-Vicente (Amazon.com), and Jasmine Collins, Shubham Goel and Jitendra Malik (UC Berkeley). The products were cut out and pasted on other backgrounds for training.

Gradle downloads the other Android libraries, such as CameraX, LiteRT and ZXing-C++. They come with their own licences.
