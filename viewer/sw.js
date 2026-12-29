// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep v4.6.149 Frozen Standard 1.0 Offline PWA Service Worker (indoorstep.org)
 * Level 2 True Offline Streets + MazeMap-Grade Indoor/Outdoor Routing + Skybridge Campus Packs + Free UK Postcodes:
 *   - Lean ~3.2 MB precache (app.html + core offline engine + vendored MapLibre/PMTiles/jsQR + fonts)
 *   - Editorial pages & heavy .jpg plates cache lazily on first visit (never blocks indoorstep.org 3G installs!)
 *   - Preserves user-downloaded offline street packs ("indoorstep-offline-streets-v1") across SW upgrades
 *   - Intercepts POST /share-target so shared QR screenshots / .isdir packs open straight in app.html
 */
const CACHE = "indoorstep-v4.6.149-4901deaa";
const IMMUTABLE_CACHE = "indoorstep-immutable-v1";
const TILE_CACHE = "indoorstep-tiles-v1";
const TILE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // Respect >=7 day tile caching without re-fetching every pan
const TILE_CACHE_MAX = 350;
let swMaxTileBytes = 25 * 1024 * 1024; // Default 25 MB byte-budgeted tile cache (user-configurable from Settings!)
let swLowMem = false;
let tileWriteCounter = 0;
let tilePruneTimer = null;
let _tileCachePromise = null;
let _offlineStreetsHasItems = null; // Memoized check so 99% of users without offline street packs skip 2 wasted disk lookups per vector tile!
let _offlineStreetsCheckedAt = 0;
let _offlineStreetsCheckPromise = null;
const OFFLINE_STREETS_CHECK_TTL_MS = 30000;
const OFFLINE_STREETS_CACHE = "indoorstep-offline-streets-v1";
const SHARE_INBOX_CACHE = "indoorstep-share-inbox-v1";
const CANON_ORIGIN = "https://indoorstep.offline";

// Unbundled fallback precache list (used if minified bundles are absent; excludes lazy 1.2 MB city atlas, 251 KB jsQR, IMDF importer & editorial pages)
const CORE_ASSETS = [
  "./app.html",
  "./app.css",
  "./app-theme.css",
  "./app-main.js",
  "./app-commercial.js",
  "./app-embed.js",
  "./app-rum.js",
  "./app-radar.js",
  "./app-admin-controls.js",
  "./app-venue-ux.js",
  "./app-storage-ui.js",
  "./app-secondary-ui.js",
  "./app-installer-verify.js",
  "./app-nav-3d.js",
  "./app-indoor-map.js",
  "./app-directions.js",
  "./indoorstep.js",
  "./offline-maps.js",
  "./brand-icons.js",
  "./plaque-trust.js",
  "./area-packs.js",
  "./i18n.js",
  "./geocode.js",
  "./google-maps-layer.js",
  "./search-scope.js",
  "./curbside-ux.js",
  "./visitor-ux.js",
  "./indoor-lod.js",
  "./theme.css",
  "./theme.js",
  "./admin-session.js",
  "./assets/fonts/geist-latin.woff2",
  "./assets/fonts/geist-mono-latin.woff2",
  "./assets/fonts/source-code-pro-latin.woff2",
  "./vendor/maplibre-gl.js",
  "./vendor/maplibre-gl.css",
  "./vendor/pmtiles.js",
  "./manifest.webmanifest",
  "./assets/favicon.svg",
  "./assets/icon-192.png"
];

