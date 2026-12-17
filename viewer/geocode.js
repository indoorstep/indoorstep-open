// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Hybrid Online OpenStreetMap + UK Postcodes Free-Text Search Helper (indoorstep.org)
 * Explicit-submit ONLY (never fires on keystrokes — 100% OSM Nominatim / Photon ToS compliant).
 *
 * Strategy:
 *   1. Always let IndoorStep.parseAny() resolve pins, GPS, Plus Codes, Geohash,
 *      MGRS, UTM, map URLs & 39,671–210,689 cities 100% offline first (<0.1 ms).
 *   2. On explicit Enter / Submit when offline lookup has no match and device is online:
 *      - Prefer same-origin /v1/geocode (24h server-cached UK Postcodes + OSM Nominatim/Photon
 *        or opt-in Google Geocoding API v4 when viewing Google Maps).
 *      - On static hosting / standalone HTML / local file://:
 *        (a) Pure UK postcodes (e.g. "OX1 3AZ", "OX13AZ", "OX1 3AZ Oxford") ->
 *            exact UK Ordnance Survey centroid via CORS-enabled Postcodes.io (free MIT).
 *        (b) Street addresses, house numbers, postcodes & landmarks ->
 *            CORS-enabled OpenStreetMap Nominatim (same engine as openstreetmap.org,
 *            politely paced >= 1.1 s) -> fallback to OSM Photon -> fallback to UK Postcodes.io.
 *   3. Enrich every result locally with IndoorStep.encode() for exact 3.33 m codes.
 */
