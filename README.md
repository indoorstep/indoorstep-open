# IndoorStep Open — Standard, SDKs & Self-Hostable Offline 3D Viewer

[![Spec Version](https://img.shields.io/badge/spec-1.0.0%20frozen-0E7C7B)](spec/INDOORSTEP-SPEC-1.0.html)
[![Standard & SDKs](https://img.shields.io/badge/standard%20%26%20SDKs-CC0--1.0%20%2F%20Apache--2.0-1D7A44)](LICENSE)
[![Viewer & Server](https://img.shields.io/badge/viewer%20%26%20server-AGPL--3.0-7C3AED)](LICENSE-VIEWER-AGPL3)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-F5C518)](#sdks--packages)

**IndoorStep Open** (`github.com/indoorstep/indoorstep-open`) is the public **Open Core** repository for **[IndoorStep™](https://indoorstep.org)** — providing:
1. The **frozen, patent-free IndoorStep Code v1.0 location standard** (`spec/`), conformance vectors, and zero-dependency **JavaScript, Python & Go SDKs** (`packages/`).
2. The complete **self-hostable offline 2D/3D indoor wayfinding viewer & continuity server** (`viewer/`, `server/open-server.js`, `Dockerfile`) so any mall, hospital, university, airport, or city can run its `.isdir.json` building maps forever with **zero vendor lock-in** and **zero dependency on `indoorstep.org`**.

> **Zero Lock-In & 5-Minute Business Continuity:** Read **[`RECOVERY.md`](RECOVERY.md)** for the exact step-by-step continuity playbook proving how any venue can migrate or recover in under 5 minutes using its exported `.isdir.json` file + `docker compose up`.

---

## Dual-Zone Open Licensing (Clear Boundary)

| Directory / Component | License | Commercial & Self-Host Rights |
|---|---|---|
| `spec/` (v1.0 math, grammar, registry SHA-256, test vectors) | **[CC0-1.0](LICENSE-SPEC-CC0)** (Public Domain) | Unrestricted worldwide use, zero royalties, patent-safe. |
| `packages/js`, `packages/python`, `packages/go`, `examples/`, `extensions/` | **[Apache-2.0](LICENSE)** | Embed freely in closed-source, commercial, or government software. |
| `viewer/`, `server/open-server.js`, `Dockerfile`, `docker-compose.yml`, `deploy/` | **[AGPL-3.0](LICENSE-VIEWER-AGPL3)** | **Free forever (£0)** for venues to self-host unmodified maps & embeds; requires modified network-served forks to share viewer/server source changes under AGPL-3.0. |
| **Venue Map Files (`.isdir.json`, `.imdf.zip`, `.status.json`)** | **Owned by the Venue** | Your floorplans (including 1-click **OGC / Apple IMDF 1.0 `.imdf.zip`** exports) and operational data remain 100% yours; AGPL does **not** cover your data files. |

*Note: Optional commercial cloud automation — including IndoorStep's AI Floorplan Studio, Universal **IndoorStep IMDF** (OGC IMDF 1.0 + `indoorstep.ext.json`) AutoCAD `.dxf`/`.dwg` / QGIS / Live OSM Converter & 1-Click Auto-Heal, multi-wing auto-stitching, AI natural-language pack editing, multi-tenant `/venue-admin` staff portal (with Featured Sponsors & Vacant Units "To Let" leasing cards), `istep.to` expiring vanity shortlinks, and managed 24h update SLA — is operated separately as IndoorStep Managed Cloud at **[indoorstep.org](https://indoorstep.org)** by **INDOTEC LIMITED** (UK Co. No. 16181089).*

---

## Quick Start — Self-Host Your 3D Venue Map in 60 Seconds

### Option 1: Docker Compose (Recommended · ~40 MB RAM)
```bash
git clone https://github.com/indoorstep/indoorstep-open.git
cd indoorstep-open

# Drop your exported venue pack into ./packs/ (Bluewater Mall sample included!)
cp /path/to/your-venue.isdir.json ./packs/

docker compose up -d
# Open http://localhost:8787/app?packId=bluewater-shopping-centre-kent-public
```

### Option 2: Bare Node.js (`>= 18`, Zero `npm install`)
```bash
git clone https://github.com/indoorstep/indoorstep-open.git
cd indoorstep-open
PORT=8787 node server/open-server.js
```

### Option 3: Zero-Server Static Hosting
Copy `viewer/` (or the single-file offline bundle `viewer/mobile-offline.html`) + your `.isdir.json` file to Nginx, Apache, S3, GitHub Pages, or Cloudflare Pages.

---

## Quick Start — IndoorStep Code SDKs (Apache-2.0 · Zero Dependencies)

### JavaScript / TypeScript (`packages/js`)
```js
const CP = require("./packages/js/indoorstep.js");
CP.loadCityPack(require("./packages/js/indoorstep-cities.js"));

const pin = CP.encode(51.5007, -0.1246, { floor: "U3", spot: "GATE2" });
console.log(pin.code); // GBLON-...-U3:GATE2
console.log(CP.decode(pin.code));
```

### Python (`packages/python`)
```bash
PYTHONPATH=packages/python python3 -m unittest discover -s packages/python/tests
```

### Go (`packages/go`)
```bash
cd packages/go && go test ./...
```

---

## Self-Hosted API Endpoints (`server/open-server.js`)

| Endpoint | Purpose |
|---|---|
| `GET /` · `GET /app` | Full offline 2D/3D indoor wayfinding PWA (step-free lifts, search, voice search, Car Saver, QR scanner, 14 locales) |
| `GET /<INDOORSTEP_CODE>` · `GET /<X1>/<X2>/<X3>` | Zero-redirect QR plaque deep-links & multi-stop routes |
| `GET /v1/health` | Liveness & local pack count (`no-store`) |
| `GET /v1/encode?lat=&lon=` · `GET /v1/decode?code=` · `GET /v1/validate?code=` | Offline IndoorStep Code REST API |
| `GET /v1/packs` · `GET /v1/packs/:id` | Lists & serves local `.isdir.json` packs from `PACKS_DIR` (supports `?manifest=1` and `?floor=U0`) |
| `GET /v1/packs/:id/status` | Live operational lift/corridor outages & emergency banner read from `packs/<id>.status.json` (`no-store`) |

---

## Run Full Conformance & Continuity Self-Test

```bash
node scripts/verify-open.js
```

Verifies:
1. Zero proprietary/cloud files or secrets present,
2. JS, Python, and Go SDK conformance tests PASS against frozen `spec/test-vectors.json`,
3. `server/open-server.js` boots cleanly and serves `/v1/health`, `/v1/encode`, `/v1/decode`, `/v1/packs`, live `.status.json` outage overrides, `/app`, and QR deep-links.

---

## Need Managed Cloud, AI Floorplan Building, or 24h Staff Updates?
Visit **[indoorstep.org](https://indoorstep.org)** · **[Pricing](https://indoorstep.org/pricing)** · **[Venue Onboarding Guide](https://indoorstep.org/onboarding)** · **Contact:** `hello@indoorstep.org` / `support@indoorstep.org`
