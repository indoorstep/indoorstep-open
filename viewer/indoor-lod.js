// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/*
 * IndoorStep Dynamic Level-of-Detail (LOD), Spatial Hash Culling & Adaptive Performance Budget
 * Zero-dependency UMD module shared by web/app.html, web/mobile-offline.html, and Node unit tests.
 *
 * Prevents browser lag/freezes on mega-venues (300-2,000+ rooms/shops/gates) by:
 *   1. Detecting device performance tier (RAM, CPU cores, mobile viewport) -> adaptive budgets
 *   2. 4-Tier Semantic Zoom LOD (wings -> major landmarks -> shops/dining -> full detail)
 *   3. O(1) Screen-Space Spatial Hash Grid culling (replaces O(N^2) collision loops)
 *   4. GPU WebGL point/polygon feature bundling + stable IDs for zero-copy setFeatureState
 *   5. Windowed list pagination (renders 40-50 rows at a time with load-more / IntersectionObserver)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepLod = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TIER1_CATS = new Set([
    "anchor", "cinema", "entrance", "parking", "transit",
    "lift", "escalator", "accessible_toilet", "toilet", "aed", "skybridge",
    "landmark", "zone"
  ]);
  const TIER2_CATS = new Set([
    "dining", "cafe", "pharmacy", "gate", "lounge", "ward",
    "library", "lecture", "lab", "shop", "stairs", "dock"
  ]);
  // Core wayfinding facilities that always keep a crisp icon/dot marker even if they have a polygon.
  // Retail/food/room units with real architectural polygons render clean centered in-unit text with zero floating dots!
  const FACILITY_CATS = new Set([
    "lift", "stairs", "escalator", "accessible_toilet", "toilet", "aed",
    "entrance", "exit", "parking", "taxi", "cab_pickup", "dropoff",
    "auto_stand", "bike_taxi", "prayer", "dock", "staff"
  ]);
  const NUM_ROOM_RE = /^(?:room|gallery|rm\.?|hall|suite)\s+([1-9]\d{0,2}[a-z]?)$/i;
  function extractNumberedRoomCode(rm) {
    if (!rm) return "";
    if (String(rm.category || "room").toLowerCase() !== "room") return "";
    const rc = String(rm.roomCode || "").trim();
    if (/^[1-9]\d{0,2}[a-z]?$/i.test(rc)) return rc;
    const m = NUM_ROOM_RE.exec(String(rm.name || "").trim());
    return m ? m[1] : "";
  }
  function isNumberedRoom(rm) { return Boolean(extractNumberedRoomCode(rm)); }

  function getDevicePerfBudget(env) {
    const e = env || {};
    const nav = e.navigator || (typeof navigator !== "undefined" ? navigator : {});
    const win = e.window || (typeof window !== "undefined" ? window : {});
    const memGb = isFinite(Number(nav.deviceMemory)) ? Number(nav.deviceMemory) : 8;
    const cores = isFinite(Number(nav.hardwareConcurrency)) ? Number(nav.hardwareConcurrency) : 8;
    const vw = isFinite(Number(win.innerWidth)) ? Number(win.innerWidth) : 1280;
    const isMobile = vw < 768;
    const isConstrained = isMobile || memGb <= 4 || cores <= 4;
    return {
      tier: isConstrained ? "constrained" : "standard",
      isMobile,
      maxMapLabels: isConstrained ? 24 : 44,
      max3dPolygons: isConstrained ? 180 : 420,
      listPageSize: isConstrained ? 40 : 50,
      searchDebounceMs: isConstrained ? 110 : 70,
      spatialCellPx: 48
    };
  }

  /**
   * 4-Tier Semantic Zoom LOD:
   *   0 (< 16.0): Wing / Terminal / Building outlines & titles only
   *   1 (16.0 - 17.39): Major landmarks & essential infrastructure (anchors, entrances, lifts, toilets, parking, transit)
   *   2 (17.4 - 18.69): Tier 1 + dining, cafes, gates, wards, shops, stairs
   *   3 (>= 18.7): All rooms, kiosks, bays & offices inside current viewport
   */
  function getSemanticZoomTier(zoom) {
    const z = Number(zoom);
    if (!isFinite(z) || z < 16.0) return 0;
    if (z < 17.4) return 1;
    if (z < 18.7) return 2;
    return 3;
  }

  function getRoomLodTier(rm) {
    if (!rm) return 3;
    const cat = String(rm.category || "room").toLowerCase();
    if (cat === "shell") return 0;
    if (TIER1_CATS.has(cat)) return 1;
    if (TIER2_CATS.has(cat)) return 2;
    return 3;
  }

  function isAxisAlignedSyntheticRect(poly) {
    if (!Array.isArray(poly) || poly.length !== 5) return false;
    const [p0, p1, p2, p3, p4] = poly;
    if (!p0 || !p1 || !p2 || !p3 || !p4) return false;
    const eps = 1e-6;
    const closed = Math.abs(p0[0] - p4[0]) < eps && Math.abs(p0[1] - p4[1]) < eps;
    const hEdge = Math.abs(p0[1] - p1[1]) < eps && Math.abs(p2[1] - p3[1]) < eps;
    const vEdge = Math.abs(p1[0] - p2[0]) < eps && Math.abs(p3[0] - p0[0]) < eps;
    return closed && hEdge && vEdge;
  }

  function isPointOnlyRoomVisual(rm, isUnofficialAi) {
    if (!rm || rm.category === "shell" || rm.category === "corridor") return false;
    if (rm.geometrySource === "vectorized_floorplan" || rm.geometrySource === "interactive_map_json") return false;
    if (rm.geometrySource === "point") return true;
    if (isUnofficialAi && isAxisAlignedSyntheticRect(rm.polygon)) return true;
    return false;
  }

  function hasRealUnitPolygon(rm, isUnofficialAi) {
    if (!rm || rm.category === "shell" || rm.category === "corridor") return false;
    if (!Array.isArray(rm.polygon) || rm.polygon.length < 4) return false;
    return !isPointOnlyRoomVisual(rm, isUnofficialAi);
  }

  function measurePolygonScreenBox(poly, projectFn) {
    if (!Array.isArray(poly) || poly.length < 3 || typeof projectFn !== "function") return null;
    const step = Math.max(1, Math.floor(poly.length / 16));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, n = 0;
    for (let i = 0; i < poly.length; i += step) {
      const coord = poly[i];
      if (!Array.isArray(coord) || coord.length < 2) continue;
      let p = null;
      try { p = projectFn(coord); } catch (e) { p = null; }
      if (!p || !isFinite(p.x) || !isFinite(p.y)) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      n++;
    }
    if (n < 3) return null;
    return { w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
  }

  function ringAreaM2(ring) {
    if (!Array.isArray(ring) || ring.length < 4) return 0;
    const lat0 = Number(ring[0] && ring[0][1]) || 0;
    const cosL = Math.cos((lat0 * Math.PI) / 180);
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const p0 = ring[i], p1 = ring[i + 1];
      if (!p0 || !p1) continue;
      const x1 = p0[0] * 111320 * cosL, y1 = p0[1] * 111320;
      const x2 = p1[0] * 111320 * cosL, y2 = p1[1] * 111320;
      a += x1 * y2 - x2 * y1;
    }
    return Math.abs(a) * 0.5;
  }

  function ptInRing2D(x, y, ring) {
    if (!Array.isArray(ring) || ring.length < 4) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function isRingMostlyInside(innerRing, outerRing) {
    if (!Array.isArray(innerRing) || innerRing.length < 4 || !Array.isArray(outerRing) || outerRing.length < 4) return false;
    const n = innerRing.length - 1;
    if (n <= 0) return false;
    let hits = 0;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      const p = innerRing[i];
      cx += p[0]; cy += p[1];
      if (ptInRing2D(p[0], p[1], outerRing)) hits++;
    }
    cx /= n; cy /= n;
    return (hits / n) >= 0.60 || (ptInRing2D(cx, cy, outerRing) && (hits / n) >= 0.40);
  }

  /**
   * Builds GPU-ready GeoJSON feature collections for an entire floor once (cacheable per pack+floor).
   * Separates real polygons (rooms) from point-only POIs/utilities (rendered via WebGL circle layer at 60fps!).
   * Suppresses nested sub-zone shell outlines and giant conflicting OSM parking/compound-backdrop polygons
   * so 2D and 3D floorplans stay crisp and clutter-free.
   */
  function buildFloorGeoJsonBundle(floorObj, opts) {
    const o = opts || {};
    const isUnofficialAi = Boolean(o.isUnofficialAi);
    const rawShells = [];
    const shellFeats = [];
    const corrFeats = [];
    const roomFeats = [];
    const poiPointFeats = [];

    const rooms = (floorObj && Array.isArray(floorObj.rooms)) ? floorObj.rooms : [];

    // Pre-collect vectorized retail unit centroids so giant outdated OSM parking slabs or
    // rogue floor-wide compound SVG paths can never draw on top of real indoor shops.
    const vecUnitCentroids = [];
    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      if (!rm) continue;
      const cat = String(rm.category || "room").toLowerCase();
      if (cat === "shell" || cat === "corridor" || cat === "parking") continue;
      if ((rm.geometrySource === "vectorized_floorplan" || rm.geometrySource === "interactive_map_json") &&
          Array.isArray(rm.centroid) && rm.centroid.length >= 2 && isFinite(rm.centroid[0]) && isFinite(rm.centroid[1])) {
        vecUnitCentroids.push({ id: String(rm.id || ("rm_" + i)), cen: rm.centroid });
      }
    }

    for (let i = 0; i < rooms.length; i++) {
      const rm = rooms[i];
      if (!rm) continue;
      const fid = String(rm.id || ("rm_" + i));
      const cat = String(rm.category || "room").toLowerCase();
      const lodTier = getRoomLodTier(rm);

      let suppressRoomPoly = false;
      const hasPoly = Array.isArray(rm.polygon) && rm.polygon.length >= 4 && !isPointOnlyRoomVisual(rm, isUnofficialAi);
      if (hasPoly && cat !== "shell" && cat !== "corridor" && vecUnitCentroids.length >= 3) {
        const isNonVecParking = cat === "parking" && rm.geometrySource !== "vectorized_floorplan";
        const polyArea = ringAreaM2(rm.polygon);
        if (isNonVecParking && polyArea > 1200) {
          let swallowed = 0;
          for (let k = 0; k < vecUnitCentroids.length; k++) {
            const vc = vecUnitCentroids[k];
            if (vc.id !== fid && ptInRing2D(vc.cen[0], vc.cen[1], rm.polygon)) {
              swallowed++;
              if (swallowed >= 2) { suppressRoomPoly = true; break; }
            }
          }
        } else if (polyArea > 8500) {
          // Guard against rogue floor-wide SVG compound paths (e.g. a 16,000 m2 backdrop tagged to one tenant)
          let swallowed = 0;
          for (let k = 0; k < vecUnitCentroids.length; k++) {
            const vc = vecUnitCentroids[k];
            if (vc.id !== fid && ptInRing2D(vc.cen[0], vc.cen[1], rm.polygon)) {
              swallowed++;
              if (swallowed >= 3) { suppressRoomPoly = true; break; }
            }
          }
        }
      }

      if (hasPoly && !suppressRoomPoly) {
        const isSurfaceParking = cat === "parking" && !/\b(?:multi[-\s]?stor(?:e)?y|garage|deck|tower|underground|basement|covered|parkade|structured|mscp)\b/i.test(String(rm.name || ""));
        const effHeight = isSurfaceParking ? 0.15 : (isFinite(rm.height) ? rm.height : 3.2);
        const feat = {
          type: "Feature",
          id: fid,
          properties: {
            id: fid,
            name: rm.name || "",
            category: cat,
            height: effHeight,
            lodTier: lodTier,
            ...(rm.zoneColor ? { zoneColor: rm.zoneColor } : {}),
            selected: 0
          },
          geometry: { type: "Polygon", coordinates: [rm.polygon] }
        };
        if (cat === "shell") rawShells.push({ feat, ring: rm.polygon, area: ringAreaM2(rm.polygon) });
        else if (cat === "corridor") {
          // Skip oversized blank-canvas rectangular SVG artboard corridor slabs (e.g. >100m x 100m & >20,000 m2,
          // or >80m x 80m & >9,000 m2 with dense rectangular fill >0.34) so they never paint giant white sheets over roads!
          // Genuine narrow concourse loops (e.g. Westfield Central Concourse, ~0.21 bbox fill) are preserved.
          const cArea = ringAreaM2(rm.polygon);
          let cX0 = Infinity, cX1 = -Infinity, cY0 = Infinity, cY1 = -Infinity;
          for (let ci = 0; ci < rm.polygon.length; ci++) {
            const pt = rm.polygon[ci];
            if (pt[0] < cX0) cX0 = pt[0]; if (pt[0] > cX1) cX1 = pt[0];
            if (pt[1] < cY0) cY0 = pt[1]; if (pt[1] > cY1) cY1 = pt[1];
          }
          const cLat0 = rm.polygon[0][1] || 0;
          const cW = (cX1 - cX0) * 111320 * (Math.cos(cLat0 * Math.PI / 180) || 1);
          const cH = (cY1 - cY0) * 111320;
          const cRectRatio = (cW * cH > 1) ? (cArea / (cW * cH)) : 0;
          const isArtboardSlab = (cW > 100 && cH > 100 && cArea > 20000) || (cW > 80 && cH > 80 && cArea > 9000 && cRectRatio > 0.34) || (cW > 65 && cH > 65 && cArea > 4500 && cRectRatio > 0.45);
          if (!isArtboardSlab) corrFeats.push(feat);
        }
        else roomFeats.push(feat);
      }

      if (cat !== "shell" && cat !== "corridor" && Array.isArray(rm.centroid) && rm.centroid.length >= 2 &&
          isFinite(rm.centroid[0]) && isFinite(rm.centroid[1])) {
        const isPt = isPointOnlyRoomVisual(rm, isUnofficialAi) || suppressRoomPoly;
        const isUtil = FACILITY_CATS.has(cat);
        const isNumRm = isNumberedRoom(rm);
        // Zero clutter dots on numbered rooms (60-300+ museum/gallery/campus rooms use clean micro-chips & zone pills)
        // and on real architectural polygon units; keep GPU dots strictly for core facilities & point-only POIs.
        if ((isPt && !isNumRm) || isUtil) {
          poiPointFeats.push({
            type: "Feature",
            id: fid,
            properties: {
              id: fid,
              name: rm.name || "",
              category: cat,
              lodTier: lodTier,
              isPoint: isPt ? 1 : 0,
              isUtil: isUtil ? 1 : 0,
              selected: 0
            },
            geometry: { type: "Point", coordinates: [rm.centroid[0], rm.centroid[1]] }
          });
        }
      }
    }

    // Suppress nested sub-zone shell outlines (e.g. a promenade box sitting inside the main building shell)
    // so inner sub-wings don't slice dark perimeter lines across the middle of the active floorplate.
    for (let i = 0; i < rawShells.length; i++) {
      const s = rawShells[i];
      let nestedInLarger = false;
      for (let j = 0; j < rawShells.length; j++) {
        if (i === j) continue;
        const other = rawShells[j];
        if (other.area > s.area * 1.15 && isRingMostlyInside(s.ring, other.ring)) {
          nestedInLarger = true;
          break;
        }
      }
      if (!nestedInLarger) shellFeats.push(s.feat);
    }

    // Tag whether each POI point lies inside a building shell so Floor Focus can hide stray outside-shell dots
    for (let i = 0; i < poiPointFeats.length; i++) {
      const pf = poiPointFeats[i];
      const coords = pf && pf.geometry && pf.geometry.coordinates;
      const inShell = (!rawShells.length || (Array.isArray(coords) && coords.length >= 2 &&
        rawShells.some(s => ptInRing2D(coords[0], coords[1], s.ring))));
      pf.properties.inShell = inShell ? 1 : 0;
    }

    return {
      shellFC: { type: "FeatureCollection", features: shellFeats },
      corrFC: { type: "FeatureCollection", features: corrFeats },
      roomFC: { type: "FeatureCollection", features: roomFeats },
      poiFC: { type: "FeatureCollection", features: poiPointFeats },
      roomPolyCount: roomFeats.length,
      poiPointCount: poiPointFeats.length
    };
  }

  // High-signal venue landmark names across malls, hospitals, airports, campuses, museums, zoos & expos
  const MAJOR_LANDMARK_NAME_RE = /\b(?:food\s*court|dining\s*(?:hall|quarter|village)|cinema|imax|odeon|vue|cineworld|showcase|everyman|john\s*lewis|marks\s*(?:&|and)\s*spencer|m&s|primark|zara|h&m|selfridges|harrods|next|tk\s*maxx|house\s*of\s*fraser|apple\s*store|apple|lego|boots|superdrug|waitrose|sainsbury|tesco|asda|ikea|decathlon|sports\s*direct|flannels|waterstones|uniqlo|sephora|currys|argos|a\s*&\s*e|emergency|accident|main\s*reception|reception|outpatients|radiology|mri|ct\s*scan|maternity|paediatrics|cardiology|oncology|pharmacy|phlebotomy|icu|main\s*entrance|atrium|departures|arrivals|security|check[-\s]?in|baggage|passport|customs|immigration|lounge|terminal|concourse|train\s*station|metro|bus\s*station|taxi\s*rank|main\s*hall|great\s*hall|library|student(?:s')?\s*union|lecture\s*theatre|auditorium|conference|ballroom|expo|hall\s*[1-9]\b|visitor\s*cent(?:re|er)|ticket|information|concierge|central\s*plaza|amphitheatre|aquarium|safari|pavilion|welcome)\b/i;
  const LANDMARK_ANCHOR_CATS = new Set(["anchor", "cinema", "landmark", "zone", "department_store", "attraction", "exhibit", "stadium", "auditorium"]);
  const LANDMARK_DEST_CATS = new Set(["ward", "library", "lecture", "lounge", "gate", "dining", "pharmacy", "aed", "lab"]);
  const LANDMARK_UTIL_CAPS = {
    anchor: 4,
    cinema: 1,
    toilet: 1,
    accessible_toilet: 1,
    lift: 1,
    escalator: 1,
    stairs: 1,
    parking: 1,
    entrance: 2,
    exit: 2,
    transit: 2
  };
  const FLOOR_QUAL_RE = /\s*(?:\((?:lower|upper|ground|basement|mezzanine|level\s*[\w.-]+|fl\.?\s*[\w.-]+|mall|[glub]\d?)\b[^)]*\)|[-–—]\s*(?:lower|upper|ground|level\s*[\w.-]+|floor\s*[\w.-]+)\b.*)$/i;
  function normalizeLandmarkDedupKey(name, stripFloorQual) {
    let s = String(name || "").trim();
    if (stripFloorQual) {
      const stripped = s.replace(FLOOR_QUAL_RE, "").replace(/\s*\+\s*caf[eé]\s*$/i, "").trim();
      if (stripped.length >= 2) s = stripped;
    }
    return s.toLowerCase().replace(/\s+/g, " ").trim();
  }
  const MAP_FOCUS_UTIL_CAPS = {
    toilet: 2,
    accessible_toilet: 2,
    lift: 2,
    escalator: 2,
    stairs: 1,
    parking: 2,
    entrance: 3,
    exit: 2,
    transit: 2
  };

  function scoreMajorLandmark(rm, opts) {
    if (!rm) return 0;
    const cat = String(rm.category || "room").toLowerCase();
    if (cat === "shell" || cat === "corridor" || cat === "skybridge") return 0;
    const name = String(rm.name || rm.label || "").trim();
    if (!name) return 0;
    if (isNumberedRoom(rm)) return 18;
    if (/^(?:unit|kiosk|stall|bay|office)\s*#?\d+[a-z]?$/i.test(name)) return 20;

    const o = opts || {};
    let score = 34;
    if (LANDMARK_ANCHOR_CATS.has(cat)) score = 92;
    else if (cat === "entrance" || cat === "transit" || cat === "exit") {
      score = /^entrance(?:\s*\d+)?$/i.test(name) ? 58 : 76;
    } else if (cat === "parking") score = 72;
    else if (cat === "lift") score = 70;
    else if (cat === "escalator") score = 66;
    else if (cat === "accessible_toilet" || cat === "toilet") score = 64;
    else if (LANDMARK_DEST_CATS.has(cat)) score = 62;
    else if (cat === "stairs") score = 46;

    if (MAJOR_LANDMARK_NAME_RE.test(name)) score += 22;
    if (/\b(?:main|central|grand|north|south|east|west|atrium|plaza)\b/i.test(name) && (cat === "entrance" || cat === "lift" || cat === "escalator" || cat === "parking" || cat === "toilet" || cat === "accessible_toilet")) {
      score += 6;
    }

    let areaM2 = Number(rm.areaM2);
    if (!isFinite(areaM2) && Array.isArray(rm.polygon) && rm.polygon.length >= 4 && !isPointOnlyRoomVisual(rm, Boolean(o.isUnofficialAi))) {
      areaM2 = ringAreaM2(rm.polygon);
    }
    if (isFinite(areaM2) && areaM2 > 0) {
      if (areaM2 >= 1200) score += 28;
      else if (areaM2 >= 450) score += 18;
      else if (areaM2 >= 180) score += 9;
    }
    return score;
  }

  /**
   * Selects a balanced, deduped set of major landmarks & key facilities for a floor (or venue),
   * powering both the Floor Focus architectural overview and the Places drawer Key Landmarks strip.
   */
  function selectFloorMajorLandmarks(items, opts) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return [];
    const o = opts || {};
    const maxItems = Math.max(1, Number(o.maxItems) || 8);
    const minScore = isFinite(Number(o.minScore)) ? Number(o.minScore) : 56;
    const diverse = o.diverse !== false;
    const dedupeBaseName = Boolean(o.dedupeBaseName);
    const caps = o.utilCaps || LANDMARK_UTIL_CAPS;

    const scored = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it) continue;
      const sc = scoreMajorLandmark(it, o);
      if (sc <= 0) continue;
      const rawFlOrd = Number(it.floorOrder);
      const flStr = String(it.floor || "").toUpperCase();
      const flAbs = (it.floorOrder !== undefined && it.floorOrder !== null && isFinite(rawFlOrd))
        ? Math.abs(rawFlOrd)
        : (flStr === "U0" || !flStr ? 0 : (parseFloat(flStr.replace(/[^\d.]/g, "")) || 1));
      scored.push({ it, sc, flAbs, idx: i, cat: String(it.category || "room").toLowerCase() });
    }
    scored.sort((a, b) => (b.sc - a.sc) || (a.flAbs - b.flAbs) || (a.idx - b.idx));

    const out = [];
    const seenNames = new Set();
    const catCounts = new Map();
    const hasDuplicateName = (nmKey) => {
      if (seenNames.has(nmKey)) return true;
      if ((dedupeBaseName || diverse) && nmKey.length >= 6) {
        for (const prev of seenNames) {
          if (prev.length >= 6 && (nmKey.startsWith(prev + " ") || prev.startsWith(nmKey + " "))) return true;
        }
      }
      return false;
    };
    const tryAdd = (entry, requireMin, enforceCaps) => {
      if (out.length >= maxItems) return;
      if (requireMin && entry.sc < minScore) return;
      const nmKey = normalizeLandmarkDedupKey(entry.it.name || entry.it.label || "", dedupeBaseName);
      if (!nmKey || hasDuplicateName(nmKey)) return;
      if (diverse && enforceCaps) {
        const capKey = (entry.cat === "accessible_toilet") ? "toilet" : (entry.cat === "exit" ? "entrance" : entry.cat);
        if (Object.prototype.hasOwnProperty.call(caps, capKey)) {
          const cur = catCounts.get(capKey) || 0;
          if (cur >= caps[capKey]) return;
          catCounts.set(capKey, cur + 1);
        }
      }
      seenNames.add(nmKey);
      out.push(entry.it);
    };

    for (let i = 0; i < scored.length && out.length < maxItems; i++) tryAdd(scored[i], true, true);
    // Second pass: if diversity caps left empty slots while other high-scoring landmarks exist, fill cleanly
    if (out.length < maxItems) {
      for (let i = 0; i < scored.length && out.length < maxItems; i++) tryAdd(scored[i], true, false);
    }
    // Graceful fallback on boutique/small floors where few spots have explicit anchor categories
    const fallbackTarget = Math.min(maxItems, Math.min(6, list.length));
    if (out.length < fallbackTarget) {
      for (let i = 0; i < scored.length && out.length < fallbackTarget; i++) tryAdd(scored[i], false, false);
    }
    return out;
  }

  /**
   * O(1) Spatial-Hash Screen-Space Label Selector with 4-Tier Semantic Zoom & Adaptive Device Cap.
   * Ensures mega-venues (500-2,000+ rooms) never mount more than `maxLabels` DOM markers.
   */
  function selectVisibleIndoorLabels(rooms, opts) {
    const o = opts || {};
    const list = Array.isArray(rooms) ? rooms : [];
    const zoom = isFinite(Number(o.zoom)) ? Number(o.zoom) : 18.0;
    const zoomTier = getSemanticZoomTier(zoom);
    const projectFn = typeof o.project === "function" ? o.project : null;
    const vw = isFinite(Number(o.viewportWidth)) ? Number(o.viewportWidth) : 1200;
    const vh = isFinite(Number(o.viewportHeight)) ? Number(o.viewportHeight) : 800;
    const maxLabels = Math.max(8, Number(o.maxLabels) || 40);
    const cellSize = Math.max(24, Number(o.cellSize) || 48);
    const padPx = zoom >= 19 ? 2 : (zoom >= 18 ? 4 : 6);
    const selectedId = o.selectedRoomId || "";
    const targetCode = o.targetCode || "";
    const priorityCodes = o.priorityCodes instanceof Set ? o.priorityCodes : null;
    const poiFilterCat = o.poiFilterCat || "";
    const roomMatchesPoi = typeof o.roomMatchesPoi === "function" ? o.roomMatchesPoi : (() => false);
    const isUtilFn = typeof o.isUtil === "function" ? o.isUtil : (() => false);
    const isUnofficialAi = Boolean(o.isUnofficialAi);
    const isPitch3D = Boolean(o.isPitch3D);
    const isRouteFocus = Boolean(o.isRouteFocus);
    const majorLandmarksOnly = Boolean(o.majorLandmarksOnly);

    if (zoomTier === 0) {
      // Semantic Tier 0: Wing/Building titles only — EXCEPT compact point-only landmark arrival packs (0 shells, <= 20 spots)
      // so visitors zoomed out to see parking + walking cues still see their landmarks!
      const shells = [];
      for (let i = 0; i < list.length; i++) {
        const rm = list[i];
        if (!rm || rm.category !== "shell" || !Array.isArray(rm.centroid) || rm.centroid.length < 2) continue;
        shells.push({ rm, isShell: true });
      }
      if (shells.length > 0 || list.length > 20 || zoom < 12.5) {
        return { zoomTier: 0, items: shells.slice(0, 16), skippedByBudget: Math.max(0, shells.length - 16) };
      }
    }

    // In Floor Focus architectural mode, pre-select the floor's top major landmarks & key facilities
    // so small shops never clutter the floorplan while anchors, cinemas, food courts & lifts stay crisp.
    let majorKeepSet = null;
    if (majorLandmarksOnly) {
      const namedRooms = [];
      for (let i = 0; i < list.length; i++) {
        const rm = list[i];
        if (rm && rm.category !== "shell" && rm.category !== "corridor" && rm.name && Array.isArray(rm.centroid) && rm.centroid.length >= 2) {
          namedRooms.push(rm);
        }
      }
      if (namedRooms.length > maxLabels) {
        const picked = selectFloorMajorLandmarks(namedRooms, {
          maxItems: Math.max(maxLabels, 12),
          minScore: 56,
          diverse: true,
          utilCaps: MAP_FOCUS_UTIL_CAPS,
          isUnofficialAi
        });
        majorKeepSet = new Set(picked);
      } else if (namedRooms.length > 0) {
        // Compact floors (<= maxLabels rooms) keep all rooms cleanly instead of dropping tier-3 rooms at z=17.6
        majorKeepSet = new Set(namedRooms);
      }
    }

    const cands = [];
    const zoneAgg = new Map();
    let numRoomTotal = 0;
    for (let i = 0; i < list.length; i++) {
      const rm = list[i];
      if (!rm || rm.category === "shell" || rm.category === "corridor" || !rm.name || !Array.isArray(rm.centroid) || rm.centroid.length < 2) continue;
      const isRoutePri = Boolean(priorityCodes && rm.code && priorityCodes.has(String(rm.code).toUpperCase()));
      const isSel = Boolean((selectedId && rm.id === selectedId) || (targetCode && rm.code && targetCode === rm.code) || isRoutePri);
      const isPoiHit = Boolean(poiFilterCat && roomMatchesPoi(rm, poiFilterCat));
      const numCode = extractNumberedRoomCode(rm);
      const isNumRm = Boolean(numCode);
      if (isNumRm) {
        numRoomTotal++;
        if (rm.zone && zoom < 17.8) {
          let za = zoneAgg.get(rm.zone);
          if (!za) { za = { zone: rm.zone, color: rm.zoneColor || "", sx: 0, sy: 0, n: 0 }; zoneAgg.set(rm.zone, za); }
          za.sx += rm.centroid[0]; za.sy += rm.centroid[1]; za.n++;
          if (!za.color && rm.zoneColor) za.color = rm.zoneColor;
        }
        // Tier A (< 17.8): hide individual numbered rooms (replaced by clean Zone Summary Pills), unless selected/filtered
        if (!isSel && !isPoiHit && zoom < 17.8) continue;
      }
      if (majorKeepSet && !isSel && !isPoiHit && !majorKeepSet.has(rm)) continue;
      const lodTier = getRoomLodTier(rm);

      // Dynamic LOD filter: drop lower-priority tiers when zoomed out (unless selected, route-priority, active POI filter hit, major landmark, or numbered room micro-chip at >= 17.8!)
      const effTier = zoomTier === 0 ? 1 : zoomTier;
      const isRoomMicro = Boolean(isNumRm && !isSel && !isPoiHit && zoom >= 17.8 && zoom < 19.0);
      if (!isSel && !isPoiHit && !isRoomMicro && !(majorKeepSet && majorKeepSet.has(rm)) && lodTier > effTier) continue;

      let pt = null;
      if (projectFn) {
        try { pt = projectFn(rm.centroid); } catch (e) { pt = null; }
        if (pt && isFinite(pt.x) && isFinite(pt.y)) {
          // Fast viewport culling BEFORE sorting or allocating DOM
          if (!isSel && (pt.x < -100 || pt.x > vw + 100 || pt.y < -70 || pt.y > vh + 70)) continue;
        }
      }

      const catLow = String(rm.category || "room").toLowerCase();
      const hasRealPoly = hasRealUnitPolygon(rm, isUnofficialAi);
      const isFacility = FACILITY_CATS.has(catLow);
      // Real-polygon retail/dining/cafe/pharmacy units render clean in-unit typography (never floating dot/coffee icons!)
      const isInUnit = Boolean(hasRealPoly && !isFacility && !isRoomMicro);
      const isUtil = Boolean(!isInUnit && !isRoomMicro && isUtilFn(rm));
      const isPointPin = isRoomMicro ? false : isPointOnlyRoomVisual(rm, isUnofficialAi);

      let polyBox = null;
      let unitMaxWidthPx = 0;
      let isLargeUnit = false;
      if (isInUnit && projectFn) {
        polyBox = measurePolygonScreenBox(rm.polygon, projectFn);
        if (polyBox) {
          // Suppress labels on tiny zoomed-out polygons until user zooms closer (unless selected/route-priority/filter hit/major landmark)
          if (!isSel && !isPoiHit && !majorLandmarksOnly && (polyBox.w < 38 || polyBox.h < 18)) continue;
          unitMaxWidthPx = Math.max(40, Math.min(132, Math.round(polyBox.w * 0.84)));
          const isAnchorCat = (catLow === "anchor" || catLow === "cinema" || catLow === "department_store");
          isLargeUnit = Boolean(isAnchorCat || (polyBox.w >= 175 && polyBox.h >= 95));
        }
      }

      let prio = isRoomMicro ? 46 : (isPointPin ? 35 : 58);
      const isGenericEntrance = catLow === "entrance" && /^entrance(?:\s*\d+)?$/i.test(String(rm.name || "").trim());
      if (catLow === "anchor" || catLow === "cinema") prio = 78;
      else if (catLow === "entrance" || catLow === "transit") prio = isGenericEntrance ? 62 : 74;
      else if (catLow === "parking") prio = 68;
      else if (isUtil) prio = 56;
      else if (lodTier === 2) prio += 6;
      if (majorLandmarksOnly) {
        const lmScore = scoreMajorLandmark(rm, { isUnofficialAi });
        if (lmScore > prio) prio = Math.min(90, lmScore);
        if (isInUnit && lmScore >= 82) isLargeUnit = true;
      }
      if (isPoiHit) prio = 92;
      if (isSel) prio = 100;

      cands.push({ rm, pt, isSel, isPoiHit, isUtil, isPointPin, isInUnit, isLargeUnit, unitMaxWidthPx, isRoomMicro, shortLabel: isRoomMicro ? numCode : "", lodTier, prio });
    }

    // Tier A (< 17.8) Zone Summary Pills: auto-group dense numbered rooms into crisp color-coded zone badges
    if (zoom < 17.8 && zoneAgg.size > 0 && numRoomTotal >= 4) {
      let zIdx = 0;
      for (const za of zoneAgg.values()) {
        if (za.n < 2) continue;
        const cen = [Number((za.sx / za.n).toFixed(6)), Number((za.sy / za.n).toFixed(6))];
        let pt = null;
        if (projectFn) {
          try { pt = projectFn(cen); } catch (_e) { pt = null; }
          if (pt && isFinite(pt.x) && isFinite(pt.y) && (pt.x < -120 || pt.x > vw + 120 || pt.y < -80 || pt.y > vh + 80)) continue;
        }
        const shortZ = za.zone.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
        cands.push({
          rm: { id: "zpill_" + (zIdx++), name: shortZ + " · " + za.n, fullZone: za.zone, category: "zone", zoneColor: za.color, centroid: cen, roomCount: za.n },
          pt, isSel: false, isPoiHit: false, isUtil: false, isPointPin: false, isInUnit: false, isLargeUnit: false, unitMaxWidthPx: 0, isZonePill: true, isRoomMicro: false, shortLabel: "", lodTier: 1, prio: 84
        });
      }
    }

    const effMaxCap = (zoom >= 17.8 && numRoomTotal >= 12) ? Math.max(maxLabels, Math.min(96, maxLabels + 48)) : maxLabels;

    cands.sort((a, b) => b.prio - a.prio);

    // O(1) Spatial Hash Grid for collision culling (no O(N^2) pairwise scanning!)
    const grid = new Map();
    const chosen = [];
    let skippedByBudget = 0;

    const collidesGrid = (box) => {
      const gx0 = Math.floor(box[0] / cellSize), gx1 = Math.floor(box[2] / cellSize);
      const gy0 = Math.floor(box[1] / cellSize), gy1 = Math.floor(box[3] / cellSize);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const bucket = grid.get(gx + "," + gy);
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const b = bucket[k];
            if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) return true;
          }
        }
      }
      return false;
    };

    const insertGrid = (box) => {
      const gx0 = Math.floor(box[0] / cellSize), gx1 = Math.floor(box[2] / cellSize);
      const gy0 = Math.floor(box[1] / cellSize), gy1 = Math.floor(box[3] / cellSize);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gy = gy0; gy <= gy1; gy++) {
          const key = gx + "," + gy;
          let bucket = grid.get(key);
          if (!bucket) { bucket = []; grid.set(key, bucket); }
          bucket.push(box);
        }
      }
    };

    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (!c.isSel && !c.isPoiHit && chosen.length >= effMaxCap) {
        skippedByBudget = cands.length - i;
        break;
      }
      if (c.pt && isFinite(c.pt.x) && isFinite(c.pt.y)) {
        let w, h;
        if (c.isRoomMicro) {
          w = Math.max(20, String(c.shortLabel || "0").length * 7 + 10);
          h = 18;
        } else if (c.isZonePill) {
          w = Math.max(76, Math.min(180, Math.round(String(c.rm.name).length * 6.4 + 26)));
          h = 24;
        } else if (c.isUtil && !c.isSel) {
          w = 26; h = 26;
        } else if (c.isInUnit) {
          const naturalW = Math.round(String(c.rm.name).length * 6.0 + 10);
          w = c.unitMaxWidthPx > 0 ? Math.min(c.unitMaxWidthPx, Math.max(44, naturalW)) : Math.max(44, Math.min(124, naturalW));
          h = naturalW > w ? 27 : 18;
        } else {
          w = Math.max(46, Math.min(148, Math.round(String(c.rm.name).length * 6.5 + (c.isPointPin ? 24 : 14))));
          h = 21;
        }
        const utilZoomPad = (c.isUtil && !c.isSel && !c.isPoiHit && zoom < 17.4)
          ? (isRouteFocus ? (isPitch3D ? 24 : 18) : (isPitch3D ? 18 : 10))
          : padPx;
        const mPad = c.isRoomMicro ? 2 : utilZoomPad;
        const box = [c.pt.x - w / 2 - mPad, c.pt.y - h / 2 - mPad, c.pt.x + w / 2 + mPad, c.pt.y + h / 2 + mPad];
        if (!c.isSel && !c.isPoiHit && collidesGrid(box)) continue;
        insertGrid(box);
      }
      chosen.push(c);
    }

    return { zoomTier, items: chosen, totalInViewport: cands.length, skippedByBudget };
  }

  /**
   * Windowed list slice helper so 500-2,000+ venue spot lists never block the main thread.
   */
  function paginateSpotItems(items, limit) {
    const arr = Array.isArray(items) ? items : [];
    const lim = Math.max(10, Number(limit) || 40);
    const visible = arr.slice(0, lim);
    const remaining = Math.max(0, arr.length - visible.length);
    return { visible, total: arr.length, remaining, hasMore: remaining > 0 };
  }

  /**
   * Builds a lightweight venue manifest (metadata + floor index + default floor geometry only)
   * for lazy per-floor streaming on large multi-floor packs.
   */
  function buildPackManifest(pack, initialFloor, opts) {
    if (!pack || typeof pack !== "object") return null;
    const o = opts || {};
    const floors = Array.isArray(pack.indoorFloors) ? pack.indoorFloors : [];
    const reqFl = String(initialFloor || "U0").toUpperCase();
    const initialFloorObj = floors.find(f => String(f.floor || "").toUpperCase() === reqFl)
      || floors.find(f => String(f.floor || "").toUpperCase() === "U0")
      || floors[0]
      || null;
    const initialCode = initialFloorObj ? String(initialFloorObj.floor || "U0").toUpperCase() : "";

    const stubFloors = floors.map(fl => {
      const flCode = String(fl.floor || "U0").toUpperCase();
      if (flCode === initialCode) return fl;
      const roomCnt = Array.isArray(fl.rooms) ? fl.rooms.filter(r => r && r.category !== "shell" && r.category !== "corridor").length : 0;
      // Preserve lightweight building shell polygon(s) (~400 B each) on every lazy floor so
      // sanitizeImportedPack same-shell graph healing & routeInsideShell work immediately before room details stream!
      const shellRooms = Array.isArray(fl.rooms)
        ? fl.rooms.filter(r => r && String(r.category || "").toLowerCase() === "shell")
        : [];
      return {
        floor: fl.floor,
        label: fl.label,
        shortLabel: fl.shortLabel,
        order: fl.order,
        building: fl.building,
        lazy: true,
        roomCount: roomCnt,
        rooms: shellRooms
      };
    });

    const hasGraph = Array.isArray(pack.venueGraphs) && pack.venueGraphs.length > 0;
    const deferGraph = Boolean(o.deferGraph && hasGraph);
    const out = Object.assign({}, pack, {
      lazyFloors: floors.length > 1,
      loadedFloors: initialCode ? [initialCode] : [],
      indoorFloors: stubFloors
    });
    if (deferGraph) {
      out.lazyGraph = true;
      out.venueGraphs = [];
    }
    return out;
  }

  function extractGraphSlice(pack) {
    if (!pack || typeof pack !== "object") return null;
    return {
      ok: true,
      packId: pack.id,
      venueGraphs: Array.isArray(pack.venueGraphs) ? pack.venueGraphs : [],
      graphHealRev: Number(pack.graphHealRev || 0),
      ...(pack.routingContract ? { routingContract: pack.routingContract } : {})
    };
  }

  function extractFloorSlice(pack, floorCode) {
    if (!pack || !Array.isArray(pack.indoorFloors)) return null;
    const target = String(floorCode || "U0").toUpperCase();
    const fl = pack.indoorFloors.find(f => String(f.floor || "").toUpperCase() === target);
    if (!fl) return null;
    return {
      ok: true,
      packId: pack.id,
      floor: fl.floor,
      floorData: fl
    };
  }

  return {
    TIER1_CATS,
    TIER2_CATS,
    FACILITY_CATS,
    getDevicePerfBudget,
    getSemanticZoomTier,
    getRoomLodTier,
    isAxisAlignedSyntheticRect,
    isPointOnlyRoomVisual,
    hasRealUnitPolygon,
    extractNumberedRoomCode,
    isNumberedRoom,
    measurePolygonScreenBox,
    ringAreaM2,
    scoreMajorLandmark,
    selectFloorMajorLandmarks,
    buildFloorGeoJsonBundle,
    selectVisibleIndoorLabels,
    paginateSpotItems,
    buildPackManifest,
    extractFloorSlice,
    extractGraphSlice
  };
});
