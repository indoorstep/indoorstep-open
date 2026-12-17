# Third-Party Software, Fonts & Open-Data Licenses

IndoorStep (`https://indoorstep.org`, operated by **INDOTEC LIMITED**, UK Co. `16181089`) is licensed under the **Apache License 2.0** ([`LICENSE`](LICENSE)), with its v1.0 specification and test vectors dedicated under **CC0 1.0 Universal** ([`LICENSE-SPEC-CC0`](LICENSE-SPEC-CC0)).

This repository vendors a small set of open-source client libraries and fonts locally so the PWA runs **100% offline with zero external CDN dependencies**. Their copyright notices and license texts are reproduced below.

---

## 1. Vendored Client Libraries (`web/vendor/`)

### MapLibre GL JS (`web/vendor/maplibre-gl.js`, `web/vendor/maplibre-gl.css`)
- **Version:** `4.7.1`
- **Source:** https://github.com/maplibre/maplibre-gl-js
- **License:** BSD 3-Clause License

```text
Copyright (c) 2020-2026 MapLibre contributors
Copyright (c) 2014-2020 Mapbox

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### Protomaps PMTiles (`web/vendor/pmtiles.js`)
- **Source:** https://github.com/protomaps/PMTiles
- **License:** BSD 3-Clause License

```text
Copyright (c) 2021-2026 Protomaps LLC (Brandon Liu)

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### Mozilla PDF.js (`web/vendor/pdf.min.js`, `web/vendor/pdf.worker.min.js`)
- **Source:** https://github.com/mozilla/pdf.js
- **Copyright:** Copyright Mozilla Foundation
- **License:** Apache License, Version 2.0 (full text in [`LICENSE`](LICENSE))

### jsQR (`web/vendor/jsQR.js`)
- **Source:** https://github.com/cozmo/jsQR
- **Copyright:** Copyright Cosmo Wolfe
- **License:** Apache License, Version 2.0 (full text in [`LICENSE`](LICENSE))

---

## 2. Self-Hosted Typefaces (`web/assets/fonts/`)

All bundled web fonts are distributed under the **SIL Open Font License, Version 1.1** (full verbatim text in [`web/assets/fonts/OFL.txt`](web/assets/fonts/OFL.txt)):

- **Geist & Geist Mono** (`geist-latin.woff2`, `geist-latin-ext.woff2`, `geist-mono-latin.woff2`) — Copyright 2023–2026 Vercel Inc. — SIL OFL 1.1
- **Lato** (`lato-*.woff2`) — Copyright 2010–2015 tyPoland Lukasz Dziedzic — SIL OFL 1.1
- **Source Code Pro** (`source-code-pro-latin.woff2`) — Copyright 2010–2024 Adobe Systems Incorporated — SIL OFL 1.1

---

## 3. Open Data & Optional Online Map / Geocoding Services

| Dataset / Service | License | Attribution |
|---|---|---|
| **City Anchor Registry & Offline Search Pack** (`spec/registry-v1.0.json`, `indoorstep-cities*.js`, `indoorstep-search-pack.js`) | CC-BY 4.0 | Derived from [GeoNames](https://www.geonames.org/) (Creative Commons Attribution 4.0 International). |
| **Street Map & Public OSM-Derived Venue Packs** | ODbL 1.0 | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Public OSM-derived `.isdir.json` packs carry `licensing.dataLicense: "ODbL-1.0"`. |
| **Online Vector Tiles & Styles** | OpenFreeMap / OpenMapTiles | [OpenFreeMap](https://openfreemap.org/) © [OpenMapTiles](https://openmaptiles.org/). |
| **Global 3D Buildings (`buildings.pmtiles`) & Places (`places.pmtiles`)** | CDLA Permissive v2.0 / ODbL 1.0 | © [Overture Maps Foundation](https://overturemaps.org/) (combining OpenStreetMap, Microsoft ML, Google Open Buildings & Meta/Microsoft Places). |
| **Great Britain Buildings (`uk-os-buildings`)** | Open Government Licence v3.0 | Contains OS data © Crown copyright and database right (Ordnance Survey OpenMap – Local). |
| **Live London Transit Departures (`/v1/transit/tfl`)** | Open Government Licence v2.0 | Powered by [TfL Open Data](https://tfl.gov.uk/info-for/open-data-users/) (Contains OS data © Crown copyright and database rights; Tube, Elizabeth Line, Overground, DLR & Bus live arrivals). |
| **Outdoor Footpath & Wheelchair Routing** | CC-BY-SA 4.0 / ODbL 1.0 | © [openrouteservice](https://openrouteservice.org/) by HeiGIT (primary when configured) and OSRM / OpenStreetMap contributors. |
| **Institutional Place Enrichment** | CC0 1.0 | [Wikidata](https://www.wikidata.org/) (CC0 1.0 Public Domain). |
| **UK Postcode Lookup** | Open Government Licence v3.0 | [Postcodes.io](https://postcodes.io/) (OS OpenData / ONS). |
| **Coarse IP City Boot Fallback** | CC-BY-SA 4.0 | [GeoJS](https://www.geojs.io/) using GeoLite2 data created by [MaxMind](https://www.maxmind.com/). |
| **Optional Foursquare Places Enrichment** | Commercial API (Optional) | [Foursquare Places API](https://location.foursquare.com/) — invoked strictly when an operator configures `FOURSQUARE_API_KEY` for venue tenant enrichment & drift checks. |
| **Optional Bot Protection** | Commercial Service (Optional) | [Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/) — invisible/managed abuse verification enabled strictly when `TURNSTILE_SITE_KEY` & `TURNSTILE_SECRET_KEY` are configured. |
| **Optional Satellite Tile Layer** | Commercial (ArcGIS Location Platform) | Powered by Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community (UI display only; never fed to AI Vision). |
