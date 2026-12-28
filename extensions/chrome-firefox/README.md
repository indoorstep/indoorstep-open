# IndoorStep Browser Extension (Chrome, Edge, Brave & Firefox)

100% offline Manifest V3 extension that lets you right-click any **Google Maps**, **OpenStreetMap**, **Apple Maps**, or **Bing Maps** page, link, or highlighted coordinate pair to instantly copy a 3.33 m **IndoorStep Code** — with **zero network permissions and zero tracking**.

## Features
- **Right-click Context Menu:**
  - `Copy IndoorStep Code (15-char)` (e.g. `FRPAR-N055-W398-82`)
  - `Copy 10-Char Local IndoorStep Code` (e.g. `N055-W398-82`)
  - `Copy Courier Delivery Note` (IndoorStep Code + `indoorstep.org` + Google Maps + Apple Maps links)
  - `Open in IndoorStep Map`
- **Toolbar Popup Converter:** Auto-reads the active map tab, supports optional 3D floors (`U0`–`U4`, `D1`–`D2`), offline GF(32) typo healing, `0/O` & `1/I/l` lookalike auto-fix, NATO phonetic readout, and self-hosted **Lato** + **Source Code Pro** slashed-zero typography.

## Install in 30 Seconds

### Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this folder (`extensions/chrome-firefox`).

### Firefox (121+)
1. Copy `manifest.firefox.json` over `manifest.json` (zero-warning Firefox MV3 `background.scripts` manifest), or load from a copy of this folder.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `manifest.json`.

## Privacy & Core Parity
- Uses **zero** `<all_urls>` or remote host permissions (`contextMenus`, `activeTab`, `scripting`, `clipboardWrite` only).
- Bundles `indoorstep.js` (automatically SHA-256 synced from `packages/js/indoorstep.js` by `scripts/build-all.js` and enforced by `scripts/check-contracts.js`) + all **39,671 canonical world cities** (`indoorstep-cities.js`, Apache-2.0) and self-hosted Lato & Source Code Pro fonts locally — zero analytics or external requests.
