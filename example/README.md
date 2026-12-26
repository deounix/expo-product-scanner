# Till

A till for small shops, built with [expo-product-scanner](../README.md). Hold a product in front of the camera, tap **Add**, and take the payment in cash. Products, sales and photos stay on the phone, and it works offline.

## Run it

Needs Node 22.13 or later, and Xcode or Android Studio. Expo Go cannot run it.

```sh
npm install       # in the folder above, once
npm run ios       # or: npm run android
```

Use a phone for the camera. On a simulator you can still find products by name, sell and edit. Metro reads the library's TypeScript directly, so changes there need no build.

## Use it

- **New product** asks for the barcode, at least five photos, the name and the price. A product also works with only a barcode or only photos.
- A product is sold by item, by weight, or at a price typed each time. **Add** takes 1 kg or 1 lb of a product sold by weight. Tap the weight to type another.
- With two packs of a product side by side, its card says **×2** and **Add 2** puts both in the basket. **−** and **+** correct the number, and the camera then leaves it alone until the product is added or taken away.
- With several products in view, each has a card, and **Add all** puts them in together. Products sold by weight or at a typed price, and things the camera is not sure about, are left for you to add.
- What is in the basket is not offered again while it stays in view. Another pack beside it is.
- When the camera is not sure, it lists what it could be.
- **Type an amount** sells something that is not in the list.
- The currency, the weight unit and the licences are under **Products**, **Settings**. Prices are not converted.

## Limits

- Cash only, on one phone. Sales are stored, but no screen shows them.
- It cannot read a scale, or the price or weight in the barcodes that scales print.
- The camera can count too few: packs that hide each other or touch can show as one. Check the number before you tap.
- Once all packs of a product have been out of view for two seconds, the next ones count as new. A single pack counts as new as soon as it comes back, unless a second one follows at once.
- Products sold by weight are not counted.
- Android's backup leaves the teaching photos out, because it stops at 25 MB. The product list, its pictures and the sales are in it.
- After an update with a new image model, reading the old photos again can take an hour in a large shop. You can sell meanwhile.

## Code

| Folder in `src` | |
| --- | --- |
| `app` | The screens, one file for each route |
| `components`, `hooks` | What the screens are made of |
| `store` | State, with zustand |
| `services` | Work that involves several stores, files or the scanner |
| `storage` | SQLite tables, migrations and photo files |
| `shop` | Rules for money, weights, the basket and sales |
| `theme` | Colours, spacing and text styles |
| `utils` | What the till shows, how packs are counted, and layout sizes |
| `licences` | Licence texts shown in the settings |

Every folder except `app` has an `index.ts` that lists what other folders may use, and they import it from there, as in `import { Button } from '@/components'`. Files of the same folder import each other by relative path. Tests are in a `__tests__` folder next to what they test. `npm run lint` in the folder above checks all of this.

`plugins/withBackupRules.ts` sets what Android backs up. `npm test`, `npm run typecheck` and `npm run lint` check the app.