// Production minified content-hashed bundles (auto-synced by scripts/build-all.js).
// Immutable vendor/bundle/font files live in IMMUTABLE_CACHE (never purged on shell/marketing deploys!).
const BUNDLE_ASSETS = ["./bundles/app.d71459a9.min.css", "./bundles/app.65bcb457.min.js"];
const ACTIVE_LAZY_BUNDLES = ["./bundles/demos.77935633.min.js", "./bundles/pack-healer.ef48e353.min.js", "./bundles/extras.bad2f92d.min.js", "./bundles/nav-3d.60d2b704.min.js", "./bundles/installer-verify.57eeb79f.min.js", "./bundles/i18n/es.f1d06472.min.js", "./bundles/i18n/fr.23283c67.min.js", "./bundles/i18n/de.89f69e56.min.js", "./bundles/i18n/pt.443c9167.min.js", "./bundles/i18n/it.7a7f388c.min.js", "./bundles/i18n/ja.71af33f2.min.js", "./bundles/i18n/ko.c35d409d.min.js", "./bundles/i18n/zh.c414b97f.min.js", "./bundles/i18n/zh-TW.ecfc68bf.min.js", "./bundles/i18n/ar.7af00234.min.js", "./bundles/i18n/tr.9a9eed0b.min.js", "./bundles/i18n/id.12752620.min.js"];
const SHELL_INSTALL_ASSETS = BUNDLE_ASSETS.length > 0
  ? ["./app.html", "./manifest.webmanifest"]
  : CORE_ASSETS;
const IMMUTABLE_INSTALL_ASSETS = BUNDLE_ASSETS.length > 0
  ? [
      ...BUNDLE_ASSETS,
      "./assets/fonts/geist-latin.woff2",
      "./assets/fonts/geist-mono-latin.woff2",
      "./vendor/maplibre-gl.js",
      "./assets/favicon.svg",
      "./assets/icon-192.png"
    ]
  : [];

function getTileCache() {
  if (!_tileCachePromise) {
    _tileCachePromise = caches.open(TILE_CACHE).catch(() => {
      _tileCachePromise = null;
      return null;
    });
  }
  return _tileCachePromise;
}

async function hasOfflineStreetsCache() {
  const now = Date.now();
  if (_offlineStreetsHasItems !== null && (now - _offlineStreetsCheckedAt) < OFFLINE_STREETS_CHECK_TTL_MS) {
    return _offlineStreetsHasItems;
  }
  if (_offlineStreetsCheckPromise) return _offlineStreetsCheckPromise;
  _offlineStreetsCheckPromise = (async () => {
    try {
      const exists = await caches.has(OFFLINE_STREETS_CACHE);
      if (!exists) {
        _offlineStreetsHasItems = false;
      } else {
        const c = await caches.open(OFFLINE_STREETS_CACHE);
        const ks = await c.keys();
        _offlineStreetsHasItems = ks.length > 0;
      }
      _offlineStreetsCheckedAt = Date.now();
      return _offlineStreetsHasItems;
    } catch (_) {
      _offlineStreetsHasItems = false;
      _offlineStreetsCheckedAt = Date.now();
      return false;
    } finally {
      _offlineStreetsCheckPromise = null;
    }
  })();
  return _offlineStreetsCheckPromise;
}

async function enforceTileCacheBudget(tileCache) {
  try {
    if (swMaxTileBytes <= 0) {
      _tileCachePromise = null;
      await caches.delete(TILE_CACHE);
      return;
    }
    // Fast zero-match() FIFO eviction: avoids 350 sequential tileCache.match() disk stalls on SW wakeup!
    // Average OpenFreeMap vector tile / glyph / sprite entry is ~24 KB.
    const ks = await tileCache.keys();
    const maxEntries = Math.min(TILE_CACHE_MAX, Math.max(12, Math.floor(swMaxTileBytes / 24000)));
    if (ks.length <= maxEntries) return;
    const excess = ks.length - maxEntries;
    await Promise.all(ks.slice(0, excess).map((k) => tileCache.delete(k).catch(() => {})));
  } catch (e) {}
}

function scheduleTileBudgetPrune(tileCache) {
  if (tilePruneTimer) return;
  tilePruneTimer = setTimeout(() => {
    tilePruneTimer = null;
    enforceTileCacheBudget(tileCache).catch(() => {});
  }, swLowMem ? 1200 : 2500);
}

