// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep v4.6.149 Frozen Standard 1.0 Offline PWA Service Worker (indoorstep.org)
 * Level 2 True Offline Streets + MazeMap-Grade Indoor/Outdoor Routing + Skybridge Campus Packs + Free UK Postcodes:
 *   - Lean ~3.2 MB precache (app.html + core offline engine + vendored MapLibre/PMTiles/jsQR + fonts)
 *   - Editorial pages & heavy .jpg plates cache lazily on first visit (never blocks indoorstep.org 3G installs!)
 *   - Preserves user-downloaded offline street packs ("indoorstep-offline-streets-v1") across SW upgrades
 *   - Intercepts POST /share-target so shared QR screenshots / .isdir packs open straight in app.html
 */
const CACHE = "indoorstep-v4.6.149-5ffc4d26";
const TILE_CACHE = "indoorstep-tiles-v1";
const TILE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // Respect >=7 day tile caching without re-fetching every pan
const TILE_CACHE_MAX = 350;
let swMaxTileBytes = 25 * 1024 * 1024; // Default 25 MB byte-budgeted tile cache (user-configurable from Settings!)
let swLowMem = false;
let tileWriteCounter = 0;
const OFFLINE_STREETS_CACHE = "indoorstep-offline-streets-v1";
const SHARE_INBOX_CACHE = "indoorstep-share-inbox-v1";
const CANON_ORIGIN = "https://indoorstep.offline";

