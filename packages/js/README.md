# IndoorStep

Open, patent-safe, 100% offline fixed-length (15-character) human-readable 3D location standard with instant mental maps, GF(32) typo recovery, multi-floor indoor navigation, 39,671 canonical world places, and an optional 171k offline reverse-geocoder pack.

- **Zero runtime dependencies** (works in Node.js >= 16, ESM, CommonJS, TypeScript, and browsers)
- **Frozen Public Standard v1.0** (CC0-1.0 specification + Apache-2.0 SDK)
- **Website & Live Docs:** [indoorstep.org](https://indoorstep.org)
- **Open-Core Repository:** [github.com/indoorstep/indoorstep-open](https://github.com/indoorstep/indoorstep-open)

## Install

```bash
npm install indoorstep
```

Or run the offline CLI directly with `npx`:

```bash
npx indoorstep encode 51.5007 -0.1246 --floor U3 --spot GATE2
```

## Quick Start

### ESM / TypeScript

```ts
import IndoorStep, { encode, decode, validate, loadSearchPack, nearestPlace } from "indoorstep";
import searchPack from "indoorstep/search-pack";

// 1. Encode WGS84 coordinates (with optional 3D floor & spot)
const pin = encode(51.5007, -0.1246, { floor: "U3", spot: "GATE2" });
console.log(pin.code);        // GBLON-S073-E021-95-U3:GATE2
console.log(pin.building10m); // GBLON-S073-E021-02 (10 m building block)
console.log(pin.privacy100m); // GBLON-S07X-E02X-0S (100 m privacy block)
console.log(pin.summary);     // London (GBLON) ↓ 730 m South, → 210 m East · Spot 9 · Up 3 floors · Sign GATE2

// 2. Decode back to exact WGS84 coordinates
const decoded = decode(pin.code);
console.log(decoded.lat, decoded.lon, decoded.floor, decoded.spot);

// 3. Offline GF(32) typo validation & single-character/swap recovery
const check = validate("GBLON-S073-E021-96");
console.log(check.valid, check.corrections?.[0]?.code);

// 4. Optional: load the bundled 171k-place offline reverse-geocoder pack
loadSearchPack(searchPack);
console.log(nearestPlace(51.5007, -0.1246)?.summary);
```

### CommonJS

```js
const IndoorStep = require("indoorstep");

const pin = IndoorStep.encode(48.8584, 2.2945);
console.log(pin.display); // FRPAR · N055 · W398 · 5·T
console.log(IndoorStep.distanceBetween("FRPAR-N000-E000-7B", pin.code).meters);
```

## Code Structure & Precision Tiers

Every base IndoorStep Code is strictly 15 alphanumeric characters (`AAAAA-NDDD-EDDD-PC`):

| Tier | Format | Resolution | Example |
|---|---|---|---|
| **Pinpoint** | `AAAAA-NDDD-EDDD-P·C` (`P = 1..9`) | ~3.33 m | `GBLON-S073-E021-95` |
| **Building Block** | `AAAAA-NDDD-EDDD-0·C` (`P = 0`) | 10 m | `GBLON-S073-E021-02` |
| **Privacy Block** | `AAAAA-NDDX-EDDX-0·C` | 100 m | `GBLON-S07X-E02X-0S` |
| **3D Floor & Spot** | Append `-U3`, `-D2`, `-U3:GATE2` | Multi-floor + landmark | `GBLON-S073-E021-95-U3:GATE2` |

- `C` is a Crockford Base32 GF(32) check character (never `I`, `L`, `O`, or `U`) catching 100% of single-character typos and adjacent transpositions completely offline.
- Supports 100% offline conversion to and from WGS84 lat/lon, Plus Codes (OLC), Geohash, DMS, UTM, MGRS, Maidenhead, and India DIGIPIN via `parseAny()` and `allFormats()`.

## Subpath Exports

| Import Path | Contents |
|---|---|
| `indoorstep` | Core encoder, decoder, GF(32) validator, 3D navigation, indoor maze/area router (auto-loads `./cities`) |
| `indoorstep/cities` | 39,671 canonical world places (1,257 downtown metros + 38,414 grid tiles & native-script aliases) |
| `indoorstep/cities-lite` | Lightweight city pack (1,257 metros + 5,010 major places, ~208 KB) |
| `indoorstep/search-pack` | Optional 171,018 extra towns, suburbs & villages for 210k+ offline reverse geocoding |

## CLI Usage

```bash
indoorstep encode 51.5007 -0.1246 --floor U3 --spot GATE2
indoorstep decode GBLON-S073-E021-95-U3:GATE2
indoorstep validate GBLON-S073-E021-96
indoorstep suggest GBLON-S073-E021-96
indoorstep distance FRPAR-N000-E000-7B FRPAR-N055-W398-5T
indoorstep navigate GBLON-S073-E021-95-U0 GBLON-S073-E021-95-U3
indoorstep nearest 51.5007 -0.1246
indoorstep cities London
indoorstep convert "Tokyo"
indoorstep convert "51.5007, -0.1246"
indoorstep --version
```

## License & Trademark

- **SDK Code:** Licensed under [Apache-2.0](LICENSE) by INDOTEC LIMITED (UK Company No. 16181089).
- **Specification & Test Vectors:** Dedicated to the public domain under CC0-1.0.
- **Place Data Attribution:** `indoorstep-cities*.js` and `indoorstep-search-pack.js` are derived from [GeoNames](https://www.geonames.org) under CC-BY 4.0 (see [NOTICE](NOTICE)).
- **Trademark Notice:** "IndoorStep" is a trade mark of INDOTEC LIMITED (UKIPO Application No. UK00004490073, Classes 9 & 42). Apache-2.0 does not grant rights to use INDOTEC LIMITED trade marks or brand assets except as required for reasonable and customary attribution.
