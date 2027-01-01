// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Area & Building Directory Packs (indoorstep-area-pack/1.0)
 * - Strict 3-tier access isolation: public | courier | staff (strips restricted spots/edges on export)
 * - Zero-server AES-256-GCM encryption (URL-fragment #k= key OR PBKDF2-SHA256 passphrase)
 * - 1-tap self-contained #pack= / #epack= links (deflate-raw + base64url)
 * - Client-hosted ?pack=https://... URL validator, guarded fetcher & local offline storage
 * Works in modern browsers (UMD -> window.IndoorStepPacks) and Node 20+ (CommonJS).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.IndoorStepPacks = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SCHEMA_PACK = "indoorstep-area-pack/1.0";
  const SCHEMA_ENC = "indoorstep-area-pack-enc/1.0";
  const isSupportedPackSchema = (s) => !s || s === SCHEMA_PACK || /-area-pack\/1\.0$/i.test(String(s));
  const isSupportedEncSchema = (s) => s === SCHEMA_ENC || /-area-pack-enc\/1\.0$/i.test(String(s));
  const STORAGE_KEY = "indoorstep_imported_packs_v1";
  const MAX_PACK_BYTES = 8000000;
  const MAX_PACK_SPOTS = 10000;
  const MAX_PACK_GRAPHS = 20;
  const MAX_STORED_PACKS = 24;
  const GRAPH_HEAL_REV = 36;
  const PBKDF2_ITERATIONS = 120000;
  const VALID_TIERS = new Set(["public", "courier", "staff"]);
  const VALID_CATS = new Set([
    "entrance", "lift", "stairs", "escalator", "ramp", "parking", "dock", "skybridge",
    "taxi", "cab_pickup", "dropoff", "auto_stand", "bike_taxi", "transit", "gate", "lounge", "prayer", "service",
    "ward", "room", "office", "lecture", "lab", "library", "study", "pharmacy",
    "first_aid", "medical", "security", "fire_exit", "emergency_exit", "refuge",
    "cafe", "dining", "food", "shop", "anchor", "cinema", "toilet", "accessible_toilet", "aed", "exit", "hub",
    "landmark", "zone", "other"
  ]);
  const VALID_SECTORS = new Set([
    "hospital", "university", "airport", "mall", "campus", "office", "transit", "parking",
    "hotel", "museum", "stadium", "apartment", "logistics", "industrial", "events", "rural", "personal_arrival"
  ]);

  function ensureLandmarkOverviewFloor(pack) {
    if (!pack || !Array.isArray(pack.spots) || !pack.spots.length) return pack;
    if (Array.isArray(pack.indoorFloors) && pack.indoorFloors.length > 0) return pack;
    const validSpots = pack.spots.filter(s => s && isFinite(Number(s.lat)) && isFinite(Number(s.lon)));
    if (!validSpots.length) return pack;
    const lmRooms = validSpots.map((s, idx) => {
      const fl = String(s.floor || "U0").toUpperCase();
      const baseName = String(s.label || ("Landmark " + (idx + 1))).trim();
      const dispName = (fl && fl !== "U0" && !baseName.toUpperCase().includes(fl))
        ? (baseName + " (" + fl + ")")
        : baseName;
      return {
        id: String(s.id || ("lm-" + (idx + 1))),
        name: dispName,
        category: s.category || "landmark",
        code: s.code || "",
        floor: fl || "U0",
        centroid: [Number(s.lon), Number(s.lat)],
        polygon: [],
        height: 0,
        geometrySource: "point",
        note: s.note || undefined,
        recommendedParking: s.recommendedParking ? true : undefined,
        role: s.role || undefined,
        parkingType: s.parkingType || undefined,
        inRoute: s.inRoute === false ? false : undefined
      };
    });
    pack.indoorFloors = [{
      floor: "U0",
      label: "Ground",
      shortLabel: "G",
      order: 0,
      building: pack.name || "Arrival Area",
      isLandmarkOverview: true,
      rooms: lmRooms
    }];
    return pack;
  }

  function sanitizeCurbside(raw, cat) {
    const isCurbCat = /^(?:cab_pickup|dropoff|auto_stand|bike_taxi|taxi)$/.test(String(cat || ""));
    if (!raw || typeof raw !== "object") {
      if (!isCurbCat) return undefined;
      return {
        pickupAllowed: cat !== "dropoff",
        dropoffOnly: cat === "dropoff",
        covered: false,
        modes: cat === "auto_stand" ? ["auto"] : (cat === "bike_taxi" ? ["bike"] : (cat === "dropoff" ? ["valet", "dropoff"] : ["cab"]))
      };
    }
    const allowedModes = new Set(["cab", "auto", "bike", "valet", "dropoff", "shuttle", "taxi"]);
    const modes = Array.isArray(raw.modes)
      ? raw.modes.map(m => String(m || "").toLowerCase().trim()).filter(m => allowedModes.has(m)).slice(0, 6)
      : [];
    const out = {
      covered: Boolean(raw.covered),
      pickupAllowed: raw.pickupAllowed !== undefined ? Boolean(raw.pickupAllowed) : (cat !== "dropoff" && !raw.dropoffOnly),
      dropoffOnly: Boolean(raw.dropoffOnly || cat === "dropoff")
    };
    if (modes.length) out.modes = modes;
    if (raw.gateName) out.gateName = String(raw.gateName).trim().slice(0, 48);
    if (raw.landmarkHint) out.landmarkHint = String(raw.landmarkHint).trim().slice(0, 96);
    if (raw.peakWaitNote) out.peakWaitNote = String(raw.peakWaitNote).trim().slice(0, 96);
    if (isFinite(Number(raw.roadLat)) && isFinite(Number(raw.roadLon))) {
      const rLat = Number(raw.roadLat), rLon = Number(raw.roadLon);
      if (rLat >= -90 && rLat <= 90 && rLon >= -180 && rLon <= 180) {
        out.roadLat = Number(rLat.toFixed(6));
        out.roadLon = Number(rLon.toFixed(6));
      }
    }
    return out;
  }

  function sanitizeOutages(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const cleanIdArr = (arr) => Array.isArray(arr)
      ? Array.from(new Set(arr.map(x => String(x || "").replace(/[<>]/g, "").trim().slice(0, 120)).filter(Boolean))).slice(0, 120)
      : [];
    const lifts = cleanIdArr(raw.lifts);
    const escalators = cleanIdArr(raw.escalators);
    const stairs = cleanIdArr(raw.stairs);
    const corridors = cleanIdArr(raw.corridors);
    const closedRooms = cleanIdArr(raw.closedRooms);
    const rawEm = String(raw.emergencyMode || "none").trim().toLowerCase();
    const emergencyMode = /^(?:fire_evacuation|hazard|lockdown)$/.test(rawEm) ? rawEm : "none";
    const out = { lifts, escalators, stairs, corridors, closedRooms };
    if (emergencyMode !== "none") {
      out.emergencyMode = emergencyMode;
      out.disableAllLifts = Boolean(raw.disableAllLifts || emergencyMode === "fire_evacuation");
    } else if (raw.disableAllLifts === true) {
      out.disableAllLifts = true;
    }
    if (raw.emergencyMessage) out.emergencyMessage = String(raw.emergencyMessage).replace(/[<>]/g, "").trim().slice(0, 280);
    if (raw.note) out.note = String(raw.note).replace(/[<>]/g, "").trim().slice(0, 280);
    if (raw.noteI18n && typeof raw.noteI18n === "object" && !Array.isArray(raw.noteI18n)) {
      const ni = {};
      for (const [lang, txt] of Object.entries(raw.noteI18n).slice(0, 24)) {
        const cl = String(lang || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 10);
        const ct = String(txt || "").replace(/[<>]/g, "").trim().slice(0, 280);
        if (cl && ct) ni[cl] = ct;
      }
      if (Object.keys(ni).length) out.noteI18n = ni;
    }
    if (raw.updatedAt) out.updatedAt = String(raw.updatedAt).slice(0, 40);
    if (raw.updatedBy) out.updatedBy = String(raw.updatedBy).replace(/[<>]/g, "").trim().slice(0, 80);
    if (raw.expiresAt) out.expiresAt = String(raw.expiresAt).slice(0, 40);
    if (raw.itemExpiries && typeof raw.itemExpiries === "object") {
      const ie = {};
      for (const [k, v] of Object.entries(raw.itemExpiries).slice(0, 160)) {
        const ck = String(k || "").replace(/[<>]/g, "").trim().slice(0, 120);
        const cv = String(v || "").trim().slice(0, 40);
        if (ck && cv) ie[ck] = cv;
      }
      if (Object.keys(ie).length) out.itemExpiries = ie;
    }
    if (Array.isArray(raw.schedules) && raw.schedules.length) {
      const scheds = [];
      for (const sc of raw.schedules.slice(0, 60)) {
        if (!sc || typeof sc !== "object") continue;
        const targetId = String(sc.targetId || sc.target || "").replace(/[<>]/g, "").trim().slice(0, 120);
        if (!targetId) continue;
        const row = {
          id: String(sc.id || ("sch_" + (scheds.length + 1))).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48),
          kind: /^(?:door|lift|escalator|stairs|corridor|room|closedRoom|connector)$/.test(String(sc.kind || "")) ? String(sc.kind) : "room",
          targetId,
          targetLabel: (sc.targetLabel || sc.label) ? String(sc.targetLabel || sc.label).replace(/[<>]/g, "").trim().slice(0, 90) : undefined,
          closedFrom: /^\d{1,2}:\d{2}$/.test(String(sc.closedFrom || sc.startHHMM || "")) ? String(sc.closedFrom || sc.startHHMM) : undefined,
          closedUntil: /^\d{1,2}:\d{2}$/.test(String(sc.closedUntil || sc.endHHMM || "")) ? String(sc.closedUntil || sc.endHHMM) : undefined,
          days: Array.isArray(sc.days) ? sc.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6).slice(0, 7) : undefined,
          note: sc.note ? String(sc.note).replace(/[<>]/g, "").trim().slice(0, 180) : undefined,
          startsAt: sc.startsAt ? String(sc.startsAt).slice(0, 40) : undefined,
          endsAt: sc.endsAt ? String(sc.endsAt).slice(0, 40) : undefined,
          tzOffsetMin: isFinite(Number(sc.tzOffsetMin)) ? Math.max(-720, Math.min(840, Math.round(Number(sc.tzOffsetMin)))) : undefined,
          enabled: sc.enabled !== false
        };
        scheds.push(row);
      }
      if (scheds.length) out.schedules = scheds;
    }
    const hasAny = lifts.length || escalators.length || stairs.length || corridors.length || closedRooms.length || out.note || out.emergencyMode || out.emergencyMessage || out.disableAllLifts || out.expiresAt || (out.schedules && out.schedules.length);
    return hasAny ? out : undefined;
  }

  function sanitizeBranding(raw, CP) {
    if (!raw || typeof raw !== "object") return undefined;
    const hexOk = (c) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(c || "").trim()) ? String(c).trim() : undefined;
    const safeUrl = (u) => {
      const s = String(u || "").trim();
      if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{16,65536}$/i.test(s)) return s;
      return /^https?:\/\/[^\s<>"]{4,320}$/i.test(s) ? s : (/^\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=-]{2,200}$/.test(s) ? s : undefined);
    };
    const out = {};
    if (raw.displayName) out.displayName = cleanText(raw.displayName, 80, CP);
    if (hexOk(raw.primaryColor)) out.primaryColor = hexOk(raw.primaryColor);
    if (hexOk(raw.accentColor)) out.accentColor = hexOk(raw.accentColor);
    if (safeUrl(raw.logoUrl)) out.logoUrl = safeUrl(raw.logoUrl);
    if (raw.venueTitle) out.venueTitle = cleanText(raw.venueTitle, 64, CP);
    if (raw.subtitle) out.subtitle = cleanText(raw.subtitle, 96, CP);
    if (raw.footerText) out.footerText = cleanText(raw.footerText, 120, CP);
    if (raw.defaultKioskAnchorCode) out.defaultKioskAnchorCode = String(raw.defaultKioskAnchorCode).replace(/[<>]/g, "").trim().slice(0, 80);
    const rawIdle = raw.kioskIdleSec != null ? raw.kioskIdleSec : raw.kioskIdleResetSec;
    if (isFinite(Number(rawIdle)) && Number(rawIdle) >= 15) {
      out.kioskIdleSec = Math.max(15, Math.min(3600, Math.round(Number(rawIdle))));
    }
    if (raw.hideUnofficialBadge === true) out.hideUnofficialBadge = true;
    if (raw.preferWellLitAfterHour !== undefined && raw.preferWellLitAfterHour !== null && raw.preferWellLitAfterHour !== "" && isFinite(Number(raw.preferWellLitAfterHour))) {
      out.preferWellLitAfterHour = Math.max(0, Math.min(23, Math.round(Number(raw.preferWellLitAfterHour))));
    }
    return Object.keys(out).length ? out : undefined;
  }

  function sanitizeSpotExtras(s, row, CP) {
    if (!s || !row) return;
    if (s.roomCode) {
      const rc = cleanText(s.roomCode, 32, CP);
      if (rc) row.roomCode = rc;
    }
    if (s.unit) {
      const un = cleanText(s.unit, 24, CP);
      if (un) row.unit = un;
    }
    if (s.subCategory) {
      const sc = cleanText(s.subCategory, 48, CP);
      if (sc) row.subCategory = sc;
    }
    if (Array.isArray(s.aliases) && s.aliases.length) {
      const als = Array.from(new Set(s.aliases.map(a => cleanText(a, 48, CP)).filter(Boolean))).slice(0, 12);
      if (als.length) row.aliases = als;
    }
    if (s.zone) {
      const zn = cleanText(s.zone, 48, CP);
      if (zn) row.zone = zn;
    }
    if (s.zoneColor && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(s.zoneColor).trim())) {
      row.zoneColor = String(s.zoneColor).trim();
    }
    if (s.wing) {
      const wg = cleanText(s.wing, 48, CP);
      if (wg) row.wing = wg;
    }
    if (s.note) {
      const nt = cleanText(s.note, 160, CP);
      if (nt) row.note = nt;
    }
    const rawHours = s.openingHours || s.opening_hours;
    if (rawHours) {
      const oh = cleanText(rawHours, 96, CP);
      if (oh) row.openingHours = oh;
    }
    if (s.phone) {
      const ph = String(s.phone).replace(/[^0-9+\-()., extEXT/]/g, "").replace(/\s+/g, " ").trim().slice(0, 32);
      if (ph && /\d{4,}/.test(ph)) row.phone = ph;
    }
    if (s.website) {
      try {
        const rawW = String(s.website).trim();
        const withScheme = /^https?:\/\//i.test(rawW) ? rawW : (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(rawW) ? ("https://" + rawW) : "");
        if (withScheme) {
          const u = new URL(withScheme);
          if (u.protocol === "http:" || u.protocol === "https:") row.website = u.href.slice(0, 200);
        }
      } catch (_e) {}
    }
    if (s.photoUrl) {
      try {
        const rawP = String(s.photoUrl).trim();
        if (rawP.length <= 300) {
          const u = new URL(rawP);
          if (u.protocol === "https:") row.photoUrl = u.href.slice(0, 300);
        }
      } catch (_e) {}
    }
    if (s.photoCaption) {
      const pc = cleanText(s.photoCaption, 80, CP);
      if (pc) row.photoCaption = pc;
    }
    if (s.eventUntil && isFinite(Date.parse(s.eventUntil))) {
      row.eventUntil = String(s.eventUntil).slice(0, 32);
    }
    if (s.blocked === true) row.blocked = true;
    if (s.emergencyOnly === true) row.emergencyOnly = true;
    if (s.alarmed === true) row.alarmed = true;
    if (s.portalDirection && /^(?:entry_only|exit_only|both)$/i.test(String(s.portalDirection))) {
      row.portalDirection = String(s.portalDirection).toLowerCase();
    }
  }

  function normalizeAccessTier(raw) {
    const t = String(raw || "public").trim().toLowerCase();
    if (t === "staff" || t === "restricted" || t === "private" || t === "internal" || t === "security" || t === "admin" || t === "clinical" || t === "hazard" || t === "emergency" || t === "back_of_house") return "staff";
    if (t === "courier" || t === "partner" || t === "delivery" || t === "service" || t === "loading") return "courier";
    return "public";
  }

  function tierLabel(tier) {
    const t = normalizeAccessTier(tier);
    if (t === "staff") return "Staff Only";
    if (t === "courier") return "Courier / Partner";
    return "Public";
  }

  function isTierAllowed(itemTier, allowedTiers) {
    const t = normalizeAccessTier(itemTier);
    if (!allowedTiers) return t === "public";
    if (allowedTiers instanceof Set) return allowedTiers.has(t);
    if (Array.isArray(allowedTiers)) return allowedTiers.includes(t);
    return t === "public";
  }

  function allowedTiersForExport(exportTier, includePublic) {
    const t = normalizeAccessTier(exportTier);
    const incPub = includePublic !== false;
    if (t === "public") return new Set(["public"]);
    if (t === "courier") return incPub ? new Set(["public", "courier"]) : new Set(["courier"]);
    return incPub ? new Set(["public", "courier", "staff"]) : new Set(["staff"]);
  }

  function cleanText(raw, maxLen, CP) {
    const s = String(raw || "").replace(/[\u0000-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069<>]/g, " ").replace(/\s+/g, " ").trim();
    if (!s) return "";
    const clipped = s.slice(0, maxLen || 64);
    if (CP && typeof CP.sanitizeNote === "function") {
      // Allow up to maxLen (validateNote caps at 40, so check phishing patterns cleanly)
      const check = CP.validateNote ? CP.validateNote(clipped.slice(0, 40)) : { ok: true, text: clipped };
      if (!check.ok) {
        // Strip URL/domain/email/phone tokens rather than leaking phishing text
        return clipped
          .replace(/https?:\/\/\S+/gi, "")
          .replace(/\bwww\.\S+/gi, "")
          .replace(/\S+@\S+/g, "")
          .replace(/(?:\+?\d[\d\s\-()]{5,}\d)/g, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, maxLen || 64);
      }
    }
    return clipped;
  }

  function sanitizeAccessibility(rawAcc, category, accessTier) {
    const catLow = String(category || "").toLowerCase();
    const rawKind = String((rawAcc && rawAcc.kind) || "").toLowerCase();
    const isEsc = catLow === "escalator" || rawKind === "escalator";
    const isStair = !isEsc && (catLow === "stairs" || rawKind === "stairs");
    if (isEsc || isStair) {
      const pubFlag = accessTier === "staff" ? false : (rawAcc ? rawAcc.publicAccess !== false : true);
      return {
        stepFree: false,
        kind: isEsc ? "escalator" : "stairs",
        publicAccess: pubFlag,
        autoDoor: false,
        status: (rawAcc && ["operational", "out_of_service", "restricted"].includes(String(rawAcc.status || "")))
          ? String(rawAcc.status) : (pubFlag ? "operational" : "restricted")
      };
    }
    if (!rawAcc || typeof rawAcc !== "object") {
      if (accessTier === "staff") {
        return { stepFree: "unknown", kind: catLow === "lift" ? "staff_lift" : "restricted", publicAccess: false, status: "restricted" };
      }
      return undefined;
    }
    const pubFlag = accessTier === "staff" ? false : (rawAcc.publicAccess !== false);
    const out = {
      stepFree: rawAcc.stepFree === true ? true : (rawAcc.stepFree === false ? false : "unknown"),
      kind: String(rawAcc.kind || (catLow === "lift" ? "passenger_lift" : (catLow === "ramp" ? "ramp" : "level_door"))).replace(/[^a-z0-9_-]/gi, "").slice(0, 28) || "level_door",
      publicAccess: pubFlag,
      ...(typeof rawAcc.autoDoor === "boolean" ? { autoDoor: rawAcc.autoDoor } : {}),
      status: ["operational", "out_of_service", "restricted"].includes(String(rawAcc.status || "")) ? String(rawAcc.status) : (pubFlag ? "operational" : "restricted")
    };
    if (isFinite(Number(rawAcc.maxSlopePct))) out.maxSlopePct = Number(Number(rawAcc.maxSlopePct).toFixed(1));
    return out;
  }

  function filterGraphForTiers(graph, allowedSet) {
    if (!graph || typeof graph !== "object" || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return null;
    const gTier = normalizeAccessTier(graph.accessTier || "public");
    if (!allowedSet.has(gTier)) return null;
    const keptNodes = [];
    const keptIds = new Set();
    for (const n of graph.nodes) {
      if (!n || !n.id || !n.code) continue;
      const nTier = normalizeAccessTier(n.accessTier || (n.accessibility && n.accessibility.publicAccess === false ? "staff" : "public"));
      if (!allowedSet.has(nTier)) continue;
      keptIds.add(String(n.id));
      keptNodes.push(Object.assign({}, n, { accessTier: nTier }));
    }
    const keptEdges = [];
    for (const e of graph.edges) {
      if (!e || !keptIds.has(String(e.from)) || !keptIds.has(String(e.to))) continue;
      const eTier = normalizeAccessTier(e.accessTier || (e.publicAccess === false ? "staff" : "public"));
      if (!allowedSet.has(eTier)) continue;
      keptEdges.push(Object.assign({}, e, { accessTier: eTier }));
    }
    if (!keptNodes.length) return null;
    return Object.assign({}, graph, {
      accessTier: gTier,
      nodes: keptNodes,
      edges: keptEdges
    });
  }

  function filterSpotsAndGraphsForTier(spots, graphs, exportTier, opts) {
    const o = opts || {};
    const allowed = allowedTiersForExport(exportTier, o.includePublic);
    const outSpots = [];
    for (const s of (Array.isArray(spots) ? spots : [])) {
      if (!s || !s.code) continue;
      const st = normalizeAccessTier(s.accessTier || (s.accessibility && s.accessibility.publicAccess === false ? "staff" : "public"));
      if (!allowed.has(st)) continue;
      outSpots.push(Object.assign({}, s, { accessTier: st }));
    }
    const outGraphs = [];
    for (const g of (Array.isArray(graphs) ? graphs : [])) {
      const fg = filterGraphForTiers(g, allowed);
      if (fg) outGraphs.push(fg);
    }
    return { spots: outSpots, venueGraphs: outGraphs, allowedTiers: Array.from(allowed) };
  }

  function parseFloorOrder(fl) {
    const s = String(fl || "U0").trim().toUpperCase();
    const m = s.match(/^([UD])(\d+(?:\.\d+)?)$/);
    if (!m) return 0;
    const v = parseFloat(m[2]);
    return m[1] === "D" ? -v : v;
  }

  function shortFloorLabel(fl) {
    const s = String(fl || "U0").trim().toUpperCase();
    if (s === "U0") return "G";
    const m = s.match(/^([UD])(\d+(?:\.\d+)?)$/);
    if (!m) return s.slice(0, 4);
    return m[1] === "D" ? ("B" + m[2]) : m[2];
  }

  function isSafeOverlayUrl(url) {
    const s = String(url || "").trim();
    if (!s || s.length > 500000) return false;
    if (/^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(s)) return true;
    try {
      const u = new URL(s);
      return u.protocol === "https:";
    } catch (e) { return false; }
  }

  function sanitizeIndoorFloors(rawFloors, allowedSet, CP, fallbackBuilding) {
    if (!Array.isArray(rawFloors) || !rawFloors.length) return [];
    const tierSet = allowedSet instanceof Set
      ? allowedSet
      : (Array.isArray(allowedSet)
        ? new Set(allowedSet.map(normalizeAccessTier))
        : (typeof allowedSet === "string" && allowedSet.trim()
          ? new Set(allowedTiersForExport(allowedSet, allowedSet !== "public"))
          : null));
    const out = [];
    let totalRooms = 0;
    const VALID_ROOM_CATS = new Set([
      "shell", "corridor", "skybridge", "entrance", "exit", "lift", "stairs", "escalator", "ramp",
      "taxi", "cab_pickup", "dropoff", "auto_stand", "bike_taxi", "transit", "gate", "lounge", "prayer", "service",
      "ward", "room", "office", "lecture", "library", "study", "pharmacy",
      "first_aid", "medical", "security", "fire_exit", "emergency_exit", "refuge",
      "cafe", "dining", "shop", "anchor", "cinema", "lab", "parking", "dock",
      "toilet", "accessible_toilet", "aed", "staff", "other"
    ]);
    for (const fl of rawFloors.slice(0, 32)) {
      if (!fl || typeof fl !== "object") continue;
      const fCode = String(fl.floor || "U0").trim().toUpperCase().replace(/[^A-Z0-9.]/g, "").slice(0, 8) || "U0";
      const rooms = [];
      for (const r of (Array.isArray(fl.rooms) ? fl.rooms : [])) {
        if (totalRooms >= 4000) break;
        if (!r || !Array.isArray(r.polygon) || r.polygon.length < 3) continue;
        const rTier = normalizeAccessTier(r.accessTier || "public");
        if (tierSet && !tierSet.has(rTier)) continue;
        const poly = [];
        let validPoly = true;
        for (const pt of r.polygon.slice(0, 120)) {
          if (!Array.isArray(pt) || pt.length < 2 || !isFinite(Number(pt[0])) || !isFinite(Number(pt[1]))) {
            validPoly = false; break;
          }
          const lon = Number(Number(pt[0]).toFixed(6));
          const lat = Number(Number(pt[1]).toFixed(6));
          if (lat < -90 || lat > 90 || lon < -180 || lon > 180) { validPoly = false; break; }
          poly.push([lon, lat]);
        }
        if (!validPoly || poly.length < 3) continue;
        const first = poly[0], last = poly[poly.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) poly.push([first[0], first[1]]);
        let cleanCode = "";
        if (r.code && CP && typeof CP.decode === "function") {
          try {
            const v = CP.validate ? CP.validate(r.code) : { valid: true };
            if (!v || v.valid) {
              const d = CP.decode(r.code);
              cleanCode = d.canonicalCode || d.code;
            }
          } catch (e) {}
        }
        const cat = VALID_ROOM_CATS.has(String(r.category || "").toLowerCase()) ? String(r.category).toLowerCase() : "room";
        const defaultH = cat === "shell" ? 0.15 : (cat === "corridor" ? 0.25 : (cat === "skybridge" ? 0.45 : (cat === "lift" ? 3.8 : 3.2)));
        const ringPts = poly.length > 1 ? poly.slice(0, -1) : poly;
        let sLon = 0, sLat = 0;
        for (const p of ringPts) { sLon += p[0]; sLat += p[1]; }
        const centroid = (Array.isArray(r.centroid) && r.centroid.length >= 2 && isFinite(Number(r.centroid[0])) && isFinite(Number(r.centroid[1])))
          ? [Number(Number(r.centroid[0]).toFixed(6)), Number(Number(r.centroid[1]).toFixed(6))]
          : [Number((sLon / ringPts.length).toFixed(6)), Number((sLat / ringPts.length).toFixed(6))];
        const rmSubCat = r.subCategory ? cleanText(r.subCategory, 48, CP) : "";
        const rmAliases = Array.isArray(r.aliases) && r.aliases.length
          ? Array.from(new Set(r.aliases.map(a => cleanText(a, 48, CP)).filter(Boolean))).slice(0, 12)
          : [];
        const rmNote = r.note ? cleanText(r.note, 180, CP) : "";
        const rmZone = r.zone ? cleanText(r.zone, 56, CP) : "";
        const rmZoneColor = (r.zoneColor && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(r.zoneColor).trim())) ? String(r.zoneColor).trim() : "";
        const rmCode = r.roomCode ? cleanText(r.roomCode, 32, CP) : "";
        let rmPhotoUrl = "";
        if (r.photoUrl) {
          try {
            const rawRp = String(r.photoUrl).trim();
            if (rawRp.length <= 300) {
              const uRp = new URL(rawRp);
              if (uRp.protocol === "https:") rmPhotoUrl = uRp.href.slice(0, 300);
            }
          } catch (_e) {}
        }
        const rmPhotoCaption = r.photoCaption ? cleanText(r.photoCaption, 80, CP) : "";
        rooms.push({
          id: String(r.id || ("rm_" + fCode + "_" + rooms.length)).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40),
          name: cleanText(r.name || "", 48, CP),
          wing: cleanText(r.wing || "", 40, CP) || undefined,
          category: cat,
          ...(rmSubCat ? { subCategory: rmSubCat } : {}),
          ...(rmAliases.length ? { aliases: rmAliases } : {}),
          ...(rmNote ? { note: rmNote } : {}),
          ...(rmZone ? { zone: rmZone } : {}),
          ...(rmZoneColor ? { zoneColor: rmZoneColor } : {}),
          ...(rmCode ? { roomCode: rmCode } : {}),
          ...(rmPhotoUrl ? { photoUrl: rmPhotoUrl } : {}),
          ...(rmPhotoCaption ? { photoCaption: rmPhotoCaption } : {}),
          geometrySource: (r.geometrySource === "point" || r.geometrySource === "polygon" || r.geometrySource === "vectorized_floorplan" || r.geometrySource === "interactive_map_json") ? r.geometrySource : undefined,
          accessTier: (r.publicAccess === false || (r.accessibility && r.accessibility.publicAccess === false) || cat === "staff") ? "staff" : rTier,
          ...(r.publicAccess === false || (r.accessibility && r.accessibility.publicAccess === false) ? { publicAccess: false } : {}),
          ...(r.blocked === true ? { blocked: true } : {}),
          ...(r.emergencyOnly === true || cat === "fire_exit" || cat === "emergency_exit" ? { emergencyOnly: true } : {}),
          ...(r.alarmed === true || cat === "fire_exit" || cat === "emergency_exit" ? { alarmed: true } : {}),
          ...(r.portalDirection && /^(?:both|entry_only|exit_only)$/.test(String(r.portalDirection)) ? { portalDirection: String(r.portalDirection) } : ((cat === "fire_exit" || cat === "emergency_exit") ? { portalDirection: "exit_only" } : {})),
          code: cleanCode || undefined,
          stepFree: (cat === "stairs" || cat === "escalator") ? false : (r.stepFree === true ? true : (r.stepFree === false ? false : undefined)),
          height: isFinite(Number(r.height)) ? Math.max(0.05, Math.min(20, Number(r.height))) : defaultH,
          centroid,
          polygon: poly
        });
        totalRooms++;
      }
      let imageOverlay = undefined;
      if (fl.imageOverlay && typeof fl.imageOverlay === "object" && isSafeOverlayUrl(fl.imageOverlay.url) && Array.isArray(fl.imageOverlay.coordinates) && fl.imageOverlay.coordinates.length === 4) {
        const coords = fl.imageOverlay.coordinates.map(pt => (Array.isArray(pt) && isFinite(Number(pt[0])) && isFinite(Number(pt[1]))) ? [Number(Number(pt[0]).toFixed(6)), Number(Number(pt[1]).toFixed(6))] : null);
        if (coords.every(Boolean)) {
          imageOverlay = {
            url: String(fl.imageOverlay.url).trim(),
            coordinates: coords,
            opacity: isFinite(Number(fl.imageOverlay.opacity)) ? Math.max(0.1, Math.min(1, Number(fl.imageOverlay.opacity))) : 0.92
          };
        }
      }
      const isLazyStub = Boolean(fl.lazy);
      if (!rooms.length && !imageOverlay && !isLazyStub) continue;
      out.push({
        floor: fCode,
        label: cleanText(fl.label || ("Floor " + fCode), 56, CP) || ("Floor " + fCode),
        shortLabel: cleanText(fl.shortLabel || shortFloorLabel(fCode), 6, CP) || shortFloorLabel(fCode),
        order: isFinite(Number(fl.order)) ? Number(fl.order) : parseFloorOrder(fCode),
        building: cleanText(fl.building || fallbackBuilding || "", 48, CP) || undefined,
        imageOverlay,
        lazy: isLazyStub ? true : undefined,
        roomCount: isLazyStub && isFinite(Number(fl.roomCount)) ? Number(fl.roomCount) : undefined,
        rooms
      });
    }
    return out.sort((a, b) => b.order - a.order);
  }

  function buildAreaPack(opts, CP) {
    if (!CP || typeof CP.decode !== "function") throw new Error("IndoorStep SDK required to build an Area Pack.");
    const o = opts || {};
    const exportTier = normalizeAccessTier(o.accessTier || "public");
    const allowedSet = allowedTiersForExport(exportTier, o.includePublic !== false);
    const filtered = filterSpotsAndGraphsForTier(o.spots || [], o.venueGraphs || [], exportTier, {
      includePublic: o.includePublic !== false
    });
    const cleanSpots = [];
    const seenCodes = new Set();
    for (const s of filtered.spots) {
      if (cleanSpots.length >= MAX_PACK_SPOTS) break;
      try {
        const v = CP.validate ? CP.validate(s.code) : { valid: true };
        if (v && !v.valid) continue;
        const dec = CP.decode(s.code);
        const canon = dec.canonicalCode || dec.code;
        if (seenCodes.has(canon)) continue;
        seenCodes.add(canon);
        const cat = VALID_CATS.has(String(s.category || "").toLowerCase()) ? String(s.category).toLowerCase() : "other";
        const sTier = normalizeAccessTier(s.accessTier);
        const row = {
          code: canon,
          label: cleanText(s.label || dec.spot || canon, 48, CP) || dec.spot || canon,
          building: cleanText(s.building || o.defaultBuilding || dec.anchor.name, 48, CP) || dec.anchor.name,
          category: cat,
          accessTier: sTier,
          fixedPlaque: s.fixedPlaque !== false
        };
        const acc = sanitizeAccessibility(s.accessibility, cat, sTier);
        if (acc) row.accessibility = acc;
        const curb = sanitizeCurbside(s.curbside, cat);
        if (curb) row.curbside = curb;
        if (s.portalDirection && /^(?:both|entry_only|exit_only)$/.test(String(s.portalDirection))) row.portalDirection = String(s.portalDirection);
        if (s.parkingDeck) row.parkingDeck = true;
        if (isFinite(Number(s.parkingTotalLevels)) && Number(s.parkingTotalLevels) >= 2) row.parkingTotalLevels = Math.round(Number(s.parkingTotalLevels));
        if (s.foodStyle && /^(?:food_court|fast_food|sit_down|cafe)$/.test(String(s.foodStyle))) row.foodStyle = String(s.foodStyle);
        sanitizeSpotExtras(s, row, CP);
        cleanSpots.push(row);
      } catch (e) {}
    }
    const packName = cleanText(o.name || o.defaultBuilding || "IndoorStep Area Pack", 64, CP) || "IndoorStep Area Pack";
    const slug = (String(o.id || packName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || "pack") + "-" + exportTier;
    const cleanFloors = sanitizeIndoorFloors(o.indoorFloors, allowedSet, CP, o.defaultBuilding || packName);
    const sector = VALID_SECTORS.has(String(o.sector || "").toLowerCase()) ? String(o.sector).toLowerCase() : undefined;
    const isAi = Boolean(o.aiGenerated);
    const trustStatus = o.trustStatus === "official" ? "official" : (isAi || o.trustStatus === "unofficial" ? "unofficial" : undefined);
    const outPack = {
      schema: SCHEMA_PACK,
      id: slug,
      name: packName,
      sector,
      accessTier: exportTier,
      trustStatus,
      aiGenerated: isAi || undefined,
      aiGeneratedAt: o.aiGeneratedAt ? String(o.aiGeneratedAt).slice(0, 40) : undefined,
      aiProvenance: sanitizeAiProvenance(o.aiProvenance),
      geoRev: isFinite(o.geoRev) ? Number(o.geoRev) : undefined,
      issuer: cleanText(o.issuer || "", 48, CP) || undefined,
      createdAt: new Date().toISOString(),
      spots: cleanSpots,
      venueGraphs: filtered.venueGraphs.slice(0, MAX_PACK_GRAPHS)
    };
    const cleanOutages = sanitizeOutages(o.outages);
    if (cleanOutages) outPack.outages = cleanOutages;
    const cleanBranding = sanitizeBranding(o.branding, CP);
    if (cleanBranding) outPack.branding = cleanBranding;
    if (o.openingHours) outPack.openingHours = cleanText(o.openingHours, 80, CP) || undefined;
    if (cleanFloors.length) outPack.indoorFloors = cleanFloors;
    return outPack;
  }

  function sanitizeAiProvenance(raw) {
    if (!raw || typeof raw !== "object") return undefined;
    const safeUrl = (u) => {
      const s = String(u || "").trim();
      return /^https?:\/\/[^\s<>"]{4,320}$/i.test(s) ? s : (/^\/v1\/ai\/sources\/aigen_[a-z0-9_]+$/i.test(s) ? s : undefined);
    };
    const out = {};
    if (raw.method) out.method = String(raw.method).slice(0, 48);
    if (raw.model) out.model = String(raw.model).slice(0, 80);
    if (raw.generatedAt) out.generatedAt = String(raw.generatedAt).slice(0, 40);
    if (raw.sourceId) out.sourceId = String(raw.sourceId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    if (safeUrl(raw.sourceUrl)) out.sourceUrl = safeUrl(raw.sourceUrl);
    if (isFinite(Number(raw.sourceRetentionDays))) out.sourceRetentionDays = Math.max(1, Math.min(90, Math.round(Number(raw.sourceRetentionDays))));
    if (raw.sourceExpiresAt) out.sourceExpiresAt = String(raw.sourceExpiresAt).slice(0, 40);
    if (safeUrl(raw.officialWebsite)) out.officialWebsite = safeUrl(raw.officialWebsite);
    if (raw.floorplanFound !== undefined) out.floorplanFound = Boolean(raw.floorplanFound);
    if (raw.floorplanParsedByVision !== undefined) out.floorplanParsedByVision = Boolean(raw.floorplanParsedByVision);
    if (Array.isArray(raw.floorplanUrls)) out.floorplanUrls = raw.floorplanUrls.map(safeUrl).filter(Boolean).slice(0, 6);
    if (Array.isArray(raw.mapPageUrls)) out.mapPageUrls = raw.mapPageUrls.map(safeUrl).filter(Boolean).slice(0, 6);
    if (Array.isArray(raw.layoutSources)) {
      out.layoutSources = raw.layoutSources.map(s => {
        if (!s || typeof s !== "object") return null;
        const u = safeUrl(s.url);
        if (!u) return null;
        return {
          title: String(s.title || "Layout Source").replace(/[<>]/g, "").slice(0, 72),
          url: u,
          kind: String(s.kind || "source").replace(/[^a-z0-9_-]/gi, "").slice(0, 24),
          verified: s.verified !== false,
          note: s.note ? String(s.note).replace(/[<>]/g, "").slice(0, 110) : undefined
        };
      }).filter(Boolean).slice(0, 10);
    }
    if (raw.evidenceGrade && /^[ABCDF]$/.test(String(raw.evidenceGrade).toUpperCase())) out.evidenceGrade = String(raw.evidenceGrade).toUpperCase();
    if (isFinite(Number(raw.confidenceScore))) out.confidenceScore = Math.max(0, Math.min(100, Math.round(Number(raw.confidenceScore))));
    if (/^(?:standard|multi_agent_auto|multi_agent_forced)$/.test(String(raw.deepVerificationMode || ""))) out.deepVerificationMode = String(raw.deepVerificationMode);
    if (raw.unverifiedDraftOnly === true) out.unverifiedDraftOnly = true;
    if (raw.researchSummary) out.researchSummary = String(raw.researchSummary).replace(/[<>]/g, "").slice(0, 240);
    if (Array.isArray(raw.diffCorrectionsApplied)) out.diffCorrectionsApplied = raw.diffCorrectionsApplied.map(s => String(s || "").replace(/[<>]/g, "").slice(0, 140)).filter(Boolean).slice(0, 12);
    if (safeUrl(raw.satelliteTileUrl)) out.satelliteTileUrl = safeUrl(raw.satelliteTileUrl);
    if (raw.satelliteSnapped !== undefined) out.satelliteSnapped = Boolean(raw.satelliteSnapped);
    if (isFinite(Number(raw.footprintBearingDeg))) out.footprintBearingDeg = Number(raw.footprintBearingDeg);
    if (isFinite(Number(raw.osmElementCount))) out.osmElementCount = Math.max(0, Math.round(Number(raw.osmElementCount)));
    if (isFinite(Number(raw.osmMatchPct))) out.osmMatchPct = Math.max(0, Math.min(100, Math.round(Number(raw.osmMatchPct))));
    if (isFinite(Number(raw.clampedOutliers))) out.clampedOutliers = Math.max(0, Math.round(Number(raw.clampedOutliers)));
    if (raw.matchSummary) out.matchSummary = String(raw.matchSummary).replace(/[<>]/g, "").slice(0, 220);
    if (Array.isArray(raw.locationConflicts)) out.locationConflicts = raw.locationConflicts.map(s => String(s || "").replace(/[<>]/g, "").slice(0, 140)).filter(Boolean).slice(0, 6);
    if (raw.vectorizedFloorplan && typeof raw.vectorizedFloorplan === "object") {
      const vf = raw.vectorizedFloorplan;
      out.vectorizedFloorplan = {
        sheets: Math.max(0, Math.min(24, Math.round(Number(vf.sheets) || 0))),
        corridors: Math.max(0, Math.min(500, Math.round(Number(vf.corridors) || 0))),
        units: Math.max(0, Math.min(2000, Math.round(Number(vf.units) || 0))),
        skeletonNodes: Math.max(0, Math.min(4000, Math.round(Number(vf.skeletonNodes) || 0))),
        skeletonEdges: Math.max(0, Math.min(8000, Math.round(Number(vf.skeletonEdges) || 0)))
      };
    }
    return Object.keys(out).length ? out : undefined;
  }

  function sanitizeImportedPack(rawObj, CP, meta) {
    if (!CP || typeof CP.decode !== "function") return { ok: false, error: "IndoorStep engine not loaded." };
    if (!rawObj || typeof rawObj !== "object") return { ok: false, error: "Invalid pack JSON." };
    if (rawObj.schema && !isSupportedPackSchema(rawObj.schema)) {
      return { ok: false, error: "Unsupported pack schema: " + String(rawObj.schema).slice(0, 40) };
    }
    const rawSpots = Array.isArray(rawObj.spots) ? rawObj.spots
      : (Array.isArray(rawObj.official) ? rawObj.official.concat(Array.isArray(rawObj.unreviewed) ? rawObj.unreviewed : []) : null);
    if (!rawSpots || !rawSpots.length) return { ok: false, error: "Pack contains no spots." };
    if (rawSpots.length > MAX_PACK_SPOTS) return { ok: false, error: "Pack exceeds max " + MAX_PACK_SPOTS + " spots." };

    const m = meta || {};
    const packTier = normalizeAccessTier(rawObj.accessTier || "public");
    const packName = cleanText(rawObj.name || m.fallbackName || "Imported Area Pack", 64, CP) || "Imported Area Pack";
    const packId = String(rawObj.id || (packName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || ("pack-" + Date.now().toString(36))));
    const sourceHost = m.sourceHost ? String(m.sourceHost).slice(0, 80) : "";
    const sourceUrl = m.sourceUrl ? String(m.sourceUrl).slice(0, 512) : "";
    const issuer = cleanText(rawObj.issuer || sourceHost || "", 48, CP);

    if (typeof globalThis !== "undefined" && globalThis.IndoorStepCities && typeof CP.loadCityPack === "function") {
      try {
        const st = typeof CP.stats === "function" ? CP.stats() : null;
        if (!st || (st.totalAnchors || st.metros || 0) < 500) CP.loadCityPack(globalThis.IndoorStepCities);
      } catch (e) {}
    }

    const spots = [];
    const seen = new Set();
    let skipped = 0;
    let firstErr = "";
    let sumLat = 0, sumLon = 0;
    for (const s of rawSpots) {
      if (!s || !s.code) { skipped++; continue; }
      try {
        const v = CP.validate ? CP.validate(s.code) : { valid: true };
        if (v && !v.valid) { if (!firstErr) firstErr = v.reason || ("Invalid code " + s.code); skipped++; continue; }
        const dec = CP.decode(s.code);
        const canon = dec.canonicalCode || dec.code;
        if (seen.has(canon)) continue;
        seen.add(canon);
        const cat = VALID_CATS.has(String(s.category || "").toLowerCase()) ? String(s.category).toLowerCase() : "other";
        const sTier = (s.publicAccess === false || (s.accessibility && s.accessibility.publicAccess === false) || cat === "staff")
          ? "staff"
          : normalizeAccessTier(s.accessTier || packTier);
        const acc = sanitizeAccessibility(s.accessibility, cat, sTier);
        if (s.publicAccess === false) acc.publicAccess = false;
        const curb = sanitizeCurbside(s.curbside, cat);
        const lat = Number(dec.lat.toFixed(6));
        const lon = Number(dec.lon.toFixed(6));
        sumLat += lat; sumLon += lon;
        const spotLblClean = cleanText(s.label || dec.spot || canon, 48, CP) || dec.spot || canon;
        let spotCatClean = cat;
        let spotParkingDeck = Boolean(s.parkingDeck);
        if ((spotParkingDeck || spotCatClean === "parking") && /\b(?:lifts?|elevators?|escalators?|stairs?|staircase|pay\s*(?:station|machine|point|on\s*foot)|toilets?|restrooms?|wc)\b/i.test(spotLblClean)) {
          spotParkingDeck = false;
          if (spotCatClean === "parking") {
            const lbLow = spotLblClean.toLowerCase();
            spotCatClean = /\b(lift|elevator)\b/.test(lbLow) ? "lift"
              : (/\bescalator\b/.test(lbLow) ? "escalator"
                : (/\bstairs?\b/.test(lbLow) ? "stairs"
                  : (/\b(toilet|restroom|wc)\b/.test(lbLow) ? "toilet" : "service")));
          }
        }
        const spotRow = {
          id: "pk_" + packId + "_" + spots.length,
          code: canon,
          canonicalCode: canon,
          urlCode: dec.urlCode || canon,
          anchorId: dec.anchor ? dec.anchor.id : "",
          anchorName: dec.anchor ? dec.anchor.name : "",
          lat,
          lon,
          floor: dec.floor || (s.precision !== "100m" && s.floor && String(s.floor).toUpperCase() !== "U0" ? String(s.floor).toUpperCase() : ""),
          spot: dec.spot || "",
          building: cleanText(s.building || packName, 48, CP) || packName,
          label: spotLblClean,
          category: spotCatClean,
          accessTier: sTier,
          fixedPlaque: s.fixedPlaque !== false,
          accessibility: acc,
          ...(curb ? { curbside: curb } : {}),
          ...(s.foodStyle && /^(?:food_court|fast_food|sit_down|cafe)$/.test(String(s.foodStyle)) ? { foodStyle: String(s.foodStyle) } : {}),
          ...(s.portalDirection && /^(?:both|entry_only|exit_only)$/.test(String(s.portalDirection)) ? { portalDirection: String(s.portalDirection) } : ((spotCatClean === "fire_exit" || spotCatClean === "emergency_exit") ? { portalDirection: "exit_only" } : {})),
          ...(s.publicAccess === false || (s.accessibility && s.accessibility.publicAccess === false) ? { publicAccess: false } : {}),
          ...(s.blocked === true ? { blocked: true } : {}),
          ...(spotParkingDeck ? { parkingDeck: true } : {}),
          ...(s.recommendedParking ? { recommendedParking: true } : {}),
          ...(s.role ? { role: String(s.role).slice(0, 32) } : (s.id === "target-main" ? { role: "target_main" } : {})),
          ...(s.parkingType ? { parkingType: String(s.parkingType).slice(0, 32) } : {}),
          ...(s.inRoute === false ? { inRoute: false } : {}),
          ...(isFinite(Number(s.parkingTotalLevels)) && Number(s.parkingTotalLevels) >= 2 ? { parkingTotalLevels: Math.round(Number(s.parkingTotalLevels)) } : {}),
          status: "official",
          importedPack: true,
          packId,
          packName,
          sourceHost: sourceHost || undefined
        };
        sanitizeSpotExtras(s, spotRow, CP);
        spots.push(spotRow);
      } catch (e) { if (!firstErr) firstErr = e && e.message ? e.message : String(e); skipped++; }
    }
    if (!spots.length) return { ok: false, error: "No valid IndoorStep spots found in pack" + (firstErr ? (" (" + firstErr + ")") : "") + "." };

    const indoorFloors = sanitizeIndoorFloors(rawObj.indoorFloors, null, CP, packName);

    // Concave-safe indoor building-shell containment healer (fixes legacy packs where concave U/L-shaped malls
    // had interior shops/restaurants/cinemas drifted 1..32 m into an open courtyard outside the building wall,
    // while strictly preserving outdoor Car Parks, Taxis, Drop-Offs, Transit Stops, Entrances & Campus Exterior packs!).
    const isCampusExtPack = Boolean(rawObj.aiProvenance && (rawObj.aiProvenance.campusExteriorOnly || rawObj.aiProvenance.packTier === "campus_exterior"));
    const singleShellByFl = new Map();
    const earlyCorrPolysByFl = new Map();
    if (!isCampusExtPack) {
      const shCnt = new Map();
      for (const flObj of indoorFloors) {
        if (!flObj || !Array.isArray(flObj.rooms)) continue;
        const fk = String(flObj.floor || "U0").toUpperCase();
        const flShells = flObj.rooms.filter(r => r && r.category === "shell" && Array.isArray(r.polygon) && r.polygon.length >= 4);
        shCnt.set(fk, flShells.length);
        if (flShells.length === 1) singleShellByFl.set(fk, flShells[0].polygon);
        const flCorrs = flObj.rooms.filter(r => r && r.category === "corridor" && Array.isArray(r.polygon) && r.polygon.length >= 4).map(r => r.polygon);
        if (flCorrs.length) earlyCorrPolysByFl.set(fk, flCorrs);
      }
      const u0Sh = singleShellByFl.get("U0");
      if (u0Sh) {
        for (const flObj of indoorFloors) {
          const fk = String((flObj && flObj.floor) || "U0").toUpperCase();
          if (!shCnt.get(fk)) singleShellByFl.set(fk, u0Sh);
        }
      }
    }
    const ptInRingHeal = (lon, lat, ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
      }
      return inside;
    };
    const projectPointInsideShell = (lon, lat, ring, insetM) => {
      if (!Array.isArray(ring) || ring.length < 3) return null;
      if (ptInRingHeal(lon, lat, ring)) return null;
      const n = (ring.length > 1 && Math.abs(ring[0][0] - ring[ring.length - 1][0]) < 1e-8 && Math.abs(ring[0][1] - ring[ring.length - 1][1]) < 1e-8)
        ? (ring.length - 1) : ring.length;
      if (n < 3) return null;
      const mLat = 111319.49;
      const mLon = Math.max(1000, mLat * Math.cos(lat * Math.PI / 180));
      const toXY = (lo, la) => ({ x: (lo - lon) * mLon, y: (la - lat) * mLat });
      const toLL = (x, y) => [lon + x / mLon, lat + y / mLat];
      const pts = [];
      let sumX = 0, sumY = 0;
      for (let i = 0; i < n; i++) { const p = toXY(ring[i][0], ring[i][1]); pts.push(p); sumX += p.x; sumY += p.y; }
      const cX = sumX / n, cY = sumY / n;
      let bestD = Infinity, bestProj = null, bestIdx = 0, bestT = 0.5;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy;
        const t = l2 > 1e-8 ? Math.max(0, Math.min(1, (-a.x * vx - a.y * vy) / l2)) : 0;
        const px = a.x + t * vx, py = a.y + t * vy;
        const d = Math.hypot(px, py);
        if (d < bestD) { bestD = d; bestProj = { x: px, y: py }; bestIdx = i; bestT = t; }
      }
      if (!bestProj || bestD > 32) return null;
      const ea = pts[bestIdx], eb = pts[(bestIdx + 1) % n];
      const edx = eb.x - ea.x, edy = eb.y - ea.y, elen = Math.hypot(edx, edy) || 1;
      const dirs = [{ x: -edy / elen, y: edx / elen }, { x: edy / elen, y: -edx / elen }];
      const plen = Math.hypot(bestProj.x, bestProj.y);
      if (plen > 1e-4) dirs.push({ x: bestProj.x / plen, y: bestProj.y / plen });
      if (bestT < 0.03 || bestT > 0.97) {
        const vi = bestT < 0.03 ? bestIdx : ((bestIdx + 1) % n);
        const vp = pts[(vi - 1 + n) % n], vc = pts[vi], vn = pts[(vi + 1) % n];
        const u1x = vp.x - vc.x, u1y = vp.y - vc.y, l1 = Math.hypot(u1x, u1y) || 1;
        const u2x = vn.x - vc.x, u2y = vn.y - vc.y, l2 = Math.hypot(u2x, u2y) || 1;
        const bx = u1x / l1 + u2x / l2, by = u1y / l1 + u2y / l2, bl = Math.hypot(bx, by);
        if (bl > 1e-4) { dirs.push({ x: bx / bl, y: by / bl }); dirs.push({ x: -bx / bl, y: -by / bl }); }
      }
      const cdx = cX - bestProj.x, cdy = cY - bestProj.y, clen = Math.hypot(cdx, cdy);
      if (clen > 1e-4) dirs.push({ x: cdx / clen, y: cdy / clen });
      const baseIns = isFinite(insetM) && insetM > 0 ? insetM : 2.2;
      for (const ins of [baseIns, Math.min(1.1, baseIns * 0.5), 0.35]) {
        let bestCand = null, bestCd = Infinity;
        for (const dir of dirs) {
          const cx = bestProj.x + dir.x * ins, cy = bestProj.y + dir.y * ins;
          const ll = toLL(cx, cy);
          if (ptInRingHeal(ll[0], ll[1], ring)) {
            const cd = Math.hypot(cx, cy);
            if (cd < bestCd) { bestCd = cd; bestCand = { lon: Number(ll[0].toFixed(6)), lat: Number(ll[1].toFixed(6)), distM: bestD }; }
          }
        }
        if (bestCand) return bestCand;
      }
      return null;
    };
    const EXTERIOR_OK_CATS = new Set(["parking", "taxi", "cab_pickup", "dropoff", "auto_stand", "bike_taxi", "transit", "dock", "entrance", "exit", "gate"]);
    const healedCodeMap = new Map(); // oldCanonicalCode -> { code, lat, lon, urlCode }
    if (singleShellByFl.size && typeof CP.encode === "function") {
      for (const sp of spots) {
        if (!sp || EXTERIOR_OK_CATS.has(sp.category)) continue;
        const fk = String(sp.floor || "U0").toUpperCase();
        const sh = singleShellByFl.get(fk);
        if (!sh || ptInRingHeal(sp.lon, sp.lat, sh)) continue;
        const proj = projectPointInsideShell(sp.lon, sp.lat, sh, 2.2);
        if (!proj) continue;
        try {
          const enc = CP.encode(proj.lat, proj.lon, { floor: sp.floor || undefined, spot: sp.spot || undefined });
          const nextCode = (enc && (enc.full || enc.code)) || sp.code;
          const oldCode = sp.code;
          sp.origCode = oldCode;
          sp.lat = proj.lat;
          sp.lon = proj.lon;
          sp.code = nextCode;
          sp.canonicalCode = nextCode;
          sp.urlCode = (enc && enc.urlCode) || nextCode;
          healedCodeMap.set(oldCode, { code: nextCode, lat: proj.lat, lon: proj.lon });
        } catch (e) {}
      }
      for (const flObj of indoorFloors) {
        if (!flObj || !Array.isArray(flObj.rooms)) continue;
        const fk = String(flObj.floor || "U0").toUpperCase();
        const sh = singleShellByFl.get(fk);
        if (!sh) continue;
        for (const rm of flObj.rooms) {
          if (!rm || rm.category === "shell" || rm.category === "corridor" || EXTERIOR_OK_CATS.has(rm.category)) continue;
          const remapped = rm.code ? healedCodeMap.get(rm.code) : null;
          let targetLat = remapped ? remapped.lat : null;
          let targetLon = remapped ? remapped.lon : null;
          if (targetLat === null && Array.isArray(rm.centroid) && rm.centroid.length >= 2 && rm.geometrySource === "point" && !ptInRingHeal(rm.centroid[0], rm.centroid[1], sh)) {
            const proj = projectPointInsideShell(rm.centroid[0], rm.centroid[1], sh, 2.2);
            if (proj) { targetLat = proj.lat; targetLon = proj.lon; }
          }
          if (targetLat !== null && targetLon !== null && Array.isArray(rm.centroid) && rm.centroid.length >= 2) {
            const dLon = targetLon - rm.centroid[0], dLat = targetLat - rm.centroid[1];
            rm.centroid = [targetLon, targetLat];
            if (remapped) rm.code = remapped.code;
            if (Array.isArray(rm.polygon) && (rm.geometrySource === "point" || rm.polygon.length === 5)) {
              rm.polygon = rm.polygon.map(pt => [Number((pt[0] + dLon).toFixed(6)), Number((pt[1] + dLat).toFixed(6))]);
            }
          }
        }
      }
    }

    const rawGraphs = Array.isArray(rawObj.venueGraphs) ? rawObj.venueGraphs.slice(0, MAX_PACK_GRAPHS) : [];
    const venueGraphs = [];
    for (const g of rawGraphs) {
      if (!g || typeof g !== "object" || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) continue;
      const gNodes = [];
      const gNodeIds = new Set();
      let gLat = isFinite(Number(g.lat)) ? Number(g.lat) : null;
      let gLon = isFinite(Number(g.lon)) ? Number(g.lon) : null;
      const cleanLegacyLiftLabel = (rawLbl, isLiftNode) => {
        const s = String(rawLbl || "").trim();
        if (!isLiftNode || !s) return s;
        if (/^(?:escalators?|stairs?|staircases?)\s+(?:passenger\s+)?lift/i.test(s)) {
          return s.replace(/^(?:escalators?|stairs?|staircases?)\s+/i, "Central ");
        }
        if (/^\((?:B\d+|D\d+)\)\s*(?:passenger\s+)?lift/i.test(s)) {
          return s.replace(/^\((?:B\d+|D\d+)\)\s*/i, "Lower Level ");
        }
        if (/^\((?:G|U\d+|L\d+)\)\s*(?:passenger\s+)?lift/i.test(s)) {
          return s.replace(/^\((?:G|U\d+|L\d+)\)\s*/i, "Central ");
        }
        return s;
      };
      const nodeMetaMap = new Map();
      for (const n of g.nodes) {
        if (!n || !n.id || !n.code) continue;
        try {
          const nd = CP.decode(n.code);
          const origNodeCode = nd.canonicalCode || nd.code;
          let nLat = nd.lat, nLon = nd.lon, nCode = origNodeCode, nOrigCode = undefined;
          const nKind = String(n.kind || "").toLowerCase();
          const nFl = String(nd.floor || "U0").toUpperCase();
          const remap = healedCodeMap.get(origNodeCode);
          const isOutdoorU0Corridor = Boolean(nKind === "corridor" && nFl === "U0" && (
            n.outdoor === true ||
            /\b(?:outdoor|exterior|footpath|street|road|park|garden|car\s*park|parking|courtyard|plaza|pavement|sidewalk|bridge|drop[\s-]*off|taxi|bus|station|walkway)\b/i.test(String(n.label || ""))
          ));
          // Never drag a corridor node that ALREADY sits cleanly inside a mapped walkable corridor polygon
          // (e.g. an open-air pedestrian plaza / entrance forecourt outside a concave shell notch) into the solid building shell!
          const earlyFlCorrs = earlyCorrPolysByFl.get(nFl) || [];
          const inMappedCorridor = Boolean(nKind === "corridor" && earlyFlCorrs.some(cp => ptInRingHeal(nLon, nLat, cp)));
          if (remap) {
            nLat = remap.lat; nLon = remap.lon; nCode = remap.code; nOrigCode = origNodeCode;
          } else if (singleShellByFl.has(nFl) && typeof CP.encode === "function" && !EXTERIOR_OK_CATS.has(nKind) && nKind !== "entrance" && nKind !== "exit" && nKind !== "gate" && !isOutdoorU0Corridor && !inMappedCorridor) {
            const shN = singleShellByFl.get(nFl);
            if (shN && !ptInRingHeal(nLon, nLat, shN)) {
              const projN = projectPointInsideShell(nLon, nLat, shN, 2.2);
              if (projN) {
                try {
                  const encN = CP.encode(projN.lat, projN.lon, { floor: nd.floor || undefined, spot: nd.spot || undefined });
                  if (encN && (encN.full || encN.code)) {
                    nLat = projN.lat; nLon = projN.lon; nCode = encN.full || encN.code; nOrigCode = origNodeCode;
                  }
                } catch (e) {}
              }
            }
          }
          if (gLat === null) { gLat = nLat; gLon = nLon; }
          const nid = String(n.id);
          gNodeIds.add(nid);
          const cleanedLbl = cleanLegacyLiftLabel(cleanText(n.label || nd.spot || nid, 48, CP) || nid, nKind === "lift");
          const fixedAcc = (nKind === "escalator" || nKind === "stairs")
            ? Object.assign({}, n.accessibility || {}, { stepFree: false, kind: nKind, autoDoor: false, publicAccess: n.accessibility ? n.accessibility.publicAccess !== false : true, status: (n.accessibility && n.accessibility.status) || "operational" })
            : n.accessibility;
          const outNode = Object.assign({}, n, {
            code: nCode,
            ...(nOrigCode ? { origCode: nOrigCode } : {}),
            label: cleanedLbl,
            accessibility: fixedAcc,
            accessTier: normalizeAccessTier(n.accessTier || packTier)
          });
          gNodes.push(outNode);
          nodeMetaMap.set(nid, { id: nid, node: outNode, lat: nLat, lon: nLon, floor: nd.floor || "U0", order: parseFloorOrder(nd.floor || "U0"), kind: nKind });
        } catch (e) {}
      }
      const gEdges = [];
      const edgeKeySet = new Set();
      const savedHealRev = Number(rawObj.graphHealRev || 0);
      const builtByAi = Boolean(rawObj.aiGenerated || rawObj.aiProvenance);
      const mayHoldInventedLinks = savedHealRev < 35 && (savedHealRev > 0 || builtByAi);
      const pushCleanEdge = (e) => {
        const aId = String(e.from), bId = String(e.to);
        const et = String(e.type || (e.kind === "passenger_lift" ? "lift" : e.kind) || "corridor").toLowerCase();
        const ek = String(e.kind || "").toLowerCase();
        const isNonSf = et === "escalator" || et === "stairs" || ek === "escalator" || ek === "stairs";
        const key = e.oneWay ? (aId + "->" + bId + "|" + et) : (aId < bId ? (aId + "|" + bId + "|" + et) : (bId + "|" + aId + "|" + et));
        if (edgeKeySet.has(key)) return;
        edgeKeySet.add(key);
        gEdges.push(Object.assign({}, e, {
          label: e.label ? cleanLegacyLiftLabel(e.label, et === "lift") : e.label,
          stepFree: isNonSf ? false : e.stepFree
        }));
      };
      for (const e of g.edges) {
        if (!e || !gNodeIds.has(String(e.from)) || !gNodeIds.has(String(e.to))) continue;
        const mA = nodeMetaMap.get(String(e.from)), mB = nodeMetaMap.get(String(e.to));
        pushCleanEdge(mayHoldInventedLinks && mA && mB
          ? markInventedLink(e, mA, mB, CP.haversineMeters(mA.lat, mA.lon, mB.lat, mB.lon), builtByAi)
          : e);
      }
      // Pre-healed / frozen-contract fast-path: server-compiled & certified graphs at GRAPH_HEAL_REV
      // skip runtime geometric re-healing (zero runtime graph mutation & ~5-15 ms startup!).
      const hasFrozenContract = Boolean(
        rawObj.routingContract &&
        rawObj.routingContract.graphFrozen === true &&
        Number(rawObj.routingContract.graphHealRev || rawObj.graphHealRev || 0) >= GRAPH_HEAL_REV &&
        !rawObj.graphHealedWithLazyFloors
      );
      const skipAlreadyPreHealed = Boolean(
        hasFrozenContract || (
          meta && meta.trustedPreHealed === true &&
          Number(rawObj.graphHealRev || 0) >= GRAPH_HEAL_REV &&
          !rawObj.graphHealedWithLazyFloors
        )
      );
      // Heal legacy synthesized lifts that were attached ONLY to an escalator landing or split across floors via escalator hops!
      if (gNodes.length >= 2 && gEdges.length >= 1 && !skipAlreadyPreHealed && typeof healVenueGraphGeometry === "function") {
        const savedPairs = new Set(gEdges.filter(e => !e.unverifiedBridge && !e.inferredShaft).map(e => e.from + "|" + e.to));
        healVenueGraphGeometry({
          CP, rawObj, indoorFloors, gNodes, gEdges, nodeMetaMap, edgeKeySet,
          pushCleanEdge, normalizeAccessTier, parseFloorOrder, shortFloorLabel, normLiftShaftName
        });
        // Long links that the repair has just added, or added again, are guesses as well
        for (let ei = 0; ei < gEdges.length; ei++) {
          const e = gEdges[ei];
          if (savedPairs.has(e.from + "|" + e.to) || savedPairs.has(e.to + "|" + e.from)) continue;
          const mA = nodeMetaMap.get(String(e.from)), mB = nodeMetaMap.get(String(e.to));
          if (mA && mB) gEdges[ei] = markInventedLink(e, mA, mB, CP.haversineMeters(mA.lat, mA.lon, mB.lat, mB.lon), false);
        }
      }
      if (gNodes.length >= 2 && gEdges.length >= 1) {
        const gStatusSan = g.status
          ? String(g.status).toLowerCase()
          : (rawObj.trustStatus === "official" ? "official" : ((rawObj.aiGenerated || rawObj.trustStatus === "unofficial") ? "unofficial" : "official"));
        venueGraphs.push({
          id: String(g.id || (packId + "_g" + venueGraphs.length)).slice(0, 64),
          name: cleanText(g.name || packName, 64, CP),
          building: cleanText(g.building || packName, 48, CP),
          status: gStatusSan,
          lat: gLat !== null ? Number(gLat.toFixed(6)) : Number((sumLat / spots.length).toFixed(6)),
          lon: gLon !== null ? Number(gLon.toFixed(6)) : Number((sumLon / spots.length).toFixed(6)),
          accessTier: normalizeAccessTier(g.accessTier || packTier),
          packId,
          nodes: gNodes,
          edges: gEdges
        });
      }
    }

    const tierCounts = { public: 0, courier: 0, staff: 0 };
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    spots.forEach(s => {
      tierCounts[s.accessTier] = (tierCounts[s.accessTier] || 0) + 1;
      if (isFinite(s.lat) && isFinite(s.lon)) {
        if (s.lat < minLat) minLat = s.lat;
        if (s.lat > maxLat) maxLat = s.lat;
        if (s.lon < minLon) minLon = s.lon;
        if (s.lon > maxLon) maxLon = s.lon;
      }
    });
    indoorFloors.forEach(fl => {
      (fl.rooms || []).forEach(rm => {
        (rm.polygon || []).forEach(pt => {
          if (Array.isArray(pt) && isFinite(pt[0]) && isFinite(pt[1])) {
            if (pt[1] < minLat) minLat = pt[1];
            if (pt[1] > maxLat) maxLat = pt[1];
            if (pt[0] < minLon) minLon = pt[0];
            if (pt[0] > maxLon) maxLon = pt[0];
          }
        });
      });
    });
    const bounds = (isFinite(minLat) && isFinite(maxLat) && isFinite(minLon) && isFinite(maxLon))
      ? {
          minLat: Number(minLat.toFixed(6)),
          maxLat: Number(maxLat.toFixed(6)),
          minLon: Number(minLon.toFixed(6)),
          maxLon: Number(maxLon.toFixed(6))
        }
      : undefined;

    const packSector = VALID_SECTORS.has(String(rawObj.sector || "").toLowerCase()) ? String(rawObj.sector).toLowerCase() : undefined;
    const isAiPack = Boolean(rawObj.aiGenerated || (rawObj.aiProvenance && typeof rawObj.aiProvenance === "object") || /ai-(?:planner|unofficial)|osm-public/i.test(issuer));
    const trustStatus = rawObj.trustStatus === "official" ? "official" : (isAiPack || rawObj.trustStatus === "unofficial" ? "unofficial" : undefined);
    const aiGeneratedAt = rawObj.aiGeneratedAt || (rawObj.aiProvenance && rawObj.aiProvenance.generatedAt) || (isAiPack ? (rawObj.createdAt || new Date().toISOString()) : undefined);
    const aiProvenance = sanitizeAiProvenance(rawObj.aiProvenance) || (isAiPack ? { method: "ai-generated", generatedAt: aiGeneratedAt } : undefined);
    const packOutages = sanitizeOutages(rawObj.outages);
    const packBranding = sanitizeBranding(rawObj.branding, CP);
    const wasPreHealed = Boolean(
      ((rawObj.routingContract && rawObj.routingContract.graphFrozen === true) || (meta && meta.trustedPreHealed === true)) &&
      Number((rawObj.routingContract && rawObj.routingContract.graphHealRev) || rawObj.graphHealRev || 0) >= GRAPH_HEAL_REV &&
      !rawObj.graphHealedWithLazyFloors
    );
    const rawRc = (rawObj.routingContract && typeof rawObj.routingContract === "object") ? rawObj.routingContract : null;
    const routingContract = rawRc ? {
      contractVersion: Number(rawRc.contractVersion || 1),
      graphFrozen: Boolean(rawRc.graphFrozen),
      graphHealRev: Number(rawRc.graphHealRev || GRAPH_HEAL_REV),
      compiler: rawRc.compiler ? String(rawRc.compiler).slice(0, 48) : undefined,
      entranceCount: Number(rawRc.entranceCount || 0),
      doorwayBoundCount: Number(rawRc.doorwayBoundCount || 0),
      hasSurveyedCampusWalkways: Boolean(rawRc.hasSurveyedCampusWalkways),
      indoorEdgeCount: Number(rawRc.indoorEdgeCount || 0),
      outdoorEdgeCount: Number(rawRc.outdoorEdgeCount || 0),
      verticalEdgeCount: Number(rawRc.verticalEdgeCount || 0),
      wallPiercingEdges: Number(rawRc.wallPiercingEdges || 0),
      frozenAt: rawRc.frozenAt ? String(rawRc.frozenAt).slice(0, 40) : undefined
    } : undefined;
    const hasLazyManifestFloors = indoorFloors.some(f => f && f.lazy);
    const outPack = {
        schema: SCHEMA_PACK,
        id: packId,
        name: packName,
        sector: packSector,
        accessTier: packTier,
        trustStatus,
        aiGenerated: isAiPack || undefined,
        aiGeneratedAt: aiGeneratedAt ? String(aiGeneratedAt).slice(0, 40) : undefined,
        aiProvenance,
        licensing: (rawObj.licensing && typeof rawObj.licensing === "object") ? {
          source: rawObj.licensing.source ? String(rawObj.licensing.source).slice(0, 64) : undefined,
          license: rawObj.licensing.license ? String(rawObj.licensing.license).slice(0, 80) : undefined,
          emergencyUseAllowed: rawObj.licensing.emergencyUseAllowed === true ? true : false
        } : undefined,
        venueKey: rawObj.venueKey ? String(rawObj.venueKey).slice(0, 120) : undefined,
        supersedesPackId: rawObj.supersedesPackId ? String(rawObj.supersedesPackId).slice(0, 80) : undefined,
        supersededBy: rawObj.supersededBy ? String(rawObj.supersededBy).slice(0, 80) : undefined,
        isDefault: rawObj.isDefault !== undefined ? Boolean(rawObj.isDefault) : undefined,
        registryVersion: isFinite(Number(rawObj.registryVersion)) ? Number(rawObj.registryVersion) : undefined,
        version: isFinite(Number(rawObj.version)) ? Number(rawObj.version) : undefined,
        sharedRegistry: rawObj.sharedRegistry ? true : undefined,
        updatedAt: (rawObj.registryUpdatedAt || rawObj.updatedAt) ? String(rawObj.registryUpdatedAt || rawObj.updatedAt).slice(0, 40) : undefined,
        geoRev: isFinite(rawObj.geoRev) ? Number(rawObj.geoRev) : undefined,
        graphHealRev: GRAPH_HEAL_REV,
        graphHealedWithLazyFloors: (!wasPreHealed && hasLazyManifestFloors) || undefined,
        routingContract,
        outages: packOutages,
        branding: packBranding,
        featuredSpot: (rawObj.featuredSpot && typeof rawObj.featuredSpot === "object" && (rawObj.featuredSpot.spotCode || rawObj.featuredSpot.spotLabel)) ? {
          spotCode: String(rawObj.featuredSpot.spotCode || "").slice(0, 80),
          spotLabel: cleanText(rawObj.featuredSpot.spotLabel || "", 72, CP),
          floor: String(rawObj.featuredSpot.floor || "U0").slice(0, 12),
          badgeLabel: String(rawObj.featuredSpot.badgeLabel || "Featured").slice(0, 32),
          offerText: cleanText(rawObj.featuredSpot.offerText || "", 90, CP),
          expiresAt: rawObj.featuredSpot.expiresAt ? String(rawObj.featuredSpot.expiresAt).slice(0, 40) : null,
          updatedAt: rawObj.featuredSpot.updatedAt ? String(rawObj.featuredSpot.updatedAt).slice(0, 40) : null
        } : undefined,
        commercial: (rawObj.commercial && typeof rawObj.commercial === "object") ? {
          sponsors: Array.isArray(rawObj.commercial.sponsors) ? rawObj.commercial.sponsors.slice(0, 20).map(s => ({
            spotId: String((s && (s.spotId || s.unitId)) || "").slice(0, 80),
            unitId: s && s.unitId ? String(s.unitId).slice(0, 80) : undefined,
            tier: Math.max(1, Math.min(3, Number(s && s.tier) || 2)),
            badge: String((s && s.badge) || "Sponsored").slice(0, 32),
            tagline: cleanText((s && s.tagline) || "", 140, CP),
            ctaLabel: cleanText((s && s.ctaLabel) || "", 40, CP),
            ctaUrl: (s && /^https?:\/\//i.test(String(s.ctaUrl || ""))) ? String(s.ctaUrl).slice(0, 240) : undefined,
            accentColor: (s && /^#[0-9a-f]{3,8}$/i.test(String(s.accentColor || ""))) ? String(s.accentColor) : "#2340EA",
            startsAt: s && s.startsAt ? String(s.startsAt).slice(0, 40) : undefined,
            endsAt: s && s.endsAt ? String(s.endsAt).slice(0, 40) : undefined
          })).filter(s => s.spotId) : [],
          vacantUnits: Array.isArray(rawObj.commercial.vacantUnits) ? rawObj.commercial.vacantUnits.slice(0, 50).map(v => ({
            unitId: String((v && (v.unitId || v.spotId)) || "").slice(0, 80),
            spotId: v && v.spotId ? String(v.spotId).slice(0, 80) : undefined,
            floor: String((v && v.floor) || "U0").toUpperCase().slice(0, 10),
            label: cleanText((v && v.label) || "Retail Unit To Let", 80, CP) || "Retail Unit To Let",
            areaSqM: (v && isFinite(Number(v.areaSqM))) ? Math.round(Number(v.areaSqM)) : undefined,
            frontageM: (v && isFinite(Number(v.frontageM))) ? Number(Number(v.frontageM).toFixed(1)) : undefined,
            depthM: (v && isFinite(Number(v.depthM))) ? Number(Number(v.depthM).toFixed(1)) : undefined,
            rentHint: cleanText((v && v.rentHint) || "", 60, CP) || undefined,
            inquiryUrl: (v && /^https?:\/\//i.test(String(v.inquiryUrl || ""))) ? String(v.inquiryUrl).slice(0, 240) : undefined,
            inquiryEmail: (v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.inquiryEmail || ""))) ? String(v.inquiryEmail).slice(0, 120) : undefined,
            status: (v && /^(available|under_offer|coming_soon)$/i.test(String(v.status || ""))) ? String(v.status).toLowerCase() : "available"
          })).filter(v => v.unitId || v.label) : [],
          updatedAt: rawObj.commercial.updatedAt ? String(rawObj.commercial.updatedAt).slice(0, 40) : undefined
        } : undefined,
        recommendedParking: (rawObj.recommendedParking && typeof rawObj.recommendedParking === "object" && rawObj.recommendedParking.code) ? {
          code: String(rawObj.recommendedParking.code).slice(0, 80),
          label: cleanText(rawObj.recommendedParking.label || "Recommended Visitor Parking", 64, CP) || "Recommended Visitor Parking",
          floor: String(rawObj.recommendedParking.floor || "U0").slice(0, 12),
          lat: Number(rawObj.recommendedParking.lat),
          lon: Number(rawObj.recommendedParking.lon),
          parkingType: String(rawObj.recommendedParking.parkingType || "free_visitor").slice(0, 32),
          note: cleanText(rawObj.recommendedParking.note || "", 120, CP)
        } : undefined,
        orderedPath: rawObj.orderedPath ? true : undefined,
        openingHours: rawObj.openingHours ? (cleanText(rawObj.openingHours, 80, CP) || undefined) : undefined,
        issuer: issuer || undefined,
        sourceUrl: sourceUrl || undefined,
        sourceHost: sourceHost || undefined,
        importedAt: new Date().toISOString(),
        center: {
          lat: Number((sumLat / spots.length).toFixed(6)),
          lon: Number((sumLon / spots.length).toFixed(6))
        },
        bounds,
        tierCounts,
        skipped,
        _anchors: (Array.isArray(rawObj._anchors) && rawObj._anchors.length)
          ? rawObj._anchors.filter(a => a && typeof a === "object" && /^[A-Z]{2}[A-Z2-7]{3}$/i.test(String(a.id || ""))).slice(0, 16).map(a => ({
              id: String(a.id).toUpperCase().trim(),
              type: a.type === "metro" ? "metro" : "city",
              tileIdx: Number.isInteger(Number(a.tileIdx)) ? Number(a.tileIdx) : undefined,
              lat: isFinite(Number(a.lat)) ? Number(a.lat) : undefined,
              lon: isFinite(Number(a.lon)) ? Number(a.lon) : undefined,
              name: String(a.name || a.id).slice(0, 64)
            }))
          : undefined,
        spots,
        venueGraphs,
        indoorFloors
      };
    ensureLandmarkOverviewFloor(outPack);
    return { ok: true, pack: outPack };
  }

  // Base64URL helpers (browser + Node safe)
  function bytesToB64u(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      return Buffer.from(u8).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function b64uToBytes(str) {
    const clean = String(str || "").trim().replace(/-/g, "+").replace(/_/g, "/");
    const pad = clean.length % 4 ? "=".repeat(4 - (clean.length % 4)) : "";
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      return new Uint8Array(Buffer.from(clean + pad, "base64"));
    }
    const bin = atob(clean + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function getSubtle() {
    const c = (typeof globalThis !== "undefined" && globalThis.crypto) ? globalThis.crypto : null;
    if (!c || !c.subtle) throw new Error("WebCrypto SubtleCrypto unavailable (requires HTTPS or localhost).");
    return { crypto: c, subtle: c.subtle };
  }

  async function encryptPack(packObj, opts) {
    const o = opts || {};
    const { crypto: c, subtle } = getSubtle();
    const plaintext = new TextEncoder().encode(JSON.stringify(packObj));
    const iv = new Uint8Array(12);
    c.getRandomValues(iv);
    let cryptoKey = null;
    let keyB64 = null;
    let saltB64 = null;
    let encMode = "aes-256-gcm";

    if (o.passphrase && String(o.passphrase).trim()) {
      encMode = "aes-256-gcm-pbkdf2";
      const salt = new Uint8Array(16);
      c.getRandomValues(salt);
      saltB64 = bytesToB64u(salt);
      const baseKey = await subtle.importKey("raw", new TextEncoder().encode(String(o.passphrase).trim()), "PBKDF2", false, ["deriveKey"]);
      cryptoKey = await subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"]
      );
    } else {
      const rawKey = new Uint8Array(32);
      c.getRandomValues(rawKey);
      keyB64 = bytesToB64u(rawKey);
      cryptoKey = await subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt"]);
    }

    const ctBuf = await subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, plaintext);
    const envelope = {
      schema: SCHEMA_ENC,
      enc: encMode,
      accessTier: normalizeAccessTier(packObj.accessTier || "staff"),
      name: String(packObj.name || "Encrypted Area Pack").slice(0, 64),
      iv: bytesToB64u(iv),
      ct: bytesToB64u(new Uint8Array(ctBuf))
    };
    if (saltB64) {
      envelope.salt = saltB64;
      envelope.iter = PBKDF2_ITERATIONS;
    }
    return { envelope, keyB64 };
  }

  async function decryptPack(encObj, opts) {
    if (!encObj || !isSupportedEncSchema(encObj.schema) || !encObj.iv || !encObj.ct) {
      throw new Error("Invalid encrypted Area Pack envelope.");
    }
    const o = opts || {};
    const { subtle } = getSubtle();
    const iv = b64uToBytes(encObj.iv);
    const ct = b64uToBytes(encObj.ct);
    let cryptoKey = null;

    if (encObj.enc === "aes-256-gcm-pbkdf2") {
      const pass = String(o.passphrase || "").trim();
      if (!pass) throw new Error("PASSPHRASE_REQUIRED");
      const salt = b64uToBytes(encObj.salt || "");
      const iter = Math.min(500000, Math.max(10000, Number(encObj.iter) || PBKDF2_ITERATIONS));
      const baseKey = await subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
      cryptoKey = await subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
      );
    } else {
      const kb = String(o.keyB64 || "").trim();
      if (!kb) throw new Error("KEY_REQUIRED");
      const rawKey = b64uToBytes(kb);
      if (rawKey.length !== 32) throw new Error("Invalid decryption key length.");
      cryptoKey = await subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
    }

    let plainBuf;
    try {
      plainBuf = await subtle.decrypt({ name: "AES-GCM", iv }, cryptoKey, ct);
    } catch (e) {
      throw new Error("Decryption failed. Wrong passphrase or key.");
    }
    return JSON.parse(new TextDecoder().decode(new Uint8Array(plainBuf)));
  }

  async function compressBytes(u8) {
    if (typeof CompressionStream === "function") {
      try {
        const cs = new CompressionStream("deflate-raw");
        const w = cs.writable.getWriter();
        w.write(u8);
        w.close();
        const out = await new Response(cs.readable).arrayBuffer();
        return { compressed: true, bytes: new Uint8Array(out) };
      } catch (e) {}
    }
    return { compressed: false, bytes: u8 };
  }

  async function decompressBytes(u8) {
    if (typeof DecompressionStream === "function") {
      const ds = new DecompressionStream("deflate-raw");
      const w = ds.writable.getWriter();
      w.write(u8);
      w.close();
      const out = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(out);
    }
    throw new Error("Browser lacks DecompressionStream for compressed pack link.");
  }

  async function encodeInlinePackParam(packOrEncObj) {
    const raw = new TextEncoder().encode(JSON.stringify(packOrEncObj));
    const res = await compressBytes(raw);
    return (res.compressed ? "z." : "j.") + bytesToB64u(res.bytes);
  }

  async function decodeInlinePackParam(paramStr) {
    const s = String(paramStr || "").trim();
    if (!s || s.length > 32000) throw new Error("Inline pack parameter is empty or too large.");
    if (s.startsWith("z.")) {
      const inflated = await decompressBytes(b64uToBytes(s.slice(2)));
      if (inflated.length > MAX_PACK_BYTES) throw new Error("Decompressed pack exceeds size limit.");
      return JSON.parse(new TextDecoder().decode(inflated));
    }
    const raw = b64uToBytes(s.startsWith("j.") ? s.slice(2) : s);
    if (raw.length > MAX_PACK_BYTES) throw new Error("Pack exceeds size limit.");
    return JSON.parse(new TextDecoder().decode(raw));
  }

  function isPrivateOrLocalHost(hostname) {
    const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (!h) return true;
    if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "0.0.0.0") return "loopback";
    if (h.endsWith(".local") || h.endsWith(".internal")) return true;
    const m4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (m4) {
      const a = Number(m4[1]), b = Number(m4[2]);
      if (a === 10 || a === 127 || a === 0) return true;
      if (a === 169 && b === 254) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
    }
    if (/^(fe80|fc|fd)/i.test(h)) return true;
    return false;
  }

  function validateHostedPackUrl(rawUrl, currentOrigin) {
    const s = String(rawUrl || "").trim();
    if (!s || s.length > 1024) return { ok: false, error: "Pack URL is empty or too long." };
    let u;
    try {
      u = new URL(s, currentOrigin || undefined);
    } catch (e) {
      return { ok: false, error: "Malformed pack URL." };
    }
    if (u.username || u.password) return { ok: false, error: "Credentials in pack URL are blocked." };
    let curHost = "";
    try { if (currentOrigin) curHost = new URL(currentOrigin).hostname.toLowerCase(); } catch (e) {}
    const isDevClient = (curHost === "localhost" || curHost === "127.0.0.1");
    const priv = isPrivateOrLocalHost(u.hostname);
    if (u.protocol !== "https:") {
      if (!(u.protocol === "http:" && priv === "loopback" && isDevClient)) {
        return { ok: false, error: "Hosted Area Pack URLs must use HTTPS." };
      }
    }
    if (priv === true || (priv === "loopback" && !isDevClient)) {
      return { ok: false, error: "Private or local network pack URLs are blocked." };
    }
    const sameOrigin = Boolean(currentOrigin && u.origin === currentOrigin);
    return { ok: true, url: u.href, host: u.host, hostname: u.hostname, sameOrigin };
  }

  async function fetchHostedPack(rawUrl, opts) {
    const o = opts || {};
    const v = validateHostedPackUrl(rawUrl, o.currentOrigin || (typeof location !== "undefined" ? location.origin : ""));
    if (!v.ok) return { ok: false, error: v.error };
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), o.timeoutMs || 12000) : null;
    try {
      const resp = await fetch(v.url, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        credentials: "omit",
        headers: { Accept: "application/json, text/plain;q=0.8" },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (tid) clearTimeout(tid);
      if (!resp.ok) return { ok: false, error: "Host returned HTTP " + resp.status + " for pack file." };
      const txt = await resp.text();
      if (txt.length > MAX_PACK_BYTES) return { ok: false, error: "Hosted pack exceeds 8 MB limit." };
      let obj;
      try { obj = JSON.parse(txt); } catch (e) { return { ok: false, error: "Hosted file is not valid JSON." }; }
      const isEnc = Boolean(obj && isSupportedEncSchema(obj.schema));
      return {
        ok: true,
        encrypted: isEnc,
        envelope: isEnc ? obj : null,
        rawPack: isEnc ? null : obj,
        sourceUrl: v.url,
        sourceHost: v.host,
        sameOrigin: v.sameOrigin,
        bytes: txt.length
      };
    } catch (e) {
      if (tid) clearTimeout(tid);
      const msg = (e && e.name === "AbortError")
        ? "Timed out downloading pack from " + v.host
        : ("Could not download pack from " + v.host + " (check HTTPS & Access-Control-Allow-Origin: * header).");
      return { ok: false, error: msg };
    }
  }

  function buildShareablePackLink(opts) {
    const o = opts || {};
    const origin = String(o.baseOrigin || "https://indoorstep.org").replace(/\/+$/, "");
    const targetPath = o.targetCode ? ("/" + encodeURIComponent(String(o.targetCode).trim()).replace(/%3A/gi, ":").replace(/%2F/gi, "/")) : "/";
    if (o.hostedPackUrl) {
      const url = origin + targetPath + "?pack=" + encodeURIComponent(String(o.hostedPackUrl).trim());
      return o.keyB64 ? (url + "#k=" + encodeURIComponent(o.keyB64)) : url;
    }
    if (o.inlinePackParam) {
      const paramKey = o.encrypted ? "epack" : "pack";
      let hash = "#" + paramKey + "=" + o.inlinePackParam;
      if (o.keyB64) hash += "&k=" + encodeURIComponent(o.keyB64);
      return origin + targetPath + hash;
    }
    return origin + targetPath;
  }

  function extractPackIntentFromLocation(locHref, currentOrigin) {
    let u;
    try { u = new URL(locHref); } catch (e) { return null; }
    const qs = u.searchParams;
    const rawHash = u.hash && u.hash.length > 1 ? u.hash.slice(1) : "";
    let hashParams = null;
    if (/(?:^|&)(?:pack|epack|packurl|k)=/i.test(rawHash)) {
      const startIdx = rawHash.indexOf("=") >= 0 ? (rawHash.includes("&") && !/^(?:pack|epack|packurl|k)=/i.test(rawHash) ? rawHash.indexOf("&") + 1 : 0) : -1;
      if (startIdx >= 0) hashParams = new URLSearchParams(rawHash.slice(startIdx));
    }
    const hostedRaw = qs.get("pack") || qs.get("packurl") || (hashParams && hashParams.get("packurl")) || "";
    const inlinePack = (hashParams && hashParams.get("pack")) || "";
    const inlineEpack = (hashParams && hashParams.get("epack")) || "";
    const keyB64 = (hashParams && hashParams.get("k")) || "";

    if (hostedRaw) {
      const v = validateHostedPackUrl(hostedRaw, currentOrigin || u.origin);
      return { kind: "hosted", valid: v.ok, error: v.error || "", url: v.url || hostedRaw, host: v.host || "", sameOrigin: Boolean(v.sameOrigin), keyB64 };
    }
    if (inlineEpack) {
      return { kind: "inline", encrypted: true, param: inlineEpack, keyB64 };
    }
    if (inlinePack) {
      return { kind: "inline", encrypted: false, param: inlinePack, keyB64 };
    }
    return null;
  }

  // Local Offline Pack Persistence (Memory- & Disk-Optimized):
  // - Lightweight metadata index (`indoorstep_pack_index_v1`, <15 KB) for instant boot & venue discovery
  // - High-capacity async IndexedDB store (`indoorstep_packs_v1`) holding full polygons & graphs on disk
  // - Strict 2-pack in-memory full-geometry LRU cache (`_memFullPacks`) so 24 cached mega-malls NEVER bloat RAM!
  // - Eliminates redundant 1.6 MB localStorage polygon mirror whenever IndexedDB is available.
  const IDB_NAME = "indoorstep_packs_v1";
  const IDB_STORE = "packs";
  const INDEX_KEY = "indoorstep_pack_index_v1";
  const MAX_MEM_FULL_PACKS = 2;
  let _memFullPacks = new Map(); // packId -> full pack object (LRU, max 2 in RAM)
  let _packIndex = null;         // Array of compact metadata summaries (<15 KB)
  let _idbPromise = null;
  let _idbAvailable = false;

  function buildPackMetaSummary(pack, existingMeta, knownBytes) {
    if (!pack || !pack.id) return null;
    const prev = existingMeta || {};
    let bytes = Number(knownBytes || pack._bytes || prev.bytes || 0);
    if (!bytes && Array.isArray(pack.spots) && pack.spots.length) {
      try { bytes = JSON.stringify(pack).length; } catch (e) { bytes = 0; }
    }
    const now = Date.now();
    return {
      id: String(pack.id),
      name: String(pack.name || pack.id),
      sector: String(pack.sector || prev.sector || "other"),
      center: pack.center || prev.center || null,
      bounds: pack.bounds || prev.bounds || null,
      spotCount: Array.isArray(pack.spots) && pack.spots.length ? pack.spots.length : Number(pack.spotCount || prev.spotCount || 0),
      floorCount: Array.isArray(pack.indoorFloors) && pack.indoorFloors.length ? pack.indoorFloors.length : Number(pack.floorCount || prev.floorCount || 1),
      bytes,
      updatedAt: pack.updatedAt || pack.registryUpdatedAt || prev.updatedAt || null,
      _savedAt: Number(pack._savedAt || prev._savedAt || now),
      lastOpenedAt: Number(pack.lastOpenedAt || prev.lastOpenedAt || pack._savedAt || now),
      pinnedOffline: Boolean(pack.pinnedOffline !== undefined ? pack.pinnedOffline : prev.pinnedOffline),
      trustStatus: pack.trustStatus || prev.trustStatus || "unofficial",
      sourceUrl: pack.sourceUrl || prev.sourceUrl || "",
      issuer: pack.issuer || prev.issuer || "",
      registryVersion: Number(pack.registryVersion || prev.registryVersion || 1),
      sharedRegistry: Boolean(pack.sharedRegistry !== undefined ? pack.sharedRegistry : prev.sharedRegistry),
      lazyFloors: Boolean(pack.lazyFloors !== undefined ? pack.lazyFloors : prev.lazyFloors),
      lazyGraph: Boolean(pack.lazyGraph),
      graphHealRev: Number(pack.graphHealRev || prev.graphHealRev || 0),
      venueKey: pack.venueKey || prev.venueKey || "",
      spots: [],
      _isMetaStub: true
    };
  }

  function loadPackIndexSync() {
    if (Array.isArray(_packIndex)) return _packIndex;
    try {
      if (typeof localStorage === "undefined") { _packIndex = []; return _packIndex; }
      const rawIdx = localStorage.getItem(INDEX_KEY);
      if (rawIdx) {
        const parsed = JSON.parse(rawIdx);
        if (Array.isArray(parsed)) {
          _packIndex = parsed.filter(m => m && m.id).slice(0, MAX_STORED_PACKS);
          return _packIndex;
        }
      }
      // One-time seamless migration from legacy full-pack localStorage mirror
      const rawLegacy = localStorage.getItem(STORAGE_KEY);
      if (rawLegacy) {
        const arr = JSON.parse(rawLegacy);
        if (Array.isArray(arr)) {
          const valid = arr.filter(p => p && p.id && Array.isArray(p.spots)).slice(0, MAX_STORED_PACKS);
          _packIndex = valid.map(p => buildPackMetaSummary(p));
          valid.slice(0, MAX_MEM_FULL_PACKS).forEach(p => putMemFullPack(p));
          persistPackIndex();
          return _packIndex;
        }
      }
    } catch (e) {}
    _packIndex = [];
    return _packIndex;
  }

  function persistPackIndex() {
    try {
      if (typeof localStorage === "undefined") return;
      const list = Array.isArray(_packIndex) ? _packIndex.slice(0, MAX_STORED_PACKS) : [];
      localStorage.setItem(INDEX_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function putMemFullPack(pack) {
    if (!pack || !pack.id || !Array.isArray(pack.spots) || pack._isMetaStub) return;
    if (_memFullPacks.has(pack.id)) _memFullPacks.delete(pack.id);
    _memFullPacks.set(pack.id, pack);
    while (_memFullPacks.size > MAX_MEM_FULL_PACKS) {
      const oldestKey = _memFullPacks.keys().next().value;
      if (oldestKey) _memFullPacks.delete(oldestKey);
    }
  }

  function openPacksIdb() {
    if (_idbPromise) return _idbPromise;
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    _idbPromise = new Promise(resolve => {
      let done = false;
      const finish = (db) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        if (!db) _idbPromise = null;
        resolve(db);
      };
      const t = setTimeout(() => finish(null), 1500);
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: "id" });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { try { db.close(); } catch (_) {} _idbPromise = null; };
          _idbAvailable = true;
          finish(db);
        };
        req.onerror = req.onblocked = () => finish(null);
      } catch (e) { finish(null); }
    });
    return _idbPromise;
  }

  function idbPutPackAsync(pack) {
    if (!pack || !pack.id) return Promise.resolve(false);
    return openPacksIdb().then(db => {
      if (!db) return false;
      return new Promise(resolve => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(Object.assign({}, pack, { _savedAt: pack._savedAt || Date.now() }));
          tx.oncomplete = () => {
            // Once safely stored in IndexedDB, remove legacy redundant 1.6 MB localStorage polygon mirror!
            try { if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY); } catch (e) {}
            resolve(true);
          };
          tx.onerror = () => resolve(false);
        } catch (e) { resolve(false); }
      });
    });
  }

  function idbGetPackAsync(packId) {
    if (!packId) return Promise.resolve(null);
    return openPacksIdb().then(db => {
      if (!db) return null;
      return new Promise(resolve => {
        try {
          const tx = db.transaction(IDB_STORE, "readonly");
          const req = tx.objectStore(IDB_STORE).get(packId);
          req.onsuccess = () => resolve(req.result && Array.isArray(req.result.spots) ? req.result : null);
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    });
  }

  function idbDeletePackAsync(packId) {
    if (!packId) return Promise.resolve(false);
    return openPacksIdb().then(db => {
      if (!db) return false;
      return new Promise(resolve => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).delete(packId);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) { resolve(false); }
      });
    });
  }

  function hydrateFromIndexedDb(opts) {
    const o = opts || {};
    const existingIdxFast = loadPackIndexSync();
    let hasLegacyMirror = false;
    try { hasLegacyMirror = Boolean(typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY)); } catch (e) {}
    // Used-browser fast-path: when localStorage already holds the compact metadata index and no legacy mirror
    // needs migration, skip deserializing up to 24 full multi-MB packs via IDB cursor on boot! Individual packs
    // still hydrate on-demand via idbGetPackAsync(packId) in ~3 ms.
    if (!o.forceScan && existingIdxFast.length > 0 && !hasLegacyMirror) {
      if (o.autoCleanDays && o.autoCleanDays > 0) {
        const runClean = () => { pruneExpiredStoredPacks(o.autoCleanDays).catch(() => {}); };
        if (typeof requestIdleCallback === "function") requestIdleCallback(runClean, { timeout: 4000 });
        else setTimeout(runClean, 2500);
      }
      return Promise.resolve(loadStoredPacks());
    }
    return openPacksIdb().then(db => {
      if (!db) return loadStoredPacks();
      return new Promise(resolve => {
        try {
          const existingIdx = loadPackIndexSync();
          const prevById = new Map(existingIdx.map(m => [m.id, m]));
          // Migrate any legacy localStorage full packs into IDB first, then clear legacy bloated mirror
          try {
            if (typeof localStorage !== "undefined") {
              const rawLeg = localStorage.getItem(STORAGE_KEY);
              if (rawLeg) {
                const legArr = JSON.parse(rawLeg);
                if (Array.isArray(legArr)) {
                  legArr.forEach(p => { if (p && p.id && Array.isArray(p.spots)) idbPutPackAsync(p); });
                }
                localStorage.removeItem(STORAGE_KEY);
              }
            }
          } catch (e) {}

          const metaList = [];
          const recentFullCandidates = [];
          const tx = db.transaction(IDB_STORE, "readonly");
          const req = tx.objectStore(IDB_STORE).openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              const r = cursor.value;
              if (r && r.id && Array.isArray(r.spots)) {
                const prev = prevById.get(r.id);
                let byteLen = prev && prev.bytes ? prev.bytes : 0;
                if (!byteLen || (r._savedAt || 0) > (prev && prev._savedAt || 0)) {
                  try { byteLen = JSON.stringify(r).length; } catch (e) { byteLen = 0; }
                }
                const meta = buildPackMetaSummary(r, prev, byteLen);
                metaList.push(meta);
                // Keep only the top MAX_MEM_FULL_PACKS most recently used packs in RAM
                recentFullCandidates.push({ ts: meta.lastOpenedAt || meta._savedAt || 0, pack: r });
                if (recentFullCandidates.length > MAX_MEM_FULL_PACKS + 2) {
                  recentFullCandidates.sort((a, b) => b.ts - a.ts);
                  recentFullCandidates.length = MAX_MEM_FULL_PACKS;
                }
              }
              cursor.continue();
            } else {
              const activeDuringHydrate = Array.from(_memFullPacks.values());
              const seenIds = new Set(metaList.map(m => m.id));
              activeDuringHydrate.forEach(p => {
                if (p && p.id && !seenIds.has(p.id)) {
                  metaList.push(buildPackMetaSummary(p, prevById.get(p.id), 0));
                  seenIds.add(p.id);
                }
              });
              metaList.sort((a, b) => (b.lastOpenedAt || b._savedAt || 0) - (a.lastOpenedAt || a._savedAt || 0));
              _packIndex = metaList.slice(0, MAX_STORED_PACKS);
              persistPackIndex();
              recentFullCandidates.sort((a, b) => b.ts - a.ts);
              _memFullPacks.clear();
              recentFullCandidates.slice(0, MAX_MEM_FULL_PACKS).forEach(x => putMemFullPack(x.pack));
              // Never evict a pack that was explicitly loaded on demand during boot while IDB was scanning!
              activeDuringHydrate.forEach(p => { if (p && p.id && !p._isMetaStub) putMemFullPack(p); });
              if (o.autoCleanDays && o.autoCleanDays > 0) {
                pruneExpiredStoredPacks(o.autoCleanDays).catch(() => {});
              }
              resolve(loadStoredPacks());
            }
          };
          req.onerror = () => resolve(loadStoredPacks());
        } catch (e) { resolve(loadStoredPacks()); }
      });
    });
  }

  function loadStoredPacks() {
    const idx = loadPackIndexSync();
    return idx.map(m => ensureLandmarkOverviewFloor(_memFullPacks.get(m.id) || m));
  }

  async function getStoredPackByIdAsync(packId) {
    if (!packId) return null;
    const hit = _memFullPacks.get(packId);
    if (hit && Array.isArray(hit.spots) && !hit._isMetaStub) {
      touchPackLastOpened(packId);
      return ensureLandmarkOverviewFloor(hit);
    }
    const fromIdb = await idbGetPackAsync(packId);
    if (fromIdb && Array.isArray(fromIdb.spots)) {
      ensureLandmarkOverviewFloor(fromIdb);
      putMemFullPack(fromIdb);
      touchPackLastOpened(packId);
      return fromIdb;
    }
    // Fallback if running without IndexedDB (legacy localStorage only)
    try {
      if (typeof localStorage !== "undefined") {
        const arr = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        const leg = Array.isArray(arr) ? arr.find(p => p && p.id === packId && Array.isArray(p.spots)) : null;
        if (leg) { ensureLandmarkOverviewFloor(leg); putMemFullPack(leg); touchPackLastOpened(packId); return leg; }
      }
    } catch (e) {}
    return null;
  }

  function touchPackLastOpened(packId) {
    if (!packId) return;
    const idx = loadPackIndexSync();
    const hit = idx.find(m => m && m.id === packId);
    if (hit) {
      hit.lastOpenedAt = Date.now();
      idx.sort((a, b) => (b.lastOpenedAt || b._savedAt || 0) - (a.lastOpenedAt || a._savedAt || 0));
      persistPackIndex();
    }
  }

  function setPackPinnedOffline(packId, pinned) {
    if (!packId) return false;
    const idx = loadPackIndexSync();
    const hit = idx.find(m => m && m.id === packId);
    if (!hit) return false;
    hit.pinnedOffline = Boolean(pinned);
    persistPackIndex();
    return true;
  }

  function getStoredPackSummaries() {
    const idx = loadPackIndexSync();
    let totalBytes = 0, pinnedCount = 0, unpinnedCount = 0;
    const packs = idx.map(m => {
      const b = Number(m.bytes || 0);
      totalBytes += b;
      if (m.pinnedOffline) pinnedCount++; else unpinnedCount++;
      return {
        id: m.id,
        name: m.name,
        sector: m.sector || "other",
        spotCount: Number(m.spotCount || 0),
        floorCount: Number(m.floorCount || 1),
        bytes: b,
        lastOpenedAt: m.lastOpenedAt || m._savedAt || 0,
        pinnedOffline: Boolean(m.pinnedOffline),
        inRam: _memFullPacks.has(m.id)
      };
    });
    return { packs, totalBytes, pinnedCount, unpinnedCount };
  }

  function trimInMemoryPacks(keepPackId) {
    let dropped = 0;
    for (const key of Array.from(_memFullPacks.keys())) {
      if (keepPackId && key === keepPackId) continue;
      _memFullPacks.delete(key);
      dropped++;
    }
    return dropped;
  }

  const LS_FALLBACK_MAX_BYTES = 450000;
  function persistLocalStorageFallbackIfNoIdb(pack) {
    if (_idbAvailable || typeof indexedDB !== "undefined" || typeof localStorage === "undefined") return false;
    try {
      const json = JSON.stringify([pack]);
      if (json.length <= LS_FALLBACK_MAX_BYTES) {
        localStorage.setItem(STORAGE_KEY, json);
        return true;
      }
    } catch (e) {}
    return false;
  }

  const _pendingIdbPutTimers = new Map();
  function estimatePackBytesFast(pack, prevBytes) {
    if (!pack || typeof pack !== "object") return Number(prevBytes || 0);
    const spotsN = Array.isArray(pack.spots) ? pack.spots.length : 0;
    let roomsN = 0, vertsN = 0, nodesN = 0, edgesN = 0;
    if (Array.isArray(pack.indoorFloors)) {
      for (let i = 0; i < pack.indoorFloors.length; i++) {
        const rms = pack.indoorFloors[i] && pack.indoorFloors[i].rooms;
        if (!Array.isArray(rms)) continue;
        roomsN += rms.length;
        for (let j = 0; j < rms.length; j++) {
          const p = rms[j] && rms[j].polygon;
          if (Array.isArray(p)) vertsN += p.length;
        }
      }
    }
    if (Array.isArray(pack.venueGraphs)) {
      for (let i = 0; i < pack.venueGraphs.length; i++) {
        const g = pack.venueGraphs[i];
        if (!g) continue;
        if (Array.isArray(g.nodes)) nodesN += g.nodes.length;
        if (Array.isArray(g.edges)) edgesN += g.edges.length;
      }
    }
    const est = 1800 + spotsN * 260 + roomsN * 240 + vertsN * 24 + nodesN * 240 + edgesN * 145;
    return Math.max(est, Number(prevBytes || 0) > 0 && spotsN === 0 ? Number(prevBytes) : est);
  }

  function saveStoredPack(pack, opts) {
    if (!pack || !pack.id) return false;
    try {
      const o = opts || {};
      const idx = loadPackIndexSync();
      const prevMeta = idx.find(m => m && m.id === pack.id) || null;
      const now = Date.now();
      const stamped = Object.assign({}, pack, { _savedAt: now, lastOpenedAt: now });
      const byteLen = Number(o.knownBytes || 0) > 0
        ? Number(o.knownBytes)
        : estimatePackBytesFast(stamped, prevMeta && prevMeta.bytes);
      const meta = buildPackMetaSummary(stamped, prevMeta, byteLen);
      const nextIdx = idx.filter(m => m && m.id !== pack.id && (!pack.sourceUrl || m.sourceUrl !== pack.sourceUrl));
      nextIdx.unshift(meta);
      // Evict oldest UNPINNED packs first if exceeding MAX_STORED_PACKS
      while (nextIdx.length > MAX_STORED_PACKS) {
        let evictAt = -1;
        for (let i = nextIdx.length - 1; i >= 0; i--) {
          if (!nextIdx[i].pinnedOffline) { evictAt = i; break; }
        }
        if (evictAt < 0) evictAt = nextIdx.length - 1;
        const dropped = nextIdx.splice(evictAt, 1)[0];
        if (dropped && dropped.id) {
          _memFullPacks.delete(dropped.id);
          idbDeletePackAsync(dropped.id);
        }
      }
      _packIndex = nextIdx;
      putMemFullPack(stamped);
      persistPackIndex();
      if (o.deferIdbWrite && typeof setTimeout === "function") {
        const prevT = _pendingIdbPutTimers.get(stamped.id);
        if (prevT) clearTimeout(prevT);
        _pendingIdbPutTimers.set(stamped.id, setTimeout(() => {
          _pendingIdbPutTimers.delete(stamped.id);
          const latest = _memFullPacks.get(stamped.id) || stamped;
          idbPutPackAsync(latest);
        }, 450));
      } else {
        const prevT = _pendingIdbPutTimers.get(stamped.id);
        if (prevT) { clearTimeout(prevT); _pendingIdbPutTimers.delete(stamped.id); }
        idbPutPackAsync(stamped);
      }
      persistLocalStorageFallbackIfNoIdb(stamped);
      return true;
    } catch (e) { return false; }
  }

  function removeStoredPack(packId) {
    try {
      const idx = loadPackIndexSync().filter(m => m && m.id !== packId);
      _packIndex = idx;
      _memFullPacks.delete(packId);
      persistPackIndex();
      idbDeletePackAsync(packId);
      try {
        if (typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY)) {
          const arr = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
          if (Array.isArray(arr)) {
            const f = arr.filter(p => p && p.id !== packId);
            if (f.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(f));
            else localStorage.removeItem(STORAGE_KEY);
          }
        }
      } catch (e) {}
      return true;
    } catch (e) { return false; }
  }

  async function clearUnpinnedStoredPacks() {
    const idx = loadPackIndexSync();
    const toRemove = idx.filter(m => m && !m.pinnedOffline);
    for (const m of toRemove) {
      _memFullPacks.delete(m.id);
      await idbDeletePackAsync(m.id);
    }
    _packIndex = idx.filter(m => m && m.pinnedOffline);
    persistPackIndex();
    return toRemove.length;
  }

  async function pruneExpiredStoredPacks(maxAgeDays) {
    const days = Math.max(1, Number(maxAgeDays) || 30);
    const cutoff = Date.now() - days * 86400 * 1000;
    const idx = loadPackIndexSync();
    const expired = idx.filter(m => m && !m.pinnedOffline && (m.lastOpenedAt || m._savedAt || 0) > 0 && (m.lastOpenedAt || m._savedAt || 0) < cutoff);
    if (!expired.length) return 0;
    for (const m of expired) {
      _memFullPacks.delete(m.id);
      await idbDeletePackAsync(m.id);
    }
    const expSet = new Set(expired.map(m => m.id));
    _packIndex = idx.filter(m => m && !expSet.has(m.id));
    persistPackIndex();
    return expired.length;
  }

  async function clearAllStoredPacks() {
    _memFullPacks.clear();
    _packIndex = [];
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(INDEX_KEY);
      }
    } catch (e) {}
    try {
      if (_idbPromise) {
        const db = await _idbPromise.catch(() => null);
        if (db && typeof db.close === "function") db.close();
        _idbPromise = null;
      }
      if (typeof indexedDB !== "undefined") {
        await new Promise(resolve => {
          const timer = setTimeout(resolve, 1200);
          try {
            const req = indexedDB.deleteDatabase(IDB_NAME);
            req.onsuccess = req.onerror = req.onblocked = () => { clearTimeout(timer); resolve(); };
          } catch (e) { clearTimeout(timer); resolve(); }
        });
      }
    } catch (e) {}
    return true;
  }

  function findStoredPackBySourceUrl(sourceUrl) {
    if (!sourceUrl) return null;
    return loadStoredPacks().find(p => p.sourceUrl === sourceUrl) || null;
  }

  function getMergedStoredPacksData() {
    const packs = loadStoredPacks();
    const spots = [];
    const graphs = [];
    const indoorFloors = [];
    const seen = new Set();
    for (const p of packs) {
      for (const s of (p.spots || [])) {
        const key = (s.canonicalCode || s.code) + "|" + (s.accessTier || "public");
        if (seen.has(key)) continue;
        seen.add(key);
        spots.push(s);
      }
      for (const g of (p.venueGraphs || [])) graphs.push(g);
      for (const fl of (p.indoorFloors || [])) {
        indoorFloors.push(Object.assign({}, fl, { packId: p.id, packName: p.name }));
      }
    }
    return { packs, spots, venueGraphs: graphs, indoorFloors };
  }

  const normLiftShaftName = (raw) => {
    const s = String(raw || "")
      .replace(/\s*\([^)]*\)\s*/g, " ")
      .replace(/\b(?:floor|fl\.?|level|lvl\.?)\s*[a-z0-9.\-]+\b/gi, " ")
      .replace(/\b(?:ground|basement|mezzanine|upper|lower)\b/gi, " ")
      .replace(/\b(?:u\d+(?:\.\d+)?|d\d+(?:\.\d+)?|b\d+|l\d+)\b/gi, " ")
      .replace(/[^a-z0-9]+/gi, " ")
      .trim()
      .toLowerCase();
    if (!s || /^(?:passenger\s+)?(?:lifts?|elevators?|vertical\s+lift)$/.test(s)) return "";
    return s;
  };

  // Links that the graph repair or the map builder invented before GRAPH_HEAL_REV 35 were saved as step-free, although nobody
  // checked them. Returns a copy marked as unverified, or the same edge when it does not look invented.
  // Repairs up to 38 m only close gaps inside a mapped corridor, so they keep their status.
  function markInventedLink(e, a, b, distM, builtByAi) {
    if (e.stepFreeConfirmed === true || e.unverifiedBridge || e.inferredShaft || e.unverifiedConnector || e.stepFree === false) return e;
    const type = String(e.type || e.kind || "corridor").toLowerCase();
    const unverified = { stepFree: undefined, accessibility: Object.assign({}, e.accessibility, { stepFree: "unknown" }) };
    if (type === "corridor") {
      const label = String(e.label || "");
      const invented = label === "Outdoor Walkway" ||
        ((label === "Walkway" || label === "Lift Lobby" || label === "Car Park Walkway") && distM > 38) ||
        (builtByAi && / Walkway$/.test(label) && label !== "Interior Walkway" && distM > 38) ||
        (builtByAi && (label === "Pedestrian Link" || label === "Car Park Pedestrian Exit"));
      return invented ? Object.assign({}, e, unverified, { unverifiedBridge: true }) : e;
    }
    if ((type === "lift" || type === "passenger_lift") && a.kind === "lift" && b.kind === "lift" && a.floor !== b.floor) {
      const nameA = normLiftShaftName(a.node.label), nameB = normLiftShaftName(b.node.label);
      if (nameA !== nameB && (nameA && nameB || distM > 4.5)) return Object.assign({}, e, unverified, { inferredShaft: true });
    }
    return e;
  }

  // === INDOORSTEP_HEALER_SPLIT_START ===
  // Geometric wall-aware graph healer (Pass A-H, ~139 KB raw). Code-split into bundles/pack-healer.<hash>.min.js
  // on production /app so server-published pre-healed packs never download or parse it on mobile!
  function healVenueGraphGeometry(ctx) {
    const {
      CP, rawObj, indoorFloors, gNodes, gEdges, nodeMetaMap, edgeKeySet,
      pushCleanEdge, normalizeAccessTier, parseFloorOrder, shortFloorLabel, normLiftShaftName
    } = ctx;
        const sameFlAdj = new Map();
        for (const nid of nodeMetaMap.keys()) sameFlAdj.set(nid, []);
        for (const e of gEdges) {
          const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
          if (ma && mb && ma.floor === mb.floor) {
            sameFlAdj.get(ma.id).push(mb.id);
            sameFlAdj.get(mb.id).push(ma.id);
          }
        }
        const rawOutagesHeal = (rawObj && rawObj.outages && typeof rawObj.outages === "object") ? rawObj.outages : null;
        const healOutageIdSet = new Set();
        const addHealOutageKey = (v) => {
          const s = String(v || "").trim().toLowerCase();
          if (!s) return;
          healOutageIdSet.add(s);
          const base = s.replace(/\s*\([^)]*\)\s*$/, "").trim();
          if (base && base.length >= 3) healOutageIdSet.add(base);
        };
        if (rawOutagesHeal) {
          for (const arr of [rawOutagesHeal.lifts, rawOutagesHeal.escalators, rawOutagesHeal.stairs, rawOutagesHeal.closedRooms]) {
            if (Array.isArray(arr)) arr.forEach(addHealOutageKey);
          }
        }
        const healOutageEdgeSet = new Set(Array.isArray(rawOutagesHeal && rawOutagesHeal.corridors) ? rawOutagesHeal.corridors.map(x => String(x || "").trim().toLowerCase()).filter(Boolean) : []);
        const isHealForbiddenNode = (m) => {
          if (!m || !m.node) return true;
          const n = m.node;
          if (n.blocked === true || n.publicAccess === false || (n.accessibility && n.accessibility.publicAccess === false)) return true;
          const k = String(n.kind || m.kind || "").toLowerCase();
          if (k === "fire_exit" || k === "emergency_exit" || n.emergencyOnly === true || n.alarmed === true) return true;
          const pd = String(n.portalDirection || "").toLowerCase();
          if (pd === "exit_only" || pd === "entry_only") return true;
          const stTop = String(n.status || "").toLowerCase();
          const stAcc = String((n.accessibility && n.accessibility.status) || "").toLowerCase();
          if (/^(?:out_of_service|closed|restricted|unavailable|broken)$/.test(stTop) || /^(?:out_of_service|closed|restricted|unavailable|broken)$/.test(stAcc)) return true;
          if (healOutageIdSet.size) {
            const ks = [m.id, n.id, n.code, n.origCode, n.label];
            for (const kv of ks) {
              if (!kv) continue;
              const sl = String(kv).trim().toLowerCase();
              if (healOutageIdSet.has(sl)) return true;
              const base = sl.replace(/\s*\([^)]*\)\s*$/, "").trim();
              if (base && base.length >= 3 && healOutageIdSet.has(base)) return true;
            }
          }
          return false;
        };
        const liftMetas = Array.from(nodeMetaMap.values()).filter(m => m.kind === "lift");
        for (const lm of liftMetas) {
          if (isHealForbiddenNode(lm)) continue;
          const lmTier = normalizeAccessTier(lm.node && lm.node.accessTier);
          const nbrs = sameFlAdj.get(lm.id) || [];
          const hasCleanNbr = nbrs.some(nid => {
            const nm = nodeMetaMap.get(nid);
            return nm && nm.kind !== "escalator" && nm.kind !== "stairs";
          });
          if (!hasCleanNbr && nbrs.length) {
            const added = new Set();
            for (const escId of nbrs) {
              for (const hopId of (sameFlAdj.get(escId) || [])) {
                if (hopId === lm.id || added.has(hopId)) continue;
                const hm = nodeMetaMap.get(hopId);
                if (!hm || hm.kind === "escalator" || hm.kind === "stairs" || isHealForbiddenNode(hm)) continue;
                if (normalizeAccessTier(hm.node && hm.node.accessTier) !== lmTier) continue;
                added.add(hopId);
                pushCleanEdge({ from: lm.id, to: hopId, type: "corridor", label: "Lift Lobby", stepFree: true, kind: "corridor", accessTier: lmTier });
                if (added.size >= 6) break;
              }
              if (added.size >= 6) break;
            }
          }
        }
        // Connect co-located lift landings across consecutive floors directly (prevents exiting lift on mid-floors to cross escalators!),
        // ONLY when lifts share the same explicit name (<= 15 m) OR at least one is generic/unnamed and directly stacked (<= 4.5 m),
        // and always mark inferred shafts unverified so they are never falsely stamped "Verified Step-Free".
        for (let i = 0; i < liftMetas.length; i++) {
          for (let j = i + 1; j < liftMetas.length; j++) {
            const a = liftMetas[i], b = liftMetas[j];
            if (Math.abs(a.order - b.order) !== 1) continue;
            if (isHealForbiddenNode(a) || isHealForbiddenNode(b)) continue;
            const aTier = normalizeAccessTier(a.node && a.node.accessTier);
            const bTier = normalizeAccessTier(b.node && b.node.accessTier);
            if (aTier !== bTier) continue;
            const dM = CP.haversineMeters ? CP.haversineMeters(a.lat, a.lon, b.lat, b.lon) : 999;
            const nameA = normLiftShaftName(a.node && a.node.label);
            const nameB = normLiftShaftName(b.node && b.node.label);
            const bothNamed = Boolean(nameA && nameB);
            if (bothNamed && nameA !== nameB) continue;
            const maxShaftM = (bothNamed && nameA === nameB) ? 15 : 4.5;
            if (dM <= maxShaftM) {
              pushCleanEdge({
                from: a.order < b.order ? a.id : b.id,
                to: a.order < b.order ? b.id : a.id,
                type: "lift",
                label: (a.node.label || "").replace(/\s*\([^)]*\)\s*$/, "") || "Passenger Lift",
                kind: "passenger_lift",
                inferredShaft: true,
                accessibility: { stepFree: "unknown", kind: "passenger_lift" },
                accessTier: aTier
              });
            }
          }
        }
        // Build floorplan shell index per floor from the HEALED indoorFloors (not stale rawObj.indoorFloors!)
        // so graph healing respects healed room coordinates/codes and skips wall-blind healing on lazy manifest floors.
        const rawFloorsForShells = Array.isArray(indoorFloors) ? indoorFloors : [];
        const lazyFloorsSet = new Set(rawFloorsForShells.filter(rf => rf && rf.lazy).map(rf => String(rf.floor || "U0").toUpperCase()));
        const shellsByFl = new Map();
        const shellMetaByFl = new Map();
        const ptInRing = (lon, lat, ring) => {
          let inside = false;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
            if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
          }
          return inside;
        };
        const distPtToRingM = (lon, lat, ring) => {
          const cosLat = Math.cos(lat * Math.PI / 180) || 1;
          const mLon = 111320 * cosLat, mLat = 111320;
          let best = Infinity;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const ax = (ring[j][0] - lon) * mLon, ay = (ring[j][1] - lat) * mLat;
            const bx = (ring[i][0] - lon) * mLon, by = (ring[i][1] - lat) * mLat;
            const dx = bx - ax, dy = by - ay;
            const len2 = dx * dx + dy * dy;
            let t = len2 > 1e-9 ? (-(ax * dx + ay * dy) / len2) : 0;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            const d = Math.hypot(ax + dx * t, ay + dy * t);
            if (d < best) best = d;
          }
          return best;
        };
        const isSurfaceParkingRoom = (cat, name) => cat === "parking" && !/\b(?:multi[\s-]*storey|multi[\s-]*story|multi[\s-]*level|garage|deck|tower|underground|basement|covered|parkade|structured|mscp)\b/i.test(String(name || ""));
        const isLinkRoomName = (name) => /\b(?:link\s*corridor|walkway|skybridge|footbridge|bridge|concourse|stairs|staircase|passage|arcade|atrium)\b/i.test(String(name || ""));
        const polySpanMeters = (ring) => {
          let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
          for (const p of ring) {
            if (p[0] < minLon) minLon = p[0];
            if (p[0] > maxLon) maxLon = p[0];
            if (p[1] < minLat) minLat = p[1];
            if (p[1] > maxLat) maxLat = p[1];
          }
          const midLat = (minLat + maxLat) * 0.5;
          const mLon = 111320 * (Math.cos(midLat * Math.PI / 180) || 1);
          return Math.hypot((maxLon - minLon) * mLon, (maxLat - minLat) * 111320);
        };
        const buildingEntriesByFl = new Map();
        const rawRoomCountByFl = new Map();
        const roomPolyByCode = new Map();
        const corrPolyCountByFl = new Map();
        const corrPolysByFl = new Map();
        const RETAIL_WALL_CATS = new Set(["shop", "dining", "cafe", "restaurant", "cinema", "pharmacy", "bank", "office", "anchor", "department_store", "kiosk", "supermarket", "health", "services", "entertainment"]);
        const NON_WALL_WALKABLE_CATS = new Set(["shell", "corridor", "skybridge", "entrance", "exit", "gate", "lobby", "atrium", "foyer", "concourse", "walkway", "plaza", "courtyard", "forecourt", "lift", "elevator", "escalator", "stairs", "ramp", "transit"]);
        const ringAreaM2 = (ring) => {
          if (!Array.isArray(ring) || ring.length < 4) return 0;
          const lat0 = ring[0][1];
          const mLon = 111320 * (Math.cos(lat0 * Math.PI / 180) || 1), mLat = 111320;
          let a = 0;
          for (let i = 0; i < ring.length - 1; i++) {
            a += (ring[i][0] * mLon) * (ring[i + 1][1] * mLat) - (ring[i + 1][0] * mLon) * (ring[i][1] * mLat);
          }
          return Math.abs(a) * 0.5;
        };
        for (const rf of rawFloorsForShells) {
          if (!rf || !Array.isArray(rf.rooms)) continue;
          const fk = String(rf.floor || "U0").toUpperCase();
          rawRoomCountByFl.set(fk, (rawRoomCountByFl.get(fk) || 0) + rf.rooms.length);
          for (const rm of rf.rooms) {
            if (!rm || !Array.isArray(rm.polygon) || rm.polygon.length < 4) continue;
            const cat = String(rm.category || "").toLowerCase();
            if (cat === "shell") {
              if (!shellsByFl.has(fk)) shellsByFl.set(fk, []);
              shellsByFl.get(fk).push(rm.polygon);
              if (!shellMetaByFl.has(fk)) shellMetaByFl.set(fk, []);
              shellMetaByFl.get(fk).push({ poly: rm.polygon, name: String(rm.name || rm.label || "") });
            } else if (cat === "corridor") {
              corrPolyCountByFl.set(fk, (corrPolyCountByFl.get(fk) || 0) + 1);
              let cMinLon = Infinity, cMaxLon = -Infinity, cMinLat = Infinity, cMaxLat = -Infinity;
              for (let pi = 0; pi < rm.polygon.length; pi++) {
                const pt = rm.polygon[pi];
                if (pt[0] < cMinLon) cMinLon = pt[0]; if (pt[0] > cMaxLon) cMaxLon = pt[0];
                if (pt[1] < cMinLat) cMinLat = pt[1]; if (pt[1] > cMaxLat) cMaxLat = pt[1];
              }
              let cPerimM = 0;
              if (CP.haversineMeters) {
                for (let pi = 0; pi < rm.polygon.length - 1; pi++) {
                  cPerimM += CP.haversineMeters(rm.polygon[pi][1], rm.polygon[pi][0], rm.polygon[pi + 1][1], rm.polygon[pi + 1][0]);
                }
              }
              const cAreaM2 = ringAreaM2(rm.polygon);
              if (!corrPolysByFl.has(fk)) corrPolysByFl.set(fk, []);
              corrPolysByFl.get(fk).push({
                id: String(rm.id || ""),
                name: String(rm.name || ""),
                poly: rm.polygon,
                minLon: cMinLon, maxLon: cMaxLon, minLat: cMinLat, maxLat: cMaxLat,
                areaM2: cAreaM2,
                perimM: cPerimM,
                wEst: cPerimM > 0 ? (2 * cAreaM2 / cPerimM) : 0
              });
            } else {
              const spanM = polySpanMeters(rm.polygon);
              let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
              for (let pi = 0; pi < rm.polygon.length; pi++) {
                const pt = rm.polygon[pi];
                if (pt[0] < minLon) minLon = pt[0];
                if (pt[0] > maxLon) maxLon = pt[0];
                if (pt[1] < minLat) minLat = pt[1];
                if (pt[1] > maxLat) maxLat = pt[1];
              }
              const isWall = rm.geometrySource !== "point" && !NON_WALL_WALKABLE_CATS.has(cat) && !isSurfaceParkingRoom(cat, rm.name) && (RETAIL_WALL_CATS.has(cat) || !isLinkRoomName(rm.name));
              const entry = { poly: rm.polygon, name: String(rm.name || ""), cat, isWall, spanM, minLon, maxLon, minLat, maxLat };
              if (!buildingEntriesByFl.has(fk)) buildingEntriesByFl.set(fk, []);
              buildingEntriesByFl.get(fk).push(entry);
              if (rm.code && rm.geometrySource !== "point") {
                try {
                  const d = CP.decode(rm.code);
                  roomPolyByCode.set(d.canonicalCode || d.code, entry);
                } catch (e) {}
              }
            }
          }
        }
        // Demote whole-venue / concourse container polygons erroneously tagged as "anchor"/"room"/"shop"
        // (e.g. OSM outer mall footprint "The Marlands" covering 101% of its shell, or a concourse wing enclosing >= 5 public corridor nodes!).
        // On multi-building campuses (2+ distinct building shells), NEVER demote standalone hospital/campus wings, AND include
        // unnamed non-link campus building shells as solid walls so outdoor walkways never slice straight across buildings!
        for (const [fk, flSh] of shellsByFl.entries()) {
          if (!Array.isArray(flSh) || flSh.length < 2) continue;
          const flShAreasAll = flSh.map(ringAreaM2);
          const flTotalShAreaAll = flShAreasAll.reduce((s, a) => s + a, 0);
          const metaList = shellMetaByFl.get(fk) || [];
          if (!buildingEntriesByFl.has(fk)) buildingEntriesByFl.set(fk, []);
          const bEnts = buildingEntriesByFl.get(fk);
          for (let si = 0; si < metaList.length; si++) {
            const sm = metaList[si];
            if (!sm || !Array.isArray(sm.poly) || sm.poly.length < 4 || isLinkRoomName(sm.name)) continue;
            const sa = flShAreasAll[si] || 0;
            if (sa < 35 || (flTotalShAreaAll > 0 && sa >= flTotalShAreaAll * 0.60)) continue;
            let sMinLon = Infinity, sMaxLon = -Infinity, sMinLat = Infinity, sMaxLat = -Infinity;
            for (let pi = 0; pi < sm.poly.length; pi++) {
              const pt = sm.poly[pi];
              if (pt[0] < sMinLon) sMinLon = pt[0]; if (pt[0] > sMaxLon) sMaxLon = pt[0];
              if (pt[1] < sMinLat) sMinLat = pt[1]; if (pt[1] > sMaxLat) sMaxLat = pt[1];
            }
            bEnts.push({
              poly: sm.poly, name: sm.name || "Building", cat: "campus_building", isWall: true, fromCampusShell: true,
              spanM: polySpanMeters(sm.poly), minLon: sMinLon, maxLon: sMaxLon, minLat: sMinLat, maxLat: sMaxLat
            });
          }
        }
        for (const [fk, entries] of buildingEntriesByFl.entries()) {
          const flSh = shellsByFl.get(fk) || [];
          const flShAreas = flSh.map(ringAreaM2);
          const flTotalShArea = flShAreas.reduce((s, a) => s + a, 0);
          const isMultiBldgFl = flSh.length >= 2;
          const flCorrPts = [];
          for (const m of nodeMetaMap.values()) {
            if (m && m.floor === fk && m.kind === "corridor") flCorrPts.push(m);
          }
          for (const ent of entries) {
            if (!ent.isWall) continue;
            const entArea = ringAreaM2(ent.poly);
            const isWholeVenueContainer = isMultiBldgFl
              ? (flTotalShArea > 0 && entArea >= flTotalShArea * 0.60)
              : ((flTotalShArea > 0 && entArea >= flTotalShArea * 0.60) || flShAreas.some(sa => sa > 500 && entArea >= sa * 0.60));
            if (isWholeVenueContainer) {
              ent.isWall = false;
              continue;
            }
            if (flCorrPts.length >= 5) {
              let insideCorrs = 0;
              for (const cm of flCorrPts) {
                if (cm.lon >= ent.minLon && cm.lon <= ent.maxLon && cm.lat >= ent.minLat && cm.lat <= ent.maxLat && ptInRing(cm.lon, cm.lat, ent.poly)) {
                  if (++insideCorrs >= 5) break;
                }
              }
              if (insideCorrs >= 5) ent.isWall = false;
            }
          }
        }
        // Fallback for legacy cached lazy manifests where upper/basement floors were saved with lazy:true & rooms:[] (0 shells):
        // if Ground (U0) has ONE single building shell, inherit it for lazy floors so same-shell healing never stalls!
        const u0SingleShell = (shellsByFl.get("U0") && shellsByFl.get("U0").length === 1) ? shellsByFl.get("U0")[0] : null;
        if (u0SingleShell) {
          for (const rf of rawFloorsForShells) {
            if (!rf || !rf.lazy) continue;
            const fk = String(rf.floor || "U0").toUpperCase();
            if (!shellsByFl.has(fk) || shellsByFl.get(fk).length === 0) {
              shellsByFl.set(fk, [u0SingleShell]);
            }
          }
        }
        const resolveNodeShellIdx = (m) => {
          const flShells = shellsByFl.get(m.floor) || [];
          if (!flShells.length) return -1;
          for (let si = 0; si < flShells.length; si++) {
            if (ptInRing(m.lon, m.lat, flShells[si])) return si;
          }
          if (flShells.length === 1) {
            return distPtToRingM(m.lon, m.lat, flShells[0]) <= 45 ? 0 : -1;
          }
          // Multi-wing / multi-building floor: only snap near-boundary nodes with clear separation from other wings!
          let bestIdx = -1, bestD = Infinity, secondD = Infinity;
          for (let si = 0; si < flShells.length; si++) {
            const d = distPtToRingM(m.lon, m.lat, flShells[si]);
            if (d < bestD) { secondD = bestD; bestD = d; bestIdx = si; }
            else if (d < secondD) { secondD = d; }
          }
          return (bestD <= 8 && secondD >= 25) ? bestIdx : -1;
        };
        const isVertKind = k => k === "lift" || k === "escalator" || k === "stairs";
        const isNonSfVertKind = k => k === "escalator" || k === "stairs";
        const distNodesM = (a, b) => CP.haversineMeters ? CP.haversineMeters(a.lat, a.lon, b.lat, b.lon) : 999;

        const spotCatByCode = new Map();
        if (rawObj && Array.isArray(rawObj.spots)) {
          for (const sp of rawObj.spots) {
            if (!sp || !sp.code || !sp.category) continue;
            const cLow = String(sp.category).toLowerCase();
            spotCatByCode.set(String(sp.code), cLow);
            try { const ds = CP.decode(sp.code); if (ds && ds.canonicalCode) spotCatByCode.set(ds.canonicalCode, cLow); } catch (_) {}
          }
        }
        const PUBLIC_ENT_LBL_RE = /\b(?:main|north|south|east|west|central|car\s*park|station|terminal|atrium|lobby|plaza|gate|concourse)\b/i;
        const allMetasByFloor = new Map();
        for (const m of nodeMetaMap.values()) {
          m.shellIdx = resolveNodeShellIdx(m);
          const codeEntry = m.node && m.node.code ? roomPolyByCode.get(m.node.code) : null;
          m.cat = String(
            (m.node && m.node.category) ||
            (codeEntry && codeEntry.cat) ||
            (m.node && m.node.code && spotCatByCode.get(m.node.code)) ||
            ""
          ).toLowerCase();
          if (codeEntry && codeEntry.isWall !== false) {
            m.roomPoly = codeEntry.poly;
            m.roomSpanM = codeEntry.spanM;
          } else if (m.kind !== "corridor") {
            const flEntries = buildingEntriesByFl.get(m.floor) || [];
            for (const be of flEntries) {
              if (be.isWall && m.lon >= be.minLon && m.lon <= be.maxLon && m.lat >= be.minLat && m.lat <= be.maxLat && ptInRing(m.lon, m.lat, be.poly)) {
                m.roomPoly = be.poly;
                m.roomSpanM = be.spanM;
                if (!m.cat && be.cat) m.cat = String(be.cat).toLowerCase();
                break;
              }
            }
          }
          m.insideRetailWall = false;
          if (m.kind === "entrance" || m.kind === "exit" || m.kind === "gate" || m.kind === "doorway" || m.kind === "door") {
            const flEntriesE = buildingEntriesByFl.get(m.floor) || [];
            const isBareEntLbl = !PUBLIC_ENT_LBL_RE.test(String((m.node && m.node.label) || ""));
            for (const be of flEntriesE) {
              if (!be.isWall || !RETAIL_WALL_CATS.has(be.cat)) continue;
              if (m.lon >= be.minLon && m.lon <= be.maxLon && m.lat >= be.minLat && m.lat <= be.maxLat && ptInRing(m.lon, m.lat, be.poly)) {
                m.insideRetailWall = true;
                break;
              }
              // OSM shop doors sit on polygon edges and quantize ±1.5 m: catch bare "Entrance" doors within 2.0 m of a shop wall!
              if (isBareEntLbl && distPtToRingM(m.lon, m.lat, be.poly) <= 2.0) {
                m.insideRetailWall = true;
                break;
              }
            }
          }
          if (!allMetasByFloor.has(m.floor)) allMetasByFloor.set(m.floor, []);
          allMetasByFloor.get(m.floor).push(m);
        }

        // Pre-Pass Service-Alley Neutralizer:
        // Legacy OSM imports pulled private/staff/fire-escape back-of-house service corridors ("indoor=corridor" with access=private)
        // as narrow closed "Central Concourse" polygons (wEst <= 4.6 m) winding behind retail blocks with ZERO overlap with real
        // "Mall Corridor" walkways and ZERO public named entrances. Neutralize those non-public alleys BEFORE routing/healing so
        // shops never exit out their back wall into non-existent public corridors (e.g. Swindon Bedeck/Samsonite/Skopes/Crocs/GANT).
        const serviceAlleyNodeIds = new Set();
        for (const [flKey, flCorrPolys] of corrPolysByFl.entries()) {
          const flShells = shellsByFl.get(flKey) || [];
          if (!flShells.length || flCorrPolys.length < 3) continue;
          const realMcPolys = flCorrPolys.filter(cp => !/^central concourse$/i.test(String(cp.name || "").trim()));
          if (realMcPolys.length < 2) continue;
          const flMetas = allMetasByFloor.get(flKey) || [];
          const flCorrMetas = flMetas.filter(m => m && m.kind === "corridor");
          const flPubEnts = flMetas.filter(m => m && (m.kind === "entrance" || m.kind === "exit") && PUBLIC_ENT_LBL_RE.test(String((m.node && m.node.label) || "")));
          const flFireExits = flMetas.filter(m => m && (String(m.kind || "").toLowerCase() === "fire_exit" || String(m.cat || "") === "fire_exit" || /\b(?:fire[\s-]*exit|emergency[\s-]*exit)\b/i.test(String((m.node && m.node.label) || ""))));
          const flToiletsAndVerts = flMetas.filter(m => m && (isVertKind(m.kind) || m.cat === "toilet" || m.cat === "accessible_toilet" || /\b(?:toilet|restroom|wc)\b/i.test(String((m.node && m.node.label) || ""))));
          const alleyPolys = [];
          const keptPolys = [];
          for (const cp of flCorrPolys) {
            const isCC = /^central concourse$/i.test(String(cp.name || "").trim());
            if (!isCC || !cp.poly || cp.poly.length < 4 || cp.wEst <= 0 || cp.wEst > 4.6) {
              keptPolys.push(cp);
              continue;
            }
            // Check centroid inside building shell
            let sumLon = 0, sumLat = 0;
            for (const pt of cp.poly) { sumLon += pt[0]; sumLat += pt[1]; }
            const cLon = sumLon / cp.poly.length, cLat = sumLat / cp.poly.length;
            const inSh = flShells.some(sh => ptInRing(cLon, cLat, sh));
            if (!inSh) { keptPolys.push(cp); continue; }
            const nodesInCp = flCorrMetas.filter(m => m.lon >= cp.minLon && m.lon <= cp.maxLon && m.lat >= cp.minLat && m.lat <= cp.maxLat && ptInRing(m.lon, m.lat, cp.poly));
            const alsoInMc = nodesInCp.filter(m => realMcPolys.some(mc => m.lon >= mc.minLon && m.lon <= mc.maxLon && m.lat >= mc.minLat && m.lat <= mc.maxLat && ptInRing(m.lon, m.lat, mc.poly))).length;
            const hasPubEnt = flPubEnts.some(pe => ptInRing(pe.lon, pe.lat, cp.poly) || distPtToRingM(pe.lon, pe.lat, cp.poly) <= 3.5);
            const hasFireExit = flFireExits.some(fe => ptInRing(fe.lon, fe.lat, cp.poly) || distPtToRingM(fe.lon, fe.lat, cp.poly) <= 5.0);
            const servesToiletOrVert = flToiletsAndVerts.some(tv => ptInRing(tv.lon, tv.lat, cp.poly) || distPtToRingM(tv.lon, tv.lat, cp.poly) <= 4.0);
            const isSmallToiletHall = cp.areaM2 <= 90 && cp.perimM < 90 && servesToiletOrVert;
            const isAlleyShape = cp.perimM >= 100 || hasFireExit || (cp.areaM2 <= 80 && nodesInCp.length >= 1);
            if (alsoInMc === 0 && !hasPubEnt && !isSmallToiletHall && isAlleyShape) {
              alleyPolys.push({ cp, nodesInCp });
            } else {
              keptPolys.push(cp);
            }
          }
          if (alleyPolys.length) {
            corrPolysByFl.set(flKey, keptPolys);
            corrPolyCountByFl.set(flKey, keptPolys.length);
            for (const { nodesInCp } of alleyPolys) {
              for (const m of nodesInCp) {
                const nearRealMc = realMcPolys.some(mc => ptInRing(m.lon, m.lat, mc.poly) || distPtToRingM(m.lon, m.lat, mc.poly) <= 2.2);
                if (!nearRealMc) serviceAlleyNodeIds.add(m.id);
              }
            }
            // Also catch boundary-quantized "Central Concourse" corridor nodes (e.g. c_U0_118, c_U0_113, c_U0_128) sitting <= 2.5 m
            // of a confirmed service alley and > 3.0 m outside every real Mall Corridor polygon!
            for (const m of flCorrMetas) {
              if (serviceAlleyNodeIds.has(m.id)) continue;
              const lbl = String((m.node && m.node.label) || "").trim();
              if (!/^central concourse$/i.test(lbl) && !/^tj_/.test(m.id)) continue;
              const nearRealMc = realMcPolys.some(mc => ptInRing(m.lon, m.lat, mc.poly) || distPtToRingM(m.lon, m.lat, mc.poly) <= 3.0);
              if (nearRealMc) continue;
              const nearAlley = alleyPolys.some(({ cp }) => distPtToRingM(m.lon, m.lat, cp.poly) <= 2.5);
              if (nearAlley) serviceAlleyNodeIds.add(m.id);
            }
          }
        }
        if (serviceAlleyNodeIds.size) {
          for (const sid of serviceAlleyNodeIds) {
            const m = nodeMetaMap.get(sid);
            if (m && m.node) {
              m.isServiceAlley = true;
              m.node.blocked = true;
              m.node.publicAccess = false;
            }
          }
          for (let ei = gEdges.length - 1; ei >= 0; ei--) {
            const e = gEdges[ei];
            if (!e) continue;
            if (serviceAlleyNodeIds.has(String(e.from)) || serviceAlleyNodeIds.has(String(e.to))) {
              gEdges.splice(ei, 1);
            }
          }
          // Rebuild sameFlAdj and edgeKeySet after removing service-alley edges
          for (const [k, arr] of sameFlAdj.entries()) {
            const filt = arr.filter(id => !serviceAlleyNodeIds.has(id));
            sameFlAdj.set(k, filt);
          }
          edgeKeySet.clear();
          for (const e of gEdges) {
            if (!e) continue;
            const fa = String(e.from), fb = String(e.to), et = String(e.type || "corridor");
            edgeKeySet.add((fa < fb ? (fa + "|" + fb) : (fb + "|" + fa)) + "|" + et);
          }
        }

        const segCrossesWallPolys = (a, b, flWalls, skipPolyA, skipPolyB) => {
          if (!flWalls || !flWalls.length) return false;
          const aIsCorr = a.kind === "corridor";
          const bIsCorr = b.kind === "corridor";
          const aPolys = new Set();
          const bPolys = new Set();
          if (!aIsCorr && skipPolyA) aPolys.add(skipPolyA);
          if (!bIsCorr && skipPolyB) bPolys.add(skipPolyB);
          // Collect ALL containing/overlapping polygons ONLY for non-corridor endpoints (e.g. stacked OSM footprints like Vue above PizzaExpress!).
          // Corridor nodes NEVER get wall-polygon exemptions so a trapped corridor node inside a shop cannot cut straight through that shop!
          for (const w of flWalls) {
            if (!aIsCorr && a.lon >= w.minLon && a.lon <= w.maxLon && a.lat >= w.minLat && a.lat <= w.maxLat && ptInRing(a.lon, a.lat, w.poly)) aPolys.add(w.poly);
            if (!bIsCorr && b.lon >= w.minLon && b.lon <= w.maxLon && b.lat >= w.minLat && b.lat <= w.maxLat && ptInRing(b.lon, b.lat, w.poly)) bPolys.add(w.poly);
          }
          // Direct room-to-room chords between two disjoint tenant polygons always cross a shared/intervening wall!
          if (!aIsCorr && !bIsCorr && aPolys.size > 0 && bPolys.size > 0) {
            let sharesPoly = false;
            for (const ap of aPolys) { if (bPolys.has(ap)) { sharesPoly = true; break; } }
            if (!sharesPoly) return true;
          }
          const minSLon = a.lon < b.lon ? a.lon : b.lon;
          const maxSLon = a.lon > b.lon ? a.lon : b.lon;
          const minSLat = a.lat < b.lat ? a.lat : b.lat;
          const maxSLat = a.lat > b.lat ? a.lat : b.lat;
          const segDx = b.lon - a.lon, segDy = b.lat - a.lat;
          const segLenM = Math.max(0.01, distNodesM(a, b));
          const minInteriorT = Math.min(0.20, 0.35 / segLenM);
          for (const w of flWalls) {
            const aInW = aPolys.has(w.poly);
            const bInW = bPolys.has(w.poly);
            if (aInW && bInW) continue;
            if (maxSLon < w.minLon || minSLon > w.maxLon || maxSLat < w.minLat || minSLat > w.maxLat) continue;
            const ring = w.poly;
            // Exact parametric crossings of segment a->b against every polygon ring edge
            const ts = [];
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
              const rx = ring[i][0] - ring[j][0], ry = ring[i][1] - ring[j][1];
              const denom = segDx * ry - segDy * rx;
              if (Math.abs(denom) < 1e-15) continue;
              const qpx = ring[j][0] - a.lon, qpy = ring[j][1] - a.lat;
              const t = (qpx * ry - qpy * rx) / denom;
              if (t <= 1e-4 || t >= 1 - 1e-4) continue;
              const u = (qpx * segDy - qpy * segDx) / denom;
              if (u < -1e-6 || u > 1 + 1e-6) continue;
              ts.push(t);
            }
            if (ts.length) {
              ts.sort((x, y) => x - y);
              // Test consecutive spans for real interior penetration >= 0.35 m.
              // For a room exiting its own polygon (aInW / bInW), exempt ONLY the single exiting/entering span (k===0 / k===ts.length)
              // so concave re-entry into the other arm of an L/U-shaped building is STILL caught!
              let prevT = 0;
              for (let k = 0; k <= ts.length; k++) {
                const nextT = k < ts.length ? ts[k] : 1;
                const isAllowedExitSpan = (aInW && k === 0) || (bInW && k === ts.length);
                if (!isAllowedExitSpan && (nextT - prevT >= minInteriorT)) {
                  const midT = (prevT + nextT) * 0.5;
                  if (ptInRing(a.lon + segDx * midT, a.lat + segDy * midT, ring)) return true;
                }
                prevT = nextT;
              }
            } else if (!aInW && !bInW && ptInRing(a.lon + segDx * 0.5, a.lat + segDy * 0.5, ring)) {
              return true;
            }
          }
          return false;
        };

        // Check whether a corridor-to-corridor edge stays within mapped white corridor polygons (treating unmapped grey retail
        // space between mapped white corridors as non-walkable retail blocks!).
        const ptNearCorridorPolysM = (lon, lat, flCorrPolys) => {
          let best = Infinity;
          for (let ci = 0; ci < flCorrPolys.length; ci++) {
            const c = flCorrPolys[ci];
            if (lon >= c.minLon && lon <= c.maxLon && lat >= c.minLat && lat <= c.maxLat && ptInRing(lon, lat, c.poly)) return 0;
            const d = distPtToRingM(lon, lat, c.poly);
            if (d < best) best = d;
            if (best <= 0.5) return best;
          }
          return best;
        };
        const segStaysInCorridorPolys = (a, b, flCorrPolys, tolM) => {
          if (!flCorrPolys || flCorrPolys.length < 2) return true;
          const dM = distNodesM(a, b);
          if (dM <= 6) return true;
          const maxTol = isFinite(tolM) ? tolM : 3.5;
          const steps = Math.max(3, Math.min(12, Math.ceil(dM / 7)));
          for (let k = 1; k < steps; k++) {
            const t = k / steps;
            const px = a.lon + (b.lon - a.lon) * t, py = a.lat + (b.lat - a.lat) * t;
            if (ptNearCorridorPolysM(px, py, flCorrPolys) > maxTol) return false;
          }
          return true;
        };

        // Pass A: Attach any detached same-floor stairs/escalator landing to its nearest unobstructed walkable corridor/node on that floor
        // (so Step-Free mode can still roll up to a floor's staircase/escalator meeting point without climbing stairs or cutting through walls!).
        for (const [fl, flNodes] of allMetasByFloor.entries()) {
          const walkNodes = flNodes.filter(m => !isNonSfVertKind(m.kind));
          if (!walkNodes.length) continue;
          const flWallsA = (buildingEntriesByFl.get(fl) || []).filter(e => e.isWall);
          for (const m of flNodes) {
            if (!isNonSfVertKind(m.kind)) continue;
            const hasSameFlWalk = (sameFlAdj.get(m.id) || []).some(nid => {
              const nm = nodeMetaMap.get(nid);
              return nm && !isNonSfVertKind(nm.kind);
            });
            if (hasSameFlWalk) continue;
            let best = null, bestSc = Infinity, bestWallHit = false;
            const mTier = normalizeAccessTier(m.node && m.node.accessTier);
            if (isHealForbiddenNode(m)) continue;
            for (const cand of walkNodes) {
              if (isHealForbiddenNode(cand)) continue;
              if (normalizeAccessTier(cand.node && cand.node.accessTier) !== mTier) continue;
              if (m.shellIdx >= 0 && cand.shellIdx >= 0 && m.shellIdx !== cand.shellIdx) continue;
              const d = distNodesM(m, cand);
              const maxD = (m.shellIdx >= 0 && m.shellIdx === cand.shellIdx) ? 75 : 45;
              if (d > maxD) continue;
              const hitW = flWallsA.length > 0 && segCrossesWallPolys(m, cand, flWallsA, m.roomPoly, cand.kind === "corridor" ? null : cand.roomPoly);
              const sc = d + (cand.kind === "corridor" ? 0 : 28) + (hitW ? 260 : 0);
              if (sc < bestSc) { bestSc = sc; best = cand; bestWallHit = hitW; }
            }
            if (best) {
              const eObj = { from: m.id, to: best.id, type: "corridor", label: "Landing", stepFree: true, kind: "corridor", accessTier: mTier };
              if (bestWallHit) eObj.piercesWall = true;
              pushCleanEdge(eObj);
              sameFlAdj.get(m.id).push(best.id);
              sameFlAdj.get(best.id).push(m.id);
            }
          }
        }

        // Pass B0: Interior concourse synthesizer for corridor-less indoor shells (e.g. AI/interactive mall packs with 0-2 corridor nodes).
        // Prevents shop-to-shop chaining through 5-8 closed stores and keeps routes & distances strictly inside concave building walls!
        const synthConcourseFloors = new Set();
        for (const [flPre, flListPre] of allMetasByFloor.entries()) {
          if (flListPre.some(m => m && m.kind === "corridor" && /^syn_c_/.test(String(m.id || "")))) {
            synthConcourseFloors.add(flPre);
          }
        }
        const segStrictInShell = (a, b, poly, walls, skipA, skipB) => {
          for (let k = 1; k <= 7; k++) {
            const t = k / 8;
            const px = a.lon + (b.lon - a.lon) * t, py = a.lat + (b.lat - a.lat) * t;
            if (!ptInRing(px, py, poly)) return false;
          }
          if (walls && walls.length && segCrossesWallPolys(a, b, walls, skipA, skipB)) return false;
          return true;
        };
        const buildShellInsetPts = (ring, insetM, walls) => {
          if (!Array.isArray(ring) || ring.length < 4) return [];
          const n = (Math.abs(ring[0][0] - ring[ring.length - 1][0]) < 1e-8 && Math.abs(ring[0][1] - ring[ring.length - 1][1]) < 1e-8)
            ? (ring.length - 1) : ring.length;
          if (n < 3) return [];
          let sumLat = 0, sumLon = 0;
          for (let i = 0; i < n; i++) { sumLon += ring[i][0]; sumLat += ring[i][1]; }
          const refLat = sumLat / n, refLon = sumLon / n;
          const mLat = 111319.49;
          const mLon = Math.max(1000, mLat * Math.cos(refLat * Math.PI / 180));
          const pts = [];
          for (let i = 0; i < n; i++) pts.push({ x: (ring[i][0] - refLon) * mLon, y: (ring[i][1] - refLat) * mLat });
          const out = [];
          const stepStride = n > 48 ? Math.ceil(n / 48) : 1;
          for (let i = 0; i < n; i += stepStride) {
            const vp = pts[(i - 1 + n) % n], vc = pts[i], vn = pts[(i + 1) % n];
            const u1x = vp.x - vc.x, u1y = vp.y - vc.y, l1 = Math.hypot(u1x, u1y) || 1;
            const u2x = vn.x - vc.x, u2y = vn.y - vc.y, l2 = Math.hypot(u2x, u2y) || 1;
            const bx = u1x / l1 + u2x / l2, by = u1y / l1 + u2y / l2, bl = Math.hypot(bx, by);
            const dirs = [];
            if (bl > 1e-4) {
              dirs.push({ x: bx / bl, y: by / bl }, { x: -bx / bl, y: -by / bl });
            } else {
              dirs.push({ x: -u2y / l2, y: u2x / l2 }, { x: u2y / l2, y: -u2x / l2 });
            }
            for (const d of dirs) {
              const lon = Number((refLon + (vc.x + d.x * insetM) / mLon).toFixed(6));
              const lat = Number((refLat + (vc.y + d.y * insetM) / mLat).toFixed(6));
              if (!ptInRing(lon, lat, ring)) continue;
              if (walls && walls.length && walls.some(w => lon >= w.minLon && lon <= w.maxLon && lat >= w.minLat && lat <= w.maxLat && ptInRing(lon, lat, w.poly))) continue;
              if (out.some(p => (CP.haversineMeters ? CP.haversineMeters(lat, lon, p.lat, p.lon) : 99) < 7)) continue;
              out.push({ lon, lat });
              break;
            }
          }
          return out;
        };
        if (typeof CP.encode === "function") {
          for (const [fl, flNodes] of allMetasByFloor.entries()) {
            if (lazyFloorsSet.has(fl)) continue;
            const flShells = shellsByFl.get(fl) || [];
            if (!flShells.length) continue;
            const flCorrPolys = corrPolyCountByFl.get(fl) || 0;
            const existingCorrNodes = flNodes.filter(m => m.kind === "corridor");
            const existingCorr = existingCorrNodes.length;
            const flWalls = (buildingEntriesByFl.get(fl) || []).filter(e => e.isWall);
            const walkNodesFl = flNodes.filter(m => !isNonSfVertKind(m.kind));
            if (walkNodesFl.length < 5) continue;
            const nonCorrWalkFl = walkNodesFl.filter(m => m.kind !== "corridor");
            const uncoveredRoomsFl = existingCorr > 0
              ? nonCorrWalkFl.filter(rm => existingCorrNodes.every(cn => distNodesM(rm, cn) > 38)).length
              : nonCorrWalkFl.length;
            const isSparseUpperCorridors = nonCorrWalkFl.length >= 12 && existingCorr < Math.max(8, nonCorrWalkFl.length * 0.20) && uncoveredRoomsFl >= Math.max(8, Math.round(nonCorrWalkFl.length * 0.45));
            if (!isSparseUpperCorridors && (flCorrPolys >= 2 || existingCorr >= 3)) continue;
            let synthAdded = 0;
            for (let si = 0; si < flShells.length; si++) {
              const shPoly = flShells[si];
              const isHealablePublicNode = (m) => {
                if (!m || !m.node) return false;
                if (m.node.blocked === true || m.node.publicAccess === false) return false;
                if (m.node.accessibility && m.node.accessibility.publicAccess === false) return false;
                if (normalizeAccessTier(m.node.accessTier) !== "public") return false;
                const mk = String(m.kind || "").toLowerCase();
                if (mk === "fire_exit" || mk === "emergency_exit" || m.node.emergencyOnly === true || m.node.alarmed === true) return false;
                if (/\b(?:fire[\s-]*exit|emergency[\s-]*exit|alarmed[\s-]*exit)\b/i.test(String(m.node.label || ""))) return false;
                if (m.node.portalDirection === "exit_only" || m.node.portalDirection === "entry_only") return false;
                return true;
              };
              const shellRooms = walkNodesFl.filter(m => m.shellIdx === si && m.kind !== "corridor" && isHealablePublicNode(m));
              const shellAttachTargets = flNodes.filter(m => m.shellIdx === si && m.kind !== "corridor" && isHealablePublicNode(m));
              const shellExistingCorrs = existingCorrNodes.filter(m => m.shellIdx === si);
              if (shellRooms.length < 5) continue;
              let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
              for (const p of shPoly) {
                if (p[0] < minLon) minLon = p[0]; if (p[0] > maxLon) maxLon = p[0];
                if (p[1] < minLat) minLat = p[1]; if (p[1] > maxLat) maxLat = p[1];
              }
              const midLat = (minLat + maxLat) * 0.5;
              const mLat = 111319.49, mLon = Math.max(1000, mLat * Math.cos(midLat * Math.PI / 180));
              const wM = (maxLon - minLon) * mLon, hM = (maxLat - minLat) * mLat;
              const spanM = Math.max(wM, hM);
              if (spanM < 28) continue;
              const stepM = Math.max(18, Math.min(34, Math.round(spanM / (spanM > 240 ? 9.5 : 6.5))));
              const minWallInset = Math.min(3.5, Math.max(1.5, Math.min(wM, hM) * 0.12));
              const candPts = [];
              const maxGrid = spanM > 240 ? 12 : 9;
              const maxCandPts = spanM > 240 ? 64 : 36;
              const nCols = Math.max(2, Math.min(maxGrid, Math.round(wM / stepM)));
              const nRows = Math.max(2, Math.min(maxGrid, Math.round(hM / stepM)));
              for (let r = 0; r < nRows; r++) {
                const lat = minLat + ((r + 0.5) / nRows) * (maxLat - minLat);
                for (let c = 0; c < nCols; c++) {
                  const lon = minLon + ((c + 0.5) / nCols) * (maxLon - minLon);
                  if (!ptInRing(lon, lat, shPoly)) continue;
                  if (distPtToRingM(lon, lat, shPoly) < minWallInset) continue;
                  if (flWalls.length && flWalls.some(w => lon >= w.minLon && lon <= w.maxLon && lat >= w.minLat && lat <= w.maxLat && ptInRing(lon, lat, w.poly))) continue;
                  if (shellExistingCorrs.some(ec => (CP.haversineMeters ? CP.haversineMeters(lat, lon, ec.lat, ec.lon) : 99) < 12)) continue;
                  const nearAny = shellRooms.some(rm => (CP.haversineMeters ? CP.haversineMeters(lat, lon, rm.lat, rm.lon) : 999) <= stepM * 1.85);
                  if (!nearAny) continue;
                  candPts.push({ lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)) });
                }
              }
              // When an oversized bounding-box shell stretches coarse grid cells (> 40 m), also seed a tight ~22 m local grid around the dense core shop cluster!
              if ((wM / nCols > 40 || hM / nRows > 40) && shellRooms.length >= 5) {
                const latsS = shellRooms.map(rm => rm.lat).sort((a, b) => a - b);
                const lonsS = shellRooms.map(rm => rm.lon).sort((a, b) => a - b);
                const medLat = latsS[Math.floor(latsS.length / 2)];
                const medLon = lonsS[Math.floor(lonsS.length / 2)];
                const coreRooms = shellRooms.filter(rm => (CP.haversineMeters ? CP.haversineMeters(rm.lat, rm.lon, medLat, medLon) : 999) <= 130);
                if (coreRooms.length >= 4) {
                  let cMinLat = Infinity, cMaxLat = -Infinity, cMinLon = Infinity, cMaxLon = -Infinity;
                  for (const rm of coreRooms) {
                    if (rm.lat < cMinLat) cMinLat = rm.lat; if (rm.lat > cMaxLat) cMaxLat = rm.lat;
                    if (rm.lon < cMinLon) cMinLon = rm.lon; if (rm.lon > cMaxLon) cMaxLon = rm.lon;
                  }
                  const cW = Math.max(24, (cMaxLon - cMinLon) * mLon), cH = Math.max(24, (cMaxLat - cMinLat) * mLat);
                  const lcCols = Math.max(2, Math.min(6, Math.round(cW / 22)));
                  const lcRows = Math.max(2, Math.min(6, Math.round(cH / 22)));
                  for (let r = 0; r < lcRows && candPts.length < maxCandPts; r++) {
                    const lat = cMinLat + ((r + 0.5) / lcRows) * (cMaxLat - cMinLat);
                    for (let c = 0; c < lcCols && candPts.length < maxCandPts; c++) {
                      const lon = cMinLon + ((c + 0.5) / lcCols) * (cMaxLon - cMinLon);
                      if (!ptInRing(lon, lat, shPoly)) continue;
                      if (flWalls.length && flWalls.some(w => lon >= w.minLon && lon <= w.maxLon && lat >= w.minLat && lat <= w.maxLat && ptInRing(lon, lat, w.poly))) continue;
                      if (candPts.some(p => (CP.haversineMeters ? CP.haversineMeters(lat, lon, p.lat, p.lon) : 99) < 12)) continue;
                      const nearCore = coreRooms.some(rm => (CP.haversineMeters ? CP.haversineMeters(lat, lon, rm.lat, rm.lon) : 999) <= 36);
                      if (!nearCore) continue;
                      candPts.push({ lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)) });
                    }
                  }
                }
              }
              // Add concave/inner shell corner inset waypoints so concourse routes bend naturally around notches
              const cornerPts = buildShellInsetPts(shPoly, 3.0, flWalls);
              for (const cp of cornerPts) {
                if (candPts.length >= maxCandPts) break;
                if (candPts.some(p => (CP.haversineMeters ? CP.haversineMeters(cp.lat, cp.lon, p.lat, p.lon) : 99) < 10)) continue;
                const nearAny = shellRooms.some(rm => (CP.haversineMeters ? CP.haversineMeters(cp.lat, cp.lon, rm.lat, rm.lon) : 999) <= stepM * 2.1);
                if (nearAny) candPts.push(cp);
              }
              if (candPts.length < 2) continue;
              const synMetas = [];
              for (let k = 0; k < candPts.length; k++) {
                const pt = candPts[k];
                let enc;
                try { enc = CP.encode(pt.lat, pt.lon, { floor: fl || "U0" }); } catch (e) { continue; }
                const synCode = (enc && (enc.full || enc.code)) || "";
                if (!synCode) continue;
                let synId = "syn_c_" + fl + "_" + si + "_" + k;
                let synBump = 0;
                while (nodeMetaMap.has(synId)) synId = "syn_c_" + fl + "_" + si + "_" + k + "_" + (++synBump);
                const synNode = { id: synId, code: synCode, label: "Concourse", kind: "corridor", floor: fl, lat: pt.lat, lon: pt.lon, accessTier: "public", synthetic: true };
                gNodes.push(synNode);
                const meta = { id: synId, node: synNode, lat: pt.lat, lon: pt.lon, floor: fl, order: parseFloorOrder(fl), kind: "corridor", shellIdx: si, roomPoly: null, roomSpanM: 0 };
                nodeMetaMap.set(synId, meta);
                flNodes.push(meta);
                sameFlAdj.set(synId, []);
                synMetas.push(meta);
                synthAdded++;
              }
              if (synMetas.length < 2) continue;
              // Include any sparse existing corridor nodes in the concourse backbone so they merge seamlessly!
              const backboneCorrs = synMetas.concat(shellExistingCorrs);
              // Wire interior concourse backbone strictly inside the shell
              const maxLinkM = Math.max(stepM * 1.75, 48);
              const synAdj = new Map(backboneCorrs.map(m => [m.id, []]));
              for (let i = 0; i < backboneCorrs.length; i++) {
                const near = [];
                for (let j = i + 1; j < backboneCorrs.length; j++) {
                  const d = distNodesM(backboneCorrs[i], backboneCorrs[j]);
                  if (d >= 4 && d <= maxLinkM && segStrictInShell(backboneCorrs[i], backboneCorrs[j], shPoly, flWalls, null, null)) {
                    near.push({ j, d });
                  }
                }
                near.sort((a, b) => a.d - b.d);
                for (const item of near.slice(0, 4)) {
                  const a = backboneCorrs[i], b = backboneCorrs[item.j];
                  pushCleanEdge({ from: a.id, to: b.id, type: "corridor", label: "Concourse", stepFree: true, kind: "corridor", accessTier: "public" });
                  sameFlAdj.get(a.id).push(b.id); sameFlAdj.get(b.id).push(a.id);
                  synAdj.get(a.id).push(b.id); synAdj.get(b.id).push(a.id);
                }
              }
              // Bridge any disconnected synthesized concourse sub-clusters strictly inside the shell
              const getSynComps = () => {
                const seen = new Set(), out = [];
                for (const m of backboneCorrs) {
                  if (seen.has(m.id)) continue;
                  const q = [m.id], comp = []; seen.add(m.id);
                  while (q.length) {
                    const u = q.shift(); comp.push(nodeMetaMap.get(u));
                    for (const v of (synAdj.get(u) || [])) if (!seen.has(v)) { seen.add(v); q.push(v); }
                  }
                  out.push(comp);
                }
                return out;
              };
              let sComps = getSynComps(), sGuard = sComps.length + 2;
              while (sComps.length >= 2 && sGuard-- > 0) {
                let bestP = null, bestD = Infinity;
                for (let ci = 0; ci < sComps.length; ci++) {
                  for (let cj = ci + 1; cj < sComps.length; cj++) {
                    for (const a of sComps[ci]) for (const b of sComps[cj]) {
                      const d = distNodesM(a, b);
                      if (d < bestD && d <= 130 && segStrictInShell(a, b, shPoly, flWalls, null, null)) {
                        bestD = d; bestP = { a, b, ci, cj };
                      }
                    }
                  }
                }
                if (!bestP) break;
                pushCleanEdge({ from: bestP.a.id, to: bestP.b.id, type: "corridor", label: "Concourse", stepFree: true, kind: "corridor", accessTier: "public" });
                sameFlAdj.get(bestP.a.id).push(bestP.b.id); sameFlAdj.get(bestP.b.id).push(bestP.a.id);
                synAdj.get(bestP.a.id).push(bestP.b.id); synAdj.get(bestP.b.id).push(bestP.a.id);
                sComps[bestP.ci] = sComps[bestP.ci].concat(sComps[bestP.cj]);
                sComps.splice(bestP.cj, 1);
              }
              // Connect every shop/lift/stairs/escalator/entrance in this shell radially to its nearest 1-2 strictly-interior concourse nodes
              const maxAttachM = Math.max(stepM * 2.2, 65);
              for (const rm of shellAttachTargets) {
                const insideCands = [];
                let fallbackBest = null, fallbackSc = Infinity;
                for (const cm of backboneCorrs) {
                  const d = distNodesM(rm, cm);
                  if (d > maxAttachM * 1.4) continue;
                  if (d <= maxAttachM && segStrictInShell(rm, cm, shPoly, flWalls, rm.roomPoly, null)) {
                    insideCands.push({ cm, d });
                  } else if (d < fallbackSc) {
                    let outCnt = 0;
                    for (let k = 1; k <= 5; k++) {
                      const t = k / 6;
                      if (!ptInRing(rm.lon + (cm.lon - rm.lon) * t, rm.lat + (cm.lat - rm.lat) * t, shPoly)) outCnt++;
                    }
                    const sc = d + outCnt * 40;
                    if (sc < fallbackSc) { fallbackSc = sc; fallbackBest = cm; }
                  }
                }
                insideCands.sort((a, b) => a.d - b.d);
                const picks = insideCands.length ? insideCands.slice(0, 2).map(x => x.cm) : (fallbackBest ? [fallbackBest] : []);
                for (const cm of picks) {
                  pushCleanEdge({ from: rm.id, to: cm.id, type: "corridor", label: "Concourse", stepFree: true, kind: "corridor", accessTier: rm.node.accessTier || "public" });
                  sameFlAdj.get(rm.id).push(cm.id); sameFlAdj.get(cm.id).push(rm.id);
                }
              }
            }
            if (synthAdded >= 3) synthConcourseFloors.add(fl);
          }
        }

        // Pass B: Same-floor walk-component continuity healing.
        // - Include ALL same-floor edges (even stepped/stairs/escalator edges on the same floor) when detecting
        //   connectivity so Pass B NEVER fabricates a fake stepFree:true bridge straight over stairs/steps!
        // - Strictly require matching accessTier so staff/restricted clusters never receive public bridges.
        // - Skip lazy manifest floors (whose room & corridor polygons are not yet loaded).
        const isAiOrSparsePack = Boolean(rawObj.aiGenerated);
        for (const [fl, flNodes] of allMetasByFloor.entries()) {
          const flShells = shellsByFl.get(fl) || [];
          // On lazy manifest floors without a building shell polygon, skip until hydrated;
          // when a shell polygon is retained, still heal same-shell continuity so upper-floor
          // routes never detour down to Ground before the floor finishes hydrating.
          if (lazyFloorsSet.has(fl) && !flShells.length) continue;
          const flWalls = (buildingEntriesByFl.get(fl) || []).filter(e => e.isWall);
          const walkNodes = flNodes.filter(m => !isNonSfVertKind(m.kind));
          if (walkNodes.length < 2) continue;
          const walkSet = new Set(walkNodes.map(m => m.id));
          const allFlSet = new Set(flNodes.map(m => m.id));
          const walkAdj = new Map();
          for (const m of flNodes) walkAdj.set(m.id, []);
          let walkEdgeCnt = 0;
          for (const e of gEdges) {
            if (!allFlSet.has(e.from) || !allFlSet.has(e.to)) continue;
            const ma = nodeMetaMap.get(e.from), mb = nodeMetaMap.get(e.to);
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            walkAdj.get(e.from).push(e.to);
            walkAdj.get(e.to).push(e.from);
            if (walkSet.has(e.from) && walkSet.has(e.to) && e.stepFree !== false && e.type !== "escalator" && e.type !== "stairs" && e.type !== "lift") {
              walkEdgeCnt++;
            }
          }
          const getWalkComps = () => {
            const seen = new Set(), comps = [];
            for (const m of walkNodes) {
              if (seen.has(m.id)) continue;
              const q = [m.id], comp = [];
              seen.add(m.id);
              while (q.length) {
                const u = q.shift();
                if (walkSet.has(u)) comp.push(nodeMetaMap.get(u));
                for (const v of (walkAdj.get(u) || [])) {
                  if (!seen.has(v)) { seen.add(v); q.push(v); }
                }
              }
              if (comp.length) comps.push(comp);
            }
            return comps;
          };
          let comps = getWalkComps();
          if (comps.length >= 2) {
            // Merge closest compatible components iteratively (Kruskal-style MST bridge)
            let guard = comps.length + 2;
            const isBridgeBlockedB = (m) => {
              if (!m || !m.node) return true;
              if (m.node.blocked === true || m.node.publicAccess === false) return true;
              if (m.node.accessibility && m.node.accessibility.publicAccess === false) return true;
              const mk = String(m.kind || "").toLowerCase();
              if (mk === "fire_exit" || mk === "emergency_exit" || m.node.emergencyOnly === true || m.node.alarmed === true) return true;
              if (/\b(?:fire[\s-]*exit|emergency[\s-]*exit|alarmed[\s-]*exit)\b/i.test(String(m.node.label || ""))) return true;
              if (m.node.portalDirection === "exit_only" || m.node.portalDirection === "entry_only") return true;
              return false;
            };
            while (comps.length >= 2 && guard-- > 0) {
              let bestPair = null, bestScore = Infinity;
              for (let ci = 0; ci < comps.length; ci++) {
                for (let cj = ci + 1; cj < comps.length; cj++) {
                  for (const u of comps[ci]) {
                    if (isBridgeBlockedB(u)) continue;
                    for (const v of comps[cj]) {
                      if (isBridgeBlockedB(v)) continue;
                      if (normalizeAccessTier(u.node.accessTier) !== normalizeAccessTier(v.node.accessTier)) continue;
                      const sameShell = (u.shellIdx >= 0 && u.shellIdx === v.shellIdx);
                      const diffShell = (u.shellIdx >= 0 && v.shellIdx >= 0 && u.shellIdx !== v.shellIdx);
                      if (diffShell) continue;
                      const d = distNodesM(u, v);
                      const isDeckAttach = Boolean(
                        !sameShell && flShells.length === 1 && fl !== "U0" &&
                        ((u.shellIdx === 0 && (v.kind === "parking" || /\b(?:car\s*park|parking|garage|deck)\b/i.test(String((v.node && v.node.label) || "")))) ||
                         (v.shellIdx === 0 && (u.kind === "parking" || /\b(?:car\s*park|parking|garage|deck)\b/i.test(String((u.node && u.node.label) || "")))))
                      );
                      const maxBridgeM = sameShell ? 120 : (isDeckAttach ? 65 : 35);
                      if (d > maxBridgeM) continue;
                      let pen = 0;
                      if (sameShell && flShells[u.shellIdx]) {
                        const shPoly = flShells[u.shellIdx];
                        if (!ptInRing(u.lon, u.lat, shPoly)) pen += 120;
                        if (!ptInRing(v.lon, v.lat, shPoly)) pen += 120;
                        for (const t of [0.25, 0.5, 0.75]) {
                          const px = u.lon + (v.lon - u.lon) * t, py = u.lat + (v.lat - u.lat) * t;
                          if (!ptInRing(px, py, shPoly)) pen += 85;
                        }
                      }
                      const hitWallB = flWalls.length > 0 && segCrossesWallPolys(u, v, flWalls, u.kind === "corridor" ? null : u.roomPoly, v.kind === "corridor" ? null : v.roomPoly);
                      if (hitWallB) pen += 320;
                      // Strongly prefer corridor <-> corridor bridges over punching a bridge through a private tenant shop!
                      const bridgeNodePen = (m) => {
                        if (m.kind === "corridor") return 0;
                        if (m.kind === "lift" || m.kind === "entrance" || m.kind === "exit") return 10;
                        if (m.kind === "escalator" || m.kind === "stairs") return 28;
                        return 95;
                      };
                      const kindPen = bridgeNodePen(u) + bridgeNodePen(v);
                      const sc = d + pen + kindPen;
                      if (sc < bestScore) { bestScore = sc; bestPair = { u, v, ci, cj, hitWall: hitWallB }; }
                    }
                  }
                }
              }
              if (!bestPair) break;
              const bEdgeObj = { from: bestPair.u.id, to: bestPair.v.id, type: "corridor", label: "Walkway", kind: "corridor", unverifiedBridge: true, accessibility: { stepFree: "unknown", kind: "corridor" }, accessTier: bestPair.u.node.accessTier || "public" };
              if (bestPair.hitWall) bEdgeObj.piercesWall = true;
              pushCleanEdge(bEdgeObj);
              sameFlAdj.get(bestPair.u.id).push(bestPair.v.id);
              sameFlAdj.get(bestPair.v.id).push(bestPair.u.id);
              walkAdj.get(bestPair.u.id).push(bestPair.v.id);
              walkAdj.get(bestPair.v.id).push(bestPair.u.id);
              walkEdgeCnt++;
              comps[bestPair.ci] = comps[bestPair.ci].concat(comps[bestPair.cj]);
              comps.splice(bestPair.cj, 1);
            }
          }

          // Pass C: Sparse-tree / broken-corridor loop closer inside the SAME floorplan shell.
          // Respects mapped official paths & building walls:
          // - When a floor ALREADY has mapped official corridors/footpaths (>= 2 corridor polygons or >= 6 corridor nodes)
          //   OR a synthesized interior concourse backbone, NEVER invent room-to-room wall-piercing shortcuts!
          // - Close genuine corridor-to-corridor micro-gaps (<= 26 m normal, or 26-38 m unobstructed courtyard/concourse gaps
          //   between non-dead-end through-corridors when detour savings exceed max(4.5x direct, direct + 120 m)).
          const flCorrPolys = corrPolyCountByFl.get(fl) || 0;
          const flCorrPolyList = corrPolysByFl.get(fl) || [];
          const mappedCorrNodes = walkNodes.filter(m => m.kind === "corridor").length;
          const hasSynthConcourse = synthConcourseFloors.has(fl);
          const hasOfficialPaths = flCorrPolys >= 2 || mappedCorrNodes >= 6;
          const corrNodesFl = walkNodes.filter(m => m.kind === "corridor");
          const corrAdjFl = new Map();
          const corrDegFl = new Map();
          const corrByIdFl = new Map();
          for (const cn of corrNodesFl) { corrAdjFl.set(cn.id, new Set()); corrDegFl.set(cn.id, 0); corrByIdFl.set(cn.id, cn); }
          for (const e of gEdges) {
            if (!corrAdjFl.has(e.from) || !corrAdjFl.has(e.to)) continue;
            if (e.stepFree === false || e.type === "escalator" || e.type === "stairs" || e.type === "lift") continue;
            corrAdjFl.get(e.from).add(e.to);
            corrAdjFl.get(e.to).add(e.from);
          }
          for (const cn of corrNodesFl) corrDegFl.set(cn.id, corrAdjFl.get(cn.id).size);
          const deadEndSpurIdsFl = new Set();
          for (const cn of corrNodesFl) {
            if (corrDegFl.get(cn.id) !== 1) continue;
            const chain = [cn.id];
            let prevId = cn.id;
            let curId = Array.from(corrAdjFl.get(cn.id))[0];
            let totalM = 0;
            let hitJunction = false;
            while (curId && chain.length <= 4) {
              const a = corrByIdFl.get(prevId), b = corrByIdFl.get(curId);
              if (a && b) totalM += distNodesM(a, b);
              const deg = corrDegFl.get(curId) || 0;
              if (deg >= 3) { hitJunction = true; break; }
              if (deg <= 1) break;
              chain.push(curId);
              let nextId = null;
              for (const nb of corrAdjFl.get(curId)) {
                if (nb !== prevId) { nextId = nb; break; }
              }
              prevId = curId;
              curId = nextId;
            }
            if (hitJunction && chain.length <= 3 && totalM <= 65) {
              for (const sid of chain) deadEndSpurIdsFl.add(sid);
            }
          }
          const wAdj = new Map();
          for (const m of walkNodes) wAdj.set(m.id, []);
          for (const e of gEdges) {
            if (!walkSet.has(e.from) || !walkSet.has(e.to)) continue;
            if (e.stepFree === false || e.type === "escalator" || e.type === "stairs" || e.type === "lift") continue;
            const ma = nodeMetaMap.get(e.from), mb = nodeMetaMap.get(e.to);
            const dm = Math.max(1, distNodesM(ma, mb));
            wAdj.get(e.from).push({ to: e.to, d: dm });
            wAdj.get(e.to).push({ to: e.from, d: dm });
          }
          const boundedReach = (srcId, dstId, limit) => {
            const distMap = new Map([[srcId, 0]]);
            const heap = [[0, srcId]];
            while (heap.length) {
              let bi = 0;
              for (let k = 1; k < heap.length; k++) if (heap[k][0] < heap[bi][0]) bi = k;
              const [curD, curId] = heap.splice(bi, 1)[0];
              if (curD > limit) return Infinity;
              if (curId === dstId) return curD;
              if (curD > (distMap.get(curId) ?? Infinity)) continue;
              for (const nb of (wAdj.get(curId) || [])) {
                const nd = curD + nb.d;
                if (nd <= limit && nd < (distMap.get(nb.to) ?? Infinity)) {
                  distMap.set(nb.to, nd);
                  heap.push([nd, nb.to]);
                }
              }
            }
            return Infinity;
          };
          if ((flShells.length >= 1 || (hasOfficialPaths && fl === "U0")) && (isAiOrSparsePack || walkEdgeCnt < walkNodes.length * 1.45)) {
            const segInsideShell = (a, b, poly, segDist) => {
              if (!poly) return true;
              const aIn = ptInRing(a.lon, a.lat, poly);
              const bIn = ptInRing(b.lon, b.lat, poly);
              // Never bridge between two exterior-drifted nodes across a courtyard!
              if (!aIn && !bIn) return false;
              const tolM = (flShells.length === 1 && segDist <= 55 && (!aIn || !bIn)) ? 3.5 : 0;
              for (const t of [0.25, 0.5, 0.75]) {
                const px = a.lon + (b.lon - a.lon) * t, py = a.lat + (b.lat - a.lat) * t;
                if (!ptInRing(px, py, poly) && !(tolM > 0 && distPtToRingM(px, py, poly) <= tolM)) return false;
              }
              return true;
            };
            const cands = [];
            const candSeen = new Set();
            const corrOnlyPass = hasOfficialPaths || hasSynthConcourse;
            for (let i = 0; i < walkNodes.length; i++) {
              const u = walkNodes[i];
              if (isHealForbiddenNode(u)) continue;
              const uIsCorr = u.kind === "corridor";
              const uOutdoorCampusCorr = hasOfficialPaths && uIsCorr && fl === "U0" && u.shellIdx < 0;
              if (u.shellIdx < 0 && !uOutdoorCampusCorr) continue;
              const poly = u.shellIdx >= 0 ? flShells[u.shellIdx] : null;
              if (u.shellIdx >= 0 && !poly) continue;
              const uDeg = (wAdj.get(u.id) || []).length;
              const uNbrSet = new Set((wAdj.get(u.id) || []).map(nb => nb.to));
              // When official footpaths/corridors (or a synthesized concourse) exist on this floor, respect them:
              // only bridge genuine corridor-to-corridor gaps (never wall-piercing room shortcuts or dead-end back stubs!)
              if (corrOnlyPass && !uIsCorr) continue;
              if (hasOfficialPaths && deadEndSpurIdsFl.has(u.id)) continue;
              const maxR = hasOfficialPaths ? (uOutdoorCampusCorr ? 28 : 38) : (uIsCorr ? 38 : (uDeg <= 2 ? 55 : 42));
              const locals = [];
              for (let j = 0; j < walkNodes.length; j++) {
                if (i === j) continue;
                const v = walkNodes[j];
                if (isHealForbiddenNode(v)) continue;
                if (uNbrSet.has(v.id)) continue;
                if (normalizeAccessTier(u.node.accessTier) !== normalizeAccessTier(v.node.accessTier)) continue;
                if (hasOfficialPaths && deadEndSpurIdsFl.has(v.id)) continue;
                if (uOutdoorCampusCorr) {
                  if (v.kind !== "corridor" || v.shellIdx >= 0) continue;
                } else {
                  if (v.shellIdx !== u.shellIdx) continue;
                  if (corrOnlyPass && v.kind !== "corridor") continue;
                }
                const d = distNodesM(u, v);
                if (d < 2 || d > maxR) continue;
                if (uIsCorr && v.kind !== "corridor" && d > 32) continue;
                locals.push({ v, d });
              }
              locals.sort((x, y) => x.d - y.d);
              for (const loc of locals.slice(0, 8)) {
                const k = u.id < loc.v.id ? (u.id + "|" + loc.v.id) : (loc.v.id + "|" + u.id);
                if (candSeen.has(k)) continue;
                candSeen.add(k);
                let crossesShell = false;
                if (uOutdoorCampusCorr && flShells.length) {
                  for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
                    const px = u.lon + (loc.v.lon - u.lon) * t, py = u.lat + (loc.v.lat - u.lat) * t;
                    if (flShells.some(sh => ptInRing(px, py, sh))) { crossesShell = true; break; }
                  }
                }
                const corrPolyOk = !(flCorrPolyList.length >= 2 && uIsCorr && loc.v.kind === "corridor" && !uOutdoorCampusCorr) || segStaysInCorridorPolys(u, loc.v, flCorrPolyList, 3.8);
                if (!crossesShell && corrPolyOk && segInsideShell(u, loc.v, poly, loc.d) && !segCrossesWallPolys(u, loc.v, flWalls, u.kind === "corridor" ? null : u.roomPoly, loc.v.kind === "corridor" ? null : loc.v.roomPoly)) {
                  cands.push({ u, v: loc.v, d: loc.d, wideBand: Boolean(hasOfficialPaths && loc.d > 26) });
                }
              }
            }
            cands.sort((x, y) => x.d - y.d);
            let addedShortcuts = 0;
            const maxShortcuts = Math.min(120, walkNodes.length);
            for (const c of cands) {
              if (addedShortcuts >= maxShortcuts) break;
              const detourLimit = c.wideBand ? Math.max(c.d * 4.5, c.d + 120) : Math.max(c.d * 3.0, c.d + 60);
              const curPathD = boundedReach(c.u.id, c.v.id, detourLimit);
              if (curPathD > detourLimit) {
                pushCleanEdge({ from: c.u.id, to: c.v.id, type: "corridor", label: "Walkway", stepFree: true, kind: "corridor", accessTier: c.u.node.accessTier || "public" });
                sameFlAdj.get(c.u.id).push(c.v.id);
                sameFlAdj.get(c.v.id).push(c.u.id);
                wAdj.get(c.u.id).push({ to: c.v.id, d: c.d });
                wAdj.get(c.v.id).push({ to: c.u.id, d: c.d });
                if (corrAdjFl.has(c.u.id) && corrAdjFl.has(c.v.id)) {
                  corrAdjFl.get(c.u.id).add(c.v.id);
                  corrAdjFl.get(c.v.id).add(c.u.id);
                  corrDegFl.set(c.u.id, corrAdjFl.get(c.u.id).size);
                  corrDegFl.set(c.v.id, corrAdjFl.get(c.v.id).size);
                }
                addedShortcuts++;
              }
            }
          }

          // Pass C2: Official-path & wall-clearance hygiene for multi-building / multi-unit floors (heals existing live packs too!).
          // 1) Reuse bounded dead-end corridor spurs (deadEndSpurIdsFl) computed above.
          // 2) Repair any baked-in corridor<->room edge that cuts straight through an unrelated building wall when an unobstructed corridor exists.
          // 3) For wide buildings (>= 25 m span, e.g. Pathology), snap to an adjacent unobstructed through-corridor frontage
          //    within <= 12 m of the building wall (never a dead-end spur!) when walking via the legacy single door causes > 22 m unnecessary overshoot.
          if (hasOfficialPaths && flWalls.length >= 2) {
            const isReachableWithout = (srcId, dstId, skipA, skipB) => {
              const seen = new Set([srcId]);
              const q = [srcId];
              while (q.length) {
                const cur = q.shift();
                if (cur === dstId) return true;
                for (const nb of (wAdj.get(cur) || [])) {
                  if ((cur === skipA && nb.to === skipB) || (cur === skipB && nb.to === skipA)) continue;
                  if (!seen.has(nb.to)) { seen.add(nb.to); q.push(nb.to); }
                }
              }
              return false;
            };
            const removeWalkEdge = (aId, bId) => {
              for (let idx = gEdges.length - 1; idx >= 0; idx--) {
                const e = gEdges[idx];
                if ((e.from === aId && e.to === bId) || (e.from === bId && e.to === aId)) {
                  const et = String(e.type || (e.kind === "passenger_lift" ? "lift" : e.kind) || "corridor").toLowerCase();
                  if (et === "lift" || et === "escalator" || et === "stairs") continue;
                  gEdges.splice(idx, 1);
                  const key = aId < bId ? (aId + "|" + bId + "|" + et) : (bId + "|" + aId + "|" + et);
                  edgeKeySet.delete(key);
                }
              }
              const stripArr = (arr, id) => { if (!arr) return; for (let k = arr.length - 1; k >= 0; k--) if ((arr[k].to || arr[k]) === id) arr.splice(k, 1); };
              stripArr(wAdj.get(aId), bId);
              stripArr(wAdj.get(bId), aId);
              stripArr(sameFlAdj.get(aId), bId);
              stripArr(sameFlAdj.get(bId), aId);
              if (corrAdjFl.has(aId)) corrAdjFl.get(aId).delete(bId);
              if (corrAdjFl.has(bId)) corrAdjFl.get(bId).delete(aId);
            };

            // (0) Gently un-trap corridor nodes quantized slightly inside a solid shop polygon back out into open concourse!
            const closestPtOnRing = (lon, lat, poly) => {
              let bestD = Infinity, bestX = lon, bestY = lat, bestNx = 0, bestNy = 0;
              for (let i = 0; i < poly.length - 1; i++) {
                const ax = poly[i][0], ay = poly[i][1], bx = poly[i + 1][0], by = poly[i + 1][1];
                const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
                const t = l2 > 0 ? Math.max(0, Math.min(1, ((lon - ax) * dx + (lat - ay) * dy) / l2)) : 0;
                const px = ax + t * dx, py = ay + t * dy;
                const d = CP.haversineMeters ? CP.haversineMeters(lat, lon, py, px) : Math.hypot(lon - px, lat - py) * 111320;
                if (d < bestD) {
                  bestD = d; bestX = px; bestY = py;
                  const segL = Math.hypot(dx, dy) || 1e-12;
                  bestNx = -dy / segL; bestNy = dx / segL;
                }
              }
              return { x: bestX, y: bestY, d: bestD, nx: bestNx, ny: bestNy };
            };
            const mLatConst = 111320;
            // Encode a candidate corridor coordinate and verify its ACTUAL grid-quantized decoded cell center
            // stays strictly inside shPoly and outside all solid wall polygons (prevents ~2-3 m code quantization snapping back into a shop wall!).
            const snapOpenCorridorCode = (lon, lat, shPoly) => {
              if (typeof CP.encode !== "function" || typeof CP.decode !== "function") return null;
              const mLonS = Math.max(1e-6, Math.cos(lat * Math.PI / 180) * mLatConst);
              const offsets = [
                [0, 0],
                [3.4, 0], [-3.4, 0], [0, 3.4], [0, -3.4],
                [3.4, 3.4], [-3.4, 3.4], [3.4, -3.4], [-3.4, -3.4],
                [6.4, 0], [-6.4, 0], [0, 6.4], [0, -6.4]
              ];
              for (let oi = 0; oi < offsets.length; oi++) {
                const tx = lon + offsets[oi][0] / mLonS;
                const ty = lat + offsets[oi][1] / mLatConst;
                try {
                  const enc = CP.encode(ty, tx, { floor: fl || "U0" });
                  const code = enc && (enc.full || enc.code);
                  if (!code) continue;
                  const dec = CP.decode(code);
                  if (!dec || !Number.isFinite(dec.lat) || !Number.isFinite(dec.lon)) continue;
                  const inShellOrCorrS = !shPoly || ptInRing(dec.lon, dec.lat, shPoly) || (flCorrPolyList.length > 0 && ptNearCorridorPolysM(dec.lon, dec.lat, flCorrPolyList) <= 1.8);
                  if (!inShellOrCorrS) continue;
                  if (flWalls.some(w => dec.lon >= w.minLon && dec.lon <= w.maxLon && dec.lat >= w.minLat && dec.lat <= w.maxLat && ptInRing(dec.lon, dec.lat, w.poly))) continue;
                  return { code, lat: Number(dec.lat.toFixed(6)), lon: Number(dec.lon.toFixed(6)) };
                } catch (_) {}
              }
              return null;
            };
            for (const cn of corrNodesFl) {
              if (!cn || (cn.node && cn.node.blocked === true)) continue;
              const shPoly = (cn.shellIdx >= 0 && flShells[cn.shellIdx]) ? flShells[cn.shellIdx] : null;
              const trappedW = flWalls.find(w => cn.lon >= w.minLon && cn.lon <= w.maxLon && cn.lat >= w.minLat && cn.lat <= w.maxLat && ptInRing(cn.lon, cn.lat, w.poly));
              if (!trappedW) continue;
              const cl = closestPtOnRing(cn.lon, cn.lat, trappedW.poly);
              if (cl.d > 14) continue;
              const mLonC = Math.max(1e-6, Math.cos(cn.lat * Math.PI / 180) * mLatConst);
              const vx = (cl.x - cn.lon) * mLonC, vy = (cl.y - cn.lat) * mLatConst;
              const vLen = Math.hypot(vx, vy);
              const dirs = [];
              if (vLen > 0.15) dirs.push([vx / vLen, vy / vLen]);
              dirs.push([cl.nx, cl.ny], [-cl.nx, -cl.ny]);
              let snappedF = null;
              for (const [dxM, dyM] of dirs) {
                for (const stepM of [2.2, 4.0, 6.2]) {
                  const nx = cl.x + (dxM * stepM) / mLonC;
                  const ny = cl.y + (dyM * stepM) / mLatConst;
                  const candS = snapOpenCorridorCode(nx, ny, shPoly);
                  if (candS) { snappedF = candS; break; }
                }
                if (snappedF) break;
              }
              if (snappedF) {
                cn.lon = snappedF.lon; cn.lat = snappedF.lat;
                cn.node.lon = snappedF.lon; cn.node.lat = snappedF.lat;
                cn.node.code = snappedF.code;
              }
            }

            // Front Public Concourse vs Back Exterior-Perimeter Wall classifier:
            // Casts a tight forward ray fan (-14°, 0°, +14°) beyond corridor point (cLon, cLat) away from shop rMeta.
            // A true front mall concourse faces opposing interior shops across the corridor (>= 18 m from rMeta, never same-row neighbors!);
            // a back perimeter service alley exits the outer building shell within <= 28 m with zero opposing shops across it!
            const classifyCorridorSide = (rMeta, cLon, cLat) => {
              const shPoly = (rMeta.shellIdx >= 0 && flShells[rMeta.shellIdx]) ? flShells[rMeta.shellIdx] : null;
              if (!shPoly) return { facesOpposingShops: false, isBackPerimeter: false };
              const mLonC = Math.max(1e-6, Math.cos(rMeta.lat * Math.PI / 180) * mLatConst);
              const dxM = (cLon - rMeta.lon) * mLonC;
              const dyM = (cLat - rMeta.lat) * mLatConst;
              const len = Math.hypot(dxM, dyM);
              if (len < 0.5) return { facesOpposingShops: false, isBackPerimeter: false };
              const baseAng = Math.atan2(dyM, dxM);
              let oppShopRays = 0;
              let shellExitRays = 0;
              let minShellExitM = Infinity;
              const rayDegs = [-14, 0, 14];
              for (let ri = 0; ri < rayDegs.length; ri++) {
                const ang = baseAng + (rayDegs[ri] * Math.PI / 180);
                const ux = Math.cos(ang), uy = Math.sin(ang);
                for (let stepM = 8; stepM <= 58; stepM += 5) {
                  const px = cLon + (ux * stepM) / mLonC;
                  const py = cLat + (uy * stepM) / mLatConst;
                  if (!ptInRing(px, py, shPoly)) {
                    // Exiting the roof shell into a mapped public corridor / open-air entrance plaza (e.g. Castle Square)
                    // is NOT a back-alley exterior void!
                    if (flCorrPolyList.length > 0 && ptNearCorridorPolysM(px, py, flCorrPolyList) <= 2.2) continue;
                    shellExitRays++;
                    if (stepM < minShellExitM) minShellExitM = stepM;
                    break;
                  }
                  const hitW = flWalls.find(w => w.poly !== rMeta.roomPoly && px >= w.minLon && px <= w.maxLon && py >= w.minLat && py <= w.maxLat && ptInRing(px, py, w.poly));
                  if (hitW) {
                    // Require opposing shop to be genuinely across the concourse (>= 18 m from rMeta center)
                    // AND not grazing a same-row adjacent shop right beside cLon/cLat!
                    const dFromShop = CP.haversineMeters ? CP.haversineMeters(rMeta.lat, rMeta.lon, py, px) : 0;
                    if (dFromShop >= 18 && stepM >= 10) {
                      oppShopRays++;
                      break;
                    }
                  }
                }
              }
              return {
                facesOpposingShops: oppShopRays >= 1,
                isBackPerimeter: Boolean(oppShopRays === 0 && shellExitRays >= 2 && minShellExitM <= 28)
              };
            };

            let tjSeqFl = 0;
            const attachShopToFrontCandidate = (rMeta, cand, rTier) => {
              let targetCorr = cand.cn || null;
              if (!targetCorr && cand.splitEdge && typeof CP.encode === "function") {
                // Reuse any existing open corridor node within 4 m before creating a T-junction node
                const nearReuse = corrNodesFl.find(cn =>
                  cn && (!cn.node || cn.node.blocked !== true) &&
                  normalizeAccessTier(cn.node && cn.node.accessTier) === rTier &&
                  distNodesM(cn, cand.pt) <= 4.0 &&
                  !segCrossesWallPolys(cn, rMeta, flWalls, null, rMeta.roomPoly)
                );
                if (nearReuse) {
                  targetCorr = nearReuse;
                } else {
                  try {
                    const shPolyA = (rMeta.shellIdx >= 0 && flShells[rMeta.shellIdx]) ? flShells[rMeta.shellIdx] : null;
                    const snTj = snapOpenCorridorCode(cand.pt.lon, cand.pt.lat, shPolyA);
                    const snTjCorr = snTj ? { lon: snTj.lon, lat: snTj.lat, kind: "corridor" } : null;
                    const { u, v } = cand.splitEdge;
                    if (snTjCorr && !segCrossesWallPolys(snTjCorr, rMeta, flWalls, null, rMeta.roomPoly) && !segCrossesWallPolys(u, snTjCorr, flWalls, null, null) && !segCrossesWallPolys(snTjCorr, v, flWalls, null, null)) {
                      let tjId = "tj_" + fl + "_" + (++tjSeqFl);
                      while (nodeMetaMap.has(tjId)) tjId = "tj_" + fl + "_" + (++tjSeqFl);
                      const tjNode = { id: tjId, code: snTj.code, label: "Mall Corridor", kind: "corridor", floor: fl, lat: snTj.lat, lon: snTj.lon, accessTier: rTier, synthetic: true };
                      gNodes.push(tjNode);
                      const tjMeta = { id: tjId, node: tjNode, lat: snTj.lat, lon: snTj.lon, floor: fl, order: rMeta.order, kind: "corridor", shellIdx: rMeta.shellIdx, roomPoly: null, roomSpanM: 0 };
                      nodeMetaMap.set(tjId, tjMeta);
                      if (allMetasByFloor.has(fl)) allMetasByFloor.get(fl).push(tjMeta);
                      corrNodesFl.push(tjMeta);
                      corrByIdFl.set(tjId, tjMeta);
                      corrAdjFl.set(tjId, new Set());
                      corrDegFl.set(tjId, 2);
                      wAdj.set(tjId, []);
                      sameFlAdj.set(tjId, []);
                      walkSet.add(tjId);
                      removeWalkEdge(u.id, v.id);
                      const dU = Math.max(1, distNodesM(u, tjMeta)), dV = Math.max(1, distNodesM(v, tjMeta));
                      pushCleanEdge({ from: u.id, to: tjId, type: "corridor", label: "Mall Corridor", stepFree: true, kind: "corridor", accessTier: rTier });
                      pushCleanEdge({ from: tjId, to: v.id, type: "corridor", label: "Mall Corridor", stepFree: true, kind: "corridor", accessTier: rTier });
                      sameFlAdj.get(u.id).push(tjId); sameFlAdj.get(tjId).push(u.id);
                      sameFlAdj.get(v.id).push(tjId); sameFlAdj.get(tjId).push(v.id);
                      wAdj.get(u.id).push({ to: tjId, d: dU }); wAdj.get(tjId).push({ to: u.id, d: dU });
                      wAdj.get(v.id).push({ to: tjId, d: dV }); wAdj.get(tjId).push({ to: v.id, d: dV });
                      corrAdjFl.get(u.id).add(tjId); corrAdjFl.get(tjId).add(u.id);
                      corrAdjFl.get(v.id).add(tjId); corrAdjFl.get(tjId).add(v.id);
                      // Also link the new open-concourse T-junction directly across unobstructed concourse gaps (<= 20 m)
                      // while staying strictly inside mapped corridor polygons (never crossing unmapped retail blocks)!
                      const shPolyTj = (rMeta.shellIdx >= 0 && flShells[rMeta.shellIdx]) ? flShells[rMeta.shellIdx] : null;
                      const tjNear = [];
                      for (const oc of corrNodesFl) {
                        if (!oc || oc.id === tjId || oc.id === u.id || oc.id === v.id) continue;
                        if (oc.node && oc.node.blocked === true) continue;
                        if (normalizeAccessTier(oc.node && oc.node.accessTier) !== rTier) continue;
                        if (deadEndSpurIdsFl.has(oc.id)) continue;
                        const dOc = distNodesM(tjMeta, oc);
                        if (dOc < 2.5 || dOc > 20) continue;
                        if (shPolyTj && !ptInRing((tjMeta.lon + oc.lon) * 0.5, (tjMeta.lat + oc.lat) * 0.5, shPolyTj)) continue;
                        if (flCorrPolyList.length >= 2 && !segStaysInCorridorPolys(tjMeta, oc, flCorrPolyList, 3.2)) continue;
                        if (segCrossesWallPolys(tjMeta, oc, flWalls, null, null)) continue;
                        tjNear.push({ oc, d: dOc });
                      }
                      tjNear.sort((a, b) => a.d - b.d);
                      let tjLinked = 0;
                      for (const item of tjNear) {
                        if (tjLinked >= 2) break;
                        if (boundedReach(tjId, item.oc.id, item.d * 1.45) > item.d * 1.45) {
                          pushCleanEdge({ from: tjId, to: item.oc.id, type: "corridor", label: "Mall Corridor", stepFree: true, kind: "corridor", accessTier: rTier });
                          sameFlAdj.get(tjId).push(item.oc.id); sameFlAdj.get(item.oc.id).push(tjId);
                          wAdj.get(tjId).push({ to: item.oc.id, d: item.d }); wAdj.get(item.oc.id).push({ to: tjId, d: item.d });
                          corrAdjFl.get(tjId).add(item.oc.id); corrAdjFl.get(item.oc.id).add(tjId);
                          tjLinked++;
                        }
                      }
                      targetCorr = tjMeta;
                    }
                  } catch (_) {}
                }
              }
              if (!targetCorr) return null;
              const alreadyLinked = (wAdj.get(rMeta.id) || []).some(nb => nb.to === targetCorr.id);
              if (!alreadyLinked) {
                const dLink = Math.max(1, distNodesM(targetCorr, rMeta));
                pushCleanEdge({ from: targetCorr.id, to: rMeta.id, type: "corridor", label: "Walkway", stepFree: true, kind: "corridor", accessTier: rTier });
                sameFlAdj.get(targetCorr.id).push(rMeta.id);
                sameFlAdj.get(rMeta.id).push(targetCorr.id);
                wAdj.get(targetCorr.id).push({ to: rMeta.id, d: dLink });
                wAdj.get(rMeta.id).push({ to: targetCorr.id, d: dLink });
              }
              return targetCorr;
            };

            const findBestFrontCorridorAttachment = (rMeta, skipCorrId, rTier) => {
              const shPoly = (rMeta.shellIdx >= 0 && flShells[rMeta.shellIdx]) ? flShells[rMeta.shellIdx] : null;
              let bestCand = null, bestSc = Infinity;
              // 1. Existing unobstructed corridor nodes
              for (const cn of corrNodesFl) {
                if (skipCorrId && cn.id === skipCorrId) continue;
                if (cn.node && cn.node.blocked === true) continue;
                if (normalizeAccessTier(cn.node && cn.node.accessTier) !== rTier) continue;
                const centerD = distNodesM(cn, rMeta);
                const maxReachD = 65 + Math.min(90, rMeta.roomSpanM || 25);
                if (centerD > maxReachD) continue;
                const perimD = rMeta.roomPoly ? distPtToRingM(cn.lon, cn.lat, rMeta.roomPoly) : centerD;
                if (centerD > 65 && perimD > 20) continue;
                if (segCrossesWallPolys(cn, rMeta, flWalls, null, rMeta.roomPoly)) continue;
                const baseD = rMeta.roomPoly ? (perimD + centerD * 0.14) : centerD;
                const deg = corrDegFl.get(cn.id) || 0;
                const stubPen = deadEndSpurIdsFl.has(cn.id) ? (deg <= 1 ? 26 : 18) : (deg <= 1 ? 14 : 0);
                const side = classifyCorridorSide(rMeta, cn.lon, cn.lat);
                const sidePen = side.isBackPerimeter ? 52 : (side.facesOpposingShops ? -14 : 0);
                const sc = baseD + stubPen + sidePen;
                if (sc < bestSc) { bestSc = sc; bestCand = { cn, pt: cn, d: Math.max(1, centerD), side, sc }; }
              }
              // 2. Perpendicular storefront T-junction projection onto nearby corridor-to-corridor edges!
              // Fixes sparse front corridor spines where diagonal chords to endpoints clip neighboring shops.
              if (rMeta.roomPoly && typeof CP.encode === "function") {
                const seenPairs = new Set();
                for (const u of corrNodesFl) {
                  if (!u || (u.node && u.node.blocked === true)) continue;
                  if (normalizeAccessTier(u.node && u.node.accessTier) !== rTier) continue;
                  if (distNodesM(u, rMeta) > 58) continue;
                  for (const vid of (corrAdjFl.get(u.id) || [])) {
                    const v = corrByIdFl.get(vid);
                    if (!v || (v.node && v.node.blocked === true)) continue;
                    const pk2 = u.id < v.id ? (u.id + "|" + v.id) : (v.id + "|" + u.id);
                    if (seenPairs.has(pk2)) continue;
                    seenPairs.add(pk2);
                    if (distNodesM(v, rMeta) > 58) continue;
                    const dx = v.lon - u.lon, dy = v.lat - u.lat, l2 = dx * dx + dy * dy;
                    if (l2 < 1e-12) continue;
                    const tRaw = ((rMeta.lon - u.lon) * dx + (rMeta.lat - u.lat) * dy) / l2;
                    if (tRaw < 0.08 || tRaw > 0.92) continue;
                    const tCl = Math.max(0.12, Math.min(0.88, tRaw));
                    let px = u.lon + tCl * dx, py = u.lat + tCl * dy;
                    // If the projected chord slightly grazes a wall, nudge 2.2 m outward along perpendicular toward open concourse
                    if (flWalls.some(w => px >= w.minLon && px <= w.maxLon && py >= w.minLat && py <= w.maxLat && ptInRing(px, py, w.poly))) {
                      const mLonC = Math.max(1e-6, Math.cos(py * Math.PI / 180) * mLatConst);
                      const odx = (px - rMeta.lon) * mLonC, ody = (py - rMeta.lat) * mLatConst;
                      const oLen = Math.hypot(odx, ody) || 1;
                      const nx = px + (odx / oLen * 2.4) / mLonC, ny = py + (ody / oLen * 2.4) / mLatConst;
                      if (((!shPoly || ptInRing(nx, ny, shPoly)) || (flCorrPolyList.length > 0 && ptNearCorridorPolysM(nx, ny, flCorrPolyList) <= 1.8)) && !flWalls.some(w => nx >= w.minLon && nx <= w.maxLon && ny >= w.minLat && ny <= w.maxLat && ptInRing(nx, ny, w.poly))) {
                        px = nx; py = ny;
                      } else continue;
                    }
                    if (shPoly && !ptInRing(px, py, shPoly) && !(flCorrPolyList.length > 0 && ptNearCorridorPolysM(px, py, flCorrPolyList) <= 1.8)) continue;
                    const projPt = { lon: Number(px.toFixed(6)), lat: Number(py.toFixed(6)), kind: "corridor" };
                    const centerD = distNodesM(projPt, rMeta);
                    const perimD = distPtToRingM(projPt.lon, projPt.lat, rMeta.roomPoly);
                    if (centerD > 58 && perimD > 22) continue;
                    if (segCrossesWallPolys(projPt, rMeta, flWalls, null, rMeta.roomPoly)) continue;
                    if (segCrossesWallPolys(u, projPt, flWalls, null, null) || segCrossesWallPolys(projPt, v, flWalls, null, null)) continue;
                    const side = classifyCorridorSide(rMeta, projPt.lon, projPt.lat);
                    const sidePen = side.isBackPerimeter ? 52 : (side.facesOpposingShops ? -14 : 0);
                    const sc = perimD + centerD * 0.14 + sidePen;
                    if (sc < bestSc) {
                      bestSc = sc;
                      bestCand = { cn: null, pt: projPt, splitEdge: { u, v }, d: Math.max(1, centerD), side, sc };
                    }
                  }
                }
              }
              return bestCand;
            };

            // (a) Repair wall-crossing corridor <-> room/lift/entrance edges (using front-concourse scoring + perpendicular T-junction projection!)
            const wallEdgesToCheck = [];
            for (const e of gEdges) {
              if (!walkSet.has(e.from) || !walkSet.has(e.to)) continue;
              if (e.stepFree === false || e.type === "escalator" || e.type === "stairs" || e.type === "lift") continue;
              const ma = nodeMetaMap.get(e.from), mb = nodeMetaMap.get(e.to);
              if (!ma || !mb) continue;
              if ((ma.kind === "corridor") === (mb.kind === "corridor")) continue;
              const cMeta = ma.kind === "corridor" ? ma : mb;
              const rMeta = ma.kind === "corridor" ? mb : ma;
              if (segCrossesWallPolys(cMeta, rMeta, flWalls, null, rMeta.roomPoly)) {
                wallEdgesToCheck.push({ e, cMeta, rMeta });
              }
            }
            for (const pair of wallEdgesToCheck) {
              const { e, cMeta, rMeta } = pair;
              const rTier = normalizeAccessTier(rMeta.node && rMeta.node.accessTier);
              if (rMeta.node && rMeta.node.blocked === true) continue;
              const bestCand = findBestFrontCorridorAttachment(rMeta, cMeta.id, rTier);
              let repairedW = false;
              if (bestCand) {
                const linkedCorr = attachShopToFrontCandidate(rMeta, bestCand, rTier);
                if (linkedCorr && isReachableWithout(cMeta.id, rMeta.id, cMeta.id, rMeta.id)) {
                  removeWalkEdge(cMeta.id, rMeta.id);
                  repairedW = true;
                }
              }
              if (!repairedW) e.piercesWall = true;
            }

            // (a2) Re-front shops trapped on a back exterior-wall service corridor (or carrying an unnecessary back-wall edge alongside a front concourse edge!)
            //      when a real front public concourse (facing opposing interior shops across the corridor) passes unobstructed right outside their storefront!
            for (const rMeta of walkNodes) {
              if (rMeta.kind === "corridor" || isVertKind(rMeta.kind) || rMeta.kind === "entrance" || rMeta.kind === "exit" || rMeta.kind === "doorway" || rMeta.kind === "door") continue;
              if (!rMeta.roomPoly || (rMeta.node && rMeta.node.blocked === true)) continue;
              const rTierF = normalizeAccessTier(rMeta.node && rMeta.node.accessTier);
              const curCorrNbrs = (wAdj.get(rMeta.id) || []).map(nb => nodeMetaMap.get(nb.to)).filter(m => m && m.kind === "corridor");
              if (!curCorrNbrs.length) continue;
              const backNbrs = curCorrNbrs.filter(cn => classifyCorridorSide(rMeta, cn.lon, cn.lat).isBackPerimeter);
              if (!backNbrs.length) continue;
              const hasExistingFront = curCorrNbrs.some(cn => classifyCorridorSide(rMeta, cn.lon, cn.lat).facesOpposingShops);
              let linkedFront = hasExistingFront ? curCorrNbrs.find(cn => classifyCorridorSide(rMeta, cn.lon, cn.lat).facesOpposingShops) : null;
              if (!linkedFront) {
                const frontCand = findBestFrontCorridorAttachment(rMeta, null, rTierF);
                if (frontCand && frontCand.side && frontCand.side.facesOpposingShops && !frontCand.side.isBackPerimeter) {
                  linkedFront = attachShopToFrontCandidate(rMeta, frontCand, rTierF);
                }
              }
              if (linkedFront) {
                const linkedDist = distNodesM(rMeta, linkedFront);
                for (const oldBack of backNbrs) {
                  if (oldBack.id === linkedFront.id) continue;
                  const oldDist = distNodesM(rMeta, oldBack);
                  // Never rip a shop off an immediate mapped-corridor doorstep (<= 12 m) to replace it with a far detour (> 22 m & > 2.5x farther)!
                  if (oldDist <= 12 && linkedDist > Math.max(22, oldDist * 2.5) && flCorrPolyList.length > 0 && ptNearCorridorPolysM(oldBack.lon, oldBack.lat, flCorrPolyList) <= 2.2) continue;
                  // Remove back-wall edge whenever the back corridor remains reachable from the floor graph (never creating a pass-through shop!)
                  if (isReachableWithout(oldBack.id, linkedFront.id, oldBack.id, rMeta.id) || (wAdj.get(oldBack.id) || []).length >= 2) {
                    removeWalkEdge(oldBack.id, rMeta.id);
                  }
                }
              }
            }

            // (a4) Corridor-to-Corridor Wall-Piercing Edge Pruning, 1/2-Corner Bending & Flagging!
            // Eliminates raw corridor chords (like c_U0_220 <-> c_U0_222 slicing through World Gems / Adelle / Bath & Body, or c_U2_36 <-> c_U2_37 slicing through Pepper Lunch!)
            // when a clean open concourse route or 1- or 2-waypoint bend around the pierced shop exists!
            const boundedCorrReachWithout = (srcId, dstId, skipA, skipB, limit) => {
              const distMap = new Map([[srcId, 0]]);
              const heap = [[0, srcId]];
              while (heap.length) {
                let bi = 0;
                for (let k = 1; k < heap.length; k++) if (heap[k][0] < heap[bi][0]) bi = k;
                const [curD, curId] = heap.splice(bi, 1)[0];
                if (curD > limit) return Infinity;
                if (curId === dstId) return curD;
                if (curD > (distMap.get(curId) ?? Infinity)) continue;
                for (const nb of (wAdj.get(curId) || [])) {
                  if ((curId === skipA && nb.to === skipB) || (curId === skipB && nb.to === skipA)) continue;
                  const nm = nodeMetaMap.get(nb.to);
                  if (!nm || (nm.id !== dstId && nm.kind !== "corridor")) continue;
                  const nd = curD + nb.d;
                  if (nd <= limit && nd < (distMap.get(nb.to) ?? Infinity)) {
                    distMap.set(nb.to, nd);
                    heap.push([nd, nb.to]);
                  }
                }
              }
              return Infinity;
            };
            const spawnSynthCorridorNode = (pt, uRef, cTier) => {
              const shPolyS = (uRef.shellIdx >= 0 && flShells[uRef.shellIdx]) ? flShells[uRef.shellIdx] : null;
              const snB = snapOpenCorridorCode(pt.lon, pt.lat, shPolyS);
              if (!snB) return null;
              let bId = "tj_" + fl + "_" + (++tjSeqFl);
              while (nodeMetaMap.has(bId)) bId = "tj_" + fl + "_" + (++tjSeqFl);
              const bNode = { id: bId, code: snB.code, label: "Mall Corridor", kind: "corridor", floor: fl, lat: snB.lat, lon: snB.lon, accessTier: cTier, synthetic: true };
              gNodes.push(bNode);
              const bMeta = { id: bId, node: bNode, lat: snB.lat, lon: snB.lon, floor: fl, order: uRef.order, kind: "corridor", shellIdx: uRef.shellIdx, roomPoly: null, roomSpanM: 0 };
              nodeMetaMap.set(bId, bMeta);
              if (allMetasByFloor.has(fl)) allMetasByFloor.get(fl).push(bMeta);
              corrNodesFl.push(bMeta); corrByIdFl.set(bId, bMeta); corrAdjFl.set(bId, new Set()); corrDegFl.set(bId, 2);
              wAdj.set(bId, []); sameFlAdj.set(bId, []); walkSet.add(bId);
              return bMeta;
            };
            const linkCorrPair = (aM, bM, cTier) => {
              if (!aM || !bM || aM.id === bM.id) return;
              if ((wAdj.get(aM.id) || []).some(nb => nb.to === bM.id)) return;
              const dLink = Math.max(1, distNodesM(aM, bM));
              pushCleanEdge({ from: aM.id, to: bM.id, type: "corridor", label: "Mall Corridor", stepFree: true, kind: "corridor", accessTier: cTier });
              sameFlAdj.get(aM.id).push(bM.id); sameFlAdj.get(bM.id).push(aM.id);
              wAdj.get(aM.id).push({ to: bM.id, d: dLink }); wAdj.get(bM.id).push({ to: aM.id, d: dLink });
              corrAdjFl.get(aM.id).add(bM.id); corrAdjFl.get(bM.id).add(aM.id);
            };
            const findCornerBendAroundWalls = (u, v, hitWalls, maxTotalD) => {
              const shPolyCw = (u.shellIdx >= 0 && flShells[u.shellIdx]) ? flShells[u.shellIdx] : null;
              const mLonCw = Math.max(1e-6, Math.cos(((u.lat + v.lat) * 0.5) * Math.PI / 180) * mLatConst);
              const cands = [];
              for (const hw of hitWalls.slice(0, 4)) {
                const poly = hw.poly;
                if (!poly || poly.length < 4) continue;
                let cx = 0, cy = 0, vn = poly.length - 1;
                for (let k = 0; k < vn; k++) { cx += poly[k][0]; cy += poly[k][1]; }
                cx /= Math.max(1, vn); cy /= Math.max(1, vn);
                for (let k = 0; k < vn; k++) {
                  const vx = poly[k][0], vy = poly[k][1];
                  const ox = (vx - cx) * mLonCw, oy = (vy - cy) * mLatConst;
                  const oLen = Math.hypot(ox, oy) || 1;
                  for (const pushM of [2.8, 4.8]) {
                    const bx = vx + (ox / oLen * pushM) / mLonCw;
                    const by = vy + (oy / oLen * pushM) / mLatConst;
                    const snC = snapOpenCorridorCode(bx, by, shPolyCw);
                    if (!snC) continue;
                    cands.push({ lon: snC.lon, lat: snC.lat, code: snC.code, kind: "corridor" });
                  }
                }
              }
              // 1-waypoint bend first
              let bestPath = null, bestD = maxTotalD;
              const visFromU = [], visToV = [];
              for (const bp of cands) {
                const du = distNodesM(u, bp), dv = distNodesM(bp, v);
                if (du + dv >= bestD) continue;
                const okU = !segCrossesWallPolys(u, bp, flWalls, null, null);
                const okV = !segCrossesWallPolys(bp, v, flWalls, null, null);
                if (okU && okV) {
                  bestD = du + dv;
                  bestPath = [bp];
                } else {
                  if (okU && du < bestD) visFromU.push({ bp, d: du });
                  if (okV && dv < bestD) visToV.push({ bp, d: dv });
                }
              }
              if (bestPath) return bestPath;
              // 2-waypoint bend around rectangular shop blocks (capped to 10 closest each side)
              visFromU.sort((a, b) => a.d - b.d);
              visToV.sort((a, b) => a.d - b.d);
              for (const p1 of visFromU.slice(0, 10)) {
                for (const p2 of visToV.slice(0, 10)) {
                  const midD = distNodesM(p1.bp, p2.bp);
                  const tot = p1.d + midD + p2.d;
                  if (tot >= bestD || midD < 1.5) continue;
                  if (!segCrossesWallPolys(p1.bp, p2.bp, flWalls, null, null)) {
                    bestD = tot;
                    bestPath = [p1.bp, p2.bp];
                  }
                }
              }
              return bestPath;
            };
            const corrWallEdges = [];
            for (const e of gEdges) {
              if (!corrByIdFl.has(e.from) || !corrByIdFl.has(e.to)) continue;
              if (e.stepFree === false || e.type === "escalator" || e.type === "stairs" || e.type === "lift" || e.blocked) continue;
              if (e.isBuildingPassage === true || /\b(?:link\s*corridor|skybridge|footbridge|covered\s*passage|underpass|tunnel)\b/i.test(String(e.label || ""))) continue;
              const u = corrByIdFl.get(e.from), v = corrByIdFl.get(e.to);
              if (!u || !v) continue;
              if (segCrossesWallPolys(u, v, flWalls, null, null)) {
                corrWallEdges.push({ e, u, v, d: Math.max(1, distNodesM(u, v)) });
              }
            }
            for (const cw of corrWallEdges) {
              const { e, u, v, d } = cw;
              // 1. If a clean corridor-only detour already exists nearby (including walking around a hospital/campus wing!), prune this wall-piercing chord!
              const altLimit = Math.max(d * 6.5, d + 240);
              const altD = boundedCorrReachWithout(u.id, v.id, u.id, v.id, altLimit);
              if (isFinite(altD)) {
                removeWalkEdge(u.id, v.id);
                continue;
              }
              // 2. Otherwise try bending cleanly around the pierced shop polygon(s) with 1 or 2 open-concourse corner waypoints!
              const hitWalls = flWalls.filter(w => segCrossesWallPolys(u, v, [w], null, null));
              const bendPts = findCornerBendAroundWalls(u, v, hitWalls, d * 2.4 + 35);
              if (bendPts && bendPts.length) {
                const cTier = normalizeAccessTier((u.node && u.node.accessTier) || "public");
                const spawned = bendPts.map(bp => spawnSynthCorridorNode(bp, u, cTier)).filter(Boolean);
                if (spawned.length === bendPts.length) {
                  removeWalkEdge(u.id, v.id);
                  let prev = u;
                  for (const spM of spawned) { linkCorrPair(prev, spM, cTier); prev = spM; }
                  linkCorrPair(prev, v, cTier);
                  continue;
                }
              }
              // 3. Last resort (essential bridge): keep connected but flag piercesWall so router prefers unobstructed paths!
              e.piercesWall = true;
            }

            // (a4b) Closed-concourse perimeter linker (heals legacy hub-and-spoke concourses like Central Concourse
            // where perimeter corridor vertices 40-68 m apart along the SAME white concourse polygon weren't chained together!).
            // Strictly requires the chord to stay inside mapped white corridor polygons (bending around grazed corners if needed).
            if (flCorrPolyList.length >= 1 && corrNodesFl.length >= 2) {
              const perCands = [];
              const origCorrLen = corrNodesFl.length;
              for (let i = 0; i < origCorrLen; i++) {
                const u = corrNodesFl[i];
                if (!u || (u.node && u.node.blocked === true)) continue;
                const uTier = normalizeAccessTier(u.node && u.node.accessTier);
                const uSet = corrAdjFl.get(u.id);
                for (let j = i + 1; j < origCorrLen; j++) {
                  const v = corrNodesFl[j];
                  if (!v || (v.node && v.node.blocked === true) || uSet.has(v.id)) continue;
                  if (normalizeAccessTier(v.node && v.node.accessTier) !== uTier) continue;
                  const d = distNodesM(u, v);
                  if (d < 6 || d > 68) continue;
                  if (!segStaysInCorridorPolys(u, v, flCorrPolyList, 2.5)) continue;
                  perCands.push({ u, v, d });
                }
              }
              perCands.sort((a, b) => a.d - b.d);
              let addedPer = 0;
              for (const pc of perCands) {
                if (addedPer >= 90) break;
                const curD = boundedCorrReachWithout(pc.u.id, pc.v.id, "", "", pc.d * 1.25);
                if (curD <= pc.d * 1.25) continue;
                const cTier = normalizeAccessTier((pc.u.node && pc.u.node.accessTier) || "public");
                if (!segCrossesWallPolys(pc.u, pc.v, flWalls, null, null)) {
                  linkCorrPair(pc.u, pc.v, cTier);
                  corrDegFl.set(pc.u.id, corrAdjFl.get(pc.u.id).size);
                  corrDegFl.set(pc.v.id, corrAdjFl.get(pc.v.id).size);
                  deadEndSpurIdsFl.delete(pc.u.id);
                  deadEndSpurIdsFl.delete(pc.v.id);
                  addedPer++;
                } else {
                  const hitWsP = flWalls.filter(w => segCrossesWallPolys(pc.u, pc.v, [w], null, null));
                  if (hitWsP.length <= 2) {
                    const bPts = findCornerBendAroundWalls(pc.u, pc.v, hitWsP, pc.d * 1.6 + 15);
                    if (bPts && bPts.length && bPts.every(bp => ptNearCorridorPolysM(bp.lon, bp.lat, flCorrPolyList) <= 2.5)) {
                      const spawned = bPts.map(bp => spawnSynthCorridorNode(bp, pc.u, cTier)).filter(Boolean);
                      if (spawned.length === bPts.length) {
                        let prev = pc.u;
                        for (const spM of spawned) { linkCorrPair(prev, spM, cTier); prev = spM; }
                        linkCorrPair(prev, pc.v, cTier);
                        corrDegFl.set(pc.u.id, corrAdjFl.get(pc.u.id).size);
                        corrDegFl.set(pc.v.id, corrAdjFl.get(pc.v.id).size);
                        deadEndSpurIdsFl.delete(pc.u.id);
                        deadEndSpurIdsFl.delete(pc.v.id);
                        addedPer++;
                      }
                    }
                  }
                }
              }
            }

            // (a3) Direct unobstructed corridor attachment for rooms AND lifts/entrances/verticals that have ZERO direct corridor edges,
            // OR whose ONLY corridor edge(s) are absurd cross-mall chords (> 40 m, e.g. Vue 124 m, JD Sports 140 m, Car Park Lifts 77 m!).
            // Strictly wall-checked — NEVER injects a wall-blind fallback edge across a neighboring shop!
            for (const rMeta of walkNodes) {
              if (rMeta.kind === "corridor") continue;
              if (rMeta.node && rMeta.node.blocked === true) continue;
              // Honor EVERY explicit bound entrance/exit regardless of building span (large hospital/campus wings
              // can be 45-90 m wide so their center sits 25-45 m from their marked front door — NEVER punch a back-wall door!)
              const hasExplicitDoorA3 = (wAdj.get(rMeta.id) || []).some(nb => {
                const nm = nodeMetaMap.get(nb.to);
                return nm && (nm.kind === "entrance" || nm.kind === "exit" || nm.kind === "doorway" || nm.kind === "door");
              });
              if (hasExplicitDoorA3) continue;
              const corrNbrsA3 = (wAdj.get(rMeta.id) || [])
                .map(nb => ({ nb, m: nodeMetaMap.get(nb.to) }))
                .filter(x => x.m && x.m.kind === "corridor");
              const rTierD = normalizeAccessTier(rMeta.node && rMeta.node.accessTier);
              if (corrNbrsA3.length > 0) {
                const minCorrD = corrNbrsA3.reduce((acc, x) => Math.min(acc, x.nb.d), Infinity);
                const isSingleFrontRetailA3 = Boolean(
                  rMeta.roomPoly && rMeta.roomSpanM < 45 &&
                  (RETAIL_WALL_CATS.has(rMeta.cat) || rMeta.cat === "room") &&
                  rMeta.cat !== "anchor" && rMeta.cat !== "department_store" && rMeta.cat !== "supermarket"
                );
                // If a room's nearest corridor edge is > 11 m (or lands outside mapped corridor polygons) while a strictly closer
                // unobstructed node inside a mapped corridor polygon sits right outside its front door (<= 14 m), link that front door too!
                // NEVER punch a second opposite-side backdoor (>= 115 deg from an existing clean corridor) on < 45 m retail shops!
                if (minCorrD <= 40 && flCorrPolyList.length > 0 && !isVertKind(rMeta.kind) && rMeta.kind !== "entrance" && rMeta.kind !== "exit" && rMeta.kind !== "doorway" && rMeta.kind !== "door") {
                  let bestCloseCorr = null, bestCloseD = Math.min(14, minCorrD * 0.90);
                  for (const cn of corrNodesFl) {
                    if (!cn || (cn.node && cn.node.blocked === true)) continue;
                    if (normalizeAccessTier(cn.node && cn.node.accessTier) !== rTierD) continue;
                    if (corrNbrsA3.some(x => x.m.id === cn.id)) continue;
                    const dC = distNodesM(cn, rMeta);
                    if (dC >= bestCloseD || dC < 1) continue;
                    if (ptNearCorridorPolysM(cn.lon, cn.lat, flCorrPolyList) > 0.5) continue;
                    if (segCrossesWallPolys(cn, rMeta, flWalls, null, rMeta.roomPoly)) continue;
                    if (rMeta.roomPoly && classifyCorridorSide(rMeta, cn.lon, cn.lat).isBackPerimeter) continue;
                    if (isSingleFrontRetailA3 && minCorrD <= 22) {
                      const candAng = Math.atan2(cn.lat - rMeta.lat, (cn.lon - rMeta.lon) * Math.cos(rMeta.lat * Math.PI / 180)) * 180 / Math.PI;
                      const isOppositeWall = corrNbrsA3.some(x => {
                        if (x.nb.d > 24 || x.nb.d < 2) return false;
                        const exAng = Math.atan2(x.m.lat - rMeta.lat, (x.m.lon - rMeta.lon) * Math.cos(rMeta.lat * Math.PI / 180)) * 180 / Math.PI;
                        let diff = Math.abs(candAng - exAng) % 360;
                        if (diff > 180) diff = 360 - diff;
                        return diff >= 115;
                      });
                      if (isOppositeWall) continue;
                    }
                    bestCloseD = dC;
                    bestCloseCorr = cn;
                  }
                  if (bestCloseCorr) {
                    pushCleanEdge({ from: bestCloseCorr.id, to: rMeta.id, type: "corridor", label: "Walkway", stepFree: true, kind: "corridor", accessTier: rTierD });
                    sameFlAdj.get(bestCloseCorr.id).push(rMeta.id); sameFlAdj.get(rMeta.id).push(bestCloseCorr.id);
                    wAdj.get(bestCloseCorr.id).push({ to: rMeta.id, d: bestCloseD }); wAdj.get(rMeta.id).push({ to: bestCloseCorr.id, d: bestCloseD });
                  }
                }
                if (minCorrD <= 40) continue;
                let nearCand = findBestFrontCorridorAttachment(rMeta, null, rTierD);
                if (nearCand && nearCand.d <= 36 && nearCand.d < minCorrD * 0.55) {
                  for (const oldC of corrNbrsA3) {
                    if (oldC.nb.d > 40 && oldC.nb.d > nearCand.d * 1.8) {
                      removeWalkEdge(rMeta.id, oldC.m.id);
                    }
                  }
                  attachShopToFrontCandidate(rMeta, nearCand, rTierD);
                } else if (!nearCand && minCorrD > 55) {
                  // Try 1-2 corner wall-free bend to the nearest degree>=2 corridor within 38 m (e.g. JD Sports behind Vision Express!)
                  let bestBendCorr = null, bestBendPts = null, bestBendD = Infinity;
                  for (const cn of corrNodesFl) {
                    if (cn.node && cn.node.blocked === true) continue;
                    if (normalizeAccessTier(cn.node && cn.node.accessTier) !== rTierD) continue;
                    if (deadEndSpurIdsFl.has(cn.id) || (corrDegFl.get(cn.id) || 0) < 2) continue;
                    const dC = distNodesM(cn, rMeta);
                    if (dC > 38 || dC >= minCorrD * 0.45) continue;
                    const hitWsC = flWalls.filter(w => w.poly !== rMeta.roomPoly && segCrossesWallPolys(cn, rMeta, [w], null, rMeta.roomPoly));
                    const bPts = hitWsC.length ? findCornerBendAroundWalls(cn, rMeta, hitWsC, dC * 2.2 + 25) : null;
                    if (bPts && bPts.length) {
                      let tot = 0, prevP = cn;
                      for (const bp of bPts) { tot += distNodesM(prevP, bp); prevP = bp; }
                      tot += distNodesM(prevP, rMeta);
                      if (tot < bestBendD && tot < minCorrD * 0.65) {
                        bestBendD = tot; bestBendCorr = cn; bestBendPts = bPts;
                      }
                    }
                  }
                  if (bestBendCorr && bestBendPts) {
                    const spawned = bestBendPts.map(bp => spawnSynthCorridorNode(bp, bestBendCorr, rTierD)).filter(Boolean);
                    if (spawned.length === bestBendPts.length) {
                      let prev = bestBendCorr;
                      for (const spM of spawned) { linkCorrPair(prev, spM, rTierD); prev = spM; }
                      const dLast = Math.max(1, distNodesM(prev, rMeta));
                      pushCleanEdge({ from: prev.id, to: rMeta.id, type: "corridor", label: "Walkway", stepFree: true, kind: "corridor", accessTier: rTierD });
                      sameFlAdj.get(prev.id).push(rMeta.id); sameFlAdj.get(rMeta.id).push(prev.id);
                      wAdj.get(prev.id).push({ to: rMeta.id, d: dLast }); wAdj.get(rMeta.id).push({ to: prev.id, d: dLast });
                      for (const oldC of corrNbrsA3) {
                        if (oldC.nb.d > 40 && oldC.nb.d > bestBendD * 1.5) removeWalkEdge(rMeta.id, oldC.m.id);
                      }
                    }
                  }
                }
                continue;
              }
              if (rMeta.kind === "lift" || rMeta.kind === "elevator" || rMeta.kind === "ramp") {
                // Guarantee EVERY public lift/ramp landing (including synthesized vl_* landings like Gunwharf Quays Lift (G)!)
                // opens directly onto a same-floor public corridor — never stranded behind stairs, escalators, or closed retail shops!
                let bestLiftCorr = null, bestLiftSc = Infinity, bestLiftHitW = false;
                for (const cn of corrNodesFl) {
                  if (!cn || (cn.node && cn.node.blocked === true) || isHealForbiddenNode(cn)) continue;
                  if (normalizeAccessTier(cn.node && cn.node.accessTier) !== rTierD) continue;
                  if (rMeta.shellIdx >= 0 && cn.shellIdx >= 0 && rMeta.shellIdx !== cn.shellIdx) continue;
                  const dC = distNodesM(cn, rMeta);
                  if (dC > 45) continue;
                  const hitW = flWalls.length > 0 && segCrossesWallPolys(cn, rMeta, flWalls, null, rMeta.roomPoly);
                  if (hitW && dC > 26) continue;
                  const sc = dC + (hitW ? 220 : 0);
                  if (sc < bestLiftSc) { bestLiftSc = sc; bestLiftCorr = cn; bestLiftHitW = hitW; }
                }
                if (bestLiftCorr) {
                  const leObj = { from: bestLiftCorr.id, to: rMeta.id, type: "corridor", label: "Lift Lobby", stepFree: true, kind: "corridor", accessTier: rTierD };
                  if (!bestLiftHitW || distNodesM(bestLiftCorr, rMeta) <= 22) leObj.doorwayHealed = true;
                  pushCleanEdge(leObj);
                  sameFlAdj.get(bestLiftCorr.id).push(rMeta.id); sameFlAdj.get(rMeta.id).push(bestLiftCorr.id);
                  const dl = Math.max(1, distNodesM(bestLiftCorr, rMeta));
                  wAdj.get(bestLiftCorr.id).push({ to: rMeta.id, d: dl }); wAdj.get(rMeta.id).push({ to: bestLiftCorr.id, d: dl });
                }
                continue;
              }
              if (isVertKind(rMeta.kind) || rMeta.kind === "entrance" || rMeta.kind === "exit" || rMeta.kind === "doorway" || rMeta.kind === "door") continue;
              const directCand = findBestFrontCorridorAttachment(rMeta, null, rTierD);
              if (directCand) {
                const candPerimD = rMeta.roomPoly ? distPtToRingM(directCand.pt.lon, directCand.pt.lat, rMeta.roomPoly) : directCand.d;
                if (directCand.d <= 62 || candPerimD <= 24) {
                  attachShopToFrontCandidate(rMeta, directCand, rTierD);
                }
              }
            }

            // (b) Wide-building (>= 18 m) or named link-corridor unobstructed through-corridor frontage snap
            // NEVER attach back-doors to entrance/exit nodes (prevents turning a single shop door into a front-to-back shop tunnel!),
            // and NEVER assume regular <45 m retail shops that already have a <=14 m front corridor can be entered from behind!
            for (const rMeta of walkNodes) {
              if (rMeta.kind === "corridor" || isVertKind(rMeta.kind) || rMeta.kind === "entrance" || rMeta.kind === "exit" || rMeta.kind === "gate" || rMeta.kind === "doorway" || rMeta.kind === "door") continue;
              if (rMeta.node && rMeta.node.blocked === true) continue;
              const rTierB = normalizeAccessTier(rMeta.node && rMeta.node.accessTier);
              const isLinkRm = isLinkRoomName(rMeta.node && rMeta.node.label);
              if (!isLinkRm && (!rMeta.roomPoly || !(rMeta.roomSpanM >= 18))) continue;
              const rCatLowB = String(rMeta.cat || (rMeta.node && rMeta.node.category) || "").toLowerCase();
              const isRegularRetailShop = !isLinkRm && RETAIL_WALL_CATS.has(rCatLowB) && !(rMeta.roomSpanM >= 45);
              if (isRegularRetailShop) {
                const hasFrontCorr = (wAdj.get(rMeta.id) || []).some(nb => {
                  const nm = nodeMetaMap.get(nb.to);
                  return nm && nm.kind === "corridor" && nb.d <= 16;
                });
                if (hasFrontCorr) continue;
              }
              const existingNbrs = new Set((wAdj.get(rMeta.id) || []).map(nb => nb.to));
              const hasExplicitDoor = Array.from(existingNbrs).some(nid => {
                const nm = nodeMetaMap.get(nid);
                return nm && (nm.kind === "entrance" || nm.kind === "exit" || nm.kind === "doorway" || nm.kind === "door");
              });
              if (hasExplicitDoor) continue;
              const frontageCands = [];
              for (const cn of corrNodesFl) {
                if (existingNbrs.has(cn.id)) continue;
                if (cn.node && cn.node.blocked === true) continue;
                if (normalizeAccessTier(cn.node && cn.node.accessTier) !== rTierB) continue;
                if (deadEndSpurIdsFl.has(cn.id) || (corrDegFl.get(cn.id) || 0) < 2) continue;
                const perimD = rMeta.roomPoly ? distPtToRingM(cn.lon, cn.lat, rMeta.roomPoly) : distNodesM(cn, rMeta);
                if (perimD > (rMeta.roomPoly ? 14 : 26)) continue;
                if (segCrossesWallPolys(cn, rMeta, flWalls, null, rMeta.roomPoly)) continue;
                if (rMeta.roomPoly && classifyCorridorSide(rMeta, cn.lon, cn.lat).isBackPerimeter) continue;
                const centerD = distNodesM(cn, rMeta);
                frontageCands.push({ cn, perimD, centerD, sc: perimD + centerD * 0.12 });
              }
              frontageCands.sort((a, b) => a.sc - b.sc);
              for (const fc of frontageCands) {
                const limit = fc.centerD + 22;
                const curReach = boundedReach(rMeta.id, fc.cn.id, limit);
                if (curReach > limit) {
                  pushCleanEdge({ from: fc.cn.id, to: rMeta.id, type: "corridor", label: "Walkway", stepFree: true, kind: "corridor", accessTier: rTierB });
                  sameFlAdj.get(fc.cn.id).push(rMeta.id);
                  sameFlAdj.get(rMeta.id).push(fc.cn.id);
                  wAdj.get(fc.cn.id).push({ to: rMeta.id, d: Math.max(1, fc.centerD) });
                  wAdj.get(rMeta.id).push({ to: fc.cn.id, d: Math.max(1, fc.centerD) });
                  break;
                }
              }
            }

            // (a5) Eliminate private-shop corridor bridges (e.g. The Executive or Erha Apothecary bridging two adjacent concourse spines!)
            // Runs AFTER (b) so frontage-snapped shops also link their open-concourse neighbors directly around the shop exterior!
            for (const rMeta of walkNodes) {
              if (rMeta.kind === "corridor" || isVertKind(rMeta.kind) || rMeta.kind === "entrance" || rMeta.kind === "exit" || rMeta.kind === "doorway" || rMeta.kind === "door") continue;
              if (!rMeta.roomPoly || (rMeta.node && rMeta.node.blocked === true)) continue;
              if (isLinkRoomName(rMeta.node && rMeta.node.label)) continue;
              const corrNbrs = (wAdj.get(rMeta.id) || []).map(nb => nodeMetaMap.get(nb.to)).filter(m => m && m.kind === "corridor");
              if (corrNbrs.length < 2) continue;
              const cTier = normalizeAccessTier((rMeta.node && rMeta.node.accessTier) || "public");
              for (let i = 0; i < corrNbrs.length; i++) {
                for (let j = i + 1; j < corrNbrs.length; j++) {
                  const ca = corrNbrs[i], cb = corrNbrs[j];
                  if (isFinite(boundedCorrReachWithout(ca.id, cb.id, rMeta.id, ca.id, 110))) continue;
                  const dAB = Math.max(1, distNodesM(ca, cb));
                  if (dAB > 65) continue;
                  if (!segCrossesWallPolys(ca, cb, flWalls, null, null)) {
                    linkCorrPair(ca, cb, cTier);
                  } else {
                    const hitWs = flWalls.filter(w => segCrossesWallPolys(ca, cb, [w], null, null));
                    const bendPts = findCornerBendAroundWalls(ca, cb, hitWs, dAB * 2.4 + 35);
                    if (bendPts && bendPts.length) {
                      const spawned = bendPts.map(bp => spawnSynthCorridorNode(bp, ca, cTier)).filter(Boolean);
                      if (spawned.length === bendPts.length) {
                        let prev = ca;
                        for (const spM of spawned) { linkCorrPair(prev, spM, cTier); prev = spM; }
                        linkCorrPair(prev, cb, cTier);
                      }
                    }
                  }
                }
              }
            }
          }
        }

        // Pass D: Global disconnected-island healer (fixes orphaned synthetic vertical bubbles like Car Park C / Sushi Tei
        // and unlinked Ground car parks / gates without ever fabricating fake lifts where none exist!).
        const globAdj = new Map();
        for (const id of nodeMetaMap.keys()) globAdj.set(id, []);
        for (const e of gEdges) {
          if (globAdj.has(e.from) && globAdj.has(e.to)) {
            globAdj.get(e.from).push(e.to);
            globAdj.get(e.to).push(e.from);
          }
        }
        const gSeen = new Set(), gComps = [];
        for (const id of nodeMetaMap.keys()) {
          if (gSeen.has(id)) continue;
          const q = [id], comp = [];
          gSeen.add(id);
          while (q.length) {
            const u = q.shift();
            comp.push(nodeMetaMap.get(u));
            for (const v of (globAdj.get(u) || [])) {
              if (!gSeen.has(v)) { gSeen.add(v); q.push(v); }
            }
          }
          gComps.push(comp);
        }
        if (gComps.length >= 2) {
          gComps.sort((a, b) => b.length - a.length);
          const mainNodes = gComps[0];
          const isBridgeBlockedD = (m) => {
            if (!m || !m.node) return true;
            if (m.node.blocked === true || m.node.publicAccess === false) return true;
            if (m.node.accessibility && m.node.accessibility.publicAccess === false) return true;
            const mk = String(m.kind || "").toLowerCase();
            if (mk === "fire_exit" || mk === "emergency_exit" || m.node.emergencyOnly === true || m.node.alarmed === true) return true;
            if (/\b(?:fire[\s-]*exit|emergency[\s-]*exit|alarmed[\s-]*exit)\b/i.test(String(m.node.label || ""))) return true;
            if (m.node.portalDirection === "exit_only" || m.node.portalDirection === "entry_only") return true;
            return false;
          };
          for (let ci = 1; ci < gComps.length; ci++) {
            const isl = gComps[ci];
            let bestSame = null, bestSameD = Infinity;
            for (const u of isl) {
              if (isBridgeBlockedD(u)) continue;
              const flWallsD = (buildingEntriesByFl.get(u.floor) || []).filter(e => e.isWall);
              for (const v of mainNodes) {
                if (isBridgeBlockedD(v)) continue;
                if (u.floor !== v.floor) continue;
                if (normalizeAccessTier(u.node.accessTier) !== normalizeAccessTier(v.node.accessTier)) continue;
                // On upper/basement floors, NEVER fabricate mid-air walkways between separate building shells!
                if (u.floor !== "U0") {
                  if (u.shellIdx >= 0 && v.shellIdx >= 0 && u.shellIdx !== v.shellIdx) continue;
                }
                const d = distNodesM(u, v);
                const maxD = u.floor === "U0" ? 180 : ((u.shellIdx >= 0 && u.shellIdx === v.shellIdx) ? 120 : 30);
                if (d > maxD) continue;
                const hitWallD = flWallsD.length > 0 && segCrossesWallPolys(u, v, flWallsD, u.kind === "corridor" ? null : u.roomPoly, v.kind === "corridor" ? null : v.roomPoly);
                const kindPenD = (u.kind === "corridor" || u.kind === "entrance" ? 0 : (isNonSfVertKind(u.kind) ? 60 : 50)) +
                  (v.kind === "corridor" || v.kind === "entrance" ? 0 : (isNonSfVertKind(v.kind) ? 60 : 50));
                const pen = kindPenD + (hitWallD ? 450 : 0);
                if (d + pen < bestSameD) { bestSameD = d + pen; bestSame = { u, v, d, hitWall: hitWallD }; }
              }
            }
            if (bestSame) {
              const crossShellU0 = bestSame.u.floor === "U0" && (bestSame.u.shellIdx !== bestSame.v.shellIdx || bestSame.u.shellIdx < 0 || bestSame.v.shellIdx < 0);
              const lbl = crossShellU0 ? "Outdoor Walkway" : (bestSame.u.floor === "U0" ? "Walkway" : "Lift Lobby");
              const dEdge = { from: bestSame.u.id, to: bestSame.v.id, type: "corridor", label: lbl, kind: "corridor", unverifiedBridge: true, accessibility: { stepFree: "unknown", kind: "corridor" }, accessTier: bestSame.u.node.accessTier || "public" };
              if (crossShellU0 && bestSame.d > 25) dEdge.outdoor = true;
              if (bestSame.hitWall) dEdge.piercesWall = true;
              pushCleanEdge(dEdge);
              mainNodes.push(...isl);
            }
          }
        }

        // Pass E: Detect & repair same-floor edges (>= 12 m) that spill outside a concave building shell polygon!
        // Where a strictly-interior bend around concave shell corners exists, bend the corridor edge inside the walls
        // so both graph distances/steps AND 2D/3D lines stay strictly inside the building; otherwise flag cutsOutsideShell.
        if (shellsByFl.size > 0) {
          const insetCacheByShell = new WeakMap();
          let bendNodeSeq = 0;
          const bendEdgesToAdd = [];
          const origEdgeLen = gEdges.length;
          for (let ei = 0; ei < origEdgeLen; ei++) {
            const e = gEdges[ei];
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            // Always clear stale cutsOutsideShell from older revs before re-evaluating geometry
            if (e.cutsOutsideShell) delete e.cutsOutsideShell;
            // Outdoor footpaths & campus roads are intentionally outside indoor building shells
            if (e.outdoor === true || String(e.environment || "").toLowerCase() === "outdoor") continue;
            const dM = CP.haversineMeters ? CP.haversineMeters(ma.lat, ma.lon, mb.lat, mb.lon) : 0;
            if (dM < 12) continue;
            const flShells = shellsByFl.get(ma.floor) || [];
            if (!flShells.length) continue;
            const sharedShell = (ma.shellIdx >= 0 && ma.shellIdx === mb.shellIdx && flShells[ma.shellIdx])
              ? flShells[ma.shellIdx]
              : flShells.find(poly => ptInRing(ma.lon, ma.lat, poly) && ptInRing(mb.lon, mb.lat, poly));
            if (!sharedShell) continue;
            const flCorrPolysE = corrPolysByFl.get(ma.floor) || [];
            let outHits = 0;
            let maxOutM = 0;
            for (let k = 1; k <= 5; k++) {
              const t = k / 6;
              const px = ma.lon + (mb.lon - ma.lon) * t, py = ma.lat + (mb.lat - ma.lat) * t;
              if (!ptInRing(px, py, sharedShell)) {
                // Walking along a mapped open-air corridor / entrance plaza outside a concave shell notch is valid walkable concourse, NOT cutsOutsideShell!
                if (flCorrPolysE.length > 0 && ptNearCorridorPolysM(px, py, flCorrPolysE) <= 2.2) continue;
                const od = distPtToRingM(px, py, sharedShell);
                if (od > maxOutM) maxOutM = od;
                if (od > 1.5) outHits++;
              }
            }
            const midLon = (ma.lon + mb.lon) * 0.5, midLat = (ma.lat + mb.lat) * 0.5;
            const midInCorrE = flCorrPolysE.length > 0 && ptNearCorridorPolysM(midLon, midLat, flCorrPolysE) <= 2.2;
            const midOutM = (ptInRing(midLon, midLat, sharedShell) || midInCorrE) ? 0 : distPtToRingM(midLon, midLat, sharedShell);
            const aIn = ptInRing(ma.lon, ma.lat, sharedShell), bIn = ptInRing(mb.lon, mb.lat, sharedShell);
            const isSurfOutAccessE = (m) => Boolean(m && m.floor === "U0" && (
              /^(?:parking|car_park|taxi|cab_pickup|dropoff|transit|bus)$/.test(String(m.cat || m.kind || "").toLowerCase()) ||
              /\b(?:car\s*park|coach\s*park|taxi\s*rank|drop[\s-]*off|bus\s*stop)\b/i.test(String((m.node && m.node.label) || ""))
            ));
            // If an endpoint sits outside the building shell or is a ground-floor outdoor Car Park/Taxi/Bus spot,
            // exiting the shell is required to reach it — never flag cutsOutsideShell on non-corridor outdoor/entrance links!
            if (((!aIn || !bIn) || isSurfOutAccessE(ma) || isSurfOutAccessE(mb)) && (ma.kind !== "corridor" || mb.kind !== "corridor")) continue;
            if (!(outHits >= 2 || midOutM > 3.5 || maxOutM > 6.0)) continue;

            // Attempt interior corner-bend repair ONLY on corridor-less shells (e.g. L-shaped buildings with no mapped corridor polygons).
            // On floors that ALREADY have mapped official corridors (>= 2 corridor polygons), NEVER fabricate blind outer-wall chords
            // across retail shops — flag cutsOutsideShell so routing strictly follows the real mapped corridors!
            const et = String(e.type || "corridor").toLowerCase();
            const hasMappedCorridorsFl = (corrPolyCountByFl.get(ma.floor) || 0) >= 2;
            const aNearShell = aIn || distPtToRingM(ma.lon, ma.lat, sharedShell) <= 14.0;
            const bNearShell = bIn || distPtToRingM(mb.lon, mb.lat, sharedShell) <= 14.0;
            const canBend = !hasMappedCorridorsFl && typeof CP.encode === "function" && !e.oneWay && e.blocked !== true && et !== "lift" && et !== "escalator" && et !== "stairs" && aNearShell && bNearShell;
            let repaired = false;
            if (canBend) {
              const flWalls = (buildingEntriesByFl.get(ma.floor) || []).filter(x => x.isWall);
              let insetPts = insetCacheByShell.get(sharedShell);
              if (!insetPts) {
                insetPts = buildShellInsetPts(sharedShell, 2.4, flWalls);
                insetCacheByShell.set(sharedShell, insetPts);
              }
              if (insetPts.length >= 1) {
                const pts = [{ lon: ma.lon, lat: ma.lat, out: !aIn, kind: ma.kind }, { lon: mb.lon, lat: mb.lat, out: !bIn, kind: mb.kind }].concat(insetPts.map(ip => ({ lon: ip.lon, lat: ip.lat, kind: "corridor" })));
                const P = pts.length;
                const dArr = new Array(P).fill(Infinity);
                const pArr = new Array(P).fill(-1);
                const vis = new Array(P).fill(false);
                dArr[0] = 0;
                const segInOk = (pa, pb) => {
                  const kStart = pa.out ? 2 : 1;
                  const kEnd = pb.out ? 6 : 7;
                  for (let k = kStart; k <= kEnd; k++) {
                    const t = k / 8;
                    const px = pa.lon + (pb.lon - pa.lon) * t, py = pa.lat + (pb.lat - pa.lat) * t;
                    if (!ptInRing(px, py, sharedShell) && distPtToRingM(px, py, sharedShell) > 0.6) return false;
                  }
                  if (flWalls.length && segCrossesWallPolys(pa, pb, flWalls, pa === pts[0] ? ma.roomPoly : null, pb === pts[1] ? mb.roomPoly : null)) return false;
                  return true;
                };
                for (let step = 0; step < P; step++) {
                  let u = -1, best = Infinity;
                  for (let idx = 0; idx < P; idx++) if (!vis[idx] && dArr[idx] < best) { best = dArr[idx]; u = idx; }
                  if (u < 0 || u === 1) break;
                  vis[u] = true;
                  for (let v = 1; v < P; v++) {
                    if (vis[v] || (u === 0 && v === 1)) continue;
                    const segD = CP.haversineMeters(pts[u].lat, pts[u].lon, pts[v].lat, pts[v].lon);
                    if (segD < 1.5 || dArr[u] + segD >= dArr[v]) continue;
                    if (dArr[u] + segD > dM * 3.2 + 50) continue;
                    if (!segInOk(pts[u], pts[v])) continue;
                    dArr[v] = dArr[u] + segD;
                    pArr[v] = u;
                  }
                }
                if (isFinite(dArr[1]) && pArr[1] >= 0) {
                  const chainIdx = [];
                  let cur = 1;
                  while (cur >= 0 && chainIdx.length <= 7) { chainIdx.push(cur); cur = pArr[cur]; }
                  chainIdx.reverse();
                  if (chainIdx.length >= 3 && chainIdx.length <= 6 && chainIdx[0] === 0) {
                    const chainNodeIds = [ma.id];
                    let encOk = true;
                    for (let ci = 1; ci < chainIdx.length - 1; ci++) {
                      const wp = pts[chainIdx[ci]];
                      // Only reuse an existing synthetic bend_c_* node within 5 m (NEVER weld onto an unrelated real corridor node!)
                      const eTier = normalizeAccessTier(e.accessTier || (ma.node && ma.node.accessTier) || "public");
                      let reuseId = null;
                      for (const nm of (allMetasByFloor.get(ma.floor) || [])) {
                        if (nm.id === ma.id || nm.id === mb.id || chainNodeIds.includes(nm.id)) continue;
                        if (nm.node && nm.node.blocked === true) continue;
                        if (normalizeAccessTier(nm.node && nm.node.accessTier) !== eTier) continue;
                        if (nm.node && nm.node.synthetic === true && String(nm.id).startsWith("bend_c_") && CP.haversineMeters(wp.lat, wp.lon, nm.lat, nm.lon) <= 5.0) {
                          reuseId = nm.id; break;
                        }
                      }
                      if (reuseId) {
                        chainNodeIds.push(reuseId);
                      } else {
                        let enc;
                        try { enc = CP.encode(wp.lat, wp.lon, { floor: ma.floor || "U0" }); } catch (err) { encOk = false; break; }
                        const bCode = (enc && (enc.full || enc.code)) || "";
                        if (!bCode) { encOk = false; break; }
                        let bId = "bend_c_" + ma.floor + "_" + (++bendNodeSeq);
                        while (nodeMetaMap.has(bId)) bId = "bend_c_" + ma.floor + "_" + (++bendNodeSeq);
                        const bNode = { id: bId, code: bCode, label: "Interior Walkway", kind: "corridor", floor: ma.floor, lat: wp.lat, lon: wp.lon, accessTier: e.accessTier || "public", synthetic: true };
                        gNodes.push(bNode);
                        const bMeta = { id: bId, node: bNode, lat: wp.lat, lon: wp.lon, floor: ma.floor, order: ma.order, kind: "corridor", shellIdx: ma.shellIdx, roomPoly: null, roomSpanM: 0 };
                        nodeMetaMap.set(bId, bMeta);
                        if (allMetasByFloor.has(ma.floor)) allMetasByFloor.get(ma.floor).push(bMeta);
                        chainNodeIds.push(bId);
                      }
                    }
                    chainNodeIds.push(mb.id);
                    const hasDistinctMid = chainNodeIds.slice(1, -1).some(id => id !== ma.id && id !== mb.id);
                    if (encOk && hasDistinctMid && chainNodeIds.length >= 3) {
                      for (let ci = 0; ci < chainNodeIds.length - 1; ci++) {
                        if (chainNodeIds[ci] === chainNodeIds[ci + 1]) continue;
                        bendEdgesToAdd.push({ from: chainNodeIds[ci], to: chainNodeIds[ci + 1], type: "corridor", label: e.label || "Interior Walkway", stepFree: e.stepFree !== false, kind: "corridor", accessTier: e.accessTier || "public" });
                      }
                      e._replacedByInteriorBend = true;
                      repaired = true;
                    }
                  }
                }
              }
            }
            if (!repaired) e.cutsOutsideShell = true;
          }
          if (bendEdgesToAdd.length) {
            for (let idx = gEdges.length - 1; idx >= 0; idx--) {
              const oldE = gEdges[idx];
              if (oldE && oldE._replacedByInteriorBend) {
                const oType = String(oldE.type || (oldE.kind === "passenger_lift" ? "lift" : oldE.kind) || "corridor").toLowerCase();
                const oKey = oldE.from < oldE.to ? (oldE.from + "|" + oldE.to + "|" + oType) : (oldE.to + "|" + oldE.from + "|" + oType);
                edgeKeySet.delete(oKey);
                gEdges.splice(idx, 1);
              }
            }
            for (const be of bendEdgesToAdd) pushCleanEdge(be);
          }
        }
        // Pass F: Prune diagonal teleport vertical shaft edges (e.g. a ground lift 23 m away diagonally
        // branching into another lift's already-aligned 0 m shaft — eliminates "one lift in two places"!).
        if (gEdges.length && nodeMetaMap.size) {
          const classifyVert = (e) => {
            const t = String(e.type || "").toLowerCase();
            const k = String(e.kind || (e.accessibility && e.accessibility.kind) || "").toLowerCase();
            if (t === "lift" || t === "elevator" || k === "passenger_lift" || k === "platform_lift" || k === "lift") return "lift";
            if (t === "escalator" || t === "stairs" || k === "escalator" || k === "stairs") return "step";
            return "";
          };
          const minByNodeFp = new Map();
          const minByFp = new Map();
          const vertCandidates = [];
          for (let i = 0; i < gEdges.length; i++) {
            const e = gEdges[i];
            if (!e || e.blocked) continue;
            const ma = nodeMetaMap.get(e.from), mb = nodeMetaMap.get(e.to);
            if (!ma || !mb || ma.floor === mb.floor) continue;
            const vCat = classifyVert(e);
            if (!vCat) continue;
            const hM = CP.haversineMeters(ma.lat, ma.lon, mb.lat, mb.lon);
            const fp = ma.floor < mb.floor ? (ma.floor + "|" + mb.floor) : (mb.floor + "|" + ma.floor);
            const fpKey = fp + "|" + vCat;
            const kA = ma.id + "|" + fpKey, kB = mb.id + "|" + fpKey;
            if (!minByFp.has(fpKey) || hM < minByFp.get(fpKey)) minByFp.set(fpKey, hM);
            if (!minByNodeFp.has(kA) || hM < minByNodeFp.get(kA)) minByNodeFp.set(kA, hM);
            if (!minByNodeFp.has(kB) || hM < minByNodeFp.get(kB)) minByNodeFp.set(kB, hM);
            vertCandidates.push({ idx: i, e, hM, fpKey, kA, kB, vCat });
          }
          for (let ci = vertCandidates.length - 1; ci >= 0; ci--) {
            const vc = vertCandidates[ci];
            const bestA = minByNodeFp.get(vc.kA);
            const bestB = minByNodeFp.get(vc.kB);
            const bestFp = minByFp.get(vc.fpKey);
            const hasTightNodeShaft = (isFinite(bestA) && (bestA <= 8 || bestA <= vc.hM * 0.45)) || (isFinite(bestB) && (bestB <= 8 || bestB <= vc.hM * 0.45));
            const isDiagonalDup = vc.hM > 12 && hasTightNodeShaft;
            const isImplausibleDiagLift = vc.vCat === "lift" && vc.hM > 15 && isFinite(bestFp) && bestFp <= 10;
            if (isDiagonalDup || isImplausibleDiagLift) {
              gEdges.splice(vc.idx, 1);
            }
          }
        }
        // Pass G: Multi-flight stairwell shaft continuation for 3+ floor venues where a mapped stairwell
        // (e.g. Stairs A/B on G -> 1) sits directly beneath an upper floor (<= 32 m from U2 rooms/lifts)
        // with no stairs node yet on that upper floor — avoids awkward Stairs G->1 + Lift 1->2 mixed routes!
        if (typeof CP.encode === "function" && allMetasByFloor.size >= 3) {
          const orderedFloors = Array.from(allMetasByFloor.entries())
            .map(([fl, list]) => ({ fl, order: list[0] ? list[0].order : parseFloorOrder(fl), list }))
            .sort((a, b) => a.order - b.order);
          let healStairSeq = 0;
          const stairIncomingFromBelow = new Set();
          for (const e of gEdges) {
            if (!e || e.blocked || e.unverifiedConnector) continue;
            const et = String(e.type || "").toLowerCase();
            if (et !== "stairs") continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.order === mb.order) continue;
            const upper = ma.order > mb.order ? ma : mb;
            stairIncomingFromBelow.add(upper.id);
          }
          for (let fi = 1; fi < orderedFloors.length - 1; fi++) {
            const curF = orderedFloors[fi];
            const nxtF = orderedFloors[fi + 1];
            const curStairs = curF.list.filter(m => m && m.kind === "stairs" && stairIncomingFromBelow.has(m.id));
            if (!curStairs.length || !nxtF.list.length) continue;
            const nxtStairs = nxtF.list.filter(m => m && m.kind === "stairs");
            const nxtWallsG = (buildingEntriesByFl.get(nxtF.fl) || []).filter(e => e.isWall);
            for (const st of curStairs) {
              if (isHealForbiddenNode(st)) continue;
              const stTierG = normalizeAccessTier(st.node && st.node.accessTier);
              if (nxtStairs.some(ns => CP.haversineMeters(st.lat, st.lon, ns.lat, ns.lon) <= 32)) continue;
              let nearestUp = null, bestD = Infinity;
              let nearestNonLift = null, bestNonLiftSc = Infinity, bestNonLiftD = Infinity, bestNonLiftWall = false;
              for (const cand of nxtF.list) {
                if (isHealForbiddenNode(cand)) continue;
                if (normalizeAccessTier(cand.node && cand.node.accessTier) !== stTierG) continue;
                const d = CP.haversineMeters(st.lat, st.lon, cand.lat, cand.lon);
                if (d < bestD) { bestD = d; nearestUp = cand; }
                if (cand.kind !== "lift" && cand.kind !== "escalator" && d <= 32) {
                  const hitW = nxtWallsG.length > 0 && segCrossesWallPolys({ lon: st.lon, lat: st.lat, kind: "stairs" }, cand, nxtWallsG, null, cand.kind === "corridor" ? null : cand.roomPoly);
                  const sc = d + (cand.kind === "corridor" ? 0 : 12) + (hitW ? 180 : 0);
                  if (sc < bestNonLiftSc) { bestNonLiftSc = sc; bestNonLiftD = d; nearestNonLift = cand; bestNonLiftWall = hitW; }
                }
              }
              if (!nearestUp || bestD > 32) continue;
              // Prefer attaching a stairwell landing directly to an unobstructed non-lift corridor/room within 32 m
              // (so avoiding a lift never disconnects the stairwell landing, e.g. Stairs A -> Eastleigh Vue directly!).
              const attachTarget = (nearestNonLift && bestNonLiftD <= 32) ? nearestNonLift : nearestUp;
              const attachD = (attachTarget === nearestNonLift) ? bestNonLiftD : bestD;
              const attachWall = (attachTarget === nearestNonLift) ? bestNonLiftWall : (nxtWallsG.length > 0 && segCrossesWallPolys({ lon: st.lon, lat: st.lat, kind: "stairs" }, attachTarget, nxtWallsG, null, attachTarget.kind === "corridor" ? null : attachTarget.roomPoly));
              let enc;
              try { enc = CP.encode(st.lat, st.lon, { floor: nxtF.fl }); } catch (_e) { continue; }
              const sCode = (enc && (enc.full || enc.code)) || "";
              if (!sCode) continue;
              const baseLbl = String((st.node && st.node.label) || "Stairs").replace(/\s*\([^)]*\)\s*$/, "").trim();
              const nxtShort = shortFloorLabel(nxtF.fl);
              let lndId = "vl_heal_" + nxtF.fl + "_" + (++healStairSeq);
              while (nodeMetaMap.has(lndId)) lndId = "vl_heal_" + nxtF.fl + "_" + (++healStairSeq);
              const lndNode = {
                id: lndId,
                code: sCode,
                kind: "stairs",
                label: (baseLbl + " (" + nxtShort + ")").slice(0, 48),
                floor: nxtF.fl,
                lat: st.lat,
                lon: st.lon,
                accessTier: stTierG,
                accessibility: { stepFree: false, kind: "stairs", publicAccess: stTierG === "public", status: "operational" }
              };
              gNodes.push(lndNode);
              const lndMeta = { id: lndId, node: lndNode, lat: st.lat, lon: st.lon, floor: nxtF.fl, order: nxtF.order, kind: "stairs", shellIdx: attachTarget.shellIdx, roomPoly: null, roomSpanM: 0 };
              nodeMetaMap.set(lndId, lndMeta);
              nxtF.list.push(lndMeta);
              nxtStairs.push(lndMeta);
              stairIncomingFromBelow.add(lndId);
              pushCleanEdge({ from: st.id, to: lndId, type: "stairs", label: baseLbl, stepFree: false, kind: "stairs", accessTier: lndNode.accessTier });
              if (attachD <= 45) {
                const lndEdge = { from: lndId, to: attachTarget.id, type: "corridor", label: "Landing", stepFree: true, kind: "corridor", accessTier: lndNode.accessTier };
                if (attachWall) lndEdge.piercesWall = true;
                pushCleanEdge(lndEdge);
              }
            }
          }
        }

        // Pass G2: Orphan / Long-Hop Vertical Connector Landing Linker (e.g. Multi Storey Car Park Lift on U1
        // sitting 15 m from Car Park · Level 1 with a verified vertical shaft from U0 but no local landing edge!).
        // Attaches isolated vertical landings (no same-floor edge <= 32 m) to their nearest same-floor, same-tier
        // destination/corridor within <= 28 m so real step-free lifts beat synthetic unverified "Floor Access" fallbacks.
        if (allMetasByFloor.size >= 2 && gEdges.length) {
          const minSameFlDistG2 = new Map();
          const hasVertEdgeG2 = new Set();
          for (const e of gEdges) {
            if (!e || e.blocked) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb) continue;
            if (ma.floor === mb.floor) {
              const ed = CP.haversineMeters(ma.lat, ma.lon, mb.lat, mb.lon);
              if (isFinite(ed)) {
                if (ed < (minSameFlDistG2.get(ma.id) ?? Infinity)) minSameFlDistG2.set(ma.id, ed);
                if (ed < (minSameFlDistG2.get(mb.id) ?? Infinity)) minSameFlDistG2.set(mb.id, ed);
              }
            } else if (!e.unverifiedConnector) {
              hasVertEdgeG2.add(ma.id);
              hasVertEdgeG2.add(mb.id);
            }
          }
          for (const [flKey, flList] of allMetasByFloor.entries()) {
            const wallsG2 = (buildingEntriesByFl.get(flKey) || []).filter(e => e.isWall);
            for (const vm of flList) {
              if (!vm || !hasVertEdgeG2.has(vm.id) || (minSameFlDistG2.get(vm.id) ?? Infinity) <= 32) continue;
              if (!/^(lift|elevator|escalator|stairs|ramp)$/.test(String(vm.kind || ""))) continue;
              if (isHealForbiddenNode(vm)) continue;
              const vTier = normalizeAccessTier(vm.node && vm.node.accessTier);
              let bestT = null, bestSc = Infinity, bestWall = false, bestD = Infinity;
              for (const cand of flList) {
                if (!cand || cand.id === vm.id || isHealForbiddenNode(cand)) continue;
                if (normalizeAccessTier(cand.node && cand.node.accessTier) !== vTier) continue;
                if (String(cand.id || "").startsWith("vl_")) continue;
                const d = CP.haversineMeters(vm.lat, vm.lon, cand.lat, cand.lon);
                if (!isFinite(d) || d > 52) continue;
                const hitW = wallsG2.length > 0 && segCrossesWallPolys(vm, cand, wallsG2, null, cand.kind === "corridor" ? null : cand.roomPoly);
                const sc = d + (cand.kind === "corridor" ? 0 : 4) + (hitW ? 200 : 0);
                if (sc < bestSc) { bestSc = sc; bestT = cand; bestWall = hitW; bestD = d; }
              }
              const allowCarParkLobbyDoor = Boolean(bestT && bestWall && bestD <= 22 && vm.shellIdx !== bestT.shellIdx && /park|garage|deck/i.test(String((vm.node && vm.node.label) || "") + " " + String((bestT.node && bestT.node.label) || "")));
              if (bestT && (!bestWall || allowCarParkLobbyDoor)) {
                pushCleanEdge({ from: vm.id, to: bestT.id, type: "corridor", label: "Lift Landing", stepFree: true, kind: "corridor", accessTier: vTier });
                if (bestD < (minSameFlDistG2.get(vm.id) ?? Infinity)) minSameFlDistG2.set(vm.id, bestD);
                if (bestD < (minSameFlDistG2.get(bestT.id) ?? Infinity)) minSameFlDistG2.set(bestT.id, bestD);
              }
            }
          }
        }

        // Pass H: Final Unified Wall-Piercing & Off-Corridor Retail-Block Audit Sweep!
        // Runs AFTER every earlier pass (A/B0/B/C/C2/D/E/F/G) over ALL same-floor walkable edges
        // (corridor<->corridor, corridor<->room, corridor<->vert, room<->room, room<->vert, entrance<->room)
        // so NO wall-piercing, shop-entrance backdoor, or cross-retail chord can ever sneak past into solveVenueMaze unflagged!
        if (gEdges.length && nodeMetaMap.size) {
          // Prune legacy healer-fabricated backdoor "Walkway" edges attached to:
          //   (a) single-shop interior/perimeter entrance nodes that already have a real front corridor edge, AND
          //   (b) shops/rooms/anchors that ALREADY have an explicit mapped entrance door with a clean corridor connection
          //       (e.g. Swindon John Lewis -> c_U0_118 backdoor bypassing n_U0_10, Holland & Barrett -> c_U0_123 backdoor)!
          const nonWalkwayCorrCnt = new Map();
          const anyCleanCorrEnts = new Set();
          for (const e of gEdges) {
            if (!e || e.blocked || e.piercesWall || e.outdoor) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            if ((ma.kind === "entrance" || ma.kind === "exit" || ma.kind === "doorway" || ma.kind === "door") && mb.kind === "corridor") anyCleanCorrEnts.add(ma.id);
            if ((mb.kind === "entrance" || mb.kind === "exit" || mb.kind === "doorway" || mb.kind === "door") && ma.kind === "corridor") anyCleanCorrEnts.add(mb.id);
            if (String(e.label || "") === "Walkway") continue;
            if (ma.insideRetailWall && mb.kind === "corridor") nonWalkwayCorrCnt.set(ma.id, (nonWalkwayCorrCnt.get(ma.id) || 0) + 1);
            if (mb.insideRetailWall && ma.kind === "corridor") nonWalkwayCorrCnt.set(mb.id, (nonWalkwayCorrCnt.get(mb.id) || 0) + 1);
          }
          const roomsWithConnectedExplicitDoor = new Set();
          for (const e of gEdges) {
            if (!e || e.blocked || e.piercesWall || e.outdoor) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            if (ma.kind === "room" && (mb.kind === "entrance" || mb.kind === "exit" || mb.kind === "doorway" || mb.kind === "door") && anyCleanCorrEnts.has(mb.id)) roomsWithConnectedExplicitDoor.add(ma.id);
            if (mb.kind === "room" && (ma.kind === "entrance" || ma.kind === "exit" || ma.kind === "doorway" || ma.kind === "door") && anyCleanCorrEnts.has(ma.id)) roomsWithConnectedExplicitDoor.add(mb.id);
          }
          for (let ei = gEdges.length - 1; ei >= 0; ei--) {
            const e = gEdges[ei];
            if (!e || String(e.label || "") !== "Walkway") continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            if ((ma.insideRetailWall && mb.kind === "corridor" && (nonWalkwayCorrCnt.get(ma.id) || 0) >= 1) ||
                (mb.insideRetailWall && ma.kind === "corridor" && (nonWalkwayCorrCnt.get(mb.id) || 0) >= 1) ||
                (roomsWithConnectedExplicitDoor.has(ma.id) && mb.kind === "corridor") ||
                (roomsWithConnectedExplicitDoor.has(mb.id) && ma.kind === "corridor")) {
              gEdges.splice(ei, 1);
            }
          }
          const cleanAdjH = new Map();
          for (const id of nodeMetaMap.keys()) cleanAdjH.set(id, []);
          const suspectH = [];
          for (let ei = 0; ei < gEdges.length; ei++) {
            const e = gEdges[ei];
            if (!e || e.blocked) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            const et = String(e.type || "corridor").toLowerCase();
            if (et === "lift" || et === "escalator" || et === "stairs") continue;
            const dM = Math.max(1, distNodesM(ma, mb));
            const flWallsH = (buildingEntriesByFl.get(ma.floor) || []).filter(x => x.isWall);
            const flCorrPolysH = corrPolysByFl.get(ma.floor) || [];
            const flShellsH = shellsByFl.get(ma.floor) || [];
            const isOutdoorFlagH = Boolean(e.outdoor === true || String(e.environment || "").toLowerCase() === "outdoor");
            // Only inspect explicit outdoor edges for solid-building wall piercings on multi-building campuses (never skip them there!)
            if (e.outdoor === true && flShellsH.length < 2) continue;
            // Re-evaluate wall-piercing cleanly whenever this floor has mapped rooms/shells (clears stale piercesWall & legacy
            // doorwayHealed from older revs — including point-only floors like Westfield London U1/U0 & Heathrow U1/D2/D4 where
            // flWallsH.length === 0 — while preserving manual piercesWall flags on room-less unit-test fixtures!).
            const isFreshLiftLobbyH = e.doorwayHealed === true && String(e.label || "") === "Lift Lobby";
            if (e.doorwayHealed === true && !isFreshLiftLobbyH) delete e.doorwayHealed;
            const floorHasMappedGeomH = flWallsH.length > 0 || (rawRoomCountByFl.get(ma.floor) || 0) > 0;
            if (floorHasMappedGeomH && flWallsH.length === 0 && e.piercesWall) delete e.piercesWall;
            let bad = isFreshLiftLobbyH ? false : (floorHasMappedGeomH ? false : Boolean(e.piercesWall));
            let badOffCorr = false;
            const isBuildingPassageH = Boolean(
              e.isBuildingPassage === true ||
              /\b(?:link\s*corridor|skybridge|footbridge|covered\s*passage|underpass|tunnel)\b/i.test(String(e.label || ""))
            );
            const isCarParkLiftDoorH = dM <= 30 &&
              (ma.kind === "lift" || mb.kind === "lift") &&
              /park|garage|deck/i.test(String((ma.node && ma.node.label) || "") + " " + String((mb.node && mb.node.label) || ""));
            // Never flag real mapped outdoor OSM Campus Footpath segments (zoo/university/hospital outdoor walkways,
            // even inside an outer zoo/campus perimeter boundary shell like Marwell Zoo) as indoor wall-piercing edges!
            const isMappedCfNodeH = (m) => Boolean(
              m && m.floor === "U0" && m.kind === "corridor" &&
              !/^syn_c_|^tj_|^bend_c_/i.test(String(m.id || "")) &&
              /campus\s+footpath/i.test(String((m.node && m.node.label) || ""))
            );
            const isOutdoorCampusFootpathH = Boolean(
              ma.floor === "U0" && (
                (isMappedCfNodeH(ma) && isMappedCfNodeH(mb) && dM <= 115) ||
                (((isMappedCfNodeH(ma) && mb.kind !== "corridor") || (isMappedCfNodeH(mb) && ma.kind !== "corridor")) && dM <= 135)
              )
            );
            if (isCarParkLiftDoorH || isFreshLiftLobbyH || isOutdoorCampusFootpathH || isBuildingPassageH) {
              bad = false;
              if (e.piercesWall) delete e.piercesWall;
            }
            if (!bad && !isCarParkLiftDoorH && !isFreshLiftLobbyH && !isOutdoorCampusFootpathH && !isBuildingPassageH && flWallsH.length) {
              if (segCrossesWallPolys(ma, mb, flWallsH, ma.kind === "corridor" ? null : ma.roomPoly, mb.kind === "corridor" ? null : mb.roomPoly)) {
                bad = true;
              } else if (e.piercesWall) {
                delete e.piercesWall;
              }
            }
            if (!bad && !isOutdoorFlagH && !isCarParkLiftDoorH && !isOutdoorCampusFootpathH && !isBuildingPassageH && !synthConcourseFloors.has(ma.floor) && flWallsH.length > 0 && flCorrPolysH.length >= 2 && flShellsH.length && dM > 22) {
              const midLon = (ma.lon + mb.lon) * 0.5, midLat = (ma.lat + mb.lat) * 0.5;
              const midInShell = flShellsH.some(sh => ptInRing(midLon, midLat, sh));
              if (midInShell) {
                const offDist = ptNearCorridorPolysM(midLon, midLat, flCorrPolysH);
                if (offDist > 8.5) {
                  // Only flag off-corridor jumps across retail space (never legitimate short room-center doorstep hops <= 30 m where the room's wall touches a corridor!)
                  const isDoorstepShopHop = dM <= 30 && ((ma.kind === "corridor") !== (mb.kind === "corridor")) && (() => {
                    const rm = ma.kind === "corridor" ? mb : ma;
                    return Boolean(rm.roomPoly && rm.roomSpanM >= 18);
                  })();
                  if (!isDoorstepShopHop) {
                    bad = true;
                    badOffCorr = true;
                  }
                }
              }
            }
            if (bad) {
              suspectH.push({ ei, e, ma, mb, dM, badOffCorr });
            } else if (!e.cutsOutsideShell && !e.oneWay && !isHealForbiddenNode(ma) && !isHealForbiddenNode(mb)) {
              const fwdH = (ma.id + "->" + mb.id).toLowerCase();
              const revH = (mb.id + "->" + ma.id).toLowerCase();
              const eIdLowH = e.id ? String(e.id).toLowerCase() : "";
              if ((eIdLowH && healOutageEdgeSet.has(eIdLowH)) || healOutageEdgeSet.has(fwdH) || healOutageEdgeSet.has(revH)) continue;
              const eTierH = normalizeAccessTier(e.accessTier || (ma.node && ma.node.accessTier) || "public");
              const sfOkH = e.stepFree !== false;
              cleanAdjH.get(ma.id).push({ to: mb.id, d: dM, tier: eTierH, sf: sfOkH });
              cleanAdjH.get(mb.id).push({ to: ma.id, d: dM, tier: eTierH, sf: sfOkH });
            }
          }
          const cleanReachH = (srcId, dstId, limit, reqTier, reqSf) => {
            const distMap = new Map([[srcId, 0]]);
            const heap = [[0, srcId]];
            while (heap.length) {
              let bi = 0;
              for (let k = 1; k < heap.length; k++) if (heap[k][0] < heap[bi][0]) bi = k;
              const [curD, curId] = heap.splice(bi, 1)[0];
              if (curD > limit) return Infinity;
              if (curId === dstId) return curD;
              if (curD > (distMap.get(curId) ?? Infinity)) continue;
              for (const nb of (cleanAdjH.get(curId) || [])) {
                if (reqTier && nb.tier !== reqTier) continue;
                if (reqSf && !nb.sf) continue;
                const nd = curD + nb.d;
                if (nd <= limit && nd < (distMap.get(nb.to) ?? Infinity)) {
                  distMap.set(nb.to, nd);
                  heap.push([nd, nb.to]);
                }
              }
            }
            return Infinity;
          };
          const isOutdoorAccessSpotH = (m) => Boolean(m && m.floor === "U0" && !m.insideRetailWall && (
            /^(?:parking|car_park|taxi|cab_pickup|dropoff|transit|bus|train|station)$/.test(String(m.cat || m.kind || "").toLowerCase()) ||
            /\b(?:car\s*park|parking|taxi\s*rank|drop[\s-]*off|bus\s*stop)\b/i.test(String((m.node && m.node.label) || ""))
          ));
          const isRealVertKindH = (m) => Boolean(m && (
            m.kind === "lift" || m.kind === "elevator" || m.kind === "ramp" ||
            (/^(escalator|stairs)$/.test(String(m.kind || "")) && !String(m.id || "").startsWith("vl_")) ||
            ((m.kind === "entrance" || m.kind === "exit") && !m.insideRetailWall) ||
            isOutdoorAccessSpotH(m)
          ));
          suspectH.sort((a, b) => a.dM - b.dM);
          const toDropIdx = [];
          for (const item of suspectH) {
            const { ei, e, ma, mb, dM, badOffCorr } = item;
            if (e.oneWay) { e.piercesWall = true; continue; }
            const reqTierH = normalizeAccessTier(e.accessTier || (ma.node && ma.node.accessTier) || "public");
            const reqSfH = e.stepFree !== false;
            const altLimit = Math.max(dM * 6.5, dM + 260);
            const isPubMainEntSoleH = (
              ((ma.kind === "entrance" && !ma.insideRetailWall) || (mb.kind === "entrance" && !mb.insideRetailWall)) && dM <= 72
            ) || ((isOutdoorAccessSpotH(ma) || isOutdoorAccessSpotH(mb)) && dM <= 85);
            if (isFinite(cleanReachH(ma.id, mb.id, altLimit, reqTierH, reqSfH))) {
              toDropIdx.push(ei);
            } else if (!badOffCorr && (dM <= 36 || isPubMainEntSoleH) && (
              (isRealVertKindH(ma) && (cleanAdjH.get(ma.id) || []).length === 0) ||
              (isRealVertKindH(mb) && (cleanAdjH.get(mb.id) || []).length === 0)
            )) {
              // Before unlocking a wall-piercing sole doorway (e.g. Stratford Main Mall Escalators -> c_U0_97 through Tesla!),
              // check if a WALL-FREE corridor exists within <= 35 m (or 55 m for main entrances) on the same floor; if so,
              // keep this edge flagged so Pass I1b attaches the real wall-free corridor instead!
              const vertM = isRealVertKindH(ma) && (cleanAdjH.get(ma.id) || []).length === 0 ? ma : mb;
              const flWallsV = (buildingEntriesByFl.get(vertM.floor) || []).filter(x => x.isWall);
              const vList = allMetasByFloor.get(vertM.floor) || [];
              const scanWF = vertM.kind === "entrance" ? 55 : 35;
              const hasNearbyWallFreeCorr = flWallsV.length > 0 && vList.some(cn =>
                cn && cn.kind === "corridor" && !(cn.node && cn.node.blocked === true) && !isHealForbiddenNode(cn) &&
                normalizeAccessTier(cn.node && cn.node.accessTier) === reqTierH &&
                distNodesM(vertM, cn) <= scanWF &&
                !segCrossesWallPolys(vertM, cn, flWallsV, vertM.roomPoly || null, null)
              );
              if (hasNearbyWallFreeCorr) {
                e.piercesWall = true;
              } else {
                // Never brick up a real lift/escalator/stairs landing's SOLE short doorway (<= 36 m) when no wall-free corridor exists!
                if (e.piercesWall) delete e.piercesWall;
                cleanAdjH.get(ma.id).push({ to: mb.id, d: dM, tier: reqTierH, sf: reqSfH });
                cleanAdjH.get(mb.id).push({ to: ma.id, d: dM, tier: reqTierH, sf: reqSfH });
              }
            } else {
              e.piercesWall = true;
              if (ma.floor === "U0" && dM > 45 && (ma.shellIdx !== mb.shellIdx || ma.shellIdx < 0 || mb.shellIdx < 0)) {
                e.outdoor = true;
              }
            }
          }
          if (toDropIdx.length) {
            toDropIdx.sort((a, b) => b - a);
            for (const idx of toDropIdx) gEdges.splice(idx, 1);
          }

          // Prune clearly fabricated far opposite-wall corridor edges on small/medium single-frontage retail shops (< 40 m span):
          // if a shop already touches a real front corridor right outside its wall (dPoly <= 5.5 m) while another corridor edge
          // reaches >= 135 deg out the opposite back wall at >= 1.45x centroid distance AND >= +4 m further from the shop wall, drop the rear edge!
          const cleanCorrEdgesByRoom = new Map();
          const roomsWithEntH = new Set();
          for (let ei = 0; ei < gEdges.length; ei++) {
            const e = gEdges[ei];
            if (!e || e.blocked || e.piercesWall || e.cutsOutsideShell || e.outdoor) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            if (ma.kind === "room" && (mb.kind === "entrance" || mb.kind === "exit" || mb.kind === "doorway" || mb.kind === "door")) roomsWithEntH.add(ma.id);
            if (mb.kind === "room" && (ma.kind === "entrance" || ma.kind === "exit" || ma.kind === "doorway" || ma.kind === "door")) roomsWithEntH.add(mb.id);
            if (ma.kind === "room" && mb.kind === "corridor") {
              if (!cleanCorrEdgesByRoom.has(ma.id)) cleanCorrEdgesByRoom.set(ma.id, []);
              cleanCorrEdgesByRoom.get(ma.id).push({ ei, cor: mb });
            } else if (mb.kind === "room" && ma.kind === "corridor") {
              if (!cleanCorrEdgesByRoom.has(mb.id)) cleanCorrEdgesByRoom.set(mb.id, []);
              cleanCorrEdgesByRoom.get(mb.id).push({ ei, cor: ma });
            }
          }
          const oppDropSet = new Set();
          for (const [rmId, list] of cleanCorrEdgesByRoom.entries()) {
            if (list.length < 2 || roomsWithEntH.has(rmId)) continue;
            const rm = nodeMetaMap.get(rmId);
            if (!rm || !rm.roomPoly || rm.roomPoly.length < 4 || rm.roomSpanM >= 40) continue;
            if (!RETAIL_WALL_CATS.has(rm.cat) || rm.cat === "anchor" || rm.cat === "department_store" || rm.cat === "supermarket" || rm.cat === "cinema") continue;
            const cosLat = Math.cos(rm.lat * Math.PI / 180) || 1;
            const scored = list.map(x => ({
              ei: x.ei,
              cor: x.cor,
              dC: distNodesM(rm, x.cor),
              dP: distPtToRingM(x.cor.lon, x.cor.lat, rm.roomPoly),
              ang: Math.atan2(x.cor.lat - rm.lat, (x.cor.lon - rm.lon) * cosLat) * 180 / Math.PI
            })).sort((a, b) => (a.dP - b.dP) || (a.dC - b.dC));
            const best = scored[0];
            if (!best || best.dP > 5.5 || best.dC < 2) continue;
            for (let si = 1; si < scored.length; si++) {
              const cand = scored[si];
              let diff = Math.abs(cand.ang - best.ang) % 360;
              if (diff > 180) diff = 360 - diff;
              if (diff >= 135 && cand.dC >= best.dC * 1.45 && cand.dP >= best.dP + 4.0) {
                oppDropSet.add(cand.ei);
              }
            }
          }
          if (oppDropSet.size) {
            const oppDropSorted = Array.from(oppDropSet).sort((a, b) => b - a);
            for (const idx of oppDropSorted) gEdges.splice(idx, 1);
          }
        }

        // Pass I1: Storefront Perimeter Doorway Healing (Build/Heal-Time)
        // Ensures L-shaped/corner shops & entrances whose centroid-to-corridor chord clips a neighbour's corner
        // still get their genuine wall-free storefront doorway (e.g. SMB Bekasi Ibox 8 m storefront vs 43 m back alley,
        // or Swindon Entrance sitting 0 m on top of a corridor node!) baked directly into the healed graph.
        if (gEdges.length && nodeMetaMap.size && allMetasByFloor.size) {
          const rcHeal = (CP && CP.ROUTING_CONFIG) || {};
          const triggerM = isFinite(rcHeal.doorwayHealTriggerM) ? rcHeal.doorwayHealTriggerM : 16;
          const coLocM = isFinite(rcHeal.doorwayCoLocatedM) ? rcHeal.doorwayCoLocatedM : 2.5;
          const perimMaxM = isFinite(rcHeal.doorwayPerimeterMaxM) ? rcHeal.doorwayPerimeterMaxM : 14;
          const SKIP_DW_KINDS = new Set(["corridor", "lift", "elevator", "stairs", "escalator", "ramp", "skybridge", "parking", "car_park", "transit", "bus", "train", "station"]);
          const minCleanCorrById = new Map();
          const cleanNbrsById = new Map();
          const hasCleanExplicitDoorI = new Set();
          const wallEdgeByPair = new Map();
          for (const e of gEdges) {
            if (!e || e.blocked) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            const pk = ma.id < mb.id ? (ma.id + "|" + mb.id) : (mb.id + "|" + ma.id);
            if (e.piercesWall || e.cutsOutsideShell || e.outdoor) {
              if (e.piercesWall && !e.cutsOutsideShell && !e.outdoor) wallEdgeByPair.set(pk, e);
              continue;
            }
            if (!cleanNbrsById.has(ma.id)) cleanNbrsById.set(ma.id, new Set());
            if (!cleanNbrsById.has(mb.id)) cleanNbrsById.set(mb.id, new Set());
            cleanNbrsById.get(ma.id).add(mb.id);
            cleanNbrsById.get(mb.id).add(ma.id);
            const d = distNodesM(ma, mb);
            if (!isFinite(d)) continue;
            if (d <= 22 && ma.kind === "room" && (mb.kind === "entrance" || mb.kind === "exit" || mb.kind === "doorway" || mb.kind === "door")) hasCleanExplicitDoorI.add(ma.id);
            if (d <= 22 && mb.kind === "room" && (ma.kind === "entrance" || ma.kind === "exit" || ma.kind === "doorway" || ma.kind === "door")) hasCleanExplicitDoorI.add(mb.id);
            if (mb.kind === "corridor" && d < (minCleanCorrById.get(ma.id) ?? Infinity)) minCleanCorrById.set(ma.id, d);
            if (ma.kind === "corridor" && d < (minCleanCorrById.get(mb.id) ?? Infinity)) minCleanCorrById.set(mb.id, d);
          }
          for (const [flKey, flList] of allMetasByFloor.entries()) {
            if (lazyFloorsSet.has(flKey)) continue;
            const flCorrs = flList.filter(m => m && m.kind === "corridor" && !isHealForbiddenNode(m));
            if (!flCorrs.length) continue;
            const flWallsI = (buildingEntriesByFl.get(flKey) || []).filter(x => x.isWall);
            const flShellsI = shellsByFl.get(flKey) || [];
            const staysInShellI = (ax, ay, bx, by) => {
              if (!flShellsI.length) return true;
              const aIn = flShellsI.some(sh => ptInRing(ax, ay, sh));
              const bIn = flShellsI.some(sh => ptInRing(bx, by, sh));
              if (!aIn || !bIn) return true;
              for (let si = 1; si <= 5; si++) {
                const t = si / 6;
                if (!flShellsI.some(sh => ptInRing(ax + (bx - ax) * t, ay + (by - ay) * t, sh))) return false;
              }
              return true;
            };
            for (const rm of flList) {
              if (!rm || isHealForbiddenNode(rm)) continue;
              const rk = String(rm.kind || "").toLowerCase();
              const rc = String((rm.node && rm.node.category) || "").toLowerCase();
              if (SKIP_DW_KINDS.has(rk) || SKIP_DW_KINDS.has(rc)) continue;
              if (hasCleanExplicitDoorI.has(rm.id)) continue;
              if (rm.insideRetailWall && (cleanNbrsById.get(rm.id) || new Set()).size >= 1) continue;
              const curMin = minCleanCorrById.get(rm.id) ?? Infinity;
              if (curMin <= coLocM) continue;
              const rmTier = normalizeAccessTier(rm.node && rm.node.accessTier);
              const existingSet = cleanNbrsById.get(rm.id);
              // Skip if this shop already has a clean corridor right outside its own polygon wall (<= 8 m from perimeter),
              // preventing large shops (Apple Store, Five Guys) whose centroid is >16 m from their front door from getting fake rear doors!
              if (rm.roomPoly && rm.roomPoly.length >= 4 && existingSet && existingSet.size) {
                let hasCloseFrontWallCorr = false;
                for (const exId of existingSet) {
                  const exM = nodeMetaMap.get(exId);
                  if (exM && exM.kind === "corridor" && distPtToRingM(exM.lon, exM.lat, rm.roomPoly) <= 8.0) {
                    hasCloseFrontWallCorr = true;
                    break;
                  }
                }
                if (hasCloseFrontWallCorr) continue;
              }
              // Scale max scan radius for large anchor stores (>= 35 m span, e.g. M&S Outlet, John Lewis) that currently
              // have ZERO clean corridor edges (curMin === Infinity), since their centroid can sit 28-48 m behind their own wall!
              const isStrandedLargeAnchor = !isFinite(curMin) && Boolean(rm.roomPoly && rm.roomPoly.length >= 4 && rm.roomSpanM >= 35);
              const dynMaxCentM = isStrandedLargeAnchor ? Math.max(26, Math.min(55, rm.roomSpanM * 0.78 + 12)) : 26;
              const maxScanM = curMin > triggerM ? Math.min(dynMaxCentM, curMin - 5) : coLocM;
              if (maxScanM < coLocM) continue;
              const flCorrPolysI = corrPolysByFl.get(flKey) || [];
              const cands = [];
              for (const cn of flCorrs) {
                if (cn.id === rm.id || (existingSet && existingSet.has(cn.id))) continue;
                if (cn.node && cn.node.blocked === true) continue;
                if (normalizeAccessTier(cn.node && cn.node.accessTier) !== rmTier) continue;
                const d = distNodesM(rm, cn);
                if (isFinite(d) && d <= maxScanM) {
                  const offC = flCorrPolysI.length >= 2 ? ptNearCorridorPolysM(cn.lon, cn.lat, flCorrPolysI) : 0;
                  const perimD = (rm.roomPoly && rm.roomPoly.length >= 4) ? distPtToRingM(cn.lon, cn.lat, rm.roomPoly) : d;
                  // Sort by storefront perimeter distance FIRST (so a corridor 1.1 m outside Apple Store's own wall beats one
                  // 8.5 m away behind Thérapie Clinic!), breaking ties by centroid distance!
                  cands.push({ cn, d, perimD, sc: perimD * 1.8 + d * 0.45 + (offC > 2.5 ? 18 : 0) });
                }
              }
              if (!cands.length) continue;
              cands.sort((a, b) => a.sc - b.sc);
              let added = 0;
              const cap = Math.min(cands.length, 10);
              const maxPerimHealM = isStrandedLargeAnchor ? 10.5 : 8.5;
              const maxMidHealM = isStrandedLargeAnchor ? 12.5 : Math.min(perimMaxM, 10.5);
              for (let ci = 0; ci < cap && added < 1; ci++) {
                const { cn, d, perimD } = cands[ci];
                const directWallFree = d <= coLocM || (
                  staysInShellI(rm.lon, rm.lat, cn.lon, cn.lat) &&
                  !segCrossesWallPolys(rm, cn, flWallsI, rm.roomPoly || null, null)
                );
                let wallFree = directWallFree;
                if (!wallFree && rm.roomPoly && rm.roomPoly.length >= 4 && d <= dynMaxCentM && perimD <= maxPerimHealM) {
                  // Only allow L-shaped/corner storefront healing when no strictly wall-free corridor exists within 12 m of perimeter,
                  // and verify the perimeter midpoint actually fronts open space (not a shared party wall into a neighbor shop!).
                  const poly = rm.roomPoly;
                  for (let pi = 0; pi < poly.length - 1; pi++) {
                    const mLon = (poly[pi][0] + poly[pi + 1][0]) * 0.5;
                    const mLat = (poly[pi][1] + poly[pi + 1][1]) * 0.5;
                    const dMid = CP.haversineMeters ? CP.haversineMeters(mLat, mLon, cn.lat, cn.lon) : 999;
                    if (dMid <= maxMidHealM && staysInShellI(mLon, mLat, cn.lon, cn.lat) &&
                        !segCrossesWallPolys({ lon: mLon, lat: mLat, kind: "room" }, cn, flWallsI, rm.roomPoly, null)) {
                      // Check that stepping 0.5 m from the wall midpoint toward cn does NOT land inside another shop!
                      const stepT = dMid > 0.5 ? (0.5 / dMid) : 0.2;
                      const probeLon = mLon + (cn.lon - mLon) * stepT;
                      const probeLat = mLat + (cn.lat - mLat) * stepT;
                      const landsInNeighbor = flWallsI.some(w => w.poly !== rm.roomPoly &&
                        probeLon >= w.minLon && probeLon <= w.maxLon && probeLat >= w.minLat && probeLat <= w.maxLat &&
                        ptInRing(probeLon, probeLat, w.poly));
                      if (!landsInNeighbor) {
                        wallFree = true;
                        break;
                      }
                    }
                  }
                }
                if (!wallFree) continue;
                const pairK = rm.id < cn.id ? (rm.id + "|" + cn.id) : (cn.id + "|" + rm.id);
                const prevWallE = wallEdgeByPair.get(pairK);
                if (prevWallE) {
                  delete prevWallE.piercesWall;
                  prevWallE.doorwayHealed = true;
                  prevWallE.environment = "indoor";
                } else {
                  const ekDrop = pairK + "|corridor";
                  edgeKeySet.delete(ekDrop);
                  pushCleanEdge({
                    from: rm.id,
                    to: cn.id,
                    type: "corridor",
                    label: (cn.node && cn.node.label) || "Corridor",
                    stepFree: true,
                    kind: "corridor",
                    environment: "indoor",
                    doorwayHealed: true,
                    accessTier: rmTier
                  });
                }
                if (!cleanNbrsById.has(rm.id)) cleanNbrsById.set(rm.id, new Set());
                if (!cleanNbrsById.has(cn.id)) cleanNbrsById.set(cn.id, new Set());
                cleanNbrsById.get(rm.id).add(cn.id);
                cleanNbrsById.get(cn.id).add(rm.id);
                if (d < (minCleanCorrById.get(rm.id) ?? Infinity)) minCleanCorrById.set(rm.id, d);
                added++;
              }
            }
          }
        }

        // Pass I1b: Guarantee EVERY public vertical connector landing (lift/ramp up to 155 m same-shell / 85 m cross-shell,
        // and stranded escalator/stairs up to 45 m wall-free) opens directly onto a same-floor corridor — AND bridge any
        // corridor island whose ONLY corridor edge is flagged cutsOutsideShell (e.g. Gunwharf Quays qa_cor_u0_30 -> Guess)!
        if (gEdges.length && nodeMetaMap.size && allMetasByFloor.size) {
          const cleanWalkHubByVert = new Set();
          const cleanCorrDegById = new Map();
          const hasCosCorrById = new Set();
          for (const e of gEdges) {
            if (!e || e.blocked) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== mb.floor) continue;
            if (e.cutsOutsideShell && ma.kind === "corridor" && mb.kind === "corridor") {
              hasCosCorrById.add(ma.id);
              hasCosCorrById.add(mb.id);
            }
            if (e.piercesWall || e.cutsOutsideShell) continue;
            const isVertM = (m) => m.kind === "lift" || m.kind === "elevator" || m.kind === "ramp" || m.kind === "escalator" || m.kind === "stairs" || (m.kind === "entrance" && !m.insideRetailWall);
            if (isVertM(ma) && (mb.kind === "corridor" || mb.kind === "entrance")) cleanWalkHubByVert.add(ma.id);
            if (isVertM(mb) && (ma.kind === "corridor" || ma.kind === "entrance")) cleanWalkHubByVert.add(mb.id);
            if (ma.kind === "corridor" && mb.kind === "corridor") {
              cleanCorrDegById.set(ma.id, (cleanCorrDegById.get(ma.id) || 0) + 1);
              cleanCorrDegById.set(mb.id, (cleanCorrDegById.get(mb.id) || 0) + 1);
            }
          }
          for (const [flKey, flList] of allMetasByFloor.entries()) {
            if (lazyFloorsSet.has(flKey)) continue;
            const flCorrs = flList.filter(m => m && m.kind === "corridor" && !isHealForbiddenNode(m) && !(m.node && m.node.blocked === true));
            if (!flCorrs.length) continue;
            const flWallsL = (buildingEntriesByFl.get(flKey) || []).filter(x => x.isWall);
            const flShellsL = shellsByFl.get(flKey) || [];
            const staysInShellL = (ax, ay, bx, by) => {
              if (!flShellsL.length) return true;
              const aIn = flShellsL.some(sh => ptInRing(ax, ay, sh));
              const bIn = flShellsL.some(sh => ptInRing(bx, by, sh));
              if (!aIn || !bIn) return false;
              for (let si = 1; si <= 5; si++) {
                const t = si / 6;
                if (!flShellsL.some(sh => ptInRing(ax + (bx - ax) * t, ay + (by - ay) * t, sh))) return false;
              }
              return true;
            };
            for (const lm of flList) {
              if (!lm || isHealForbiddenNode(lm) || cleanWalkHubByVert.has(lm.id)) continue;
              const isStepFreeVert = lm.kind === "lift" || lm.kind === "elevator" || lm.kind === "ramp";
              const isSteppedVert = lm.kind === "escalator" || lm.kind === "stairs";
              const isPubEntPortal = lm.kind === "entrance" && !lm.insideRetailWall;
              const isOutAccessI1b = lm.floor === "U0" && !lm.insideRetailWall && (
                /^(?:parking|car_park|taxi|cab_pickup|dropoff|transit|bus)$/.test(String(lm.cat || lm.kind || "").toLowerCase()) ||
                /\b(?:car\s*park|taxi\s*rank|drop[\s-]*off|bus\s*stop)\b/i.test(String((lm.node && lm.node.label) || ""))
              );
              if (!isStepFreeVert && !isSteppedVert && !isPubEntPortal && !isOutAccessI1b) continue;
              const lTier = normalizeAccessTier(lm.node && lm.node.accessTier);
              const maxSameShellD = isStepFreeVert ? 180 : (isPubEntPortal ? 72 : (isOutAccessI1b ? 55 : 45));
              const maxCrossShellD = isStepFreeVert ? 95 : (isPubEntPortal ? 72 : (isOutAccessI1b ? 55 : 35));
              let bestCn = null, bestSc = Infinity, bestWallFree = null, bestWallFreeD = Infinity, bestAny = null, bestAnyD = Infinity;
              for (const cn of flCorrs) {
                if (normalizeAccessTier(cn.node && cn.node.accessTier) !== lTier) continue;
                const sameSh = lm.shellIdx < 0 || cn.shellIdx < 0 || lm.shellIdx === cn.shellIdx;
                const d = distNodesM(lm, cn);
                if (d > (sameSh ? maxSameShellD : maxCrossShellD)) continue;
                if (isStepFreeVert && d < bestAnyD) { bestAnyD = d; bestAny = cn; }
                const hitW = flWallsL.length > 0 && segCrossesWallPolys(lm, cn, flWallsL, lm.roomPoly || null, null);
                if (!hitW && d < bestWallFreeD) { bestWallFreeD = d; bestWallFree = cn; }
                if (hitW && (!isStepFreeVert || d > 35)) continue;
                const sc = d + (sameSh ? 0 : 30) + (hitW ? 260 : 0);
                if (sc < bestSc) { bestSc = sc; bestCn = cn; }
              }
              const pickCn = bestWallFree || bestCn || (isStepFreeVert ? bestAny : null);
              if (pickCn) {
                const pk = lm.id < pickCn.id ? (lm.id + "|" + pickCn.id) : (pickCn.id + "|" + lm.id);
                edgeKeySet.delete(pk + "|corridor");
                pushCleanEdge({
                  from: lm.id, to: pickCn.id, type: "corridor", label: isStepFreeVert ? "Lift Lobby" : "Landing",
                  stepFree: true, kind: "corridor", environment: "indoor", doorwayHealed: true, accessTier: lTier
                });
                cleanWalkHubByVert.add(lm.id);
              }
            }
            // Rescue corridor nodes whose ONLY corridor link(s) cut outside the shell (e.g. Gunwharf Quays qa_cor_u0_30 -> Guess)
            for (const cm of flCorrs) {
              if (!hasCosCorrById.has(cm.id) || (cleanCorrDegById.get(cm.id) || 0) >= 1) continue;
              const cTier = normalizeAccessTier(cm.node && cm.node.accessTier);
              let bestNb = null, bestNbD = Infinity;
              for (const cand of flCorrs) {
                if (cand.id === cm.id || (cleanCorrDegById.get(cand.id) || 0) < 1) continue;
                if (normalizeAccessTier(cand.node && cand.node.accessTier) !== cTier) continue;
                const d = distNodesM(cm, cand);
                if (d > 55 || d >= bestNbD) continue;
                if (!staysInShellL(cm.lon, cm.lat, cand.lon, cand.lat)) continue;
                if (flWallsL.length > 0 && segCrossesWallPolys(cm, cand, flWallsL, null, null)) continue;
                bestNbD = d;
                bestNb = cand;
              }
              if (bestNb) {
                pushCleanEdge({
                  from: cm.id, to: bestNb.id, type: "corridor", label: (cm.node && cm.node.label) || "Mall Corridor",
                  stepFree: true, kind: "corridor", environment: "indoor", accessTier: cTier
                });
                cleanCorrDegById.set(cm.id, (cleanCorrDegById.get(cm.id) || 0) + 1);
                cleanCorrDegById.set(bestNb.id, (cleanCorrDegById.get(bestNb.id) || 0) + 1);
              }
            }
          }
        }

        // Pass I1c: Exterior Building Shell Wall-Punch Protection (Ground floor U0):
        //   (1) Indoor shops inside a closed building shell must NOT connect across the exterior brick wall to outdoor nodes
        //       (> 4 m outside shell) when an indoor corridor/entrance already exists (e.g. Swindon Sole Trader / Timberland / T&B Delights).
        //   (2) Outdoor transit/parking/landmark spots (> 12 m outside every shell) must enter buildings via a mapped public
        //       exterior building entrance rather than punching straight through an exterior wall into an indoor corridor
        //       (e.g. Swindon Great Western Outlet Village / Dean Street / Emlyn Square -> West Entrance!).
        if (gEdges.length && nodeMetaMap.size && (shellsByFl.get("U0") || []).length > 0) {
          const flShellsU0W = shellsByFl.get("U0") || [];
          const inAnyShellU0 = (m) => flShellsU0W.some(sh => ptInRing(m.lon, m.lat, sh));
          const distOutShellU0 = (m) => {
            let best = Infinity;
            for (const sh of flShellsU0W) {
              if (ptInRing(m.lon, m.lat, sh)) return 0;
              const d = distPtToRingM(m.lon, m.lat, sh);
              if (d < best) best = d;
            }
            return best;
          };
          const distInShellWallU0 = (m) => {
            let best = Infinity;
            for (const sh of flShellsU0W) {
              if (!ptInRing(m.lon, m.lat, sh)) continue;
              const d = distPtToRingM(m.lon, m.lat, sh);
              if (d < best) best = d;
            }
            return isFinite(best) ? best : 0;
          };
          // Find public exterior building entrances connected to at least one clean indoor corridor/node
          const cleanIndoorById = new Set();
          const indoorDegByRoom = new Map();
          for (const e of gEdges) {
            if (!e || e.blocked || e.piercesWall || e.cutsOutsideShell) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== "U0" || mb.floor !== "U0") continue;
            const aIn = inAnyShellU0(ma), bIn = inAnyShellU0(mb);
            if (aIn && (mb.kind === "corridor" || mb.kind === "entrance") && distOutShellU0(mb) <= 4) {
              indoorDegByRoom.set(ma.id, (indoorDegByRoom.get(ma.id) || 0) + 1);
            }
            if (bIn && (ma.kind === "corridor" || ma.kind === "entrance") && distOutShellU0(ma) <= 4) {
              indoorDegByRoom.set(mb.id, (indoorDegByRoom.get(mb.id) || 0) + 1);
            }
            if ((ma.kind === "entrance" || ma.kind === "exit") && mb.kind === "corridor" && bIn) cleanIndoorById.add(ma.id);
            if ((mb.kind === "entrance" || mb.kind === "exit") && ma.kind === "corridor" && aIn) cleanIndoorById.add(mb.id);
          }
          const extPubEntsU0 = (allMetasByFloor.get("U0") || []).filter(m =>
            m && (m.kind === "entrance" || m.kind === "exit") &&
            !m.insideRetailWall && !isHealForbiddenNode(m) &&
            cleanIndoorById.has(m.id) &&
            distOutShellU0(m) <= 12 &&
            (distInShellWallU0(m) <= 12 || PUBLIC_ENT_LBL_RE.test(String((m.node && m.node.label) || "")))
          );
          for (let ei = gEdges.length - 1; ei >= 0; ei--) {
            const e = gEdges[ei];
            if (!e || e.blocked) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb || ma.floor !== "U0" || mb.floor !== "U0") continue;
            if (ma.kind === "entrance" || mb.kind === "entrance" || ma.kind === "exit" || mb.kind === "exit") continue;
            const aIn = inAnyShellU0(ma), bIn = inAnyShellU0(mb);
            if (aIn === bIn) continue;
            const inM = aIn ? ma : mb;
            const outM = aIn ? mb : ma;
            const outD = distOutShellU0(outM);
            // (1) Drop indoor-shop -> outdoor-node exterior wall punch when shop already has an indoor corridor/entrance
            if (inM.kind === "room" && outD > 4 && (indoorDegByRoom.get(inM.id) || 0) >= 1) {
              gEdges.splice(ei, 1);
              continue;
            }
            // (2) Re-wire outdoor spot (> 12 m outside shell) punching directly through wall into an indoor corridor/room
            if (outM.kind !== "corridor" && outD > 12 && extPubEntsU0.length > 0) {
              const oldD = distNodesM(outM, inM);
              let bestEnt = null, bestEntD = Infinity;
              for (const pe of extPubEntsU0) {
                if (normalizeAccessTier(pe.node && pe.node.accessTier) !== normalizeAccessTier(outM.node && outM.node.accessTier)) continue;
                const dE = distNodesM(outM, pe);
                if (dE < bestEntD) { bestEntD = dE; bestEnt = pe; }
              }
              if (bestEnt && bestEntD <= Math.max(oldD + 160, oldD * 1.85)) {
                const oldPk = (outM.id < bestEnt.id ? (outM.id + "|" + bestEnt.id) : (bestEnt.id + "|" + outM.id)) + "|corridor";
                if (edgeKeySet.has(oldPk)) {
                  gEdges.splice(ei, 1);
                } else {
                  e.from = outM.id;
                  e.to = bestEnt.id;
                  e.environment = "outdoor";
                  e.outdoor = true;
                  delete e.piercesWall;
                  edgeKeySet.add(oldPk);
                }
              }
            }
          }
        }

        // Pass I1d: Coalesce duplicate stacked synthetic tj_* corridor junctions (< 0.5 m on same floor & accessTier)
        // Eliminates hundreds of redundant ghost junction nodes from repeated historical heals and speeds up Dijkstra/K-shortest.
        if (gNodes.length && gEdges.length) {
          const canonByCell = new Map();
          const remapTj = new Map();
          for (const n of gNodes) {
            if (!n || n.kind !== "corridor" || !/^tj_/.test(String(n.id || "")) || n.blocked === true) continue;
            const m = nodeMetaMap.get(String(n.id));
            if (!m) continue;
            const tier = normalizeAccessTier(n.accessTier);
            const cellKey = m.floor + "|" + tier + "|" + Math.round(m.lat * 200000) + "|" + Math.round(m.lon * 200000);
            if (!canonByCell.has(cellKey)) {
              canonByCell.set(cellKey, m.id);
            } else {
              remapTj.set(m.id, canonByCell.get(cellKey));
            }
          }
          if (remapTj.size) {
            const seenDedup = new Set();
            for (let ei = gEdges.length - 1; ei >= 0; ei--) {
              const e = gEdges[ei];
              if (!e) continue;
              const nf = remapTj.get(String(e.from)) || String(e.from);
              const nt = remapTj.get(String(e.to)) || String(e.to);
              if (nf === nt) { gEdges.splice(ei, 1); continue; }
              e.from = nf;
              e.to = nt;
              const ek = (nf < nt ? (nf + "|" + nt) : (nt + "|" + nf)) + "|" + String(e.type || "corridor");
              if (seenDedup.has(ek)) { gEdges.splice(ei, 1); continue; }
              seenDedup.add(ek);
            }
            for (let ni = gNodes.length - 1; ni >= 0; ni--) {
              if (gNodes[ni] && remapTj.has(String(gNodes[ni].id))) {
                nodeMetaMap.delete(String(gNodes[ni].id));
                gNodes.splice(ni, 1);
              }
            }
          }
        }

        // Pass I2: Explicit Edge Environment Tagging ("indoor" | "outdoor" | "portal")
        // Replaces fragile downstream OSRM/outdoor guessing by recording each edge's true environment directly on the healed graph.
        if (gEdges.length && nodeMetaMap.size) {
          const flShellsU0 = shellsByFl.get("U0") || [];
          const isSurfExtMeta = (m) => {
            if (!m || m.floor !== "U0") return false;
            const k = String(m.kind || "").toLowerCase();
            if (k === "lift" || k === "elevator" || k === "escalator" || k === "stairs" || k === "corridor" || k === "ramp" || k === "skybridge") return false;
            const cat = String((m.node && m.node.category) || "").toLowerCase();
            const lbl = String((m.node && m.node.label) || "");
            if (k === "transit" || k === "bus" || k === "train" || k === "station" || k === "dropoff" || k === "drop_off" || k === "taxi" ||
                cat === "transit" || cat === "bus" || cat === "train" || cat === "station" || cat === "dropoff") return true;
            if ((k === "parking" || k === "car_park" || cat === "parking") && isSurfaceParkingRoom("parking", lbl)) return true;
            return false;
          };
          const isPortalMeta = (m) => Boolean(m && (m.kind === "entrance" || m.kind === "gate" || m.kind === "exit"));
          const minShellDistU0 = (m) => {
            if (!flShellsU0.length) return 0;
            let best = Infinity;
            for (const sh of flShellsU0) {
              if (ptInRing(m.lon, m.lat, sh)) return 0;
              const d = distPtToRingM(m.lon, m.lat, sh);
              if (d < best) best = d;
            }
            return best;
          };
          for (const e of gEdges) {
            if (!e) continue;
            const ma = nodeMetaMap.get(String(e.from)), mb = nodeMetaMap.get(String(e.to));
            if (!ma || !mb) continue;
            const et = String(e.type || "corridor").toLowerCase();
            const ek = String(e.kind || "").toLowerCase();
            const isExplicitOutdoorI2 = Boolean(e.outdoor === true || e.cutsOutsideShell === true || et === "outdoor" || et === "street" || ek === "outdoor");
            const isDoorToInsideI2 = Boolean(
              !isExplicitOutdoorI2 && ma.floor === "U0" && mb.floor === "U0" &&
              ((ma.shellIdx < 0) !== (mb.shellIdx < 0)) && (isPortalMeta(ma) || isPortalMeta(mb)) &&
              distNodesM(ma, mb) <= 45 &&
              (() => {
                const inM0 = ma.shellIdx >= 0 ? ma : mb, outM0 = ma.shellIdx >= 0 ? mb : ma, sh0 = flShellsU0[inM0.shellIdx];
                return Boolean(isPortalMeta(outM0) && sh0 && distPtToRingM(outM0.lon, outM0.lat, sh0) <= 10 && !isSurfExtMeta(inM0) && !/campus\s+footpath|outdoor\s+walkway/i.test(String((inM0.node && inM0.node.label) || "")));
              })()
            );
            if (isDoorToInsideI2) {
              e.environment = "indoor";
            } else if (isExplicitOutdoorI2 || e.environment === "outdoor") {
              e.environment = "outdoor";
            } else if (ma.floor !== mb.floor || ma.floor !== "U0" || et === "skybridge" || ek === "skybridge" || et === "lift" || et === "escalator" || et === "stairs") {
              e.environment = "indoor";
            } else {
              const dM = distNodesM(ma, mb);
              const dShA = minShellDistU0(ma), dShB = minShellDistU0(mb);
              const isMappedCampusFpI2 = ma.kind === "corridor" && mb.kind === "corridor" &&
                /campus\s+footpath/i.test(String((ma.node && ma.node.label) || "")) &&
                /campus\s+footpath/i.test(String((mb.node && mb.node.label) || "")) && dM <= 110;
              if (isMappedCampusFpI2 || (flShellsU0.length > 0 && dShA > 8 && dShB > 8)) {
                // Mapped outdoor campus/zoo footpaths or endpoints strictly >8 m outside EVERY Ground building shell
                e.environment = "outdoor";
              } else if (ma.shellIdx >= 0 && mb.shellIdx >= 0) {
                if (ma.shellIdx === mb.shellIdx) {
                  e.environment = "indoor";
                } else {
                  const shA = flShellsU0[ma.shellIdx], shB = flShellsU0[mb.shellIdx];
                  const nearAdj = (!isSurfExtMeta(ma) && !isSurfExtMeta(mb)) && (
                    dM <= 45 ||
                    (shB && distPtToRingM(ma.lon, ma.lat, shB) <= 12) ||
                    (shA && distPtToRingM(mb.lon, mb.lat, shA) <= 12)
                  );
                  e.environment = nearAdj ? "indoor" : "outdoor";
                }
              } else if ((ma.shellIdx < 0) !== (mb.shellIdx < 0)) {
                if ((isSurfExtMeta(ma) || isSurfExtMeta(mb)) && dM >= 15) {
                  e.environment = "outdoor";
                } else if (isPortalMeta(ma) || isPortalMeta(mb)) {
                  const inM = ma.shellIdx >= 0 ? ma : mb;
                  const outM = ma.shellIdx >= 0 ? mb : ma;
                  const inSh = flShellsU0[inM.shellIdx];
                  const doorTouchesShell = Boolean(isPortalMeta(outM) && inSh && distPtToRingM(outM.lon, outM.lat, inSh) <= 10 && !isSurfExtMeta(inM) && !/campus\s+footpath|outdoor\s+walkway/i.test(String((inM.node && inM.node.label) || "")));
                  e.environment = doorTouchesShell && dM <= 45 ? "indoor" : (dM <= 15 ? "portal" : "outdoor");
                } else {
                  e.environment = dM <= 25 ? "indoor" : "outdoor";
                }
              } else {
                if (isSurfExtMeta(ma) || isSurfExtMeta(mb)) {
                  e.environment = dM >= 15 ? "outdoor" : "portal";
                } else if (flShellsU0.length > 0 && dM >= 25) {
                  e.environment = "outdoor";
                } else {
                  e.environment = "indoor";
                }
              }
            }
          }
        }
  }
  // === INDOORSTEP_HEALER_SPLIT_END ===

  // === INDOORSTEP_DEMOS_SPLIT_START ===
  // Built-in 4-Floor 2-Wing Skybridge Hospital Campus (St Mary's Hospital, Paddington — London GBLON)
  // Demonstrates MazeMap-grade multi-building wings, glass skybridges over streets, utility POIs (AED, Accessible Toilets,
  // Lifts, Cafes), Step-Free A* routing with Backup Lift B, & strict Public/Courier/Staff tier stripping!
  function buildHospitalIndoorDemoPack(CP, opts) {
    const o = opts || {};
    const tier = normalizeAccessTier(o.accessTier || "public");
    // Independent real-world OSM building anchors (ZERO road overlap on Street & Satellite!):
    // - Main Wing: Cambridge / South Hospital Block (51.51731, -0.17392, +41.5° aligned with Praed St, Winsland St & Norfolk Pl)
    // - North Diagnostic Wing: The Queen Mother Wing (51.51796, -0.17435, +15.8° aligned with South Wharf Rd, strictly north of road)
    // - Elevated Glass Skybridge spans cleanly over South Wharf Road connecting both buildings!
    const cLat = 51.51760, cLon = -0.17412;
    const mkWingFrame = (lat0, lon0, deg) => {
      const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
      const mLa = 111320, mLo = 111320 * Math.cos(lat0 * Math.PI / 180);
      return (lx, ly) => [
        Number((lon0 + (lx * c - ly * s) / mLo).toFixed(6)),
        Number((lat0 + (lx * s + ly * c) / mLa).toFixed(6))
      ];
    };
    const mkBridgePoly = (a, b, halfW) => {
      const mLa = 111320, mLo = 111320 * Math.cos(((a[1] + b[1]) * 0.5) * Math.PI / 180);
      const dx = (b[0] - a[0]) * mLo, dy = (b[1] - a[1]) * mLa;
      const len = Math.max(0.1, Math.hypot(dx, dy));
      const nx = (-dy / len) * halfW / mLo, ny = (dx / len) * halfW / mLa;
      return [
        [Number((a[0] + nx).toFixed(6)), Number((a[1] + ny).toFixed(6))],
        [Number((b[0] + nx).toFixed(6)), Number((b[1] + ny).toFixed(6))],
        [Number((b[0] - nx).toFixed(6)), Number((b[1] - ny).toFixed(6))],
        [Number((a[0] - nx).toFixed(6)), Number((a[1] - ny).toFixed(6))],
        [Number((a[0] + nx).toFixed(6)), Number((a[1] + ny).toFixed(6))]
      ];
    };
    const ptMainRaw  = mkWingFrame(51.51731, -0.17392, 41.5);
    const ptNorthRaw = mkWingFrame(51.51796, -0.17435, 15.8);
    const ptM = (x, y) => ptMainRaw(x * 0.625, y * 0.6956);
    const ptN = (x, y) => ptNorthRaw(x * 1.0667, (y - 52) * 1.1428);
    const pSkyStart = ptM(4, 21);
    const pSkyEnd   = ptN(7, 39);
    const ptSkyMid  = [Number(((pSkyStart[0] + pSkyEnd[0]) * 0.5).toFixed(6)), Number(((pSkyStart[1] + pSkyEnd[1]) * 0.5).toFixed(6))];
    const pt = (x, y) => (y >= 36 ? ptN(x, y) : (y > 24 ? ptSkyMid : ptM(x, y)));
    const box = (x1, y1, x2, y2) => [pt(x1, y1), pt(x2, y1), pt(x2, y2), pt(x1, y2), pt(x1, y1)];
    const encAt = (x, y, floor, spot) => {
      const [lon, lat] = pt(x, y);
      return CP.encode(lat, lon, { floor, spot }).code;
    };

    const BLDG = "St Mary's Hospital";
    const WING_M = "Main Wing";
    const WING_N = "North Diagnostic Wing";
    const sfOk = { stepFree: true, kind: "level_door", publicAccess: true, autoDoor: true, status: "operational" };
    const sfLift = { stepFree: true, kind: "passenger_lift", publicAccess: true, autoDoor: true, status: "operational" };
    const stOnly = { stepFree: false, kind: "stairs", publicAccess: true, autoDoor: false, status: "operational" };
    const sfRest = { stepFree: false, kind: "restricted", publicAccess: false, autoDoor: false, status: "restricted" };

    // Main Wing coordinates (-40..+40 m, -23..+23 m)
    const cEnt     = encAt(-30, -14, "U0", "ENTRANCE");
    const cPharm   = encAt(-12, -14, "U0", "PHARM");
    const cUrgent  = encAt(18, -14,  "U0", "URGENT");
    const cCafe    = encAt(31, 13,   "U0", "CAFE");
    const cDock    = encAt(-32, 14,  "U0", "DOCK-2");
    const cLiftA0  = encAt(-6, 10,   "U0", "LIFT-A");
    const cLiftB0  = encAt(20, 10,   "U0", "LIFT-B");
    const cStair0  = encAt(7, 10,    "U0", "STAIRS-1");
    const cAed0    = encAt(-18, 12,  "U0", "AED-G");
    const cWcAcc0  = encAt(2, -14,   "U0", "WC-ACC0");
    const cSouthEx = encAt(4, 21,    "U0", "EXIT-N");

    // North Wing Ground (across Winsland St: x -30..+30, y 38..66)
    const cNorthEn = encAt(7, 40,    "U0", "NORTH-EN");
    const cNorthPk = encAt(-18, 52,  "U0", "PARK-N");
    const cLiftC0  = encAt(22, 52,   "U0", "LIFT-C");

    // Floor 1 (Main Wing + Skybridge + North Wing)
    const cLiftA1  = encAt(-6, 10,   "U1", "LIFT-A");
    const cLiftB1  = encAt(20, 10,   "U1", "LIFT-B");
    const cStair1  = encAt(7, 10,    "U1", "STAIRS-1");
    const cXray    = encAt(-24, -13, "U1", "XRAY-1");
    const cMri     = encAt(-2, -13,  "U1", "MRI-1");
    const cBlood   = encAt(22, -13,  "U1", "BLOOD-1");
    const cWcAcc1  = encAt(-24, 13,  "U1", "WC-ACC1");
    const cSky1    = encAt(7, 30,    "U1", "SKY-1");
    const cOncol1  = encAt(-14, 54,  "U1", "ONCOL1N");
    const cInfus1  = encAt(6, 54,    "U1", "INFUS1N");
    const cLiftC1  = encAt(22, 52,   "U1", "LIFT-C");

    // Floor 3 (Main Wing + Skybridge + North Wing)
    const cLiftA3  = encAt(-6, 10,   "U3", "LIFT-A");
    const cLiftB3  = encAt(20, 10,   "U3", "LIFT-B");
    const cStair3  = encAt(7, 10,    "U3", "STAIRS-1");
    const cCardio  = encAt(24, -13,  "U3", "CARDIO3B");
    const cEcho    = encAt(0, -13,   "U3", "ECHO-3");
    const cNeuro   = encAt(-24, -13, "U3", "NEURO-3");
    const cStaff3  = encAt(-26, 13,  "U3", "STAFF-S3");
    const cAed3    = encAt(31, 13,   "U3", "AED-3");
    const cSky3    = encAt(7, 30,    "U3", "SKY-3");
    const cEye3    = encAt(-14, 54,  "U3", "EYE-3N");
    const cEnt3    = encAt(6, 54,    "U3", "ENT-3N");
    const cLiftC3  = encAt(22, 52,   "U3", "LIFT-C");
    const cWc3     = encAt(22, 41,   "U3", "WC-3N");

    // Basement B1
    const cLiftAD1 = encAt(-6, 10,   "D1", "LIFT-A");
    const cPayD1   = encAt(3, 5,     "D1", "PAY-B1");
    const cParkD1  = encAt(16, -12,  "D1", "CAR-B12");
    const cVaultD1 = encAt(-24, -12, "D1", "VAULT-B1");

    const spots = [
      { code: cEnt,     label: "Main Entrance & Reception",      building: WING_M, category: "entrance",          accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "24/7" },
      { code: cPharm,   label: "Outpatient Pharmacy",            building: WING_M, category: "pharmacy",          accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "Mon-Fri 08:30-18:00, Sat 09:00-13:00", aliases: ["chemist", "prescriptions", "medicine"] },
      { code: cWcAcc0,  label: "Accessible Toilet (Ground)",     building: WING_M, category: "accessible_toilet", accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "24/7" },
      { code: cUrgent,  label: "Urgent Care Triage",             building: WING_M, category: "ward",              accessTier: "public",  accessibility: sfOk, zone: "Red Zone · Urgent", zoneColor: "#DC2626", openingHours: "24/7", aliases: ["a&e", "emergency"] },
      { code: cCafe,    label: "Atrium Cafe",                    building: WING_M, category: "cafe",              accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "Daily 07:30-19:30", aliases: ["coffee", "food"] },
      { code: cAed0,    label: "Defibrillator AED (Ground)",     building: WING_M, category: "aed",               accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "24/7" },
      { code: cLiftA0,  label: "Public Lift A (Ground)",         building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Green Zone", zoneColor: "#059669" },
      { code: cLiftB0,  label: "Backup East Lift B (Ground)",    building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Green Zone", zoneColor: "#059669" },
      { code: cStair0,  label: "Central Stairs (Ground)",        building: WING_M, category: "stairs",            accessTier: "public",  accessibility: stOnly },
      { code: cDock,    label: "Courier Delivery Dock 2",        building: WING_M, category: "dock",              accessTier: "courier", accessibility: sfOk },
      { code: cNorthEn, label: "North Wing Entrance",            building: WING_N, category: "entrance",          accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "Daily 07:00-21:00" },
      { code: cNorthPk, label: "North Drop-Off Parking",         building: WING_N, category: "parking",           accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "24/7" },
      { code: cLiftC0,  label: "North Wing Lift C (Ground)",     building: WING_N, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Blue Zone · North", zoneColor: "#2563EB" },
      { code: cXray,    label: "Radiology & X-Ray (L1)",         building: WING_M, category: "lab",               accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "Mon-Fri 08:00-18:00", roomCode: "RAD-1A" },
      { code: cMri,     label: "MRI Imaging Suite (L1)",         building: WING_M, category: "lab",               accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "Mon-Sat 08:00-20:00", roomCode: "MRI-1B" },
      { code: cBlood,   label: "Blood Test Phlebotomy (L1)",     building: WING_M, category: "lab",               accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "Mon-Fri 08:00-16:30", roomCode: "BLD-1C", aliases: ["blood test", "blood draw", "phlebotomy"] },
      { code: cWcAcc1,  label: "Accessible Toilet (Floor 1)",    building: WING_M, category: "accessible_toilet", accessTier: "public",  accessibility: sfOk, zone: "Green Zone", zoneColor: "#059669", openingHours: "24/7" },
      { code: cLiftA1,  label: "Public Lift A (Floor 1)",        building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Green Zone", zoneColor: "#059669" },
      { code: cLiftB1,  label: "Backup East Lift B (Floor 1)",   building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Green Zone", zoneColor: "#059669" },
      { code: cSky1,    label: "Level 1 Glass Skybridge",        building: BLDG,   category: "skybridge",         accessTier: "public",  accessibility: sfOk, zone: "Skybridge Link", zoneColor: "#0D9488" },
      { code: cOncol1,  label: "Oncology Outpatients 1N",        building: WING_N, category: "ward",              accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "Mon-Fri 08:30-17:30", roomCode: "ONC-1N" },
      { code: cInfus1,  label: "Infusion Suite 1N",              building: WING_N, category: "lab",               accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "Mon-Fri 08:30-17:00" },
      { code: cLiftC1,  label: "North Wing Lift C (Floor 1)",    building: WING_N, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Blue Zone · North", zoneColor: "#2563EB" },
      { code: cCardio,  label: "Cardiology Outpatients 3B",      building: WING_M, category: "ward",              accessTier: "public",  accessibility: sfOk, zone: "Purple Zone · L3", zoneColor: "#7C3AED", openingHours: "Mon-Fri 08:30-17:30", roomCode: "CARDIO3B", aliases: ["heart clinic"] },
      { code: cEcho,    label: "Echo & ECG Lab (Floor 3)",       building: WING_M, category: "lab",               accessTier: "public",  accessibility: sfOk, zone: "Purple Zone · L3", zoneColor: "#7C3AED", openingHours: "Mon-Fri 08:30-17:00" },
      { code: cNeuro,   label: "Neurology Clinic (Floor 3)",     building: WING_M, category: "ward",              accessTier: "public",  accessibility: sfOk, zone: "Purple Zone · L3", zoneColor: "#7C3AED", openingHours: "Mon-Fri 09:00-17:00" },
      { code: cAed3,    label: "Defibrillator AED (Floor 3)",    building: WING_M, category: "aed",               accessTier: "public",  accessibility: sfOk, zone: "Purple Zone · L3", zoneColor: "#7C3AED", openingHours: "24/7" },
      { code: cLiftA3,  label: "Public Lift A (Floor 3)",        building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Purple Zone · L3", zoneColor: "#7C3AED" },
      { code: cLiftB3,  label: "Backup East Lift B (Floor 3)",   building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Purple Zone · L3", zoneColor: "#7C3AED" },
      { code: cSky3,    label: "Level 3 Glass Skybridge",        building: BLDG,   category: "skybridge",         accessTier: "public",  accessibility: sfOk, zone: "Skybridge Link", zoneColor: "#0D9488" },
      { code: cEye3,    label: "Eye Clinic 3N (North Wing)",     building: WING_N, category: "ward",              accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "Mon-Fri 08:30-17:00", roomCode: "EYE-3N", aliases: ["ophthalmology"] },
      { code: cEnt3,    label: "ENT & Audiology 3N",             building: WING_N, category: "ward",              accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "Mon-Fri 08:30-17:00" },
      { code: cLiftC3,  label: "North Wing Lift C (Floor 3)",    building: WING_N, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Blue Zone · North", zoneColor: "#2563EB" },
      { code: cWc3,     label: "Restrooms (North Floor 3)",      building: WING_N, category: "toilet",            accessTier: "public",  accessibility: sfOk, zone: "Blue Zone · North", zoneColor: "#2563EB", openingHours: "24/7" },
      { code: cStaff3,  label: "Staff Surgical Corridor (L3)",   building: WING_M, category: "office",            accessTier: "staff",   accessibility: sfRest },
      { code: cPayD1,   label: "Parking Pay Station (Basement B1)", building: WING_M, category: "service",       accessTier: "public",  accessibility: sfOk, zone: "Amber Zone · Parking", zoneColor: "#D97706", openingHours: "24/7", aliases: ["ticket machine", "pay machine"] },
      { code: cParkD1,  label: "Basement Car Park Bay B12",      building: WING_M, category: "parking",           accessTier: "public",  accessibility: sfOk, zone: "Amber Zone · Parking", zoneColor: "#D97706", openingHours: "24/7" },
      { code: cLiftAD1, label: "Public Lift A (Basement B1)",    building: WING_M, category: "lift",              accessTier: "public",  accessibility: sfLift, zone: "Amber Zone · Parking", zoneColor: "#D97706" },
      { code: cVaultD1, label: "Pharmacy Controlled Vault",      building: WING_M, category: "room",              accessTier: "staff",   accessibility: sfRest }
    ];

    // Connected 2-Wing multi-floor corridor + skybridge + lift graph
    const cCor0W  = encAt(-20, -1, "U0", "CORR-0W");
    const cCor0C  = encAt(-6, -1,  "U0", "CORR-0C");
    const cCor0E  = encAt(20, -1,  "U0", "CORR-0E");
    const cCor0N  = encAt(7, 45,   "U0", "CORR-0N");
    const cCor1C  = encAt(-6, -1,  "U1", "CORR-1C");
    const cCor1E  = encAt(20, -1,  "U1", "CORR-1E");
    const cCor1N  = encAt(7, 45,   "U1", "CORR-1N");
    const cCor3C  = encAt(-6, -1,  "U3", "CORR-3C");
    const cCor3E  = encAt(20, -1,  "U3", "CORR-3E");
    const cCor3N  = encAt(7, 45,   "U3", "CORR-3N");
    const cCorD1  = encAt(-6, -1,  "D1", "CORR-B1");

    const venueGraphs = [{
      id: "g_stmarys_paddington",
      name: "St Mary's Hospital Indoor Graph",
      building: BLDG,
      lat: cLat,
      lon: cLon,
      accessTier: "public",
      nodes: [
        { id: "ent0",   code: cEnt,     kind: "entrance", label: "Main Entrance",            accessTier: "public",  accessibility: sfOk },
        { id: "cor0w",  code: cCor0W,   kind: "corridor", label: "West Concourse (U0)",      accessTier: "public",  accessibility: sfOk },
        { id: "cor0c",  code: cCor0C,   kind: "corridor", label: "Central Concourse (U0)",   accessTier: "public",  accessibility: sfOk },
        { id: "cor0e",  code: cCor0E,   kind: "corridor", label: "East Concourse (U0)",      accessTier: "public",  accessibility: sfOk },
        { id: "pharm0", code: cPharm,   kind: "room",     label: "Outpatient Pharmacy",      accessTier: "public",  accessibility: sfOk },
        { id: "wca0",   code: cWcAcc0,  kind: "room",     label: "Accessible Toilet (G)",    accessTier: "public",  accessibility: sfOk },
        { id: "aed0",   code: cAed0,    kind: "room",     label: "Defibrillator AED (G)",    accessTier: "public",  accessibility: sfOk },
        { id: "urg0",   code: cUrgent,  kind: "room",     label: "Urgent Care Triage",       accessTier: "public",  accessibility: sfOk },
        { id: "cafe0",  code: cCafe,    kind: "room",     label: "Atrium Cafe",              accessTier: "public",  accessibility: sfOk },
        { id: "dock0",  code: cDock,    kind: "dock",     label: "Delivery Dock 2",          accessTier: "courier", accessibility: sfOk },
        { id: "southex",code: cSouthEx, kind: "entrance", label: "Main Wing North Door",     accessTier: "public",  accessibility: sfOk },
        { id: "northen",code: cNorthEn, kind: "entrance", label: "North Wing Entrance",      accessTier: "public",  accessibility: sfOk },
        { id: "cor0n",  code: cCor0N,   kind: "corridor", label: "North Wing Ground Hall",   accessTier: "public",  accessibility: sfOk },
        { id: "npk0",   code: cNorthPk, kind: "parking",  label: "North Drop-Off Parking",   accessTier: "public",  accessibility: sfOk },
        { id: "lc0",    code: cLiftC0,  kind: "lift",     label: "North Lift C (Ground)",    accessTier: "public",  accessibility: sfLift },
        { id: "la0",    code: cLiftA0,  kind: "lift",     label: "Lift A (Ground U0)",       accessTier: "public",  accessibility: sfLift },
        { id: "lb0",    code: cLiftB0,  kind: "lift",     label: "Backup Lift B (Ground)",   accessTier: "public",  accessibility: sfLift },
        { id: "st0",    code: cStair0,  kind: "stairs",   label: "Central Stairs (U0)",      accessTier: "public",  accessibility: stOnly },
        // Floor 1
        { id: "la1",    code: cLiftA1,  kind: "lift",     label: "Lift A (Floor 1)",         accessTier: "public",  accessibility: sfLift },
        { id: "lb1",    code: cLiftB1,  kind: "lift",     label: "Backup Lift B (Floor 1)",  accessTier: "public",  accessibility: sfLift },
        { id: "lc1",    code: cLiftC1,  kind: "lift",     label: "North Lift C (Floor 1)",   accessTier: "public",  accessibility: sfLift },
        { id: "st1",    code: cStair1,  kind: "stairs",   label: "Central Stairs (U1)",      accessTier: "public",  accessibility: stOnly },
        { id: "cor1c",  code: cCor1C,   kind: "corridor", label: "Level 1 Corridor West",    accessTier: "public",  accessibility: sfOk },
        { id: "cor1e",  code: cCor1E,   kind: "corridor", label: "Level 1 Corridor East",    accessTier: "public",  accessibility: sfOk },
        { id: "cor1n",  code: cCor1N,   kind: "corridor", label: "North Wing Level 1 Hall",  accessTier: "public",  accessibility: sfOk },
        { id: "sky1",   code: cSky1,    kind: "corridor", label: "Level 1 Glass Skybridge",  accessTier: "public",  accessibility: sfOk },
        { id: "xray1",  code: cXray,    kind: "room",     label: "Radiology & X-Ray",        accessTier: "public",  accessibility: sfOk },
        { id: "mri1",   code: cMri,     kind: "room",     label: "MRI Imaging Suite",        accessTier: "public",  accessibility: sfOk },
        { id: "bld1",   code: cBlood,   kind: "room",     label: "Blood Test Phlebotomy",    accessTier: "public",  accessibility: sfOk },
        { id: "wca1",   code: cWcAcc1,  kind: "room",     label: "Accessible Toilet (L1)",   accessTier: "public",  accessibility: sfOk },
        { id: "onc1",   code: cOncol1,  kind: "room",     label: "Oncology Outpatients 1N",  accessTier: "public",  accessibility: sfOk },
        { id: "inf1",   code: cInfus1,  kind: "room",     label: "Infusion Suite 1N",        accessTier: "public",  accessibility: sfOk },
        // Floor 3
        { id: "la3",    code: cLiftA3,  kind: "lift",     label: "Lift A (Floor 3)",         accessTier: "public",  accessibility: sfLift },
        { id: "lb3",    code: cLiftB3,  kind: "lift",     label: "Backup Lift B (Floor 3)",  accessTier: "public",  accessibility: sfLift },
        { id: "lc3",    code: cLiftC3,  kind: "lift",     label: "North Lift C (Floor 3)",   accessTier: "public",  accessibility: sfLift },
        { id: "st3",    code: cStair3,  kind: "stairs",   label: "Central Stairs (U3)",      accessTier: "public",  accessibility: stOnly },
        { id: "cor3c",  code: cCor3C,   kind: "corridor", label: "Level 3 Corridor West",    accessTier: "public",  accessibility: sfOk },
        { id: "cor3e",  code: cCor3E,   kind: "corridor", label: "Level 3 Corridor East",    accessTier: "public",  accessibility: sfOk },
        { id: "cor3n",  code: cCor3N,   kind: "corridor", label: "North Wing Level 3 Hall",  accessTier: "public",  accessibility: sfOk },
        { id: "sky3",   code: cSky3,    kind: "corridor", label: "Level 3 Glass Skybridge",  accessTier: "public",  accessibility: sfOk },
        { id: "card3",  code: cCardio,  kind: "room",     label: "Cardiology Outpatients 3B",accessTier: "public",  accessibility: sfOk },
        { id: "echo3",  code: cEcho,    kind: "room",     label: "Echo & ECG Lab",           accessTier: "public",  accessibility: sfOk },
        { id: "neur3",  code: cNeuro,   kind: "room",     label: "Neurology Clinic",         accessTier: "public",  accessibility: sfOk },
        { id: "aed3",   code: cAed3,    kind: "room",     label: "Defibrillator AED (L3)",   accessTier: "public",  accessibility: sfOk },
        { id: "eye3",   code: cEye3,    kind: "room",     label: "Eye Clinic 3N",            accessTier: "public",  accessibility: sfOk },
        { id: "ent3",   code: cEnt3,    kind: "room",     label: "ENT & Audiology 3N",       accessTier: "public",  accessibility: sfOk },
        { id: "wc3",    code: cWc3,     kind: "room",     label: "Restrooms (North L3)",     accessTier: "public",  accessibility: sfOk },
        { id: "stf3",   code: cStaff3,  kind: "room",     label: "Staff Surgical Corridor",  accessTier: "staff",   accessibility: sfRest },
        // Basement D1
        { id: "lad1",   code: cLiftAD1, kind: "lift",     label: "Lift A (Basement B1)",     accessTier: "public",  accessibility: sfLift },
        { id: "cord1",  code: cCorD1,   kind: "corridor", label: "Basement Corridor (B1)",   accessTier: "public",  accessibility: sfOk },
        { id: "payd1",  code: cPayD1,   kind: "room",     label: "Parking Pay Station (B1)", accessTier: "public",  accessibility: sfOk },
        { id: "pkd1",   code: cParkD1,  kind: "parking",  label: "Basement Bay B12",         accessTier: "public",  accessibility: sfOk },
        { id: "vltd1",  code: cVaultD1, kind: "room",     label: "Controlled Vault (B1)",    accessTier: "staff",   accessibility: sfRest }
      ],
      edges: [
        // Ground Main Wing
        { from: "ent0",   to: "cor0w",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0w",  to: "pharm0",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0w",  to: "aed0",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0w",  to: "dock0",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "courier" },
        { from: "cor0w",  to: "cor0c",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0c",  to: "wca0",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0c",  to: "la0",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0c",  to: "st0",     type: "corridor", stepFree: false, kind: "corridor", accessTier: "public" },
        { from: "cor0c",  to: "cor0e",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0e",  to: "urg0",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0e",  to: "cafe0",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0e",  to: "lb0",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0c",  to: "southex", type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        // Outdoor ground crossing across Winsland St to North Wing
        { from: "southex",to: "northen", type: "corridor", label: "Winsland St Crossing", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "northen",to: "cor0n",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0n",  to: "npk0",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0n",  to: "lc0",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        // Vertical shafts (Lift A, Backup Lift B, North Lift C, Central Stairs)
        { from: "lad1",   to: "la0",     type: "lift",     label: "Lift A",        stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "la0",    to: "la1",     type: "lift",     label: "Lift A",        stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "la1",    to: "la3",     type: "lift",     label: "Lift A",        stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "la0",    to: "la3",     type: "lift",     label: "Lift A",        stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "lb0",    to: "lb1",     type: "lift",     label: "Backup Lift B", stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "lb1",    to: "lb3",     type: "lift",     label: "Backup Lift B", stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "lb0",    to: "lb3",     type: "lift",     label: "Backup Lift B", stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "lc0",    to: "lc1",     type: "lift",     label: "North Lift C",  stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "lc1",    to: "lc3",     type: "lift",     label: "North Lift C",  stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "lc0",    to: "lc3",     type: "lift",     label: "North Lift C",  stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "st0",    to: "st1",     type: "stairs",   label: "Central Stairs",stepFree: false, kind: "stairs",         accessTier: "public" },
        { from: "st1",    to: "st3",     type: "stairs",   label: "Central Stairs",stepFree: false, kind: "stairs",         accessTier: "public" },
        // Floor 1 + Level 1 Skybridge
        { from: "la1",    to: "cor1c",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "st1",    to: "cor1c",   type: "corridor", stepFree: false, kind: "corridor", accessTier: "public" },
        { from: "cor1c",  to: "xray1",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1c",  to: "mri1",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1c",  to: "wca1",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1c",  to: "cor1e",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1e",  to: "lb1",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1e",  to: "bld1",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1c",  to: "sky1",    type: "corridor", label: "Level 1 Skybridge", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "sky1",   to: "cor1n",   type: "corridor", label: "Level 1 Skybridge", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "cor1n",  to: "onc1",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1n",  to: "inf1",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1n",  to: "lc1",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        // Floor 3 + Level 3 Skybridge
        { from: "la3",    to: "cor3c",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "st3",    to: "cor3c",   type: "corridor", stepFree: false, kind: "corridor", accessTier: "public" },
        { from: "cor3c",  to: "neur3",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3c",  to: "echo3",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3c",  to: "stf3",    type: "corridor", stepFree: false, kind: "restricted", accessTier: "staff" },
        { from: "cor3c",  to: "cor3e",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3e",  to: "lb3",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3e",  to: "card3",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3e",  to: "aed3",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3c",  to: "sky3",    type: "corridor", label: "Level 3 Skybridge", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "sky3",   to: "cor3n",   type: "corridor", label: "Level 3 Skybridge", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "cor3n",  to: "eye3",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3n",  to: "ent3",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3n",  to: "lc3",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor3n",  to: "wc3",     type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        // Basement D1
        { from: "lad1",   to: "cord1",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cord1",  to: "payd1",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cord1",  to: "pkd1",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cord1",  to: "vltd1",   type: "corridor", stepFree: false, kind: "restricted", accessTier: "staff" }
      ]
    }];

    // Clean architectural 2.5D room polygons for Main Wing + North Wing + Elevated Glass Skybridges!
    const shellMain = box(-40, -23, 40, 23);
    const corrMain  = box(-36, -5, 36, 4);
    const shellNorth = box(-30, 38, 30, 66);
    const corrNorth  = box(-27, 41, 27, 48);
    const skyBridge  = mkBridgePoly(pSkyStart, pSkyEnd, 3.0);

    const indoorFloors = [
      {
        floor: "U3", label: "Floor 3 · Specialist Clinics", shortLabel: "3", order: 3, building: BLDG,
        rooms: [
          { id: "u3_shell",  name: WING_M,                   wing: WING_M, category: "shell",     accessTier: "public", height: 0.15, polygon: shellMain },
          { id: "u3_nshell", name: WING_N,                   wing: WING_N, category: "shell",     accessTier: "public", height: 0.15, polygon: shellNorth },
          { id: "u3_corr",   name: "Level 3 Concourse",      wing: WING_M, category: "corridor",  accessTier: "public", height: 0.25, polygon: corrMain },
          { id: "u3_ncorr",  name: "North Level 3 Hall",     wing: WING_N, category: "corridor",  accessTier: "public", height: 0.25, polygon: corrNorth },
          { id: "u3_sky",    name: "Level 3 Skybridge",      wing: BLDG,   category: "skybridge", accessTier: "public", code: cSky3,   stepFree: true,  height: 0.45, polygon: skyBridge },
          { id: "u3_neuro",  name: "Neurology Clinic",       wing: WING_M, category: "ward",      accessTier: "public", code: cNeuro,  stepFree: true,  height: 3.1, polygon: box(-37, -21, -12, -6) },
          { id: "u3_echo",   name: "Echo & ECG Lab",         wing: WING_M, category: "lab",       accessTier: "public", code: cEcho,   stepFree: true,  height: 3.1, polygon: box(-11, -21, 11, -6) },
          { id: "u3_cardio", name: "Cardiology 3B",          wing: WING_M, category: "ward",      accessTier: "public", code: cCardio, stepFree: true,  height: 3.4, polygon: box(12, -21, 37, -6) },
          { id: "u3_lifta",  name: "Lift A",                 wing: WING_M, category: "lift",      accessTier: "public", code: cLiftA3, stepFree: true,  height: 3.9, polygon: box(-11, 5, -1, 16) },
          { id: "u3_stairs", name: "Central Stairs",         wing: WING_M, category: "stairs",    accessTier: "public", code: cStair3, stepFree: false, height: 3.5, polygon: box(1, 5, 13, 16) },
          { id: "u3_liftb",  name: "Backup Lift B",          wing: WING_M, category: "lift",      accessTier: "public", code: cLiftB3, stepFree: true,  height: 3.9, polygon: box(15, 5, 25, 16) },
          { id: "u3_aed3",   name: "Defibrillator AED",      wing: WING_M, category: "aed",       accessTier: "public", code: cAed3,   stepFree: true,  height: 2.5, polygon: box(26, 5, 37, 21) },
          { id: "u3_staff",  name: "Staff Surgical Wing",    wing: WING_M, category: "staff",     accessTier: "staff",  code: cStaff3, stepFree: false, height: 3.3, polygon: box(-37, 5, -13, 21) },
          { id: "u3_eye",    name: "Eye Clinic 3N",          wing: WING_N, category: "ward",      accessTier: "public", code: cEye3,   stepFree: true,  height: 3.2, polygon: box(-28, 49, -4, 64) },
          { id: "u3_ent",    name: "ENT & Audiology 3N",     wing: WING_N, category: "ward",      accessTier: "public", code: cEnt3,   stepFree: true,  height: 3.2, polygon: box(-3, 49, 16, 64) },
          { id: "u3_liftc",  name: "North Lift C",           wing: WING_N, category: "lift",      accessTier: "public", code: cLiftC3, stepFree: true,  height: 3.9, polygon: box(17, 49, 28, 64) },
          { id: "u3_wc3",    name: "Restrooms (North)",      wing: WING_N, category: "toilet",    accessTier: "public", code: cWc3,    stepFree: true,  height: 2.6, polygon: box(17, 39, 28, 46) }
        ]
      },
      {
        floor: "U1", label: "Floor 1 · Diagnostics & Oncology", shortLabel: "1", order: 1, building: BLDG,
        rooms: [
          { id: "u1_shell",  name: WING_M,                   wing: WING_M, category: "shell",             accessTier: "public", height: 0.15, polygon: shellMain },
          { id: "u1_nshell", name: WING_N,                   wing: WING_N, category: "shell",             accessTier: "public", height: 0.15, polygon: shellNorth },
          { id: "u1_corr",   name: "Level 1 Concourse",      wing: WING_M, category: "corridor",          accessTier: "public", height: 0.25, polygon: corrMain },
          { id: "u1_ncorr",  name: "North Level 1 Hall",     wing: WING_N, category: "corridor",          accessTier: "public", height: 0.25, polygon: corrNorth },
          { id: "u1_sky",    name: "Level 1 Skybridge",      wing: BLDG,   category: "skybridge",         accessTier: "public", code: cSky1,   stepFree: true,  height: 0.45, polygon: skyBridge },
          { id: "u1_xray",   name: "Radiology & X-Ray",      wing: WING_M, category: "lab",               accessTier: "public", code: cXray,   stepFree: true,  height: 3.1, polygon: box(-37, -21, -13, -6) },
          { id: "u1_mri",    name: "MRI Imaging Suite",      wing: WING_M, category: "lab",               accessTier: "public", code: cMri,    stepFree: true,  height: 3.2, polygon: box(-12, -21, 10, -6) },
          { id: "u1_blood",  name: "Blood Test Clinic",      wing: WING_M, category: "lab",               accessTier: "public", code: cBlood,  stepFree: true,  height: 3.1, polygon: box(11, -21, 37, -6) },
          { id: "u1_wcacc",  name: "Accessible Toilet",      wing: WING_M, category: "accessible_toilet", accessTier: "public", code: cWcAcc1, stepFree: true,  height: 2.6, polygon: box(-32, 6, -15, 20) },
          { id: "u1_lifta",  name: "Lift A",                 wing: WING_M, category: "lift",              accessTier: "public", code: cLiftA1, stepFree: true,  height: 3.9, polygon: box(-11, 5, -1, 16) },
          { id: "u1_stairs", name: "Central Stairs",         wing: WING_M, category: "stairs",            accessTier: "public", code: cStair1, stepFree: false, height: 3.5, polygon: box(1, 5, 13, 16) },
          { id: "u1_liftb",  name: "Backup Lift B",          wing: WING_M, category: "lift",              accessTier: "public", code: cLiftB1, stepFree: true,  height: 3.9, polygon: box(15, 5, 25, 16) },
          { id: "u1_oncol",  name: "Oncology 1N",            wing: WING_N, category: "ward",              accessTier: "public", code: cOncol1, stepFree: true,  height: 3.2, polygon: box(-28, 49, -4, 64) },
          { id: "u1_infus",  name: "Infusion Suite 1N",      wing: WING_N, category: "lab",               accessTier: "public", code: cInfus1, stepFree: true,  height: 3.2, polygon: box(-3, 49, 16, 64) },
          { id: "u1_liftc",  name: "North Lift C",           wing: WING_N, category: "lift",              accessTier: "public", code: cLiftC1, stepFree: true,  height: 3.9, polygon: box(17, 49, 28, 64) }
        ]
      },
      {
        floor: "U0", label: "Ground · Reception & Pharmacy", shortLabel: "G", order: 0, building: BLDG,
        rooms: [
          { id: "u0_shell",  name: WING_M,                   wing: WING_M, category: "shell",             accessTier: "public", height: 0.15, polygon: shellMain },
          { id: "u0_nshell", name: WING_N,                   wing: WING_N, category: "shell",             accessTier: "public", height: 0.15, polygon: shellNorth },
          { id: "u0_corr",   name: "Ground Concourse",       wing: WING_M, category: "corridor",          accessTier: "public", height: 0.25, polygon: corrMain },
          { id: "u0_ncorr",  name: "North Ground Hall",      wing: WING_N, category: "corridor",          accessTier: "public", height: 0.25, polygon: corrNorth },
          { id: "u0_ent",    name: "Main Entrance",          wing: WING_M, category: "entrance",          accessTier: "public", code: cEnt,    stepFree: true,  height: 3.2, polygon: box(-37, -21, -22, -6) },
          { id: "u0_pharm",  name: "Outpatient Pharmacy",    wing: WING_M, category: "pharmacy",          accessTier: "public", code: cPharm,  stepFree: true,  height: 3.1, polygon: box(-21, -21, -4, -6) },
          { id: "u0_wcacc",  name: "Accessible Toilet",      wing: WING_M, category: "accessible_toilet", accessTier: "public", code: cWcAcc0, stepFree: true,  height: 2.7, polygon: box(-3, -21, 7, -6) },
          { id: "u0_urgent", name: "Urgent Care Triage",     wing: WING_M, category: "ward",              accessTier: "public", code: cUrgent, stepFree: true,  height: 3.3, polygon: box(8, -21, 37, -6) },
          { id: "u0_aed",    name: "Defibrillator AED",      wing: WING_M, category: "aed",               accessTier: "public", code: cAed0,   stepFree: true,  height: 2.6, polygon: box(-23, 5, -13, 18) },
          { id: "u0_lifta",  name: "Lift A",                 wing: WING_M, category: "lift",              accessTier: "public", code: cLiftA0, stepFree: true,  height: 3.9, polygon: box(-11, 5, -1, 16) },
          { id: "u0_stairs", name: "Central Stairs",         wing: WING_M, category: "stairs",            accessTier: "public", code: cStair0, stepFree: false, height: 3.5, polygon: box(1, 5, 13, 16) },
          { id: "u0_liftb",  name: "Backup Lift B",          wing: WING_M, category: "lift",              accessTier: "public", code: cLiftB0, stepFree: true,  height: 3.9, polygon: box(15, 5, 25, 16) },
          { id: "u0_cafe",   name: "Atrium Cafe",            wing: WING_M, category: "cafe",              accessTier: "public", code: cCafe,   stepFree: true,  height: 2.8, polygon: box(26, 5, 37, 21) },
          { id: "u0_dock",   name: "Courier Dock 2",         wing: WING_M, category: "dock",              accessTier: "courier",code: cDock,   stepFree: true,  height: 3.1, polygon: box(-37, 5, -24, 21) },
          { id: "u0_nent",   name: "North Entrance",         wing: WING_N, category: "entrance",          accessTier: "public", code: cNorthEn,stepFree: true,  height: 3.1, polygon: box(-3, 39, 15, 47) },
          { id: "u0_npark",  name: "North Drop-Off Parking", wing: WING_N, category: "parking",           accessTier: "public", code: cNorthPk,stepFree: true,  height: 2.4, polygon: box(-28, 49, 14, 64) },
          { id: "u0_liftc",  name: "North Lift C",           wing: WING_N, category: "lift",              accessTier: "public", code: cLiftC0, stepFree: true,  height: 3.9, polygon: box(17, 49, 28, 64) }
        ]
      },
      {
        floor: "D1", label: "Basement B1 · Car Park", shortLabel: "B1", order: -1, building: BLDG,
        rooms: [
          { id: "d1_shell",  name: WING_M,                   wing: WING_M, category: "shell",   accessTier: "public", height: 0.15, polygon: shellMain },
          { id: "d1_corr",   name: "Basement Access",        wing: WING_M, category: "corridor",accessTier: "public", height: 0.25, polygon: corrMain },
          { id: "d1_park",   name: "Visitor Parking B12",    wing: WING_M, category: "parking", accessTier: "public", code: cParkD1, stepFree: true,  height: 2.5, polygon: box(-2, -21, 37, -6) },
          { id: "d1_lifta",  name: "Lift A",                 wing: WING_M, category: "lift",    accessTier: "public", code: cLiftAD1,stepFree: true,  height: 3.9, polygon: box(-11, 5, -1, 16) },
          { id: "d1_vault",  name: "Controlled Vault",       wing: WING_M, category: "staff",   accessTier: "staff",  code: cVaultD1,stepFree: false, height: 3.4, polygon: box(-37, -21, -8, -6) }
        ]
      }
    ];

    return buildAreaPack({
      id: "st-marys-paddington-indoor",
      name: "St Mary's Hospital, Paddington",
      sector: "hospital",
      defaultBuilding: BLDG,
      accessTier: tier,
      geoRev: 2,
      issuer: "demo-hospital.nhs.uk",
      spots,
      venueGraphs,
      indoorFloors
    }, CP);
  }

  // Second Built-in Campus Demo Pack: Oxford Science Campus (University Sector — 2 Wings + Level 1 Skybridge!)
  function buildUniversityCampusDemoPack(CP, opts) {
    const o = opts || {};
    const tier = normalizeAccessTier(o.accessTier || "public");
    // Independent real-world OSM building anchors (ZERO road overlap on Street & Satellite!):
    // - Maths & CS Building: Robert Hooke Building (51.75902, -1.25631, +19.8°, 52 x 26 m, strictly south of Sherrington Rd)
    // - Engineering Annex: Clarendon Laboratory — Lindemann (51.75978, -1.25634, +19.8°, 52 x 24 m, strictly north of Sherrington Rd)
    const cLat = 51.75938, cLon = -1.25632;
    const mkWingFrame = (lat0, lon0, deg) => {
      const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
      const mLa = 111320, mLo = 111320 * Math.cos(lat0 * Math.PI / 180);
      return (lx, ly) => [
        Number((lon0 + (lx * c - ly * s) / mLo).toFixed(6)),
        Number((lat0 + (lx * s + ly * c) / mLa).toFixed(6))
      ];
    };
    const mkBridgePoly = (a, b, halfW) => {
      const mLa = 111320, mLo = 111320 * Math.cos(((a[1] + b[1]) * 0.5) * Math.PI / 180);
      const dx = (b[0] - a[0]) * mLo, dy = (b[1] - a[1]) * mLa;
      const len = Math.max(0.1, Math.hypot(dx, dy));
      const nx = (-dy / len) * halfW / mLo, ny = (dx / len) * halfW / mLa;
      return [
        [Number((a[0] + nx).toFixed(6)), Number((a[1] + ny).toFixed(6))],
        [Number((b[0] + nx).toFixed(6)), Number((b[1] + ny).toFixed(6))],
        [Number((b[0] - nx).toFixed(6)), Number((b[1] - ny).toFixed(6))],
        [Number((a[0] - nx).toFixed(6)), Number((a[1] - ny).toFixed(6))],
        [Number((a[0] + nx).toFixed(6)), Number((a[1] + ny).toFixed(6))]
      ];
    };
    const ptW1Raw = mkWingFrame(51.75902, -1.25631, 19.8);
    const ptW2Raw = mkWingFrame(51.75978, -1.25634, 19.8);
    const pt1 = (x, y) => ptW1Raw(x * 0.7647, y * 0.65);
    const pt2 = (x, y) => ptW2Raw(x * 1.0, (y - 47) * 1.0909);
    const pOxSkyA = pt1(0, 19);
    const pOxSkyB = pt2(0, 37);
    const ptOxSkyMid = [Number(((pOxSkyA[0] + pOxSkyB[0]) * 0.5).toFixed(6)), Number(((pOxSkyA[1] + pOxSkyB[1]) * 0.5).toFixed(6))];
    const pt = (x, y) => (y >= 35 ? pt2(x, y) : (y > 22 ? ptOxSkyMid : pt1(x, y)));
    const box = (x1, y1, x2, y2) => [pt(x1, y1), pt(x2, y1), pt(x2, y2), pt(x1, y2), pt(x1, y1)];
    const encAt = (x, y, floor, spot) => {
      const [lon, lat] = pt(x, y);
      return CP.encode(lat, lon, { floor, spot }).code;
    };

    const BLDG = "Oxford Science Campus";
    const W1 = "Maths & CS Building";
    const W2 = "Engineering Annex";
    const sfOk = { stepFree: true, kind: "level_door", publicAccess: true, autoDoor: true, status: "operational" };
    const sfLift = { stepFree: true, kind: "passenger_lift", publicAccess: true, autoDoor: true, status: "operational" };
    const stOnly = { stepFree: false, kind: "stairs", publicAccess: true, autoDoor: false, status: "operational" };

    const cEnt    = encAt(-26, -12, "U0", "QUAD-EN");
    const cLib    = encAt(14, -12,  "U0", "LIBRARY");
    const cCafe   = encAt(26, 12,   "U0", "CAFE");
    const cWc0    = encAt(-16, 12,  "U0", "WC-ACC");
    const cLift0  = encAt(0, 10,    "U0", "LIFT-1");
    const cStair0 = encAt(12, 10,   "U0", "STAIRS");
    const cAed0   = encAt(-6, -12,  "U0", "AED-0");

    const cLift1  = encAt(0, 10,    "U1", "LIFT-1");
    const cStair1 = encAt(12, 10,   "U1", "STAIRS");
    const cLec1   = encAt(-18, -12, "U1", "LEC-101");
    const cStudy1 = encAt(18, -12,  "U1", "STUDY-1");
    const cSky1   = encAt(0, 29,    "U1", "SKY-U1");
    const cRob1   = encAt(-12, 48,  "U1", "ROBOLAB");
    const cSem1   = encAt(14, 48,   "U1", "SEM-204");

    const cLift2  = encAt(0, 10,    "U2", "LIFT-1");
    const cStair2 = encAt(12, 10,   "U2", "STAIRS");
    const cAiLab  = encAt(-16, -12, "U2", "AILAB-2");
    const cConf2  = encAt(18, -12,  "U2", "CONF-2B");

    const cCor0   = encAt(0, 0,  "U0", "CORR-0");
    const cCor1   = encAt(0, 0,  "U1", "CORR-1");
    const cCor1N  = encAt(0, 40, "U1", "CORR-1N");
    const cCor2   = encAt(0, 0,  "U2", "CORR-2");

    const spots = [
      { code: cEnt,    label: "Main Quad Entrance",          building: W1,   category: "entrance",          accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "Daily 07:00-22:00" },
      { code: cLib,    label: "Radcliffe Science Library",   building: W1,   category: "library",           accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "Mon-Fri 08:30-22:00, Sat-Sun 10:00-18:00" },
      { code: cCafe,   label: "Campus Coffee Bar",           building: W1,   category: "cafe",              accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "Mon-Fri 08:00-17:30" },
      { code: cWc0,    label: "Accessible Toilet (Ground)",  building: W1,   category: "accessible_toilet", accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "Daily 07:00-22:00" },
      { code: cAed0,   label: "Defibrillator AED (Lobby)",   building: W1,   category: "aed",               accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "24/7" },
      { code: cLift0,  label: "Atrium Lift (Ground)",        building: W1,   category: "lift",              accessTier: "public", accessibility: sfLift, zone: "Science Quad", zoneColor: "#14533C" },
      { code: cStair0, label: "Main Stairs (Ground)",        building: W1,   category: "stairs",            accessTier: "public", accessibility: stOnly },
      { code: cLec1,   label: "Lecture Theatre 101",         building: W1,   category: "lecture",           accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "Mon-Fri 08:00-20:00", roomCode: "LEC-101" },
      { code: cStudy1, label: "Quiet Study Hall 1",          building: W1,   category: "study",             accessTier: "public", accessibility: sfOk, zone: "Science Quad", zoneColor: "#14533C", openingHours: "Daily 08:00-22:00" },
      { code: cSky1,   label: "Engineering Skybridge (L1)",  building: BLDG, category: "skybridge",         accessTier: "public", accessibility: sfOk, zone: "Skybridge Link", zoneColor: "#0D9488" },
      { code: cRob1,   label: "Robotics & Autonomy Lab",     building: W2,   category: "lab",               accessTier: "public", accessibility: sfOk, zone: "Engineering Wing", zoneColor: "#1D4ED8", openingHours: "Mon-Fri 09:00-18:00", roomCode: "ROBOLAB" },
      { code: cSem1,   label: "Seminar Room 204",            building: W2,   category: "lecture",           accessTier: "public", accessibility: sfOk, zone: "Engineering Wing", zoneColor: "#1D4ED8", openingHours: "Mon-Fri 08:30-19:00", roomCode: "SEM-204" },
      { code: cLift1,  label: "Atrium Lift (Floor 1)",       building: W1,   category: "lift",              accessTier: "public", accessibility: sfLift, zone: "Science Quad", zoneColor: "#14533C" },
      { code: cAiLab,  label: "AI Research Lab (Floor 2)",   building: W1,   category: "lab",               accessTier: "public", accessibility: sfOk, zone: "AI Wing · L2", zoneColor: "#7C3AED", openingHours: "Mon-Fri 09:00-18:30", roomCode: "AILAB-2" },
      { code: cConf2,  label: "Faculty Seminar 2B",          building: W1,   category: "room",              accessTier: "public", accessibility: sfOk, zone: "AI Wing · L2", zoneColor: "#7C3AED", openingHours: "Mon-Fri 08:30-18:00", roomCode: "CONF-2B" },
      { code: cLift2,  label: "Atrium Lift (Floor 2)",       building: W1,   category: "lift",              accessTier: "public", accessibility: sfLift, zone: "AI Wing · L2", zoneColor: "#7C3AED" }
    ];

    const venueGraphs = [{
      id: "g_oxford_science_indoor",
      name: "Oxford Science Campus Graph",
      building: BLDG,
      lat: cLat,
      lon: cLon,
      accessTier: "public",
      nodes: [
        { id: "ent0",  code: cEnt,    kind: "entrance", label: "Main Quad Entrance",  accessTier: "public", accessibility: sfOk },
        { id: "cor0",  code: cCor0,   kind: "corridor", label: "Ground Atrium",       accessTier: "public", accessibility: sfOk },
        { id: "lib0",  code: cLib,    kind: "room",     label: "Science Library",     accessTier: "public", accessibility: sfOk },
        { id: "caf0",  code: cCafe,   kind: "room",     label: "Campus Coffee Bar",   accessTier: "public", accessibility: sfOk },
        { id: "wc0",   code: cWc0,    kind: "room",     label: "Accessible Toilet",   accessTier: "public", accessibility: sfOk },
        { id: "aed0",  code: cAed0,   kind: "room",     label: "Defibrillator AED",   accessTier: "public", accessibility: sfOk },
        { id: "l0",    code: cLift0,  kind: "lift",     label: "Atrium Lift (G)",     accessTier: "public", accessibility: sfLift },
        { id: "s0",    code: cStair0, kind: "stairs",   label: "Main Stairs (G)",     accessTier: "public", accessibility: stOnly },
        { id: "l1",    code: cLift1,  kind: "lift",     label: "Atrium Lift (L1)",    accessTier: "public", accessibility: sfLift },
        { id: "s1",    code: cStair1, kind: "stairs",   label: "Main Stairs (L1)",    accessTier: "public", accessibility: stOnly },
        { id: "cor1",  code: cCor1,   kind: "corridor", label: "Level 1 Gallery",     accessTier: "public", accessibility: sfOk },
        { id: "lec1",  code: cLec1,   kind: "room",     label: "Lecture Theatre 101", accessTier: "public", accessibility: sfOk },
        { id: "std1",  code: cStudy1, kind: "room",     label: "Quiet Study Hall 1",  accessTier: "public", accessibility: sfOk },
        { id: "sky1",  code: cSky1,   kind: "corridor", label: "Level 1 Skybridge",   accessTier: "public", accessibility: sfOk },
        { id: "cor1n", code: cCor1N,  kind: "corridor", label: "Engineering Hall L1", accessTier: "public", accessibility: sfOk },
        { id: "rob1",  code: cRob1,   kind: "room",     label: "Robotics Lab",        accessTier: "public", accessibility: sfOk },
        { id: "sem1",  code: cSem1,   kind: "room",     label: "Seminar Room 204",    accessTier: "public", accessibility: sfOk },
        { id: "l2",    code: cLift2,  kind: "lift",     label: "Atrium Lift (L2)",    accessTier: "public", accessibility: sfLift },
        { id: "s2",    code: cStair2, kind: "stairs",   label: "Main Stairs (L2)",    accessTier: "public", accessibility: stOnly },
        { id: "cor2",  code: cCor2,   kind: "corridor", label: "Level 2 Corridor",    accessTier: "public", accessibility: sfOk },
        { id: "ai2",   code: cAiLab,  kind: "room",     label: "AI Research Lab",     accessTier: "public", accessibility: sfOk },
        { id: "cnf2",  code: cConf2,  kind: "room",     label: "Faculty Seminar 2B",  accessTier: "public", accessibility: sfOk }
      ],
      edges: [
        { from: "ent0",  to: "cor0",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0",  to: "lib0",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0",  to: "caf0",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0",  to: "wc0",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0",  to: "aed0",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0",  to: "l0",    type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor0",  to: "s0",    type: "corridor", stepFree: false, kind: "corridor", accessTier: "public" },
        { from: "l0",    to: "l1",    type: "lift",     label: "Atrium Lift", stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "l1",    to: "l2",    type: "lift",     label: "Atrium Lift", stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "l0",    to: "l2",    type: "lift",     label: "Atrium Lift", stepFree: true,  kind: "passenger_lift", accessTier: "public" },
        { from: "s0",    to: "s1",    type: "stairs",   label: "Main Stairs", stepFree: false, kind: "stairs",         accessTier: "public" },
        { from: "s1",    to: "s2",    type: "stairs",   label: "Main Stairs", stepFree: false, kind: "stairs",         accessTier: "public" },
        { from: "l1",    to: "cor1",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "s1",    to: "cor1",  type: "corridor", stepFree: false, kind: "corridor", accessTier: "public" },
        { from: "cor1",  to: "lec1",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1",  to: "std1",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1",  to: "sky1",  type: "corridor", label: "Level 1 Skybridge", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "sky1",  to: "cor1n", type: "corridor", label: "Level 1 Skybridge", stepFree: true, kind: "corridor", accessTier: "public" },
        { from: "cor1n", to: "rob1",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor1n", to: "sem1",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "l2",    to: "cor2",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "s2",    to: "cor2",  type: "corridor", stepFree: false, kind: "corridor", accessTier: "public" },
        { from: "cor2",  to: "ai2",   type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" },
        { from: "cor2",  to: "cnf2",  type: "corridor", stepFree: true,  kind: "corridor", accessTier: "public" }
      ]
    }];

    const sh1 = box(-34, -20, 34, 20);
    const cr1 = box(-30, -4, 30, 4);
    const sh2 = box(-26, 36, 26, 58);
    const cr2 = box(-22, 38, 22, 43);
    const sk  = mkBridgePoly(pOxSkyA, pOxSkyB, 3.0);

    const indoorFloors = [
      {
        floor: "U2", label: "Floor 2 · AI & Research", shortLabel: "2", order: 2, building: BLDG,
        rooms: [
          { id: "ox2_sh",   name: W1,                  wing: W1, category: "shell",    accessTier: "public", height: 0.15, polygon: sh1 },
          { id: "ox2_cr",   name: "Level 2 Corridor",  wing: W1, category: "corridor", accessTier: "public", height: 0.25, polygon: cr1 },
          { id: "ox2_ai",   name: "AI Research Lab",   wing: W1, category: "lab",      accessTier: "public", code: cAiLab,  stepFree: true,  height: 3.2, polygon: box(-31, -18, -2, -5) },
          { id: "ox2_cnf",  name: "Faculty Seminar 2B",wing: W1, category: "room",     accessTier: "public", code: cConf2,  stepFree: true,  height: 3.1, polygon: box(2, -18, 31, -5) },
          { id: "ox2_lift", name: "Atrium Lift",       wing: W1, category: "lift",     accessTier: "public", code: cLift2,  stepFree: true,  height: 3.8, polygon: box(-5, 5, 5, 16) },
          { id: "ox2_str",  name: "Main Stairs",       wing: W1, category: "stairs",   accessTier: "public", code: cStair2, stepFree: false, height: 3.5, polygon: box(7, 5, 18, 16) }
        ]
      },
      {
        floor: "U1", label: "Floor 1 · Lectures & Robotics", shortLabel: "1", order: 1, building: BLDG,
        rooms: [
          { id: "ox1_sh1",  name: W1,                   wing: W1,   category: "shell",     accessTier: "public", height: 0.15, polygon: sh1 },
          { id: "ox1_sh2",  name: W2,                   wing: W2,   category: "shell",     accessTier: "public", height: 0.15, polygon: sh2 },
          { id: "ox1_cr1",  name: "Level 1 Gallery",    wing: W1,   category: "corridor",  accessTier: "public", height: 0.25, polygon: cr1 },
          { id: "ox1_cr2",  name: "Engineering Hall",   wing: W2,   category: "corridor",  accessTier: "public", height: 0.25, polygon: cr2 },
          { id: "ox1_sky",  name: "Level 1 Skybridge",  wing: BLDG, category: "skybridge", accessTier: "public", code: cSky1,   stepFree: true,  height: 0.45, polygon: sk },
          { id: "ox1_lec",  name: "Lecture Theatre 101",wing: W1,   category: "lecture",   accessTier: "public", code: cLec1,   stepFree: true,  height: 3.6, polygon: box(-31, -18, -2, -5) },
          { id: "ox1_std",  name: "Quiet Study Hall 1", wing: W1,   category: "study",     accessTier: "public", code: cStudy1, stepFree: true,  height: 3.1, polygon: box(2, -18, 31, -5) },
          { id: "ox1_lift", name: "Atrium Lift",        wing: W1,   category: "lift",      accessTier: "public", code: cLift1,  stepFree: true,  height: 3.8, polygon: box(-5, 5, 5, 16) },
          { id: "ox1_str",  name: "Main Stairs",        wing: W1,   category: "stairs",    accessTier: "public", code: cStair1, stepFree: false, height: 3.5, polygon: box(7, 5, 18, 16) },
          { id: "ox1_rob",  name: "Robotics Lab",       wing: W2,   category: "lab",       accessTier: "public", code: cRob1,   stepFree: true,  height: 3.4, polygon: box(-23, 44, 0, 56) },
          { id: "ox1_sem",  name: "Seminar Room 204",   wing: W2,   category: "lecture",   accessTier: "public", code: cSem1,   stepFree: true,  height: 3.2, polygon: box(2, 44, 23, 56) }
        ]
      },
      {
        floor: "U0", label: "Ground · Quad & Library", shortLabel: "G", order: 0, building: BLDG,
        rooms: [
          { id: "ox0_sh",   name: W1,                   wing: W1, category: "shell",             accessTier: "public", height: 0.15, polygon: sh1 },
          { id: "ox0_cr",   name: "Ground Atrium",      wing: W1, category: "corridor",          accessTier: "public", height: 0.25, polygon: cr1 },
          { id: "ox0_ent",  name: "Main Quad Entrance", wing: W1, category: "entrance",          accessTier: "public", code: cEnt,    stepFree: true,  height: 3.2, polygon: box(-31, -18, -16, -5) },
          { id: "ox0_aed",  name: "Defibrillator AED",  wing: W1, category: "aed",               accessTier: "public", code: cAed0,   stepFree: true,  height: 2.5, polygon: box(-14, -18, -1, -5) },
          { id: "ox0_lib",  name: "Radcliffe Science Library",  wing: W1, category: "library",           accessTier: "public", code: cLib,    stepFree: true,  height: 3.4, polygon: box(1, -18, 31, -5) },
          { id: "ox0_wc",   name: "Accessible Toilet (Ground)", wing: W1, category: "accessible_toilet", accessTier: "public", code: cWc0,    stepFree: true,  height: 2.7, polygon: box(-24, 5, -9, 17) },
          { id: "ox0_lift", name: "Atrium Lift",        wing: W1, category: "lift",              accessTier: "public", code: cLift0,  stepFree: true,  height: 3.8, polygon: box(-5, 5, 5, 16) },
          { id: "ox0_str",  name: "Main Stairs",        wing: W1, category: "stairs",            accessTier: "public", code: cStair0, stepFree: false, height: 3.5, polygon: box(7, 5, 18, 16) },
          { id: "ox0_cafe", name: "Campus Coffee Bar",  wing: W1, category: "cafe",              accessTier: "public", code: cCafe,   stepFree: true,  height: 2.8, polygon: box(20, 5, 31, 18) }
        ]
      }
    ];

    return buildAreaPack({
      id: "oxford-science-campus-indoor",
      name: "Oxford Science Campus",
      sector: "university",
      defaultBuilding: BLDG,
      accessTier: tier,
      geoRev: 2,
      issuer: "demo-campus.ox.ac.uk",
      spots,
      venueGraphs,
      indoorFloors
    }, CP);
  }

  // Third Built-in Case-Study Pack: Bluewater Shopping Centre — Kent, UK (DA9 9ST)
  // Real triangular 3-mall architecture (Guildhall, Rose Gallery, Thames Walk + The Plaza, Wintergarden, The Village),
  // 2 full levels (Lower Mall U0 & Upper Mall U1), verified from official Landsec centre maps + OpenStreetMap geometry.
  function buildMallIndoorDemoPack(CP, opts) {
    const o = opts || {};
    const tier = normalizeAccessTier(o.accessTier || "public");
    const BLDG = "Bluewater Shopping Centre";
    const W_GH = "Guildhall";
    const W_RG = "Rose Gallery";
    const W_TW = "Thames Walk";
    const W_PL = "The Plaza & Dining";

    const mLat = 111320;
    const mLon = 111320 * Math.cos(51.4388 * Math.PI / 180);

    // Helper: create a crisp oriented rectangle centered at (lat, lon) with width wM, depth dM, rotated by deg
    const rectAt = (lat, lon, wM, dM, deg) => {
      const r = (deg || 0) * Math.PI / 180;
      const c = Math.cos(r), s = Math.sin(r);
      const hw = wM * 0.5, hd = dM * 0.5;
      const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [-hw, -hd]];
      return corners.map(([x, y]) => [
        Number((lon + (x * c - y * s) / mLon).toFixed(6)),
        Number((lat + (x * s + y * c) / mLat).toFixed(6))
      ]);
    };

    // Helper: buffer a polyline corridor spine into a smooth closed polygon of half-width halfWM
    const bufferLine = (pts, halfWM) => {
      const left = [], right = [];
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pts.length - 1, i + 1)];
        const dx = (next[0] - prev[0]) * mLon;
        const dy = (next[1] - prev[1]) * mLat;
        const len = Math.max(0.1, Math.hypot(dx, dy));
        const nx = (-dy / len) * halfWM / mLon;
        const ny = (dx / len) * halfWM / mLat;
        left.push([Number((pts[i][0] + nx).toFixed(6)), Number((pts[i][1] + ny).toFixed(6))]);
        right.push([Number((pts[i][0] - nx).toFixed(6)), Number((pts[i][1] - ny).toFixed(6))]);
      }
      const poly = left.concat(right.reverse());
      poly.push(poly[0]);
      return poly;
    };

    const encLL = (lat, lon, floor, spot) => CP.encode(lat, lon, { floor, spot }).code;

    // Exact simplified OSM outer building shell of Bluewater Shopping Centre (REL 1877780 / way 4906748)
    const BLUEWATER_SHELL = [
      [0.27516,51.43805],[0.274504,51.437779],[0.273265,51.437928],[0.273217,51.437782],[0.272344,51.437742],
      [0.272261,51.437515],[0.271301,51.437464],[0.271062,51.43737],[0.271181,51.437291],[0.271317,51.436507],
      [0.270749,51.436464],[0.270601,51.437209],[0.270388,51.437062],[0.270629,51.436964],[0.270624,51.436807],
      [0.270259,51.436783],[0.270613,51.436627],[0.270491,51.436492],[0.270234,51.436524],[0.2696,51.436654],
      [0.27001,51.437297],[0.27032,51.437454],[0.269158,51.437886],[0.269059,51.438004],[0.26918,51.438131],
      [0.269045,51.438042],[0.267887,51.438442],[0.26806,51.438628],[0.268479,51.43844],[0.268514,51.438584],
      [0.267267,51.438748],[0.267375,51.439081],[0.267293,51.439237],[0.267608,51.439367],[0.268713,51.43916],
      [0.268915,51.439299],[0.268479,51.439686],[0.268617,51.439776],[0.26904,51.439709],[0.269095,51.43988],
      [0.268697,51.439979],[0.268842,51.440149],[0.269162,51.440058],[0.269407,51.440157],[0.269956,51.439716],
      [0.270278,51.43985],[0.270206,51.439936],[0.270302,51.440052],[0.270573,51.439972],[0.27091,51.440108],
      [0.270816,51.44017],[0.271119,51.441021],[0.272023,51.44093],[0.272355,51.440868],[0.272131,51.440166],
      [0.272019,51.440182],[0.271907,51.439989],[0.272492,51.439761],[0.272506,51.439638],[0.272917,51.439694],
      [0.273108,51.439475],[0.27385,51.439698],[0.273937,51.439553],[0.273651,51.439374],[0.273865,51.439021],
      [0.274206,51.438861],[0.273682,51.438879],[0.273403,51.438776],[0.273482,51.438628],[0.273863,51.438592],
      [0.274408,51.438766],[0.27516,51.43805]
    ];

    // Exact OSM anchor building polygons (John Lewis North, M&S East, House of Fraser West)
    const POLY_JOHN_LEWIS = [[0.271119,51.441021],[0.270816,51.44017],[0.271954,51.440026],[0.272019,51.440182],[0.272131,51.440166],[0.272355,51.440868],[0.271119,51.441021]];
    const POLY_MS         = [[0.273265,51.437928],[0.273482,51.438628],[0.273863,51.438592],[0.274259,51.438796],[0.274408,51.438766],[0.27516,51.43805],[0.274504,51.437779],[0.273265,51.437928]];
    const POLY_WEST_ANCH  = [[0.268713,51.43916],[0.268514,51.438584],[0.267267,51.438748],[0.267375,51.439081],[0.267293,51.439237],[0.26748,51.439365],[0.268713,51.43916]];

    // Exact OSM pedestrian mall corridor spines (Guildhall, Rose Gallery, Thames Walk, The Plaza)
    const CORR_GUILDHALL = bufferLine([[0.27135,51.43988],[0.270733,51.439615],[0.269936,51.43928],[0.269047,51.43894]], 7.5);
    const CORR_ROSEGALL  = bufferLine([[0.27150,51.43986],[0.27190,51.43952],[0.272564,51.438865],[0.27298,51.43842]], 7.5);
    const CORR_THAMES    = bufferLine([[0.26901,51.43884],[0.269508,51.43844],[0.270034,51.438253],[0.270779,51.438091],[0.271869,51.438059],[0.27248,51.438133],[0.27296,51.43828]], 7.5);
    const CORR_PLAZA     = bufferLine([[0.270779,51.438091],[0.270763,51.437604],[0.270813,51.43705]], 7.0);

    const sfOk   = { stepFree: true,  kind: "level_door",     publicAccess: true, autoDoor: true,  status: "operational" };
    const sfLift = { stepFree: true,  kind: "passenger_lift", publicAccess: true, autoDoor: true,  status: "operational" };
    const stEsc  = { stepFree: false, kind: "escalator",      publicAccess: true, autoDoor: false, status: "operational" };

    // Backbone corridor & vertical node coordinates (exact real OSM junctions & lifts)
    const P = {
      // Junctions (identical XY on U0 & U1)
      northCourt: [51.43988, 0.27142],
      ghNorth:    [51.439615, 0.270733],
      ghMid:      [51.43934, 0.27008],
      villageJct: [51.43992, 0.26888],
      ghSouth:    [51.43912, 0.26956],
      westCourt:  [51.43888, 0.26902],
      twWest:     [51.43825, 0.27003],
      plazaJct:   [51.43809, 0.27078],
      twEast:     [51.43808, 0.27202],
      eastCourt:  [51.43836, 0.27298],
      rgNorth:    [51.43952, 0.27190],
      wgJct:      [51.43940, 0.27360],
      rgMid:      [51.43912, 0.27232],
      plazaMid:   [51.43764, 0.27077],
      plazaSouth: [51.43696, 0.27082],
      // 4 real OSM step-free lifts (level 0;1)
      liftNorth:  [51.440049, 0.271332],
      liftGh:     [51.439479, 0.269748],
      liftRg:     [51.438963, 0.272816],
      liftEast:   [51.438454, 0.273257],
      // Central Escalators / Stairs (non-step-free)
      escPlaza:   [51.43818, 0.27125],
      escNorth:   [51.43972, 0.27138]
    };

    // Lower Mall (U0) real stores, dining, entrances, lifts, toilets, cinema
    const L_SPOTS = [
      { id: "bw_l_ent_tw",  code: encLL(51.43734, 0.27079, "U0", "ENT-TW"),   label: "Thames Walk Main Entrance",  wing: W_TW, cat: "entrance",          jct: "plazaMid",   lat: 51.43734, lon: 0.27079, w: 20, d: 12, deg: 0,   h: 3.4, acc: sfOk },
      { id: "bw_l_pay_tw",  code: encLL(51.43742, 0.27095, "U0", "PAY-TW"),   label: "Parking Pay Station (Thames)", wing: W_TW, cat: "service",         jct: "plazaMid",   lat: 51.43742, lon: 0.27095, w: 10, d: 8,  deg: 0,   h: 2.6, acc: sfOk },
      { id: "bw_l_ent_wg",  code: encLL(51.43922, 0.27386, "U0", "ENT-WG"),   label: "Wintergarden East Entrance", wing: W_RG, cat: "entrance",          jct: "wgJct",      lat: 51.43922, lon: 0.27386, w: 22, d: 14, deg: 40,  h: 3.4, acc: sfOk },
      { id: "bw_l_ent_vl",  code: encLL(51.43988, 0.26878, "U0", "ENT-VIL"),  label: "The Village & Bus Entrance", wing: W_GH, cat: "entrance",          jct: "villageJct",      lat: 51.43988, lon: 0.26878, w: 20, d: 14, deg: -32, h: 3.4, acc: sfOk },
      { id: "bw_l_jl",      code: encLL(51.44054, 0.27164, "U0", "JL-LWR"),   label: "John Lewis & Waitrose (L)",  wing: W_GH, cat: "anchor",            jct: "northCourt", lat: 51.44054, lon: 0.27164, poly: POLY_JOHN_LEWIS, h: 4.8, acc: sfOk },
      { id: "bw_l_ms",      code: encLL(51.43837, 0.27422, "U0", "MS-LWR"),   label: "Marks & Spencer (Lower)",    wing: W_RG, cat: "anchor",            jct: "eastCourt",  lat: 51.43837, lon: 0.27422, poly: POLY_MS,         h: 4.8, acc: sfOk },
      { id: "bw_l_hof",     code: encLL(51.43898, 0.26795, "U0", "HOF-LWR"),  label: "House of Fraser (Lower)",    wing: W_GH, cat: "anchor",            jct: "westCourt",  lat: 51.43898, lon: 0.26795, poly: POLY_WEST_ANCH,  h: 4.8, acc: sfOk },
      { id: "bw_l_zara",    code: encLL(51.43951, 0.27081, "U0", "ZARA-L"),   label: "Zara (Lower Guildhall)",     wing: W_GH, cat: "shop",              jct: "ghNorth",      lat: 51.43951, lon: 0.27081, w: 34, d: 24, deg: -32, h: 3.8, acc: sfOk },
      { id: "bw_l_reiss",   code: encLL(51.43979, 0.27075, "U0", "REISS"),    label: "Reiss",                      wing: W_GH, cat: "shop",              jct: "ghNorth", lat: 51.43979, lon: 0.27075, w: 20, d: 14, deg: -32, h: 3.4, acc: sfOk },
      { id: "bw_l_massimo", code: encLL(51.43914, 0.26984, "U0", "MASSIMO"),  label: "Massimo Dutti",              wing: W_GH, cat: "shop",              jct: "ghMid",      lat: 51.43914, lon: 0.26984, w: 24, d: 16, deg: -32, h: 3.5, acc: sfOk },
      { id: "bw_l_spacenk", code: encLL(51.43900, 0.26947, "U0", "SPACENK"),  label: "Space NK & Rituals",         wing: W_GH, cat: "shop",              jct: "ghMid",      lat: 51.43900, lon: 0.26947, w: 20, d: 14, deg: -32, h: 3.4, acc: sfOk },
      { id: "bw_l_zizzi",   code: encLL(51.43997, 0.26899, "U0", "ZIZZI"),    label: "Zizzi (The Village)",        wing: W_GH, cat: "dining",            jct: "villageJct",      lat: 51.43997, lon: 0.26899, w: 28, d: 18, deg: -10, h: 3.5, acc: sfOk },
      { id: "bw_l_uniqlo",  code: encLL(51.43890, 0.27234, "U0", "UNIQLO"),   label: "Uniqlo",                     wing: W_RG, cat: "shop",              jct: "rgMid",      lat: 51.43890, lon: 0.27234, w: 30, d: 20, deg: 42,  h: 3.8, acc: sfOk },
      { id: "bw_l_sephora", code: encLL(51.43940, 0.27220, "U0", "SEPHORA"),  label: "Sephora",                    wing: W_RG, cat: "shop",              jct: "rgNorth",      lat: 51.43940, lon: 0.27220, w: 26, d: 18, deg: 42,  h: 3.6, acc: sfOk },
      { id: "bw_l_bershka", code: encLL(51.43920, 0.27203, "U0", "BERSHKA"),  label: "Bershka & Pull&Bear",        wing: W_RG, cat: "shop",              jct: "rgNorth",      lat: 51.43920, lon: 0.27203, w: 26, d: 16, deg: 42,  h: 3.6, acc: sfOk },
      { id: "bw_l_pret",    code: encLL(51.43963, 0.27198, "U0", "PRET"),     label: "Pret A Manger",              wing: W_RG, cat: "cafe",              jct: "rgNorth", lat: 51.43963, lon: 0.27198, w: 18, d: 14, deg: 42,  h: 3.2, acc: sfOk },
      { id: "bw_l_mcd",     code: encLL(51.43954, 0.27356, "U0", "WGFDCRT"),  label: "Wintergarden Food Court",    wing: W_RG, cat: "dining",            jct: "wgJct",      lat: 51.43954, lon: 0.27356, w: 38, d: 24, deg: 32,  h: 3.6, acc: sfOk },
      { id: "bw_l_jd",      code: encLL(51.43847, 0.26985, "U0", "JDSPORT"),  label: "JD Sports Flagship",         wing: W_TW, cat: "shop",              jct: "twWest",     lat: 51.43847, lon: 0.26985, w: 34, d: 22, deg: -16, h: 3.8, acc: sfOk },
      { id: "bw_l_hm",      code: encLL(51.43828, 0.27096, "U0", "HM-LWR"),   label: "H&M (Lower Thames Walk)",    wing: W_TW, cat: "shop",              jct: "plazaJct",   lat: 51.43828, lon: 0.27096, w: 34, d: 22, deg: -4,  h: 3.8, acc: sfOk },
      { id: "bw_l_next",    code: encLL(51.43792, 0.26978, "U0", "NEXT-L"),   label: "Next (Lower)",               wing: W_TW, cat: "shop",              jct: "twWest",     lat: 51.43792, lon: 0.26978, w: 38, d: 28, deg: -18, h: 4.0, acc: sfOk },
      { id: "bw_l_boots",   code: encLL(51.43791, 0.27170, "U0", "BOOTS-L"),  label: "Boots Pharmacy (Lower)",     wing: W_TW, cat: "pharmacy",          jct: "twEast",     lat: 51.43791, lon: 0.27170, w: 34, d: 24, deg: 6,   h: 3.8, acc: sfOk },
      { id: "bw_l_vsec",    code: encLL(51.43822, 0.27204, "U0", "VSECRET"),  label: "Victoria's Secret",          wing: W_TW, cat: "shop",              jct: "twEast",     lat: 51.43822, lon: 0.27204, w: 22, d: 18, deg: 8,   h: 3.6, acc: sfOk },
      { id: "bw_l_lush",    code: encLL(51.43797, 0.27112, "U0", "LUSH"),     label: "Lush & Superdrug",           wing: W_TW, cat: "shop",              jct: "plazaJct",   lat: 51.43797, lon: 0.27112, w: 20, d: 14, deg: 0,   h: 3.4, acc: sfOk },
      { id: "bw_l_fl",      code: encLL(51.43823, 0.27245, "U0", "FTLCKR"),   label: "Foot Locker",                wing: W_TW, cat: "shop",              jct: "twEast",     lat: 51.43823, lon: 0.27245, w: 20, d: 16, deg: 10,  h: 3.5, acc: sfOk },
      { id: "bw_l_nandos",  code: encLL(51.43776, 0.27058, "U0", "NANDOS"),   label: "Nando's & ASK Italian",      wing: W_PL, cat: "dining",            jct: "plazaMid",   lat: 51.43776, lon: 0.27058, w: 22, d: 18, deg: 0,   h: 3.5, acc: sfOk },
      { id: "bw_l_fiveg",   code: encLL(51.43753, 0.27095, "U0", "FIVEGUY"),  label: "Five Guys & Bella Italia",   wing: W_PL, cat: "dining",            jct: "plazaMid",   lat: 51.43753, lon: 0.27095, w: 22, d: 18, deg: 0,   h: 3.5, acc: sfOk },
      { id: "bw_l_cinema",  code: encLL(51.43678, 0.27076, "U0", "CINEMA"),   label: "Showcase Cinema de Lux",     wing: W_PL, cat: "cinema",            jct: "plazaSouth", lat: 51.43678, lon: 0.27076, w: 54, d: 34, deg: -6,  h: 4.5, acc: sfOk },
      { id: "bw_l_aed",     code: encLL(51.43812, 0.27045, "U0", "AED-PLZ"),  label: "Guest Services & AED",       wing: W_TW, cat: "aed",               jct: "plazaJct",   lat: 51.43812, lon: 0.27045, w: 12, d: 10, deg: 0,   h: 2.8, acc: sfOk },
      { id: "bw_l_wc_gh",   code: encLL(51.43957, 0.26960, "U0", "WC-GH-L"),  label: "Accessible Toilets (Guildhall)", wing: W_GH, cat: "accessible_toilet", jct: "ghMid",  lat: 51.43957, lon: 0.26960, w: 14, d: 12, deg: -32, h: 3.0, acc: sfOk },
      { id: "bw_l_wc_pl",   code: encLL(51.43780, 0.27219, "U0", "WC-TW-L"),  label: "Accessible Toilets (Thames)",    wing: W_TW, cat: "accessible_toilet", jct: "twEast", lat: 51.43780, lon: 0.27219, w: 14, d: 12, deg: 8,   h: 3.0, acc: sfOk },
      // Lifts & Escalators on U0
      { id: "bw_l_lnorth",  code: encLL(P.liftNorth[0], P.liftNorth[1], "U0", "LIFT-N"),  label: "North Atrium Lift (Lower)",  wing: W_GH, cat: "lift",   jct: "northCourt", lat: P.liftNorth[0], lon: P.liftNorth[1], w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_l_lgh",     code: encLL(P.liftGh[0],    P.liftGh[1],    "U0", "LIFT-GH"), label: "Guildhall West Lift (Lower)",wing: W_GH, cat: "lift",   jct: "ghMid",      lat: P.liftGh[0],    lon: P.liftGh[1],    w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_l_lrg",     code: encLL(P.liftRg[0],    P.liftRg[1],    "U0", "LIFT-RG"), label: "Rose Gallery Lift (Lower)",  wing: W_RG, cat: "lift",   jct: "rgMid",      lat: P.liftRg[0],    lon: P.liftRg[1],    w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_l_least",   code: encLL(P.liftEast[0],  P.liftEast[1],  "U0", "LIFT-MS"), label: "M&S East Lift (Lower)",      wing: W_RG, cat: "lift",   jct: "eastCourt",  lat: P.liftEast[0],  lon: P.liftEast[1],  w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_l_lplaza",  code: encLL(P.escPlaza[0],  P.escPlaza[1] + 0.00007, "U0", "LIFT-PLZ"), label: "Thames Walk Plaza Lift (Lower)", wing: W_TW, cat: "lift", jct: "plazaJct", lat: P.escPlaza[0], lon: P.escPlaza[1] + 0.00007, w: 11, d: 11, deg: 0, h: 4.2, acc: sfLift },
      { id: "bw_l_lcinema", code: encLL(51.43694, 0.27082, "U0", "LIFT-CIN"), label: "Cinema Foyer Lift (Lower)", wing: W_PL, cat: "lift", jct: "plazaSouth", lat: 51.43694, lon: 0.27082, w: 11, d: 11, deg: 0, h: 4.2, acc: sfLift },
      { id: "bw_l_esc_pl",  code: encLL(P.escPlaza[0],  P.escPlaza[1],  "U0", "ESC-PLZ"), label: "Plaza Escalators (Lower)",   wing: W_TW, cat: "escalator", jct: "plazaJct",   lat: P.escPlaza[0],  lon: P.escPlaza[1],  w: 14, d: 10, deg: 0,  h: 3.5, acc: stEsc }
    ];

    // Upper Mall (U1) real stores, Apple, Primark, LEGO, dining, lifts, toilets
    const U_SPOTS = [
      { id: "bw_u_jl",      code: encLL(51.44054, 0.27164, "U1", "JL-UPR"),   label: "John Lewis (Upper Mall)",    wing: W_GH, cat: "anchor",            jct: "northCourt", lat: 51.44054, lon: 0.27164, poly: POLY_JOHN_LEWIS, h: 4.8, acc: sfOk },
      { id: "bw_u_ms",      code: encLL(51.43837, 0.27422, "U1", "MS-UPR"),   label: "Marks & Spencer + Café (U)", wing: W_RG, cat: "anchor",            jct: "eastCourt",  lat: 51.43837, lon: 0.27422, poly: POLY_MS,         h: 4.8, acc: sfOk },
      { id: "bw_u_hof",     code: encLL(51.43898, 0.26795, "U1", "HOF-UPR"),  label: "House of Fraser (Upper)",    wing: W_GH, cat: "anchor",            jct: "westCourt",  lat: 51.43898, lon: 0.26795, poly: POLY_WEST_ANCH,  h: 4.8, acc: sfOk },
      { id: "bw_u_primark", code: encLL(51.43838, 0.26882, "U1", "PRIMARK"),  label: "Primark Flagship (Upper)",   wing: W_TW, cat: "anchor",            jct: "westCourt",  lat: 51.43838, lon: 0.26882, w: 46, d: 30, deg: -24, h: 4.4, acc: sfOk },
      { id: "bw_u_apple",   code: encLL(51.43898, 0.26968, "U1", "APPLE"),    label: "Apple Store",                wing: W_GH, cat: "shop",              jct: "ghSouth",    lat: 51.43898, lon: 0.26968, w: 26, d: 18, deg: -32, h: 3.9, acc: sfOk },
      { id: "bw_u_zara",    code: encLL(51.43951, 0.27081, "U1", "ZARA-U"),   label: "Zara (Upper Guildhall)",     wing: W_GH, cat: "shop",              jct: "ghNorth",      lat: 51.43951, lon: 0.27081, w: 34, d: 24, deg: -32, h: 3.8, acc: sfOk },
      { id: "bw_u_waterst", code: encLL(51.43960, 0.26971, "U1", "WTRSTN"),   label: "Waterstones & Dyson",        wing: W_GH, cat: "shop",              jct: "ghMid",      lat: 51.43960, lon: 0.26971, w: 26, d: 16, deg: -32, h: 3.6, acc: sfOk },
      { id: "bw_u_hollist", code: encLL(51.43916, 0.27011, "U1", "HOLLIST"),  label: "Hollister & Mango",          wing: W_GH, cat: "shop",              jct: "ghMid",      lat: 51.43916, lon: 0.27011, w: 24, d: 16, deg: -32, h: 3.6, acc: sfOk },
      { id: "bw_u_sbux_gh", code: encLL(51.43922, 0.27026, "U1", "SBUX-GH"),  label: "Starbucks (Upper Guildhall)",wing: W_GH, cat: "cafe",              jct: "ghMid",      lat: 51.43922, lon: 0.27026, w: 16, d: 12, deg: -32, h: 3.2, acc: sfOk },
      { id: "bw_u_flan",    code: encLL(51.43944, 0.27164, "U1", "FLANNEL"),  label: "Flannels & River Island",    wing: W_RG, cat: "shop",              jct: "rgNorth", lat: 51.43944, lon: 0.27164, w: 32, d: 20, deg: 42,  h: 3.8, acc: sfOk },
      { id: "bw_u_fatface", code: encLL(51.43916, 0.27194, "U1", "FATFACE"),  label: "Fat Face & The Entertainer", wing: W_RG, cat: "shop",              jct: "rgMid",      lat: 51.43916, lon: 0.27194, w: 26, d: 18, deg: 42,  h: 3.6, acc: sfOk },
      { id: "bw_u_hmv",     code: encLL(51.43894, 0.27216, "U1", "HMV-UPR"),  label: "HMV & Snow+Rock",            wing: W_RG, cat: "shop",              jct: "rgMid",      lat: 51.43894, lon: 0.27216, w: 26, d: 16, deg: 42,  h: 3.6, acc: sfOk },
      { id: "bw_u_sbux_rg", code: encLL(51.43951, 0.27226, "U1", "SBUX-RG"),  label: "Starbucks (Rose Gallery)",   wing: W_RG, cat: "cafe",              jct: "rgMid",      lat: 51.43951, lon: 0.27226, w: 16, d: 12, deg: 42,  h: 3.2, acc: sfOk },
      { id: "bw_u_newlook", code: encLL(51.43862, 0.26978, "U1", "NEWLOOK"),  label: "New Look",                   wing: W_TW, cat: "shop",              jct: "ghSouth",     lat: 51.43862, lon: 0.26978, w: 28, d: 18, deg: -16, h: 3.6, acc: sfOk },
      { id: "bw_u_hm",      code: encLL(51.43828, 0.27096, "U1", "HM-UPR"),   label: "H&M (Upper Thames Walk)",    wing: W_TW, cat: "shop",              jct: "plazaJct",   lat: 51.43828, lon: 0.27096, w: 34, d: 22, deg: -4,  h: 3.8, acc: sfOk },
      { id: "bw_u_next",    code: encLL(51.43792, 0.26978, "U1", "NEXT-U"),   label: "Next (Upper)",               wing: W_TW, cat: "shop",              jct: "twWest",     lat: 51.43792, lon: 0.26978, w: 38, d: 28, deg: -18, h: 4.0, acc: sfOk },
      { id: "bw_u_lego",    code: encLL(51.43829, 0.27161, "U1", "LEGO"),     label: "The LEGO Store",             wing: W_TW, cat: "shop",              jct: "twEast",     lat: 51.43829, lon: 0.27161, w: 22, d: 16, deg: 4,   h: 3.8, acc: sfOk },
      { id: "bw_u_boots",   code: encLL(51.43791, 0.27170, "U1", "BOOTS-U"),  label: "Boots (Upper)",              wing: W_TW, cat: "pharmacy",          jct: "twEast",     lat: 51.43791, lon: 0.27170, w: 34, d: 24, deg: 6,   h: 3.8, acc: sfOk },
      { id: "bw_u_superdr", code: encLL(51.43806, 0.27301, "U1", "SUPRDRY"),  label: "Superdry & Costa Coffee",    wing: W_TW, cat: "shop",              jct: "eastCourt",  lat: 51.43806, lon: 0.27301, w: 24, d: 18, deg: 12,  h: 3.6, acc: sfOk },
      { id: "bw_u_waga",    code: encLL(51.43778, 0.27051, "U1", "WAGAMMA"),  label: "Wagamama (Upper Plaza)",     wing: W_PL, cat: "dining",            jct: "plazaMid",   lat: 51.43778, lon: 0.27051, w: 24, d: 18, deg: 0,   h: 3.5, acc: sfOk },
      { id: "bw_u_tgi",     code: encLL(51.43767, 0.27097, "U1", "TGIFRID"),  label: "TGI Fridays & PizzaExpress", wing: W_PL, cat: "dining",            jct: "plazaMid",   lat: 51.43767, lon: 0.27097, w: 24, d: 18, deg: 0,   h: 3.5, acc: sfOk },
      { id: "bw_u_cinema",  code: encLL(51.43678, 0.27076, "U1", "CINEM-U"),  label: "Showcase Cinema Mezzanine",  wing: W_PL, cat: "cinema",            jct: "plazaSouth", lat: 51.43678, lon: 0.27076, w: 54, d: 34, deg: -6,  h: 4.5, acc: sfOk },
      { id: "bw_u_wc_tw",   code: encLL(51.43813, 0.26962, "U1", "WC-TW-U"),  label: "Accessible Toilets (Upper W)",wing: W_TW, cat: "accessible_toilet",jct: "twWest",     lat: 51.43813, lon: 0.26962, w: 14, d: 12, deg: -16, h: 3.0, acc: sfOk },
      { id: "bw_u_wc_rg",   code: encLL(51.43971, 0.27227, "U1", "WC-RG-U"),  label: "Accessible Toilets (Upper E)",wing: W_RG, cat: "accessible_toilet",jct: "rgMid",      lat: 51.43971, lon: 0.27227, w: 14, d: 12, deg: 42,  h: 3.0, acc: sfOk },
      // Lifts & Escalators on U1
      { id: "bw_u_lnorth",  code: encLL(P.liftNorth[0], P.liftNorth[1], "U1", "LIFT-N"),  label: "North Atrium Lift (Upper)",  wing: W_GH, cat: "lift",   jct: "northCourt", lat: P.liftNorth[0], lon: P.liftNorth[1], w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_u_lgh",     code: encLL(P.liftGh[0],    P.liftGh[1],    "U1", "LIFT-GH"), label: "Guildhall West Lift (Upper)",wing: W_GH, cat: "lift",   jct: "ghMid",      lat: P.liftGh[0],    lon: P.liftGh[1],    w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_u_lrg",     code: encLL(P.liftRg[0],    P.liftRg[1],    "U1", "LIFT-RG"), label: "Rose Gallery Lift (Upper)",  wing: W_RG, cat: "lift",   jct: "rgMid",      lat: P.liftRg[0],    lon: P.liftRg[1],    w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_u_least",   code: encLL(P.liftEast[0],  P.liftEast[1],  "U1", "LIFT-MS"), label: "M&S East Lift (Upper)",      wing: W_RG, cat: "lift",   jct: "eastCourt",  lat: P.liftEast[0],  lon: P.liftEast[1],  w: 11, d: 11, deg: 0,  h: 4.2, acc: sfLift },
      { id: "bw_u_lplaza",  code: encLL(P.escPlaza[0],  P.escPlaza[1] + 0.00007, "U1", "LIFT-PLZ"), label: "Thames Walk Plaza Lift (Upper)", wing: W_TW, cat: "lift", jct: "plazaJct", lat: P.escPlaza[0], lon: P.escPlaza[1] + 0.00007, w: 11, d: 11, deg: 0, h: 4.2, acc: sfLift },
      { id: "bw_u_lcinema", code: encLL(51.43694, 0.27082, "U1", "LIFT-CIN"), label: "Cinema Foyer Lift (Upper)", wing: W_PL, cat: "lift", jct: "plazaSouth", lat: 51.43694, lon: 0.27082, w: 11, d: 11, deg: 0, h: 4.2, acc: sfLift },
      { id: "bw_u_esc_pl",  code: encLL(P.escPlaza[0],  P.escPlaza[1],  "U1", "ESC-PLZ"), label: "Plaza Escalators (Upper)",   wing: W_TW, cat: "escalator", jct: "plazaJct",   lat: P.escPlaza[0],  lon: P.escPlaza[1],  w: 14, d: 10, deg: 0,  h: 3.5, acc: stEsc }
    ];

    const BW_ZONE_COLORS = {
      [W_GH]: "#1D4ED8",
      [W_RG]: "#BE185D",
      [W_TW]: "#0F766E",
      [W_PL]: "#7C3AED"
    };
    const bwHoursForCat = (cat) => {
      if (cat === "cinema") return "Daily 10:00-23:30";
      if (cat === "dining") return "Daily 10:00-22:30";
      if (cat === "cafe") return "Mon-Sat 08:30-20:30, Sun 10:00-17:30";
      if (cat === "pharmacy") return "Mon-Sat 09:00-20:00, Sun 11:00-17:00";
      if (cat === "shop" || cat === "anchor") return "Mon-Sat 09:00-21:00, Sun 11:00-17:00";
      if (cat === "service" || cat === "entrance" || cat === "accessible_toilet" || cat === "toilet" || cat === "aed") return "Daily 08:00-23:30";
      return undefined;
    };
    const spots = L_SPOTS.concat(U_SPOTS).map(s => ({
      code: s.code,
      label: s.label,
      building: BLDG,
      category: s.cat,
      accessTier: "public",
      accessibility: s.acc,
      zone: s.wing,
      zoneColor: BW_ZONE_COLORS[s.wing] || "#14533C",
      openingHours: bwHoursForCat(s.cat)
    }));

    // Build complete walkable 2-floor triangular mall ring + Plaza routing graph
    const gNodes = [];
    const gEdges = [];
    const JCT_KEYS = ["northCourt", "ghNorth", "ghMid", "villageJct", "ghSouth", "westCourt", "twWest", "plazaJct", "twEast", "eastCourt", "rgNorth", "rgMid", "wgJct", "plazaMid", "plazaSouth"];
    const JCT_LABELS = {
      northCourt: "John Lewis Court", ghNorth: "Guildhall North Mall", ghMid: "Guildhall Mall", villageJct: "The Village Walkway", ghSouth: "Guildhall West Mall", westCourt: "House of Fraser Court",
      twWest: "Thames Walk West", plazaJct: "Thames Walk & Plaza", twEast: "Thames Walk East",
      eastCourt: "M&S East Court", rgNorth: "Rose Gallery North", rgMid: "Rose Gallery Mall", wgJct: "Wintergarden Walkway", plazaMid: "The Plaza Dining", plazaSouth: "Showcase Cinema Concourse"
    };
    const RING_EDGES = [
      ["northCourt", "ghNorth"], ["ghNorth", "ghMid"], ["ghMid", "villageJct"], ["ghMid", "ghSouth"], ["ghSouth", "westCourt"], ["westCourt", "twWest"], ["ghSouth", "twWest"],
      ["twWest", "plazaJct"], ["plazaJct", "twEast"], ["twEast", "eastCourt"],
      ["eastCourt", "rgMid"], ["rgMid", "wgJct"], ["rgMid", "rgNorth"], ["rgNorth", "northCourt"],
      ["plazaJct", "plazaMid"], ["plazaMid", "plazaSouth"]
    ];

    [["U0", "l", L_SPOTS], ["U1", "u", U_SPOTS]].forEach(([fl, pfx, list]) => {
      JCT_KEYS.forEach(k => {
        const [lat, lon] = P[k];
        gNodes.push({
          id: pfx + "_" + k,
          code: encLL(lat, lon, fl, "J-" + k.slice(0, 5).toUpperCase()),
          kind: "corridor",
          label: JCT_LABELS[k] + (fl === "U0" ? " (Lower)" : " (Upper)"),
          accessTier: "public",
          accessibility: sfOk
        });
      });
      RING_EDGES.forEach(([a, b]) => {
        gEdges.push({ from: pfx + "_" + a, to: pfx + "_" + b, type: "corridor", stepFree: true, kind: "corridor", accessTier: "public" });
      });
      list.forEach(s => {
        const nk = s.cat === "lift" ? "lift" : (s.cat === "escalator" ? "escalator" : (s.cat === "stairs" ? "stairs" : (s.cat === "entrance" ? "entrance" : "room")));
        gNodes.push({ id: s.id, code: s.code, kind: nk, label: s.label, accessTier: "public", accessibility: s.acc });
        gEdges.push({
          from: pfx + "_" + s.jct,
          to: s.id,
          type: "corridor",
          stepFree: s.acc ? s.acc.stepFree !== false : true,
          kind: "corridor",
          accessTier: "public"
        });
      });
    });

    // Vertical connections between Lower Mall (U0) and Upper Mall (U1)
    [
      ["bw_l_lnorth", "bw_u_lnorth", "lift",   "North Atrium Lift",    true,  "passenger_lift"],
      ["bw_l_lgh",    "bw_u_lgh",    "lift",   "Guildhall West Lift",  true,  "passenger_lift"],
      ["bw_l_lrg",    "bw_u_lrg",    "lift",   "Rose Gallery Lift",    true,  "passenger_lift"],
      ["bw_l_least",  "bw_u_least",  "lift",   "M&S East Lift",        true,  "passenger_lift"],
      ["bw_l_lplaza", "bw_u_lplaza", "lift",   "Thames Walk Plaza Lift", true, "passenger_lift"],
      ["bw_l_lcinema","bw_u_lcinema","lift",   "Cinema Foyer Lift",      true, "passenger_lift"],
      ["bw_l_esc_pl", "bw_u_esc_pl", "escalator", "Central Escalators",   false, "escalator"]
    ].forEach(([a, b, type, label, sf, kind]) => {
      gEdges.push({ from: a, to: b, type, label, stepFree: sf, kind, accessTier: "public" });
    });

    const venueGraphs = [{
      id: "g_bluewater_mall_indoor",
      name: "Bluewater Shopping Centre Graph",
      building: BLDG,
      lat: 51.4388,
      lon: 0.2712,
      accessTier: "public",
      nodes: gNodes,
      edges: gEdges
    }];

    const toRoom = s => ({
      id: s.id,
      name: s.label,
      wing: s.wing,
      category: s.cat,
      accessTier: "public",
      code: s.code,
      stepFree: s.acc ? s.acc.stepFree !== false : true,
      height: s.h || 3.5,
      centroid: [Number(s.lon.toFixed(6)), Number(s.lat.toFixed(6))],
      polygon: s.poly || rectAt(s.lat, s.lon, s.w || 22, s.d || 16, s.deg || 0)
    });

    const makeFloorShellAndCorrs = pfx => [
      { id: pfx + "_shell",   name: BLDG,               wing: BLDG, category: "shell",    accessTier: "public", height: 0.15, polygon: BLUEWATER_SHELL },
      { id: pfx + "_corr_gh", name: "Guildhall Mall",   wing: W_GH, category: "corridor", accessTier: "public", height: 0.28, polygon: CORR_GUILDHALL },
      { id: pfx + "_corr_rg", name: "Rose Gallery",     wing: W_RG, category: "corridor", accessTier: "public", height: 0.28, polygon: CORR_ROSEGALL },
      { id: pfx + "_corr_tw", name: "Thames Walk",      wing: W_TW, category: "corridor", accessTier: "public", height: 0.28, polygon: CORR_THAMES },
      { id: pfx + "_corr_pl", name: "The Plaza",        wing: W_PL, category: "corridor", accessTier: "public", height: 0.28, polygon: CORR_PLAZA }
    ];

    const indoorFloors = [
      {
        floor: "U1", label: "Upper Mall · Shops & Dining", shortLabel: "U", order: 1, building: BLDG,
        rooms: makeFloorShellAndCorrs("bw_u").concat(U_SPOTS.map(toRoom))
      },
      {
        floor: "U0", label: "Lower Mall · Plaza & Cinema", shortLabel: "L", order: 0, building: BLDG,
        rooms: makeFloorShellAndCorrs("bw_l").concat(L_SPOTS.map(toRoom))
      }
    ];

    return buildAreaPack({
      id: "bluewater-shopping-centre-kent",
      name: "Bluewater Shopping Centre, Kent",
      sector: "mall",
      defaultBuilding: BLDG,
      accessTier: tier,
      geoRev: 2,
      issuer: "case-study.indoorstep.org",
      spots,
      venueGraphs,
      indoorFloors
    }, CP);
  }

  // Built-in 3-Level 3D International Airport Terminal Demo (Hamad International Airport DOH — Doha, Qatar)
  // Ground U0 (Arrivals, Immigration, Baggage, Doha Metro) · Floor 1 U1 (Lamp Bear, Duty Free, Prayer Room, Gates A/B/C, Orchard) · Floor 2 U2 (Al Mourjan Lounge, Oryx Hotel)
  function buildAirportIndoorDemoPack(CP, opts) {
    const o = opts || {};
    const tier = normalizeAccessTier(o.accessTier || "public");
    const BLDG = "Hamad International Airport (DOH)";
    const W_HUB = "South Terminal & Lamp Bear";
    const W_A = "Concourse A (West)";
    const W_B = "Concourse B (East)";
    const W_C = "Concourse C & The Orchard";
    const W_LNG = "Level 2 Lounges";
    const W_MEP = "B1 Service & MEP Plant";
    const includeStaff = tier === "staff";

    const lat0 = 25.27486, lon0 = 51.61245;
    const mLat = 111320;
    const mLon = 111320 * Math.cos(lat0 * Math.PI / 180);
    const pt = (dxM, dyM) => [
      Number((lat0 + dyM / mLat).toFixed(6)),
      Number((lon0 + dxM / mLon).toFixed(6))
    ];
    const rectAt = (lat, lon, wM, dM, deg) => {
      const r = (deg || 0) * Math.PI / 180;
      const c = Math.cos(r), s = Math.sin(r);
      const hw = wM * 0.5, hd = dM * 0.5;
      return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [-hw, -hd]].map(([x, y]) => [
        Number((lon + (x * c - y * s) / mLon).toFixed(6)),
        Number((lat + (x * s + y * c) / mLat).toFixed(6))
      ]);
    };
    const bufferLine = (pts, halfWM) => {
      const left = [], right = [];
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(pts.length - 1, i + 1)];
        const dx = (next[0] - prev[0]) * mLon;
        const dy = (next[1] - prev[1]) * mLat;
        const len = Math.max(0.1, Math.hypot(dx, dy));
        const nx = (-dy / len) * halfWM / mLon;
        const ny = (dx / len) * halfWM / mLat;
        left.push([Number((pts[i][0] + nx).toFixed(6)), Number((pts[i][1] + ny).toFixed(6))]);
        right.push([Number((pts[i][0] - nx).toFixed(6)), Number((pts[i][1] - ny).toFixed(6))]);
      }
      const poly = left.concat(right.reverse());
      poly.push(poly[0]);
      return poly;
    };
    const encLL = (lat, lon, floor, spot) => CP.encode(lat, lon, { floor, spot }).code;

    // Cross-shaped terminal shell (South Hub + West Concourse A + East Concourse B + North Concourse C)
    const SHELL_PTS = [
      [-55, -85], [55, -85], [55, -18], [165, -18], [165, 22], [55, 22],
      [42, 210], [-42, 210], [-55, 22], [-165, 22], [-165, -18], [-55, -18], [-55, -85]
    ].map(([dx, dy]) => { const p = pt(dx, dy); return [p[1], p[0]]; });

    const CORR_AB = bufferLine([pt(-155, 2), pt(0, 2), pt(155, 2)].map(p => [p[1], p[0]]), 9);
    const CORR_NORTH = bufferLine([pt(0, -76), pt(0, 2), pt(0, 105), pt(0, 198)].map(p => [p[1], p[0]]), 10);

    const sfOk   = { stepFree: true,  kind: "level_door",     publicAccess: true, autoDoor: true,  status: "operational" };
    const sfLift = { stepFree: true,  kind: "passenger_lift", publicAccess: true, autoDoor: true,  status: "operational" };
    const stEsc  = { stepFree: false, kind: "escalator",      publicAccess: true, autoDoor: false, status: "operational" };

    // Backbone nodes (same XY across floors for vertical shafts)
    const P = {
      arrEnt:   pt(0, -74),
      metro:    pt(-44, -68),
      immig:    pt(0, -40),
      baggage:  pt(34, -42),
      hubCtr:   pt(0, 2),
      liftCen:  pt(-16, -8),
      escCen:   pt(16, -8),
      liftB:    pt(82, 2),
      liftC:    pt(0, 118),
      liftSvc:  pt(-32, 54),
      conA1:    pt(-78, 2),
      conA2:    pt(-140, 2),
      conB1:    pt(78, 2),
      conB2:    pt(140, 2),
      conC1:    pt(0, 82),
      conC2:    pt(0, 152),
      orchard:  pt(0, 192)
    };

    const rawSpots = [
      // === FLOOR U0: GROUND (ARRIVALS, METRO, IMMIGRATION, BAGGAGE) ===
      { id: "doh_u0_arr",   floor: "U0", spot: "ARR-MAIN", label: "Main Arrivals & Drop-Off",        wing: W_HUB, cat: "entrance",          ll: P.arrEnt,          w: 36, d: 18, h: 4.0, acc: sfOk,   conn: "hub" },
      { id: "doh_u0_metro", floor: "U0", spot: "METRO",    label: "Doha Metro (Red Line)",           wing: W_HUB, cat: "entrance",          ll: P.metro,           w: 28, d: 18, h: 4.0, acc: sfOk,   conn: "hub" },
      { id: "doh_u0_imm",   floor: "U0", spot: "IMMIG",    label: "Passport Control & Arrivals",     wing: W_HUB, cat: "anchor",            ll: P.immig,           w: 32, d: 20, h: 4.2, acc: sfOk,   conn: "imm" },
      { id: "doh_u0_bag",   floor: "U0", spot: "BAGGAGE",  label: "Baggage Claim (Belts 1–8)",       wing: W_HUB, cat: "anchor",            ll: P.baggage,         w: 34, d: 22, h: 4.2, acc: sfOk,   conn: "imm" },
      { id: "doh_u0_taxi",  floor: "U0", spot: "TAXIS",    label: "Taxis, Uber & Ride-Share",        wing: W_HUB, cat: "parking",           ll: pt(38, -72),       w: 28, d: 16, h: 3.6, acc: sfOk,   conn: "hub" },
      { id: "doh_u0_phrm",  floor: "U0", spot: "SIM-PHM",  label: "Ooredoo SIM & Pharmacy",          wing: W_HUB, cat: "pharmacy",          ll: pt(-34, -36),      w: 20, d: 16, h: 3.8, acc: sfOk,   conn: "imm" },
      { id: "doh_u0_wc",    floor: "U0", spot: "WC-ACC0",  label: "Accessible Toilets (Arrivals)",   wing: W_HUB, cat: "accessible_toilet", ll: pt(26, -16),       w: 14, d: 12, h: 3.6, acc: sfOk,   conn: "ctr" },
      { id: "doh_u0_lc",    floor: "U0", spot: "LIFT-CEN", label: "Central Lift Bank",               wing: W_HUB, cat: "lift",              ll: P.liftCen,         w: 14, d: 14, h: 4.5, acc: sfLift, conn: "lc"  },
      { id: "doh_u0_esc",   floor: "U0", spot: "ESC-CEN",  label: "Central Escalator",               wing: W_HUB, cat: "escalator",         ll: P.escCen,          w: 14, d: 14, h: 4.0, acc: stEsc,  conn: "ec"  },
      { id: "doh_u0_lb",    floor: "U0", spot: "LIFT-B",   label: "Concourse B Lift",                wing: W_B,   cat: "lift",              ll: P.liftB,           w: 14, d: 14, h: 4.5, acc: sfLift, conn: "lb"  },
      { id: "doh_u0_ln",    floor: "U0", spot: "LIFT-C",   label: "Concourse C North Lift",          wing: W_C,   cat: "lift",              ll: P.liftC,           w: 14, d: 14, h: 4.5, acc: sfLift, conn: "ln"  },

      // === FLOOR U1: DEPARTURES, LAMP BEAR, DUTY FREE, PRAYER ROOM & GATES A/B/C ===
      { id: "doh_u1_sec",   floor: "U1", spot: "SECURITY", label: "Departures Security & Transfers", wing: W_HUB, cat: "entrance",          ll: P.immig,           w: 36, d: 20, h: 4.4, acc: sfOk,   conn: "imm" },
      { id: "doh_u1_bear",  floor: "U1", spot: "LAMPBEAR", label: "Lamp Bear Central Atrium",        wing: W_HUB, cat: "anchor",            ll: P.hubCtr,          w: 28, d: 24, h: 5.5, acc: sfOk,   conn: "ctr" },
      { id: "doh_u1_df",    floor: "U1", spot: "DUTYFREE", label: "Qatar Duty Free South",           wing: W_HUB, cat: "shop",              ll: pt(30, 20),        w: 28, d: 20, h: 4.4, acc: sfOk,   conn: "ctr" },
      { id: "doh_u1_pray",  floor: "U1", spot: "PRAYER",   label: "Prayer Room & Ablution",          wing: W_HUB, cat: "room",              ll: pt(-34, 22),       w: 22, d: 18, h: 4.2, acc: sfOk,   conn: "ctr" },
      { id: "doh_u1_cafe",  floor: "U1", spot: "HARRODS",  label: "Harrods Tea Room & Café",         wing: W_HUB, cat: "cafe",              ll: pt(-32, -26),      w: 22, d: 16, h: 4.0, acc: sfOk,   conn: "ctr" },
      { id: "doh_u1_aed",   floor: "U1", spot: "AED-U1",   label: "Medical Clinic & AED",            wing: W_HUB, cat: "aed",               ll: pt(32, -24),       w: 16, d: 14, h: 3.8, acc: sfOk,   conn: "ctr" },
      { id: "doh_u1_wc",    floor: "U1", spot: "WC-ACC1",  label: "Accessible Toilets (Concourse)",  wing: W_C,   cat: "accessible_toilet", ll: pt(24, 78),        w: 14, d: 12, h: 3.8, acc: sfOk,   conn: "c1"  },
      { id: "doh_u1_ga4",   floor: "U1", spot: "GATE-A4",  label: "Gate A4 (West Concourse)",        wing: W_A,   cat: "anchor",            ll: pt(-82, 16),       w: 24, d: 14, h: 4.2, acc: sfOk,   conn: "a1"  },
      { id: "doh_u1_ga8",   floor: "U1", spot: "GATE-A8",  label: "Gate A8 (West Concourse)",        wing: W_A,   cat: "anchor",            ll: pt(-142, 16),      w: 24, d: 14, h: 4.2, acc: sfOk,   conn: "a2"  },
      { id: "doh_u1_gb7",   floor: "U1", spot: "GATE-B7",  label: "Gate B7 (East Concourse)",        wing: W_B,   cat: "anchor",            ll: pt(82, 16),        w: 24, d: 14, h: 4.2, acc: sfOk,   conn: "b1"  },
      { id: "doh_u1_gb12",  floor: "U1", spot: "GATE-B12", label: "Gate B12 (East Concourse)",       wing: W_B,   cat: "anchor",            ll: pt(142, 16),       w: 24, d: 14, h: 4.2, acc: sfOk,   conn: "b2"  },
      { id: "doh_u1_gc10",  floor: "U1", spot: "GATE-C10", label: "Gate C10 (North Concourse)",      wing: W_C,   cat: "anchor",            ll: pt(-24, 88),       w: 20, d: 18, h: 4.2, acc: sfOk,   conn: "c1"  },
      { id: "doh_u1_gc14",  floor: "U1", spot: "GATE-C14", label: "Gate C14 (North Concourse)",      wing: W_C,   cat: "anchor",            ll: pt(24, 152),       w: 22, d: 20, h: 4.4, acc: sfOk,   conn: "c2"  },
      { id: "doh_u1_orch",  floor: "U1", spot: "ORCHARD",  label: "The Orchard Indoor Garden",       wing: W_C,   cat: "anchor",            ll: P.orchard,         w: 58, d: 30, h: 5.5, acc: sfOk,   conn: "orch"},
      { id: "doh_u1_lc",    floor: "U1", spot: "LIFT-CEN", label: "Central Lift Bank",               wing: W_HUB, cat: "lift",              ll: P.liftCen,         w: 14, d: 14, h: 4.5, acc: sfLift, conn: "lc"  },
      { id: "doh_u1_esc",   floor: "U1", spot: "ESC-CEN",  label: "Central Escalator",               wing: W_HUB, cat: "escalator",         ll: P.escCen,          w: 14, d: 14, h: 4.0, acc: stEsc,  conn: "ec"  },
      { id: "doh_u1_lb",    floor: "U1", spot: "LIFT-B",   label: "Concourse B Lift",                wing: W_B,   cat: "lift",              ll: P.liftB,           w: 14, d: 14, h: 4.5, acc: sfLift, conn: "lb"  },
      { id: "doh_u1_ln",    floor: "U1", spot: "LIFT-C",   label: "Concourse C North Lift",          wing: W_C,   cat: "lift",              ll: P.liftC,           w: 14, d: 14, h: 4.5, acc: sfLift, conn: "ln"  },

      // === FLOOR U2: AL MOURJAN BUSINESS LOUNGE, ORYX HOTEL & QUIET ROOMS ===
      { id: "doh_u2_mjr",   floor: "U2", spot: "MOURJAN",  label: "Al Mourjan Business Lounge",      wing: W_LNG, cat: "anchor",            ll: pt(-24, 14),       w: 36, d: 28, h: 4.8, acc: sfOk,   conn: "ctr" },
      { id: "doh_u2_oryx",  floor: "U2", spot: "ORYX-HTL", label: "Oryx Airport Hotel & Spa",        wing: W_LNG, cat: "anchor",            ll: pt(30, 14),        w: 30, d: 24, h: 4.6, acc: sfOk,   conn: "ctr" },
      { id: "doh_u2_qt",    floor: "U2", spot: "QUIET",    label: "Quiet Rooms & Family Lounge",     wing: W_LNG, cat: "room",              ll: pt(-22, 118),      w: 24, d: 20, h: 4.2, acc: sfOk,   conn: "ln"  },
      { id: "doh_u2_cafe",  floor: "U2", spot: "LOUNGE-C", label: "Al Mourjan Espresso & Dining",    wing: W_LNG, cat: "cafe",              ll: pt(24, 118),       w: 22, d: 18, h: 4.2, acc: sfOk,   conn: "ln"  },
      { id: "doh_u2_wc",    floor: "U2", spot: "WC-ACC2",  label: "Accessible Toilets (Level 2)",    wing: W_LNG, cat: "accessible_toilet", ll: pt(0, 56),         w: 14, d: 12, h: 3.8, acc: sfOk,   conn: "ctr" },
      { id: "doh_u2_lc",    floor: "U2", spot: "LIFT-CEN", label: "Central Lift Bank",               wing: W_LNG, cat: "lift",              ll: P.liftCen,         w: 14, d: 14, h: 4.5, acc: sfLift, conn: "lc"  },
      { id: "doh_u2_esc",   floor: "U2", spot: "ESC-CEN",  label: "Central Escalator",               wing: W_LNG, cat: "escalator",         ll: P.escCen,          w: 14, d: 14, h: 4.0, acc: stEsc,  conn: "ec"  },
      { id: "doh_u2_ln",    floor: "U2", spot: "LIFT-C",   label: "Concourse C North Lift",          wing: W_LNG, cat: "lift",              ll: P.liftC,           w: 14, d: 14, h: 4.5, acc: sfLift, conn: "ln"  }
    ];

    if (includeStaff) {
      rawSpots.push(
        // === FLOOR D1: BASEMENT B1 SERVICE TUNNELS & MEP PLANT ROOMS (STAFF ONLY) ===
        { id: "doh_d1_bms",   floor: "D1", spot: "BMS-CTRL", label: "BMS & Fire Control Room (B1)",    wing: W_MEP, cat: "staff", tier: "staff", ll: pt(-24, -36),  w: 28, d: 20, h: 4.0, acc: sfOk,   conn: "ctr" },
        { id: "doh_d1_chlr",  floor: "D1", spot: "CHILL-B1", label: "District Chiller Plant B1",       wing: W_MEP, cat: "dock",  tier: "staff", ll: pt(30, -34),   w: 36, d: 24, h: 4.4, acc: sfOk,   conn: "ctr" },
        { id: "doh_d1_hv",    floor: "D1", spot: "HV-SUB2",  label: "HV Substation S2 (11 kV)",        wing: W_MEP, cat: "staff", tier: "staff", ll: pt(32, 32),    w: 26, d: 20, h: 4.2, acc: sfOk,   conn: "ctr" },
        { id: "doh_d1_riser", floor: "D1", spot: "RISER-C1", label: "Fire Riser & Sprinkler Pumps",    wing: W_MEP, cat: "staff", tier: "staff", ll: pt(24, 92),    w: 22, d: 18, h: 4.0, acc: sfOk,   conn: "c1"  },
        { id: "doh_d1_ahu",   floor: "D1", spot: "AHU-B1-04",label: "AHU-04 Concourse C Plant Room",   wing: W_MEP, cat: "staff", tier: "staff", ll: pt(-24, 134),  w: 28, d: 22, h: 4.2, acc: sfOk,   conn: "ln"  },
        { id: "doh_d1_svc",   floor: "D1", spot: "LIFT-SVC", label: "Service Lift S1 (Heavy Freight)", wing: W_MEP, cat: "lift",  tier: "staff", ll: P.liftSvc,     w: 14, d: 14, h: 4.5, acc: sfLift, conn: "svc" },
        { id: "doh_d1_lc",    floor: "D1", spot: "LIFT-CEN", label: "Central Lift Bank (B1 Service)",  wing: W_MEP, cat: "lift",  tier: "staff", ll: P.liftCen,     w: 14, d: 14, h: 4.5, acc: sfLift, conn: "lc"  },
        { id: "doh_d1_ln",    floor: "D1", spot: "LIFT-C",   label: "Concourse C North Lift (B1)",     wing: W_MEP, cat: "lift",  tier: "staff", ll: P.liftC,       w: 14, d: 14, h: 4.5, acc: sfLift, conn: "ln"  },
        // Staff-only Service Lift S1 doors on Ground U0 & Level 1 U1
        { id: "doh_u0_svc",   floor: "U0", spot: "LIFT-SVC", label: "Service Lift S1 (Staff Only)",    wing: W_HUB, cat: "lift",  tier: "staff", ll: P.liftSvc,     w: 14, d: 14, h: 4.5, acc: sfLift, conn: "ctr" },
        { id: "doh_u1_svc",   floor: "U1", spot: "LIFT-SVC", label: "Service Lift S1 (Staff Only)",    wing: W_C,   cat: "lift",  tier: "staff", ll: P.liftSvc,     w: 14, d: 14, h: 4.5, acc: sfLift, conn: "c1"  }
      );
    }

    const spots = rawSpots.map(s => {
      const code = encLL(s.ll[0], s.ll[1], s.floor, s.spot);
      s.lat = s.ll[0]; s.lon = s.ll[1]; s.code = code;
      return {
        id: s.id,
        code,
        urlCode: code,
        label: s.label,
        building: BLDG,
        wing: s.wing,
        floor: s.floor,
        spot: s.spot,
        category: s.cat,
        accessTier: s.tier || "public",
        lat: s.lat,
        lon: s.lon,
        accessibility: s.acc
      };
    });

    // Corridor graph nodes & edges (step-free lifts + escalators)
    const gNodes = [];
    const gEdges = [];
    const addNode = (id, lat, lon, floor, label, kind, role, accessTier) => {
      const nodeAcc = kind === "lift" ? sfLift : ((kind === "escalator" || kind === "stairs") ? stEsc : sfOk);
      gNodes.push({ id, code: encLL(lat, lon, floor, id.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8)), lat, lon, floor, label, kind, role, accessTier: accessTier || "public", accessibility: nodeAcc });
    };
    const addEdge = (from, to, kind, stepFree, meters, accessTier) => {
      const eType = kind === "passenger_lift" ? "lift" : kind;
      const eTier = accessTier || "public";
      gEdges.push({ from, to, type: eType, kind, stepFree, meters, accessTier: eTier });
      gEdges.push({ from: to, to: from, type: eType, kind, stepFree, meters, accessTier: eTier });
    };
    const dist = (a, b) => Math.max(4, Math.round(CP.haversineMeters(a[0], a[1], b[0], b[1])));

    // U0 corridor nodes
    addNode("u0_hub", P.arrEnt[0], P.arrEnt[1], "U0", "Arrivals Hall", "corridor", "hub");
    addNode("u0_imm", P.immig[0], P.immig[1], "U0", "Arrivals Immigration Corridor", "corridor", "corridor");
    addNode("u0_ctr", P.hubCtr[0], P.hubCtr[1], "U0", "South Arrivals Spine", "corridor", "corridor");
    addNode("u0_lc",  P.liftCen[0], P.liftCen[1], "U0", "Central Lift Bank", "lift", "connector");
    addNode("u0_ec",  P.escCen[0], P.escCen[1], "U0", "Central Escalator", "escalator", "connector");
    addNode("u0_lb",  P.liftB[0], P.liftB[1], "U0", "Concourse B Lift", "lift", "connector");
    addNode("u0_ln",  P.liftC[0], P.liftC[1], "U0", "Concourse C North Lift", "lift", "connector");
    addEdge("u0_hub", "u0_imm", "corridor", true, dist(P.arrEnt, P.immig));
    addEdge("u0_imm", "u0_ctr", "corridor", true, dist(P.immig, P.hubCtr));
    addEdge("u0_ctr", "u0_lc",  "corridor", true, dist(P.hubCtr, P.liftCen));
    addEdge("u0_ctr", "u0_ec",  "corridor", true, dist(P.hubCtr, P.escCen));
    addEdge("u0_ctr", "u0_lb",  "corridor", true, dist(P.hubCtr, P.liftB));
    addEdge("u0_ctr", "u0_ln",  "corridor", true, dist(P.hubCtr, P.liftC));

    // U1 corridor nodes
    addNode("u1_imm", P.immig[0], P.immig[1], "U1", "Departures Security Concourse", "corridor", "corridor");
    addNode("u1_ctr", P.hubCtr[0], P.hubCtr[1], "U1", "Lamp Bear Atrium", "corridor", "hub");
    addNode("u1_lc",  P.liftCen[0], P.liftCen[1], "U1", "Central Lift Bank", "lift", "connector");
    addNode("u1_ec",  P.escCen[0], P.escCen[1], "U1", "Central Escalator", "escalator", "connector");
    addNode("u1_a1",  P.conA1[0], P.conA1[1], "U1", "Concourse A Walkway", "corridor", "corridor");
    addNode("u1_a2",  P.conA2[0], P.conA2[1], "U1", "Concourse A West End", "corridor", "corridor");
    addNode("u1_b1",  P.conB1[0], P.conB1[1], "U1", "Concourse B Walkway", "corridor", "corridor");
    addNode("u1_b2",  P.conB2[0], P.conB2[1], "U1", "Concourse B East End", "corridor", "corridor");
    addNode("u1_lb",  P.liftB[0], P.liftB[1], "U1", "Concourse B Lift", "lift", "connector");
    addNode("u1_c1",  P.conC1[0], P.conC1[1], "U1", "Concourse C South Walkway", "corridor", "corridor");
    addNode("u1_ln",  P.liftC[0], P.liftC[1], "U1", "Concourse C North Lift", "lift", "connector");
    addNode("u1_c2",  P.conC2[0], P.conC2[1], "U1", "Concourse C North Walkway", "corridor", "corridor");
    addNode("u1_orch",P.orchard[0], P.orchard[1], "U1", "The Orchard Atrium", "corridor", "corridor");
    addEdge("u1_imm", "u1_ctr", "corridor", true, dist(P.immig, P.hubCtr));
    addEdge("u1_ctr", "u1_lc",  "corridor", true, dist(P.hubCtr, P.liftCen));
    addEdge("u1_ctr", "u1_ec",  "corridor", true, dist(P.hubCtr, P.escCen));
    addEdge("u1_ctr", "u1_a1",  "corridor", true, dist(P.hubCtr, P.conA1));
    addEdge("u1_a1",  "u1_a2",  "corridor", true, dist(P.conA1, P.conA2));
    addEdge("u1_ctr", "u1_b1",  "corridor", true, dist(P.hubCtr, P.conB1));
    addEdge("u1_b1",  "u1_lb",  "corridor", true, dist(P.conB1, P.liftB));
    addEdge("u1_b1",  "u1_b2",  "corridor", true, dist(P.conB1, P.conB2));
    addEdge("u1_ctr", "u1_c1",  "corridor", true, dist(P.hubCtr, P.conC1));
    // Keep Floor 1 Concourse C corridor continuous even if Concourse C North Lift (u1_ln) is out of service!
    addEdge("u1_c1",  "u1_c2",  "corridor", true, dist(P.conC1, P.conC2));
    addEdge("u1_c1",  "u1_ln",  "corridor", true, dist(P.conC1, P.liftC));
    addEdge("u1_ln",  "u1_c2",  "corridor", true, dist(P.liftC, P.conC2));
    addEdge("u1_c2",  "u1_orch","corridor", true, dist(P.conC2, P.orchard));

    // U2 corridor nodes
    addNode("u2_ctr", P.hubCtr[0], P.hubCtr[1], "U2", "Level 2 Lounge Gallery", "corridor", "hub");
    addNode("u2_lc",  P.liftCen[0], P.liftCen[1], "U2", "Central Lift Bank", "lift", "connector");
    addNode("u2_ec",  P.escCen[0], P.escCen[1], "U2", "Central Escalator", "escalator", "connector");
    addNode("u2_ln",  P.liftC[0], P.liftC[1], "U2", "Concourse C North Lift", "lift", "connector");
    addEdge("u2_ctr", "u2_lc",  "corridor", true, dist(P.hubCtr, P.liftCen));
    addEdge("u2_ctr", "u2_ec",  "corridor", true, dist(P.hubCtr, P.escCen));
    addEdge("u2_ctr", "u2_ln",  "corridor", true, dist(P.hubCtr, P.liftC));

    // Vertical Lift & Escalator links
    addEdge("u0_lc", "u1_lc", "lift",   true,  6);
    addEdge("u1_lc", "u2_lc", "lift",   true,  6);
    addEdge("u0_lb", "u1_lb", "lift",   true,  6);
    addEdge("u0_ln", "u1_ln", "lift",   true,  6);
    addEdge("u1_ln", "u2_ln", "lift",   true,  6);
    addEdge("u0_ec", "u1_ec", "escalator", false, 8);
    addEdge("u1_ec", "u2_ec", "escalator", false, 8);

    if (includeStaff) {
      addNode("d1_ctr", P.hubCtr[0],  P.hubCtr[1],  "D1", "B1 Service Tunnel South", "corridor", "hub", "staff");
      addNode("d1_c1",  P.conC1[0],   P.conC1[1],   "D1", "B1 Service Tunnel North", "corridor", "corridor", "staff");
      addNode("d1_lc",  P.liftCen[0], P.liftCen[1], "D1", "Central Lift Bank",       "lift",     "connector", "staff");
      addNode("d1_ln",  P.liftC[0],   P.liftC[1],   "D1", "Concourse C North Lift",  "lift",     "connector", "staff");
      addNode("d1_svc", P.liftSvc[0], P.liftSvc[1], "D1", "Service Lift S1",         "lift",     "connector", "staff");
      addNode("u0_svc", P.liftSvc[0], P.liftSvc[1], "U0", "Service Lift S1",         "lift",     "connector", "staff");
      addNode("u1_svc", P.liftSvc[0], P.liftSvc[1], "U1", "Service Lift S1",         "lift",     "connector", "staff");
      addEdge("d1_ctr", "d1_c1",  "corridor", true, dist(P.hubCtr, P.conC1), "staff");
      addEdge("d1_ctr", "d1_lc",  "corridor", true, dist(P.hubCtr, P.liftCen), "staff");
      addEdge("d1_ctr", "d1_svc", "corridor", true, dist(P.hubCtr, P.liftSvc), "staff");
      addEdge("d1_c1",  "d1_ln",  "corridor", true, dist(P.conC1, P.liftC), "staff");
      addEdge("d1_c1",  "d1_svc", "corridor", true, dist(P.conC1, P.liftSvc), "staff");
      addEdge("u0_ctr", "u0_svc", "corridor", true, dist(P.hubCtr, P.liftSvc), "staff");
      addEdge("u1_c1",  "u1_svc", "corridor", true, dist(P.conC1, P.liftSvc), "staff");
      addEdge("d1_lc",  "u0_lc",  "lift",     true, 6, "staff");
      addEdge("d1_ln",  "u0_ln",  "lift",     true, 6, "staff");
      addEdge("d1_svc", "u0_svc", "lift",     true, 6, "staff");
      addEdge("u0_svc", "u1_svc", "lift",     true, 6, "staff");
    }

    // Attach every room/spot to its nearest floor backbone node
    const nodeMap = {};
    gNodes.forEach(n => { nodeMap[n.id] = n; });
    rawSpots.forEach(s => {
      const fKey = s.floor.toLowerCase();
      const targetNodeId = fKey + "_" + s.conn;
      const targetNode = nodeMap[targetNodeId];
      // Co-located lift / escalator spots share the shaft node directly instead of spawning a redundant 3 m dummy tail!
      if (targetNode && (s.cat === "lift" || s.cat === "escalator") &&
          CP.haversineMeters(s.lat, s.lon, targetNode.lat, targetNode.lon) < 1.5) {
        targetNode.code = s.code;
        targetNode.label = s.label;
        targetNode.accessTier = s.tier || targetNode.accessTier || "public";
        targetNode.accessibility = s.acc || targetNode.accessibility || (s.cat === "lift" ? sfLift : stEsc);
        return;
      }
      gNodes.push({ id: s.id, code: s.code, lat: s.lat, lon: s.lon, floor: s.floor, label: s.label, kind: s.cat, role: "room", accessTier: s.tier || "public", accessibility: s.acc || sfOk });
      if (targetNode) {
        const d = Math.max(3, Math.round(CP.haversineMeters(s.lat, s.lon, targetNode.lat, targetNode.lon)));
        addEdge(s.id, targetNodeId, "corridor", true, d, s.tier || "public");
      }
    });

    const venueGraphs = [{
      id: "hamad-airport-doha-graph",
      name: BLDG,
      lat: lat0,
      lon: lon0,
      accessTier: "public",
      nodes: gNodes,
      edges: gEdges
    }];

    const toRoom = s => ({
      id: s.id,
      name: s.label,
      wing: s.wing,
      category: s.cat,
      accessTier: s.tier || "public",
      code: s.code,
      stepFree: s.acc ? s.acc.stepFree !== false : true,
      height: s.h || 4.0,
      centroid: [Number(s.lon.toFixed(6)), Number(s.lat.toFixed(6))],
      polygon: rectAt(s.lat, s.lon, s.w || 22, s.d || 16, 0)
    });

    const makeBase = pfx => [
      { id: pfx + "_shell",  name: BLDG,          wing: BLDG,  category: "shell",    accessTier: "public", height: 0.15, polygon: SHELL_PTS },
      { id: pfx + "_corr_n", name: "North Spine", wing: W_C,   category: "corridor", accessTier: "public", height: 0.28, polygon: CORR_NORTH },
      { id: pfx + "_corr_w", name: "Concourse A/B",wing: W_HUB,category: "corridor", accessTier: "public", height: 0.28, polygon: CORR_AB }
    ];

    const indoorFloors = [
      { floor: "U2", label: "Level 2 · Al Mourjan Lounge & Hotel", shortLabel: "2", order: 2, building: BLDG, rooms: makeBase("doh_u2").concat(rawSpots.filter(s => s.floor === "U2").map(toRoom)) },
      { floor: "U1", label: "Level 1 · Departures, Lamp Bear & Gates", shortLabel: "1", order: 1, building: BLDG, rooms: makeBase("doh_u1").concat(rawSpots.filter(s => s.floor === "U1").map(toRoom)) },
      { floor: "U0", label: "Ground · Arrivals, Baggage & Metro", shortLabel: "G", order: 0, building: BLDG, rooms: makeBase("doh_u0").concat(rawSpots.filter(s => s.floor === "U0").map(toRoom)) }
    ];
    if (includeStaff) {
      indoorFloors.push({
        floor: "D1", label: "B1 · Service Tunnels & MEP Plant (Staff)", shortLabel: "B1", order: -1, building: BLDG,
        rooms: makeBase("doh_d1").concat(rawSpots.filter(s => s.floor === "D1").map(toRoom))
      });
    }

    return buildAreaPack({
      id: "hamad-airport-doha-indoor",
      name: "Hamad International Airport (DOH), Doha",
      sector: "airport",
      defaultBuilding: BLDG,
      accessTier: tier,
      geoRev: 2,
      issuer: "demo-airport.indoorstep.org",
      spots,
      venueGraphs,
      indoorFloors
    }, CP);
  }

  // === INDOORSTEP_DEMOS_SPLIT_END ===

  // Unified Built-in 3D Venue Catalog (for Locations list, Case Studies & Map Viewport Proximity Auto-Discovery!)
  const BUILTIN_VENUES = [
    {
      id: "hamad-airport-doha-indoor-public",
      demoKey: "airport",
      visibility: "admin_only",
      aliases: ["airport", "doha", "doh", "hamad"],
      name: "Hamad International Airport (DOH), Doha",
      shortName: "Doha Airport",
      subtitle: "3 Levels · Gates A/B/C · Lamp Bear · Lounges · Qatar",
      sector: "airport",
      glyph: "✈️",
      badgeClass: "airport",
      center: { lat: 25.27486, lon: 51.61245 },
      bounds: { minLat: 25.2738, maxLat: 25.2769, minLon: 51.6105, maxLon: 51.6144 }
    },
    {
      id: "bluewater-shopping-centre-kent-public",
      demoKey: "mall",
      aliases: ["mall", "bluewater"],
      name: "Bluewater Shopping Centre, Kent",
      shortName: "Bluewater Mall",
      subtitle: "3 Malls · 2 Floors · 60+ Stores · 4 Lifts · Kent",
      sector: "mall",
      glyph: "🛍",
      badgeClass: "mall",
      center: { lat: 51.4388, lon: 0.2712 },
      bounds: { minLat: 51.4364, maxLat: 51.4412, minLon: 0.2671, maxLon: 0.2753 },
      downloadUrl: "./assets/bluewater-mall-public.isdir.json"
    },
    {
      id: "st-marys-paddington-indoor-public",
      demoKey: "hospital",
      visibility: "admin_only",
      aliases: ["hospital", "indoor", "stmarys"],
      name: "St Mary's Hospital, Paddington",
      shortName: "St Mary's",
      subtitle: "2 Wings · 4 Floors · Skybridges · London",
      sector: "hospital",
      glyph: "H",
      badgeClass: "hosp",
      center: { lat: 51.5174, lon: -0.1743 },
      bounds: { minLat: 51.5166, maxLat: 51.5184, minLon: -0.1753, maxLon: -0.1731 }
    },
    {
      id: "oxford-science-campus-indoor-public",
      demoKey: "university",
      visibility: "admin_only",
      aliases: ["campus", "university", "oxford"],
      name: "Oxford Science Campus",
      shortName: "Oxford",
      subtitle: "2 Buildings · 3 Floors · Skybridge · Oxford",
      sector: "university",
      glyph: "🎓",
      badgeClass: "uni",
      center: { lat: 51.7594, lon: -1.2563 },
      bounds: { minLat: 51.7586, maxLat: 51.7602, minLon: -1.2571, maxLon: -1.2555 }
    }
  ];

  const api = {
    SCHEMA_PACK,
    SCHEMA_ENC,
    MAX_PACK_BYTES,
    MAX_PACK_SPOTS,
    GRAPH_HEAL_REV,
    BUILTIN_VENUES,
    normalizeAccessTier,
    tierLabel,
    isTierAllowed,
    allowedTiersForExport,
    filterSpotsAndGraphsForTier,
    parseFloorOrder,
    shortFloorLabel,
    sanitizeIndoorFloors,
    ensureLandmarkOverviewFloor,
    buildAreaPack,
    buildHospitalIndoorDemoPack,
    buildUniversityCampusDemoPack,
    buildMallIndoorDemoPack,
    buildAirportIndoorDemoPack,
    registerDemoBuilders(map) {
      if (map && typeof map === "object") Object.assign(api, map);
      return api;
    },
    hasGraphHealer() {
      return typeof healVenueGraphGeometry === "function";
    },
    registerGraphHealer(fn) {
      if (typeof fn === "function") healVenueGraphGeometry = fn;
      return api;
    },
    sanitizeImportedPack,
    encryptPack,
    decryptPack,
    encodeInlinePackParam,
    decodeInlinePackParam,
    validateHostedPackUrl,
    fetchHostedPack,
    buildShareablePackLink,
    extractPackIntentFromLocation,
    loadStoredPacks,
    getStoredPackByIdAsync,
    getStoredPackSummaries,
    touchPackLastOpened,
    setPackPinnedOffline,
    trimInMemoryPacks,
    clearUnpinnedStoredPacks,
    pruneExpiredStoredPacks,
    saveStoredPack,
    removeStoredPack,
    clearAllStoredPacks,
    hydrateFromIndexedDb,
    findStoredPackBySourceUrl,
    getMergedStoredPacksData
  };
  return api;
});
