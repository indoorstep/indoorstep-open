# IndoorStep Open — 5-Minute Business Continuity & Disaster Recovery Playbook

> **The Bus-Factor Guarantee:** Even if **INDOTEC LIMITED** (`indoorstep.org`) shuts down permanently tonight, every shopping centre, hospital, university, airport, or council using IndoorStep can restore its exact 2D/3D indoor wayfinding map, step-free routing, search, live lift outages, and printed QR plaques on its **own infrastructure in under 5 minutes** — with **£0 licensing fees** and **zero reprinted plaques**.

---

## Why a One-Person / Lean Company Can Be Trusted by Enterprise & Public-Sector Venues

Unlike closed-source indoor mapping vendors (where your floorplan geometry, routing graph, and QR codes die the day the vendor shuts down or doubles prices), IndoorStep separates **your building & open viewer** from **optional managed cloud tools**:

| Layer | Ownership & License | Survives if `indoorstep.org` shuts down? |
|---|---|---|
| **1. Your Building Map (`.isdir.json` + `.imdf.zip`)** | **100% Venue-Owned** open JSON & **OGC / Apple IMDF 1.0** export (downloadable anytime) | **Yes** — plain UTF-8 JSON with floors, rooms, corridors, lifts, frozen `routingContract` (`graphFrozen: true`), hours & aliases — plus 1-click standards-compliant `GET /v1/packs/<id>/export.imdf.zip` compatible with Apple Maps Indoor & any IMDF viewer. |
| **2. IndoorStep Code Standard & SDKs** | **CC0-1.0 / Apache-2.0** (`spec/`, `packages/js`, `python`, `go`) | **Yes** — frozen v1.0 math + SHA-256 city registry; decodes offline in `< 0.2 ms`. |
| **3. Offline 3D Viewer & Continuity Server** | **AGPL-3.0** (`viewer/`, `server/open-server.js`, `Dockerfile`) | **Yes** — zero-dependency Node.js (~40 MB RAM) OR static HTML/JS/CSS on Nginx/S3/Cloudflare Pages. |
| **4. Live Lift / Escalator Outages** | Plain local JSON file (`packs/<packId>.status.json`) | **Yes** — edit 1 JSON line to close a lift or trigger a fire evacuation banner. |
| **5. Physical Wall QR Plaques** | Printed on your own subdomain (`map.yourvenue.co.uk/...`) | **Yes** — flip **1 DNS CNAME** to your self-hosted server; **0 plaques reprinted**. |

---

## Recovery Option A — 1-Command Docker Self-Hosting (Recommended · < 5 Minutes)

### Prerequisites
- Your exported venue file (e.g. `my-venue.isdir.json`) — download anytime from `/venue-admin` or `https://indoorstep.org/v1/packs/<your-pack-id>`.
- Any Docker host, Linux VM, Google Cloud Run, Fly.io, AWS ECS, or on-premise server (minimum **64 MB RAM**, 0 external databases, 0 API keys).

### Steps
```bash
# 1. Clone the public Open Core repository
git clone https://github.com/indoorstep/indoorstep-open.git
cd indoorstep-open

# 2. Drop your exported venue pack into ./packs/
cp /path/to/my-venue.isdir.json ./packs/

# 3. Start the self-hosted viewer & API on port 8787
docker compose up -d
```

Open:
- **3D Interactive Map:** `http://localhost:8787/app?packId=my-venue`
- **Direct QR Deep-Link:** `http://localhost:8787/GBLON-N398-E843-30-U1`
- **Health Check:** `http://localhost:8787/v1/health`
- **Website Embed (3-Line SDK or Direct Iframe):** `<script src="https://map.yourvenue.co.uk/embed.js" defer></script>` or `<iframe src="https://map.yourvenue.co.uk/app?packId=my-venue&embed=1" ...></iframe>`

---

## Recovery Option B — Bare Node.js (Zero Docker, Zero `npm install`)

```bash
git clone https://github.com/indoorstep/indoorstep-open.git
cd indoorstep-open
cp /path/to/my-venue.isdir.json ./packs/
PORT=8787 node server/open-server.js
```

Requires only Node.js `>= 18`. **Zero `npm install`**, zero native binaries, zero outbound internet calls required once basemap tiles (or local PMTiles) are cached.

---

## Recovery Option C — 100% Static / Zero-Server Hosting (Nginx, S3, GitHub Pages, Cloudflare Pages)

Because IndoorStep's 2D/3D engine, A* corridor router, step-free solver, and search run **100% inside the visitor's browser**, you can also host the `viewer/` directory on any static web server (or distribute the single-file `viewer/mobile-offline.html` offline bundle) and load your `.isdir.json` directly via static URL.

---

## Updating Lift Outages, Closures & Shops Without a Cloud Portal

1. **Toggle a Broken Lift, Escalator, Corridor, or Fire Evacuation Banner:**
   Create or edit `packs/<pack-id>.status.json` (changes take effect immediately — zero server restart required!):
   ```json
   {
     "lifts": ["Main Atrium Lift A"],
     "escalators": [],
     "corridors": [],
     "closedRooms": [],
     "emergencyMode": "none",
     "emergencyMessage": "",
     "disableAllLifts": false,
     "note": "Main Atrium Lift A undergoing maintenance — step-free routes automatically use West Wing Lift B."
   }
   ```
   See `packs/bluewater-shopping-centre-kent-public.status.example.json` for a ready-to-copy template.

2. **Rename a Shop or Change Opening Hours:**
   Open `packs/<pack-id>.isdir.json` in any text editor, update the `name`, `aliases`, or `openingHours` field on the spot/room entry, and save. Reloading `/app?packId=<pack-id>` reflects the change immediately.

---

## Custom Domain Continuity for Printed QR Plaques (Zero Reprinting)

When printing permanent lobby standees or car-park wall plaques:
1. Point a subdomain such as `map.yourvenue.co.uk` via DNS `CNAME` to `indoorstep.org` (while using IndoorStep Managed Cloud).
2. Print QR URLs using your own hostname (`https://map.yourvenue.co.uk/GBBAS-N012-E034-5A-U0?p=1&packId=your-venue`).
3. If you ever choose to self-host — or if `indoorstep.org` ceases operation — simply point that single DNS `CNAME` to your own `indoorstep-open` server. **Every printed wall plaque continues working seamlessly without reprinting a single sticker.**

---

## Licensing Clarity (Apache-2.0 / CC0-1.0 + AGPL-3.0)

- **Self-hosting unmodified `indoorstep-open` for your venue's visitors or staff:** **£0 forever**, zero royalties, zero obligation to open-source your venue's private `.isdir.json` floorplans or website code.
- **Using the `IndoorStep Code` spec & SDKs (`packages/js`, `python`, `go`) in proprietary apps:** **Permissive Apache-2.0 / CC0-1.0** — embed freely in any commercial or government software.
- **Building a competing hosted SaaS by modifying the `viewer/` or `server/` code:** Covered by **AGPL-3.0**, requiring modified network-served source changes to be shared back under AGPL-3.0.
