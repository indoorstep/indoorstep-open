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

  /**
   * Finds 1-2 recognizable nearby retail/dining landmarks on the SAME floor within `maxRadiusM`
   * to turn abstract corridor vectors ("Walk SW 45m") into human mall guidance ("Pass McDonald's & Starbucks").
   */
  function findNearbyLandmarksForPoint(lat, lon, floor, allSpots, excludeLabels, maxRadiusM) {
    if (!isFinite(lat) || !isFinite(lon) || !Array.isArray(allSpots) || !allSpots.length) return [];
    const maxR = isFinite(Number(maxRadiusM)) ? Number(maxRadiusM) : 22;
    const targetFl = String(floor || "U0").toUpperCase();
    const excl = new Set((excludeLabels || []).map(x => String(x || "").trim().toLowerCase()).filter(Boolean));
    const GOOD_LANDMARK_CATS = new Set(["anchor", "cinema", "dining", "cafe", "shop", "pharmacy", "ward", "library", "lecture", "office", "service"]);
    const GENERIC_SKIP_RE = /^(?:main\s+entrance|entrance|exit|corridor|concourse|lift|elevator|stairs?|escalator|car\s*park|parking|toilet|restroom|washroom|transit)$/i;

    const hits = [];
    const seen = new Set();
    for (const sp of allSpots) {
      if (!sp) continue;
      if (sp.accessTier && String(sp.accessTier).toLowerCase() !== "public") continue;
      if (sp.blocked === true || sp.publicAccess === false) continue;
      if (/^(?:out_of_service|closed|restricted|unavailable|broken)$/i.test(String(sp.status || (sp.accessibility && sp.accessibility.status) || ""))) continue;
      if (sp.accessibility && sp.accessibility.publicAccess === false) continue;
      const cat = String(sp.category || "").toLowerCase();
      if (!GOOD_LANDMARK_CATS.has(cat)) continue;
      const lbl = String(sp.label || sp.name || "").trim();
      const low = lbl.toLowerCase();
      if (!lbl || lbl.length < 2 || excl.has(low) || seen.has(low) || GENERIC_SKIP_RE.test(lbl) || /\b(staff[\s-]?only|restricted|controlled\s+vault|plant\s+room|mep|back[\s-]?of[\s-]?house)\b/i.test(lbl)) continue;
      const spFl = String(sp.floor || floorOfCode(sp.code, "U0")).toUpperCase();
      if (spFl !== targetFl) continue;
      const sLat = Number(sp.lat), sLon = Number(sp.lon);
      if (!isFinite(sLat) || !isFinite(sLon)) continue;
      const d = haversineM(lat, lon, sLat, sLon);
      if (d <= maxR) {
        seen.add(low);
        const prio = (cat === "anchor" || cat === "cinema" || cat === "dining" || cat === "cafe") ? 0.78 : 1.0;
        hits.push({ label: lbl, category: cat, distM: d, score: d * prio });
      }
    }
    hits.sort((a, b) => a.score - b.score);
    return hits.slice(0, 2);
  }

  /**
   * Enriches an array of route steps with non-repeating `landmarkCue` hints (e.g. "Pass KFC" / "Near McDonald's & Starbucks").
   */
  function enrichRouteStepsWithLandmarks(steps, allSpots, excludeLabels) {
    if (!Array.isArray(steps) || !steps.length || !Array.isArray(allSpots) || !allSpots.length) return steps || [];
    const used = new Set((excludeLabels || []).map(x => String(x || "").trim().toLowerCase()).filter(Boolean));
    return steps.map((st, idx) => {
      if (!st || typeof st !== "object") return st;
      if (st.kind === "lift" || st.kind === "stairs" || st.kind === "escalator" || st.kind === "ramp") return st;
      const lat = isFinite(Number(st.lat)) ? Number(st.lat) : (st.to && isFinite(Number(st.to.lat)) ? Number(st.to.lat) : NaN);
      const lon = isFinite(Number(st.lon)) ? Number(st.lon) : (st.to && isFinite(Number(st.to.lon)) ? Number(st.to.lon) : NaN);
      const fl = String(st.floor || (st.to && st.to.floor) || floorOfCode(st.code, "U0")).toUpperCase();
      if (!isFinite(lat) || !isFinite(lon)) return st;
      const stepExclude = Array.from(used);
      const stTitleL = String(st.title || "").toLowerCase();
      const stToL = String((st.toPt && (st.toPt.note || st.toPt.label)) || st.toLabel || "").trim().toLowerCase();
      const stFromL = String((st.fromPt && (st.fromPt.note || st.fromPt.label)) || st.fromLabel || "").trim().toLowerCase();
      if (stToL) stepExclude.push(stToL);
      if (stFromL) stepExclude.push(stFromL);
      const near = findNearbyLandmarksForPoint(lat, lon, fl, allSpots, stepExclude, 24).filter(n => {
        const nl = String(n.label || "").trim().toLowerCase();
        if (!nl) return false;
        if (stTitleL && stTitleL.includes(nl)) return false;
        if (stToL && (stToL.includes(nl) || nl.includes(stToL))) return false;
        return true;
      });
      if (!near.length) return st;
      near.forEach(n => used.add(n.label.toLowerCase()));
      const names = near.map(n => n.label).join(" & ");
      const verb = (idx === steps.length - 1) ? "Near " : "Pass ";
      return Object.assign({}, st, { landmarkCue: verb + names, nearbyLandmarks: near.map(n => n.label) });
    });
  }

  return {
    classifyCurbsideSpot,
    classifyFoodSpot,
    groupFoodSpots,
    computeRealisticExitEta,
    buildDriverHandoff,
    findNearbyLandmarksForPoint,
    enrichRouteStepsWithLandmarks
  };
});
