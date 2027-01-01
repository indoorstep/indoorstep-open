// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep RouteSession — Single Source of Truth for Routing Origin, Swap, GPS & Safety Invariants
 *
 * Eliminates scattered mutable-state collisions between boot deep-links, background GPS watch,
 * Directions UI display, Swap (⇅), URL history sync, and live safety outages (Avoid Stairs / Fire Evac).
 * Zero external dependencies — UMD for both browser (window.IndoorStepRouteSession) and Node tests.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepRouteSession = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  const EXPLICIT_ORIGIN_SOURCES = Object.freeze({
    deeplink: true,
    qr: true,
    nfc: true,
    photo: true,
    manual: true,
    car_park: true
  });

  const DEFAULT_MAX_GPS_ANCHOR_DIST_M = 2500;
  const DEFAULT_MAX_STALE_ORIGIN_DIST_M = 5000;

  function haversineMeters(lat1, lon1, lat2, lon2) {
    if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return Infinity;
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  /**
   * Returns true if a point represents an explicit user/deep-link/physical-scan origin
   * that background GPS must NEVER silently overwrite.
   */
  function isExplicitOrigin(pt) {
    if (!pt || pt._autoEntrance) return false;
    const via = String(pt.visitedVia || "").trim().toLowerCase();
    return Boolean(EXPLICIT_ORIGIN_SOURCES[via]);
  }

  /**
   * Hard Invariant #1: Background GPS watch may ONLY update origin (state.lastScan) when:
   *  1. The current origin is empty, GPS-derived, or auto-assumed (NEVER deeplink/manual/qr/nfc/photo/car_park), AND
   *  2. The GPS fix is within `maxDistM` (default 2,500 m) of the active route/venue context.
   */
  function canGpsOverwriteOrigin(curOrigin, gpsLat, gpsLon, activeRefPt, opts) {
    const o = opts || {};
    if (!isFinite(gpsLat) || !isFinite(gpsLon)) return false;
    // Hard Invariant #1: Explicit user origins (deeplink, manual, QR/NFC, photo, car_park) are NEVER overwritten by background GPS!
    if (isExplicitOrigin(curOrigin)) return false;
    const allowOriginWrite = Boolean(
      !curOrigin ||
      curOrigin.visitedVia === "gps" ||
      curOrigin._autoEntrance ||
      o.dirFromAssumed === true
    );
    if (!allowOriginWrite) return false;
    const maxDistM = (isFinite(o.maxDistM) && o.maxDistM > 0) ? o.maxDistM : DEFAULT_MAX_GPS_ANCHOR_DIST_M;
    if (activeRefPt && isFinite(activeRefPt.lat) && isFinite(activeRefPt.lon)) {
      const d = haversineMeters(gpsLat, gpsLon, activeRefPt.lat, activeRefPt.lon);
      if (d > maxDistM) return false;
    }
    return true;
  }

  /**
   * Hard Invariant #2: Single Read Rule for active route origin shared identically across
   * Directions UI (From box), URL/History serialization, and Swap (⇅).
   */
  function resolveDisplayOrigin(tripOrigin, lastScan, opts) {
    const o = opts || {};
    const maxGpsDriftM = (isFinite(o.maxGpsDriftM) && o.maxGpsDriftM > 0) ? o.maxGpsDriftM : DEFAULT_MAX_GPS_ANCHOR_DIST_M;
    if (tripOrigin && lastScan && lastScan.code !== tripOrigin.code) {
      const via = String(lastScan.visitedVia || "").trim().toLowerCase();
      if (via === "manual" || via === "deeplink") return tripOrigin;
      if (via === "gps" && isExplicitOrigin(tripOrigin)) return tripOrigin;
      if (via === "gps" && isFinite(lastScan.lat) && isFinite(lastScan.lon) && isFinite(tripOrigin.lat) && isFinite(tripOrigin.lon)) {
        if (haversineMeters(lastScan.lat, lastScan.lon, tripOrigin.lat, tripOrigin.lon) > maxGpsDriftM) {
          return tripOrigin;
        }
      }
    }
    return lastScan || tripOrigin || null;
  }

  /**
   * Hard Invariant #3: Swap (⇅) strictly reverses the exact displayed route endpoints
   * (`tripOrigin` preferred over any drifted background `lastScan`), tags both as explicit `"manual"`,
   * and reverses intermediate via stops without mutating the caller's array.
   */
  function computeSwapEndpoints(tripOrigin, lastScan, destination, vias) {
    const curFrom = tripOrigin || lastScan || null;
    const curTo = destination || null;
    if (!curFrom || !curTo) return { ok: false, reason: "missing_endpoints" };
    const nextFrom = Object.assign({}, curTo, { visitedVia: "manual" });
    delete nextFrom._autoEntrance;
    const nextTo = Object.assign({}, curFrom, { visitedVia: "manual" });
    delete nextTo._autoEntrance;
    const nextVias = Array.isArray(vias) ? (vias.length > 1 ? vias.slice().reverse() : vias.slice()) : [];
    return { ok: true, nextFrom: nextFrom, nextTo: nextTo, nextVias: nextVias };
  }

  /**
   * Hard Invariant #4: Cold-start deep-link stale-origin purge.
   * Whenever a deep-link did NOT resolve an explicit `from=` origin, clear any persisted
   * `lastScan` that sits > 5 km away from the deep-link destination so prior-session venues never leak.
   */
  function shouldClearStaleDistantOrigin(fromResolved, lastScan, target, maxDistM) {
    if (fromResolved) return false;
    if (!lastScan || !target) return false;
    if (!isFinite(lastScan.lat) || !isFinite(lastScan.lon) || !isFinite(target.lat) || !isFinite(target.lon)) return false;
    const lim = (isFinite(maxDistM) && maxDistM > 0) ? maxDistM : DEFAULT_MAX_STALE_ORIGIN_DIST_M;
    return haversineMeters(lastScan.lat, lastScan.lon, target.lat, target.lon) > lim;
  }

  /**
   * Hard Invariant #5: Pure route safety & geometric sanity auditor shared by runtime and launch gates.
   */
  function auditRouteSafetyInvariants(route, opts) {
    const o = opts || {};
    const violations = [];
    if (!route || !route.ok) return { ok: false, violations: ["route_not_ok"] };
    const steps = Array.isArray(route.steps) ? route.steps : [];
    const stops = Array.isArray(route.stops) ? route.stops : [];

    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (!s || !isFinite(s.lat) || !isFinite(s.lon) || (Math.abs(s.lat) < 0.0001 && Math.abs(s.lon) < 0.0001)) {
        violations.push("invalid_stop_coord_at_" + i);
      }
    }

    if (o.stepFree && route.accessibilityStatus !== "unavailable") {
      for (let i = 0; i < steps.length; i++) {
        const st = steps[i];
        if (!st) continue;
        const et = String(st.edgeType || st.kind || "").toLowerCase();
        const ek = String(st.edgeKind || "").toLowerCase();
        if (et === "stairs" || et === "steps" || et === "escalator" || ek === "stairs" || ek === "steps" || ek === "escalator") {
          violations.push("stepfree_leak_" + (et || ek) + "_at_" + i);
        }
      }
    }

    if (o.disableAllLifts) {
      for (let i = 0; i < steps.length; i++) {
        const st = steps[i];
        if (!st) continue;
        const et = String(st.edgeType || st.kind || "").toLowerCase();
        const ek = String(st.edgeKind || "").toLowerCase();
        if (et === "lift" || et === "elevator" || ek === "passenger_lift" || ek === "platform_lift" || ek === "lift") {
          violations.push("fire_evac_lift_leak_at_" + i);
        }
      }
    }

    if (o.forbidWallCuts) {
      for (let i = 0; i < steps.length; i++) {
        if (steps[i] && steps[i].piercesWall) violations.push("wall_cut_at_" + i);
      }
    }

    return { ok: violations.length === 0, violations: violations };
  }

  return {
    EXPLICIT_ORIGIN_SOURCES: EXPLICIT_ORIGIN_SOURCES,
    DEFAULT_MAX_GPS_ANCHOR_DIST_M: DEFAULT_MAX_GPS_ANCHOR_DIST_M,
    DEFAULT_MAX_STALE_ORIGIN_DIST_M: DEFAULT_MAX_STALE_ORIGIN_DIST_M,
    haversineMeters: haversineMeters,
    isExplicitOrigin: isExplicitOrigin,
    canGpsOverwriteOrigin: canGpsOverwriteOrigin,
    resolveDisplayOrigin: resolveDisplayOrigin,
    computeSwapEndpoints: computeSwapEndpoints,
    shouldClearStaleDistantOrigin: shouldClearStaleDistantOrigin,
    auditRouteSafetyInvariants: auditRouteSafetyInvariants
  };
});