// Unbundled fallback precache list (used if minified bundles are absent; excludes lazy 1.2 MB city atlas, 251 KB jsQR, IMDF importer & editorial pages)
const CORE_ASSETS = [
  "./app.html",
  "./app.css",
  "./app-theme.css",
  "./app-main.js",
  "./app-venue-ux.js",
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
// When present, SW install precaches ONLY these + minimal runtime assets (cutting first-visit precache requests by >60%).
const BUNDLE_ASSETS = ["./bundles/app.ebcc61d5.min.css", "./bundles/app.8d242dd0.min.js"];
const INSTALL_ASSETS = BUNDLE_ASSETS.length > 0
  ? [
      "./app.html",
      ...BUNDLE_ASSETS,
      "./theme.js",
      "./assets/fonts/geist-latin.woff2",
      "./assets/fonts/geist-mono-latin.woff2",
      "./assets/fonts/source-code-pro-latin.woff2",
      "./vendor/maplibre-gl.js",
      "./vendor/pmtiles.js",
      "./manifest.webmanifest",
      "./assets/favicon.svg",
      "./assets/icon-192.png"
    ]
  : CORE_ASSETS;

async function enforceTileCacheBudget(tileCache) {
  try {
    if (swMaxTileBytes <= 0) {
      await caches.delete(TILE_CACHE);
      return;
    }
    const ks = await tileCache.keys();
    if (ks.length > TILE_CACHE_MAX) {
      const over = ks.length - TILE_CACHE_MAX;
      await Promise.all(ks.slice(0, over).map((k) => tileCache.delete(k)));
    }
    const ks2 = await tileCache.keys();
    let totalBytes = 0;
    const sized = [];
    for (let i = 0; i < ks2.length; i++) {
      const resp = await tileCache.match(ks2[i]);
      const b = resp ? (parseInt(resp.headers.get("X-CP-Bytes") || resp.headers.get("Content-Length") || "0", 10) || 18000) : 0;
      totalBytes += b;
      sized.push({ req: ks2[i], bytes: b });
    }
    let idx = 0;
    while (totalBytes > swMaxTileBytes && idx < sized.length) {
      await tileCache.delete(sized[idx].req);
      totalBytes -= sized[idx].bytes;
      idx++;
    }
  } catch (e) {}
}

self.addEventListener("message", (event) => {
  const data = event && event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SET_CACHE_SETTINGS") {
    if (typeof data.maxTileBytes === "number" && isFinite(data.maxTileBytes) && data.maxTileBytes >= 0) {
      swMaxTileBytes = data.maxTileBytes;
    }
    if (typeof data.lowMem === "boolean") swLowMem = data.lowMem;
    caches.open(TILE_CACHE).then(enforceTileCacheBudget).catch(() => {});
  } else if (data.type === "CLEAR_TILE_CACHE") {
    caches.delete(TILE_CACHE).catch(() => {});
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(INSTALL_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  const keep = new Set([CACHE, TILE_CACHE, OFFLINE_STREETS_CACHE, SHARE_INBOX_CACHE]);
  event.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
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
            const cache = await caches.open(CACHE);
            cache.put(event.request, resp.clone()).catch(() => {});
          }
          return resp;
        } catch (err) {
          return new Response("", { status: 503 });
        }
      }

      if (isSwrShellAsset) {
        // Stale-While-Revalidate for non-HTML shell JS/CSS: instant 0 ms boot from cache + background refresh
        const hit = await matchShellCache();
        const netRefresh = fetch(event.request).then(async (resp) => {
          if (resp && resp.ok) {
            const cache = await caches.open(CACHE);
            const cleanKey = new URL(url.pathname, url.origin).href;
            await cache.put(cleanKey, resp.clone());
          }
          return resp;
        }).catch(() => null);
        if (hit) {
          event.waitUntil(netRefresh);
          return hit;
        }
        const fresh = await netRefresh;
        return fresh || new Response("", { status: 503 });
      }

      // Network-first for HTML navigations: 1.8 s timeout when a warm cache fallback exists (fast mall weak-signal boot),
      // or 4.5 s timeout when uncached so first-visit Cloud Run cold starts complete cleanly.
      const warmFallback = await matchShellCache();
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
          const isAppShellRoute = pLow === "/app" || pLow === "/map" || pLow === "/app.html";
          const isRedirectAlias = pLow === "/map.html" || pLow === "/mobile.html";
          const isCleanEditorial = /^\/(?:pricing|onboarding|use-cases|case-studies|arrival|examples|runbooks|ai-planner|studio|tools|why|how-it-works|delivery|buildings|get-started|compare|faq|docs|paper|developers|deploy|privacy|3d-architecture|indoor-maze)$/.test(pLow);
          if (isAppShellRoute) {
            const respCopy = resp.clone();
            const respToStore = resp.clone();
            respCopy.text().then((bodyTxt) => {
              if (bodyTxt && bodyTxt.length >= 4000 && !/location\.replace\s*\(/i.test(bodyTxt.slice(0, 600))) {
                caches.open(CACHE).then((cache) => cache.put("./app.html", respToStore)).catch(() => {});
              }
            }).catch(() => {});
          } else if (!isRedirectAlias && (/\.(?:html|css|js|webmanifest)$/.test(pLow) || isCleanEditorial)) {
            const cache = await caches.open(CACHE);
            const cleanKey = new URL(url.pathname, url.origin).href;
            cache.put(cleanKey, resp.clone()).catch(() => {});
          }
          return resp;
        }
        const fallback = await matchShellCache();
        return fallback || resp;
      } catch (err) {
        const cached = await matchShellCache();
        if (cached) return cached;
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

  // 3. OpenFreeMap tiles/styles/fonts/sprites: check Level 2 saved Offline Streets pack FIRST!
  if (url.hostname === "tiles.openfreemap.org") {
    event.respondWith((async () => {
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

      // Polite Cache-First with >=7-day TTL (never re-fetches already-cached OpenFreeMap tiles on every pan!)
      const tileCache = await caches.open(TILE_CACHE);
      const cached = await tileCache.match(event.request);
      if (cached) {
        const cachedAt = parseInt(cached.headers.get("X-CP-Cached-At") || "0", 10);
        if (!cachedAt || (Date.now() - cachedAt) < TILE_TTL_MS) return cached;
      }
      try {
        const resp = await fetch(event.request);
        if (resp && resp.ok && swMaxTileBytes > 0) {
          const buf = await resp.clone().arrayBuffer();
          const hdrs = new Headers(resp.headers);
          hdrs.set("X-CP-Cached-At", String(Date.now()));
          hdrs.set("X-CP-Bytes", String(buf.byteLength));
          tileCache.put(event.request, new Response(buf, { status: resp.status, headers: hdrs })).then(async () => {
            tileWriteCounter++;
            if (tileWriteCounter % 10 === 0 || swLowMem) {
              await enforceTileCacheBudget(tileCache);
            }
          }).catch(() => {});
        }
        return resp;
      } catch (e) {
        if (cached) return cached;
        // Return empty 200 only for vector tile (.pbf) misses so MapLibre degrades silently; return 503 for style/font JSON failures
        if (/\.pbf$/i.test(url.pathname)) return new Response(new Uint8Array(0), { status: 200 });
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
