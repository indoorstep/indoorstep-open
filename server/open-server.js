#!/usr/bin/env node
/**
 * IndoorStep Open — Self-Hostable Offline 3D Viewer & Continuity Server
 * License: GNU Affero General Public License v3.0 (AGPL-3.0-only)
 * Copyright (c) INDOTEC LIMITED (UK Co. No. 16181089) & Contributors
 *
 * Zero-dependency Node.js server (~40 MB RAM) allowing any venue, hospital,
 * university, or city to self-host its exact IndoorStep 3D wayfinding maps,
 * live lift/corridor outages, QR deep-links, and offline IndoorStep Code REST API
 * with ZERO dependency on indoorstep.org or external cloud accounts.
 *
 * Usage:
 *   PORT=8787 PACKS_DIR=./packs node server/open-server.js
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const ROOT_DIR = path.resolve(__dirname, "..");
const VIEWER_DIR = path.resolve(process.env.VIEWER_DIR || path.join(ROOT_DIR, "viewer"));
const PACKS_DIR = path.resolve(process.env.PACKS_DIR || path.join(ROOT_DIR, "packs"));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const DEFAULT_STYLE_URL = (process.env.PMTILES_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty").trim();

// Load open Apache-2.0 IndoorStep Code engine & city registry
const CP = require(path.join(ROOT_DIR, "packages", "js", "indoorstep.js"));
const CITIES_PATH = path.join(ROOT_DIR, "packages", "js", "indoorstep-cities.js");
if (fs.existsSync(CITIES_PATH)) {
  const cities = require(CITIES_PATH);
  if (CP.loadCityPack && cities) CP.loadCityPack(cities);
}
const INDOOR_LOD_PATH = path.join(VIEWER_DIR, "indoor-lod.js");
const INDOOR_LOD = fs.existsSync(INDOOR_LOD_PATH) ? require(INDOOR_LOD_PATH) : null;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon"
};

function sendJson(res, status, obj, extraHeaders, req) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  const hdrs = Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  }, extraHeaders || {});
  res.writeHead(status, hdrs);
  res.end(req && req.method === "HEAD" ? undefined : body);
}

function sendFile(res, filePath, extraHeaders, req) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || "application/octet-stream";
  const acceptEnc = String((req && req.headers && req.headers["accept-encoding"]) || "");
  let target = filePath;
  let encoding = null;
  if (acceptEnc.includes("br") && fs.existsSync(filePath + ".br")) {
    target = filePath + ".br";
    encoding = "br";
  } else if (acceptEnc.includes("gzip") && fs.existsSync(filePath + ".gz")) {
    target = filePath + ".gz";
    encoding = "gzip";
  }
  let stat;
  try {
    stat = fs.statSync(target);
    if (!stat.isFile()) return false;
  } catch (_) {
    return false;
  }
  const hdrs = Object.assign({
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin"
  }, extraHeaders || {});
  if (encoding) {
    hdrs["Content-Encoding"] = encoding;
    hdrs["Vary"] = "Accept-Encoding";
  }
  res.writeHead(200, hdrs);
  if (req && req.method === "HEAD") {
    res.end();
    return true;
  }
  fs.createReadStream(target).pipe(res);
  return true;
}

function numParam(sp, key) {
  const raw = sp.get(key);
  if (raw === null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeOutages(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const arr = k => (Array.isArray(o[k]) ? o[k].map(x => String(x || "").trim()).filter(Boolean) : []);
  const em = String(o.emergencyMode || "none").trim().toLowerCase();
  const safeEm = ["none", "fire_evacuation", "lockdown", "advisory"].includes(em) ? em : "none";
  return {
    lifts: arr("lifts"),
    escalators: arr("escalators"),
    stairs: arr("stairs"),
    corridors: arr("corridors"),
    closedRooms: arr("closedRooms"),
    emergencyMode: safeEm,
    emergencyMessage: String(o.emergencyMessage || "").trim().slice(0, 280),
    disableAllLifts: Boolean(o.disableAllLifts || safeEm === "fire_evacuation"),
    note: String(o.note || "").trim().slice(0, 280),
    updatedAt: o.updatedAt || null
  };
}

function readPackFiles() {
  const packs = [];
  if (!fs.existsSync(PACKS_DIR)) return packs;
  let entries = [];
  try { entries = fs.readdirSync(PACKS_DIR); } catch (_) { return packs; }
  for (const name of entries) {
    if (!name.endsWith(".isdir.json")) continue;
    const full = path.join(PACKS_DIR, name);
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      const pk = JSON.parse(fs.readFileSync(full, "utf8"));
      if (!pk || typeof pk !== "object") continue;
      const stem = name.replace(/\.isdir\.json$/i, "").trim();
      const id = String(pk.id || stem).trim();
      pk.id = id;
      packs.push({ id, stem, file: full, mtimeMs: stat.mtimeMs, pack: pk });
    } catch (_) {}
  }
  return packs;
}

function readStatusOverride(packId, basePack) {
  const safeId = String(packId || "").replace(/[^a-zA-Z0-9._-]/g, "");
  const statusFile = path.join(PACKS_DIR, safeId + ".status.json");
  let merged = normalizeOutages(basePack && basePack.outages);
  if (safeId && fs.existsSync(statusFile)) {
    try {
      const stat = fs.statSync(statusFile);
      const raw = JSON.parse(fs.readFileSync(statusFile, "utf8"));
      merged = normalizeOutages(Object.assign({}, merged, raw.outages || raw));
      if (!merged.updatedAt) merged.updatedAt = stat.mtime.toISOString();
    } catch (_) {}
  }
  return merged;
}

function packSummary(entry) {
  const pk = entry.pack;
  const center = pk.center || {};
  const lat = Number.isFinite(Number(center.lat)) ? Number(center.lat) : (Number.isFinite(Number(pk.lat)) ? Number(pk.lat) : null);
  const lon = Number.isFinite(Number(center.lon)) ? Number(center.lon) : (Number.isFinite(Number(pk.lon)) ? Number(pk.lon) : null);
  const spotsCount = Array.isArray(pk.spots) ? pk.spots.length : 0;
  const floorsCount = Array.isArray(pk.indoorFloors) ? pk.indoorFloors.length : 0;
  return {
    id: entry.id,
    name: pk.name || entry.id,
    category: pk.category || "venue",
    accessTier: pk.accessTier || "public",
    city: pk.city || "",
    country: pk.country || "",
    lat,
    lon,
    center: (lat !== null && lon !== null) ? { lat, lon } : undefined,
    radiusM: Number(pk.radiusM || 500),
    spotsCount,
    floorsCount,
    verified: Boolean(pk.verified || pk.official),
    official: Boolean(pk.official),
    version: pk.registryVersion || pk.version || 1,
    updatedAt: pk.updatedAt || new Date(entry.mtimeMs).toISOString()
  };
}

function looksLikeDeepLinkPath(pathname) {
  const clean = pathname.replace(/^\/+|\/+$/g, "");
  if (!clean) return false;
  const segs = clean.split("/");
  if (segs[0].toLowerCase() === "v1" && segs.length > 1) return false;
  let first;
  try { first = decodeURIComponent(segs[0]); } catch (_) { return false; }
  first = first.split(":")[0].toUpperCase();
  // Match 15-char full IndoorStep Code, 10-char local code, or 0X grid code
  return /^[A-Z0-9]{5}-[NS]\d{2,3}[X0-9]?-[EW]\d{2,3}[X0-9]?-[A-Z0-9]{2}/.test(first)
    || /^[NS]\d{2,3}[X0-9]?-[EW]\d{2,3}[X0-9]?-[A-Z0-9]{2}/.test(first);
}

function handleRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendJson(res, 405, { ok: false, error: "Read-only self-hosted Open Core viewer (GET/HEAD only)." }, {}, req);
  }

  let u;
  try {
    u = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  } catch (_) {
    return sendJson(res, 400, { ok: false, error: "Invalid URL" }, {}, req);
  }
  const p = u.pathname;
  const sp = u.searchParams;

  // --- Core Open Standard & Continuity API (/v1/*) ---
  if (p === "/v1/health") {
    const packs = readPackFiles();
    return sendJson(res, 200, {
      ok: true,
      edition: "indoorstep-open",
      license: "Apache-2.0 (Standard/SDKs) + AGPL-3.0 (Self-Host Viewer)",
      packsLoaded: packs.length,
      uptimeSec: Math.round(process.uptime())
    }, { "Cache-Control": "no-store" }, req);
  }

  if (p === "/v1/config") {
    return sendJson(res, 200, {
      ok: true,
      edition: "indoorstep-open",
      selfHosted: true,
      defaultStyleUrl: DEFAULT_STYLE_URL,
      pmtilesStyleUrl: (process.env.PMTILES_STYLE_URL || "").trim() || null,
      overtureBuildingsUrl: (process.env.OVERTURE_BUILDINGS_URL || "").trim() || null,
      overtureBuildingsSourceLayer: (process.env.OVERTURE_BUILDINGS_SOURCE_LAYER || "building").trim(),
      ukOsBuildingsUrl: (process.env.UK_OS_BUILDINGS_URL || "").trim() || null,
      ukOsBuildingsSourceLayer: (process.env.UK_OS_BUILDINGS_SOURCE_LAYER || "building").trim(),
      pmtilesPacks: [],
      satelliteTileUrl: (process.env.SATELLITE_TILE_URL || "").trim() || null,
      satelliteAttribution: (process.env.SATELLITE_ATTRIBUTION || "").trim() || null,
      googleMapsEnabled: false,
      googleMapsApiKey: null,
      googleMapsMapId: null,
      googleMapsDefault: false,
      turnstileSiteKey: null,
      turnstileEnforced: false,
      tflLiveTransitEnabled: false,
      overturePlacesEnrichmentEnabled: false,
      foursquarePlacesConfigured: false
    }, { "Cache-Control": "public, max-age=60" }, req);
  }

  if (p === "/v1/encode") {
    const lat = numParam(sp, "lat"), lon = numParam(sp, "lon");
    if (lat === undefined || lon === undefined || lat < -90 || lat > 90) {
      return sendJson(res, 400, { ok: false, error: "Query params 'lat' (-90..90) and 'lon' are required numbers." }, {}, req);
    }
    const r = CP.encode(lat, lon, {
      floor: sp.get("floor") || "",
      spot: sp.get("spot") || "",
      checkedFloor: sp.get("checkedFloor") === "true" || sp.get("checkedFloor") === "1",
      forceGrid: sp.get("grid") === "true" || sp.get("grid") === "1",
      anchorId: sp.get("anchor") || undefined,
      lang: sp.get("lang") || "en",
      units: sp.get("units") || "metric"
    });
    return sendJson(res, 200, { ok: true, result: r }, { "Cache-Control": "public, max-age=300" }, req);
  }

  if (p === "/v1/decode") {
    const code = sp.get("code") || sp.get("pin");
    if (!code) return sendJson(res, 400, { ok: false, error: "Query param 'code' is required." }, {}, req);
    const d = CP.decode(code, sp.get("refAnchor") || undefined, numParam(sp, "refLat"), numParam(sp, "refLon"));
    return sendJson(res, 200, { ok: true, result: d }, { "Cache-Control": "public, max-age=300" }, req);
  }

  if (p === "/v1/validate") {
    const code = sp.get("code") || sp.get("pin");
    if (!code) return sendJson(res, 400, { ok: false, error: "Query param 'code' is required." }, {}, req);
    const v = CP.validate(code, sp.get("refAnchor") || undefined, numParam(sp, "refLat"), numParam(sp, "refLon"));
    return sendJson(res, 200, { ok: true, result: v }, { "Cache-Control": "public, max-age=300" }, req);
  }

  if (p === "/v1/packs") {
    const q = String(sp.get("q") || "").trim().toLowerCase();
    const lat = numParam(sp, "lat"), lon = numParam(sp, "lon");
    const radiusM = numParam(sp, "radiusM");
    let items = readPackFiles().map(packSummary);
    if (q) {
      items = items.filter(x => (x.name + " " + x.id + " " + x.city).toLowerCase().includes(q));
    }
    if (lat !== undefined && lon !== undefined && radiusM !== undefined) {
      items = items.filter(x => x.lat !== null && x.lon !== null && haversineM(lat, lon, x.lat, x.lon) <= radiusM);
    }
    return sendJson(res, 200, { ok: true, count: items.length, accessTier: "public", packs: items }, { "Cache-Control": "public, max-age=15" }, req);
  }

  if (p.startsWith("/v1/packs/")) {
    const segs = p.slice("/v1/packs/".length).split("/").filter(Boolean).map(s => {
      try { return decodeURIComponent(s); } catch (_) { return s; }
    });
    const packId = segs[0] || "";
    const subAct = segs[1] || "";
    const all = readPackFiles();
    const match = all.find(x => x.id.toLowerCase() === packId.toLowerCase() || x.stem.toLowerCase() === packId.toLowerCase());
    if (!match) {
      return sendJson(res, 404, { ok: false, error: "Pack not found in local PACKS_DIR: " + packId }, { "Cache-Control": "no-store" }, req);
    }
    const effOut = readStatusOverride(match.id, match.pack);
    if (segs.length === 2 && subAct === "status") {
      return sendJson(res, 200, {
        ok: true,
        packId: match.id,
        version: match.pack.registryVersion || match.pack.version || 1,
        updatedAt: effOut.updatedAt || match.pack.updatedAt || new Date(match.mtimeMs).toISOString(),
        emergencyMode: effOut.emergencyMode,
        emergencyMessage: effOut.emergencyMessage,
        disableAllLifts: effOut.disableAllLifts,
        outages: effOut
      }, { "Cache-Control": "no-store" }, req);
    }
    if (segs.length === 1) {
      const effectivePk = Object.assign({}, match.pack, { outages: effOut });
      const wantManifest = sp.get("manifest") === "1";
      const wantFloor = String(sp.get("floor") || "").trim().toUpperCase();
      if (wantManifest && INDOOR_LOD && typeof INDOOR_LOD.buildPackManifest === "function") {
        const manifest = INDOOR_LOD.buildPackManifest(effectivePk, wantFloor || "U0");
        return sendJson(res, 200, manifest || effectivePk, { "Cache-Control": "public, max-age=30" }, req);
      }
      if (wantFloor && INDOOR_LOD && typeof INDOOR_LOD.extractFloorSlice === "function") {
        const slice = INDOOR_LOD.extractFloorSlice(effectivePk, wantFloor);
        if (!slice) return sendJson(res, 404, { ok: false, error: "Floor not found: " + wantFloor }, {}, req);
        return sendJson(res, 200, slice, { "Cache-Control": "public, max-age=30" }, req);
      }
      return sendJson(res, 200, effectivePk, { "Cache-Control": "public, max-age=30" }, req);
    }
    return sendJson(res, 404, { ok: false, error: "Endpoint not available in Open Core read-only edition." }, {}, req);
  }

  // Graceful empty responses for optional cloud-only hooks so the viewer stays silent & error-free offline
  if (p === "/v1/geolocate-ip") {
    return sendJson(res, 200, { ok: false, source: "self-hosted-disabled" }, { "Cache-Control": "no-store" }, req);
  }
  if (p === "/v1/directory") {
    return sendJson(res, 200, { ok: true, count: 0, entries: [] }, { "Cache-Control": "public, max-age=60" }, req);
  }
  if (p === "/v1/transit/tfl") {
    return sendJson(res, 200, { ok: true, supported: false, stops: [] }, { "Cache-Control": "public, max-age=300" }, req);
  }
  if (p === "/robots.txt") {
    const body = Buffer.from("User-agent: *\nAllow: /\n", "utf8");
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": body.length });
    return res.end(req.method === "HEAD" ? undefined : body);
  }

  // --- Viewer Static & Zero-Redirect QR Deep-Link Routes ---
  if (p === "/" || p === "/app" || p === "/app/" || p === "/map" || p === "/map/" || looksLikeDeepLinkPath(p)) {
    const appPath = path.join(VIEWER_DIR, "app.html");
    if (sendFile(res, appPath, { "Cache-Control": "public, max-age=0, must-revalidate" }, req)) return;
  }

  // Serve static files cleanly within VIEWER_DIR (strict traversal protection)
  let relPath = p.replace(/^\/+/, "");
  try { relPath = decodeURIComponent(relPath); } catch (_) {
    return sendJson(res, 400, { ok: false, error: "Malformed path" }, {}, req);
  }
  const resolved = path.resolve(VIEWER_DIR, relPath);
  if (!resolved.startsWith(VIEWER_DIR + path.sep) && resolved !== VIEWER_DIR) {
    return sendJson(res, 403, { ok: false, error: "Forbidden" }, {}, req);
  }
  const isImmutable = relPath.startsWith("bundles/") || relPath.startsWith("vendor/") || relPath.startsWith("assets/fonts/");
  const cc = isImmutable ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate";
  if (sendFile(res, resolved, { "Cache-Control": cc }, req)) return;

  return sendJson(res, 404, { ok: false, error: "Not Found: " + p }, { "Cache-Control": "no-store" }, req);
}

const server = http.createServer((req, res) => {
  try {
    handleRequest(req, res);
  } catch (err) {
    // One faulty request must not stop the server for everyone else
    console.error("[indoorstep-open] Request failed:", err);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: "Internal server error." }, {}, req);
    else res.end();
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    const packs = readPackFiles();
    console.log(`[indoorstep-open] Listening on http://${HOST}:${PORT} (${packs.length} local venue pack${packs.length === 1 ? "" : "s"} in ${PACKS_DIR})`);
  });
}

module.exports = { server, handleRequest, readPackFiles, readStatusOverride };
