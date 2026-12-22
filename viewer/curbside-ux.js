// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Curbside Pickup/Drop-Off, Realistic Exit ETA, Landmark Directions & Food Grouping
 * Zero-hallucination rule: Never claims a plain pedestrian gate is a verified cab bay;
 * distinguishes verified pickup bays, drop-off-only porches, auto stands, bike-taxis, and unlabelled exits.
 * Works in browsers (window.IndoorStepCurbside) and Node (CommonJS).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.IndoorStepCurbside = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const M_PER_DEG_LAT = 111319.49;

  function haversineM(lat1, lon1, lat2, lon2) {
    if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return Infinity;
    const mLon = M_PER_DEG_LAT * Math.cos(((lat1 + lat2) * 0.5) * Math.PI / 180);
    return Math.hypot((lat2 - lat1) * M_PER_DEG_LAT, (lon2 - lon1) * mLon);
  }

  function floorOfCode(code, fallback) {
    const m = String(code || "").match(/-([UD]\d+(?:\.5)?)(?::|$)/i);
    if (m) return m[1].toUpperCase();
    return fallback ? String(fallback).toUpperCase() : "U0";
  }

  function parseFloorNum(fl) {
    const s = String(fl || "U0").trim().toUpperCase();
    if (!s || s === "2D" || s === "G" || s === "U0") return 0;
    const m = s.match(/^([UD])(\d+(?:\.\d+)?)$/);
    return m ? (m[1] === "D" ? -parseFloat(m[2]) : parseFloat(m[2])) : 0;
  }

  /**
   * Classifies any spot's pickup/drop-off status honestly without inventing curbside attributes.
   */
  function classifyCurbsideSpot(spot) {
    if (!spot || typeof spot !== "object") {
      return { isCurbside: false, isPickup: false, isDropoffOnly: false, isGateFallback: false, kind: "other", attrs: [] };
    }
    const cat = String(spot.category || "").toLowerCase();
    const lbl = String(spot.label || spot.name || "").trim();
    const curb = (spot.curbside && typeof spot.curbside === "object") ? spot.curbside : null;
    const isDropCat = cat === "dropoff" || Boolean(curb && curb.dropoffOnly && !curb.pickupAllowed);
    const isAutoCat = cat === "auto_stand";
    const isBikeCat = cat === "bike_taxi";
    const isCabCat = cat === "cab_pickup" || cat === "taxi";
    const isVerifiedCurb = isDropCat || isAutoCat || isBikeCat || isCabCat || Boolean(curb);
    const isGate = !isVerifiedCurb && (cat === "entrance" || cat === "exit" || cat === "gate");

    const attrs = [];
    if (isDropCat) {
      attrs.push({ key: "dropoff_only", icon: "🚗", label: "Drop-Off Only", tone: "warn" });
    } else if (isAutoCat) {
      attrs.push({ key: "auto", icon: "🛺", label: "Auto / Taxi Stand", tone: "ok" });
    } else if (isBikeCat) {
      attrs.push({ key: "bike", icon: "🛵", label: "Bike-Taxi Pickup", tone: "ok" });
    } else if (isCabCat) {
      attrs.push({ key: "cab", icon: "🚕", label: "App Cab Pickup", tone: "ok" });
    } else if (isGate) {
      attrs.push({ key: "gate", icon: "🚪", label: "Exit / Gate · Check on-site cab signs", tone: "muted" });
    }

    if (curb) {
      if (curb.covered === true) attrs.push({ key: "covered", icon: "☔", label: "Covered", tone: "info" });
      if (Array.isArray(curb.modes)) {
        if (curb.modes.includes("valet") && !attrs.some(a => a.key === "valet")) {
          attrs.push({ key: "valet", icon: "🅿️", label: "Valet", tone: "info" });
        }
        if (curb.modes.includes("auto") && !isAutoCat) {
          attrs.push({ key: "auto", icon: "🛺", label: "Autos", tone: "ok" });
        }
        if (curb.modes.includes("cab") && !isCabCat && !isDropCat) {
          attrs.push({ key: "cab", icon: "🚕", label: "App Cabs", tone: "ok" });
        }
      }
    }
    if (spot.accessibility && spot.accessibility.stepFree === true) {
      attrs.push({ key: "step_free", icon: "♿", label: "Step-Free", tone: "ok" });
    }

    const kind = isDropCat ? "dropoff"
      : (isAutoCat ? "auto_stand"
      : (isBikeCat ? "bike_taxi"
      : (isCabCat ? "cab_pickup"
      : (isGate ? "gate" : "other"))));

    return {
      isCurbside: isVerifiedCurb || isGate,
      isVerifiedCurbside: isVerifiedCurb,
      isPickup: isCabCat || isAutoCat || isBikeCat || Boolean(curb && curb.pickupAllowed && !curb.dropoffOnly),
      isDropoffOnly: isDropCat,
      isGateFallback: isGate,
      kind,
      badge: isDropCat ? "Drop-Off Only"
        : (isAutoCat ? "Auto Stand"
        : (isBikeCat ? "Bike-Taxi"
        : (isCabCat ? "Cab Pickup"
        : (isGate ? "Exit Gate" : "")))),
      icon: isDropCat ? "🚗" : (isAutoCat ? "🛺" : (isBikeCat ? "🛵" : (isCabCat ? "🚕" : (isGate ? "🚪" : "📍")))),
      attrs,
      landmarkHint: (curb && curb.landmarkHint) ? String(curb.landmarkHint) : "",
      peakWaitNote: (curb && curb.peakWaitNote) ? String(curb.peakWaitNote) : "",
      gateName: (curb && curb.gateName) ? String(curb.gateName) : lbl
    };
  }

  /**
   * Classifies dining spots honestly without assuming standalone QSRs on other floors are inside a Food Court:
   * - "food_court": literal Food Court/Hall spot, explicit `foodStyle: "food_court"`, OR fast-food QSR on the SAME floor as a mapped Food Court.
   * - "fast_food": standalone fast-food/QSR outlets (or explicit `foodStyle: "fast_food"`) when NOT proven to be inside a Food Court.
   * - "cafe": cafes, coffee, tea/chai, bakeries, dessert/ice cream parlors.
   * - "sit_down": full-service dining / restaurants.
   */
  const FAST_FOOD_RE = /\b(?:subway|mcdonald|burger\s*king|kfc|taco\s*bell|domino|pizza\s*hut|popeyes|wendy|wow!?\s*momo|haldiram|faasos|behrouz|nando|five\s*guys|wingstop|leon|greggs|tortilla|chopstix)\b/i;
  const CAFE_RE = /\b(?:cafe|café|coffee|starbucks|costa|chai|tea|bakery|ice\s*cream|gelato|baskin|donut|doughnut|krispy|cinnabon|juice|boba|smoothie|samosa\s*party|third\s*wave|blue\s*tokai|ccd|tim\s*hortons|pret|patisserie|gelateria|churro|cookie|muffin|shake|barista)\b/i;

  function classifyFoodSpot(spot, foodCourtFloorsSet) {
    if (!spot || typeof spot !== "object") return "other";
    const cat = String(spot.category || "").toLowerCase();
    const lbl = String(spot.label || spot.name || "").trim();
    if (/\b(?:food\s*court|food\s*hall|dining\s*hall|eat\s*street)\b/i.test(lbl)) return "food_court";
    if (spot.foodStyle && /^(?:food_court|fast_food|cafe|sit_down)$/.test(String(spot.foodStyle))) {
      const explicitStyle = String(spot.foodStyle);
      if (explicitStyle === "food_court" && foodCourtFloorsSet && foodCourtFloorsSet.size > 0) {
        const fl = String(spot.floor || floorOfCode(spot.code, "") || "").toUpperCase();
        if (fl && !foodCourtFloorsSet.has(fl)) {
          return (cat === "cafe" || CAFE_RE.test(lbl)) ? "cafe" : (FAST_FOOD_RE.test(lbl) ? "fast_food" : "sit_down");
        }
      }
      return explicitStyle;
    }
    if (cat === "cafe" || CAFE_RE.test(lbl)) return "cafe";
    if (FAST_FOOD_RE.test(lbl)) {
      const fl = String(spot.floor || floorOfCode(spot.code, "") || "").toUpperCase();
      if (foodCourtFloorsSet && foodCourtFloorsSet.size > 0 && fl && foodCourtFloorsSet.has(fl)) {
        return "food_court";
      }
      return "fast_food";
    }
    if (cat === "dining" || cat === "food" || cat === "restaurant") return "sit_down";
    return "other";
  }

  function groupFoodSpots(spots) {
    const list = Array.isArray(spots) ? spots : [];
    // Detect which floor(s) actually have a mapped Food Court / Food Hall so standalone Ground Floor QSRs are never assumed to be inside a Level 2 Food Court.
    const fcFloors = new Set();
    for (const sp of list) {
      if (!sp || typeof sp !== "object") continue;
      const lbl = String(sp.label || sp.name || "").trim();
      if (/\b(?:food\s*court|food\s*hall|dining\s*hall|eat\s*street)\b/i.test(lbl)) {
        const fl = String(sp.floor || floorOfCode(sp.code, "") || "").toUpperCase();
        if (fl) fcFloors.add(fl);
      }
    }
    const foodCourt = [], fastFood = [], sitDown = [], cafes = [];
    for (const sp of list) {
      const st = classifyFoodSpot(sp, fcFloors);
      if (st === "food_court") foodCourt.push(sp);
      else if (st === "fast_food") fastFood.push(sp);
      else if (st === "cafe") cafes.push(sp);
      else if (st === "sit_down") sitDown.push(sp);
    }
    // Put literal "Food Court" spot at top of foodCourt group
    foodCourt.sort((a, b) => {
      const aMain = /\bfood\s*court\b/i.test(a.label || a.name || "") ? 0 : 1;
      const bMain = /\bfood\s*court\b/i.test(b.label || b.name || "") ? 0 : 1;
      return aMain - bMain;
    });
    return { foodCourt, fastFood, sitDown, cafes };
  }

  /**
   * Computes realistic indoor exit time to a pickup/exit gate including peak lift/escalator queue buffers
   * so shoppers don't book a cab from Floor 2 and get cancelled while waiting for a mall lift!
   */
  function computeRealisticExitEta(routeInfo) {
    const r = routeInfo || {};
    const distM = Math.max(0, Number(r.distanceM) || 0);
    const steps = Array.isArray(r.steps) ? r.steps : [];
    let liftTransitions = 0;
    let escTransitions = 0;
    let stairTransitions = 0;
    let floorsCrossed = 0;

    for (const st of steps) {
      const t = String((st && (st.edgeType || st.type || st.kind)) || "").toLowerCase();
      if (t === "lift" || t === "elevator") {
        liftTransitions++;
        floorsCrossed++;
      } else if (t === "escalator") {
        escTransitions++;
        floorsCrossed++;
      } else if (t === "stairs") {
        stairTransitions++;
        floorsCrossed++;
      }
    }
    if (!floorsCrossed && r.startFloor && r.endFloor) {
      floorsCrossed = Math.abs(parseFloorNum(r.endFloor) - parseFloorNum(r.startFloor));
    }

    // Walking inside a crowded mall with bags: ~1.10 m/s
    const walkSec = distM > 0 ? Math.round(distM / 1.10) : 30;
    // Realistic vertical transfer + weekend queue buffer
    const liftBufferMinSec = liftTransitions > 0 ? (45 + liftTransitions * 20) : 0;
    const liftBufferPeakSec = liftTransitions > 0 ? (90 + liftTransitions * 35) : 0;
    const escBufferMinSec = (escTransitions + stairTransitions) * 28;
    const escBufferPeakSec = (escTransitions + stairTransitions) * 45;
    // Security barricade / exit door walkout buffer
    const exitDoorSec = 25;

    const minSec = Math.max(45, walkSec + liftBufferMinSec + escBufferMinSec + exitDoorSec);
    const maxSec = Math.max(minSec + 30, walkSec + liftBufferPeakSec + escBufferPeakSec + exitDoorSec + 25);
    const minMin = Math.max(1, Math.round(minSec / 60));
    const maxMin = Math.max(minMin, Math.ceil(maxSec / 60));
    const rangeLabel = minMin === maxMin ? ("~" + minMin + " min") : ("~" + minMin + "–" + maxMin + " min");

    const startFl = String(r.startFloor || "").toUpperCase();
    const isMultiFloor = floorsCrossed > 0 || (startFl && startFl !== "U0" && startFl !== "2D");
    const lat = Number(r.lat), lon = Number(r.lon);
    const isSouthAsia = isFinite(lat) && isFinite(lon) && lat >= 6 && lat <= 36 && lon >= 68 && lon <= 98;
    const rideNoun = isSouthAsia ? "cab/auto" : "taxi / ride-share";
    const gndLbl = String(r.groundLabel || "Ground Floor (Fl G)").trim();
    let advice = "";
    let bookNow = false;
    if (isMultiFloor || minMin >= 3) {
      const queueHint = liftTransitions > 0 ? "incl. lift queue" : (escTransitions > 0 ? "incl. escalators" : "indoor walk");
      advice = r.isGateFallback
        ? ("Realistic exit time: " + rangeLabel + " (" + queueHint + ") — wait until " + gndLbl + " and check on-site signs for the " + rideNoun + " pickup bay.")
        : ("Realistic exit time: " + rangeLabel + " (" + queueHint + ") — wait until " + gndLbl + " before booking your ride to avoid waiting fees.");
      bookNow = false;
    } else {
      advice = r.isGateFallback
        ? ("Realistic exit time: " + rangeLabel + " to exit gate — follow on-site signs outside for the designated " + rideNoun + " pickup bay.")
        : ("Realistic exit time: " + rangeLabel + " — you're close enough to book your ride now.");
      bookNow = !r.isGateFallback;
    }

    return {
      walkSec,
      minSec,
      maxSec,
      minMin,
      maxMin,
      rangeLabel,
      floorsCrossed,
      liftTransitions,
      escTransitions,
      bookNow,
      advice
    };
  }

  /**
   * Evaluates a user's target boarding / clinic appointment / meeting time ("HH:MM")
   * against the route's realistic walking + vertical-transition buffer ETA.
   */
  function evaluateTargetTimeCountdown(targetHHMM, routeInfo, nowDate) {
    const raw = String(targetHHMM || "").trim();
    const m = raw.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const hh = parseInt(m[1], 10), mm = parseInt(m[2], 10);
    if (!isFinite(hh) || !isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;

    const now = (nowDate instanceof Date && isFinite(nowDate.getTime())) ? nowDate : new Date();
    const target = new Date(now.getTime());
    target.setHours(hh, mm, 0, 0);
    // If entered clock time is more than 90 minutes in the past today, assume next day (e.g. 00:30 flight)
    let diffMin = Math.round((target.getTime() - now.getTime()) / 60000);
    if (diffMin < -90) diffMin += 1440;

    const eta = computeRealisticExitEta(routeInfo || {});
    const walkMin = Math.max(1, Math.round((eta.walkSec || 60) / 60));
    const realisticMin = Math.max(walkMin, eta.maxMin || eta.minMin || walkMin);
    const bufferNote = eta.liftTransitions > 0
      ? "incl. lift wait"
      : (eta.escTransitions > 0 ? "incl. escalators" : "walk");
    const leaveInMin = diffMin - realisticMin;
    const targetLabel = String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");

    let status = "on_track";
    let badgeText = "";
    if (diffMin < 0) {
      status = "late";
      badgeText = "Target " + targetLabel + " passed " + Math.abs(diffMin) + " min ago · " + realisticMin + " min " + bufferNote;
    } else if (leaveInMin >= 5) {
      status = "on_track";
      badgeText = "On track · Leave in " + leaveInMin + " min (" + realisticMin + " min " + bufferNote + ")";
    } else if (leaveInMin >= 0) {
      status = "leave_now";
      badgeText = "Leave now · " + realisticMin + " min " + bufferNote + " (" + diffMin + " min to " + targetLabel + ")";
    } else {
      status = "tight";
      badgeText = "Tight · " + Math.abs(leaveInMin) + " min behind ideal departure (" + realisticMin + " min " + bufferNote + ")";
    }

    return {
      ok: true,
      targetLabel,
      minutesUntilTarget: diffMin,
      walkMin,
      realisticMin,
      leaveInMin,
      bufferNote,
      status,
      badgeText,
      eta
    };
  }

  /**
   * Builds driver-friendly curbside handoff links (WhatsApp message, Google Maps road pin, Uber deep link).
   * Always uses exact curbside road coordinates when available, NEVER building centroid!
   */
  function buildDriverHandoff(spot, venueName, opts) {
    const o = opts || {};
    const info = classifyCurbsideSpot(spot);
    const curb = (spot && spot.curbside && typeof spot.curbside === "object") ? spot.curbside : null;
    const lat = (curb && isFinite(Number(curb.roadLat))) ? Number(curb.roadLat) : Number(o.lat != null ? o.lat : (spot && spot.lat));
    const lon = (curb && isFinite(Number(curb.roadLon))) ? Number(curb.roadLon) : Number(o.lon != null ? o.lon : (spot && spot.lon));
    const hasCoords = isFinite(lat) && isFinite(lon);
    const vName = String(venueName || (spot && spot.building) || "the mall").trim();
    const spotLbl = String((spot && (spot.label || spot.name)) || info.gateName || "Main Entrance").trim();
    const nearLandmark = String(o.nearLandmark || info.landmarkHint || "").trim();
    const mapsUrl = hasCoords ? ("https://www.google.com/maps/search/?api=1&query=" + lat.toFixed(6) + "," + lon.toFixed(6)) : "";
    const nick = encodeURIComponent((vName + " - " + spotLbl).slice(0, 64));
    const isSeAsia = hasCoords && lat >= -12 && lat <= 22 && lon >= 94 && lon <= 142;
    const isIndonesia = hasCoords && lat >= -11 && lat <= 6 && lon >= 95 && lon <= 141;
    const uberUrl = (hasCoords && info.isVerifiedCurbside && info.isPickup && !isSeAsia)
      ? ("https://m.uber.com/ul/?action=setPickup&pickup[latitude]=" + lat.toFixed(6) + "&pickup[longitude]=" + lon.toFixed(6) + "&pickup[nickname]=" + nick)
      : "";
    const rideApps = [];
    if (hasCoords && info.isVerifiedCurbside && info.isPickup) {
      if (isSeAsia) {
        rideApps.push({ id: "grab", label: "Grab", icon: "\uD83D\uDE95", url: "https://r.grab.com/g/2-1" });
        if (isIndonesia) rideApps.push({ id: "gojek", label: "Gojek", icon: "\uD83D\uDEF5", url: "https://gojek.onelink.me/2351932542" });
      } else if (uberUrl) {
        rideApps.push({ id: "uber", label: "Uber", icon: "\uD83D\uDE95", url: uberUrl });
      }
    }

    const landmarkBit = nearLandmark ? (" (near " + nearLandmark + ")") : "";
    const msg = info.isDropoffOnly
      ? ("At " + vName + " — " + spotLbl + landmarkBit + " [Drop-Off Zone]. Pin: " + mapsUrl)
      : (info.isVerifiedCurbside
          ? ("I'm waiting at " + vName + " — " + spotLbl + landmarkBit + ". Drive pin: " + mapsUrl)
          : (o.taxiIntent === false
              ? ("I'm at " + vName + " — " + spotLbl + landmarkBit + ". Pin: " + mapsUrl)
              : ("I'm heading to " + vName + " — " + spotLbl + landmarkBit + " (please follow mall signs for exact cab pickup bay). Gate pin: " + mapsUrl)));

    return {
      spotLabel: spotLbl,
      venueName: vName,
      lat: hasCoords ? lat : null,
      lon: hasCoords ? lon : null,
      mapsDriveUrl: mapsUrl,
      uberPickupUrl: uberUrl,
      rideApps,
      driverMessage: msg,
      whatsappUrl: "https://wa.me/?text=" + encodeURIComponent(msg),
      isDropoffOnly: info.isDropoffOnly,
      isVerifiedCurbside: info.isVerifiedCurbside,
      info
    };
  }

  // =========================================================================
  // STRICT LANDMARK CERTAINTY + CORRIDOR LEFT/RIGHT HELPER
  // =========================================================================
  function isUncertainLandmarkSpot(sp) {
    if (!sp || typeof sp !== "object") return true;
    if (sp.approximate === true || sp.inferred === true || sp.estimated === true ||
        sp.synthetic === true || sp.unverified === true || sp.unmapped === true ||
        sp.coarse === true || sp.fallback === true || sp.guessed === true ||
        sp.unplaced === true || sp.isPlaceholder === true || sp.autoPlaced === true ||
        sp.unverifiedConnector === true || sp.estimatedLocation === true ||
        sp.inferredLocation === true || sp.needsReview === true || sp.unconfirmed === true ||
        sp.aiExtracted === true) {
      return true;
    }
    const conf = (sp.confidence !== undefined) ? Number(sp.confidence)
      : ((sp.geoConfidence !== undefined) ? Number(sp.geoConfidence)
      : ((sp.locationConfidence !== undefined) ? Number(sp.locationConfidence) : NaN));
    if (isFinite(conf) && conf < 0.85) return true;
    const st = String(sp.status || (sp.accessibility && sp.accessibility.status) || "").trim();
    if (st && /^(?:unofficial|unverified|draft|estimated|inferred|approximate|out_of_service|closed|restricted|unavailable|broken)$/i.test(st)) {
      return true;
    }
    const gSrc = String(sp.geometrySource || sp.placementSource || sp.source || "").trim();
    if (gSrc && /(?:inferred|centroid|synthetic|fallback|approx|guess|coarse|unverified|ai_est|point_only|ocr)/i.test(gSrc)) {
      return true;
    }
    const lblHint = String(sp.note || sp.label || sp.spot || "");
    if (/check\s+signs|\bapprox\.?\b|\bestimated\b/i.test(lblHint)) return true;
    return false;
  }

  function isPackUncertainForLandmarks(pk) {
    if (!pk || typeof pk !== "object") return false;
    const pkTrust = String(pk.trustStatus || "").trim().toLowerCase();
    const pkIssuer = String(pk.issuer || "").trim();
    const pkSector = String(pk.sector || "").trim().toLowerCase();
    const isOfficial = Boolean(
      pkTrust === "official" ||
      pk.official === true ||
      pk.verified === true ||
      /^case-study\.|^demo\.|^demo-|^official\./i.test(pkIssuer)
    );
    return Boolean(
      pk._privatePreview ||
      pk.personal_arrival ||
      pkSector === "personal_arrival" ||
      pk.aiGenerated === true ||
      (pkTrust && pkTrust !== "official") ||
      (/ai-(?:planner|unofficial)|osm-public/i.test(pkIssuer) && !isOfficial) ||
      (pk.aiProvenance && !isOfficial) ||
      (pk.aiProvenance && (pk.aiProvenance.campusExteriorOnly || pk.aiProvenance.packTier === "campus_exterior"))
    );
  }

  function segsIntersect2D(ax, ay, bx, by, cx, cy, dx, dy) {
    const orient = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
    const o1 = orient(ax, ay, bx, by, cx, cy);
    const o2 = orient(ax, ay, bx, by, dx, dy);
    const o3 = orient(cx, cy, dx, dy, ax, ay);
    const o4 = orient(cx, cy, dx, dy, bx, by);
    return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
  }

  function ptInPoly2D(px, py, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function segCrossesRing(aLon, aLat, bLon, bLat, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return false;
    if (ptInPoly2D((aLon + bLon) * 0.5, (aLat + bLat) * 0.5, ring)) return true;
    for (let i = 0; i < ring.length; i++) {
      const p1 = ring[i], p2 = ring[(i + 1) % ring.length];
      if (!Array.isArray(p1) || !Array.isArray(p2)) continue;
      if (segsIntersect2D(aLon, aLat, bLon, bLat, p1[0], p1[1], p2[0], p2[1])) return true;
    }
    return false;
  }

  function normLandmarkBase(s) {
    return String(s || "").trim().toLowerCase().replace(/\s*\([^)]*\)\s*$/, "").trim();
  }

  function isSpotNearMappedRoom(spObj, rm) {
    if (!spObj || !rm || !Array.isArray(rm.polygon) || rm.polygon.length < 3) return false;
    if (!isFinite(spObj.lat) || !isFinite(spObj.lon)) return false;
    if (ptInPoly2D(spObj.lon, spObj.lat, rm.polygon)) return true;
    let sumLon = 0, sumLat = 0, cnt = 0;
    for (const pt of rm.polygon) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      if (haversineM(spObj.lat, spObj.lon, pt[1], pt[0]) <= 12) return true;
      sumLon += pt[0]; sumLat += pt[1]; cnt++;
    }
    return cnt > 0 && haversineM(spObj.lat, spObj.lon, sumLat / cnt, sumLon / cnt) <= 15;
  }

  function buildMappedRoomHelper(rawRooms) {
    const passThroughCats = new Set(["shell", "corridor", "concourse", "atrium", "lobby", "walkway", "courtyard", "plaza"]);
    const mappedRooms = (Array.isArray(rawRooms) ? rawRooms : []).filter(
      r => r && Array.isArray(r.polygon) && r.polygon.length >= 3 && !passThroughCats.has(String(r.category || "").toLowerCase())
    );
    const findRoom = (spObj) => {
      if (!mappedRooms.length || !spObj) return null;
      const cL = spObj.code ? String(spObj.code).trim().toLowerCase() : "";
      const nL = normLandmarkBase(spObj.label || spObj.name || "");
      for (const rm of mappedRooms) {
        if (cL && rm.code && String(rm.code).trim().toLowerCase() === cL) {
          return isSpotNearMappedRoom(spObj, rm) ? rm : null;
        }
        const rName = normLandmarkBase(rm.name || rm.label || "");
        if (nL && rName && (rName === nL || (nL.length >= 4 && rName.length >= 4 && (rName.includes(nL) || nL.includes(rName))))) {
          if (isSpotNearMappedRoom(spObj, rm)) return rm;
        }
      }
      if (isFinite(spObj.lat) && isFinite(spObj.lon)) {
        for (const rm of mappedRooms) {
          if (ptInPoly2D(spObj.lon, spObj.lat, rm.polygon)) return rm;
        }
      }
      return null;
    };
    const isWallBlocked = (aLat, aLon, bLat, bLon, ignoreRooms) => {
      if (!mappedRooms.length) return false;
      for (const rm of mappedRooms) {
        if (ignoreRooms && ignoreRooms.includes(rm)) continue;
        if (segCrossesRing(aLon, aLat, bLon, bLat, rm.polygon)) return true;
      }
      return false;
    };
    return { mappedRooms, findRoom, isWallBlocked };
  }

  function projectSpotOntoCorridor(spLat, spLon, pathPts) {
    if (!Array.isArray(pathPts) || pathPts.length < 2) return null;
    const refLat = pathPts[0].lat;
    const mLat = 111320;
    const mLon = 111320 * Math.max(0.2, Math.cos((refLat * Math.PI) / 180));
    let totalLen = 0;
    const segLens = [];
    for (let i = 0; i < pathPts.length - 1; i++) {
      const a = pathPts[i], b = pathPts[i + 1];
      const len = Math.hypot((b.lon - a.lon) * mLon, (b.lat - a.lat) * mLat);
      segLens.push(len);
      totalLen += len;
    }
    if (totalLen < 5) return null;

    let best = null;
    let cumBefore = 0;
    for (let i = 0; i < pathPts.length - 1; i++) {
      const a = pathPts[i], b = pathPts[i + 1];
      const len = segLens[i];
      if (len < 1.5) { cumBefore += len; continue; }
      const vx = (b.lon - a.lon) * mLon;
      const vy = (b.lat - a.lat) * mLat;
      const wx = (spLon - a.lon) * mLon;
      const wy = (spLat - a.lat) * mLat;
      const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (len * len)));
      const px = vx * t, py = vy * t;
      const distM = Math.hypot(wx - px, wy - py);
      // 2D cross product: positive = LEFT of walking direction, negative = RIGHT
      const signedLatM = (vx * (wy - py) - vy * (wx - px)) / len;
      const fracAlong = (cumBefore + t * len) / totalLen;
      if (!best || distM < best.distM) {
        best = {
          distM,
          signedLatM,
          side: signedLatM >= 3.0 ? "left" : (signedLatM <= -3.0 ? "right" : ""),
          fracAlong,
          projLat: a.lat + (b.lat - a.lat) * t,
          projLon: a.lon + (b.lon - a.lon) * t
        };
      }
      cumBefore += len;
    }
    return best;
  }

  /**
   * Finds 1-2 recognizable nearby retail/dining landmarks on the SAME floor within `maxRadiusM`
   * to turn abstract corridor vectors ("Walk SW 45m") into human mall guidance ("Pass Zara on your left").
   * Fail-closed when pack/spot certainty, floor, or wall separation is uncertain.
   */
  function findNearbyLandmarksForPoint(lat, lon, floor, allSpots, excludeLabels, maxRadiusM, opts) {
    if (!isFinite(lat) || !isFinite(lon) || !Array.isArray(allSpots) || !allSpots.length) return [];
    const o = (opts && typeof opts === "object") ? opts : {};
    const maxR = isFinite(Number(maxRadiusM)) ? Number(maxRadiusM) : 22;
    const targetFl = String(floor || "U0").toUpperCase();
    const packUncertain = isPackUncertainForLandmarks(o.pack);
    const requireExplicitFloor = Boolean(o.requireExplicitFloor || o.pack);
    const targetBld = normLandmarkBase(o.building || o.wing || "");
    const excl = new Set();
    (excludeLabels || []).forEach(x => {
      const r = String(x || "").trim().toLowerCase();
      const b = normLandmarkBase(x);
      if (r) excl.add(r);
      if (b) excl.add(b);
    });
    const GOOD_LANDMARK_CATS = new Set(["anchor", "cinema", "dining", "cafe", "shop", "pharmacy", "ward", "library", "lecture", "office", "service"]);
    const GENERIC_SKIP_RE = /^(?:(?:north|south|east|west|main|central|side|rear|front|back|upper|lower|ground)\s+)?(?:corridor|concourse|junction|hallway|walkway|landing|lobby|atrium|entrance|exit|door|gate|lift|elevator|stairs?|escalator|car\s*park|parking|toilet|wc|restroom|washroom|transit|area|zone|connector)(?:\s*(?:#?\d+|[a-z]))?$/i;
    const GENERIC_PREFIX_RE = /^(?:corridor\b|concourse\b|junction\b|hallway\b|walkway\b|landing\b|staff\b|restricted\b|toilet\b|wc\b|restroom\b|washroom\b|parking\b|car\s*park\b|unit\s*\d+|shop\s*\d+|room\s*\d+|unnamed\b|unknown\b|floor\s*access\b)/i;

    const floorNameCounts = new Map();
    for (const sp of allSpots) {
      if (!sp) continue;
      const spFlRaw = sp.floor || (!requireExplicitFloor ? floorOfCode(sp.code, "U0") : floorOfCode(sp.code, ""));
      if (!spFlRaw || String(spFlRaw).toUpperCase() !== targetFl) continue;
      const b = normLandmarkBase(sp.label || sp.name || "");
      if (b) floorNameCounts.set(b, (floorNameCounts.get(b) || 0) + 1);
    }

    const roomHelper = buildMappedRoomHelper(o.floorRooms);
    const requireMappedRoom = Boolean(o.requireMappedRoom && roomHelper.mappedRooms.length >= 3);
    const pathPts = Array.isArray(o.corridorPts) && o.corridorPts.length >= 2 ? o.corridorPts : null;
    const isFinalStep = Boolean(o.isFinalStep);

    const hits = [];
    const seen = new Set();
    for (const sp of allSpots) {
      if (!sp) continue;
      if (sp.accessTier && String(sp.accessTier).toLowerCase() !== "public") continue;
      if (sp.blocked === true || sp.publicAccess === false) continue;
      if (sp.accessibility && sp.accessibility.publicAccess === false) continue;
      if (isUncertainLandmarkSpot(sp)) continue;
      const isSpotVerified = Boolean(sp.verified === true || sp.fixedPlaque === true || String(sp.status || "").toLowerCase() === "official");
      if (packUncertain && !isSpotVerified) continue;

      const cat = String(sp.category || "").toLowerCase();
      if (!GOOD_LANDMARK_CATS.has(cat)) continue;
      const lbl = String(sp.label || sp.name || "").trim();
      const low = lbl.toLowerCase();
      const base = normLandmarkBase(lbl);
      if (!lbl || lbl.length < 2 || excl.has(low) || excl.has(base) || seen.has(base)) continue;
      if (GENERIC_SKIP_RE.test(low) || GENERIC_PREFIX_RE.test(low) || /\b(staff[\s-]?only|restricted|controlled\s+vault|plant\s+room|mep|back[\s-]?of[\s-]?house)\b/i.test(lbl)) continue;
      if (requireExplicitFloor && (floorNameCounts.get(base) || 0) > 1) continue;

      const spFl = String(sp.floor || (!requireExplicitFloor ? floorOfCode(sp.code, "U0") : floorOfCode(sp.code, ""))).toUpperCase();
      if (!spFl || spFl !== targetFl) continue;
      const spBld = normLandmarkBase(sp.building || sp.wing || "");
      if (targetBld && spBld && targetBld !== spBld) continue;

      const sLat = Number(sp.lat), sLon = Number(sp.lon);
      if (!isFinite(sLat) || !isFinite(sLon)) continue;

      let d = haversineM(lat, lon, sLat, sLon);
      let refLat = lat, refLon = lon;
      let side = "";
      let polygonAnchored = false;

      if (pathPts && !isFinalStep) {
        const proj = projectSpotOntoCorridor(sLat, sLon, pathPts);
        if (!proj) continue;
        // Must sit beside the walked corridor (not behind origin or past destination)
        if (proj.fracAlong < 0.12 || proj.fracAlong > 0.92) continue;
        const maxCorridorR = Math.min(maxR, 16);
        if (proj.distM > maxCorridorR) continue;
        d = proj.distM;
        refLat = proj.projLat;
        refLon = proj.projLon;
        side = proj.side;
      } else if (d > maxR) {
        continue;
      }

      const spRoom = roomHelper.findRoom(sp);
      if (spRoom) polygonAnchored = true;
      if (requireMappedRoom && !spRoom && !isSpotVerified) continue;
      if (roomHelper.mappedRooms.length) {
        const refRoom = roomHelper.findRoom({ lat: refLat, lon: refLon });
        const ignore = [spRoom, refRoom].filter(Boolean);
        if (roomHelper.isWallBlocked(refLat, refLon, sLat, sLon, ignore)) continue;
      }

      seen.add(base);
      const prio = (cat === "anchor" || cat === "cinema" || cat === "dining" || cat === "cafe") ? 0.78 : 1.0;
      hits.push({
        label: lbl,
        category: cat,
        distM: d,
        side: (polygonAnchored || isSpotVerified) ? side : "",
        polygonAnchored,
        score: d * prio
      });
    }
    hits.sort((a, b) => a.score - b.score);
    return hits.slice(0, 2);
  }

  /**
   * Enriches an array of route steps with non-repeating `landmarkCue` hints
   * (e.g. "Pass Zara on your left" / "Pass KFC" / "Near McDonald's & Starbucks").
   * Fail-closed when pack/spot certainty or corridor wall separation is in doubt.
   */
  function enrichRouteStepsWithLandmarks(steps, allSpots, excludeLabels, opts) {
    if (!Array.isArray(steps) || !steps.length || !Array.isArray(allSpots) || !allSpots.length) return steps || [];
    const o = (opts && typeof opts === "object") ? opts : {};
    const pack = (o.pack && typeof o.pack === "object") ? o.pack : null;
    const allStops = Array.isArray(o.stops) ? o.stops : null;
    const floorRoomsByFloor = (o.floorRoomsByFloor && typeof o.floorRoomsByFloor === "object") ? o.floorRoomsByFloor : null;
    const used = new Set();
    (excludeLabels || []).forEach(x => {
      const r = String(x || "").trim().toLowerCase();
      const b = normLandmarkBase(x);
      if (r) used.add(r);
      if (b) used.add(b);
    });
    if (allStops) {
      allStops.forEach(pt => {
        const nm = normLandmarkBase((pt && (pt.note || pt.label || pt.name)) || "");
        if (nm) used.add(nm);
      });
    }

    return steps.map((st, idx) => {
      if (!st || typeof st !== "object") return st;
      if (st.kind === "lift" || st.kind === "stairs" || st.kind === "escalator" || st.kind === "ramp" || st.kind === "outdoor" || st.isOutdoor) return st;
      const lat = isFinite(Number(st.lat)) ? Number(st.lat) : (st.to && isFinite(Number(st.to.lat)) ? Number(st.to.lat) : (st.toPt && isFinite(Number(st.toPt.lat)) ? Number(st.toPt.lat) : NaN));
      const lon = isFinite(Number(st.lon)) ? Number(st.lon) : (st.to && isFinite(Number(st.to.lon)) ? Number(st.to.lon) : (st.toPt && isFinite(Number(st.toPt.lon)) ? Number(st.toPt.lon) : NaN));
      const fl = String(st.destFloor || st.floor || (st.to && st.to.floor) || floorOfCode(st.code, "U0")).toUpperCase();
      if (!isFinite(lat) || !isFinite(lon)) return st;
      if (st.toPt && isUncertainLandmarkSpot(st.toPt)) return st;

      const stepExclude = Array.from(used);
      const stTitleL = String(st.title || st.text || "").toLowerCase();
      const stToL = String((st.toPt && (st.toPt.note || st.toPt.label)) || st.toLabel || "").trim().toLowerCase();
      const stFromL = String((st.fromPt && (st.fromPt.note || st.fromPt.label)) || st.fromLabel || "").trim().toLowerCase();
      if (stToL) stepExclude.push(stToL);
      if (stFromL) stepExclude.push(stFromL);

      let corridorPts = null;
      if (allStops && isFinite(st.startStopIdx) && isFinite(st.endStopIdx) && st.endStopIdx > st.startStopIdx) {
        const sl = allStops.slice(Math.max(0, st.startStopIdx), Math.min(allStops.length, st.endStopIdx + 1))
          .filter(p => p && isFinite(p.lat) && isFinite(p.lon) && (!p.floor || String(p.floor).toUpperCase() === fl));
        if (sl.length >= 2) corridorPts = sl;
      } else if (st.fromPt && st.toPt && isFinite(st.fromPt.lat) && isFinite(st.fromPt.lon) && isFinite(st.toPt.lat) && isFinite(st.toPt.lon)) {
        corridorPts = [st.fromPt, st.toPt];
      }

      const flRooms = floorRoomsByFloor ? (floorRoomsByFloor[fl] || []) : (Array.isArray(o.floorRooms) ? o.floorRooms : []);
      const isFinalStep = idx === steps.length - 1;
      const near = findNearbyLandmarksForPoint(lat, lon, fl, allSpots, stepExclude, 24, {
        pack,
        requireExplicitFloor: Boolean(pack || o.requireExplicitFloor),
        building: (st.toPt && (st.toPt.building || st.toPt.wing)) || "",
        floorRooms: flRooms,
        requireMappedRoom: Boolean(o.requireMappedRoom || (flRooms && flRooms.length >= 3)),
        corridorPts,
        isFinalStep
      }).filter(n => {
        const nl = String(n.label || "").trim().toLowerCase();
        if (!nl) return false;
        if (stTitleL && stTitleL.includes(nl)) return false;
        if (stToL && (stToL.includes(nl) || nl.includes(stToL))) return false;
        return true;
      });
      if (!near.length) return st;
      near.forEach(n => used.add(normLandmarkBase(n.label)));

      let landmarkCue = "";
      if (isFinalStep) {
        landmarkCue = "Near " + near.map(n => n.label).join(" & ");
      } else if (near.length === 1 && near[0].side) {
        landmarkCue = "Pass " + near[0].label + " on your " + near[0].side;
      } else if (near.length >= 2 && near[0].side && !near[1].side) {
        landmarkCue = "Pass " + near[0].label + " on your " + near[0].side;
      } else {
        landmarkCue = "Pass " + near.map(n => n.label).join(" & ");
      }
      return Object.assign({}, st, {
        landmarkCue,
        nearbyLandmarks: near.map(n => n.label),
        landmarkSide: near[0].side || ""
      });
    });
  }

  return {
    classifyCurbsideSpot,
    classifyFoodSpot,
    groupFoodSpots,
    computeRealisticExitEta,
    evaluateTargetTimeCountdown,
    buildDriverHandoff,
    findNearbyLandmarksForPoint,
    enrichRouteStepsWithLandmarks
  };
});
