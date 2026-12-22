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
  function fmtHHMM(totalMin) {
    const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    return hh + ":" + mm;
  }

  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
  const DAY_NUM = "(\\d{1,2})(?:st|nd|rd|th)?";
  // A number that belongs to a time, a range or a year is not a day of the month
  const NOT_TIME = "(?!\\d|\\s*[:.]\\d|\\s*[ap]\\.?m|\\s*(?:-|to\\b)\\s*\\d)";
  const YEAR = "(?:,?\\s*(20\\d\\d)(?![:\\d]))?";
  const HOURS_LEXER = [
    ["space", /\s+/y],
    ["allday", /(?:24\s*\/\s*7|24\s*-?\s*(?:hours?|hrs?|h))(?![a-z\d])/y],
    ["iso", /(20\d\d)-(\d{1,2})-(\d{1,2})(?!\d)/y],
    ["monthRange", new RegExp(MONTH_RE + "\\s*" + DAY_NUM + "\\s*-\\s*" + DAY_NUM + "(?!\\d|\\s*[:.]\\d|\\s*[ap]\\.?m)" + YEAR, "y")],
    ["monthDay", new RegExp(MONTH_RE + "\\s*" + DAY_NUM + "(?!\\d|\\s*[:.]\\d|\\s*[ap]\\.?m)" + YEAR, "y")],
    ["dayRangeMonth", new RegExp(DAY_NUM + "\\s*(-|,)\\s*" + DAY_NUM + "\\s+(?:of\\s+)?" + MONTH_RE + "(?!\\s+" + DAY_NUM + NOT_TIME + ")" + YEAR, "y")],
    ["dayMonth", new RegExp(DAY_NUM + "\\s+(?:of\\s+)?" + MONTH_RE + "(?!\\s+" + DAY_NUM + NOT_TIME + ")" + YEAR, "y")],
    ["slash", /(\d{1,2})\/(\d{1,2})(?:\/(20\d\d))?(?!\d)/y],
    ["holiday", /(christmas\s+eve|christmas(?:\s+day)?|xmas(?:\s+day)?|boxing\s+day|new\s+year'?s?\s+eve|new\s+year'?s?(?:\s+day)?)(?![a-z])/y],
    ["publicHoliday", /(?:ph|sh|(?:public|bank|school)\s+holidays?|holidays?)(?![a-z])/y],
    ["everyDay", /(?:daily|every\s*day|all\s+week|(?:7|seven)\s+days(?:\s+a\s+week)?)(?![a-z])/y],
    ["clock", /(noon|midnight)(?![a-z])/y],
    ["time", /(\d{1,2})(?:[:.](\d{2}))?(?:\s*(a|p)\.?m\b\.?)?(?![\da-z])/y],
    ["closed", /(?:closed|off|shut)(?![a-z])/y],
    ["semi", /;|\n|\|\|/y],
    ["comma", /,|&|\band\b/y],
    ["dash", /-|(?:to|until|till|through|thru)(?![a-z])/y],
    ["filler", /(?:opening|open|hours?|from|on|the)(?![a-z])|[:.+()]/y],
    ["word", /[a-z']+|./y]
  ];

  function lexOpeningHours(raw) {
    const s = raw.toLowerCase().replace(/[\u2010-\u2015]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/\r/g, "\n");
    const out = [];
    let monthForList = null;
    const date = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? { t: "date", y: y ? Number(y) : 0, mo, d } : { t: "bad" });
    const monthNum = (name) => MONTHS.indexOf(name.slice(0, 3)) + 1;
    const listDay = new RegExp("\\s*(?:,|&|\\band\\b)\\s*" + DAY_NUM + NOT_TIME, "y");
    for (let i = 0; i < s.length;) {
      let m = null, kind = "";
      if (monthForList) {
        // "Dec 25, 26" and "Dec 25 & 26"
        listDay.lastIndex = i;
        m = listDay.exec(s);
        if (m) {
          out.push({ t: "comma" }, date(0, monthForList, Number(m[1])));
          i = listDay.lastIndex;
          continue;
        }
        monthForList = null;
      }
      for (const [name, re] of HOURS_LEXER) {
        re.lastIndex = i;
        m = re.exec(s);
        if (!m) continue;
        if (name === "monthRange" && Number(m[3]) <= Number(m[2])) continue;
        if (name === "dayRangeMonth" && m[2] === "-" && Number(m[3]) <= Number(m[1])) continue;
        kind = name;
        i = re.lastIndex;
        break;
      }
      if (kind === "space" || kind === "filler") continue;
      if (kind === "iso") out.push(date(m[1], Number(m[2]), Number(m[3])));
      else if (kind === "monthRange") out.push(date(m[4], monthNum(m[1]), Number(m[2])), { t: "dash" }, date(m[4], monthNum(m[1]), Number(m[3])));
      else if (kind === "monthDay") {
        out.push(date(m[3], monthNum(m[1]), Number(m[2])));
        monthForList = monthNum(m[1]);
      } else if (kind === "dayRangeMonth") out.push(date(m[5], monthNum(m[4]), Number(m[1])), { t: m[2] === "-" ? "dash" : "comma" }, date(m[5], monthNum(m[4]), Number(m[3])));
      else if (kind === "dayMonth") out.push(date(m[3], monthNum(m[2]), Number(m[1])));
      else if (kind === "slash") {
        const a = Number(m[1]), b = Number(m[2]);
        // 03/04 may mean either day, so only dates with one reading are used
        out.push(a > 12 ? date(m[3], b, a) : (b > 12 || a === b ? date(m[3], a, b) : { t: "bad" }));
      } else if (kind === "holiday") {
        const eve = /eve$/.test(m[1]);
        out.push(/^new/.test(m[1]) ? (eve ? date(0, 12, 31) : date(0, 1, 1)) : date(0, 12, /^boxing/.test(m[1]) ? 26 : (eve ? 24 : 25)));
      } else if (kind === "everyDay") out.push({ t: "days", days: [0, 1, 2, 3, 4, 5, 6] });
      else if (kind === "clock") out.push(m[1] === "noon" ? { t: "time", h: 12, min: 0, ap: "p" } : { t: "time", h: 12, min: 0, ap: "a" });
      else if (kind === "time") {
        const h = Number(m[1]), min = Number(m[2] || 0);
        out.push(h > 24 || min > 59 ? { t: "bad" } : { t: "time", h, min, ap: m[3] || "", is24: !m[3] && (h > 12 || m[1][0] === "0") });
      } else if (kind === "word") {
        if (DAY_MAP[m[0]] !== undefined) out.push({ t: "day", day: DAY_MAP[m[0]] });
        else if (/^weekdays?$/.test(m[0])) out.push({ t: "days", days: [1, 2, 3, 4, 5] });
        else if (/^weekends?$/.test(m[0])) out.push({ t: "days", days: [6, 0] });
        else out.push({ t: "bad" });
      } else out.push({ t: kind });
    }
    return out;
  }

  // "9-5" and "9am-5" close in the afternoon, "1-5" is an afternoon, and "18:00-02:00" closes after midnight.
  function resolveShift(a, b) {
    const mins = (t) => ((t.ap === "a" && t.h === 12) ? 0 : (t.ap === "p" && t.h < 12 ? t.h + 12 : t.h)) * 60 + t.min;
    let openM = mins(a), closeM = mins(b);
    const bare = (t) => !t.ap && !t.is24;
    if (bare(a) && a.h >= 1 && a.h <= 5 && ((bare(b) && b.h <= 11 && closeM > openM) || (b.ap === "p" && openM + 720 < closeM))) {
      openM += 720;
      if (bare(b)) closeM += 720;
    } else if (bare(b) && !a.is24 && closeM <= openM) {
      if (b.h === 12) closeM = openM >= 720 ? b.min : closeM;
      else if (closeM + 720 > openM) closeM += 720;
    }
    return { openM, closeM };
  }

  // Returns rules of the form { days, dates, shifts, closed }, in the order written
  function parseOpeningHours(raw) {
    const rules = [];
    let rule = null;
    const fresh = () => ({ days: [], dates: [], other: false, shifts: [], closed: false, closedFirst: false });
    const hasSel = (r) => Boolean(r.days.length || r.dates.length || r.other);
    const finish = () => {
      if (rule && (rule.shifts.length || (rule.closed && hasSel(rule)))) rules.push(rule);
      rule = fresh();
    };
    finish();
    const clauses = [[[]]];
    for (const tok of lexOpeningHours(raw)) {
      const clause = clauses[clauses.length - 1];
      if (tok.t === "semi") clauses.push([[]]);
      else if (tok.t === "comma") clause.push([]);
      else clause[clause.length - 1].push(tok);
    }
    for (const clause of clauses) {
      finish();
      for (const piece of clause) {
        if (piece.some(x => x.t === "bad")) continue; // words this parser does not know, such as "kitchen" or "by appointment"
        let last = null;      // the selector or hours just read in this piece
        let pieceSel = null;  // selectors read in this piece, for "Closed Sun, Mon-Sat 9-5"
        const startSelector = () => {
          const hoursFirst = rule.shifts.length && !hasSel(rule) && last === "hours";
          if ((rule.shifts.length && !hoursFirst) || (rule.closed && !rule.closedFirst)) finish();
          if (!pieceSel) pieceSel = { days: rule.days.length, dates: rule.dates.length };
        };
        const startHours = () => {
          if (rule.closed) {
            const keep = pieceSel && rule.closedFirst ? { days: rule.days.splice(pieceSel.days), dates: rule.dates.splice(pieceSel.dates) } : null;
            finish();
            if (keep) Object.assign(rule, keep);
          }
        };
        for (let i = 0; i < piece.length; i++) {
          const tok = piece[i];
          const pair = piece[i + 1] && piece[i + 1].t === "dash" && piece[i + 2] && piece[i + 2].t === tok.t ? piece[i + 2] : null;
          if (tok.t === "day" || tok.t === "days") {
            startSelector();
            const days = tok.t === "days" ? tok.days.slice() : [tok.day];
            if (tok.t === "day" && pair) {
              for (let d = tok.day; d !== pair.day;) { d = (d + 1) % 7; days.push(d); }
              i += 2;
            }
            if (last && last.dates) last.dates.days = days; // "Dec 1-24 Mon-Fri" limits the dates to those weekdays
            else {
              last = { from: rule.days.length };
              rule.days.push(...days);
            }
          } else if (tok.t === "date") {
            startSelector();
            if (last && last.from !== undefined) rule.days.length = last.from; // "Fri Dec 25" is one date
            const from = { y: tok.y, mo: tok.mo, d: tok.d }, to = pair ? { y: pair.y, mo: pair.mo, d: pair.d } : Object.assign({}, from);
            if (pair) i += 2;
            const wraps = to.mo * 100 + to.d < from.mo * 100 + from.d;
            if (to.y && !from.y) from.y = to.y - (wraps ? 1 : 0);
            if (from.y && !to.y) to.y = from.y + (wraps ? 1 : 0);
            const item = { from, to, days: null };
            rule.dates.push(item);
            last = { dates: item };
          } else if (tok.t === "publicHoliday") {
            startSelector();
            rule.other = true;
            last = null;
          } else if (tok.t === "closed") {
            if (rule.shifts.length || rule.closed) finish();
            rule.closed = true;
            rule.closedFirst = !hasSel(rule);
            last = null;
          } else if (tok.t === "allday" || (tok.t === "time" && pair)) {
            if (rule.closed && !hasSel(rule)) {
              // Lunch or mid-day break such as "Mon-Fri 9am-5pm (Closed 1-2pm)": carve out of the preceding rule instead of creating an open shift
              if (tok.t === "time") {
                const brk = resolveShift(tok, pair);
                i += 2;
                const prev = rules[rules.length - 1];
                if (prev && prev.shifts.length && brk.openM < brk.closeM) {
                  const carved = [];
                  for (const sh of prev.shifts) {
                    const effClose = sh.closeM <= sh.openM ? sh.closeM + 1440 : sh.closeM;
                    if (brk.closeM <= sh.openM || brk.openM >= effClose) {
                      carved.push(sh);
                    } else {
                      if (brk.openM > sh.openM) carved.push({ openM: sh.openM, closeM: brk.openM });
                      if (brk.closeM < effClose) carved.push({ openM: brk.closeM, closeM: sh.closeM });
                    }
                  }
                  prev.shifts = carved;
                }
              }
              rule = fresh();
              last = null;
              continue;
            }
            startHours();
            rule.shifts.push(tok.t === "allday" ? { openM: 0, closeM: 1440 } : resolveShift(tok, pair));
            if (tok.t === "time") i += 2;
            last = "hours";
          }
        }
      }
    }
    finish();
    return rules;
  }

  function dateItemSpan(item, day) {
    const key = (x, y) => Date.UTC(y, x.mo - 1, x.d) / 86400000;
    const now = Date.UTC(day.y, day.mo - 1, day.d) / 86400000;
    if (item.days && !item.days.includes(day.dow)) return -1;
    const wraps = item.to.mo * 100 + item.to.d < item.from.mo * 100 + item.from.d;
    const starts = item.from.y ? [item.from.y] : [day.y, day.y - 1];
    for (const y of starts) {
      const a = key(item.from, y), b = key(item.to, item.to.y || (y + (wraps ? 1 : 0)));
      if (now >= a && now <= b) return b - a;
    }
    return -1;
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
    let localNow, nowMin; // localNow holds the local calendar date in its UTC fields
    if (isFinite(Number(tzOffsetMin)) && tzOffsetMin !== null && tzOffsetMin !== undefined && tzOffsetMin !== "") {
      localNow = new Date(baseNow.getTime() + Number(tzOffsetMin) * 60000);
      nowMin = localNow.getUTCHours() * 60 + localNow.getUTCMinutes();
    } else {
      localNow = new Date(Date.UTC(baseNow.getFullYear(), baseNow.getMonth(), baseNow.getDate()));
      nowMin = baseNow.getHours() * 60 + baseNow.getMinutes();
    }
    const etaM = Math.max(0, Math.round(Number(etaMin) || 0));
    const arrMin = nowMin + etaM;

    // Weekly rules apply in the order written: a later "Wed closed" overrides "Mon-Sat 09:00-18:00", and several opening
    // rules for one day are added together. A rule for a date replaces the weekly hours, and the shortest date range wins.
    const shiftsByDay = [[], [], [], [], [], [], []];
    const explicitlyClosed = [false, false, false, false, false, false, false];
    const datedRules = [];
    let hasWeeklyHours = false;
    for (const r of parseOpeningHours(raw)) {
      if (r.dates.length) datedRules.push(r);
      const days = r.days.length ? r.days : (r.dates.length || r.other ? [] : [0, 1, 2, 3, 4, 5, 6]);
      for (const d of new Set(days)) {
        shiftsByDay[d] = r.closed ? [] : shiftsByDay[d].concat(r.shifts);
        explicitlyClosed[d] = r.closed;
        if (!r.closed) hasWeeklyHours = true;
      }
    }
    const dayAt = (offset) => {
      const dt = new Date(localNow.getTime() + offset * 86400000);
      const day = { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), dow: dt.getUTCDay() };
      let best = null, bestSpan = Infinity;
      for (const r of datedRules) {
        for (const item of r.dates) {
          const span = dateItemSpan(item, day);
          if (span >= 0 && span <= bestSpan) { best = r; bestSpan = span; }
        }
      }
      return {
        dow: day.dow,
        known: Boolean(best) || hasWeeklyHours || explicitlyClosed[day.dow],
        shifts: best ? best.shifts : shiftsByDay[day.dow]
      };
    };
    const todayPlan = dayAt(0);
    if (!todayPlan.known) return null;

    const buildOpenRes = (openM, closeM, effCloseM, curNow, curArr) => {
      if (openM === 0 && closeM === 1440 && dayAt(1).shifts.some(s => s.openM === 0)) {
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
    for (const sh of dayAt(-1).shifts) {
      if (sh.closeM <= sh.openM && nowMin < sh.closeM) {
        return buildOpenRes(sh.openM, sh.closeM, sh.closeM, nowMin, arrMin);
      }
    }

    // 2. Check all of today's shifts (supports split shifts like 09:00-13:00 & 14:00-18:00 and overnight shifts starting today)
    const todayShifts = todayPlan.shifts.slice().sort((a, b) => a.openM - b.openM);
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
      const plan = dayAt(off);
      if (plan.shifts.length) {
        const earliest = plan.shifts.slice().sort((a, b) => a.openM - b.openM)[0];
        nextOpenLabel = (off === 1 ? "Opens " : ("Opens " + dayNames[plan.dow] + " ")) + fmtHHMM(earliest.openM);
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
  // #3/#4 OVERSHOOT CONFIDENCE LANDMARK CUE ("If you pass X, you've gone too far")
  // Strict Fail-Closed Certainty: NEVER emit if pack/spot location, floor,
  // approach corridor heading, or wall separation is uncertain!
  // =========================================================================
  function isUncertainSpotLocation(sp) {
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
    if (String(sp.edgeKind || "").toLowerCase() === "unverified_connector") return true;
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

  function buildOvershootCue(step, allSpots, excludeNames, opts) {
    if (!step || !step.fromPt || !step.toPt || !Array.isArray(allSpots) || !allSpots.length) return "";
    if (step.kind === "lift" || step.kind === "stairs" || step.kind === "escalator" || step.kind === "ramp" || step.kind === "outdoor") return "";
    if ((step.meters || 0) < 22) return "";
    const o = (opts && typeof opts === "object") ? opts : {};
    const fPt = step.fromPt, tPt = step.toPt;
    if (!isFinite(fPt.lat) || !isFinite(fPt.lon) || !isFinite(tPt.lat) || !isFinite(tPt.lon)) return "";
    if (isUncertainSpotLocation(tPt)) return "";

    // Pack-level certainty gate: never guess overshoot cues on unofficial / AI-estimated / draft / personal-arrival packs
    // unless the candidate landmark itself carries explicit verified/official/fixedPlaque confirmation!
    const pk = (o.pack && typeof o.pack === "object") ? o.pack : null;
    const pkTrust = pk ? String(pk.trustStatus || "").trim().toLowerCase() : "";
    const pkIssuer = pk ? String(pk.issuer || "").trim() : "";
    const pkSector = pk ? String(pk.sector || "").trim().toLowerCase() : "";
    const isPackOfficial = Boolean(pk && (
      pkTrust === "official" ||
      pk.official === true ||
      pk.verified === true ||
      /^case-study\.|^demo\.|^demo-|^official\./i.test(pkIssuer)
    ));
    const isPackUncertain = Boolean(pk && (
      pk._privatePreview ||
      pk.personal_arrival ||
      pkSector === "personal_arrival" ||
      pk.aiGenerated === true ||
      (pkTrust && pkTrust !== "official") ||
      (/ai-(?:planner|unofficial)|osm-public/i.test(pkIssuer) && !isPackOfficial) ||
      (pk.aiProvenance && !isPackOfficial) ||
      (pk.aiProvenance && (pk.aiProvenance.campusExteriorOnly || pk.aiProvenance.packTier === "campus_exterior"))
    ));

    const flKey = String(step.destFloor || step.floor || "U0").toUpperCase();

    // Compute true final-approach corridor heading (NEVER crow-flies across an L-bend!)
    let approachFrom = (o.approachFromPt && isFinite(o.approachFromPt.lat) && isFinite(o.approachFromPt.lon)) ? o.approachFromPt : null;
    if (!approachFrom && Array.isArray(o.approachPts) && o.approachPts.length >= 2) {
      const sameFlPts = o.approachPts.filter(p => p && isFinite(p.lat) && isFinite(p.lon) && (!p.floor || String(p.floor).toUpperCase() === flKey));
      if (sameFlPts.length >= 2) {
        const endRef = sameFlPts[sameFlPts.length - 1];
        for (let i = sameFlPts.length - 2; i >= 0; i--) {
          const dPrev = haversineM(sameFlPts[i].lat, sameFlPts[i].lon, endRef.lat, endRef.lon);
          if (dPrev >= 6) {
            // Check that the last sub-segment into tPt wasn't a sharp >55deg doorway hook after a corridor
            if (i < sameFlPts.length - 2) {
              const prevPt = sameFlPts[sameFlPts.length - 2];
              const dLast = haversineM(prevPt.lat, prevPt.lon, endRef.lat, endRef.lon);
              if (dLast >= 2.5) {
                const brgMain = bearingDeg(sameFlPts[i].lat, sameFlPts[i].lon, prevPt.lat, prevPt.lon);
                const brgHook = bearingDeg(prevPt.lat, prevPt.lon, endRef.lat, endRef.lon);
                if (angleDiffDeg(brgMain, brgHook) > 55) return "";
              }
            }
            approachFrom = sameFlPts[i];
            break;
          }
        }
        // Step arrived via a tiny <6 m jog on this floor -> uncertain overshoot direction
        if (!approachFrom) return "";
      }
    }
    if (!approachFrom) approachFrom = fPt;
    if (haversineM(approachFrom.lat, approachFrom.lon, tPt.lat, tPt.lon) < 6) return "";
    const legHeading = bearingDeg(approachFrom.lat, approachFrom.lon, tPt.lat, tPt.lon);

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
    const targetBld = normEx(tPt.building || tPt.wing || "");
    const skipCat = new Set(["shell", "corridor", "stairs", "escalator", "lift", "ramp", "staff", "dock", "parking", "toilet", "accessible_toilet", "other"]);

    // Pre-count normalized landmark names on this floor so ambiguous duplicate names (e.g. two Costas or Toilets) are skipped
    const floorNameCounts = new Map();
    for (const sp of allSpots) {
      if (!sp || !sp.floor || String(sp.floor).toUpperCase() !== flKey) continue;
      const b = normEx(sp.label || sp.name || "");
      if (b) floorNameCounts.set(b, (floorNameCounts.get(b) || 0) + 1);
    }

    // Optional floorplan polygon anchoring + blocking-wall check
    const rawRooms = Array.isArray(o.floorRooms) ? o.floorRooms : [];
    const passThroughCats = new Set(["shell", "corridor", "concourse", "atrium", "lobby", "walkway", "courtyard", "plaza"]);
    const mappedRooms = rawRooms.filter(r => r && Array.isArray(r.polygon) && r.polygon.length >= 3 && !passThroughCats.has(String(r.category || "").toLowerCase()));
    const requireMappedRoom = Boolean(o.requireMappedRoom && mappedRooms.length >= 3);
    const isSpotNearRoom = (spObj, rm) => {
      if (!spObj || !rm || !Array.isArray(rm.polygon) || rm.polygon.length < 3) return false;
      if (!isFinite(spObj.lat) || !isFinite(spObj.lon)) return false;
      if (ptInPoly2D(spObj.lon, spObj.lat, rm.polygon)) return true;
      let sumLon = 0, sumLat = 0, cnt = 0;
      for (const pt of rm.polygon) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        if (haversineM(spObj.lat, spObj.lon, pt[1], pt[0]) <= 12) return true;
        sumLon += pt[0]; sumLat += pt[1]; cnt++;
      }
      if (cnt > 0 && haversineM(spObj.lat, spObj.lon, sumLat / cnt, sumLon / cnt) <= 15) return true;
      return false;
    };
    const findMatchingRoom = (spObj) => {
      if (!mappedRooms.length || !spObj) return null;
      const cL = spObj.code ? String(spObj.code).trim().toLowerCase() : "";
      const nL = normEx(spObj.label || spObj.name || "");
      for (const rm of mappedRooms) {
        if (cL && rm.code && String(rm.code).trim().toLowerCase() === cL) {
          return isSpotNearRoom(spObj, rm) ? rm : null;
        }
        const rName = normEx(rm.name || rm.label || "");
        if (nL && rName && (rName === nL || (nL.length >= 4 && rName.length >= 4 && (rName.includes(nL) || nL.includes(rName))))) {
          if (isSpotNearRoom(spObj, rm)) return rm;
        }
      }
      if (isFinite(spObj.lat) && isFinite(spObj.lon)) {
        for (const rm of mappedRooms) {
          if (ptInPoly2D(spObj.lon, spObj.lat, rm.polygon)) return rm;
        }
      }
      return null;
    };
    const targetRoom = findMatchingRoom(tPt);

    let best = null, bestScore = Infinity;
    for (const sp of allSpots) {
      if (!sp || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
      // Require explicit floor on candidate — never assume U0 if floor is unknown!
      if (!sp.floor || String(sp.floor).toUpperCase() !== flKey) continue;
      if (sp.accessTier && String(sp.accessTier).toLowerCase() !== "public") continue;
      if (sp.blocked === true || sp.publicAccess === false) continue;
      if (sp.accessibility && sp.accessibility.publicAccess === false) continue;
      if (isUncertainSpotLocation(sp)) continue;
      const isSpotExplicitlyVerified = Boolean(sp.verified === true || sp.fixedPlaque === true || String(sp.status || "").toLowerCase() === "official");
      if (isPackUncertain && !isSpotExplicitlyVerified) continue;

      const spCodeL = sp.code ? String(sp.code).trim().toLowerCase() : "";
      if (spCodeL && (spCodeL === toCodeL || spCodeL === fromCodeL)) continue;
      const cat = String(sp.category || "").toLowerCase();
      if (skipCat.has(cat)) continue;
      const lbl = String(sp.label || sp.name || "").trim();
      if (!lbl || lbl.length < 2) continue;
      const lblLow = lbl.toLowerCase();
      const lblBase = normEx(lbl);
      if (excl.has(lblLow) || excl.has(lblBase)) continue;
      if ((floorNameCounts.get(lblBase) || 0) > 1) continue;
      if (/^(?:(?:north|south|east|west|main|central|side|rear|front|back|upper|lower|ground)\s+)?(?:corridor|concourse|junction|hallway|walkway|landing|lobby|atrium|entrance|exit|door|gate|toilet|wc|restroom|washroom|parking|car\s*park|bay|area|zone|connector)(?:\s*(?:#?\d+|[a-z]))?$/i.test(lblLow) ||
          /^(?:corridor\b|concourse\b|junction\b|hallway\b|walkway\b|landing\b|staff\b|restricted\b|toilet\b|wc\b|restroom\b|washroom\b|parking\b|car\s*park\b|unit\s*\d+|shop\s*\d+|room\s*\d+|unnamed\b|unknown\b|floor\s*access\b)/i.test(lblLow)) continue;

      // Building / wing parity check (never point to a landmark in another building or wing)
      const spBld = normEx(sp.building || sp.wing || "");
      if (targetBld && spBld && targetBld !== spBld) continue;

      // Tight straight-ahead corridor cone: 8..28 m ahead, <= 20 deg off-axis, <= 8.0 m lateral offset
      const dAhead = haversineM(tPt.lat, tPt.lon, sp.lat, sp.lon);
      if (dAhead < 8 || dAhead > 28) continue;
      const brgPast = bearingDeg(tPt.lat, tPt.lon, sp.lat, sp.lon);
      const diff = angleDiffDeg(legHeading, brgPast);
      if (diff > 20) continue;
      const latOff = dAhead * Math.sin((diff * Math.PI) / 180);
      if (latOff > 8.0) continue;

      // Floorplan polygon anchoring & wall-separation check
      const spRoom = findMatchingRoom(sp);
      if (requireMappedRoom && !spRoom && !isSpotExplicitlyVerified) continue;
      if (mappedRooms.length) {
        let blockedByWall = false;
        for (const rm of mappedRooms) {
          if (rm === targetRoom || rm === spRoom) continue;
          if (segCrossesRing(tPt.lon, tPt.lat, sp.lon, sp.lat, rm.polygon)) {
            blockedByWall = true;
            break;
          }
        }
        if (blockedByWall) continue;
      }

      // Prefer prominent shops/anchors/wards closer along the exact straight-ahead axis
      const prominenceBonus = (cat === "anchor" || cat === "ward" || cat === "shop" || cat === "pharmacy" || cat === "cafe" || cat === "dining") ? -4 : 0;
      const sc = dAhead + diff * 0.5 + latOff * 0.4 + prominenceBonus;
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

  // =========================================================================
  // #10 MID-ROUTE 1-TAP PITSTOP FINDER (Restroom / ATM / Cafe / Baby / Prayer)
  // =========================================================================
  const PITSTOP_DEFS = [
    { key: "toilet", label: "Restroom", icon: "🚻", cats: new Set(["toilet", "accessible_toilet"]), re: /\b(toilet|restroom|washroom|wc|lavatory|bathroom|loo)\b/i },
    { key: "baby", label: "Baby Change", icon: "🍼", cats: new Set(["parent_room", "baby_change", "nursery"]), re: /\b(baby\s*chang|parent\s*room|nursing\s*room|feeding\s*room|mother\s*&?\s*baby|changing\s*place)\b/i },
    { key: "atm", label: "ATM", icon: "🏧", cats: new Set(["atm", "bank"]), re: /\b(atm|cash\s*machine|cashpoint|cash\s*dispenser)\b/i },
    { key: "prayer", label: "Prayer Room", icon: "🕌", cats: new Set(["prayer", "prayer_room", "chapel"]), re: /\b(prayer\s*room|musholla|musalla|surau|multi[- ]?faith|quiet\s*room|chapel)\b/i },
    { key: "cafe", label: "Coffee", icon: "☕", cats: new Set(["cafe"]), re: /\b(coffee|cafe|café|starbucks|costa|nero|pret|espresso|tea\s*bar)\b/i }
  ];

  function findMidRoutePitstops(fromPt, toPt, spots, avoidSet) {
    if (!fromPt || !toPt || !isFinite(fromPt.lat) || !isFinite(fromPt.lon) || !isFinite(toPt.lat) || !isFinite(toPt.lon) || !Array.isArray(spots) || !spots.length) return [];
    const directM = haversineM(fromPt.lat, fromPt.lon, toPt.lat, toPt.lon);
    const fromFl = parseFloorNum(fromPt.floor);
    const toFl = parseFloorNum(toPt.floor);
    const av = avoidSet instanceof Set ? avoidSet : new Set();
    const out = [];
    for (const def of PITSTOP_DEFS) {
      let best = null, bestScore = Infinity;
      for (const sp of spots) {
        if (!sp || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
        if (sp.accessTier && String(sp.accessTier).toLowerCase() !== "public") continue;
        if (sp.blocked === true || sp.publicAccess === false) continue;
        if (sp.accessibility && sp.accessibility.publicAccess === false) continue;
        const st = String(sp.status || (sp.accessibility && sp.accessibility.status) || "").toLowerCase();
        if (/^(?:out_of_service|closed|restricted|unavailable|broken)$/.test(st)) continue;
        const keys = [sp.id, sp.code, sp.origCode, sp.label].map(v => String(v || "").toLowerCase()).filter(Boolean);
        if (keys.some(k => av.has(k))) continue;
        const cat = String(sp.category || "").toLowerCase();
        const hay = [sp.label || sp.name || "", sp.spot || "", Array.isArray(sp.aliases) ? sp.aliases.join(" ") : ""].join(" ");
        if (!def.cats.has(cat) && !def.re.test(hay)) continue;
        // Skip if spot is already the start or final destination
        if (haversineM(sp.lat, sp.lon, toPt.lat, toPt.lon) < 4 || haversineM(sp.lat, sp.lon, fromPt.lat, fromPt.lon) < 3) continue;
        const d1 = haversineM(fromPt.lat, fromPt.lon, sp.lat, sp.lon);
        const d2 = haversineM(sp.lat, sp.lon, toPt.lat, toPt.lon);
        const addedM = Math.max(0, Math.round((d1 + d2) - directM));
        const spFl = parseFloorNum(sp.floor);
        const onRouteFloor = (spFl === fromFl || spFl === toFl);
        const flPen = onRouteFloor ? (spFl === fromFl ? 0 : 8) : (Math.min(Math.abs(spFl - fromFl), Math.abs(spFl - toFl)) * 32 + 24);
        const score = addedM + d1 * 0.25 + flPen;
        if (score < bestScore) {
          bestScore = score;
          best = {
            key: def.key,
            kindLabel: def.label,
            icon: def.icon,
            addedMeters: addedM,
            sameFloor: spFl === fromFl,
            spot: sp
          };
        }
      }
      if (best && best.addedMeters <= 260) out.push(best);
    }
    return out.slice(0, 4);
  }

  // =========================================================================
  // #11 ZERO-GPS PEDESTRIAN DEAD RECKONING (STEP CADENCE DETECTOR)
  // =========================================================================
  function createStepCadenceDetector(opts) {
    const o = opts || {};
    const strideMeters = isFinite(Number(o.strideMeters)) ? Math.max(0.45, Math.min(1.1, Number(o.strideMeters))) : 0.72;
    const peakThreshold = isFinite(Number(o.peakThreshold)) ? Number(o.peakThreshold) : 1.18;
    const minStepIntervalMs = isFinite(Number(o.minStepIntervalMs)) ? Number(o.minStepIntervalMs) : 330;
    let gravity = 9.81;
    let prevDyn = 0;
    let rising = false;
    let lastStepMs = 0;
    let stepCount = 0;

    function pushSample(ax, ay, az, tsMs) {
      if (!isFinite(ax) || !isFinite(ay) || !isFinite(az)) return { stepped: false, steps: stepCount, meters: stepCount * strideMeters };
      const now = isFinite(Number(tsMs)) ? Number(tsMs) : Date.now();
      const mag = Math.sqrt(ax * ax + ay * ay + az * az);
      // Low-pass filter gravity component so phone tilt doesn't create false steps
      gravity = gravity * 0.88 + mag * 0.12;
      const dyn = mag - gravity;
      let stepped = false;
      if (dyn > prevDyn) {
        rising = true;
      } else if (rising && prevDyn >= peakThreshold && (now - lastStepMs) >= minStepIntervalMs) {
        stepCount++;
        lastStepMs = now;
        stepped = true;
        rising = false;
      } else {
        rising = false;
      }
      prevDyn = dyn;
      return { stepped, steps: stepCount, meters: Number((stepCount * strideMeters).toFixed(2)) };
    }

    function reset() {
      stepCount = 0;
      prevDyn = 0;
      rising = false;
      lastStepMs = 0;
    }

    return {
      pushSample,
      reset,
      getStats: () => ({ steps: stepCount, meters: Number((stepCount * strideMeters).toFixed(2)), strideMeters })
    };
  }

  // =========================================================================
  // #12 EPHEMERAL "MEET IN THE MIDDLE" LANDMARK RESOLVER
  // =========================================================================
  function findMeetInTheMiddleSpot(ptA, ptB, spots) {
    if (!ptA || !ptB || !isFinite(ptA.lat) || !isFinite(ptA.lon) || !isFinite(ptB.lat) || !isFinite(ptB.lon)) return null;
    const midLat = (Number(ptA.lat) + Number(ptB.lat)) * 0.5;
    const midLon = (Number(ptA.lon) + Number(ptB.lon)) * 0.5;
    const flA = parseFloorNum(ptA.floor);
    const flB = parseFloorNum(ptB.floor);
    const midFlNum = Math.round((flA + flB) * 0.5);
    const midFlCode = midFlNum === 0 ? "U0" : (midFlNum > 0 ? ("U" + midFlNum) : ("D" + Math.abs(midFlNum)));
    const MEET_CATS = new Set(["cafe", "dining", "atrium", "lobby", "anchor", "shop", "cinema", "service", "pharmacy", "library"]);

    let best = null, bestScore = Infinity;
    if (Array.isArray(spots) && spots.length) {
      for (const sp of spots) {
        if (!sp || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
        if (sp.accessTier && String(sp.accessTier).toLowerCase() !== "public") continue;
        if (sp.blocked === true || sp.publicAccess === false) continue;
        const st = String(sp.status || (sp.accessibility && sp.accessibility.status) || "").toLowerCase();
        if (/^(?:out_of_service|closed|restricted|unavailable|broken)$/.test(st)) continue;
        const cat = String(sp.category || "").toLowerCase();
        if (!MEET_CATS.has(cat)) continue;
        const lbl = String(sp.label || sp.name || "").trim();
        if (!lbl || lbl.length < 2) continue;
        const dA = haversineM(ptA.lat, ptA.lon, sp.lat, sp.lon);
        const dB = haversineM(ptB.lat, ptB.lon, sp.lat, sp.lon);
        const spFl = parseFloorNum(sp.floor);
        const flCost = (Math.abs(spFl - flA) + Math.abs(spFl - flB)) * 18;
        const balancePen = Math.abs(dA - dB) * 0.55;
        const catBonus = (cat === "cafe" || cat === "atrium" || cat === "lobby" || cat === "dining") ? -14 : 0;
        const score = (dA + dB) + flCost + balancePen + catBonus;
        if (score < bestScore) {
          bestScore = score;
          best = {
            label: lbl,
            category: cat,
            code: sp.code || "",
            lat: Number(sp.lat),
            lon: Number(sp.lon),
            floor: sp.floor || midFlCode,
            distFromAM: Math.round(dA),
            distFromBM: Math.round(dB),
            isNamedLandmark: true
          };
        }
      }
    }
    if (best) return best;
    return {
      label: "Midpoint Square",
      category: "meeting_point",
      code: "",
      lat: midLat,
      lon: midLon,
      floor: midFlCode,
      distFromAM: Math.round(haversineM(ptA.lat, ptA.lon, midLat, midLon)),
      distFromBM: Math.round(haversineM(ptB.lat, ptB.lon, midLat, midLon)),
      isNamedLandmark: false
    };
  }

  // =========================================================================
  // #13 PERSISTENT OFFLINE "SAVED CAR CARD" PNG GENERATOR (100% LOCAL CANVAS)
  // =========================================================================
  function renderSavedCarCardCanvas(opts) {
    return new Promise((resolve, reject) => {
      if (typeof document === "undefined") {
        reject(new Error("Canvas unavailable outside browser"));
        return;
      }
      const o = opts || {};
      const W = 1080, H = 1350;
      const cv = document.createElement("canvas");
      cv.width = W;
      cv.height = H;
      const ctx = cv.getContext("2d");
      if (!ctx) { reject(new Error("2D context unavailable")); return; }

      // Background dark-navy studio gradient
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, "#0B1622");
      bg.addColorStop(0.55, "#112236");
      bg.addColorStop(1, "#0D2D24");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const roundRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      };

      // Top brand bar
      ctx.fillStyle = "#6EE7B7";
      ctx.font = "800 30px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText("INDOORSTEP · SAVED CAR CARD", 72, 102);

      const savedStamp = o.savedAtLabel || new Date().toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
      ctx.fillStyle = "#94A3B8";
      ctx.font = "600 26px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText("Saved " + savedStamp + " · Works 100% Offline", 72, 146);

      // Main info card
      roundRect(64, 186, W - 128, 390, 32);
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fill();
      ctx.strokeStyle = "rgba(110,231,183,0.34)";
      ctx.lineWidth = 3;
      ctx.stroke();

      // Floor pill
      const flLabel = String(o.floorLabel || "Ground Floor").slice(0, 28);
      roundRect(104, 228, Math.min(460, Math.max(220, flLabel.length * 24 + 64)), 68, 34);
      ctx.fillStyle = "#10B981";
      ctx.fill();
      ctx.fillStyle = "#052E16";
      ctx.font = "800 34px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(flLabel, 136, 274);

      // Bay / Note headline
      const bayTxt = String(o.bayNote || o.deckLabel || "My Parked Car").trim().slice(0, 38);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "800 54px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(bayTxt, 104, 376, W - 208);

      // Venue & deck subtitle
      const venueSub = [o.venueName || "", o.deckLabel && o.deckLabel !== bayTxt ? o.deckLabel : ""].filter(Boolean).join(" · ").slice(0, 64);
      ctx.fillStyle = "#CBD5E1";
      ctx.font = "600 30px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(venueSub || "Offline Indoor Return Anchor", 104, 428, W - 208);

      // IndoorStep Code pill
      const codeStr = String(o.code || "").trim();
      roundRect(104, 466, W - 208, 76, 18);
      ctx.fillStyle = "rgba(15,23,42,0.72)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148,163,184,0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#6EE7B7";
      ctx.font = "700 32px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(codeStr.slice(0, 42) || "INDOORSTEP CODE", 132, 515, W - 264);

      // Lower section: QR code + optional pillar photo
      const hasPhoto = Boolean(o.photoDataUrl && String(o.photoDataUrl).startsWith("data:image/"));
      const qrBoxSize = hasPhoto ? 440 : 520;
      const qrX = hasPhoto ? 80 : Math.round((W - qrBoxSize) * 0.5);
      const qrY = 626;

      roundRect(qrX, qrY, qrBoxSize, qrBoxSize + 64, 28);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();

      const drawQrAndFinish = (qrImg, photoImg) => {
        if (qrImg) {
          const pad = 28;
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(qrImg, qrX + pad, qrY + pad, qrBoxSize - pad * 2, qrBoxSize - pad * 2);
          ctx.restore();
        } else {
          ctx.fillStyle = "#0F172A";
          ctx.font = "700 28px system-ui, sans-serif";
          ctx.fillText("Scan in IndoorStep", qrX + 80, qrY + qrBoxSize * 0.5);
        }
        ctx.fillStyle = "#0F172A";
        ctx.font = "800 24px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("SCAN TO WALK BACK TO CAR", qrX + qrBoxSize * 0.5, qrY + qrBoxSize + 40, qrBoxSize - 24);
        ctx.textAlign = "left";

        if (photoImg && hasPhoto) {
          const pX = qrX + qrBoxSize + 40;
          const pW = W - pX - 80;
          const pH = qrBoxSize + 64;
          ctx.save();
          roundRect(pX, qrY, pW, pH, 28);
          ctx.clip();
          const sc = Math.max(pW / (photoImg.width || 1), pH / (photoImg.height || 1));
          const dw = photoImg.width * sc, dh = photoImg.height * sc;
          ctx.drawImage(photoImg, pX + (pW - dw) * 0.5, qrY + (pH - dh) * 0.5, dw, dh);
          ctx.restore();
          roundRect(pX, qrY, pW, pH, 28);
          ctx.strokeStyle = "rgba(255,255,255,0.28)";
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        // Footer
        ctx.fillStyle = "#94A3B8";
        ctx.font = "600 24px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("indoorstep.org · Zero account · Zero tracking · Saved locally to your device", W * 0.5, H - 58, W - 96);
        ctx.textAlign = "left";
        resolve(cv);
      };

      const loadImg = (src, revokeAfter) => new Promise(res => {
        if (!src || typeof Image === "undefined") { res(null); return; }
        const im = new Image();
        im.onload = () => { if (revokeAfter) try { URL.revokeObjectURL(src); } catch (_) {} res(im); };
        im.onerror = () => { if (revokeAfter) try { URL.revokeObjectURL(src); } catch (_) {} res(null); };
        im.src = src;
      });

      // Ensure explicit pixel width/height on SVG so Safari/iOS WebKit & Firefox rasterize QR crisply onto canvas!
      let qrSrc = o.qrDataUrl || "";
      let revokeQr = false;
      if (o.qrSvgString) {
        let sizedSvg = String(o.qrSvgString);
        if (!/\bwidth\s*=/i.test(sizedSvg)) {
          sizedSvg = sizedSvg.replace(/<svg\b/i, '<svg width="512" height="512"');
        }
        if (typeof Blob !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
          qrSrc = URL.createObjectURL(new Blob([sizedSvg], { type: "image/svg+xml;charset=utf-8" }));
          revokeQr = true;
        } else {
          qrSrc = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sizedSvg);
        }
      }

      Promise.all([
        loadImg(qrSrc, revokeQr),
        hasPhoto ? loadImg(o.photoDataUrl, false) : Promise.resolve(null)
      ]).then(([qrImg, photoImg]) => drawQrAndFinish(qrImg, photoImg));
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
    findMidRoutePitstops,
    createStepCadenceDetector,
    findMeetInTheMiddleSpot,
    renderSavedCarCardCanvas,
    loadCarPhoto,
    saveCarPhoto,
    clearCarPhoto,
    compressImageFileToDataUrl
  };
});