self.addEventListener("message", (event) => {
  const data = event && event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SET_CACHE_SETTINGS") {
    if (typeof data.maxTileBytes === "number" && isFinite(data.maxTileBytes) && data.maxTileBytes >= 0) {
      swMaxTileBytes = data.maxTileBytes;
    }
    if (typeof data.lowMem === "boolean") swLowMem = data.lowMem;
    getTileCache().then((c) => c && enforceTileCacheBudget(c)).catch(() => {});
  } else if (data.type === "CLEAR_TILE_CACHE") {
    _tileCachePromise = null;
    _offlineStreetsHasItems = null;
    _offlineStreetsCheckedAt = 0;
    caches.delete(TILE_CACHE).catch(() => {});
  } else if (data.type === "OFFLINE_STREETS_CHANGED") {
    _offlineStreetsHasItems = null;
    _offlineStreetsCheckedAt = 0;
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const shellCache = await caches.open(CACHE);
    await shellCache.addAll(SHELL_INSTALL_ASSETS);
    if (IMMUTABLE_INSTALL_ASSETS.length) {
      const immCache = await caches.open(IMMUTABLE_CACHE);
      // Only fetch immutable assets that are not already stored — unchanged MapLibre/fonts/bundles cost 0 bytes on deploy!
      const missing = [];
      for (const rel of IMMUTABLE_INSTALL_ASSETS) {
        const hit = await immCache.match(rel);
        if (!hit) missing.push(rel);
      }
      if (missing.length) await immCache.addAll(missing);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  const keep = new Set([CACHE, IMMUTABLE_CACHE, TILE_CACHE, OFFLINE_STREETS_CACHE, SHARE_INBOX_CACHE]);
  event.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter((k) => !keep.has(k)).map((k) => caches.delete(k)));
    // Garbage-collect obsolete content-hashed bundles from IMMUTABLE_CACHE without touching vendor libs or fonts
    if (BUNDLE_ASSETS.length) {
      try {
        const immCache = await caches.open(IMMUTABLE_CACHE);
        const activePaths = new Set(
          [...BUNDLE_ASSETS, ...ACTIVE_LAZY_BUNDLES].map((rel) => new URL(rel, self.location.href).pathname)
        );
        const immKeys = await immCache.keys();
        const stale = immKeys.filter((req) => {
          const p = new URL(req.url).pathname;
          return p.startsWith("/bundles/") && !activePaths.has(p);
        });
        if (stale.length) await Promise.all(stale.map((r) => immCache.delete(r)));
      } catch (_) {}
    }
    await self.clients.claim();
  })());
});

