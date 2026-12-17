# IndoorStep Registry Governance & Immutability Contract

## 1. Constitutional Append-Only Freeze Rule (v1.0.0)

Physical plaques, emergency dispatch maps, and civic databases depend on **permanent address stability**. Therefore, the IndoorStep Frozen Public Standard (`spec_version: 1.0.0`) enforces the following irreversible rules:

1. **Zero Drift on Frozen Layer-1 Metros:** None of the 1,257 frozen Layer-1 downtown Metro anchors (`spec/registry-v1.0.json`) may EVER have their 5-character code reassigned, deleted, or their anchor `(lat, lon)` coordinate moved.
2. **Zero Drift on Frozen Layer-2 Tile Aliases:** None of the 22,282 frozen Layer-2 Power-of-2 tile aliases may EVER be reassigned to a different tile.
3. **Immutable Global Grid Geometry:** `TILE_LAT_DEG = 0.178`, `METRO_HALF_M = 9980.0`, the Power-of-2 column thresholds (`60.5° / 76.0° / 83.2° / 86.7° / 88.5°`), the latitude-coupled WGS84 ellipsoid formulas, and the GF(32) polynomial `x^5 + x^2 + 1` with weights `[1,2,4,8,16,5,10,20,13,26,17,7,14,28]` are permanently frozen for Spec 1.0.
4. **Append-Only Growth:** Future minor registry updates (`v1.1`, `v1.2`) may ONLY assign aliases to **currently unassigned** Power-of-2 grid tiles (`0XXXX`/`1XXXX`) — and the old raw grid ID remains permanently decodable via `decode()` and normalizable via `canonicalize()`.

## 2. Cryptographic Verification

Every release publishes a SHA-256 digest of the canonical registry snapshot:

```bash
cd spec
shasum -a 256 -c registry-v1.0.sha256
```

## 3. Patent, Trademark & Licensing Pledge

The IndoorStep specification and test vectors are dedicated to the public domain under **CC0 1.0 Universal**. All official SDK implementations are licensed under **Apache-2.0**, which includes an explicit, irrevocable royalty-free patent grant.

**Trademark Notice:** **IndoorStep™** is a trademark of **INDOTEC LIMITED** (UK Company No. `16181089`; UKIPO Trade Mark Application No. `UK00004490073`, Classes 9 & 42, filed 16 December 2026). Consistent with Apache-2.0 Section 6 and CC0-1.0, anyone may freely implement, fork, or self-host the open specification and SDKs, while trademark rights protect users against spoofed or unauthorised "Official IndoorStep" services and plaques.

## 4. Open-Core Permanence & Continuity Guarantee ("Un-Rug-Pullable Standard")

Adopting a location code on physical plaques, parcel labels, or municipal systems requires hard legal and architectural recourse — not just a founder's promise.

1. **Irrevocable Public Domain & Apache-2.0 Core:** Once dedicated under CC0 1.0 (specification, math, GF(32) polynomial, test vectors) and Apache-2.0 (JS, Python, Go SDKs, standalone offline HTML apps, and self-hostable Docker server), **not even the original authors can retroactively revoke v1.0, add royalties, or paywall existing releases**.
2. **Zero-Server Math (Even QR Codes Survive Offline):** Every IndoorStep string (`GBLON-N398-E843-30-D2.5:C42`) and multi-stop route (`X1/X2/X3`) contains its complete coordinates mathematically. Even if `indoorstep.org` and `api.indoorstep.org` ceased operating tomorrow, every printed code and QR payload (`https://indoorstep.org/GBLON-...`) remains 100% decodable offline via any copy of the SDK, the downloadable single-file offline app (`mobile-offline.html` / `standalone.html`), or any clean-room implementation.
3. **Clear Open-Core Boundary:**
   - **Always Free Forever (Core):** v1.0 spec, frozen city registry, JS/Python/Go SDKs, 3D floor & 50-stop route math, GF(32) typo repair, offline PWA, self-hostable Docker server, and single-file offline bundles.
   - **Optional Paid Value-Added Services:** Managed high-volume cloud APIs, owner-verified custom building aliases (`indoorstep.org/@...`), voice/OCR AI, bulk physical plaque fulfillment, and enterprise SLAs. Paid services sustain hosting without ever gating core encoding, decoding, scanning, or self-hosting.
4. **Multi-Archive Distribution & Own-Domain Portability:** Frozen v1.0 artifacts are mirrored across independent registries (GitHub, npm, PyPI, Go Module Proxy, and permanent public archives such as Zenodo DOI & Software Heritage). Organizations printing permanent signage may also self-host the Apache-2.0 container under their own domain (`https://maps.yourorg.org/<PIN>`).
5. **Domain Continuity Pledge:** `indoorstep.org` and `api.indoorstep.org` are committed to multi-year registration renewals. In the event the maintainers can no longer operate the public hosted domains, they pledge to provide at least 12 months' public notice and transfer stewardship of the public domains and spec to a recognized open-source / geospatial non-profit steward (such as OSGeo or the Linux Foundation).
