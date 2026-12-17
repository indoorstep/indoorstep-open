# Contributing to IndoorStep

Contributions are welcome — especially **new zero-dependency language SDKs** (Rust, Dart/Flutter, Swift, Kotlin/Java, C#, PHP, Ruby, C/C++), GIS plugins (QGIS, PostGIS, Mapbox/MapLibre), and signage/accessibility tools.

## Conformance Checklist for New Language Ports

Every port under `packages/<lang>/` MUST:

1. **Have zero mandatory runtime dependencies** for core encode/decode/validate/checksum math.
2. **Pass 100% bit-for-bit parity** against `spec/test-vectors.json` (`code_3m`, `code_10m`, `code_100m`, `grid_code`, `decoded_lat`, `decoded_lon` within `1e-6` deg).
3. **Pass the 0-flip boundary test:** `encode(decode(encode(lat, lon))) == encode(lat, lon)` across `1,000+` jittered points along `±9,980 m` Layer-1 metro borders and Layer-2 tile seams.
4. **Embed the 173-metro Tier-0 core** (or provide an opt-in zero-file constructor) AND support loading the `v: 2` prefix-delta city pack (`indoorstep-cities.js` / `registry-v1.0.json`).
5. **Implement GF(32) check char (`calcCheckChar`), optional checked 3D floor (`calcFloorCheckChar`), `canonicalize()`, and `suggestCorrections()`.**
6. **Add a CI job** in `.github/workflows/ci.yml`.

## Ground Rules for Pull Requests

- Never modify frozen Layer-1 metro coordinates or reassign existing aliases (see `GOVERNANCE.md`).
- Keep `spec/test-vectors.json` passing across JS, Python, and Go on every PR.
