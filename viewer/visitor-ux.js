// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Visitor Experience Helpers (100% Offline · Zero Dependencies)
 * Shared between browser (web/app.html, mobile-offline.html) and Node unit tests.
 *
 * Powers:
 *  - #1 Multi-Stop Errand Order Optimizer (3D walking distance + floor-hop penalty)
 *  - #2 Live Opening-Hours Parser & Open/Closing-Soon/Closed Badges (+ ETA arrival check)
 *  - #3/#4 Overshoot Confidence Landmark Cues ("If you reach X, you went too far")
 *  - #5 Zero-Account "Meet Me Here" Friendly Share Builder
 *  - #9 Enhanced "Remember My Car" (Bay Note + Local-Only 24h Pillar Photo + Pay Station Matcher)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepVisitorUX = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CAR_PHOTO_KEY = "indoorstep_car_photo_v1";
  const CAR_PHOTO_TTL_MS = 24 * 60 * 60 * 1000;
  const MAX_CAR_PHOTO_CHARS = 180000; // ~135 KB compressed JPEG max

  const DAY_MAP = {
    su: 0, sun: 0, sunday: 0,
    mo: 1, mon: 1, monday: 1,
    tu: 2, tue: 2, tues: 2, tuesday: 2,
    we: 3, wed: 3, weds: 3, wednesday: 3,
    th: 4, thu: 4, thur: 4, thurs: 4, thursday: 4,
    fr: 5, fri: 5, friday: 5,
    sa: 6, sat: 6, saturday: 6
  };

  function haversineM(lat1, lon1, lat2, lon2) {
    if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return 0;
    const R = 6371008.8;
    const toR = Math.PI / 180;
    const dLat = (lat2 - lat1) * toR;
    const dLon = (lon2 - lon1) * toR;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function bearingDeg(lat1, lon1, lat2, lon2) {
    const toR = Math.PI / 180;
    const p1 = lat1 * toR, p2 = lat2 * toR;
    const dL = (lon2 - lon1) * toR;
    const y = Math.sin(dL) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
    return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
  }

  function angleDiffDeg(a, b) {
    const d = Math.abs(((a - b) + 540) % 360 - 180);
    return d;
  }

  function parseFloorNum(fl) {
    const s = String(fl || "U0").trim().toUpperCase();
    const m = s.match(/^([UD])(\d+(?:\.\d+)?)$/);
    if (!m) {
      const m2 = s.match(/^B(\d+(?:\.\d+)?)$/);
      if (m2) return -parseFloat(m2[1]);
      if (s === "G" || s === "GF" || s === "L0" || s === "0") return 0;
      const n = parseFloat(s);
      return isFinite(n) ? n : 0;
    }
    const v = parseFloat(m[2]);
    return m[1] === "D" ? -v : v;
  }

  // =========================================================================
  // #2 LIVE OPENING HOURS PARSER & BADGE EVALUATOR
  // =========================================================================
  function parseClockMinutes(tok) {
    const m = String(tok || "").trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = m[2] ? parseInt(m[2], 10) : 0;
    const ap = m[3] || "";
    if (min < 0 || min > 59 || h < 0 || h > 24) return null;
    if (ap === "am") {
      if (h === 12) h = 0;
    } else if (ap === "pm") {
      if (h < 12) h += 12;
    }
    return h * 60 + min;
  }

  function fmtHHMM(totalMin) {
    const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    return hh + ":" + mm;
  }

  function expandDayExpr(expr) {
    const s = String(expr || "").trim().replace(/^[:;\s]+|[:;\s]+$/g, "").toLowerCase();
    if (!s || /^(daily|every\s*day|all\s*week|open\s*daily|mo\s*[-–—]\s*su|sun\s*[-–—]\s*sat)$/.test(s)) {
      return [0, 1, 2, 3, 4, 5, 6];
    }
    if (/^weekdays?$/.test(s)) return [1, 2, 3, 4, 5];
    if (/^weekends?$/.test(s)) return [0, 6];
    const days = new Set();
    const parts = s.split(/[&,\/]+/);
    for (const part of parts) {
      const p = part.trim().replace(/^[:.\s]+|[:.\s]+$/g, "");
      if (!p) continue;
      const rng = p.split(/\s*(?:[-–—]|\bto\b)\s*/);
      if (rng.length === 2 && DAY_MAP[rng[0]] !== undefined && DAY_MAP[rng[1]] !== undefined) {
        let cur = DAY_MAP[rng[0]];
        const end = DAY_MAP[rng[1]];
        for (let k = 0; k < 7; k++) {
          days.add(cur);
          if (cur === end) break;
          cur = (cur + 1) % 7;
        }
      } else if (DAY_MAP[p] !== undefined) {
        days.add(DAY_MAP[p]);
      }
    }
    return Array.from(days);
  }

  function evaluateOpeningHours(hoursStr, nowDate, etaMin, tzOffsetMin) {
    const raw = String(hoursStr || "").trim();
    if (!raw) return null;
    if (/^(?:24\s*\/\s*7|24\s*h(?:ours?|rs?)?|open\s*24\s*h(?:ours?)?|always\s*open)$/i.test(raw)) {
      return {
        status: "open",
        tone: "open",
        label: "Open 24h",
        shortLabel: "24h",
        closesAt: "",
        opensAt: "",
        closedBeforeArrival: false,
        warnText: "",
        raw
      };
    }

    const baseNow = nowDate instanceof Date ? nowDate : new Date();
    let today, nowMin;
    if (isFinite(Number(tzOffsetMin)) && tzOffsetMin !== null && tzOffsetMin !== undefined && tzOffsetMin !== "") {
      const shifted = new Date(baseNow.getTime() + Number(tzOffsetMin) * 60000);
      today = shifted.getUTCDay();
      nowMin = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
    } else {
      today = baseNow.getDay();
      nowMin = baseNow.getHours() * 60 + baseNow.getMinutes();
    }
    const yesterday = (today + 6) % 7;
    const etaM = Math.max(0, Math.round(Number(etaMin) || 0));
    const arrMin = nowMin + etaM;

    // Split clauses like "Mon-Sat 09:00-21:00, Sun 11:00-17:00" or "Mo-Fr 09:00-13:00,14:00-18:00; We off"
    // Preserve intra-clause comma day lists like "Mo,We,Fr 09:00-17:00" while splitting independent clauses
    const rawClauses = raw.split(/[;]+/).map(c => c.trim()).filter(Boolean);
    const clauses = [];
    for (const rc of rawClauses) {
      // Split on commas that start a new day/closed/time clause
      const sub = rc.split(/,(?=\s*(?:closed\b|off\b|daily\b|weekdays?\b|weekends?\b|every\s*day\b|(?:su|sun|sunday|mo|mon|monday|tu|tue|tues|tuesday|we|wed|weds|wednesday|th|thu|thur|thurs|thursday|fr|fri|friday|sa|sat|saturday)\b(?:\s*[-–—:,]|\s+\d|\s+(?:closed|off))|\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[-–—]))/i);
      let lastDays = null;
      for (const piece of sub) {
        const p = piece.trim();
        if (!p) continue;
        // Inherit day list for split-shift time continuation like "Mo-Fr 09:00-13:00, 14:00-18:00"
        if (/^\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[-–—]\s*\d{1,2}/i.test(p) && lastDays) {
          clauses.push({ text: p, inheritedDays: lastDays });
        } else {
          const dm = p.match(/^([^0-9]+?)\s*(?:\d|\bclosed\b|\boff\b)/i);
          if (dm && !/\b(?:closed|off)\b/i.test(dm[1])) {
            const parsedD = expandDayExpr(dm[1]);
            if (parsedD.length) lastDays = parsedD;
          }
          clauses.push({ text: p, inheritedDays: null });
        }
      }
    }

    // Build per-day open shift schedules in clause order so explicit later "Wed closed" overrides earlier "Mon-Sat 09:00-18:00"
    // and multiple clauses for the same day accumulate split shifts!
    const shiftsByDay = [[], [], [], [], [], [], []];
    const dayTouchedOpen = [false, false, false, false, false, false, false];
    let parsedAnyRule = false;

    for (const item of clauses) {
      const cl = item.text;
      if (/\b(?:closed|off)\b/i.test(cl)) {
        const dayOnly = cl.replace(/\b(?:closed|off)\b/ig, "").replace(/[:,\s]+/g, " ").trim();
        const ds = dayOnly ? expandDayExpr(dayOnly) : [];
        if (ds.length) {
          parsedAnyRule = true;
          for (const d of ds) {
            shiftsByDay[d] = [];
            dayTouchedOpen[d] = false;
          }
        }
        continue;
      }
      const m = cl.match(/^(.*?)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[-–—]\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i);
      if (!m) continue;
      const openM = parseClockMinutes(m[2]);
      const closeM = parseClockMinutes(m[3]);
      if (openM === null || closeM === null) continue;
      const dayPart = m[1].trim().replace(/[:;\s]+$/, "");
      const days = dayPart ? expandDayExpr(dayPart) : (item.inheritedDays || [0, 1, 2, 3, 4, 5, 6]);
      if (!days.length) continue;
      parsedAnyRule = true;
      for (const d of days) {
        shiftsByDay[d].push({ openM, closeM });
        dayTouchedOpen[d] = true;
      }
    }
    if (!parsedAnyRule) return null;

    const buildOpenRes = (openM, closeM, effCloseM, curNow, curArr) => {
      const minsLeft = effCloseM - curNow;
      const closesAt = fmtHHMM(closeM);
      const closedBeforeArrival = Boolean(etaM > 0 && curArr >= effCloseM);
      if (minsLeft <= 30) {
        return {
          status: "closing_soon",
          tone: "soon",
          label: "Closes " + closesAt,
          shortLabel: "Closes " + closesAt,
          closesAt,
          opensAt: fmtHHMM(openM),
          minsLeft,
          closedBeforeArrival,
          warnText: closedBeforeArrival
            ? ("Closes at " + closesAt + " — may be closed by the time you arrive.")
            : ("Closing soon at " + closesAt + " (" + minsLeft + " min left)."),
          raw
        };
      }
      return {
        status: "open",
        tone: "open",
        label: "Open · " + closesAt,
        shortLabel: "Open",
        closesAt,
        opensAt: fmtHHMM(openM),
        minsLeft,
        closedBeforeArrival,
        warnText: closedBeforeArrival ? ("Closes at " + closesAt + " before your estimated arrival.") : "",
        raw
      };
    };

    // 1. Check yesterday's overnight spillover shifts (e.g. Fri 18:00-02:00 checked Sat 00:30)
    for (const sh of shiftsByDay[yesterday]) {
      if (sh.closeM <= sh.openM && nowMin < sh.closeM) {
        return buildOpenRes(sh.openM, sh.closeM, sh.closeM, nowMin, arrMin);
      }
    }

    // 2. Check all of today's shifts (supports split shifts like 09:00-13:00 & 14:00-18:00 and overnight shifts starting today)
    const todayShifts = shiftsByDay[today].slice().sort((a, b) => a.openM - b.openM);
    for (const sh of todayShifts) {
      const effClose = sh.closeM <= sh.openM ? sh.closeM + 1440 : sh.closeM;
      if (nowMin >= sh.openM && nowMin < effClose) {
        return buildOpenRes(sh.openM, sh.closeM, effClose, nowMin, arrMin);
      }
    }

    // 3. Not open right now — check if another shift opens later today
    const nextToday = todayShifts.find(sh => sh.openM > nowMin);
    if (nextToday) {
      const opensAt = fmtHHMM(nextToday.openM);
      return {
        status: "closed",
        tone: "closed",
        label: "Opens " + opensAt,
        shortLabel: "Closed",
        closesAt: fmtHHMM(nextToday.closeM),
        opensAt,
        closedBeforeArrival: Boolean(etaM > 0 && arrMin < nextToday.openM),
        warnText: "Currently closed (opens at " + opensAt + ").",
        raw
      };
    }

    // 4. Closed for the rest of today — check next opening day for a friendly hint
    let nextOpenLabel = "";
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    for (let off = 1; off <= 7; off++) {
      const d = (today + off) % 7;
      if (shiftsByDay[d].length) {
        const earliest = shiftsByDay[d].slice().sort((a, b) => a.openM - b.openM)[0];
        nextOpenLabel = (off === 1 ? "Opens " : ("Opens " + dayNames[d] + " ")) + fmtHHMM(earliest.openM);
        break;
      }
    }
    return {
      status: "closed",
      tone: "closed",
      label: nextOpenLabel ? ("Closed · " + nextOpenLabel) : "Closed",
      shortLabel: "Closed",
      closesAt: todayShifts.length ? fmtHHMM(todayShifts[todayShifts.length - 1].closeM) : "",
      opensAt: nextOpenLabel,
      closedBeforeArrival: true,
      warnText: "Currently closed" + (nextOpenLabel ? (" (" + nextOpenLabel + ")") : "") + ".",
      raw
    };
  }

  // =========================================================================
  // #1 MULTI-STOP ERRAND ORDER OPTIMIZER (3D DISTANCE + FLOOR-HOP PENALTY)
  // =========================================================================
  function dist3DCost(a, b) {
    if (!a || !b) return 0;
    const flat = haversineM(a.lat, a.lon, b.lat, b.lon);
    const flDiff = Math.abs(parseFloorNum(a.floor) - parseFloorNum(b.floor));
    return flat + flDiff * 22;
  }

  function chainCost(seq) {
    let sum = 0;
    for (let i = 0; i < seq.length - 1; i++) sum += dist3DCost(seq[i], seq[i + 1]);
    return sum;
  }

  function chainGeoMeters(seq) {
    let sum = 0;
    for (let i = 0; i < seq.length - 1; i++) {
      if (seq[i] && seq[i + 1]) sum += haversineM(seq[i].lat, seq[i].lon, seq[i + 1].lat, seq[i + 1].lon);
    }
    return sum;
  }

  function chainFloorHops(seq) {
    let hops = 0;
    for (let i = 0; i < seq.length - 1; i++) {
      hops += Math.abs(parseFloorNum(seq[i].floor) - parseFloorNum(seq[i + 1].floor));
    }
    return Math.round(hops);
  }

  function permute(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      for (const p of permute(rest)) out.push([arr[i]].concat(p));
    }
    return out;
  }

  /**
   * Optimizes visit order for intermediate stops (and optionally the final destination).
   * @param {object} originPt  Fixed starting point (From)
   * @param {Array}  viaStops  Intermediate stops (1..6)
   * @param {object} destPt    Final destination (To)
   * @param {object} opts      { keepLastFixed: true }
   */
  function optimizeStopOrder(originPt, viaStops, destPt, opts) {
    const o = opts || {};
    const keepLast = o.keepLastFixed !== false;
    const vias = (Array.isArray(viaStops) ? viaStops : []).filter(s => s && isFinite(s.lat) && isFinite(s.lon));
    if (!originPt || !vias.length) {
      return { viaStops: vias, destPt, changed: false, savedMeters: 0, savedFloors: 0 };
    }
    const origSeq = [originPt].concat(vias, destPt ? [destPt] : []);
    const origCost = chainCost(origSeq);
    const origGeoM = chainGeoMeters(origSeq);
    const origHops = chainFloorHops(origSeq);

    const movable = (keepLast || !destPt) ? vias.slice() : vias.concat([destPt]);
    const fixedTail = (keepLast && destPt) ? [destPt] : [];

    let bestMid = movable.slice();
    let bestCost = origCost;

    if (movable.length <= 6) {
      for (const perm of permute(movable)) {
        const cand = [originPt].concat(perm, fixedTail);
        const c = chainCost(cand);
        if (c + 0.5 < bestCost) {
          bestCost = c;
          bestMid = perm;
        }
      }
    } else {
      // Greedy nearest-neighbor from origin + strict improvement guard (never return a worse order!)
      const rem = movable.slice();
      const ordered = [];
      let cur = originPt;
      while (rem.length) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < rem.length; i++) {
          const d = dist3DCost(cur, rem[i]);
          if (d < bd) { bd = d; bi = i; }
        }
        cur = rem.splice(bi, 1)[0];
        ordered.push(cur);
      }
      // 2-opt local polish
      let improved = true;
      let guard = 0;
      while (improved && guard++ < 40) {
        improved = false;
        let curC = chainCost([originPt].concat(ordered, fixedTail));
        for (let a = 0; a < ordered.length - 1; a++) {
          for (let b = a + 1; b < ordered.length; b++) {
            const swapped = ordered.slice(0, a).concat(ordered.slice(a, b + 1).reverse(), ordered.slice(b + 1));
            const sc = chainCost([originPt].concat(swapped, fixedTail));
            if (sc + 0.5 < curC) {
              for (let k = 0; k < ordered.length; k++) ordered[k] = swapped[k];
              curC = sc;
              improved = true;
            }
          }
        }
      }
      const candCost = chainCost([originPt].concat(ordered, fixedTail));
      if (candCost + 0.5 < bestCost) {
        bestMid = ordered;
        bestCost = candCost;
      }
    }

    const bestSeq = [originPt].concat(bestMid, fixedTail);
    const bestGeoM = chainGeoMeters(bestSeq);
    const newHops = chainFloorHops(bestSeq);
    const newVias = (keepLast || !destPt) ? bestMid : bestMid.slice(0, -1);
    const newDest = (keepLast || !destPt) ? destPt : bestMid[bestMid.length - 1];
    const changed = bestSeq.some((pt, idx) => pt !== origSeq[idx]);

    return {
      viaStops: newVias,
      destPt: newDest,
      changed,
      savedMeters: Math.max(0, Math.round(origGeoM - bestGeoM)),
      savedFloors: Math.max(0, origHops - newHops)
    };
  }

  // =========================================================================
  // #3/#4 OVERSHOOT CONFIDENCE LANDMARK CUE ("If you reach X, you went too far")
  // =========================================================================
  function buildOvershootCue(step, allSpots, excludeNames) {
    if (!step || !step.fromPt || !step.toPt || !Array.isArray(allSpots) || !allSpots.length) return "";
    if (step.kind === "lift" || step.kind === "stairs" || step.kind === "escalator" || step.kind === "ramp" || step.kind === "outdoor") return "";
    if ((step.meters || 0) < 22) return "";
    const fPt = step.fromPt, tPt = step.toPt;
    if (!isFinite(fPt.lat) || !isFinite(fPt.lon) || !isFinite(tPt.lat) || !isFinite(tPt.lon)) return "";
    const legHeading = bearingDeg(fPt.lat, fPt.lon, tPt.lat, tPt.lon);
    const flKey = String(step.destFloor || step.floor || "U0").toUpperCase();
    const normEx = (s) => String(s || "").trim().toLowerCase().replace(/\s*\([^)]*\)\s*$/, "").trim();
    const excl = new Set();
    (excludeNames || []).forEach(x => {
      const rawL = String(x || "").trim().toLowerCase();
      const baseL = normEx(x);
      if (rawL) excl.add(rawL);
      if (baseL) excl.add(baseL);
    });
    const toCodeL = tPt && tPt.code ? String(tPt.code).trim().toLowerCase() : "";
    const fromCodeL = fPt && fPt.code ? String(fPt.code).trim().toLowerCase() : "";
    const skipCat = new Set(["shell", "corridor", "stairs", "escalator", "lift", "ramp", "staff", "dock", "other"]);

    let best = null, bestScore = Infinity;
    for (const sp of allSpots) {
      if (!sp || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
      if (String(sp.floor || "U0").toUpperCase() !== flKey) continue;
      if (sp.accessTier && String(sp.accessTier).toLowerCase() !== "public") continue;
      if (sp.blocked === true || sp.publicAccess === false) continue;
      if (/^(?:out_of_service|closed|restricted|unavailable|broken)$/i.test(String(sp.status || (sp.accessibility && sp.accessibility.status) || ""))) continue;
      if (sp.accessibility && sp.accessibility.publicAccess === false) continue;
      const spCodeL = sp.code ? String(sp.code).trim().toLowerCase() : "";
      if (spCodeL && (spCodeL === toCodeL || spCodeL === fromCodeL)) continue;
      const cat = String(sp.category || "").toLowerCase();
      if (skipCat.has(cat)) continue;
      const lbl = String(sp.label || sp.name || "").trim();
      if (!lbl || lbl.length < 2) continue;
      const lblLow = lbl.toLowerCase();
      const lblBase = normEx(lbl);
      if (excl.has(lblLow) || excl.has(lblBase) || /^(corridor|concourse|junction|hallway|walkway|landing|lobby|staff\b|restricted\b)/i.test(lblLow)) continue;
      const dAhead = haversineM(tPt.lat, tPt.lon, sp.lat, sp.lon);
      if (dAhead < 8 || dAhead > 42) continue;
      const brgPast = bearingDeg(tPt.lat, tPt.lon, sp.lat, sp.lon);
      const diff = angleDiffDeg(legHeading, brgPast);
      if (diff > 36) continue;
      // Prefer prominent shops/anchors/wards closer along the exact straight-ahead axis
      const prominenceBonus = (cat === "anchor" || cat === "ward" || cat === "shop" || cat === "pharmacy" || cat === "cafe" || cat === "dining") ? -4 : 0;
      const sc = dAhead + diff * 0.4 + prominenceBonus;
      if (sc < bestScore) { bestScore = sc; best = lbl; }
    }
    return best ? ("If you pass " + best + ", you've gone too far") : "";
  }

  // =========================================================================
  // #5 ZERO-ACCOUNT "MEET ME HERE" FRIENDLY SHARE BUILDER
  // =========================================================================
  function buildMeetHereMessage(opts) {
    const o = opts || {};
    const spot = String(o.spotName || "").trim();
    const fl = String(o.floorLabel || "").trim();
    const zone = String(o.zone || "").trim();
    const venue = String(o.venueName || "").trim();
    const near = String(o.nearLandmark || "").trim();
    const url = String(o.shareUrl || "").trim();
    const code = String(o.code || "").trim();

    const locParts = [];
    if (spot) locParts.push(spot);
    if (fl && !spot.toLowerCase().includes(fl.toLowerCase())) locParts.push(fl);
    if (zone && !spot.toLowerCase().includes(zone.toLowerCase())) locParts.push(zone);
    let head = "I'm at " + (locParts.length ? locParts.join(" · ") : (code || "this spot"));
    if (near && near.toLowerCase() !== spot.toLowerCase()) head += " (near " + near + ")";
    if (venue && !head.toLowerCase().includes(venue.toLowerCase())) head += " at " + venue;
    const text = head + ".\nTap for step-by-step indoor directions to meet me:\n" + url;
    return {
      headline: head,
      text,
      whatsappUrl: "https://wa.me/?text=" + encodeURIComponent(text)
    };
  }

  // =========================================================================
  // #9 ENHANCED CAR SAVER: PAY STATION MATCHER + 24H LOCAL-ONLY PHOTO STORE
  // =========================================================================
  const PAY_STATION_RE = /\b(pay\s*(?:station|machine|kiosk|point|on\s*foot)|parking\s*pay|ticket\s*(?:machine|kiosk|pay)|car\s*park\s*pay)\b/i;

  function findNearestPayStation(refPt, spots) {
    if (!refPt || !isFinite(refPt.lat) || !isFinite(refPt.lon) || !Array.isArray(spots)) return null;
    const refFl = parseFloorNum(refPt.floor);
    let best = null, bestScore = Infinity;
    for (const sp of spots) {
      if (!sp || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
      if (sp.accessTier && sp.accessTier !== "public") continue;
      const hay = [sp.label || sp.name || "", sp.spot || "", Array.isArray(sp.aliases) ? sp.aliases.join(" ") : ""].join(" ");
      if (!PAY_STATION_RE.test(hay)) continue;
      const d = haversineM(refPt.lat, refPt.lon, sp.lat, sp.lon);
      const flDiff = Math.abs(parseFloorNum(sp.floor) - refFl);
      const sc = d + flDiff * 20;
      if (sc < bestScore) { bestScore = sc; best = Object.assign({}, sp, { distM: Math.round(d) }); }
    }
    return best;
  }

  function loadCarPhoto(nowMs) {
    try {
      if (typeof localStorage === "undefined") return null;
      const raw = localStorage.getItem(CAR_PHOTO_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.dataUrl !== "string" || !parsed.dataUrl.startsWith("data:image/")) {
        localStorage.removeItem(CAR_PHOTO_KEY);
        return null;
      }
      const age = (nowMs || Date.now()) - (Number(parsed.savedAt) || 0);
      if (age > CAR_PHOTO_TTL_MS || age < -60000) {
        localStorage.removeItem(CAR_PHOTO_KEY);
        return null;
      }
      return { dataUrl: parsed.dataUrl, savedAt: Number(parsed.savedAt) || Date.now(), expiresInHrs: Math.max(1, Math.round((CAR_PHOTO_TTL_MS - age) / 3600000)) };
    } catch (_) {
      return null;
    }
  }

  function saveCarPhoto(dataUrl, nowMs) {
    try {
      if (typeof localStorage === "undefined") return false;
      const s = String(dataUrl || "");
      if (!s.startsWith("data:image/") || s.length > MAX_CAR_PHOTO_CHARS) return false;
      localStorage.setItem(CAR_PHOTO_KEY, JSON.stringify({ dataUrl: s, savedAt: nowMs || Date.now() }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function clearCarPhoto() {
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(CAR_PHOTO_KEY);
    } catch (_) {}
  }

  function compressImageFileToDataUrl(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
      if (!file || typeof Image === "undefined" || typeof document === "undefined") {
        reject(new Error("Image compression unavailable"));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          URL.revokeObjectURL(url);
          const cap = maxDim || 480;
          const sc = Math.min(1, cap / Math.max(img.width || 1, img.height || 1));
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(img.width * sc));
          cv.height = Math.max(1, Math.round(img.height * sc));
          const ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          let out = cv.toDataURL("image/jpeg", quality || 0.68);
          if (out.length > MAX_CAR_PHOTO_CHARS) out = cv.toDataURL("image/jpeg", 0.45);
          resolve(out);
        } catch (e) { reject(e); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read image")); };
      img.src = url;
    });
  }

  return {
    CAR_PHOTO_KEY,
    CAR_PHOTO_TTL_MS,
    evaluateOpeningHours,
    optimizeStopOrder,
    buildOvershootCue,
    buildMeetHereMessage,
    findNearestPayStation,
    loadCarPhoto,
    saveCarPhoto,
    clearCarPhoto,
    compressImageFileToDataUrl
  };
});
