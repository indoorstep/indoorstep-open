// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Level 2 — True Offline Streets Engine (OPFS + IndexedDB + Cache Storage)
 * Supports BOTH:
 *   1) One-tap Regional City Vector Packs (OpenFreeMap Liberty vector tiles + sprites + Noto Sans glyphs,
 *      zooms 6..14 overzoomable to zoom 21 / 3.33 m squares, served via isoffline:// with 0 network!)
 *   2) Full-Metro Regional Protomaps .pmtiles Archives stored in OPFS (with automatic IndexedDB Blob
 *      fallback for Safari/older browsers), streamed lazily by byte-range via pmtiles://istep-local/<id>
 *      with zero RAM bloat and auto-detected Protomaps v3/v4 or OpenMapTiles offline styling!
 */
(function(global){
  "use strict";

  const DB_NAME = "indoorstep-offline-db";
  const DB_VER = 1;
  const STORE_PACKS = "packs";
  const STORE_BLOBS = "pmtiles_blobs";
  const CACHE_NAME = "indoorstep-offline-streets-v1";
  const OPFS_DIR = "indoorstep-pmtiles";
  const DEFAULT_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
  // OpenFreeMap offline Terms of Service ceilings: <= 3,000 tiles, <= 50 MB, <= 4 parallel requests
  const MAX_OFM_CONCURRENCY = 3;
  const MAX_OFM_BYTES = 48 * 1024 * 1024;
  const OFM_ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> &middot; Data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL)';
  const PMTILES_ATTRIBUTION = '<a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL)';
  const CANON_ORIGIN = "https://indoorstep.offline";

  let _dbPromise = null;
  let _pmProtocol = null;
  let _protocolsRegistered = false;
  let _registeredPMTiles = new Map(); // packId -> PMTiles instance

  // ---------------------------------------------------------------------------
  // IndexedDB Helpers (Pack Metadata + Fallback Blob Store)
  // ---------------------------------------------------------------------------
  function openDB(){
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        return reject(new Error("IndexedDB is unavailable in this browser."));
      }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open offline DB"));
    });
    return _dbPromise;
  }

  function idbTx(storeName, mode, fn){
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let resVal;
      try { resVal = fn(store, tx); } catch (e) { return reject(e); }
      if (resVal && typeof resVal.onsuccess !== "undefined") {
        resVal.onsuccess = () => resolve(resVal.result);
        resVal.onerror = () => reject(resVal.error);
      } else {
        tx.oncomplete = () => resolve(resVal);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("IDB transaction aborted"));
      }
    }));
  }

  function notifySwOfflineStreetsChanged(){
    try {
      if (typeof navigator !== "undefined" && navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "OFFLINE_STREETS_CHANGED" });
      }
    } catch (_) {}
  }

  async function putPackMeta(meta){
    const r = await idbTx(STORE_PACKS, "readwrite", s => s.put(meta));
    notifySwOfflineStreetsChanged();
    return r;
  }

  async function deletePackMeta(id){
    const r = await idbTx(STORE_PACKS, "readwrite", s => s.delete(id));
    notifySwOfflineStreetsChanged();
    return r;
  }

  async function listPacks(){
    try {
      const all = await idbTx(STORE_PACKS, "readonly", s => s.getAll());
      return (all || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch (e) {
      return [];
    }
  }

  async function getPackMeta(id){
    try {
      return await idbTx(STORE_PACKS, "readonly", s => s.get(id));
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // OPFS + IndexedDB Blob Storage for .pmtiles Archives
  // ---------------------------------------------------------------------------
  async function getOpfsDir(create){
    if (!navigator.storage || typeof navigator.storage.getDirectory !== "function") return null;
    try {
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle(OPFS_DIR, { create: !!create });
    } catch (e) {
      return null;
    }
  }

  async function savePMTilesBlob(id, blob){
    const safeName = id.replace(/[^a-zA-Z0-9._-]/g, "_") + ".pmtiles";
    // Prefer OPFS (zero-RAM disk-backed File handle) when createWritable is available
    const dir = await getOpfsDir(true);
    if (dir) {
      try {
        const fh = await dir.getFileHandle(safeName, { create: true });
        if (typeof fh.createWritable === "function") {
          const w = await fh.createWritable();
          await w.write(blob);
          await w.close();
          return { backend: "opfs", fileName: safeName };
        }
      } catch (e) {
        // Safari/restricted context without createWritable -> fall through to IndexedDB
      }
    }
    await idbTx(STORE_BLOBS, "readwrite", s => s.put({ id, blob, savedAt: Date.now() }));
    return { backend: "idb", fileName: safeName };
  }

  async function readPMTilesBlob(pack){
    if (!pack) return null;
    if (pack.backend === "opfs" && pack.fileName) {
      const dir = await getOpfsDir(false);
      if (dir) {
        try {
          const fh = await dir.getFileHandle(pack.fileName, { create: false });
          return await fh.getFile();
        } catch (e) {}
      }
    }
    try {
      const rec = await idbTx(STORE_BLOBS, "readonly", s => s.get(pack.id));
      return rec ? rec.blob : null;
    } catch (e) {
      return null;
    }
  }

  async function removePMTilesBlob(pack){
    if (!pack) return;
    if (pack.backend === "opfs" && pack.fileName) {
      const dir = await getOpfsDir(false);
      if (dir) {
        try { await dir.removeEntry(pack.fileName); } catch (e) {}
      }
    }
    try { await idbTx(STORE_BLOBS, "readwrite", s => s.delete(pack.id)); } catch (e) {}
  }

  async function requestPersistence(){
    try {
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        return await navigator.storage.persist();
      }
    } catch (e) {}
    return false;
  }

  async function getStorageEstimate(){
    let used = 0, quota = 0, persisted = false;
    try {
      if (navigator.storage && typeof navigator.storage.estimate === "function") {
        const est = await navigator.storage.estimate();
        used = est.usage || 0;
        quota = est.quota || 0;
      }
      if (navigator.storage && typeof navigator.storage.persisted === "function") {
        persisted = await navigator.storage.persisted();
      }
    } catch (e) {}
    const packs = await listPacks();
    const packBytes = packs.reduce((sum, p) => sum + (p.byteSize || 0), 0);
    const hasOpfs = !!(navigator.storage && typeof navigator.storage.getDirectory === "function");
    return { used, quota, persisted, packBytes, packCount: packs.length, hasOpfs };
  }

  // ---------------------------------------------------------------------------
  // Web Mercator Tile Math
  // ---------------------------------------------------------------------------
  function lon2tileX(lon, z){
    const n = Math.pow(2, z);
    const clamped = Math.max(-180, Math.min(180, lon));
    const raw = Math.floor(((clamped + 180) / 360) * n);
    return Math.max(0, Math.min(n - 1, raw));
  }

  function lat2tileY(lat, z){
    const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
    const rad = clamped * Math.PI / 180;
    const n = Math.pow(2, z);
    const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
    return Math.max(0, Math.min(n - 1, y));
  }

  function bboxForRadiusKm(lat, lon, radiusKm){
    const dLat = radiusKm / 111.32;
    const cosLat = Math.max(0.12, Math.cos(lat * Math.PI / 180));
    const dLon = Math.min(179, radiusKm / (111.32 * cosLat));
    return {
      minLat: Math.max(-85.0, lat - dLat),
      maxLat: Math.min(85.0, lat + dLat),
      minLon: Math.max(-180, lon - dLon),
      maxLon: Math.min(180, lon + dLon)
    };
  }

  // Optional native gzip compression for ~3.5x smaller offline vector tile storage on flash
  const HAS_GZIP = typeof CompressionStream === "function" && typeof DecompressionStream === "function";

  async function gzipBytes(buf){
    if (!HAS_GZIP) return { bytes: buf, compressed: false };
    try {
      const cs = new CompressionStream("gzip");
      const w = cs.writable.getWriter();
      w.write(new Uint8Array(buf));
      w.close();
      const out = await new Response(cs.readable).arrayBuffer();
      return { bytes: out, compressed: true };
    } catch (e) {
      return { bytes: buf, compressed: false };
    }
  }

  async function gunzipIfNeeded(resp){
    const raw = await resp.arrayBuffer();
    if (resp.headers && resp.headers.get("X-CP-Gzip") === "1" && HAS_GZIP) {
      const ds = new DecompressionStream("gzip");
      const w = ds.writable.getWriter();
      w.write(new Uint8Array(raw));
      w.close();
      return new Response(ds.readable).arrayBuffer();
    }
    return raw;
  }

  function computeTilesForRadius(lat, lon, radiusKm, maxZoom){
    const mz = Math.min(14, Math.max(10, maxZoom || 14));
    const bbox = bboxForRadiusKm(lat, lon, radiusKm);
    const list = [];
    const seen = new Set();
    const add = (z, x, y) => {
      const k = z + "/" + x + "/" + y;
      if (!seen.has(k)) { seen.add(k); list.push({ z, x, y }); }
    };
    // Regional anchor overview zoom (z=9) + detailed street/building zooms (z=10..14 -> overzooms to z21 / 3.33m!)
    add(9, lon2tileX(lon, 9), lat2tileY(lat, 9));
    const MAX_TILES = 1200;
    for (let z = 10; z <= mz; z++) {
      const x0 = lon2tileX(bbox.minLon, z), x1 = lon2tileX(bbox.maxLon, z);
      const y0 = lat2tileY(bbox.maxLat, z), y1 = lat2tileY(bbox.minLat, z);
      const xMin = Math.min(x0, x1), xMax = Math.max(x0, x1);
      const yMin = Math.min(y0, y1), yMax = Math.max(y0, y1);
      for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
          if (list.length >= MAX_TILES) break;
          add(z, x, y);
        }
        if (list.length >= MAX_TILES) break;
      }
    }
    // Realistic urban OpenFreeMap MVT size: ~150 KB gzipped on flash (~260 KB without CompressionStream) + ~650 KB sprites/glyphs
    const kbPerTile = HAS_GZIP ? 150 : 260;
    const estMB = Math.max(0.8, (list.length * kbPerTile + 650) / 1024);
    return { bbox, tiles: list, tileCount: list.length, estMB: Number(estMB.toFixed(1)), maxZoom: mz };
  }

  // ---------------------------------------------------------------------------
  // Built-in World Country Bounding Boxes (Mainland-Cleaned for Accurate Tiles)
  // Format: [ISO2, Name, [minLon, minLat, maxLon, maxLat], Aliases]
  // ---------------------------------------------------------------------------
  const CURATED_COUNTRIES = [
    ["GB","United Kingdom",[-8.2,49.9,1.8,58.7],"uk britain england scotland wales"],
    ["US","United States (Contiguous)",[-124.8,24.5,-66.9,49.4],"usa america"],
    ["IN","India",[68.1,6.7,97.4,35.6],"bharat"],
    ["FR","France (Mainland)",[-5.2,41.3,9.6,51.1],"france"],
    ["DE","Germany",[5.85,47.25,15.05,55.06],"deutschland"],
    ["JP","Japan",[129.3,30.9,145.8,45.6],"nippon"],
    ["SG","Singapore",[103.6,1.22,104.05,1.48],"singapore"],
    ["CH","Switzerland",[5.95,45.81,10.50,47.81],"schweiz suisse"],
    ["NL","Netherlands",[3.35,50.75,7.23,53.56],"holland"],
    ["AE","United Arab Emirates",[51.5,22.6,56.4,26.1],"uae dubai abu dhabi"],
    ["AU","Australia",[112.9,-43.7,153.7,-10.6],"australia oz"],
    ["CA","Canada (Southern/Populated)",[-139.1,41.7,-52.6,62.0],"canada"],
    ["IT","Italy",[6.6,36.6,18.6,47.1],"italia"],
    ["ES","Spain (Mainland)",[-9.3,35.9,4.4,43.8],"espana"],
    ["PT","Portugal (Mainland)",[-9.5,36.9,-6.1,42.2],"portugal"],
    ["IE","Ireland",[-10.5,51.4,-5.9,55.4],"eire"],
    ["BE","Belgium",[2.54,49.49,6.41,51.51],"belgique"],
    ["LU","Luxembourg",[5.73,49.44,6.53,50.18],"luxembourg"],
    ["AT","Austria",[9.53,46.37,17.16,49.02],"osterreich"],
    ["PL","Poland",[14.1,49.0,24.15,54.85],"polska"],
    ["CZ","Czechia",[12.09,48.55,18.86,51.06],"czech republic"],
    ["DK","Denmark",[8.07,54.55,15.19,57.75],"danmark"],
    ["SE","Sweden",[10.95,55.33,24.17,69.06],"sverige"],
    ["NO","Norway",[4.5,57.95,31.1,71.2],"norge"],
    ["FI","Finland",[20.5,59.8,31.6,70.1],"suomi"],
    ["IS","Iceland",[-24.5,63.3,-13.4,66.6],"iceland"],
    ["GR","Greece",[19.3,34.8,28.3,41.8],"hellas"],
    ["TR","Turkey",[25.6,35.8,44.8,42.1],"turkiye"],
    ["HR","Croatia",[13.49,42.38,19.45,46.55],"hrvatska"],
    ["SI","Slovenia",[13.37,45.42,16.61,46.88],"slovenia"],
    ["HU","Hungary",[16.11,45.74,22.90,48.59],"magyarorszag"],
    ["RO","Romania",[20.26,43.62,29.72,48.27],"romania"],
    ["BG","Bulgaria",[22.35,41.23,28.61,44.22],"bulgaria"],
    ["SK","Slovakia",[16.83,47.73,22.57,49.61],"slovakia"],
    ["UA","Ukraine",[22.13,44.38,40.23,52.38],"ukraine"],
    ["MT","Malta",[14.18,35.80,14.58,36.09],"malta"],
    ["CY","Cyprus",[32.25,34.62,34.60,35.71],"cyprus"],
    ["KR","South Korea",[125.0,33.1,129.6,38.6],"korea"],
    ["TW","Taiwan",[120.0,21.88,122.02,25.31],"taiwan"],
    ["HK","Hong Kong",[113.83,22.15,114.44,22.56],"hong kong"],
    ["CN","China",[73.5,18.1,135.1,53.6],"china"],
    ["TH","Thailand",[97.3,5.6,105.7,20.5],"thailand"],
    ["VN","Vietnam",[102.1,8.4,109.5,23.4],"vietnam"],
    ["MY","Malaysia",[99.6,0.85,119.3,7.4],"malaysia"],
    ["ID","Indonesia",[95.0,-11.0,141.0,6.1],"indonesia"],
    ["PH","Philippines",[116.9,4.6,126.6,21.1],"philippines"],
    ["LK","Sri Lanka",[79.65,5.91,81.89,9.84],"sri lanka"],
    ["NP","Nepal",[80.05,26.35,88.20,30.45],"nepal"],
    ["BD","Bangladesh",[88.01,20.73,92.68,26.64],"bangladesh"],
    ["PK","Pakistan",[60.87,23.69,77.84,37.09],"pakistan"],
    ["NZ","New Zealand",[166.4,-47.3,178.6,-34.3],"aotearoa"],
    ["SA","Saudi Arabia",[34.5,16.3,55.7,32.2],"saudi ksa"],
    ["QA","Qatar",[50.74,24.47,51.64,26.19],"qatar doha"],
    ["BH","Bahrain",[50.45,25.79,50.67,26.29],"bahrain"],
    ["KW","Kuwait",[46.55,28.52,48.43,30.10],"kuwait"],
    ["OM","Oman",[51.99,16.64,59.84,26.40],"oman"],
    ["IL","Israel",[34.26,29.49,35.90,33.34],"israel"],
    ["JO","Jordan",[34.95,29.18,39.30,33.38],"jordan"],
    ["LB","Lebanon",[35.10,33.05,36.63,34.69],"lebanon"],
    ["EG","Egypt",[24.7,22.0,36.9,31.7],"egypt"],
    ["MA","Morocco",[-13.2,27.6,-0.99,35.93],"morocco"],
    ["ZA","South Africa",[16.45,-34.84,32.90,-22.12],"south africa"],
    ["KE","Kenya",[33.9,-4.7,41.9,5.05],"kenya"],
    ["NG","Nigeria",[2.67,4.27,14.68,13.89],"nigeria"],
    ["GH","Ghana",[-3.26,4.73,1.20,11.18],"ghana"],
    ["TZ","Tanzania",[29.3,-11.75,40.45,-0.98],"tanzania"],
    ["ET","Ethiopia",[32.99,3.40,48.0,14.90],"ethiopia"],
    ["MU","Mauritius",[57.30,-20.53,57.82,-19.97],"mauritius"],
    ["BR","Brazil",[-74.0,-33.8,-34.8,5.3],"brasil"],
    ["MX","Mexico",[-117.1,14.5,-86.7,32.7],"mexico"],
    ["AR","Argentina",[-73.6,-55.1,-53.6,-21.8],"argentina"],
    ["CL","Chile",[-75.7,-55.9,-66.9,-17.5],"chile"],
    ["CO","Colombia",[-79.0,-4.2,-66.85,12.5],"colombia"],
    ["PE","Peru",[-81.35,-18.35,-68.65,-0.04],"peru"],
    ["CR","Costa Rica",[-85.95,8.03,-82.55,11.22],"costa rica"],
    ["PA","Panama",[-83.05,7.20,-77.17,9.65],"panama"],
    ["JM","Jamaica",[-78.37,17.70,-76.18,18.53],"jamaica"],
    ["PR","Puerto Rico",[-67.28,17.92,-65.22,18.52],"puerto rico"],
    ["DO","Dominican Republic",[-72.01,17.47,-68.32,19.93],"dominican"],
    ["BN","Brunei",[114.07,4.00,115.36,5.05],"brunei"],
    ["MO","Macau",[113.52,22.10,113.60,22.22],"macau"],
    ["MC","Monaco",[7.40,43.72,7.44,43.76],"monaco"],
    ["AD","Andorra",[1.41,42.42,1.79,42.66],"andorra"],
    ["LI","Liechtenstein",[9.47,47.04,9.64,47.27],"liechtenstein"],
    ["EE","Estonia",[21.76,57.51,28.21,59.68],"estonia"],
    ["LV","Latvia",[20.97,55.67,28.24,58.09],"latvia"],
    ["LT","Lithuania",[20.94,53.89,26.84,56.45],"lithuania"],
    ["RS","Serbia",[18.84,42.23,23.01,46.19],"serbia"],
    ["AL","Albania",[19.26,39.64,21.06,42.66],"albania"],
    ["GE","Georgia",[40.00,41.05,46.72,43.59],"georgia"],
    ["AM","Armenia",[43.44,38.84,46.64,41.30],"armenia"],
    ["AZ","Azerbaijan",[44.77,38.39,50.39,41.91],"azerbaijan"],
    ["KZ","Kazakhstan",[46.49,40.56,87.31,55.44],"kazakhstan"],
    ["UZ","Uzbekistan",[55.99,37.18,73.14,45.59],"uzbekistan"],
    ["KH","Cambodia",[102.33,10.40,107.63,14.69],"cambodia"],
    ["LA","Laos",[100.08,13.91,107.64,22.51],"laos"],
    ["MM","Myanmar",[92.19,9.78,101.17,28.55],"burma"],
    ["MN","Mongolia",[87.73,41.57,119.93,52.15],"mongolia"],
    ["TN","Tunisia",[7.52,30.23,11.60,37.54],"tunisia"],
    ["DZ","Algeria",[-8.67,18.96,11.99,37.09],"algeria"],
    ["UG","Uganda",[29.57,-1.48,35.04,4.23],"uganda"],
    ["RW","Rwanda",[28.86,-2.84,30.90,-1.05],"rwanda"],
    ["SN","Senegal",[-17.54,12.30,-11.35,16.69],"senegal"],
    ["EC","Ecuador",[-81.08,-5.01,-75.19,1.45],"ecuador"],
    ["UY","Uruguay",[-58.44,-34.98,-53.07,-30.08],"uruguay"],
    ["PY","Paraguay",[-62.65,-27.61,-54.25,-19.29],"paraguay"],
    ["BO","Bolivia",[-69.65,-22.90,-57.45,-9.68],"bolivia"],
    ["VE","Venezuela",[-73.35,0.65,-59.80,12.20],"venezuela"],
    ["GT","Guatemala",[-92.23,13.74,-88.22,17.82],"guatemala"],
    ["CU","Cuba",[-84.95,19.82,-74.13,23.28],"cuba"],
    ["FJ","Fiji",[177.0,-19.2,179.9,-16.1],"fiji"]
  ];

  let _countryCache = null;
  function getCountryList(CP){
    if (_countryCache && (!_countryCache._needsCp || !CP)) return _countryCache;
    const map = new Map();
    const dn = (typeof Intl !== "undefined" && Intl.DisplayNames)
      ? (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { return null; } })()
      : null;

    for (const [code, name, bbox, aliases] of CURATED_COUNTRIES) {
      map.set(code, {
        code, name, bbox,
        center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2],
        aliases: (aliases || "").toLowerCase(),
        curated: true
      });
    }

    // Automatically fill any additional ISO country present in IndoorStep's offline places!
    const metros = (CP && Array.isArray(CP.METROS)) ? CP.METROS : [];
    const extraBoxes = {};
    for (const m of metros) {
      if (!m || !m.country || map.has(m.country)) continue;
      if (!extraBoxes[m.country]) {
        extraBoxes[m.country] = [m.lon, m.lat, m.lon, m.lat];
      } else {
        const b = extraBoxes[m.country];
        if (m.lon < b[0]) b[0] = m.lon;
        if (m.lat < b[1]) b[1] = m.lat;
        if (m.lon > b[2]) b[2] = m.lon;
        if (m.lat > b[3]) b[3] = m.lat;
      }
    }
    for (const [code, b] of Object.entries(extraBoxes)) {
      const pad = 0.6;
      const bbox = [
        Math.max(-180, Number((b[0] - pad).toFixed(2))),
        Math.max(-85, Number((b[1] - pad).toFixed(2))),
        Math.min(180, Number((b[2] + pad).toFixed(2))),
        Math.min(85, Number((b[3] + pad).toFixed(2)))
      ];
      let name = code;
      if (dn) { try { name = dn.of(code) || code; } catch (e) {} }
      map.set(code, {
        code, name, bbox,
        center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2],
        aliases: "",
        curated: false
      });
    }

    const list = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    list._needsCp = !metros.length;
    _countryCache = list;
    return list;
  }

  function findCountryByCode(code, CP){
    const cc = String(code || "").toUpperCase().trim();
    if (!cc) return null;
    return getCountryList(CP).find(c => c.code === cc) || null;
  }

  function searchCountries(query, CP, limit){
    const q = String(query || "").trim().toLowerCase();
    const list = getCountryList(CP);
    const maxN = limit || 8;
    if (!q) return list.slice(0, maxN);
    const scored = [];
    for (const c of list) {
      const nm = c.name.toLowerCase();
      const cc = c.code.toLowerCase();
      const al = c.aliases || "";
      let score = 0;
      if (cc === q || nm === q) score = 100;
      else if (al.split(/\s+/).some(w => w === q)) score = 95;
      else if (nm.startsWith(q)) score = 80;
      else if (al.split(/\s+/).some(w => w.startsWith(q))) score = 60;
      else if (nm.includes(q)) score = 45;
      else if (al.includes(q)) score = 30;
      if (score > 0) scored.push({ c, score });
    }
    scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name));
    return scored.slice(0, maxN).map(x => x.c);
  }

  function countTilesForBbox(bbox, minZ, maxZ){
    let total = 0;
    for (let z = minZ; z <= maxZ; z++) {
      const x0 = lon2tileX(bbox[0], z), x1 = lon2tileX(bbox[2], z);
      const y0 = lat2tileY(bbox[3], z), y1 = lat2tileY(bbox[1], z);
      total += (Math.abs(x1 - x0) + 1) * (Math.abs(y1 - y0) + 1);
    }
    return total;
  }

  function describeZoomDetail(z){
    if (z >= 14) return "Full Streets (z" + z + ")";
    if (z >= 12) return "City Streets (z" + z + ")";
    if (z >= 10) return "Regional Roads (z" + z + ")";
    if (z >= 8) return "Highways & Towns (z" + z + ")";
    return "National Highways (z" + z + ")";
  }

  function computeTilesForCountry(country, tier){
    if (!country || !Array.isArray(country.bbox)) return null;
    const bbox = country.bbox;
    const spanDeg = Math.max(Math.abs(bbox[2] - bbox[0]), Math.abs(bbox[3] - bbox[1]));
    const minZoom = spanDeg < 1.8 ? 6 : (spanDeg < 12 ? 5 : 4);
    const tName = tier || "standard";
    const budgets = { overview: 160, standard: 480, detailed: 1850 };
    const budget = budgets[tName] || 480;

    // Pick the highest uniform maxZoom across the entire country that fits cleanly in budget
    let maxZoom = minZoom;
    for (let z = minZoom; z <= 14; z++) {
      const cnt = countTilesForBbox(bbox, minZoom, z);
      if (cnt <= budget) maxZoom = z;
      else break;
    }
    // Guarantee at least 1 zoom step above minZoom when reasonable (e.g. very huge countries)
    if (tName === "detailed" && maxZoom < 8 && countTilesForBbox(bbox, minZoom, 8) <= 2000) maxZoom = 8;

    const tiles = [];
    const seen = new Set();
    for (let z = minZoom; z <= maxZoom; z++) {
      const x0 = lon2tileX(bbox[0], z), x1 = lon2tileX(bbox[2], z);
      const y0 = lat2tileY(bbox[3], z), y1 = lat2tileY(bbox[1], z);
      const xMin = Math.min(x0, x1), xMax = Math.max(x0, x1);
      const yMin = Math.min(y0, y1), yMax = Math.max(y0, y1);
      for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
          const k = z + "/" + x + "/" + y;
          if (!seen.has(k)) { seen.add(k); tiles.push({ z, x, y }); }
        }
      }
    }
    // Calibrated against live OpenFreeMap gzipped tile sizes (~22-35 KB rural/country, ~45-65 KB urban z14)
    const kbPerTile = maxZoom >= 13 ? (HAS_GZIP ? 52 : 110) : (HAS_GZIP ? 28 : 58);
    const estMB = Math.max(0.8, (tiles.length * kbPerTile + 650) / 1024);
    return {
      country,
      tier: tName,
      bbox,
      minZoom,
      maxZoom,
      tiles,
      tileCount: tiles.length,
      estMB: Number(estMB.toFixed(1)),
      detailLabel: describeZoomDetail(maxZoom)
    };
  }

  function buildBBBikeUrl(name, bbox){
    if (!Array.isArray(bbox) || bbox.length !== 4) return "https://extract.bbbike.org/";
    const p = [
      "sw_lng=" + bbox[0].toFixed(4),
      "sw_lat=" + bbox[1].toFixed(4),
      "ne_lng=" + bbox[2].toFixed(4),
      "ne_lat=" + bbox[3].toFixed(4),
      "format=pmtiles",
      "city=" + encodeURIComponent(String(name || "Region").replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 32) || "Region"),
      "lang=en"
    ];
    return "https://extract.bbbike.org/?" + p.join("&");
  }

  // ---------------------------------------------------------------------------
  // Canonical Cache Keys & OpenFreeMap City Vector Pack Downloader
  // ---------------------------------------------------------------------------
  function tileCacheKey(z, x, y){
    return CANON_ORIGIN + "/vtile/" + z + "/" + x + "/" + y + ".pbf";
  }
  function glyphCacheKey(fontstack, range){
    return CANON_ORIGIN + "/glyphs/" + encodeURIComponent(fontstack) + "/" + range + ".pbf";
  }
  function spriteCacheKey(file){
    return CANON_ORIGIN + "/sprite/" + file;
  }
  const STYLE_CACHE_KEY = CANON_ORIGIN + "/style/liberty.json";

  function extractFontsFromStyle(style){
    const fonts = new Set();
    for (const l of (style.layers || [])) {
      const tf = l && l.layout && l.layout["text-font"];
      if (Array.isArray(tf)) {
        for (const item of tf) {
          if (typeof item === "string" && !["literal","case","step","match","coalesce"].includes(item)) {
            fonts.add(item);
          } else if (Array.isArray(item)) {
            for (const sub of item) if (typeof sub === "string") fonts.add(sub);
          }
        }
      }
    }
    if (!fonts.size) {
      fonts.add("Noto Sans Regular");
      fonts.add("Noto Sans Bold");
      fonts.add("Noto Sans Italic");
    }
    return Array.from(fonts).slice(0, 6);
  }

  async function downloadCityVectorPack(opts, onProgress, signal){
    if (typeof caches === "undefined") {
      throw new Error("Browser Cache Storage requires HTTPS or localhost.");
    }
    const lat = Number(opts.lat), lon = Number(opts.lon);
    const radiusKm = Math.max(1, Math.min(20, Number(opts.radiusKm || 5)));
    const name = String(opts.name || "Saved City").trim();
    const anchorId = String(opts.anchorId || "CUSTOM").trim();
    const styleUrl = opts.styleUrl || DEFAULT_STYLE_URL;

    await requestPersistence();
    const cache = await caches.open(CACHE_NAME);

    const report = (phase, done, total, bytes) => {
      if (typeof onProgress === "function") {
        onProgress({ phase, done, total, bytes, pct: total ? Math.min(100, Math.round((done / total) * 100)) : 0 });
      }
    };

    report("Fetching street map style...", 0, 1, 0);
    const stResp = await fetch(styleUrl, { signal, mode: "cors" });
    if (!stResp.ok) throw new Error("Failed to fetch OpenFreeMap style (" + stResp.status + ")");
    const stText = await stResp.text();
    const style = JSON.parse(stText);
    await cache.put(STYLE_CACHE_KEY, new Response(stText, {
      status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }
    }));

    // Discover live vector tile URL template from TileJSON
    let tileTemplate = null;
    let sourceMaxZoom = 14;
    let vectorSourceKey = null;
    for (const [k, src] of Object.entries(style.sources || {})) {
      if (src && src.type === "vector") {
        vectorSourceKey = k;
        if (src.tiles && src.tiles.length) {
          tileTemplate = src.tiles[0];
          sourceMaxZoom = src.maxzoom || 14;
        } else if (src.url) {
          const tjResp = await fetch(src.url, { signal, mode: "cors" });
          if (!tjResp.ok) throw new Error("Failed to fetch vector TileJSON (" + tjResp.status + ")");
          const tjText = await tjResp.text();
          const tj = JSON.parse(tjText);
          await cache.put(src.url, new Response(tjText, {
            status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }
          }));
          if (tj.tiles && tj.tiles.length) tileTemplate = tj.tiles[0];
          if (tj.maxzoom) sourceMaxZoom = tj.maxzoom;
        }
        break;
      }
    }
    if (!tileTemplate) throw new Error("Vector tile template not found in style.");

    let totalBytes = stText.length;

    // Build queue of auxiliary assets (sprites + Noto Sans font glyphs for street labels!)
    const auxTasks = [];
    if (typeof style.sprite === "string" && /^https?:\/\//.test(style.sprite)) {
      for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
        auxTasks.push({
          url: style.sprite + suffix,
          cacheKey: spriteCacheKey("ofm" + suffix),
          ct: suffix.endsWith(".json") ? "application/json" : "image/png"
        });
      }
    }
    if (typeof style.glyphs === "string" && /^https?:\/\//.test(style.glyphs)) {
      const fonts = extractFontsFromStyle(style);
      const ranges = ["0-255", "256-511"];
      for (const f of fonts) {
        for (const r of ranges) {
          auxTasks.push({
            url: style.glyphs.replace("{fontstack}", encodeURIComponent(f)).replace("{range}", r),
            cacheKey: glyphCacheKey(f, r),
            ct: "application/x-protobuf"
          });
        }
      }
    }

    const plan = computeTilesForRadius(lat, lon, radiusKm, sourceMaxZoom);
    const totalItems = auxTasks.length + plan.tiles.length;
    let doneCount = 0;
    let cachedTileKeys = [];
    let failedCount = 0;

    report("Caching map fonts & icons...", 0, totalItems, totalBytes);

    // Fetch auxiliary assets (skip if already in cache)
    for (const item of auxTasks) {
      if (signal && signal.aborted) throw new DOMException("Download cancelled", "AbortError");
      const existing = await cache.match(item.cacheKey);
      if (!existing) {
        try {
          const r = await fetch(item.url, { signal, mode: "cors" });
          if (r.ok) {
            const buf = await r.arrayBuffer();
            totalBytes += buf.byteLength;
            await cache.put(item.cacheKey, new Response(buf, {
              status: 200, headers: { "Content-Type": item.ct }
            }));
          }
        } catch (e) {
          if (e.name === "AbortError") throw e;
        }
      }
      doneCount++;
      report("Caching map fonts & icons...", doneCount, totalItems, totalBytes);
    }

    // Fetch vector tiles politely within OpenFreeMap ToS (<= 4 parallel requests, <= 50 MB cap)
    const CONCURRENCY = MAX_OFM_CONCURRENCY;
    let cursor = 0, byteCapHit = false;
    async function worker(){
      while (cursor < plan.tiles.length && !byteCapHit) {
        if (signal && signal.aborted) throw new DOMException("Download cancelled", "AbortError");
        const t = plan.tiles[cursor++];
        const key = tileCacheKey(t.z, t.x, t.y);
        const url = tileTemplate.replace("{z}", t.z).replace("{x}", t.x).replace("{y}", t.y);
        try {
          const hit = await cache.match(key);
          if (hit) {
            const ab = await hit.clone().arrayBuffer();
            totalBytes += ab.byteLength;
            cachedTileKeys.push(key);
          } else {
            let r = await fetch(url, { signal, mode: "cors" });
            if (r.status === 429) {
              await new Promise(res => setTimeout(res, 1200));
              if (signal && signal.aborted) throw new DOMException("Download cancelled", "AbortError");
              r = await fetch(url, { signal, mode: "cors" });
            }
            if (r.ok) {
              const rawBuf = await r.arrayBuffer();
              const packed = await gzipBytes(rawBuf);
              totalBytes += packed.bytes.byteLength;
              const hdrs = { "Content-Type": "application/vnd.mapbox-vector-tile" };
              if (packed.compressed) hdrs["X-CP-Gzip"] = "1";
              await cache.put(key, new Response(packed.bytes, { status: 200, headers: hdrs }));
              cachedTileKeys.push(key);
              if (totalBytes >= MAX_OFM_BYTES) byteCapHit = true;
            } else if (r.status === 204 || r.status === 404) {
              // Ocean/empty tile — record empty valid MVT so offline doesn't error
              await cache.put(key, new Response(new Uint8Array(0), {
                status: 200, headers: { "Content-Type": "application/vnd.mapbox-vector-tile" }
              }));
              cachedTileKeys.push(key);
            } else {
              failedCount++;
            }
          }
        } catch (e) {
          if (e.name === "AbortError") throw e;
          failedCount++;
        }
        doneCount++;
        report("Downloading vector streets (" + doneCount + "/" + totalItems + ")...", doneCount, totalItems, totalBytes);
      }
    }

    const workers = [];
    for (let i = 0; i < CONCURRENCY; i++) workers.push(worker());
    await Promise.all(workers);

    if (cachedTileKeys.length === 0) {
      throw new Error("Could not download street tiles — check your internet connection.");
    }

    const id = "city-" + anchorId.toLowerCase().replace(/[^a-z0-9]/g, "") + "-" + radiusKm + "km";
    const meta = {
      id,
      kind: "vector-city",
      name,
      anchorId,
      center: [lon, lat],
      bbox: [plan.bbox.minLon, plan.bbox.minLat, plan.bbox.maxLon, plan.bbox.maxLat],
      radiusKm,
      minZoom: 9,
      maxZoom: plan.maxZoom,
      tileCount: cachedTileKeys.length,
      failedCount,
      byteSize: totalBytes,
      vectorSourceKey: vectorSourceKey || "openmaptiles",
      tileKeys: cachedTileKeys,
      createdAt: Date.now()
    };
    await putPackMeta(meta);
    return meta;
  }

  async function downloadCountryVectorPack(opts, onProgress, signal){
    if (typeof caches === "undefined") {
      throw new Error("Browser Cache Storage requires HTTPS or localhost.");
    }
    const country = opts.country;
    if (!country || !Array.isArray(country.bbox)) {
      throw new Error("Select a country first.");
    }
    const tier = opts.tier || "standard";
    const styleUrl = opts.styleUrl || DEFAULT_STYLE_URL;

    await requestPersistence();
    const cache = await caches.open(CACHE_NAME);

    const report = (phase, done, total, bytes) => {
      if (typeof onProgress === "function") {
        onProgress({ phase, done, total, bytes, pct: total ? Math.min(100, Math.round((done / total) * 100)) : 0 });
      }
    };

    report("Fetching OpenStreetMap style...", 0, 1, 0);
    const stResp = await fetch(styleUrl, { signal, mode: "cors" });
    if (!stResp.ok) throw new Error("Failed to fetch OpenFreeMap style (" + stResp.status + ")");
    const stText = await stResp.text();
    const style = JSON.parse(stText);
    await cache.put(STYLE_CACHE_KEY, new Response(stText, {
      status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }
    }));

    let tileTemplate = null;
    let vectorSourceKey = null;
    for (const [k, src] of Object.entries(style.sources || {})) {
      if (src && src.type === "vector") {
        vectorSourceKey = k;
        if (src.tiles && src.tiles.length) {
          tileTemplate = src.tiles[0];
        } else if (src.url) {
          const tjResp = await fetch(src.url, { signal, mode: "cors" });
          if (!tjResp.ok) throw new Error("Failed to fetch vector TileJSON (" + tjResp.status + ")");
          const tjText = await tjResp.text();
          const tj = JSON.parse(tjText);
          await cache.put(src.url, new Response(tjText, {
            status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }
          }));
          if (tj.tiles && tj.tiles.length) tileTemplate = tj.tiles[0];
        }
        break;
      }
    }
    if (!tileTemplate) throw new Error("Vector tile template not found in style.");

    let totalBytes = stText.length;
    const auxTasks = [];
    if (typeof style.sprite === "string" && /^https?:\/\//.test(style.sprite)) {
      for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
        auxTasks.push({
          url: style.sprite + suffix,
          cacheKey: spriteCacheKey("ofm" + suffix),
          ct: suffix.endsWith(".json") ? "application/json" : "image/png"
        });
      }
    }
    if (typeof style.glyphs === "string" && /^https?:\/\//.test(style.glyphs)) {
      const fonts = extractFontsFromStyle(style);
      const ranges = ["0-255", "256-511"];
      for (const f of fonts) {
        for (const r of ranges) {
          auxTasks.push({
            url: style.glyphs.replace("{fontstack}", encodeURIComponent(f)).replace("{range}", r),
            cacheKey: glyphCacheKey(f, r),
            ct: "application/x-protobuf"
          });
        }
      }
    }

    const plan = computeTilesForCountry(country, tier);
    const totalItems = auxTasks.length + plan.tiles.length;
    let doneCount = 0;
    const cachedTileKeys = [];
    let failedCount = 0;

    report("Caching map fonts & icons...", 0, totalItems, totalBytes);
    for (const item of auxTasks) {
      if (signal && signal.aborted) throw new DOMException("Download cancelled", "AbortError");
      const existing = await cache.match(item.cacheKey);
      if (!existing) {
        try {
          const r = await fetch(item.url, { signal, mode: "cors" });
          if (r.ok) {
            const buf = await r.arrayBuffer();
            totalBytes += buf.byteLength;
            await cache.put(item.cacheKey, new Response(buf, {
              status: 200, headers: { "Content-Type": item.ct }
            }));
          }
        } catch (e) {
          if (e.name === "AbortError") throw e;
        }
      }
      doneCount++;
      report("Caching map fonts & icons...", doneCount, totalItems, totalBytes);
    }

    // Fetch country tiles politely within OpenFreeMap ToS (<= 4 parallel requests, <= 50 MB cap)
    const CONCURRENCY = MAX_OFM_CONCURRENCY;
    let cursor = 0, byteCapHit = false;
    async function worker(){
      while (cursor < plan.tiles.length && !byteCapHit) {
        if (signal && signal.aborted) throw new DOMException("Download cancelled", "AbortError");
        const t = plan.tiles[cursor++];
        const key = tileCacheKey(t.z, t.x, t.y);
        const url = tileTemplate.replace("{z}", t.z).replace("{x}", t.x).replace("{y}", t.y);
        try {
          const hit = await cache.match(key);
          if (hit) {
            const ab = await hit.clone().arrayBuffer();
            totalBytes += ab.byteLength;
            cachedTileKeys.push(key);
          } else {
            let r = await fetch(url, { signal, mode: "cors" });
            if (r.status === 429) {
              await new Promise(res => setTimeout(res, 1200));
              if (signal && signal.aborted) throw new DOMException("Download cancelled", "AbortError");
              r = await fetch(url, { signal, mode: "cors" });
            }
            if (r.ok) {
              const rawBuf = await r.arrayBuffer();
              const packed = await gzipBytes(rawBuf);
              totalBytes += packed.bytes.byteLength;
              const hdrs = { "Content-Type": "application/vnd.mapbox-vector-tile" };
              if (packed.compressed) hdrs["X-CP-Gzip"] = "1";
              await cache.put(key, new Response(packed.bytes, { status: 200, headers: hdrs }));
              cachedTileKeys.push(key);
              if (totalBytes >= MAX_OFM_BYTES) byteCapHit = true;
            } else if (r.status === 204 || r.status === 404) {
              await cache.put(key, new Response(new Uint8Array(0), {
                status: 200, headers: { "Content-Type": "application/vnd.mapbox-vector-tile" }
              }));
              cachedTileKeys.push(key);
            } else {
              failedCount++;
            }
          }
        } catch (e) {
          if (e.name === "AbortError") throw e;
          failedCount++;
        }
        doneCount++;
        report("Downloading " + country.name + " (" + doneCount + "/" + totalItems + ")...", doneCount, totalItems, totalBytes);
      }
    }

    const workers = [];
    for (let i = 0; i < CONCURRENCY; i++) workers.push(worker());
    await Promise.all(workers);

    if (cachedTileKeys.length === 0) {
      throw new Error("Could not download country tiles — check your internet connection.");
    }

    const id = "country-" + country.code.toLowerCase() + "-" + tier;
    const meta = {
      id,
      kind: "vector-country",
      name: country.name,
      countryCode: country.code,
      tier,
      detailLabel: plan.detailLabel,
      anchorId: country.code,
      center: country.center,
      bbox: plan.bbox,
      minZoom: plan.minZoom,
      maxZoom: plan.maxZoom,
      tileCount: cachedTileKeys.length,
      failedCount,
      byteSize: totalBytes,
      vectorSourceKey: vectorSourceKey || "openmaptiles",
      tileKeys: cachedTileKeys,
      createdAt: Date.now()
    };
    await putPackMeta(meta);
    return meta;
  }

  // ---------------------------------------------------------------------------
  // True Local .pmtiles Archive Downloader & File Importer (OPFS + IDB Fallback)
  // ---------------------------------------------------------------------------
  class LocalBlobSource {
    constructor(blob, key){
      this.blob = blob;
      this.key = key;
    }
    getKey(){ return this.key; }
    async getBytes(offset, length){
      const slice = this.blob.slice(offset, offset + length);
      const data = await slice.arrayBuffer();
      return { data };
    }
  }

  async function validatePMTilesHeader(blob){
    if (!blob || blob.size < 127) throw new Error("File is too small to be a valid .pmtiles archive.");
    const magicBuf = await blob.slice(0, 7).arrayBuffer();
    const magic = String.fromCharCode.apply(null, new Uint8Array(magicBuf));
    if (magic !== "PMTiles") {
      throw new Error("Invalid file format: expected a Protomaps v3 .pmtiles binary archive.");
    }
  }

  async function inspectAndSavePMTilesBlob(blob, opts){
    await validatePMTilesHeader(blob);
    await requestPersistence();
    const id = String(opts.id || ("pmtiles-" + Date.now().toString(36))).replace(/[^a-zA-Z0-9._-]/g, "-");
    const protoKey = "istep-local/" + id;
    let header = null, metadata = null;
    if (global.pmtiles && global.pmtiles.PMTiles) {
      const tmpPm = new global.pmtiles.PMTiles(new LocalBlobSource(blob, protoKey));
      header = await tmpPm.getHeader();
      try { metadata = await tmpPm.getMetadata(); } catch (e) { metadata = {}; }
    }
    const stored = await savePMTilesBlob(id, blob);
    const vLayers = (metadata && Array.isArray(metadata.vector_layers))
      ? metadata.vector_layers.map(l => l.id)
      : [];
    const schema = (vLayers.includes("streets") || vLayers.includes("water_polygons"))
      ? "shortbread"
      : (vLayers.includes("roads") || vLayers.includes("earth")
        ? "protomaps"
        : (vLayers.includes("transportation") || vLayers.includes("building") ? "openmaptiles" : "protomaps"));
    const centerLon = header && isFinite(header.centerLon)
      ? header.centerLon
      : (header ? (header.minLon + header.maxLon) / 2 : (opts.center ? opts.center[0] : 0));
    const centerLat = header && isFinite(header.centerLat)
      ? header.centerLat
      : (header ? (header.minLat + header.maxLat) / 2 : (opts.center ? opts.center[1] : 0));
    const meta = {
      id,
      kind: "pmtiles",
      name: String(opts.name || (metadata && metadata.name) || id).trim(),
      anchorId: opts.anchorId || "",
      sourceUrl: opts.sourceUrl || "",
      backend: stored.backend,
      fileName: stored.fileName,
      protoKey,
      byteSize: blob.size,
      minZoom: header ? header.minZoom : 0,
      maxZoom: header ? header.maxZoom : 14,
      tileType: header ? header.tileType : 1, // 1 = MVT
      schema,
      vectorLayers: vLayers,
      bbox: header ? [header.minLon, header.minLat, header.maxLon, header.maxLat] : [-180, -85, 180, 85],
      center: [centerLon, centerLat],
      createdAt: Date.now()
    };
    await putPackMeta(meta);
    return meta;
  }

  async function importPMTilesFile(file, name){
    if (!file) throw new Error("No .pmtiles file selected.");
    const cleanName = name || file.name.replace(/\.pmtiles$/i, "");
    const id = "pm-" + cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28) + "-" + (file.size % 997);
    return inspectAndSavePMTilesBlob(file, { id, name: cleanName });
  }

  async function downloadPMTilesPack(url, opts, onProgress, signal){
    const cleanUrl = String(url || "").trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      throw new Error("Enter a valid https:// URL to a .pmtiles archive.");
    }
    const resp = await fetch(cleanUrl, { signal, mode: "cors" });
    if (!resp.ok) throw new Error("Download failed (HTTP " + resp.status + ")");
    const total = parseInt(resp.headers.get("content-length") || "0", 10) || 0;
    const chunks = [];
    let loaded = 0;
    if (resp.body && typeof resp.body.getReader === "function") {
      const reader = resp.body.getReader();
      let checkedMagic = false;
      while (true) {
        if (signal && signal.aborted) {
          reader.cancel().catch(() => {});
          throw new DOMException("Download cancelled", "AbortError");
        }
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        if (!checkedMagic && loaded >= 7) {
          checkedMagic = true;
          const head = new Uint8Array(7);
          let off = 0;
          for (const c of chunks) {
            const take = Math.min(7 - off, c.byteLength);
            head.set(c.subarray(0, take), off);
            off += take;
            if (off >= 7) break;
          }
          const magic = String.fromCharCode.apply(null, head);
          if (magic !== "PMTiles") {
            reader.cancel().catch(() => {});
            throw new Error("URL did not return a valid .pmtiles binary archive.");
          }
        }
        if (typeof onProgress === "function") {
          onProgress({
            phase: "Downloading .pmtiles archive...",
            done: loaded,
            total,
            bytes: loaded,
            pct: total ? Math.min(100, Math.round((loaded / total) * 100)) : 0
          });
        }
      }
    } else {
      const buf = await resp.arrayBuffer();
      chunks.push(new Uint8Array(buf));
      loaded = buf.byteLength;
    }
    const blob = new Blob(chunks, { type: "application/octet-stream" });
    const fallbackName = cleanUrl.split("/").pop().split("?")[0].replace(/\.pmtiles$/i, "") || "Metro Pack";
    const id = (opts && opts.id) || ("pm-" + fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28));
    return inspectAndSavePMTilesBlob(blob, {
      id,
      name: (opts && opts.name) || fallbackName,
      anchorId: (opts && opts.anchorId) || "",
      sourceUrl: cleanUrl
    });
  }

  async function deletePack(id){
    const pack = await getPackMeta(id);
    if (!pack) return false;
    if (pack.kind === "pmtiles") {
      await removePMTilesBlob(pack);
      if (_pmProtocol && _pmProtocol.tiles && pack.protoKey) {
        _pmProtocol.tiles.delete(pack.protoKey);
      }
      _registeredPMTiles.delete(pack.id);
    } else if ((pack.kind === "vector-city" || pack.kind === "vector-country") && typeof caches !== "undefined") {
      const all = await listPacks();
      const keptKeys = new Set();
      for (const other of all) {
        if (other.id !== id && (other.kind === "vector-city" || other.kind === "vector-country") && Array.isArray(other.tileKeys)) {
          for (const k of other.tileKeys) keptKeys.add(k);
        }
      }
      const cache = await caches.open(CACHE_NAME);
      for (const k of (pack.tileKeys || [])) {
        if (!keptKeys.has(k)) {
          try { await cache.delete(k); } catch (e) {}
        }
      }
    }
    await deletePackMeta(id);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Find Best Offline Pack Covering (lat, lon)
  // ---------------------------------------------------------------------------
  function bboxContains(bbox, lat, lon){
    if (!Array.isArray(bbox) || bbox.length !== 4) return false;
    return lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
  }

  async function findBestPackFor(lat, lon){
    const packs = await listPacks();
    if (!packs.length) return null;
    // Prefer local .pmtiles archive, then full-street vector city pack, then country-wide pack
    const matchingPm = packs.find(p => p.kind === "pmtiles" && bboxContains(p.bbox, lat, lon));
    if (matchingPm) return matchingPm;
    const matchingCity = packs.find(p => p.kind === "vector-city" && bboxContains(p.bbox, lat, lon));
    if (matchingCity) return matchingCity;
    const matchingCountry = packs.find(p => p.kind === "vector-country" && bboxContains(p.bbox, lat, lon));
    if (matchingCountry) return matchingCountry;
    return null;
  }

  // ---------------------------------------------------------------------------
  // MapLibre GL v4 Custom Protocols: pmtiles:// (OPFS/IDB) + isoffline:// (Cache)
  // ---------------------------------------------------------------------------
  function registerProtocols(maplibregl){
    if (!maplibregl || _protocolsRegistered) return _pmProtocol;
    _protocolsRegistered = true;

    if (global.pmtiles && typeof global.pmtiles.Protocol === "function") {
      _pmProtocol = new global.pmtiles.Protocol();
      maplibregl.addProtocol("pmtiles", _pmProtocol.tile);
    }

    maplibregl.addProtocol("isoffline", async (params) => {
      const url = String(params.url || "");
      const pathPart = url.slice("isoffline://".length);
      let cacheKey = null;
      if (pathPart.startsWith("tile/")) {
        cacheKey = CANON_ORIGIN + "/vtile/" + pathPart.slice(5);
      } else if (pathPart.startsWith("glyphs/")) {
        cacheKey = CANON_ORIGIN + "/glyphs/" + pathPart.slice(7);
      } else if (pathPart.startsWith("sprite/")) {
        cacheKey = CANON_ORIGIN + "/sprite/" + pathPart.slice(7);
      }
      if (cacheKey && typeof caches !== "undefined") {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(cacheKey);
        if (hit) {
          if (params.type === "json") return { data: await hit.json() };
          if (params.type === "image" && typeof createImageBitmap === "function") {
            try { return { data: await createImageBitmap(await hit.blob()) }; } catch (e) {}
          }
          return { data: await gunzipIfNeeded(hit) };
        }
      }
      if (params.type === "json") return { data: {} };
      return { data: new Uint8Array(0) };
    });

    return _pmProtocol;
  }

  // ---------------------------------------------------------------------------
  // Offline Style Builders (Zero External Network Requests!)
  // ---------------------------------------------------------------------------
  async function hasCachedGlyphs(){
    if (typeof caches === "undefined") return false;
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(glyphCacheKey("Noto Sans Regular", "0-255"));
    return !!hit;
  }

  async function buildOfflineVectorCityStyle(pack){
    if (typeof caches === "undefined") return null;
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(STYLE_CACHE_KEY);
    if (!hit) return null;
    const style = JSON.parse(await hit.text());

    const srcMinZ = (pack && isFinite(pack.minZoom)) ? pack.minZoom : 9;
    const srcMaxZ = (pack && isFinite(pack.maxZoom)) ? pack.maxZoom : 14;

    // Rewrite vector source to isoffline:// and remove online-only raster sources (e.g. ne2_shaded)
    const removedSources = new Set();
    const nextSources = {};
    for (const [k, src] of Object.entries(style.sources || {})) {
      if (src && src.type === "vector") {
        nextSources[k] = {
          type: "vector",
          tiles: ["isoffline://tile/{z}/{x}/{y}.pbf"],
          minzoom: srcMinZ,
          maxzoom: srcMaxZ,
          attribution: OFM_ATTRIBUTION
        };
      } else {
        removedSources.add(k);
      }
    }
    style.sources = nextSources;
    style.layers = (style.layers || []).filter(l => !l.source || !removedSources.has(l.source));

    const hasSprite = !!(await cache.match(spriteCacheKey("ofm.json")));
    if (hasSprite) style.sprite = "isoffline://sprite/ofm";
    else delete style.sprite;

    const glyphsOk = await hasCachedGlyphs();
    if (glyphsOk) style.glyphs = "isoffline://glyphs/{fontstack}/{range}.pbf";
    else {
      delete style.glyphs;
      style.layers = style.layers.filter(l => l.type !== "symbol");
    }
    return style;
  }

  async function buildLocalPMTilesStyle(pack){
    if (!pack || pack.kind !== "pmtiles") return null;
    if (!_pmProtocol || !global.pmtiles) {
      throw new Error("PMTiles protocol is not initialized.");
    }
    const blob = await readPMTilesBlob(pack);
    if (!blob) throw new Error("Offline .pmtiles data not found in browser storage.");

    const protoKey = pack.protoKey || ("istep-local/" + pack.id);
    const pm = new global.pmtiles.PMTiles(new LocalBlobSource(blob, protoKey));
    _pmProtocol.add(pm);
    _registeredPMTiles.set(pack.id, pm);

    // Raster PMTiles (2=PNG, 3=JPEG, 4=WEBP, 5=AVIF)
    if (pack.tileType && pack.tileType !== 1) {
      return {
        version: 8,
        name: pack.name + " (Offline Raster)",
        sources: {
          local_pm: { type: "raster", url: "pmtiles://" + protoKey, tileSize: 256, attribution: PMTILES_ATTRIBUTION }
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#EEF2F6" } },
          { id: "raster-tiles", type: "raster", source: "local_pm" }
        ]
      };
    }

    const glyphsOk = await hasCachedGlyphs();
    const isOMT = pack.schema === "openmaptiles";
    const isShortbread = pack.schema === "shortbread";
    const srcId = "local_pm";

    // Crisp self-contained light vector style matching IndoorStep's clean Plentific palette
    const layers = [
      { id: "bg", type: "background", paint: { "background-color": "#EEF2F6" } }
    ];

    if (isShortbread) {
      // OpenStreetMap Shortbread schema (used by BBBike extract.bbbike.org PMTiles Shortbread!)
      layers.push(
        { id: "land", type: "fill", source: srcId, "source-layer": "land", filter: ["in", "kind", "forest", "grass", "meadow", "park", "garden", "recreation_ground", "cemetery", "village_green"], paint: { "fill-color": "#D7ECD9" } },
        { id: "water-poly", type: "fill", source: srcId, "source-layer": "water_polygons", paint: { "fill-color": "#B9D8F7" } },
        { id: "water-lines", type: "line", source: srcId, "source-layer": "water_lines", paint: { "line-color": "#9BC6F2", "line-width": 1.6 } },
        { id: "buildings", type: "fill", source: srcId, "source-layer": "buildings", minzoom: 13, paint: { "fill-color": "#DFE5EE", "fill-outline-color": "#C7D2E0" } },
        { id: "streets-minor-casing", type: "line", source: srcId, "source-layer": "streets", filter: ["in", "kind", "residential", "unclassified", "service", "living_street", "pedestrian", "footway", "path", "track", "cycleway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#CBD5E1", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.5, 16, 6, 19, 14] } },
        { id: "streets-minor", type: "line", source: srcId, "source-layer": "streets", filter: ["in", "kind", "residential", "unclassified", "service", "living_street", "pedestrian", "footway", "path", "track", "cycleway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFFFFF", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.9, 16, 4.5, 19, 11.5] } },
        { id: "streets-major-casing", type: "line", source: srcId, "source-layer": "streets", filter: ["in", "kind", "tertiary", "secondary", "primary", "trunk", "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#B8C7D9", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.8, 14, 5.5, 18, 16] } },
        { id: "streets-major", type: "line", source: srcId, "source-layer": "streets", filter: ["in", "kind", "tertiary", "secondary", "primary"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFF6D6", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.1, 14, 4, 18, 13] } },
        { id: "streets-highway", type: "line", source: srcId, "source-layer": "streets", filter: ["in", "kind", "trunk", "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FBD38D", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.4, 14, 5.5, 18, 15] } },
        { id: "streets-rail", type: "line", source: srcId, "source-layer": "streets", filter: ["==", "kind", "rail"], paint: { "line-color": "#94A3B8", "line-width": 1.2, "line-dasharray": [3, 3] } }
      );
      if (glyphsOk) {
        layers.push(
          { id: "street-label", type: "symbol", source: srcId, "source-layer": "street_labels", minzoom: 13, layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": 11.5 }, paint: { "text-color": "#1F2D3D", "text-halo-color": "#FFFFFF", "text-halo-width": 1.6 } },
          { id: "place-label", type: "symbol", source: srcId, "source-layer": "place_labels", layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 8, 12, 14, 15] }, paint: { "text-color": "#1B2B44", "text-halo-color": "#FFFFFF", "text-halo-width": 2 } }
        );
      }
    } else if (isOMT) {
      layers.push(
        { id: "landcover-grass", type: "fill", source: srcId, "source-layer": "landcover", filter: ["in", "class", "grass", "wood", "park"], paint: { "fill-color": "#D9EEDB" } },
        { id: "landuse-park", type: "fill", source: srcId, "source-layer": "landuse", filter: ["in", "class", "park", "cemetery", "pitch", "stadium"], paint: { "fill-color": "#D4EBD6" } },
        { id: "water", type: "fill", source: srcId, "source-layer": "water", paint: { "fill-color": "#B9D8F7" } },
        { id: "waterway", type: "line", source: srcId, "source-layer": "waterway", paint: { "line-color": "#9BC6F2", "line-width": 1.6 } },
        { id: "building", type: "fill", source: srcId, "source-layer": "building", minzoom: 13, paint: { "fill-color": "#DFE5EE", "fill-outline-color": "#C7D2E0" } },
        { id: "road-minor-casing", type: "line", source: srcId, "source-layer": "transportation", filter: ["in", "class", "minor", "service", "track", "path"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#CBD5E1", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.5, 16, 6, 19, 14] } },
        { id: "road-minor", type: "line", source: srcId, "source-layer": "transportation", filter: ["in", "class", "minor", "service", "track", "path"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFFFFF", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.9, 16, 4.5, 19, 11.5] } },
        { id: "road-major-casing", type: "line", source: srcId, "source-layer": "transportation", filter: ["in", "class", "tertiary", "secondary", "primary", "trunk", "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#B8C7D9", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.8, 14, 5.5, 18, 16] } },
        { id: "road-major", type: "line", source: srcId, "source-layer": "transportation", filter: ["in", "class", "tertiary", "secondary", "primary"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFF6D6", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.1, 14, 4, 18, 13] } },
        { id: "road-highway", type: "line", source: srcId, "source-layer": "transportation", filter: ["in", "class", "trunk", "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FBD38D", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.4, 14, 5.5, 18, 15] } }
      );
      if (glyphsOk) {
        layers.push(
          { id: "road-label", type: "symbol", source: srcId, "source-layer": "transportation_name", minzoom: 13, layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": 11.5 }, paint: { "text-color": "#1F2D3D", "text-halo-color": "#FFFFFF", "text-halo-width": 1.6 } },
          { id: "place-label", type: "symbol", source: srcId, "source-layer": "place", layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 8, 12, 14, 15] }, paint: { "text-color": "#1B2B44", "text-halo-color": "#FFFFFF", "text-halo-width": 2 } }
        );
      }
    } else {
      // Protomaps Basemaps v3/v4 layer schema (earth, water, landuse, buildings, roads, places)
      layers.push(
        { id: "earth", type: "fill", source: srcId, "source-layer": "earth", paint: { "fill-color": "#F3F6FA" } },
        { id: "landuse-park", type: "fill", source: srcId, "source-layer": "landuse", filter: ["in", "kind", "park", "forest", "grass", "meadow", "wood", "nature_reserve", "garden", "recreation_ground"], paint: { "fill-color": "#D7ECD9" } },
        { id: "water", type: "fill", source: srcId, "source-layer": "water", paint: { "fill-color": "#B9D8F7" } },
        { id: "buildings", type: "fill", source: srcId, "source-layer": "buildings", minzoom: 13, paint: { "fill-color": "#DFE5EE", "fill-outline-color": "#C7D2E0" } },
        { id: "roads-minor-casing", type: "line", source: srcId, "source-layer": "roads", filter: ["in", "kind", "minor_road", "other", "path"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#CBD5E1", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.5, 16, 6, 19, 14] } },
        { id: "roads-minor", type: "line", source: srcId, "source-layer": "roads", filter: ["in", "kind", "minor_road", "other", "path"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFFFFF", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.9, 16, 4.5, 19, 11.5] } },
        { id: "roads-major-casing", type: "line", source: srcId, "source-layer": "roads", filter: ["in", "kind", "medium_road", "major_road", "highway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#B8C7D9", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.8, 14, 5.5, 18, 16] } },
        { id: "roads-major", type: "line", source: srcId, "source-layer": "roads", filter: ["in", "kind", "medium_road", "major_road"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FFF6D6", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.1, 14, 4, 18, 13] } },
        { id: "roads-highway", type: "line", source: srcId, "source-layer": "roads", filter: ["==", "kind", "highway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#FBD38D", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.4, 14, 5.5, 18, 15] } },
        { id: "roads-rail", type: "line", source: srcId, "source-layer": "roads", filter: ["==", "kind", "rail"], paint: { "line-color": "#94A3B8", "line-width": 1.2, "line-dasharray": [3, 3] } }
      );
      if (glyphsOk) {
        layers.push(
          { id: "roads-label", type: "symbol", source: srcId, "source-layer": "roads", minzoom: 13, layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": 11.5 }, paint: { "text-color": "#1F2D3D", "text-halo-color": "#FFFFFF", "text-halo-width": 1.6 } },
          { id: "places-label", type: "symbol", source: srcId, "source-layer": "places", layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 8, 12, 14, 15] }, paint: { "text-color": "#1B2B44", "text-halo-color": "#FFFFFF", "text-halo-width": 2 } }
        );
      }
    }

    const style = {
      version: 8,
      name: pack.name + " (Offline PMTiles)",
      sources: {
        [srcId]: {
          type: "vector",
          url: "pmtiles://" + protoKey,
          attribution: PMTILES_ATTRIBUTION
        }
      },
      layers
    };
    if (glyphsOk) style.glyphs = "isoffline://glyphs/{fontstack}/{range}.pbf";
    return style;
  }

  async function buildStyleForPack(pack){
    if (!pack) return null;
    if (pack.kind === "pmtiles") return buildLocalPMTilesStyle(pack);
    return buildOfflineVectorCityStyle(pack);
  }

  // Optional remote catalog of pre-sliced regional .pmtiles packs (from config.local.js or /v1/config)
  async function getConfiguredPMTilesCatalog(){
    const cfg = global.INDOORSTEP_CONFIG || {};
    if (Array.isArray(cfg.pmtilesPacks) && cfg.pmtilesPacks.length) return cfg.pmtilesPacks;
    if (location.protocol === "http:" || location.protocol === "https:") {
      try {
        if (!global.__ISTEP_CONFIG_PROMISE__) {
          global.__ISTEP_CONFIG_PROMISE__ = fetch("/v1/config", { cache: "no-cache", headers: { Accept: "application/json" } })
            .then(r => (r && r.ok ? r.json().catch(() => null) : null))
            .catch(() => null);
        }
        const j = await global.__ISTEP_CONFIG_PROMISE__;
        if (j && Array.isArray(j.pmtilesPacks)) return j.pmtilesPacks;
      } catch (e) {}
    }
    return [];
  }

  function formatBytes(b){
    const n = Number(b || 0);
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
    return (n / 1073741824).toFixed(2) + " GB";
  }

  global.IndoorStepOffline = {
    CACHE_NAME,
    registerProtocols,
    computeTilesForRadius,
    downloadCityVectorPack,
    getCountryList,
    findCountryByCode,
    searchCountries,
    computeTilesForCountry,
    downloadCountryVectorPack,
    buildBBBikeUrl,
    downloadPMTilesPack,
    importPMTilesFile,
    listPacks,
    getPackMeta,
    deletePack,
    findBestPackFor,
    buildStyleForPack,
    buildOfflineVectorCityStyle,
    buildLocalPMTilesStyle,
    getStorageEstimate,
    getConfiguredPMTilesCatalog,
    formatBytes,
    _lon2tileX: lon2tileX,
    _lat2tileY: lat2tileY
  };
})(typeof window !== "undefined" ? window : globalThis);