(function (root) {
  "use strict";

  const SESSION_CACHE_MAX = 200;
  const sessionCache = new Map();
  let lastNominatimMs = 0;

  const UK_POSTCODE_RE = /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i;
  const UK_OUTCODE_RE = /^([A-Z]{1,2}\d[A-Z\d]?)$/i;
  const UK_PARTIAL_PC_RE = /^([A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]?)$/i;

  function extractUkPostcode(q) {
    const m = String(q || "").match(UK_POSTCODE_RE);
    if (!m) return null;
    const compact = m[1].toUpperCase().replace(/\s+/g, "");
    return compact.slice(0, -3) + " " + compact.slice(-3);
  }

  function extractUkOutcode(q) {
    const s = String(q || "").trim().replace(/\s+(?:uk|united kingdom|england|scotland|wales|gb)$/i, "").trim();
    const m = s.match(UK_OUTCODE_RE);
    return m ? m[1].toUpperCase() : null;
  }

  function extractUkPartialPostcode(q) {
    const s = String(q || "").trim();
    const m = s.match(UK_PARTIAL_PC_RE);
    return m ? m[1].toUpperCase().replace(/\s+/g, " ") : null;
  }

  function isPureUkPostcodeQuery(q) {
    const stripped = String(q || "").replace(UK_POSTCODE_RE, " ").replace(/[,;.\-]+/g, " ").trim();
    if (!stripped) return true;
    if (/\d/.test(stripped) || /\b(road|rd|street|st|lane|ln|avenue|ave|close|cl|drive|dr|way|court|ct|place|pl|park|square|sq|terrace|gardens|hill|view|row|walk|mews|crescent|rise|grove|flat|house|building|hospital|station|school)\b/i.test(stripped)) {
      return false;
    }
    return stripped.split(/\s+/).length <= 3;
  }

  function cacheGet(key) {
    if (!sessionCache.has(key)) return null;
    const hit = sessionCache.get(key);
    sessionCache.delete(key);
    sessionCache.set(key, hit);
    return hit;
  }

  function cacheSet(key, val) {
    if (sessionCache.size >= SESSION_CACHE_MAX) {
      sessionCache.delete(sessionCache.keys().next().value);
    }
    sessionCache.set(key, val);
  }

  function formatPhotonFeature(feat) {
    if (!feat || !feat.geometry || !Array.isArray(feat.geometry.coordinates)) return null;
    const lon = Number(feat.geometry.coordinates[0]);
    const lat = Number(feat.geometry.coordinates[1]);
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90) return null;
    const p = feat.properties || {};
    const streetLine = [p.housenumber, p.street].filter(Boolean).join(" ").trim();
    const name = p.name || streetLine || p.city || p.town || p.village || p.postcode || "Location";
    const detailParts = [];
    if (streetLine && streetLine !== name) detailParts.push(streetLine);
    const place = p.district || p.locality || p.city || p.town || p.village || p.county || "";
    if (place && place !== name) detailParts.push(place);
    if (p.state && p.state !== place && p.state !== name) detailParts.push(p.state);
    if (p.postcode && !detailParts.includes(p.postcode)) detailParts.push(p.postcode);
    if (p.country && p.country !== name) detailParts.push(p.country);
    return {
      name: String(name).slice(0, 120),
      detail: detailParts.join(", ").slice(0, 180),
      lat: lat,
      lon: lon,
      type: String(p.osm_value || p.type || "place")
    };
  }

  function getActiveApiLang() {
    let raw = "en";
    try {
      if (root.IndoorStepI18n && typeof root.IndoorStepI18n.getLang === "function") raw = root.IndoorStepI18n.getLang();
      else if (root.IndoorStepLang && typeof root.IndoorStepLang.getApiLang === "function") raw = root.IndoorStepLang.getApiLang();
    } catch (e) {}
    const low = String(raw || "en").toLowerCase().replace(/_/g, "-");
    if (!low || low.startsWith("en")) return "en";
    if (low.startsWith("zh")) return "zh";
    return low.split("-")[0] || "en";
  }

  function formatNominatimHit(item, lang) {
    if (!item) return null;
    const lat = Number(item.lat), lon = Number(item.lon);
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90) return null;
    const l = lang || "en";
    const nd = (item.namedetails && typeof item.namedetails === "object") ? item.namedetails : {};
    const prefName = (nd["name:" + l] && String(nd["name:" + l]).trim()) ||
      (l === "en" ? String(nd["name:en"] || nd.int_name || nd["name:latin"] || "").trim() : "");
    const disp = String(item.display_name || "");
    const parts = disp.split(",").map(s => s.trim()).filter(Boolean);
    const addr = item.address || {};
    const houseStreet = [addr.house_number, addr.road || addr.pedestrian || addr.footway].filter(Boolean).join(" ").trim();
    const name = prefName || (item.name && String(item.name).trim()) || houseStreet || parts[0] || "Location";
    const detail = parts.filter(s => s !== name && s !== item.name && s !== addr.house_number).slice(0, 5).join(", ");
    return {
      name: name.slice(0, 120),
      detail: detail.slice(0, 180),
      lat: lat,
      lon: lon,
      type: String(item.type || item.class || "place")
    };
  }

  function formatPostcodesIoHit(r) {
    if (!r || !isFinite(r.latitude) || !isFinite(r.longitude)) return null;
    const flat = v => Array.isArray(v) ? v.slice(0, 2).join(" / ") : v;
    const detail = [flat(r.admin_ward), flat(r.admin_district), flat(r.admin_county || r.region), flat(r.country)]
      .filter((v, i, arr) => v && arr.indexOf(v) === i)
      .join(", ");
    return {
      name: String(r.postcode || r.outcode || "UK Postcode").slice(0, 120),
      detail: detail.slice(0, 180),
      lat: Number(r.latitude),
      lon: Number(r.longitude),
      type: "postcode"
    };
  }

  function enrichAndDedup(items, limit) {
    const CP = root.IndoorStep;
    const out = [];
    for (const raw of (items || [])) {
      if (!raw || !isFinite(raw.lat) || !isFinite(raw.lon)) continue;
      const dup = out.some(x =>
        Math.abs(x.lat - raw.lat) < 0.00014 && Math.abs(x.lon - raw.lon) < 0.00014 &&
        x.name.toLowerCase() === String(raw.name || "").toLowerCase()
      );
      if (dup) continue;
      let code = raw.code || "", local = raw.local || "", anchor = raw.anchor || "";
      if (CP && typeof CP.encode === "function") {
        try {
          const enc = CP.encode(raw.lat, raw.lon);
          code = enc.code;
          local = enc.local;
          anchor = enc.anchor ? enc.anchor.name : "";
        } catch (e) {}
      }
      out.push({
        name: String(raw.name || "Place"),
        detail: String(raw.detail || ""),
        lat: Number(raw.lat),
        lon: Number(raw.lon),
        code: code,
        local: local,
        anchor: anchor,
        type: String(raw.type || "place")
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 6500) : null;
    try {
      const resp = await fetch(url, {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!resp.ok) return { ok: false, status: resp.status };
      const data = await resp.json();
      return { ok: true, status: resp.status, data: data };
    } catch (e) {
      return { ok: false, status: 0, error: e && e.message ? e.message : "Network error" };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function lookupUkPostcodeDirect(ukPc) {
    const pcRes = await fetchJsonWithTimeout(
      "https://api.postcodes.io/postcodes/" + encodeURIComponent(ukPc),
      5000
    );
    if (pcRes.ok && pcRes.data && pcRes.data.status === 200 && pcRes.data.result) {
      const hit = formatPostcodesIoHit(pcRes.data.result);
      if (hit) {
        return {
          ok: true,
          source: "uk-postcodes-os",
          attribution: "UK Postcodes via Postcodes.io (OS OpenData / ONS, OGL v3.0)",
          results: enrichAndDedup([hit], 1),
          error: ""
        };
      }
    }
    // Fallback for terminated / historic UK postcodes
    const termRes = await fetchJsonWithTimeout(
      "https://api.postcodes.io/terminated_postcodes/" + encodeURIComponent(ukPc),
      4500
    );
    if (termRes.ok && termRes.data && termRes.data.status === 200 && termRes.data.result) {
      const hit = formatPostcodesIoHit(termRes.data.result);
      if (hit) {
        hit.detail = (hit.detail ? (hit.detail + " · ") : "") + "Historic UK Postcode";
        return {
          ok: true,
          source: "uk-postcodes-os",
          attribution: "UK Postcodes via Postcodes.io (OS OpenData / ONS, OGL v3.0)",
          results: enrichAndDedup([hit], 1),
          error: ""
        };
      }
    }
    return null;
  }

  async function lookupUkOutcodeOrPartialDirect(q, limit) {
    const outcode = extractUkOutcode(q);
    if (outcode) {
      const res = await fetchJsonWithTimeout("https://api.postcodes.io/outcodes/" + encodeURIComponent(outcode), 4500);
      if (res.ok && res.data && res.data.status === 200 && res.data.result) {
        const hit = formatPostcodesIoHit(res.data.result);
        if (hit) {
          return {
            ok: true,
            source: "uk-postcodes-os",
            attribution: "UK Postcodes via Postcodes.io (OS OpenData / ONS, OGL v3.0)",
            results: enrichAndDedup([hit], 1),
            error: ""
          };
        }
      }
    }
    const partial = extractUkPartialPostcode(q);
    if (partial) {
      const res = await fetchJsonWithTimeout("https://api.postcodes.io/postcodes?q=" + encodeURIComponent(partial) + "&limit=" + (limit || 5), 4500);
      if (res.ok && res.data && res.data.status === 200 && Array.isArray(res.data.result) && res.data.result.length) {
        const hits = res.data.result.map(formatPostcodesIoHit).filter(Boolean);
        if (hits.length) {
          return {
            ok: true,
            source: "uk-postcodes-os",
            attribution: "UK Postcodes via Postcodes.io (OS OpenData / ONS, OGL v3.0)",
            results: enrichAndDedup(hits, limit || 5),
            error: ""
          };
        }
      }
    }
    return null;
  }

  async function searchOnline(query, opts) {
    const q = String(query || "").trim();
    const o = opts || {};
    const limit = Math.max(1, Math.min(8, Math.floor(Number(o.limit) || 5)));
    if (q.length < 2) return { ok: false, error: "Enter at least 2 characters to search." };
    if (q.length > 160) return { ok: false, error: "Search query is too long (max 160 chars)." };

    const provider = o.provider === "google" ? "google" : "osm";
    const lang = o.lang ? String(o.lang).trim().toLowerCase().split("-")[0] : getActiveApiLang();
    const ukPc = extractUkPostcode(q);
    const hasBias = !ukPc && isFinite(o.lat) && isFinite(o.lon);
    const cacheKey = provider + "|" + q.toLowerCase() + "|" + (hasBias ? (Number(o.lat).toFixed(1) + "," + Number(o.lon).toFixed(1)) : "global") + "|" + limit + "|lang:" + lang;
    const cached = cacheGet(cacheKey);
    if (cached) return Object.assign({}, cached, { cached: true });

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return {
        ok: false,
        offline: true,
        error: "You are offline — street & postcode search requires internet. IndoorStep Codes, GPS, Plus Codes & 39,671 cities still work 100% offline."
      };
    }

    const qsBias = hasBias ? ("&lat=" + Number(o.lat).toFixed(4) + "&lon=" + Number(o.lon).toFixed(4)) : "";
    const qsProv = provider === "google" ? "&provider=google" : "";
    const qsLang = "&lang=" + encodeURIComponent(lang);

    // 1. Prefer same-origin /v1/geocode proxy (24h server cache + UK Postcodes + OSM Nominatim/Photon or opt-in Google Geocoding v4)
    const canUseApi = typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:");
    if (canUseApi && !o.directOnly) {
      const apiRes = await fetchJsonWithTimeout(
        "/v1/geocode?q=" + encodeURIComponent(q) + "&limit=" + limit + qsBias + qsProv + qsLang,
        7000
      );
      if (apiRes.ok && apiRes.data && apiRes.data.ok) {
        const results = enrichAndDedup(apiRes.data.results, limit);
        const out = {
          ok: results.length > 0,
          source: apiRes.data.source || "osm-server",
          attribution: apiRes.data.attribution || "OpenStreetMap contributors (ODbL)",
          results: results,
          error: results.length ? "" : ("No place found for \"" + q + "\".")
        };
        if (results.length) cacheSet(cacheKey, out);
        return out;
      }
      if (apiRes.status === 429) {
        return { ok: false, error: "Search rate limit reached — please wait a few seconds and try again." };
      }
    }

    // 2. Direct mode (static hosting / standalone HTML / local file://):
    // 2a. Pure UK postcode, outward district (SW1A / W2 / OX1), or partial UK postcode -> OS OpenData via Postcodes.io
    if (ukPc && isPureUkPostcodeQuery(q)) {
      const pcHit = await lookupUkPostcodeDirect(ukPc);
      if (pcHit && pcHit.results.length) {
        cacheSet(cacheKey, pcHit);
        return pcHit;
      }
    } else if (!ukPc && (extractUkOutcode(q) || extractUkPartialPostcode(q))) {
      const outHit = await lookupUkOutcodeOrPartialDirect(q, limit);
      if (outHit && outHit.results.length) {
        cacheSet(cacheKey, outHit);
        return outHit;
      }
    }

    // 2b. Primary OpenStreetMap Nominatim (same engine as openstreetmap.org, CORS-enabled, politely paced >= 1.1 s)
    const now = Date.now();
    if (now - lastNominatimMs >= 1100) {
      lastNominatimMs = now;
      const nomRes = await fetchJsonWithTimeout(
        "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&accept-language=" + encodeURIComponent(lang) + "&limit=" + limit + "&q=" + encodeURIComponent(q),
        6500
      );
      if (nomRes.ok && Array.isArray(nomRes.data) && nomRes.data.length) {
        const results = enrichAndDedup(nomRes.data.map(it => formatNominatimHit(it, lang)).filter(Boolean), limit);
        if (results.length) {
          const out = {
            ok: true,
            source: "osm-nominatim",
            attribution: "OpenStreetMap contributors (ODbL)",
            results: results,
            error: ""
          };
          cacheSet(cacheKey, out);
          return out;
        }
      }
    }

    // 2c. Fallback to CORS-enabled OSM Photon
    const pLang = (lang === "en" || lang === "fr" || lang === "de") ? lang : "default";
    const phRes = await fetchJsonWithTimeout(
      "https://photon.komoot.io/api/?q=" + encodeURIComponent(q) + "&lang=" + encodeURIComponent(pLang) + "&limit=" + Math.min(8, limit + 2) + qsBias,
      6500
    );
    if (phRes.ok && phRes.data && Array.isArray(phRes.data.features) && phRes.data.features.length) {
      const results = enrichAndDedup(phRes.data.features.map(formatPhotonFeature).filter(Boolean), limit);
      if (results.length) {
        const out = {
          ok: true,
          source: "osm-photon",
          attribution: "OpenStreetMap contributors (ODbL)",
          results: results,
          error: ""
        };
        cacheSet(cacheKey, out);
        return out;
      }
    }

    // 2d. Final fallback for UK street+postcode queries if OSM lacks the house/street: land on exact UK postcode centroid
    if (ukPc) {
      const pcHit = await lookupUkPostcodeDirect(ukPc);
      if (pcHit && pcHit.results.length) {
        cacheSet(cacheKey, pcHit);
        return pcHit;
      }
    }

    return {
      ok: false,
      error: "No matching address or postcode found on OpenStreetMap. Check spelling or drop a pin directly on the map."
    };
  }

  function formatMatchLabel(item) {
    if (!item) return "";
    return item.detail ? (item.name + " — " + item.detail) : item.name;
  }

  root.IndoorStepGeocode = {
    searchOnline: searchOnline,
    formatMatchLabel: formatMatchLabel,
    extractUkPostcode: extractUkPostcode
  };
})(typeof window !== "undefined" ? window : globalThis);