const OFM_TILE_RE = /\/planet\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf$/;

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // 0. PWA Web Share Target (POST ./share-target): capture shared QR image, .isdir pack, or link offline!
  if (event.request.method === "POST" && url.origin === location.origin && /\/share-target\/?$/.test(url.pathname)) {
    event.respondWith((async () => {
      try {
        const fd = await event.request.formData();
        const media = fd.get("media");
        const sharedText = [fd.get("url"), fd.get("text"), fd.get("title")].filter(Boolean).map(String).join(" ").trim();
        const inbox = await caches.open(SHARE_INBOX_CACHE);
        await inbox.delete("/__shared_media");
        await inbox.delete("/__shared_meta");
        if (media && typeof media === "object" && typeof media.arrayBuffer === "function" && media.size > 0 && media.size <= 8 * 1024 * 1024) {
          const buf = await media.arrayBuffer();
          await inbox.put("/__shared_media", new Response(buf, {
            headers: {
              "Content-Type": media.type || "application/octet-stream",
              "X-Shared-Filename": encodeURIComponent(media.name || "shared-file")
            }
          }));
        }
        if (sharedText) {
          await inbox.put("/__shared_meta", new Response(JSON.stringify({ text: sharedText, at: Date.now() }), {
            headers: { "Content-Type": "application/json" }
          }));
        }
      } catch (e) {}
      return Response.redirect("./app.html?shared=1", 303);
    })());
    return;
  }

  if (event.request.method !== "GET") return;

  // Bypass HTTP Range requests & .pmtiles archives (206 Partial Content cannot be cached via Cache API)
  if (event.request.headers.has("range") || /\.pmtiles$/i.test(url.pathname)) return;

  // 1. Same-origin API endpoints (/v1/*), dynamic OG PNGs (/og/*), and private admin consoles: always direct network
  if (url.origin === location.origin && (
    url.pathname.startsWith("/v1/") ||
    url.pathname.startsWith("/og/") ||
    /^\/(?:admin|venue-admin|opt-out)(?:\.html)?\/?$/i.test(url.pathname)
  )) {
    return;
  }

  // 2. Same-origin app shell & assets:
  //    - HTML documents & small CSS/JS shell files: network-first (2 s timeout) with instant offline cache fallback
  //      so online users immediately receive updates while Airplane Mode boots offline in <1 ms.
  //    - Heavy/static assets (city pack, vendored libs, fonts, images): pure cache-first.
  if (url.origin === location.origin) {
    event.respondWith((async () => {
      const isAppHost = /^go\.indoorstep\.org$|^app\.indoorstep\.org$|^map\.indoorstep\.org$/i.test(url.hostname);
      const pLow = url.pathname.replace(/\/+$/, "").toLowerCase() || "/";
      const isStaticHeavy =
        /\/(?:vendor|assets|bundles)\//.test(pLow) ||
        /indoorstep-cities(?:-lite)?\.js$/.test(pLow) ||
        /\.(?:woff2?|png|jpe?g|svg|webp|ico)$/.test(pLow);
      const isSwrShellAsset = !isStaticHeavy && /\.(?:css|js|webmanifest)$/.test(pLow);

      const SW_CLEAN_ROUTES = {
        "/app": "./app.html",
        "/map": "./app.html",
        "/mobile.html": "./app.html",
        "/map.html": "./app.html",
        "/use-cases": "./use-cases.html",
        "/case-studies": "./case-studies.html",
        "/tools": "./tools.html",
        "/arrival": "./arrival.html",
        "/examples": "./examples.html",
        "/runbooks": "./runbooks.html",
        "/ai-planner": "./ai-planner.html",
        "/studio": "./studio.html",
        "/shortlink": "./shortlink.html",
        "/shortlinks": "./shortlink.html",
        "/target-link": "./shortlink.html",
        "/why": "./why.html",
        "/how-it-works": "./how-it-works.html",
        "/delivery": "./delivery.html",
        "/buildings": "./get-started.html",
        "/get-started": "./get-started.html",
        "/compare": "./compare.html",
        "/faq": "./faq.html",
        "/docs": "./docs.html",
        "/paper": "./docs.html",
        "/developers": "./developers.html",
        "/deploy": "./deploy.html",
        "/privacy": "./privacy.html",
        "/pricing": "./pricing.html",
        "/onboarding": "./venue-onboarding.html",
        "/3d-architecture": "./3d-architecture.html",
        "/indoor-maze": "./indoor-maze.html"
      };

      const matchShellCache = async () => {
        const exactHit = await caches.match(event.request);
        if (exactHit) return exactHit;
        if (pLow === "/") {
          const rootHit = await caches.match(isAppHost ? "./app.html" : "./index.html");
          if (rootHit) return rootHit;
        } else if (SW_CLEAN_ROUTES[pLow]) {
          const cleanHit = await caches.match(SW_CLEAN_ROUTES[pLow]);
          if (cleanHit) return cleanHit;
        } else {
          const strippedHit = await caches.match(event.request, { ignoreSearch: true });
          if (strippedHit) return strippedHit;
        }
        return null;
      };

      if (isStaticHeavy) {
        const hit = await matchShellCache();
        if (hit) return hit;
        try {
          const resp = await fetch(event.request);
          if (resp && resp.ok) {
            const targetCacheName = (/\/(?:bundles|vendor|assets)\//.test(pLow) || /indoorstep-cities(?:-lite)?\.js$/.test(pLow)) ? IMMUTABLE_CACHE : CACHE;
            const cache = await caches.open(targetCacheName);
            cache.put(event.request, resp.clone()).catch(() => {});
          }
          return resp;
        } catch (err) {
          return new Response("", { status: 503 });
        }
      }

      if (isSwrShellAsset) {
        // Explicit versioned cache-buster (?v=...): require exact URL cache hit so bumped theme.js/theme.css load fresh immediately!
        const hasVersionParam = url.searchParams.has("v");
        const hit = hasVersionParam ? await caches.match(event.request) : await matchShellCache();
        const netRefresh = fetch(event.request).then(async (resp) => {
          if (resp && resp.ok) {
            const cache = await caches.open(CACHE);
            const cleanKey = new URL(url.pathname, url.origin).href;
            await cache.put(cleanKey, resp.clone());
            if (hasVersionParam) await cache.put(event.request, resp.clone());
          }
          return resp;
        }).catch(() => null);
        if (hit) {
          event.waitUntil(netRefresh);
          return hit;
        }
        const fresh = await netRefresh;
        if (fresh) return fresh;
        const offlineFallback = hasVersionParam ? await matchShellCache() : null;
        return offlineFallback || new Response("", { status: 503 });
      }

      const isAppShellRoute = pLow === "/app" || pLow === "/map" || pLow === "/app.html";
      const isRawDebugReq = url.searchParams.get("raw") === "1" || url.searchParams.get("unbundled") === "1";
      const isEmbedOrKioskReq = url.searchParams.get("embed") === "1" || url.searchParams.get("kiosk") === "1";
      const warmFallback = await matchShellCache();
      const makeEmbedSafeOfflineResp = (resp) => {
        if (!resp || !isEmbedOrKioskReq) return resp;
        try {
          const hdrs = new Headers(resp.headers);
          hdrs.delete("x-frame-options");
          const csp = hdrs.get("content-security-policy");
          if (csp) hdrs.set("content-security-policy", csp.replace(/frame-ancestors\s+'self'/i, "frame-ancestors *"));
          return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: hdrs });
        } catch (_) {
          return resp;
        }
      };

      // App Shell Instant-Boot SWR for /app, /map, /app.html:
      // Returning & offline/lie-fi users get <5 ms instant boot from Cache Storage (eliminates 1.8 s basement stalls
      // and Cloud Run TTFB waits!) while checking lightweight ./bundles/manifest.json (~500 B / 304 = 0 B) before
      // ever re-downloading the 31 KB app.html shell!
      // Skip SWR for ?embed=1 / ?kiosk=1 so cached X-Frame-Options: SAMEORIGIN headers NEVER block third-party iframes!
      if (isAppShellRoute && !isRawDebugReq && !isEmbedOrKioskReq && warmFallback) {
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          const bgRefresh = (async () => {
            try {
              const oldTxt = await warmFallback.clone().text().catch(() => "");
              const oldJsM = oldTxt.match(/bundles\/app\.[a-f0-9]{8}\.min\.js/);
              const oldCssM = oldTxt.match(/bundles\/app\.[a-f0-9]{8}\.min\.css/);
              let needsHtmlRefresh = true;
              if (oldJsM) {
                try {
                  const mfResp = await fetch("./bundles/manifest.json", { cache: "no-cache" });
                  if (mfResp && mfResp.ok) {
                    const mf = await mfResp.json().catch(() => null);
                    if (mf && mf.jsFile && mf.jsFile === oldJsM[0] && (!oldCssM || !mf.cssFile || mf.cssFile === oldCssM[0])) {
                      needsHtmlRefresh = false;
                    }
                  }
                } catch (_) {}
              }
              if (!needsHtmlRefresh) return;
              const freshResp = await fetch("./app.html", { cache: "no-cache" });
              if (!freshResp || !freshResp.ok) return;
              const copyTxt = await freshResp.clone().text();
              if (!copyTxt || copyTxt.length < 4000 || /location\.replace\s*\(/i.test(copyTxt.slice(0, 600))) return;
              const newJsM = copyTxt.match(/bundles\/app\.[a-f0-9]{8}\.min\.js/);
              const cache = await caches.open(CACHE);
              await cache.put("./app.html", freshResp);
              if (newJsM && (!oldJsM || oldJsM[0] !== newJsM[0])) {
                const immCache = await caches.open(IMMUTABLE_CACHE);
                const newCssM = copyTxt.match(/bundles\/app\.[a-f0-9]{8}\.min\.css/);
                const toWarm = ["./" + newJsM[0]];
                if (newCssM) toWarm.push("./" + newCssM[0]);
                await Promise.all(toWarm.map((u) => immCache.match(u).then((h) => h || immCache.add(u)).catch(() => {})));
                const cs = await self.clients.matchAll({ type: "window" });
                cs.forEach((cl) => { try { cl.postMessage({ type: "APP_UPDATE_READY" }); } catch (_) {} });
              }
            } catch (_) {}
          })();
          event.waitUntil(bgRefresh);
        }
        return warmFallback;
      }

      // Network-first for editorial HTML navigations & cold /app boot: 1.8 s timeout when a warm cache fallback exists,
      // or 4.5 s timeout when uncached so first-visit Cloud Run cold starts complete cleanly.
      try {
        if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
        const navTimeoutMs = warmFallback ? 1800 : 4500;
        const ctrl = typeof AbortController === "function" ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), navTimeoutMs) : null;
        const resp = await fetch(event.request, ctrl ? { signal: ctrl.signal } : undefined);
        if (timer) clearTimeout(timer);
        if (resp && resp.ok) {
          // Cache visited editorial pages, clean routes, and core assets under canonical query-less keys
          // so ?packId=/&from=/&to= query variants never bloat Cache Storage, and /app always refreshes ./app.html!
          // Never cache /map.html or /mobile.html redirect stubs over ./app.html (prevents offline boot cache poisoning).
          const isRedirectAlias = pLow === "/map.html" || pLow === "/mobile.html";
          const isCleanEditorial = /^\/(?:pricing|onboarding|use-cases|case-studies|arrival|examples|runbooks|ai-planner|studio|tools|why|how-it-works|delivery|buildings|get-started|compare|faq|docs|paper|developers|deploy|privacy|3d-architecture|indoor-maze)$/.test(pLow);
          if (isAppShellRoute && !isRawDebugReq && !isEmbedOrKioskReq) {
            const respCopy = resp.clone();
            const respToStore = resp.clone();
            respCopy.text().then((bodyTxt) => {
              if (bodyTxt && bodyTxt.length >= 4000 && !/location\.replace\s*\(/i.test(bodyTxt.slice(0, 600))) {
                caches.open(CACHE).then((cache) => cache.put("./app.html", respToStore)).catch(() => {});
              }
            }).catch(() => {});
          } else if (!isRedirectAlias && !isEmbedOrKioskReq && (/\.(?:html|css|js|webmanifest)$/.test(pLow) || isCleanEditorial)) {
            const cache = await caches.open(CACHE);
            const cleanKey = new URL(url.pathname, url.origin).href;
            cache.put(cleanKey, resp.clone()).catch(() => {});
          }
          return resp;
        }
        const fallback = await matchShellCache();
        return makeEmbedSafeOfflineResp(fallback) || resp;
      } catch (err) {
        const cached = await matchShellCache();
        if (cached) return makeEmbedSafeOfflineResp(cached);
        // Offline deep-link fallback (e.g. indoorstep.org/GBOXF-N016-E026-7Q-U1 or /X1/X2/X3 in Airplane Mode):
        // Serve cached app.html with <base href="/"> so relative scripts resolve cleanly on multi-segment paths!
        if (event.request.mode === "navigate") {
          const appResp = await caches.match("./app.html");
          if (appResp) {
            const html = await appResp.text();
            const withBase = html.includes("<base ") ? html : html.replace(/<head>/i, '<head>\n<base href="/">');
            return new Response(withBase, {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" }
            });
          }
        }
        return new Response("", { status: 503 });
      }
    })());
    return;
  }

  // 3. OpenFreeMap tiles/styles/fonts/sprites: check Level 2 saved Offline Streets pack FIRST (only if user has one)!
  if (url.hostname === "tiles.openfreemap.org") {
    event.respondWith((async () => {
      if (await hasOfflineStreetsCache()) {
        const savedCache = await caches.open(OFFLINE_STREETS_CACHE);
        const tileMatch = url.pathname.match(OFM_TILE_RE);
        if (tileMatch) {
          const canonHit = await savedCache.match(
            `${CANON_ORIGIN}/vtile/${tileMatch[1]}/${tileMatch[2]}/${tileMatch[3]}.pbf`
          );
          if (canonHit) {
            if (canonHit.headers.get("X-CP-Gzip") === "1" && typeof DecompressionStream === "function") {
              const ds = new DecompressionStream("gzip");
              return new Response(canonHit.body.pipeThrough(ds), {
                status: 200,
                headers: { "Content-Type": "application/vnd.mapbox-vector-tile" }
              });
            }
            return canonHit;
          }
        }
        const exactSaved = await savedCache.match(event.request);
        if (exactSaved) return exactSaved;
      }

      // Instant Cache-First + background SWR refresh when stale (zero network stall on repeat boots for OpenFreeMap styles/sprites/glyphs/tiles!)
      const tileCache = await getTileCache();
      const cached = tileCache ? await tileCache.match(event.request) : null;
      const writeToTileCache = (resp) => {
        if (!resp || !resp.ok || swMaxTileBytes <= 0 || !tileCache) return;
        const respForCache = resp.clone();
        event.waitUntil((async () => {
          try {
            const buf = await respForCache.arrayBuffer();
            const hdrs = new Headers(respForCache.headers);
            hdrs.set("X-CP-Cached-At", String(Date.now()));
            hdrs.set("X-CP-Bytes", String(buf.byteLength));
            await tileCache.put(event.request, new Response(buf, { status: respForCache.status, headers: hdrs }));
            tileWriteCounter++;
            if (tileWriteCounter % 25 === 0 || (swLowMem && tileWriteCounter % 8 === 0)) {
              scheduleTileBudgetPrune(tileCache);
            }
          } catch (_) {}
        })());
      };
      if (cached) {
        const cachedAt = parseInt(cached.headers.get("X-CP-Cached-At") || "0", 10);
        if (cachedAt && (Date.now() - cachedAt) >= TILE_TTL_MS && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          event.waitUntil(fetch(event.request).then((fresh) => { writeToTileCache(fresh); }).catch(() => {}));
        }
        return cached;
      }
      try {
        const resp = await fetch(event.request);
        writeToTileCache(resp);
        return resp;
      } catch (e) {
        if (cached) return cached;
        // Return empty 200 only for vector tile misses (planet z/x/y.pbf) so MapLibre degrades silently; return 503 for style/font glyph failures
        if (OFM_TILE_RE.test(url.pathname)) return new Response(new Uint8Array(0), { status: 200 });
        return new Response("", { status: 503 });
      }
    })());
    return;
  }

  // 4. Opportunistic cache for CDN fallback assets
  if (url.hostname === "unpkg.com") {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          const net = fetch(event.request).then((resp) => {
            if (resp && resp.ok) cache.put(event.request, resp.clone());
            return resp;
          }).catch(() => cached || new Response("", { status: 503 }));
          return cached || net;
        })
      )
    );
  }
});
