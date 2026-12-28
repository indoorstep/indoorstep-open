// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Commercial Revenue Layer & 3D Route Ergonomics Helper
 *
 * Dual-environment UMD module (Browser window.IndoorStepCommercial + Node module.exports):
 *   1. Featured Sponsor placements (Tier 1-3) with ethical tie-break boost
 *      (NEVER outranks an exact user store-name match; clearly badged "Sponsored")
 *   2. Vacant Units ("Unit To Let") leasing cards (area m2, frontage/depth, inquiry CTA)
 *   3. Smart active-route floor-pill filtering (highlights only floors touched by active route)
 *   4. Smooth 3D multi-floor camera transition helper for MapLibre GL
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepCommercial = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function isActiveWindow(item, nowMs) {
    if (!item || typeof item !== "object") return false;
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (item.startsAt) {
      const s = Date.parse(item.startsAt);
      if (Number.isFinite(s) && now < s) return false;
    }
    if (item.endsAt) {
      const e = Date.parse(item.endsAt);
      if (Number.isFinite(e) && now > e) return false;
    }
    return true;
  }

  function getActiveSponsors(pack, nowMs) {
    const raw = (pack && pack.commercial && Array.isArray(pack.commercial.sponsors))
      ? pack.commercial.sponsors
      : ((pack && pack.featuredSpot && pack.featuredSpot.code)
        ? [{
            spotId: pack.featuredSpot.code,
            tier: 1,
            badge: pack.featuredSpot.badge || "Featured",
            tagline: pack.featuredSpot.tagline || "",
            ctaLabel: pack.featuredSpot.ctaLabel || "",
            ctaUrl: pack.featuredSpot.ctaUrl || "",
            startsAt: pack.featuredSpot.startsAt,
            endsAt: pack.featuredSpot.endsAt
          }]
        : []);
    return raw
      .filter((s) => s && (s.spotId || s.unitId) && isActiveWindow(s, nowMs))
      .map((s) => ({
        spotId: String(s.spotId || s.unitId || "").trim(),
        unitId: s.unitId ? String(s.unitId).trim() : "",
        tier: Math.max(1, Math.min(3, Number(s.tier) || 2)),
        badge: String(s.badge || (Number(s.tier) === 1 ? "Main Sponsor" : "Sponsored")).slice(0, 32),
        tagline: String(s.tagline || "").slice(0, 140),
        ctaLabel: String(s.ctaLabel || "").slice(0, 40),
        ctaUrl: /^https?:\/\//i.test(String(s.ctaUrl || "")) ? String(s.ctaUrl).trim() : "",
        accentColor: /^#[0-9a-f]{3,8}$/i.test(String(s.accentColor || "")) ? String(s.accentColor) : "#2340EA"
      }))
      .sort((a, b) => a.tier - b.tier);
  }

  function getVacantUnits(pack) {
    const raw = (pack && pack.commercial && Array.isArray(pack.commercial.vacantUnits))
      ? pack.commercial.vacantUnits
      : [];
    return raw
      .filter((v) => v && (v.unitId || v.spotId || v.label))
      .map((v) => ({
        unitId: String(v.unitId || v.spotId || "").trim(),
        spotId: String(v.spotId || v.unitId || "").trim(),
        floor: String(v.floor || "U0").toUpperCase(),
        label: String(v.label || "Retail Unit To Let").slice(0, 80),
        areaSqM: Number.isFinite(Number(v.areaSqM)) ? Math.round(Number(v.areaSqM)) : null,
        frontageM: Number.isFinite(Number(v.frontageM)) ? Number(Number(v.frontageM).toFixed(1)) : null,
        depthM: Number.isFinite(Number(v.depthM)) ? Number(Number(v.depthM).toFixed(1)) : null,
        rentHint: String(v.rentHint || "").slice(0, 60),
        inquiryUrl: /^https?:\/\//i.test(String(v.inquiryUrl || "")) ? String(v.inquiryUrl).trim() : "",
        inquiryEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.inquiryEmail || "")) ? String(v.inquiryEmail).trim() : "",
        status: /^(available|under_offer|coming_soon)$/i.test(String(v.status || "")) ? String(v.status).toLowerCase() : "available"
      }));
  }

  function findSponsorForSpot(pack, spot, nowMs) {
    if (!pack || !spot) return null;
    const list = getActiveSponsors(pack, nowMs);
    if (!list.length) return null;
    const keys = [spot.code, spot.id, spot.roomId, spot.unitId, spot.spot].filter(Boolean).map((k) => String(k).toLowerCase());
    const direct = list.find((s) => keys.includes(s.spotId.toLowerCase()) || (s.unitId && keys.includes(s.unitId.toLowerCase())));
    if (direct) return direct;
    // Fallback: resolve room label -> pack spot code if room polygon uses a different UUID than spot.code
    const nm = String(spot.label || spot.name || "").trim().toLowerCase();
    if (nm && Array.isArray(pack.spots)) {
      const matchedSpot = pack.spots.find((p) => p && String(p.label || p.name || "").trim().toLowerCase() === nm);
      if (matchedSpot) {
        const mKeys = [matchedSpot.code, matchedSpot.id, matchedSpot.unitId, matchedSpot.spot].filter(Boolean).map((k) => String(k).toLowerCase());
        return list.find((s) => mKeys.includes(s.spotId.toLowerCase()) || (s.unitId && mKeys.includes(s.unitId.toLowerCase()))) || null;
      }
    }
    return null;
  }

  function findVacantForSpot(pack, spot) {
    if (!pack || !spot) return null;
    const list = getVacantUnits(pack);
    if (!list.length) return null;
    const keys = [spot.code, spot.id, spot.roomId, spot.unitId, spot.spot].filter(Boolean).map((k) => String(k).toLowerCase());
    const direct = list.find((v) => keys.includes(v.spotId.toLowerCase()) || keys.includes(v.unitId.toLowerCase()));
    if (direct) return direct;
    const nm = String(spot.label || spot.name || "").trim().toLowerCase();
    if (nm) {
      const byLbl = list.find((v) => v.label && v.label.trim().toLowerCase() === nm);
      if (byLbl) return byLbl;
      if (Array.isArray(pack.spots)) {
        const matchedSpot = pack.spots.find((p) => p && String(p.label || p.name || "").trim().toLowerCase() === nm);
        if (matchedSpot) {
          const mKeys = [matchedSpot.code, matchedSpot.id, matchedSpot.unitId, matchedSpot.spot].filter(Boolean).map((k) => String(k).toLowerCase());
          return list.find((v) => mKeys.includes(v.spotId.toLowerCase()) || mKeys.includes(v.unitId.toLowerCase())) || null;
        }
      }
    }
    return null;
  }

  /**
   * Ethical search tie-breaker:
   *  - Exact name matches ALWAYS stay on top (never pushed down by sponsors)
   *  - Among similar category/partial matches, Tier 1 > Tier 2 > Tier 3 > organic
   */
  function sortSearchResultsWithSponsors(items, query, pack, nowMs) {
    if (!Array.isArray(items) || items.length < 2) return items || [];
    const sponsors = getActiveSponsors(pack, nowMs);
    if (!sponsors.length) return items;
    const q = String(query || "").trim().toLowerCase();
    const byKey = new Map();
    for (const s of sponsors) {
      byKey.set(s.spotId.toLowerCase(), s);
      if (s.unitId) byKey.set(s.unitId.toLowerCase(), s);
    }
    const getSponsor = (it) => {
      const ks = [it.code, it.id, it.unitId, it.spot].filter(Boolean).map((x) => String(x).toLowerCase());
      for (const k of ks) if (byKey.has(k)) return byKey.get(k);
      return null;
    };
    const isExact = (it) => {
      if (!q) return false;
      const lbl = String(it.label || it.name || "").trim().toLowerCase();
      return lbl === q || lbl.startsWith(q + " ");
    };
    return items.slice().sort((a, b) => {
      const exA = isExact(a) ? 1 : 0;
      const exB = isExact(b) ? 1 : 0;
      if (exA !== exB) return exB - exA;
      const sa = Number.isFinite(a.score) ? a.score : 0;
      const sb = Number.isFinite(b.score) ? b.score : 0;
      // Only break ties within close relevance band (<= 15 score delta) so relevance always wins
      if (Math.abs(sa - sb) > 15) return sb - sa;
      const spA = getSponsor(a);
      const spB = getSponsor(b);
      const tA = spA ? spA.tier : 9;
      const tB = spB ? spB.tier : 9;
      if (tA !== tB) return tA - tB;
      return sb - sa;
    });
  }

  /**
   * Compute the ordered distinct floors involved in an active multi-floor route,
   * allowing the mobile floor switcher to highlight/focus only active route levels.
   */
  function getActiveRouteFloors(routeResult) {
    if (!routeResult || typeof routeResult !== "object") return [];
    const seen = new Set();
    const out = [];
    const push = (fl) => {
      const k = String(fl || "").trim().toUpperCase();
      if (k && /^[UD]\d+(?:\.\d+)?$/.test(k) && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    };
    if (Array.isArray(routeResult.steps)) {
      for (const st of routeResult.steps) {
        if (st && st.floor) push(st.floor);
        if (st && st.fromFloor) push(st.fromFloor);
        if (st && st.toFloor) push(st.toFloor);
      }
    }
    if (Array.isArray(routeResult.path)) {
      for (const n of routeResult.path) if (n && n.floor) push(n.floor);
    }
    return out;
  }

  /**
   * Smooth 3D floor-transition camera choreography for MapLibre GL:
   * tilts into 3D perspective around the vertical shaft (lift/stairs/escalator),
   * transitions floor layer, and eases into the destination floor view.
   */
  function animateFloorTransition3D(map, opts) {
    if (!map || typeof map.easeTo !== "function") return;
    const o = opts && typeof opts === "object" ? opts : {};
    const reduced = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      if (typeof o.onSwitchFloor === "function") o.onSwitchFloor();
      return;
    }
    const targetCenter = (Array.isArray(o.shaftCoord) && o.shaftCoord.length >= 2) ? o.shaftCoord : map.getCenter();
    const curZoom = map.getZoom ? map.getZoom() : 18;
    const curPitch = map.getPitch ? map.getPitch() : 0;
    const targetPitch = Math.max(48, Math.min(62, curPitch < 35 ? 54 : curPitch));
    const liftZoom = Math.max(16.8, Math.min(18.6, curZoom - 0.55));
    try {
      map.easeTo({
        center: targetCenter,
        zoom: liftZoom,
        pitch: targetPitch,
        duration: 420,
        essential: true
      });
      setTimeout(() => {
        if (typeof o.onSwitchFloor === "function") o.onSwitchFloor();
        if (Array.isArray(o.destCoord) && o.destCoord.length >= 2) {
          map.easeTo({
            center: o.destCoord,
            zoom: Math.max(curZoom, 18.2),
            pitch: o.keep3d ? targetPitch : Math.max(curPitch, 32),
            duration: 520,
            essential: true
          });
        }
      }, 440);
    } catch (_e) {
      if (typeof o.onSwitchFloor === "function") o.onSwitchFloor();
    }
  }

  return {
    getActiveSponsors,
    getVacantUnits,
    findSponsorForSpot,
    findVacantForSpot,
    sortSearchResultsWithSponsors,
    getActiveRouteFloors,
    animateFloorTransition3D
  };
}));
