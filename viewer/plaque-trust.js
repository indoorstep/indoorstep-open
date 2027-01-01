// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Anti-Tamper & Plaque Trust Engine (Zero-Dependency, 100% Offline)
 * Implements all 4 physical & cryptographic defenses against fake QR stickers ("quishing"):
 *   Layer 1: Physical/Visual anti-tamper plaque registration frame + security footer rules
 *   Layer 2: Offline GPS / previous-scan jump anomaly detection + non-IndoorStep URL phishing blocker
 *   Layer 3: Offline ECDSA P-256 (SHA-256) Cryptographically Signed Venue Plaques (?v=<KID>.<SIG>) + geofence enforcement
 *   Layer 4: Hardware NTAG213 NFC write-lock helper (Web NFC API + NDEF URI payload export)
 */
(function (root) {
  "use strict";

  const TRUSTED_VENUES_KEY = "indoorstep_trusted_venues_v1";
  const REMOTE_TRUST_KEY = "indoorstep_remote_trust_v1";
  const REMOTE_TRUST_TTL_MS = 5 * 60 * 1000;
  const SIGNING_KEYS_KEY = "indoorstep_venue_signkeys_v1";
  const PLAQUE_TRUST_LINE = "LOCATION ONLY · ALWAYS INDOORSTEP.ORG · NEVER ASKS FOR PAYMENT OR LOGIN";
  const PLAQUE_CHECK_LINE = "Check that scanned code & floor match the permanent text below";
  let _remoteSyncPromise = null;
  let _remoteSyncedThisSession = false;

  // Built-in cryptographically verifiable demo venue (public key ONLY — private key never shipped)
  const BUILTIN_VENUES = [
    {
      keyId: "WFS1",
      venueName: "Westfield Stratford Demo Venue",
      kty: "EC",
      crv: "P-256",
      x: "qvbxsgVBiY7VDGTwXnem-v2KdEz7gn_spz7fiY1dgEA",
      y: "DfgSM18702QFD1FPsHcByS-ax-ekPMwEyKnW6jgCzns",
      // Optional geofence: only enforce signed-plaque warning when user explicitly opts in or venue enforces strict signing
      strictGeofence: false,
      bounds: { lat: 51.5433, lon: -0.0061, radiusM: 220 },
      builtin: true
    }
  ];

  // Genuine pre-signed sample URL verifiable against WFS1 public key above
  const DEMO_SIGNED_URL =
    "https://indoorstep.org/GBLON-N398-E843-30-D2.5:C42?d=N&n=Westfield+Stratford+Bay+C42&v=WFS1.qsZ7wcKZr3Cav5V1mu7YbC1ijliPPxwA1OZC3JNNlm9XpysXC8XawadD5OTi6neP-ukrz59_lw027VFoW0WOWA";
  // Tampered sample (attacker changed Bay C42 -> C99 or altered note without private key)
  const DEMO_TAMPERED_URL =
    "https://indoorstep.org/GBLON-N398-E843-30-D2.5:C99?d=N&n=Pay+Parking+At+Desk&v=WFS1.qsZ7wcKZr3Cav5V1mu7YbC1ijliPPxwA1OZC3JNNlm9XpysXC8XawadD5OTi6neP-ukrz59_lw027VFoW0WOWA";

  const hasSubtle = () => Boolean(
    typeof crypto !== "undefined" && crypto.subtle && typeof crypto.subtle.verify === "function"
  );

  function toB64Url(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function fromB64Url(str) {
    const clean = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
    const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
    const bin = atob(clean + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function sanitizeKeyIdStrict(raw) {
    return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  }
  function sanitizeKeyId(raw) {
    return sanitizeKeyIdStrict(raw) || "VEN1";
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Canonical signing message: CP1|<KEY_ID>|<UPPERCASE_PATH>|<UPPERCASE_NOTE>|<FACING>|<HUB>
  // Any tampering to coordinates, floor, bay sign, note, wall facing, or hub stops invalidates the signature!
  function parsePlaqueComponents(rawUrl) {
    const s = String(rawUrl || "").trim();
    if (!s) return null;
    let urlObj = null;
    try {
      urlObj = /^https?:\/\//i.test(s) ? new URL(s) : new URL("https://indoorstep.org/" + s.replace(/^\/+/, ""));
    } catch (e) {
      return null;
    }
    let path = "";
    try { path = decodeURIComponent(urlObj.pathname || ""); } catch (e) { path = urlObj.pathname || ""; }
    path = path.replace(/^\/+|\/+$/g, "");
    // Handle hash-based paths (e.g. /app.html#GBLON-... or /app.html#GBLON-...?v=...)
    if ((!path || /^(?:app|mobile|studio|index)\.html$/i.test(path)) && urlObj.hash) {
      const h = urlObj.hash.replace(/^#\/?/, "");
      const qIdx = h.indexOf("?");
      if (qIdx >= 0) {
        path = h.slice(0, qIdx).replace(/^\/+|\/+$/g, "");
        const hParams = new URLSearchParams(h.slice(qIdx + 1));
        hParams.forEach((val, k) => { if (!urlObj.searchParams.has(k)) urlObj.searchParams.set(k, val); });
      } else {
        path = h.replace(/^\/+|\/+$/g, "");
      }
    }
    const note = (urlObj.searchParams.get("n") || urlObj.searchParams.get("note") || "").trim();
    const facing = (urlObj.searchParams.get("d") || urlObj.searchParams.get("dir") || "").trim().toUpperCase();
    const hub = (urlObj.searchParams.get("hub") || "").trim().toUpperCase();
    const plaqueFlag = urlObj.searchParams.get("p") === "1" || urlObj.searchParams.get("plaque") === "1";
    const accFlag = urlObj.searchParams.get("a") === "1" || urlObj.searchParams.get("accessible") === "1";
    const movFlag = urlObj.searchParams.get("m") === "1" || urlObj.searchParams.get("movable") === "1";
    const vRaw = (urlObj.searchParams.get("v") || urlObj.searchParams.get("sig") || "").trim();
    let keyId = "", sigB64 = "";
    if (vRaw && vRaw.includes(".")) {
      const dot = vRaw.indexOf(".");
      keyId = sanitizeKeyId(vRaw.slice(0, dot));
      sigB64 = vRaw.slice(dot + 1).trim();
    }
    return { urlObj, path: path.toUpperCase(), note, facing, hub, plaqueFlag, accFlag, movFlag, keyId, sigB64, hasSigParam: Boolean(vRaw) };
  }

  function buildCanonicalPayload(rawUrl, keyIdOverride) {
    const c = parsePlaqueComponents(rawUrl);
    if (!c || !c.path) return null;
    const kid = sanitizeKeyId(keyIdOverride || c.keyId);
    const normNote = c.note.replace(/\s+/g, " ").trim().toUpperCase();
    const flags = (c.plaqueFlag ? "P" : "") + (c.accFlag ? "A" : "") + (c.movFlag ? "M" : "");
    // Bind ?p=1/?a=1/?m=1 flags whenever present while staying 100% backward-compatible with CP1 plaques without flags
    return "CP1|" + kid + "|" + c.path + "|" + normNote + "|" + c.facing + "|" + c.hub + (flags ? ("|" + flags) : "");
  }

  // ---- Local + Remote Dynamic Trusted Venues & Signing Keys Store ----
  function getRemoteTrustCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(REMOTE_TRUST_KEY) || "null");
      if (!raw || typeof raw !== "object") return { venues: [], revokedKeyIds: [], fetchedAt: 0, updatedAt: null };
      return {
        venues: Array.isArray(raw.venues) ? raw.venues : [],
        revokedKeyIds: Array.isArray(raw.revokedKeyIds) ? raw.revokedKeyIds.map(sanitizeKeyIdStrict).filter(Boolean) : [],
        fetchedAt: Number(raw.fetchedAt || 0),
        updatedAt: raw.updatedAt || null
      };
    } catch (e) {
      return { venues: [], revokedKeyIds: [], fetchedAt: 0, updatedAt: null };
    }
  }

  function applyRemoteTrustPayload(payload) {
    if (!payload || typeof payload !== "object") return { ok: false, count: 0, revokedCount: 0 };
    const cleanVenues = [];
    const seen = new Set();
    if (Array.isArray(payload.venues)) {
      payload.venues.forEach(v => {
        if (!v || !v.keyId || !v.x || !v.y) return;
        const kid = sanitizeKeyIdStrict(v.keyId);
        if (!kid || seen.has(kid)) return;
        seen.add(kid);
        // Never retain private key material ('d') in remote trust cache
        cleanVenues.push({
          keyId: kid,
          venueName: String(v.venueName || kid).trim().slice(0, 64),
          kty: "EC",
          crv: "P-256",
          x: String(v.x),
          y: String(v.y),
          strictGeofence: Boolean(v.strictGeofence),
          bounds: (v.bounds && isFinite(v.bounds.lat) && isFinite(v.bounds.lon))
            ? { lat: Number(v.bounds.lat), lon: Number(v.bounds.lon), radiusM: Math.max(25, Math.min(5000, Number(v.bounds.radiusM) || 200)) }
            : null,
          packId: v.packId || null,
          remote: true
        });
      });
    }
    const revokedSet = new Set();
    if (Array.isArray(payload.revokedKeyIds)) {
      payload.revokedKeyIds.forEach(k => { const kid = sanitizeKeyIdStrict(k); if (kid) revokedSet.add(kid); });
    }
    const record = {
      venues: cleanVenues,
      revokedKeyIds: Array.from(revokedSet),
      updatedAt: payload.updatedAt || null,
      fetchedAt: Date.now()
    };
    try { localStorage.setItem(REMOTE_TRUST_KEY, JSON.stringify(record)); } catch (e) {}
    _remoteSyncedThisSession = true;
    return { ok: true, count: cleanVenues.length, revokedCount: record.revokedKeyIds.length };
  }

  function getRevokedKeyIds() {
    return getRemoteTrustCache().revokedKeyIds;
  }

  async function syncRemoteTrustList(opts) {
    const o = opts || {};
    const cache = getRemoteTrustCache();
    const isFresh = Boolean(cache.fetchedAt && (Date.now() - cache.fetchedAt) < REMOTE_TRUST_TTL_MS);
    if (!o.force && isFresh) {
      return { ok: true, cached: true, count: cache.venues.length, revokedCount: cache.revokedKeyIds.length };
    }
    if (typeof fetch !== "function") {
      return { ok: false, offline: true, count: cache.venues.length, revokedCount: cache.revokedKeyIds.length };
    }
    const url = o.url || (typeof location !== "undefined" && /^https?:$/i.test(location.protocol || "") ? "/v1/trust-list.json" : "");
    if (!url) {
      return { ok: false, offline: true, count: cache.venues.length, revokedCount: cache.revokedKeyIds.length };
    }
    if (_remoteSyncPromise && !o.force) return _remoteSyncPromise;
    _remoteSyncPromise = (async () => {
      try {
        const r = await fetch(url, { headers: { Accept: "application/json" } });
        if (!r.ok) return { ok: false, status: r.status, count: cache.venues.length, revokedCount: cache.revokedKeyIds.length };
        const data = await r.json();
        return applyRemoteTrustPayload(data);
      } catch (e) {
        return { ok: false, offline: true, count: cache.venues.length, revokedCount: cache.revokedKeyIds.length };
      } finally {
        _remoteSyncPromise = null;
      }
    })();
    return _remoteSyncPromise;
  }

  function getCustomVenues() {
    try {
      const raw = JSON.parse(localStorage.getItem(TRUSTED_VENUES_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }

  function getTrustedVenues(opts) {
    const includeRevoked = Boolean(opts && opts.includeRevoked);
    const remote = getRemoteTrustCache();
    const revSet = new Set(remote.revokedKeyIds || []);
    const custom = getCustomVenues();
    const byId = new Map();
    BUILTIN_VENUES.forEach(v => byId.set(v.keyId, Object.assign({ source: "builtin" }, v)));
    (remote.venues || []).forEach(v => { if (v && v.keyId) byId.set(sanitizeKeyId(v.keyId), Object.assign({ source: "remote" }, v)); });
    custom.forEach(v => { if (v && v.keyId) byId.set(sanitizeKeyId(v.keyId), Object.assign({ source: "local" }, v)); });
    const list = Array.from(byId.values());
    return includeRevoked ? list : list.filter(v => !revSet.has(sanitizeKeyId(v.keyId)));
  }

  function saveTrustedVenue(entry) {
    if (!entry || !entry.keyId || !entry.x || !entry.y) throw new Error("Invalid venue public key entry.");
    const kid = sanitizeKeyId(entry.keyId);
    const clean = {
      keyId: kid,
      venueName: String(entry.venueName || kid).trim().slice(0, 60),
      kty: "EC",
      crv: "P-256",
      x: String(entry.x),
      y: String(entry.y),
      strictGeofence: Boolean(entry.strictGeofence),
      bounds: (entry.bounds && isFinite(entry.bounds.lat) && isFinite(entry.bounds.lon))
        ? { lat: Number(entry.bounds.lat), lon: Number(entry.bounds.lon), radiusM: Math.max(25, Math.min(5000, Number(entry.bounds.radiusM) || 200)) }
        : null,
      addedAt: Date.now()
    };
    const list = getCustomVenues().filter(v => sanitizeKeyId(v.keyId) !== kid);
    list.unshift(clean);
    try { localStorage.setItem(TRUSTED_VENUES_KEY, JSON.stringify(list)); } catch (e) {}
    return clean;
  }

  function removeTrustedVenue(keyId) {
    const kid = sanitizeKeyId(keyId);
    const list = getCustomVenues().filter(v => sanitizeKeyId(v.keyId) !== kid);
    try { localStorage.setItem(TRUSTED_VENUES_KEY, JSON.stringify(list)); } catch (e) {}
    const sk = getSigningKeys().filter(k => sanitizeKeyId(k.keyId) !== kid);
    try { localStorage.setItem(SIGNING_KEYS_KEY, JSON.stringify(sk)); } catch (e) {}
  }

  function getSigningKeys() {
    try {
      const raw = JSON.parse(localStorage.getItem(SIGNING_KEYS_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }

  function saveSigningKey(entry) {
    const kid = sanitizeKeyId(entry.keyId);
    const list = getSigningKeys().filter(k => sanitizeKeyId(k.keyId) !== kid);
    list.unshift(Object.assign({}, entry, { keyId: kid }));
    try { localStorage.setItem(SIGNING_KEYS_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function exportSigningKeysBackup() {
    const signingKeys = getSigningKeys();
    const customVenues = getCustomVenues();
    return {
      schema: "indoorstep-ecdsa-key-backup/1.0",
      algorithm: "ECDSA-P256-SHA256",
      exportedAt: new Date().toISOString(),
      warning: "SENSITIVE: Contains private ECDSA P-256 signing keys. Store offline in your organization password vault.",
      signingKeys,
      trustedVenues: customVenues
    };
  }

  function importSigningKeysBackup(rawJson) {
    const obj = (typeof rawJson === "string") ? JSON.parse(rawJson) : rawJson;
    if (!obj || typeof obj !== "object") throw new Error("Invalid key backup JSON.");
    let importedPriv = 0, importedPub = 0;
    const privs = Array.isArray(obj.signingKeys) ? obj.signingKeys : (obj.d && obj.x && obj.y ? [obj] : []);
    const pubs = Array.isArray(obj.trustedVenues) ? obj.trustedVenues : [];
    privs.forEach(k => {
      if (k && k.keyId && k.x && k.y && k.d) {
        saveSigningKey({
          keyId: sanitizeKeyId(k.keyId),
          venueName: String(k.venueName || k.keyId).trim().slice(0, 60),
          kty: "EC", crv: "P-256", x: String(k.x), y: String(k.y), d: String(k.d),
          createdAt: k.createdAt || Date.now()
        });
        saveTrustedVenue({ keyId: k.keyId, venueName: k.venueName || k.keyId, x: k.x, y: k.y, strictGeofence: Boolean(k.strictGeofence), bounds: k.bounds || null });
        importedPriv++;
      }
    });
    pubs.forEach(v => {
      if (v && v.keyId && v.x && v.y) {
        saveTrustedVenue(v);
        importedPub++;
      }
    });
    if (!importedPriv && !importedPub) throw new Error("No valid ECDSA P-256 keys found in backup.");
    return { ok: true, imported: importedPriv || importedPub, importedPriv, importedPub, total: getSigningKeys().length };
  }

  async function generateVenueKeypair(opts) {
    if (!hasSubtle()) throw new Error("Web Crypto API requires HTTPS or localhost.");
    const o = opts || {};
    const keyId = sanitizeKeyId(o.keyId || ("V" + Math.random().toString(36).slice(2, 5)));
    const venueName = String(o.venueName || "My Verified Venue").trim().slice(0, 60);
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);
    const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const pubRecord = saveTrustedVenue({
      keyId,
      venueName,
      x: pubJwk.x,
      y: pubJwk.y,
      strictGeofence: Boolean(o.strictGeofence),
      bounds: o.bounds || null
    });
    const privRecord = {
      keyId,
      venueName,
      kty: "EC",
      crv: "P-256",
      x: privJwk.x,
      y: privJwk.y,
      d: privJwk.d,
      createdAt: Date.now()
    };
    saveSigningKey(privRecord);
    return { publicRecord: pubRecord, privateRecord: privRecord };
  }

  async function signPlaqueUrl(rawUrl, privRecord) {
    if (!hasSubtle()) throw new Error("Web Crypto API requires HTTPS or localhost.");
    if (!privRecord || !privRecord.d || !privRecord.x || !privRecord.y) {
      throw new Error("Missing venue private signing key.");
    }
    const kid = sanitizeKeyId(privRecord.keyId);
    const comps = parsePlaqueComponents(rawUrl);
    if (!comps || !comps.path) throw new Error("Invalid IndoorStep URL to sign.");
    // Strip any old v/sig param before signing
    comps.urlObj.searchParams.delete("v");
    comps.urlObj.searchParams.delete("sig");
    const cleanBaseUrl = comps.urlObj.toString();
    const payload = buildCanonicalPayload(cleanBaseUrl, kid);
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: privRecord.x, y: privRecord.y, d: privRecord.d, key_ops: ["sign"], ext: true },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
    const sigBuf = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(payload)
    );
    const sigB64 = toB64Url(new Uint8Array(sigBuf));
    const sep = cleanBaseUrl.includes("?") ? "&" : "?";
    return {
      signedUrl: cleanBaseUrl + sep + "v=" + kid + "." + sigB64,
      keyId: kid,
      sig: sigB64,
      payload: payload
    };
  }

  async function verifyPlaqueUrl(rawUrl, scannedCoords) {
    const comps = parsePlaqueComponents(rawUrl);
    if (!comps || !comps.path) return { status: "unsigned" };

    if (comps.hasSigParam) {
      if (!comps.keyId || !comps.sigB64 || comps.sigB64.length < 40) {
        return {
          status: "invalid",
          keyId: comps.keyId || "?",
          venueName: "",
          reason: "Malformed plaque signature. Possible tampered sticker!"
        };
      }
      // First check local/cached dynamic revocation list before trusting any key
      let revSet = new Set(getRevokedKeyIds());
      let allVenues = getTrustedVenues({ includeRevoked: true });
      let venue = allVenues.find(v => sanitizeKeyId(v.keyId) === comps.keyId);

      // Zero-redeploy dynamic hydration: if key is unknown OR remote cache hasn't refreshed this session, sync /v1/trust-list.json once
      if ((!venue || !_remoteSyncedThisSession) && typeof fetch === "function" && typeof location !== "undefined" && /^https?:$/i.test(location.protocol || "")) {
        await syncRemoteTrustList({ force: !venue });
        revSet = new Set(getRevokedKeyIds());
        allVenues = getTrustedVenues({ includeRevoked: true });
        venue = allVenues.find(v => sanitizeKeyId(v.keyId) === comps.keyId);
      }

      if (revSet.has(comps.keyId)) {
        return {
          status: "revoked",
          keyId: comps.keyId,
          venueName: (venue && venue.venueName) || "",
          reason: "Signing key " + comps.keyId + " has been revoked. Do not trust this sticker — check the permanent venue sign!"
        };
      }
      if (!venue) {
        return {
          status: "unknown_key",
          keyId: comps.keyId,
          venueName: "",
          reason: "Signed by venue key " + comps.keyId + " (not yet in trusted key list)."
        };
      }
      if (!hasSubtle()) {
        return {
          status: "unknown_key",
          keyId: comps.keyId,
          venueName: venue.venueName,
          reason: "Open over HTTPS/localhost to verify cryptographic plaque signature."
        };
      }
      try {
        const pubKey = await crypto.subtle.importKey(
          "jwk",
          { kty: "EC", crv: "P-256", x: venue.x, y: venue.y, key_ops: ["verify"], ext: true },
          { name: "ECDSA", namedCurve: "P-256" },
          false,
          ["verify"]
        );
        const payload = buildCanonicalPayload(rawUrl, comps.keyId);
        const sigBytes = fromB64Url(comps.sigB64);
        const valid = await crypto.subtle.verify(
          { name: "ECDSA", hash: "SHA-256" },
          pubKey,
          sigBytes,
          new TextEncoder().encode(payload)
        );
        if (valid) {
          return {
            status: "verified",
            keyId: comps.keyId,
            venueName: venue.venueName,
            hasNote: Boolean(comps.note),
            reason: "Cryptographically signed ECDSA P-256 plaque verified offline."
          };
        }
        return {
          status: "invalid",
          keyId: comps.keyId,
          venueName: venue.venueName,
          reason: "Signature mismatch for " + venue.venueName + " (" + comps.keyId + "). Coordinates, floor, bay, or note was altered!"
        };
      } catch (err) {
        return {
          status: "invalid",
          keyId: comps.keyId,
          venueName: venue.venueName,
          reason: "Signature verification failed. Do not trust this sticker."
        };
      }
    }

    const venues = getTrustedVenues();
    // Unsigned QR — check if scanned location falls inside a strict signed-plaque venue geofence!
    if (scannedCoords && isFinite(scannedCoords.lat) && isFinite(scannedCoords.lon)) {
      for (const v of venues) {
        if (!v.strictGeofence || !v.bounds || !isFinite(v.bounds.lat) || !isFinite(v.bounds.lon)) continue;
        const dist = haversineM(scannedCoords.lat, scannedCoords.lon, v.bounds.lat, v.bounds.lon);
        if (dist <= (v.bounds.radiusM || 200)) {
          return {
            status: "unsigned_in_verified_venue",
            keyId: v.keyId,
            venueName: v.venueName,
            reason: "Unsigned sticker scanned inside " + v.venueName + " (which uses signed plaques). Check the physical sign!"
          };
        }
      }
    }

    return { status: "unsigned", hasNote: Boolean(comps.note) };
  }

  // ---- Layer 2: Non-IndoorStep Phishing URL Detector & Physical Jump Anomaly Guard ----
  function inspectPhishingUrl(rawText) {
    const s = String(rawText || "").trim();
    if (!/^https?:\/\//i.test(s)) return { isPhishingRisk: false };
    try {
      const u = new URL(s);
      const h = (u.hostname || "").toLowerCase();
      const allowed = (
        h === "indoorstep.org" || h === "www.indoorstep.org" || h === "go.indoorstep.org" || h === "app.indoorstep.org" || h === "map.indoorstep.org" || h === "api.indoorstep.org" ||
        h === "indoorstep.com" || h === "www.indoorstep.com" ||
        h === "indoorstep.app" || h === "www.indoorstep.app" ||
        h === "indoorsteps.org" || h === "www.indoorsteps.org" ||
        h === "istep.to" || h === "www.istep.to" ||
        h === "localhost" || h === "127.0.0.1" ||
        h === "maps.apple.com" || h === "openstreetmap.org" || h === "www.openstreetmap.org" || h === "osm.org" ||
        h === "maps.app.goo.gl" || h === "goo.gl" ||
        /^(?:(?:www|maps)\.)?google\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/i.test(h)
      );
      if (!allowed) {
        return {
          isPhishingRisk: true,
          host: h,
          message: "Blocked non-IndoorStep URL (" + h + "). Possible fake QR sticker! IndoorStep plaques always use indoorstep.org and never ask for payment or login."
        };
      }
    } catch (e) {}
    return { isPhishingRisk: false };
  }

  function formatDistLabel(meters) {
    if (typeof window !== "undefined" && typeof window.IndoorStepFmtDist === "function") {
      return window.IndoorStepFmtDist(meters, { precision: 1 });
    }
    return meters >= 1000 ? ((meters / 1000).toFixed(meters >= 10000 ? 0 : 1) + " km") : (Math.round(meters) + " m");
  }

  function checkScanAnomaly(scannedPt, context) {
    if (!scannedPt || !isFinite(scannedPt.lat) || !isFinite(scannedPt.lon)) return { alert: false };
    const ctx = context || {};
    const now = Date.now();
    const thresholdM = ctx.thresholdM || 500;

    // 1. Compare against recent physical GPS fix (<= 15 min old, accuracy <= 150 m)
    if (ctx.gpsFix && isFinite(ctx.gpsFix.lat) && isFinite(ctx.gpsFix.lon)) {
      const ageMs = now - (ctx.gpsFix.at || 0);
      const accM = ctx.gpsFix.accuracy || 50;
      if (ageMs <= 15 * 60 * 1000 && accM <= 150) {
        const d = haversineM(ctx.gpsFix.lat, ctx.gpsFix.lon, scannedPt.lat, scannedPt.lon);
        if (d > thresholdM + accM) {
          return {
            alert: true,
            severity: d > 2000 ? "danger" : "warn",
            distanceM: Math.round(d),
            vsLabel: "live GPS",
            message: "Tamper check: This QR points " + formatDistLabel(d) + " away from your GPS (" + scannedPt.code + "). Verify the code matches the permanent sign!"
          };
        }
      }
    }

    // 2. Compare against previous physical QR/NFC scan in this session (<= 5 min ago)
    if (ctx.lastPhysicalScan && isFinite(ctx.lastPhysicalScan.lat) && isFinite(ctx.lastPhysicalScan.lon)) {
      const ageMs = now - (ctx.lastPhysicalScan.at || 0);
      if (ageMs <= 5 * 60 * 1000) {
        const d = haversineM(ctx.lastPhysicalScan.lat, ctx.lastPhysicalScan.lon, scannedPt.lat, scannedPt.lon);
        if (d > thresholdM) {
          return {
            alert: true,
            severity: d > 2000 ? "danger" : "warn",
            distanceM: Math.round(d),
            vsLabel: "last plaque scan",
            message: "Location jump alert: This plaque is " + formatDistLabel(d) + " from the plaque you just scanned. Confirm the printed code matches your screen!"
          };
        }
      }
    }

    return { alert: false };
  }

  // ---- Layer 1: Anti-Tamper Physical Registration Frame for Canvas PNG Cards ----
  function drawTamperFrameOnCanvas(ctx, qrX, qrY, qrSz, opts) {
    const o = opts || {};
    const bw = Boolean(o.thermal);
    const accent = bw ? "#000000" : (o.verified ? "#169859" : "#C93B2B");
    const pad = 16;
    const x0 = qrX - pad, y0 = qrY - pad, w = qrSz + pad * 2, h = qrSz + pad * 2;
    const arm = 42;
    ctx.save();
    // Subtle dashed perimeter directly outside QR quiet zone (a pasted sticker cuts across this!)
    ctx.strokeStyle = bw ? "#000000" : "#CBD5E1";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 8]);
    ctx.strokeRect(x0, y0, w, h);
    ctx.setLineDash([]);
    // High-contrast L-bracket tamper registration marks at all 4 corners
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
    // Top-right
    ctx.moveTo(x0 + w - arm, y0); ctx.lineTo(x0 + w, y0); ctx.lineTo(x0 + w, y0 + arm);
    // Bottom-left
    ctx.moveTo(x0, y0 + h - arm); ctx.lineTo(x0, y0 + h); ctx.lineTo(x0 + arm, y0 + h);
    // Bottom-right
    ctx.moveTo(x0 + w - arm, y0 + h); ctx.lineTo(x0 + w, y0 + h); ctx.lineTo(x0 + w, y0 + h - arm);
    ctx.stroke();
    ctx.restore();
  }

  // ---- Layer 4: Hardware NFC NTAG213 Writer (Web NFC API + Graceful Fallback) ----
  async function writeNfcPlaque(url) {
    const cleanUrl = String(url || "").trim();
    if (!cleanUrl) return { ok: false, mode: "error", message: "No IndoorStep URL ready to write." };
    if (typeof window !== "undefined" && "NDEFReader" in window) {
      try {
        const ndef = new window.NDEFReader();
        await ndef.write({ records: [{ recordType: "url", data: cleanUrl }] });
        return {
          ok: true,
          mode: "web-nfc",
          message: "Wrote IndoorStep URL to NFC tag! Test scanning it, then permanently write-lock the NTAG213 chip in NFC Tools so stickers cannot spoof it."
        };
      } catch (err) {
        return {
          ok: false,
          mode: "web-nfc-error",
          message: "NFC write cancelled or failed (" + (err && err.message ? err.message : "check phone NFC") + ")."
        };
      }
    }
    return {
      ok: false,
      mode: "fallback",
      url: cleanUrl,
      message: "Web NFC writing requires Android Chrome over HTTPS. Copied exact NDEF URI payload. Write & permanently lock your NTAG213 chip with NFC Tools (iOS/Android)."
    };
  }

  const api = {
    VERSION: "1.0.0",
    PLAQUE_TRUST_LINE,
    PLAQUE_CHECK_LINE,
    DEMO_SIGNED_URL,
    DEMO_TAMPERED_URL,
    hasSubtle,
    parsePlaqueComponents,
    buildCanonicalPayload,
    getTrustedVenues,
    getRemoteTrustCache,
    applyRemoteTrustPayload,
    getRevokedKeyIds,
    syncRemoteTrustList,
    saveTrustedVenue,
    removeTrustedVenue,
    getSigningKeys,
    saveSigningKey,
    exportSigningKeysBackup,
    importSigningKeysBackup,
    generateVenueKeypair,
    signPlaqueUrl,
    verifyPlaqueUrl,
    inspectPhishingUrl,
    checkScanAnomaly,
    drawTamperFrameOnCanvas,
    writeNfcPlaque
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.IndoorStepTrust = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
