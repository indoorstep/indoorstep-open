"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const t0 = Date.now();
const CP = require("./indoorstep.js");
const loadMs = Date.now() - t0;

console.log("Running IndoorStep v" + CP.VERSION + " (Frozen Public Standard) verification suite...");
console.log("  Loaded " + CP.getCityCount().toLocaleString() + " world places (Layer-1 metros: " + CP.METROS.length + ") lazily in " + loadMs + " ms\n");
assert(CP.getCityCount() >= 23000, "Expected >= 23,000 named places loaded");

// 1. Verify iconic downtown mental maps & closed inter-metro corridors!
const iconicChecks = [
  ["Notre Dame, Paris", 48.85341, 2.34880, "FRPAR", 20],
  ["Eiffel Tower, Paris", 48.85837, 2.29448, "FRPAR", 4500],
  ["Tokyo Station", 35.68124, 139.76712, "JPTYO", 20],
  ["Shibuya Crossing", 35.65948, 139.70055, "JPTYO", 6800],
  ["Westfield Stratford", 51.54321, -0.00612, "GBLON", 9600],
  ["London Heathrow", 51.47002, -0.45429, "GBLHR", 20],
  ["Bengaluru Whitefield", 12.96980, 77.75000, "INWFD", 5200],
  ["Marathahalli West (Corridor)", 12.97560, 77.69300, "INBLM", 9800],
  ["Marathahalli East (Corridor)", 12.97560, 77.69715, "INWFM", 9800],
  ["London-Heathrow Midpoint", 51.48800, -0.29000, "GBSUT", 9800],
  ["Golden Gate Bridge", 37.81990, -122.47830, "USSFO", 7500],
  ["Colosseum, Rome", 41.89020, 12.49220, "ITROM", 1200],
  ["Statue of Liberty", 40.68925, -74.04450, "USNYC", 9500],
  ["Coimbatore", 11.01684, 76.95583, "INCJB", 20],
  ["Reykjavik (Nordic Hub)", 64.14658, -21.94264, "ISREK", 20],
  ["Anchorage (Alaskan Hub)", 61.21806, -149.90028, "USANC", 20]
];
const vectors = [];
for (const [label, lat, lon, expId, maxDistM] of iconicChecks) {
  const e = CP.encode(lat, lon);
  assert.strictEqual(e.anchor.id, expId, label + ": expected " + expId + ", got " + e.anchor.id);
  assert.notStrictEqual(e.anchor.type, "grid", label + " fell into raw grid!");
  assert(e.offsets.dist <= maxDistM, label + ": offset " + e.offsets.dist.toFixed(0) + "m > " + maxDistM + "m");
  assert.strictEqual(e.compact.length, 15);
  assert.strictEqual(e.building10m.replace(/-/g, "").length, 15);
  assert.strictEqual(e.privacy100m.replace(/-/g, "").length, 15);
  console.log("  ✓ " + label.padEnd(30) + " => " + e.display + "  (" + (e.offsets.dist / 1000).toFixed(2) + " km)");
  vectors.push({
    name: label, lat, lon,
    code_3m: e.code, code_10m: e.building10m, code_100m: e.privacy100m,
    grid_code: e.gridCode, decoded_lat: Number(e.center.lat.toFixed(7)), decoded_lon: Number(e.center.lon.toFixed(7))
  });
}

// 2. Verify Power-of-2 Meridian Seam Continuity (ZERO E-W jump across N-S seams in 60.5°S..60.5°N!)
const seamLat = -90 + Math.floor((45.0 + 90) / 0.178) * 0.178;
const seamLon = 10.12345;
const south = CP.encode(seamLat - 0.00002, seamLon, { forceGrid: true });
const north = CP.encode(seamLat + 0.00002, seamLon, { forceGrid: true });
assert.strictEqual(south.parts.ew, north.parts.ew, "Meridian hemisphere flipped across N-S seam!");
assert(Math.abs(south.offsets.dE - north.offsets.dE) < 5, "Meridian seam E-W jump too large: " + Math.abs(south.offsets.dE - north.offsets.dE).toFixed(2) + "m");
console.log("\n✓ Power-of-2 Meridian Seam Continuity verified: ΔE across N-S seam = " + Math.abs(south.offsets.dE - north.offsets.dE).toFixed(2) + " m");

// 3. Verify 0.0 m High-Latitude Corner Skew at 60°N, 75°N, and 82°S!
for (const [lbl, la, lo] of [["Oslo 60°N corner", 60.08, 10.89], ["Svalbard 75°N corner", 75.08, 15.25], ["Antarctic 82°S", -82.1, -45.0]]) {
  const e = CP.encode(la, lo, { forceGrid: true });
  const d = CP.decode(e.code);
  const err = CP.haversineMeters(la, lo, d.lat, d.lon);
  assert(err <= 2.4, lbl + " skew error too high: " + err.toFixed(2) + " m");
  console.log("✓ High-latitude corner test (" + lbl + "): " + e.code + " -> exact WGS84 err " + err.toFixed(2) + " m");
  vectors.push({ name: lbl, lat: la, lon: lo, code_3m: e.code, code_10m: e.building10m, code_100m: e.privacy100m, grid_code: e.gridCode, decoded_lat: Number(d.lat.toFixed(7)), decoded_lon: Number(d.lon.toFixed(7)) });
}

// 4. Probe 8 Reproduction: 5,000 Layer-1 Border Halo Points (WITHOUT anchorId -> 0 FLIPS!)
let seed = 42;
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
let borderFlips = 0, maxBorderErr = 0;
for (let i = 0; i < 5000; i++) {
  const m = CP.METROS[i % 100];
  const side = i % 4;
  const jitter = (rand() - 0.5) * 20;
  const along = (rand() - 0.5) * 19960;
  let dN, dE;
  if (side === 0) { dN = 9980 + jitter; dE = along; }
  else if (side === 1) { dN = -9980 + jitter; dE = along; }
  else if (side === 2) { dN = along; dE = 9980 + jitter; }
  else { dN = along; dE = -9980 + jitter; }
  const lat = m.lat + dN / CP.mPerDegLat(m.lat);
  const lon = CP.wrapDeltaLon(m.lon + dE / CP.mPerDegLon(lat));
  const e1 = CP.encode(lat, lon);
  const d1 = CP.decode(e1.code);
  const err = CP.haversineMeters(lat, lon, d1.lat, d1.lon);
  if (err > maxBorderErr) maxBorderErr = err;
  const e2 = CP.encode(d1.lat, d1.lon); // Strict no-anchorId idempotency!
  if (e2.code !== e1.code) borderFlips++;
}
assert.strictEqual(borderFlips, 0, "Layer-1 border halo flips detected: " + borderFlips);
console.log("✓ Probe 8 (5,000 ±9,980 m Layer-1 border points): 0 / 5,000 flips (down from 224!) | maxErr = " + maxBorderErr.toFixed(2) + " m");

// 5. 5,000 Layer-2 Tile Seam Points (WITHOUT anchorId -> 0 FLIPS!)
let seamFlips = 0;
for (let i = 0; i < 5000; i++) {
  const row = 200 + (i % 600);
  const sLat = -90 + row * 0.178 + (rand() - 0.5) * 0.0001;
  const sLon = (rand() - 0.5) * 359.9;
  const e1 = CP.encode(sLat, sLon, { forceGrid: true });
  const d1 = CP.decode(e1.code);
  const e2 = CP.encode(d1.lat, d1.lon, { forceGrid: true });
  if (e2.code !== e1.code) seamFlips++;
}
assert.strictEqual(seamFlips, 0, "Layer-2 seam flips detected: " + seamFlips);
console.log("✓ Layer-2 Tile Seam Stress Test (5,000 seam points): 0 / 5,000 flips!");

// 6. Test 10,000 random global coordinates (strict NO-anchorId idempotency!)
let maxErrM = 0, metroHits = 0, l2Hits = 0, gridHits = 0;
seed = 2026;
for (let i = 0; i < 10000; i++) {
  let lat, lon;
  if (i < 2500) {
    const m = CP.METROS[i % CP.METROS.length];
    lat = m.lat + (rand() - 0.5) * 0.14;
    lon = m.lon + (rand() - 0.5) * 0.14;
  } else {
    lat = (rand() - 0.5) * 179.6;
    lon = (rand() - 0.5) * 359.99;
  }
  const enc = CP.encode(lat, lon);
  assert.strictEqual(enc.compact.length, 15);
  assert(!/[ILOU]/.test(enc.parts.check));
  const dec = CP.decode(enc.code);
  const err = CP.haversineMeters(lat, lon, dec.lat, dec.lon);
  if (err > maxErrM) maxErrM = err;
  assert(err <= 3.6, "Round-trip error " + err.toFixed(2) + "m at " + lat + "," + lon);
  // Strict global idempotency WITHOUT anchorId!
  const re = CP.encode(dec.lat, dec.lon);
  assert.strictEqual(re.code, enc.code, "Global idempotency mismatch: " + enc.code + " vs " + re.code);
  assert(CP.validate(enc.building10m).valid);
  assert(CP.validate(enc.privacy100m).valid);
  if (enc.anchor.type === "metro") metroHits++; else if (enc.anchor.type === "city") l2Hits++; else gridHits++;
}
console.log("✓ 10,000 global coordinates passed (0 idempotency flips)! Max err: " + maxErrM.toFixed(2) + " m | Metros: " + metroHits + " | L2: " + l2Hits + " | Grid: " + gridHits);

// 7. Exhaustive GF(32) Checksum Proof across 3.33m, 10m Building (P=0), AND 100m Privacy (X+0)!
let missedSingle = 0, missedSwap = 0;
const chkSamples = [
  ["FRPARN055W3988", true],
  ["FRPARN055W3980", true],
  ["FRPARN05XW39X0", true],
  ["0X7PEN699W5739", false]
];
for (const [core14, isCity] of chkSamples) {
  const chk = CP.calcCheckChar(core14);
  assert(CP.B32.includes(chk) && !/[ILOU]/.test(chk));
  for (let i = 0; i < 14; i++) {
    const alph = (i < 5 && isCity) ? CP.CITY_SAFE : CP.B32;
    for (let k = 0; k < alph.length; k++) {
      if (alph[k] === core14[i]) continue;
      if (CP.calcCheckChar(core14.slice(0, i) + alph[k] + core14.slice(i + 1)) === chk) missedSingle++;
    }
  }
  for (let i = 0; i < 13; i++) {
    if (core14[i] === core14[i + 1]) continue;
    const sw = core14.slice(0, i) + core14[i + 1] + core14[i] + core14.slice(i + 2);
    if (CP.calcCheckChar(sw) === chk) missedSwap++;
  }
}
assert.strictEqual(missedSingle, 0, "Missed single-char typo!");
assert.strictEqual(missedSwap, 0, "Missed adjacent swap!");
console.log("✓ GF(32) Checksum verified on 3.33m, 10m, AND 100m privacy tiers: 0 missed typos, 0 missed swaps, 0 I/L/O/U!");

// 8. Offline O(1) GF(32) Typo Recovery (digit, anchor, swap, local 10-ch, len-16 deletion, len-14 insertion!)
const eiffel = CP.encode(48.85837, 2.29448);
assert.strictEqual(CP.suggestCorrections("FRPAR-N065-W398-82", 48.85, 2.30)[0].code, eiffel.code);
assert.strictEqual(CP.suggestCorrections("FRPAZ-N055-W398-82")[0].code, eiffel.code);
assert.strictEqual(CP.suggestCorrections("FRPAR-N505-W398-82")[0].code, eiffel.code);
assert.strictEqual(CP.suggestCorrections("FRPAR-N0055-W398-82")[0].code, eiffel.code);
assert.strictEqual(CP.suggestCorrections("FRPA-N055-W398-82")[0].code, eiffel.code);
assert.strictEqual(CP.suggestCorrections("N065-W398-82", 48.85, 2.30, 5, "FRPAR")[0].code, eiffel.code);
const vBroken = CP.validate("FRPAR-N065-W398-82", null, 48.85, 2.30);
assert(!vBroken.valid && vBroken.corrections.length > 0 && vBroken.corrections[0].code === eiffel.code);
console.log("✓ Offline GF(32) suggestCorrections() passed digit, anchor, swap, local 10-ch, len-14 & len-16 recovery!");

// 9. Standalone ZERO-EXTERNAL-FILE VM Test (Embedded Tier-0 173 Metros incl. 6 Nordic/Alaskan hubs!)
const sandbox = { self: {} };
sandbox.self = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "indoorstep.js"), "utf8"), sandbox);
const Solo = sandbox.IndoorStep;
assert.strictEqual(Solo.getCityCount(), 173, "Expected 173 Tier-0 embedded metros");
assert.strictEqual(Solo.encode(48.85837, 2.29448).code, eiffel.code);
assert.strictEqual(Solo.decode(eiffel.code).anchor.id, "FRPAR");
assert.strictEqual(Solo.encode(64.14658, -21.94264).anchor.id, "ISREK");
console.log("✓ Zero-external-file standalone indoorstep.js verified (173 embedded Tier-0 metros)!");

// 10. Clean v1.0 Own-URL Parsing, Canonicalize(), Checked 3D Floor (::K), Native Scripts & State-Disambiguated Cities
assert(CP.parseAny("https://indoorstep.org/" + eiffel.code + "-F3").ok);
assert(CP.parseAny("indoorstep.org/" + eiffel.code).ok);
assert(CP.parseAny("https://indoorstep.org/" + eiffel.code + "-F3").ok);
assert(CP.parseAny("https://indoorstep.org/" + eiffel.code + "-F3").ok);
assert(CP.parseAny("indoorstep.org/" + eiffel.code).ok);
assert.strictEqual(CP.decode("https://indoorstep.org/" + eiffel.code + "-F3").floor, "U3");
assert.strictEqual(CP.decode("https://indoorstep.org/" + eiffel.code + "-D2.5:C42").floor, "D2.5");
assert.strictEqual(CP.decode("https://indoorstep.org/" + eiffel.code + "-D2.5:C42").spot, "C42");
// Legacy slash floor & unchecked 100m privacy formats must be strictly rejected
assert(!CP.validate(eiffel.code + "/U3").valid, "Legacy slash floor /U3 must be rejected");
assert(!CP.validate(eiffel.code + "/D2.5/C42").valid, "Legacy slash floor/spot /D2.5/C42 must be rejected");
assert(!CP.validate("FRPAR-N05X-W39X").valid, "Legacy unchecked 100m privacy must be rejected");
const blmAlias = CP.encode(12.9756, 77.5993, { anchorId: "INBLM" });
const canon = CP.canonicalize(blmAlias.code);
assert(!canon.isCanonical && canon.canonicalCode.startsWith("INBLR-"));
const flChk = CP.encode(51.54321, -0.00612, { floor: "U4", spot: "WARD3B", checkedFloor: true });
assert(flChk.code.includes("-U4:WARD3B::") && flChk.code === flChk.urlCode);
assert(CP.validate(flChk.code).valid && CP.validate(flChk.code).floorChecked);
assert(CP.validate(flChk.urlCode).valid && CP.validate(flChk.urlCode).floorChecked);
assert(!CP.validate(flChk.code.replace("::", "*")).valid, "Legacy * checked-3D delimiter must be rejected");
assert(!CP.validate(flChk.code.replace("-U4:", "-U8:")).valid);
// Outdoor 2D spot label without fake U0!
const gateOnly = CP.encode(51.54321, -0.00612, { spot: "GATE2" });
assert(gateOnly.code.endsWith(":GATE2") && !gateOnly.floor && gateOnly.spot === "GATE2");
assert(CP.decode(gateOnly.code).spot === "GATE2" && CP.decode(gateOnly.code).floor === "");
// Format versioning: /v1/ transparent alias & /v2/ reserved graceful rejection
assert.strictEqual(CP.decode("https://indoorstep.org/v1/" + flChk.code).code, flChk.code);
const v2Check = CP.validate("https://indoorstep.org/v2/" + flChk.code);
assert(!v2Check.valid && v2Check.unsupportedVersion === 2);
const v2Any = CP.parseAny("https://indoorstep.org/v2/" + flChk.code);
assert(!v2Any.ok && v2Any.unsupportedVersion === 2);
const nav3 = CP.navigate3D("GBLON-N392-E837-5" + CP.calcCheckChar("GBLONN392E8375") + "-U0:LIFT-A", "GBLON-N398-E843-30-D2.5:C42");
assert.strictEqual(nav3.verticalAction, "down");
assert.strictEqual(nav3.verticalDelta, -2.5);
assert.strictEqual(nav3.targetSign, "C42");
assert(nav3.horizontalMeters > 70 && nav3.horizontalMeters < 95);
assert.strictEqual(CP.parseAny("東京").formats.indoorstep.anchor.id, "JPTYO");
assert.strictEqual(CP.parseAny("बेंगलुरु").formats.indoorstep.anchor.id, "INBLR");
assert.strictEqual(CP.parseAny("القاهرة").formats.indoorstep.anchor.id, "EGCAI");
assert.strictEqual(CP.parseAny("கோயம்புத்தூர்").formats.indoorstep.anchor.id, "INCJB");
const hyd = CP.parseAny("Hyderabad");
assert(hyd.ok && hyd.disambiguations.length >= 2 && hyd.disambiguations.some(d => d.id === "INHYD") && hyd.disambiguations.some(d => d.id === "PKHYD"));
const spr = CP.parseAny("Springfield");
assert(spr.ok && spr.disambiguations.length === 6 && spr.disambiguations.some(d => d.name === "Springfield, IL") && spr.disambiguations.some(d => d.name === "Springfield, MA"));
const flEnc = CP.encode(51.54321, -0.00612, { floor: "U3" });
assert(flEnc.floorUncheckedWarning === true && flEnc.spoken.includes("Up 3 floors"));
const forgChk = CP.calcCheckChar("GBLONN017W0085");
const forgHit = CP.parseAny("UKLON N17 W8 5·" + forgChk);
assert(forgHit.ok && forgHit.anchorId === "GBLON");
// Compact unspaced, zero-stripped & case-insensitive shorthand (e.g. gboxfN12E21q -> GBOXF-N012-E002-1Q)
const sh1 = CP.parseAny("gboxfN12E21q");
assert(sh1.ok && sh1.autoPadded && sh1.canonicalCode === "GBOXF-N012-E002-1Q");
const sh2 = CP.parseAny("gboxfn12e21q-u1");
assert(sh2.ok && sh2.autoPadded && sh2.canonicalCode === "GBOXF-N012-E002-1Q-U1" && sh2.floor === "U1");
assert(!CP.parseAny("gboxfn12e21q/u1").ok, "Legacy slash shorthand /u1 must be rejected");
const sh3 = CP.parseAny("gboxfN12E0021q");
assert(sh3.ok && sh3.autoPadded && sh3.canonicalCode === "GBOXF-N012-E002-1Q");
const shLoc = CP.parseAny("n12e21q", { referenceAnchorId: "gboxf" });
assert(shLoc.ok && shLoc.autoPadded && shLoc.canonicalCode === "GBOXF-N012-E002-1Q");
const shTypo = CP.parseAny("gboxfN13E21q");
assert(!shTypo.ok && shTypo.corrections.length > 0 && shTypo.corrections[0].code === "GBOXF-N012-E002-1Q");
const csvRows = CP.batchEncodeCSV("name,lat,lon,floor\nEiffel,48.85837,2.29448,F2\nShibuya,35.65948,139.70055,B1");
assert.strictEqual(csvRows.length, 2);
assert.strictEqual(CP.converters.toDigipin(28.622788, 77.213033), "39J-49L-L8T4");
console.log("✓ Own-URL, canonicalize(), checked -U4::K, state-disambiguated Springfields, native scripts, & DIGIPIN passed!");

// 10b. v2.4.1 Round 7 Regression Guards (Search Pack, Exact Town NearestPlace, Dedup & Antimeridian Wrap)
const sp = require("./indoorstep-search-pack.js");
assert(CP.loadSearchPack(sp) > 150000, "Expected >150k search pack places");
assert(CP.getSearchPlaceCount() > 200000, "Expected >200k total searchable places");
const npZer = CP.nearestPlace(46.025, 7.752, 50);
assert(npZer && npZer.summary.includes("Zermatt") && npZer.distanceM < 700, "Expected exact village Zermatt <700m, got: " + JSON.stringify(npZer));
const zerHits = CP.searchCities("Zermatt", 10).filter(c => c.id === "CHZER");
assert.strictEqual(zerHits.length, 1, "Expected deduplicated Zermatt search result (no duplicate [city]+[place])");
const npFiji = CP.nearestPlace(-16.78, -179.99, 100);
assert(npFiji && npFiji.name === "Savusavu" && npFiji.distanceM < 75000, "Antimeridian nearestPlace near Fiji failed: " + JSON.stringify(npFiji));
// Double-loadCityPack idempotency guard (must NOT wipe L2_LINES!)
CP.loadCityPack(require("./indoorstep-cities.js"));
assert.strictEqual(CP.getCityCount(), 39671, "Repeated loadCityPack must remain idempotent!");
assert(CP.anchorForLatLon(-16.779, 179.336, false).id === "FJSAV", "anchorForLatLon after reload failed");
console.log("✓ v2.4.1 search pack (210k), exact town nearestPlace, Zermatt dedup, antimeridian wrap & reload idempotency passed!");

// 10c. v2.4.2 Round 8 Red-Team Regression Guards (null/lat bounds, floor validation, lon>180 nearestPlace, Soho/Manhattan/JFK/Indiranagar ranking)
assert.throws(() => CP.encode(null, null), /Invalid coordinates/);
assert.throws(() => CP.encode("", ""), /Invalid coordinates/);
assert.throws(() => CP.encode(90.0001, 0), /Invalid latitude/);
assert.throws(() => CP.encode(-999, 0), /Invalid latitude/);
assert.throws(() => CP.encode(48.85837, 2.29448, { floor: "evil<script>" }), /Invalid 3D floor/);
const npWrap = CP.nearestPlace(-16.78, 180.05, 100);
assert(npWrap && npWrap.name === "Savusavu", "nearestPlace(lon=180.05) wrap failed: " + JSON.stringify(npWrap));
assert.strictEqual(CP.searchCities("Soho", 5)[0].id, "GBLON", "Soho must rank London #1, not Somalia SOHOB!");
assert.strictEqual(CP.searchCities("Manhattan", 5)[0].id, "USNYC", "Manhattan must rank New York #1!");
assert.strictEqual(CP.searchCities("JFK", 5)[0].country, "US", "JFK Airport must resolve!");
assert.strictEqual(CP.searchCities("Indiranagar", 5)[0].id, "INBLR", "Indiranagar must resolve inside INBLR!");
// Plaque note (?n=...) extraction, 40-char cap & anti-phishing filters
assert.strictEqual(CP.sanitizeNote("Blue Zone Lift B"), "Blue Zone Lift B");
assert.strictEqual(CP.sanitizeNote("EV Bay #14 (150kW)"), "EV Bay #14 (150kW)");
assert.strictEqual(CP.sanitizeNote("PAY AT SCAM.COM NOW"), "");
assert.strictEqual(CP.sanitizeNote("Call 555-123-4567"), "");
assert.strictEqual(CP.sanitizeNote("help@evil.org"), "");
assert.strictEqual(CP.sanitizeNote("https://phish.me/pay"), "");
const shareWithNote = CP.buildShareUrl("GBLON-N398-E843-30-D2.5:C42", { note: "Blue Zone Lift B" });
assert.strictEqual(shareWithNote, "https://indoorstep.org/GBLON-N398-E843-30-D2.5:C42?n=Blue+Zone+Lift+B");
assert.strictEqual(CP.buildShareUrl("GBLON-N398-E843-30-D2.5:C42", { note: "Blue Zone Lift B", shortDomain: true }), "https://indoorstep.org/GBLON-N398-E843-30-D2.5:C42?n=Blue+Zone+Lift+B");
const parsedWithNote = CP.parseAny(shareWithNote);
assert(parsedWithNote.ok && parsedWithNote.note === "Blue Zone Lift B" && parsedWithNote.canonicalCode === "GBLON-N398-E843-30-D2.5:C42");
console.log("✓ v2.4.2 Round 8 red-team & anti-phishing plaque note (?n=) guards passed!");

// 10d. Hospital Fingerpost & Ordered Multi-Stop Journeys (X1/X2/X3 URL, X1 -> X2 -> X3 text, from x1 to x2 to x3, Cross-City & ?to= alias)
const fpFrom = CP.encode(51.54210, -0.00790, { floor: "U0", spot: "JUNC-A" });
const fpVia  = CP.encode(51.54260, -0.00710, { floor: "U0", spot: "LIFT-B" });
const fpTo   = CP.encode(51.54321, -0.00612, { floor: "U4", spot: "WARD4B" });
const fpToBase = fpTo.coreCode.slice(6);
const fpViaBase = fpVia.coreCode.slice(6);
const fpBuilt = CP.buildRouteUrl(fpFrom.code, fpTo.code);
assert(fpBuilt.ok && fpBuilt.compactTo === true, "Same-anchor Fingerpost must compress TO to 10-char local!");
assert(fpBuilt.routeCode.includes(" -> " + fpToBase + "-U4:WARD4B"), "Expected clean arrow TO leg: " + fpBuilt.routeCode);
assert(fpBuilt.shareUrl === "https://indoorstep.org/" + fpFrom.code + "/" + fpToBase + "-U4:WARD4B", "Expected slash-only journey URL: " + fpBuilt.shareUrl);
assert(fpBuilt.qrPayload === fpBuilt.shareUrl.toUpperCase(), "Note-free Fingerpost QR payload must stay ISO Alphanumeric uppercase!");
const fpParsed = CP.parseRoute(fpBuilt.shareUrl);
assert(fpParsed.ok && fpParsed.isRoute && fpParsed.from.code === fpFrom.code && fpParsed.to.code === fpTo.code);
assert.strictEqual(fpParsed.nav.verticalAction, "up");
assert.strictEqual(fpParsed.nav.verticalDelta, 4);
assert.strictEqual(fpParsed.nav.targetSign, "WARD4B");
// 2-Leg Fingerpost (from x1 to x2 to x3) with Lift Bank + ?n= friendly note
const fp2Built = CP.buildRouteUrl(fpFrom.code, fpTo.code, { via: fpVia.code, note: "Cardiology Ward 4B" });
assert(fp2Built.hasVia && fp2Built.routeCode.includes(" -> " + fpViaBase + "-U0:LIFT-B -> " + fpToBase + "-U4:WARD4B"));
assert(fp2Built.shareUrl === "https://indoorstep.org/" + fpFrom.code + "/" + fpViaBase + "-U0:LIFT-B/" + fpToBase + "-U4:WARD4B?n=Cardiology+Ward+4B");
const fp2Arr = CP.buildRouteUrl([fpFrom.code, fpVia.code, fpTo.code], null, { note: "Cardiology Ward 4B" });
assert.strictEqual(fp2Arr.shareUrl, fp2Built.shareUrl);
const fp2Any = CP.parseAny(fp2Built.shareUrl);
assert(fp2Any.ok && fp2Any.isRoute && fp2Any.route.via.spot === "LIFT-B" && fp2Any.route.legs.length === 2);
assert.strictEqual(fp2Any.route.note, "Cardiology Ward 4B");
assert.strictEqual(fp2Any.route.legs[0].verticalAction, "same");
assert.strictEqual(fp2Any.route.legs[1].verticalAction, "up");
// Natural English 'from x1 to x2 to x3' & Unicode arrow '→' & /v1/ prefix!
const fpEng = CP.parseAny("from " + fpFrom.code + " to " + fpVia.code + " to " + fpTo.code);
assert(fpEng.ok && fpEng.isRoute && fpEng.route.stops.length === 3 && fpEng.route.from.spot === "JUNC-A" && fpEng.route.via.spot === "LIFT-B" && fpEng.route.to.spot === "WARD4B");
const fpUni = CP.parseAny(fpFrom.code + " → " + fpViaBase + "-U0:LIFT-B → " + fpToBase + "-U4:WARD4B");
assert(fpUni.ok && fpUni.isRoute && fpUni.route.stops.length === 3 && fpUni.route.to.code === fpTo.code);
const fpV1 = CP.parseAny("https://indoorstep.org/v1/" + fp2Built.routePath);
assert(fpV1.ok && fpV1.isRoute && fpV1.route.to.code === fpTo.code);
// Cross-city Fingerpost (London -> Heathrow) must preserve full 15-char TO
const fpLhr = CP.encode(51.47002, -0.45429, { floor: "U2", spot: "GATE14" });
const fpCross = CP.buildRouteUrl(fpFrom.code, fpLhr.code);
assert(fpCross.compactTo === false && fpCross.routeCode.includes(" -> " + fpLhr.code));
assert(CP.parseRoute(fpCross.shareUrl).to.code === fpLhr.code);
// Typo in destination leg must be caught cleanly by GF(32)
const badToUrl = fpBuilt.shareUrl.replace(fpToBase, fpToBase.slice(0, -1) + (fpToBase.slice(-1) === "0" ? "1" : "0"));
const badRt = CP.parseRoute(badToUrl);
assert(!badRt.ok && badRt.failedLeg === "to", "Expected GF(32) typo rejection on TO leg!");
console.log("✓ Clean v1 Journeys (X1/X2/X3, X1 -> X2 -> X3, from x1 to x2 to x3, /v1/, cross-city & GF(32) check) passed!");

// 10e. Indoor Maze Navigation (Multi-Hop /VIA/ Chains, ?d= Wall Facing, Compass-Free Walk-Vector Turns, Ariadne's Thread & 3D A* Venue Maze!)
const mzCar   = CP.encode(51.54200, -0.00800, { floor: "D3", spot: "C42" });
const mzLiftB_D3 = CP.encode(51.54200, -0.00730, { floor: "D3", spot: "LIFT-B" });
const mzLiftB_U0 = CP.encode(51.54200, -0.00730, { floor: "U0", spot: "LIFT-B" });
const mzLiftC_D3 = CP.encode(51.54260, -0.00730, { floor: "D3", spot: "LIFT-C" });
const mzLiftC_U0 = CP.encode(51.54260, -0.00730, { floor: "U0", spot: "LIFT-C" });
const mzStair_D3 = CP.encode(51.54200, -0.00760, { floor: "D3", spot: "STAIR-1" });
const mzStair_U0 = CP.encode(51.54200, -0.00760, { floor: "U0", spot: "STAIR-1" });
const mzMall  = CP.encode(51.54260, -0.00640, { floor: "U0", spot: "FOOD" });

// Multi-hop /VIA/ chain + ?d= wall facing
const mhBuilt = CP.buildRouteUrl(mzCar.code, mzMall.code, { vias: [mzLiftB_D3.code, mzLiftB_U0.code], facing: "W", note: "Food Court" });
assert(mhBuilt.vias.length === 2 && mhBuilt.facing && mhBuilt.facing.viewerHeadingDeg === 90);
const mhParsed = CP.parseRoute(mhBuilt.shareUrl);
assert(mhParsed.ok && mhParsed.legs.length === 3 && mhParsed.firstStepTurn && mhParsed.firstStepTurn.action === "straight");

// Warmer/Colder + Compass-Free Turn-Left/Right from consecutive scans (Zero Magnetometer!)
const stepWarmer = CP.evaluateWalkStep(mzCar.code, mzLiftB_D3.code, mzMall.code);
assert.strictEqual(stepWarmer.status, "warmer");
assert.strictEqual(stepWarmer.turnSource, "walk-vector");
assert(stepWarmer.relativeTurn && stepWarmer.relativeTurn.action === "slight-left", "Expected slight-left from E walk toward NE target, got " + JSON.stringify(stepWarmer.relativeTurn));
const wrongSpot = CP.encode(51.54200, -0.00860, { floor: "D3", spot: "DEAD-END" });
const stepColder = CP.evaluateWalkStep(mzCar.code, wrongSpot.code, mzMall.code);
assert.strictEqual(stepColder.status, "colder");
assert(stepColder.relativeTurn && (stepColder.relativeTurn.action === "u-turn" || stepColder.relativeTurn.action === "sharp-right"));

// Ariadne's Thread: Reverse recorded Breadcrumb Trail [Car -> Lift D3 -> Lift U0 -> Mall]
const ariadne = CP.reverseBreadcrumbRoute([mzCar.code, mzLiftB_D3.code, mzLiftB_U0.code, mzMall.code], { note: "My Parked Car" });
assert(ariadne.ok && ariadne.isBreadcrumbReturn && ariadne.from.code === mzMall.code && ariadne.to.code === mzCar.code && ariadne.legs.length === 3);

// 3D Offline Venue Maze Graph A* Solver (Normal vs Step-Free vs Out-of-Service Lift rerouting!)
const demoGraph = {
  name: "Westfield Mall & B3 Garage",
  nodes: [
    { id: "car", code: mzCar.code, label: "Bay C42 (D3)", kind: "bay" },
    { id: "st_d3", code: mzStair_D3.code, label: "Stairwell 1 (D3)", kind: "stairs" },
    { id: "st_u0", code: mzStair_U0.code, label: "Stairwell 1 (U0)", kind: "stairs" },
    { id: "lb_d3", code: mzLiftB_D3.code, label: "Lift Lobby B (D3)", kind: "lift" },
    { id: "lb_u0", code: mzLiftB_U0.code, label: "Lift Lobby B (U0)", kind: "lift" },
    { id: "lc_d3", code: mzLiftC_D3.code, label: "Lift Lobby C (D3)", kind: "lift" },
    { id: "lc_u0", code: mzLiftC_U0.code, label: "Lift Lobby C (U0)", kind: "lift" },
    { id: "mall", code: mzMall.code, label: "Food Court Atrium (U0)", kind: "shop" }
  ],
  edges: [
    { from: "car", to: "st_d3", type: "corridor" },
    { from: "st_d3", to: "lb_d3", type: "corridor" },
    { from: "lb_d3", to: "lc_d3", type: "corridor" },
    { id: "stairs1", from: "st_d3", to: "st_u0", type: "stairs", label: "Stairwell 1" },
    { id: "liftB", from: "lb_d3", to: "lb_u0", type: "lift", label: "Lift Bank B" },
    { id: "liftC", from: "lc_d3", to: "lc_u0", type: "lift", label: "Lift Bank C" },
    { from: "st_u0", to: "lb_u0", type: "corridor" },
    { from: "lb_u0", to: "mall", type: "corridor" },
    { from: "lc_u0", to: "mall", type: "corridor" }
  ]
};
const mNormal = CP.solveVenueMaze(demoGraph, mzCar.code, mzMall.code, { stepFree: false });
assert(mNormal.ok && mNormal.steps.length >= 3);
const mStepFree = CP.solveVenueMaze(demoGraph, mzCar.code, mzMall.code, { stepFree: true });
assert(mStepFree.ok && mStepFree.steps.every(st => st.edgeType !== "stairs" && st.edgeType !== "escalator"), "Step-free route must never use stairs!");
assert(mStepFree.nodeIds.includes("lb_u0"), "Step-free should route via closest working Lift B!");
const mBrokenLift = CP.solveVenueMaze(demoGraph, mzCar.code, mzMall.code, { stepFree: true, avoidEdges: ["liftB"] });
assert(mBrokenLift.ok && mBrokenLift.nodeIds.includes("lc_u0") && !mBrokenLift.nodeIds.includes("lb_u0"), "Out-of-service Lift B must auto-reroute via Lift C!");

// Clean v1.0 chronological routes only — legacy /VIA/, /TO/, ?via=, ?to=, and buildRouteUrl(null, ...) are strictly rejected!
assert(!CP.parseRoute("GBOXF-N012-E002-1Q via GBOXF-N014-E004-4Y").ok, "Legacy DEST via GATE must be rejected");
assert(!CP.parseRoute("gboxfN12E21q/via/N14E44y").ok, "Legacy /VIA/ route must be rejected");
assert(!CP.parseRoute("GBOXF-N012-E002-1Q?via=N014-E004-4Y").ok, "Legacy ?via= route must be rejected");
assert(!CP.parseRoute("GBLON-S094-E061-70/TO/GBLON-S093-E064-58").ok, "Legacy /TO/ route must be rejected");
assert.throws(() => CP.buildRouteUrl(null, "GBOXF-N012-E002-1Q", { via: "GBOXF-N014-E004-4Y" }), /at least 2/);

// Chronological multi-stop routing (up to 50 stops): X1/X2/X3, X1 -> X2 -> X3, from X1 to X2 to X3, and cross-city chains!
const chainedBare3 = CP.parseAny("GBLON-S094-E061-70/GBLON-S093-E064-58/GBLON-S091-E066-2G");
assert(chainedBare3.ok && chainedBare3.isRoute && chainedBare3.route.from.code === "GBLON-S094-E061-70" && chainedBare3.route.vias.length === 1 && chainedBare3.route.vias[0].code === "GBLON-S093-E064-58" && chainedBare3.route.to.code === "GBLON-S091-E066-2G" && chainedBare3.route.legs.length === 2, "Bare 3-stop X1/X2/X3 route failed");
const longStops = [];
for (let i = 0; i < 10; i++) longStops.push(CP.encode(51.540 + i * 0.0004, -0.008 + i * 0.0004).code);
const longChainedBare = CP.parseAny(longStops.join("/"));
assert(longChainedBare.ok && longChainedBare.route.vias.length === 8 && longChainedBare.route.legs.length === 9 && longChainedBare.route.from.code === longStops[0] && longChainedBare.route.to.code === longStops[9], "Unlimited 10-stop bare slash route failed");
const longChainedArrow = CP.parseAny(longStops.join(" -> "));
assert(longChainedArrow.ok && longChainedArrow.route.vias.length === 8 && longChainedArrow.route.legs.length === 9, "Unlimited 10-stop arrow route failed");
const longChainedEng = CP.parseAny("from " + longStops.join(" to "));
assert(longChainedEng.ok && longChainedEng.route.vias.length === 8 && longChainedEng.route.legs.length === 9, "Unlimited 10-stop natural English route failed");
const longViaBuilt = CP.buildRouteUrl(longStops, { note: "10-stop tour" });
assert(longViaBuilt.ok && longViaBuilt.vias.length === 8 && longViaBuilt.note === "10-stop tour", "buildRouteUrl(stops[], opts) 2-arg call failed");
const longViaParsed = CP.parseRoute(longViaBuilt.shareUrl);
assert(longViaParsed.ok && longViaParsed.vias.length === 8 && longViaParsed.legs.length === 9, "parseRoute 10-stop URL failed");
const longAriadne = CP.reverseBreadcrumbRoute(longStops);
assert(longAriadne.ok && longAriadne.vias.length === 8 && longAriadne.legs.length === 9, "Unlimited Ariadne breadcrumb return failed");
// Cross-city chained route with downstream local shorthand (Oxford -> London -> London local)
const xLon1 = CP.encode(51.5421, -0.0079);
const xLon2 = CP.encode(51.5432, -0.0061);
const xCity = CP.parseAny("GBOXF-N026-E021-13/" + xLon1.code + "/" + xLon2.local);
assert(xCity.ok && xCity.route.vias[0].code === xLon1.code && xCity.route.to.code === xLon2.code, "Cross-city downstream local shorthand failed");

console.log("✓ Indoor Maze Engine & Chronological Multi-Stop Routing (X1/X2/X3, X1 -> X2 -> X3, cross-city, 3D A* & Ariadne's Thread) passed!");

// 10c. Zero-Confusion 0/O & 1/I/l Lookalike Auto-Healing across Anchor, Offsets, Keypad, Check Char & 3D Floors
const gridZero = CP.encode(17.2, 75.5, { forceGrid: true }).code;
const gridOne = CP.encode(51.75, -1.25, { forceGrid: true }).code;
[
  ["GBLON-N398-E843-3O", "GBLON-N398-E843-30"],
  ["FRPAR-NO55-W398-82", "FRPAR-N055-W398-82"],
  ["GBL0N-N398-E843-30", "GBLON-N398-E843-30"],
  ["GB1ON-N398-E843-30", "GBLON-N398-E843-30"],
  ["GB10N-N398-E843-3O", "GBLON-N398-E843-30"],
  ["FRPAR-N055-W398-82-Ul", "FRPAR-N055-W398-82-U1"],
  ["FRPAR-N055-W398-82-UO", "FRPAR-N055-W398-82-U0"],
  ["FRPAR-N055-W398-82-Dl", "FRPAR-N055-W398-82-D1"],
  ["FRPAR-N055-W398-82-258OM", "FRPAR-N055-W398-82-2580M"],
  ["O" + gridZero.slice(1), gridZero],
  ["l" + gridOne.slice(1), gridOne],
  ["I" + gridOne.slice(1), gridOne]
].forEach(([inp, exp]) => {
  const r = CP.parseAny(inp);
  assert(r.ok && r.formats.indoorstep.code === exp, "Confusable heal failed for " + inp + " -> got " + (r.ok ? r.formats.indoorstep.code : r.error));
});
assert(!CP.validate("GBL0N-N398-E843-39").valid, "Wrong-checksum confusable anchor must still fail GF(32)");
console.log("✓ Zero-Confusion 0/O & 1/I/l Lookalike Auto-Healing (City, Grid, Offsets, Keypad, Check & Floors) passed!");

// 10g. Deep Audit Regression Guards (Checked 3D Routes, Pure Altitude Typo Recovery, Strict /VIA/ Validation, Bare ?n= & OSM lon!)
const chkA = CP.encode(51.54321, -0.00612, { floor: "U0", spot: "GATE1", checkedFloor: true });
const chkB = CP.encode(51.54350, -0.00580, { floor: "D2.5", spot: "C42", checkedFloor: true });
const chkRt = CP.buildRouteUrl(chkA, chkB, { note: "Blue Lift" });
assert(chkRt.shareUrl.includes("-U0:GATE1::") && chkRt.shareUrl.includes("-D2.5:C42::") && !chkRt.shareUrl.includes("*"), "Checked 3D route must use markdown-safe :: check delimiter: " + chkRt.shareUrl);
const chkParsed = CP.parseRoute(chkRt.shareUrl);
assert(chkParsed.ok && chkParsed.from.floorChecked && chkParsed.to.floorChecked, "Checked 3D route roundtrip failed");
assert(!CP.validate("GBOXF-N016-E026-7Q/U1/VIA/GARBAGE").valid, "Legacy /VIA/ string must fail validate()");
assert(!CP.validate("GBOXF-N016-E026-7Q/U1/VIA/N020-E024-54/U0/PARK").valid, "Legacy /VIA/ string must fail validate()");
const altChk = CP.encode(46.0207, 7.7491, { floor: "2580M", checkedFloor: true });
const altBad = CP.validate(altChk.code.replace("2580M", "2680M"));
assert(!altBad.valid && altBad.corrections.length > 0 && altBad.corrections[0].code === altChk.code, "Altitude -2680M typo must recover " + altChk.code);
const bareQs = CP.parseAny("GBOXF-N016-E026-7Q-U1?n=Flat+4");
assert(bareQs.ok && bareQs.canonicalCode === "GBOXF-N016-E026-7Q-U1" && bareQs.note === "Flat 4" && bareQs.formats.indoorstep.isCanonical === true, "Bare ?n= deep-link parse failed");
assert(bareQs.formats.osmUrl.includes("/-1.253937"), "osmUrl must contain longitude: " + bareQs.formats.osmUrl);
console.log("✓ Deep Audit Regression Guards (Checked 3D routes, altitude typo solver, strict /VIA/ validation & OSM URL) passed!");

// 10h. Corner-Case Hardening Suite (8 Production Safeguards)
// 1. All-Same-Anchor Route Compression + Collision-Safe Multi-Anchor Decode
const ccLon1 = CP.encode(51.5421, -0.0079);
const ccLhr1 = CP.encode(51.47002, -0.45429);
const ccLhr2 = CP.encode(51.47120, -0.45310);
const ccCross3 = CP.buildRouteUrl([ccLon1.code, ccLhr1.code, ccLhr2.code]);
assert(ccCross3.ok && ccCross3.allSameAnchor === false && ccCross3.compactTo === false, "Cross-city 3-stop route must disable local compression!");
assert(ccCross3.routePath === ccLon1.code + "/" + ccLhr1.code + "/" + ccLhr2.code, "Cross-city route must emit full 15-char codes on EVERY stop: " + ccCross3.routePath);
assert(ccCross3.routeCode === ccLon1.code + " -> " + ccLhr1.code + " -> " + ccLhr2.code);
const ccReturn3 = CP.buildRouteUrl([ccLon1.code, ccLhr1.code, CP.encode(51.5432, -0.0061).code]);
assert(ccReturn3.ok && !ccReturn3.allSameAnchor && ccReturn3.routePath.split("/").every(s => s.length >= 18), "A->B->A route must emit explicit anchors on every stop!");
// Bare 10-char local after switching anchors:
// (a) Non-colliding pair (GBLON -> GBLHR): local matching GBLON rejects with 1-click full-15-char suggestion
const ccLon2 = CP.encode(51.5432, -0.0061);
const wrongAncRt = CP.parseRoute(ccLon1.code + "/" + ccLhr1.code + "/" + ccLon2.local);
assert(!wrongAncRt.ok && wrongAncRt.ambiguousAnchor && wrongAncRt.corrections && wrongAncRt.corrections[0].code.includes(ccLon2.code), "Bare local matching earlier anchor after switch must reject with full-15-char suggestion!");
// (b) GF(32) prefix-colliding anchor pair (1 in 32 city pairs share the exact GF(32) anchor hash, so EVERY local collides!):
const collidingAnc = CP.METROS.find(m => m.id !== "GBLON" && CP.validate(ccLon2.local, m.id).valid);
assert(collidingAnc, "Expected a metro sharing GBLON's GF(32) prefix hash (1 in 32)");
const ccCol1 = CP.encode(collidingAnc.lat, collidingAnc.lon);
const ambigRt = CP.parseRoute(ccLon1.code + "/" + ccCol1.code + "/" + ccLon2.local);
assert(!ambigRt.ok && ambigRt.ambiguousAnchor && ambigRt.corrections && ambigRt.corrections.length >= 2, "Bare local colliding with 2 seen anchors must reject as ambiguous!");

// 2. Checked-3D :: delimiter (spot-only, floor-only, floor+spot, zero '*' in routes)
const spotChk = CP.encode(51.54321, -0.00612, { spot: "GATE2", checkedFloor: true });
assert(spotChk.code.includes(":GATE2::") && CP.validate(spotChk.code).valid && CP.validate(spotChk.code).floorChecked);
assert(!CP.validate(spotChk.code.replace(":GATE2::", ":GATE3::")).valid, "Tampered spot with :: check must fail!");
assert.strictEqual(CP.buildShareUrl(spotChk.code), "https://indoorstep.org/" + spotChk.code);

// 3. Swapped 8D<->D8 and extra-digit 8M core-prefix guard in splitVerticalTail
let testedD = 0;
for (let i = 0; i < 2000 && testedD < 10; i++) {
  const p = CP.encode(51.50 + i * 0.00021, -0.10 + (i % 13) * 0.00019);
  if (p.parts.check === "D") {
    const swapped = p.code.slice(0, -2) + "D" + p.parts.keypad;
    const vSwap = CP.validate(swapped);
    assert(!vSwap.valid && vSwap.corrections && vSwap.corrections.some(c => c.code === p.code), "Swapped " + swapped + " must recover " + p.code + " instead of stripping -D" + p.parts.keypad);
    testedD++;
  }
}
assert(testedD >= 10, "Expected >=10 pins ending in check char D");
// Extra digit before check char M (e.g. ...-E8430-8M -> ...-E843-8M)
let testedM = 0;
for (let i = 0; i < 2000 && testedM < 5; i++) {
  const p = CP.encode(48.85 + i * 0.00023, 2.30 + (i % 11) * 0.00017);
  if (p.parts.check === "M") {
    const extraDigit = p.code.slice(0, -3) + "0-" + p.parts.keypad + "M";
    const vExtra = CP.validate(extraDigit);
    assert(!vExtra.valid && vExtra.corrections && vExtra.corrections.some(c => c.code === p.code), "Extra digit before " + p.parts.keypad + "M (" + extraDigit + ") must recover " + p.code);
    testedM++;
  }
}
assert(testedM >= 5, "Expected >=5 pins ending in check char M");

// 4 & 5. 100m privacy routes & 1-digit shorthand routes
const priv100A = CP.encode(51.5421, -0.0079).privacy100m;
const priv100B = CP.encode(51.5432, -0.0061).privacy100m;
const privRoute = CP.parseAny(priv100A + " -> " + priv100B);
assert(privRoute.ok && privRoute.isRoute && privRoute.route.from.precision === "100m" && privRoute.route.to.precision === "100m", "100m privacy route failed!");
const oneDigitChk = CP.calcCheckChar("GBOXFN006E0041");
const oneDigitRt = CP.parseAny("gboxfN6E41" + oneDigitChk + " -> N12E21Q");
assert(oneDigitRt.ok && oneDigitRt.isRoute && oneDigitRt.route.from.parts.n10 === 6 && oneDigitRt.route.from.parts.e10 === 4, "1-digit shorthand route (leg 1) failed!");
const oneDigitLeg2 = CP.parseAny("GBOXF-N012-E002-1Q -> N6E41" + oneDigitChk);
assert(oneDigitLeg2.ok && oneDigitLeg2.isRoute && oneDigitLeg2.route.to.parts.n10 === 6 && oneDigitLeg2.route.to.parts.e10 === 4, "1-digit shorthand route (leg 2 lookahead) failed!");

// 6. Honest navigate3D() for 2D pins (must NOT claim 'SAME FLOOR (U0)'!)
const nav2d = CP.navigate3D(ccLon1.code, ccLon2.code);
assert.strictEqual(nav2d.verticalUnit, "2d");
assert.strictEqual(nav2d.verticalHeadline, "2D (GROUND / OUTDOOR)");
const navMixed = CP.navigate3D(ccLon1.code, fpTo.code);
assert(navMixed.verticalDetail.includes("2D (Street / Unspecified)"), "2D->U4 detail must not falsely say From U0: " + navMixed.verticalDetail);

// 7. MAX_ROUTE_STOPS = 50 cap, self-hosted URLs, trailing punctuation, and toNato() on routes
const fiftyOne = [];
for (let i = 0; i < 51; i++) fiftyOne.push(CP.encode(51.540 + i * 0.0001, -0.008).code);
assert.throws(() => CP.buildRouteUrl(fiftyOne), /exceeds maximum of 50 stops/);
const fiftyOneParse = CP.parseRoute(fiftyOne.join("/"));
assert(!fiftyOneParse.ok && /exceeds maximum of 50 stops/.test(fiftyOneParse.error), "parseRoute must reject >50 stops!");
assert.strictEqual(CP.decode("https://pin.myhospital.org/v1/" + fpTo.code).code, fpTo.code, "Self-hosted /v1/ URL failed!");
assert.strictEqual(CP.decode("https://pin.myhospital.org/" + fpTo.code).code, fpTo.code, "Self-hosted unprefixed URL failed!");
assert.strictEqual(CP.detectFormatVersion("https://pin.myhospital.org/v2/" + fpTo.code).version, 2);
assert.strictEqual(CP.detectFormatVersion("https://example.com/v2/users"), null, "Non-IndoorStep /v2/users URL must NOT trigger v2 upgrade error!");
const punct1 = CP.parseAny("GBLON-N398-E843-30:GATE2.");
assert(punct1.ok && punct1.canonicalCode === "GBLON-N398-E843-30:GATE2", "Trailing sentence period failed!");
const punct2 = CP.parseAny("(GBLON-N398-E843-30)");
assert(punct2.ok && punct2.canonicalCode === "GBLON-N398-E843-30", "Wrapping parentheses failed!");
const natoJourney = CP.toNato(fpFrom.code + " -> " + fpTo.code);
assert(natoJourney.includes("To") && natoJourney.includes("Uniform Four"), "toNato() on journey route failed: " + natoJourney);

// 8. Route-leg typo recovery wraps fixes into full rebuilt route string!
assert(badRt.corrections && badRt.corrections.length > 0 && badRt.corrections.every(c => c.code.startsWith(fpFrom.code + " -> ")) && badRt.corrections.some(c => c.code === fpBuilt.routeCode && c.legCode === fpTo.code), "Route-leg typo corrections must wrap fixes into full rebuilt route: " + JSON.stringify(badRt.corrections));

// 9. Unified Chronological Multi-Step Chain (PARKING -> ENTRANCE -> FLAT2) + wall-plaque originMode
const uni3 = CP.parseAny("GBOXF-N026-E021-13:PARKING/GBOXF-N020-E024-54:ENTRANCE/GBOXF-N016-E026-7Q-U1:FLAT2");
assert(uni3.ok && uni3.isRoute && uni3.routeKind === "chain" && uni3.originMode === "gps" && uni3.route.stops.length === 3 && uni3.route.waypoints.length === 2 && uni3.route.to.code === "GBOXF-N016-E026-7Q-U1:FLAT2");
assert.strictEqual(uni3.route.shareUrl, "https://indoorstep.org/GBOXF-N026-E021-13:PARKING/N020-E024-54:ENTRANCE/N016-E026-7Q-U1:FLAT2");
assert.strictEqual(uni3.route.routeCode, "GBOXF-N026-E021-13:PARKING -> N020-E024-54:ENTRANCE -> N016-E026-7Q-U1:FLAT2");
const wallPlaque = CP.parseAny("https://indoorstep.org/GBOXF-N026-E021-13:LOBBY/N016-E026-7Q-U1?d=S");
assert(wallPlaque.ok && wallPlaque.originMode === "step1", "Wall plaque with ?d= must set originMode=step1");

// 10. Real-world UX hardening (multiline/flattened paste, swapped :SPOT-FLOOR,
//     :SPOT space healing & clear >12 error + fixes, Checked-3D :SPOT typo recovery, duplicate stop collapsing,
//     dropped-colon hint, and honest U4->2D vs U0->2D navigate3D!)
const ml1 = CP.parseAny("Step 1: GBOXF-N026-E021-13:PARKING\nStep 2: GBOXF-N020-E024-54:ENTRANCE\nFinal: GBOXF-N016-E026-7Q-U1:FLAT2\nNote: Ring bell 4");
assert(ml1.ok && ml1.isRoute && ml1.route.stops.length === 3 && ml1.route.note === "Ring bell 4" && ml1.route.to.code === "GBOXF-N016-E026-7Q-U1:FLAT2", "Multi-line Step 1/2/Final paste failed");
const mlFlat = CP.parseAny("Step 1: GBOXF-N026-E021-13:PARKING Step 2: GBOXF-N020-E024-54:ENTRANCE Final: GBOXF-N016-E026-7Q-U1:FLAT2 Note: Ring bell 4");
assert(mlFlat.ok && mlFlat.isRoute && mlFlat.route.stops.length === 3 && mlFlat.route.note === "Ring bell 4", "Browser-<input> single-line flattened Step 1/Final paste failed");
const mlBare = CP.parseAny("GBOXF-N026-E021-13:PARK\nN016-E026-7Q-U1");
assert(mlBare.ok && mlBare.isRoute && mlBare.route.stops.length === 2, "Bare 2-line pin paste failed");

const swappedFS = CP.parseAny("GBOXF-N016-E026-7Q:FLAT402-U4");
assert(swappedFS.ok && swappedFS.canonicalCode === "GBOXF-N016-E026-7Q-U4:FLAT402" && swappedFS.swappedFloorSpot, "Swapped :FLAT402-U4 reorder failed");

const healSpace = CP.parseAny("GBOXF-N016-E026-7Q:FLAT 402");
assert(healSpace.ok && healSpace.canonicalCode === "GBOXF-N016-E026-7Q:FLAT-402" && healSpace.healedSpot, ":FLAT 402 space healing failed");
const healUnder = CP.parseAny("GBOXF-N016-E026-7Q:GATE_2");
assert(healUnder.ok && healUnder.canonicalCode === "GBOXF-N016-E026-7Q:GATE-2" && healUnder.healedSpot, ":GATE_2 underscore healing failed");
const longSpot = CP.parseAny("GBOXF-N016-E026-7Q:VISITORPARKING");
assert(!longSpot.ok && /12 chars/.test(longSpot.error) && longSpot.corrections && longSpot.corrections.some(c => c.kind === "spot-format" && c.code === "GBOXF-N016-E026-7Q:VISITORPARKI") && longSpot.corrections.some(c => c.kind === "spot-to-note" && c.code.includes("?n=")), ">12 char :SPOT actionable error & 1-click fixes failed");

const c3dValid = CP.encode(51.5421, -0.0079, { floor: "D2.5", spot: "C42", checkedFloor: true });
const c3dSpotTypo = c3dValid.code.replace(":C42::", ":C43::");
const c3dRes = CP.parseAny(c3dSpotTypo);
assert(!c3dRes.ok && c3dRes.corrections && c3dRes.corrections.length > 0 && c3dRes.corrections[0].code === c3dValid.code && c3dRes.corrections[0].kind === "spot-typo", "Checked-3D :SPOT typo recovery must rank exact fix #1: " + JSON.stringify(c3dRes.corrections));

const dupRoute = CP.parseAny("GBOXF-N026-E021-13:PARK -> N016-E026-7Q -> N016-E026-7Q");
assert(dupRoute.ok && dupRoute.route.stops.length === 2, "Consecutive duplicate stop collapse failed");
const selfRoute = CP.parseAny("GBOXF-N026-E021-13:PARK -> GBOXF-N026-E021-13:PARK");
assert(!selfRoute.ok && /identical/.test(selfRoute.error), "Identical self-route rejection failed");

const c3dU4 = CP.encode(51.5421, -0.0079, { floor: "U4", checkedFloor: true });
const droppedColon = c3dU4.code.replace("::", ":");
const dropCheck = CP.parseAny(droppedColon);
assert(dropCheck.ok && dropCheck.possibleDroppedCheckColon && dropCheck.checkedHint === c3dU4.code, "Dropped-colon Checked 3D hint failed");

const navU4to2D = CP.navigate3D("GBOXF-N026-E021-13-U4", "GBOXF-N016-E026-7Q");
assert.strictEqual(navU4to2D.verticalAction, "info");
assert.strictEqual(navU4to2D.verticalUnit, "2d");
assert.strictEqual(navU4to2D.verticalHeadline, "TARGET FLOOR UNSPECIFIED (2D)");
const navU0to2D = CP.navigate3D("GBOXF-N026-E021-13-U0", "GBOXF-N016-E026-7Q");
assert.strictEqual(navU0to2D.verticalAction, "same");
assert.strictEqual(navU0to2D.verticalHeadline, "GROUND / 2D LEVEL");
console.log("✓ Unified Chronological Chain & Corner-Case Hardening Suite passed!");

// 10b. Multi-Target Hub Directory QR (?hub=), Movable Parcel Origin Guard & Loop-Collapsing Breadcrumb Retrace
const hubHere = CP.encode(51.54210, -0.00790, { floor: "U0", spot: "LOBBY" }).code;
const hubT1 = CP.encode(51.54305, -0.00630, { floor: "U4", spot: "WARD4B" }).code;
const hubT2 = CP.encode(51.54175, -0.00725, { floor: "U1", spot: "CAFE" }).code;
const hubT3 = CP.encode(51.54150, -0.00825, { floor: "U0", spot: "EXIT-S" }).code;
const builtHub = CP.buildHubUrl(hubHere, [hubT1, hubT2, hubT3], { facing: "N", note: "Main Lobby Hub" });
assert(builtHub.ok && builtHub.isHub && builtHub.allSameAnchor && builtHub.count === 3, "buildHubUrl same-anchor failed");
assert(builtHub.shareUrl.includes("?hub=") && builtHub.shareUrl.includes("&d=N"), "Hub URL missing query params");
assert(!builtHub.shareUrl.split("?hub=")[1].includes("GBLON-"), "Same-anchor Hub targets should compress to 10-ch local mode");
const parsedHub = CP.parseAny(builtHub.shareUrl);
assert(parsedHub.ok && parsedHub.isHub && parsedHub.hub.count === 3 && parsedHub.hub.here.code === hubHere, "parseAny Hub dispatch failed");
assert.strictEqual(parsedHub.hub.targets[0].code, hubT1);
assert.strictEqual(parsedHub.hub.targets[0].nav.verticalAction, "up");
assert.strictEqual(parsedHub.hub.facing.code, "N");
assert.strictEqual(parsedHub.hub.note, "Main Lobby Hub");
// Loop-collapsing breadcrumb trail: A -> B -> C -> B -> D reverses cleanly to D -> B -> A
const revCollapsed = CP.reverseBreadcrumbRoute([hubHere, hubT2, hubT3, hubT2, hubT1]);
assert(revCollapsed.ok && revCollapsed.isBreadcrumbReturn && revCollapsed.stops.length === 3, "Loop-collapsing reverseBreadcrumbRoute failed");
assert.strictEqual(revCollapsed.stops[0].code, hubT1);
assert.strictEqual(revCollapsed.stops[1].code, hubT2);
assert.strictEqual(revCollapsed.stops[2].code, hubHere);
const revKept = CP.reverseBreadcrumbRoute([hubHere, hubT2, hubT3, hubT2, hubT1], { keepLoops: true });
assert(revKept.ok && revKept.stops.length === 5, "keepLoops=true reverseBreadcrumbRoute failed");
// Movable parcel vs. Fixed Wall Signpost Origin Guard
const parcelRt = CP.parseRoute(CP.encode(51.5421, -0.0079, { spot: "PARK" }).code + " -> " + hubT1);
const wallRt = CP.parseRoute(CP.buildRouteUrl(hubHere, hubT1, { facing: "E" }).shareUrl);
assert.strictEqual(CP.classifyRouteOrigin(wallRt, { userLat: 48.85, userLon: 2.29, fromQrScan: true }).reason, "wall-facing");
assert.strictEqual(CP.classifyRouteOrigin(wallRt, { userLat: 48.85, userLon: 2.29, fromQrScan: true }).stampStep1Visited, true);
assert.strictEqual(CP.classifyRouteOrigin(parcelRt, { userLat: 48.85, userLon: 2.29, fromQrScan: true }).reason, "remote-gps");
assert.strictEqual(CP.classifyRouteOrigin(parcelRt, { userLat: 48.85, userLon: 2.29, fromQrScan: true }).stampStep1Visited, false);
assert.strictEqual(CP.classifyRouteOrigin(parcelRt, { fromQrScan: true }).reason, "vehicle-stop");
assert.strictEqual(CP.classifyRouteOrigin(parcelRt, { fromQrScan: true }).isMovableParcel, true);
const indoorRt = CP.parseRoute(hubHere + " -> " + hubT1);
assert.strictEqual(CP.classifyRouteOrigin(indoorRt, { fromQrScan: true }).reason, "indoor-signpost");
assert.strictEqual(CP.classifyRouteOrigin(indoorRt, { fromQrScan: true }).stampStep1Visited, true);
// Explicit ?m=1 movable shipping-label flag (100% deterministic even indoors with 0 GPS!) + remote forwarded plaque guard
const movBuilt = CP.buildRouteUrl(hubHere, hubT1, { movable: true, note: "Box 99" });
assert(movBuilt.movable && movBuilt.originMode === "gps" && movBuilt.shareUrl.includes("m=1"), "buildRouteUrl movable=true failed");
const movParsed = CP.parseRoute(movBuilt.shareUrl);
assert(movParsed.ok && movParsed.movable && movParsed.originMode === "gps", "parseRoute ?m=1 failed");
assert.strictEqual(CP.classifyRouteOrigin(movParsed, { fromQrScan: true }).reason, "movable-flag");
assert.strictEqual(CP.classifyRouteOrigin(movParsed, { fromQrScan: true }).stampStep1Visited, false);
assert.strictEqual(CP.classifyRouteOrigin(wallRt, { userLat: 48.85, userLon: 2.29, fromQrScan: false }).reason, "remote-forwarded-plaque");
// Direction-free Fixed Wall Plaque (?p=1) — zero compass facing required!
assert.strictEqual(CP.extractFixedPlaqueFromUrl("https://indoorstep.org/" + hubHere + "?p=1"), true);
assert.strictEqual(CP.extractFixedPlaqueFromUrl("https://indoorstep.org/" + hubHere + "?P=1"), true);
assert.strictEqual(CP.extractFixedPlaqueFromUrl("https://indoorstep.org/" + hubHere + "?m=1"), false);
const plaqueShare = CP.buildShareUrl(CP.decode(hubHere), { plaque: true });
assert(plaqueShare.includes("?p=1") && !plaqueShare.includes("d="), "buildShareUrl plaque=true failed: " + plaqueShare);
const hubNoDir = CP.buildHubUrl(hubHere, [hubT1, hubT2], { note: "Zero-Dir Hub" });
assert(hubNoDir.ok && hubNoDir.plaque && hubNoDir.shareUrl.includes("p=1") && !hubNoDir.shareUrl.includes("d="), "Direction-free Hub should auto-stamp ?p=1");
const parsedHubNoDir = CP.parseHub(hubNoDir.shareUrl);
assert(parsedHubNoDir.ok && parsedHubNoDir.plaque && !parsedHubNoDir.facing, "parseHub direction-free ?p=1 failed");
const plaqueRtBuilt = CP.buildRouteUrl(hubHere, hubT1, { plaque: true });
assert(plaqueRtBuilt.ok && plaqueRtBuilt.plaque && plaqueRtBuilt.originMode === "step1" && plaqueRtBuilt.shareUrl.includes("p=1") && !plaqueRtBuilt.shareUrl.includes("d="), "buildRouteUrl plaque=true failed");
const plaqueRtParsed = CP.parseRoute(plaqueRtBuilt.shareUrl);
assert(plaqueRtParsed.ok && plaqueRtParsed.plaque && plaqueRtParsed.originMode === "step1" && !plaqueRtParsed.facing, "parseRoute ?p=1 failed");
assert.strictEqual(CP.classifyRouteOrigin(plaqueRtParsed, { userLat: 48.85, userLon: 2.29, fromQrScan: true }).reason, "fixed-plaque");
assert.strictEqual(CP.classifyRouteOrigin(plaqueRtParsed, { userLat: 48.85, userLon: 2.29, fromQrScan: true }).stampStep1Visited, true);
assert.strictEqual(CP.classifyRouteOrigin(plaqueRtParsed, { userLat: 48.85, userLon: 2.29, fromQrScan: false }).reason, "remote-forwarded-plaque");
// Multi-drop courier order optimizer (nearest + same-floor grouping)
const optRes = CP.optimizeMultiDropOrder(hubHere, [hubT1, hubT3, hubT2]);
assert(optRes.ok && optRes.orderedCodes.length === 3 && optRes.orderedCodes[0] === hubT3, "optimizeMultiDropOrder should prioritize same-floor/nearest drop first");
// Dynamic 3-Tier Optimal Area / Campus Router (Tier 1 Graph A* + Step-Free, Tier 2 Zero-Graph Smart Connectors, Tier 3 Direct 3D)
const oxNorth = CP.encode(51.75985, -1.25570, { floor: "U0", spot: "GATE-N" }).code;
const oxSouth = CP.encode(51.75805, -1.25535, { floor: "U0", spot: "GATE-S" }).code;
const oxSciN  = CP.encode(51.75935, -1.25565, { floor: "U0", spot: "SCI-N" }).code;
const oxLob   = CP.encode(51.75852, -1.25540, { floor: "U0", spot: "SCI-LOB" }).code;
const oxLift0 = CP.encode(51.75890, -1.25535, { floor: "U0", spot: "LIFT-C" }).code;
const oxLift2 = CP.encode(51.75890, -1.25535, { floor: "U2", spot: "LIFT-C" }).code;
const oxSt0   = CP.encode(51.75912, -1.25575, { floor: "U0", spot: "STAIR-W" }).code;
const oxSt2   = CP.encode(51.75912, -1.25575, { floor: "U2", spot: "STAIR-W" }).code;
const oxLH204 = CP.encode(51.75916, -1.25558, { floor: "U2", spot: "LH204" }).code;
const oxGraph = {
  id: "ox_sci", name: "Oxford Science Campus", lat: 51.75895, lon: -1.25548,
  nodes: [
    { id: "gn", code: oxNorth, label: "North Gate", kind: "gate" },
    { id: "gs", code: oxSouth, label: "South Gate", kind: "gate" },
    { id: "sn", code: oxSciN,  label: "Science North Door", kind: "entrance" },
    { id: "sl", code: oxLob,   label: "Science Lobby", kind: "entrance" },
    { id: "l0", code: oxLift0, label: "Central Lift (U0)", kind: "lift" },
    { id: "l2", code: oxLift2, label: "Central Lift (U2)", kind: "lift" },
    { id: "s0", code: oxSt0,   label: "West Stairs (U0)", kind: "stairs" },
    { id: "s2", code: oxSt2,   label: "West Stairs (U2)", kind: "stairs" },
    { id: "r2", code: oxLH204, label: "Lecture Hall 204", kind: "lecture" }
  ],
  edges: [
    { from: "gn", to: "sn", type: "corridor" },
    { from: "gs", to: "sl", type: "corridor" },
    { from: "sn", to: "s0", type: "corridor" },
    { from: "sn", to: "l0", type: "ramp" },
    { from: "sl", to: "l0", type: "corridor" },
    { from: "s0", to: "s2", type: "stairs" },
    { from: "l0", to: "l2", type: "lift" },
    { from: "s2", to: "r2", type: "corridor" },
    { from: "l2", to: "r2", type: "corridor" }
  ]
};
const t1Norm = CP.computeOptimalAreaRoute(oxNorth, oxLH204, [], { venueGraphs: [oxGraph], stepFree: false });
assert(t1Norm.ok && t1Norm.tier === 1 && t1Norm.viaConnectors.some(v => v.includes("West Stairs")), "Tier 1 North Gate normal route should use West Stairs");
const t1SF = CP.computeOptimalAreaRoute(oxNorth, oxLH204, [], { venueGraphs: [oxGraph], stepFree: true });
assert(t1SF.ok && t1SF.tier === 1 && t1SF.viaConnectors.some(v => v.includes("Central Lift")) && !t1SF.viaConnectors.some(v => v.includes("Stairs")), "Tier 1 Step-Free must bypass stairs via Central Lift");
const t1South = CP.computeOptimalAreaRoute(oxSouth, oxLH204, [], { venueGraphs: [oxGraph], stepFree: false });
assert(t1South.ok && t1South.tier === 1 && t1South.viaConnectors.some(v => v.includes("Science Lobby")), "Tier 1 South Gate must route via Science Lobby (not backwards to North Gate)");
const dirSpots = [
  { code: oxNorth, label: "North Gate", building: "Science Block", category: "entrance", status: "official" },
  { code: oxSciN,  label: "Science North Door", building: "Science Block", category: "entrance", status: "official" },
  { code: oxLift0, label: "Central Lift", building: "Science Block", category: "lift", status: "official" },
  { code: oxSt0,   label: "West Stairs", building: "Science Block", category: "stairs", status: "official" },
  { code: oxLH204, label: "Lecture Hall 204", building: "Science Block", category: "lecture", status: "official" }
];
const t2Auto = CP.computeOptimalAreaRoute(oxNorth, oxLH204, dirSpots, { stepFree: true });
assert(t2Auto.ok && t2Auto.tier === 2 && t2Auto.viaConnectors.includes("Central Lift"), "Tier 2 Zero-Graph Step-Free should auto-route via Central Lift");
const t3Dir = CP.computeOptimalAreaRoute(hubHere, hubT1, []);
assert(t3Dir.ok && t3Dir.tier === 3 && t3Dir.stops.length === 2, "Tier 3 Direct 3D fallback failed");

// Full Accessibility Architecture (?a=1, 3-state certainty, deny-list-first, weighted multi-option, outage failover & Two-Phase Mega-Campus!)
assert.strictEqual(CP.extractAccessibleFromUrl("https://indoorstep.org/" + hubHere + "?p=1&a=1"), true);
assert.strictEqual(CP.extractAccessibleFromUrl("https://indoorstep.org/" + hubHere + "?P=1&A=1"), true);
assert.strictEqual(CP.extractAccessibleFromUrl("https://indoorstep.org/" + hubHere + "?p=1"), false);
const accHub = CP.buildHubUrl(hubHere, [hubT1, hubT2], { accessible: true });
assert(accHub.ok && accHub.accessible && accHub.shareUrl.includes("a=1"), "buildHubUrl accessible=true failed");
assert.strictEqual(CP.parseHub(accHub.shareUrl).accessible, true);
assert.strictEqual(CP.classifyAccessibility({ label: "STAFF-LIFT", category: "lift" }).state, "blocked");
assert.strictEqual(CP.classifyAccessibility({ label: "DOCK-RAMP", category: "ramp" }).state, "blocked");
assert.strictEqual(CP.classifyAccessibility({ label: "LIFT-OUT", category: "lift" }).state, "blocked");
assert.strictEqual(CP.classifyAccessibility({ label: "Steep Ramp", category: "ramp", accessibility: { stepFree: true, maxSlopePct: 11.5 } }).state, "blocked");
assert.strictEqual(CP.classifyAccessibility({ label: "Service Lift", category: "lift", accessibility: { stepFree: true, publicAccess: false } }).state, "blocked");
assert.strictEqual(CP.classifyAccessibility({ label: "Central Lift", category: "lift", status: "official", accessibility: { stepFree: true, kind: "passenger_lift", publicAccess: true, status: "operational" } }).state, "verified_step_free");
assert.strictEqual(CP.classifyAccessibility({ label: "Ascenseur Est", status: "official" }).state, "inferred_step_free");
assert.strictEqual(CP.classifyAccessibility({ label: "Side Door", category: "entrance", status: "official" }).state, "unknown");
// Two-Phase Mega-Campus Routing (> 900 m outdoor -> target building A* graph) + Backup Lift Alternative + Lift Outage Failover
const oxParkW = CP.encode(51.75910, -1.26880, { floor: "U0", spot: "PARK-W" }).code;
const oxELift0 = CP.encode(51.75902, -1.25482, { floor: "U0", spot: "LIFT-E" }).code;
const oxELift2 = CP.encode(51.75902, -1.25482, { floor: "U2", spot: "LIFT-E" }).code;
const oxSvc0 = CP.encode(51.75920, -1.25562, { floor: "U0", spot: "LIFT-SVC" }).code;
const oxSvc2 = CP.encode(51.75920, -1.25562, { floor: "U2", spot: "LIFT-SVC" }).code;
const verLiftAcc = { stepFree: true, kind: "passenger_lift", publicAccess: true, status: "operational" };
const megaGraph = {
  id: "ox_mega", name: "Oxford Science Campus", status: "official",
  nodes: oxGraph.nodes.map(n => (n.id === "l0" || n.id === "l2") ? Object.assign({}, n, { accessibility: verLiftAcc }) : n).concat([
    { id: "el0", code: oxELift0, label: "East Wing Lift (U0)", kind: "lift", accessibility: verLiftAcc },
    { id: "el2", code: oxELift2, label: "East Wing Lift (U2)", kind: "lift", accessibility: verLiftAcc },
    { id: "sv0", code: oxSvc0,   label: "Staff Freight Lift (U0)", kind: "lift", accessibility: { stepFree: true, publicAccess: false, status: "restricted" } },
    { id: "sv2", code: oxSvc2,   label: "Staff Freight Lift (U2)", kind: "lift", accessibility: { stepFree: true, publicAccess: false, status: "restricted" } }
  ]),
  edges: oxGraph.edges.concat([
    { from: "sn", to: "el0", type: "corridor" },
    { from: "sl", to: "el0", type: "corridor" },
    { from: "el0", to: "el2", type: "lift" },
    { from: "el2", to: "r2", type: "corridor" },
    { from: "sn", to: "sv0", type: "corridor" },
    { from: "sv0", to: "sv2", type: "lift", accessibility: { stepFree: true, publicAccess: false } },
    { from: "sv2", to: "r2", type: "corridor" }
  ])
};
// Trust weighting check: if Central Lift is unverified while East Wing Lift is verified, verified lift MUST win!
const trustGraph = Object.assign({}, megaGraph, { nodes: oxGraph.nodes.concat(megaGraph.nodes.slice(oxGraph.nodes.length)) });
const sfTrust = CP.computeOptimalAreaRoute(oxNorth, oxLH204, [], { venueGraphs: [trustGraph], stepFree: true });
assert(sfTrust.ok && sfTrust.viaConnectors.some(v => v.includes("East Wing Lift")), "Verified Step-Free lift should outrank unverified inferred lift");
const sfMegaDefault = CP.computeOptimalAreaRoute(oxNorth, oxLH204, [], { venueGraphs: [megaGraph], stepFree: true });
assert(sfMegaDefault.ok && sfMegaDefault.tier === 1 && sfMegaDefault.routeOptions.length === 1, "Default distinct-type routing must not show duplicate same-mode lift routes");
const sfMega = CP.computeOptimalAreaRoute(oxNorth, oxLH204, [], { venueGraphs: [megaGraph], stepFree: true, allowSameModeAlternatives: true });
assert(sfMega.ok && sfMega.tier === 1 && !sfMega.viaConnectors.some(v => v.includes("Staff")), "Staff Freight Lift must be excluded in Step-Free mode");
assert(sfMega.alternatives && sfMega.alternatives.length >= 1 && sfMega.alternatives[0].tradeoffLabel.includes("East Wing Lift"), "Expected East Wing Lift runner-up alternative when allowSameModeAlternatives=true");
const sfFailover = CP.computeOptimalAreaRoute(oxNorth, oxLH204, [], { venueGraphs: [megaGraph], stepFree: true, avoidNodes: sfMega.usedLiftIds });
assert(sfFailover.ok && sfFailover.viaConnectors.some(v => v.includes("East Wing Lift")), "Lift outage failover should reroute via East Wing Lift");
const tpMega = CP.computeOptimalAreaRoute(oxParkW, oxLH204, [], { venueGraphs: [megaGraph], stepFree: true });
assert(tpMega.ok && tpMega.tier === 1 && tpMega.twoPhase && tpMega.outdoorMeters > 800, "Two-Phase Mega-Campus outdoor->indoor graph routing failed");

// 10b. Routing Edge-Case Regressions: Mixed Lift+Stairs step-free probing, Generic-Label distinct backup shafts, Lockdown dedup, skipTier2Connectors
{
  const encR = (lat, lon, fl, sp) => CP.encode(lat, lon, { floor: fl || "U0", spot: sp || "" }).code;
  // (a) Mixed Lift+Stairs primary must still surface 100% step-free lift option & never mislabel itself bare "Via Lift"
  const bLat = 51.5000, bLon = -0.1000;
  const gMix = {
    id: "t_mix", name: "Mixed Tower", status: "official",
    nodes: [
      { id: "s", label: "Lobby", kind: "lobby", floor: "U0", code: encR(bLat, bLon, "U0", "LOBBY") },
      { id: "la0", label: "Atrium Lift", kind: "lift", floor: "U0", code: encR(bLat, bLon + 0.00014, "U0", "LA"), accessibility: verLiftAcc },
      { id: "la1", label: "Atrium Lift", kind: "lift", floor: "U1", code: encR(bLat, bLon + 0.00014, "U1", "LA"), accessibility: verLiftAcc },
      { id: "sb1", label: "Mezz Stairs", kind: "stairs", floor: "U1", code: encR(bLat + 0.00004, bLon + 0.00018, "U1", "SB"), accessibility: { kind: "stairs", stepFree: false } },
      { id: "sb2", label: "Mezz Stairs", kind: "stairs", floor: "U2", code: encR(bLat + 0.00004, bLon + 0.00018, "U2", "SB"), accessibility: { kind: "stairs", stepFree: false } },
      { id: "lb0", label: "Tower Lift", kind: "lift", floor: "U0", code: encR(bLat + 0.00060, bLon, "U0", "LB"), accessibility: verLiftAcc },
      { id: "lb2", label: "Tower Lift", kind: "lift", floor: "U2", code: encR(bLat + 0.00060, bLon, "U2", "LB"), accessibility: verLiftAcc },
      { id: "t", label: "Sky Lounge", kind: "room", floor: "U2", code: encR(bLat + 0.00010, bLon + 0.00022, "U2", "SKY") }
    ],
    edges: [
      { from: "s", to: "la0", type: "corridor", meters: 10 },
      { from: "la0", to: "la1", type: "lift", label: "Atrium Lift", meters: 4, accessibility: verLiftAcc },
      { from: "la1", to: "sb1", type: "corridor", meters: 5 },
      { from: "sb1", to: "sb2", type: "stairs", label: "Mezz Stairs", meters: 6, accessibility: { kind: "stairs", stepFree: false } },
      { from: "sb2", to: "t", type: "corridor", meters: 8 },
      { from: "s", to: "lb0", type: "corridor", meters: 65 },
      { from: "lb0", to: "lb2", type: "lift", label: "Tower Lift", meters: 8, accessibility: verLiftAcc },
      { from: "lb2", to: "t", type: "corridor", meters: 58 }
    ]
  };
  const rMix = CP.computeOptimalAreaRoute(gMix.nodes[0].code, gMix.nodes[7].code, [], { venueGraph: gMix, stepFree: false });
  assert(rMix.ok && Array.isArray(rMix.routeOptions) && rMix.routeOptions.length >= 2, "Mixed Lift+Stairs must return >= 2 route options");
  assert.strictEqual(rMix.routeOptions[0].modeKind, "lift_stairs", "Mixed Lift+Stairs primary must have modeKind='lift_stairs'");
  assert.strictEqual(rMix.routeOptions[0].title, "Lift + Stairs", "Mixed Lift+Stairs primary must be titled 'Lift + Stairs'");
  assert(rMix.routeOptions.some(o => o.isStepFree === true && o.modeKind === "lift"), "Mixed Lift+Stairs must still offer a 100% step-free lift alternative");

  // (b) Two physically distinct lifts both generically labeled "Passenger Lift" must NOT be deduplicated away
  const gDup = {
    id: "t_dup", name: "Dual Generic Lifts", status: "official",
    nodes: [
      { id: "s", label: "Entrance", kind: "entrance", floor: "U0", code: encR(bLat + 0.01, bLon, "U0", "ENT") },
      { id: "l1g", label: "Passenger Lift", kind: "lift", floor: "U0", code: encR(bLat + 0.01, bLon + 0.00020, "U0", "L1"), accessibility: verLiftAcc },
      { id: "l1u", label: "Passenger Lift", kind: "lift", floor: "U1", code: encR(bLat + 0.01, bLon + 0.00020, "U1", "L1"), accessibility: verLiftAcc },
      { id: "l2g", label: "Passenger Lift", kind: "lift", floor: "U0", code: encR(bLat + 0.01035, bLon, "U0", "L2"), accessibility: verLiftAcc },
      { id: "l2u", label: "Passenger Lift", kind: "lift", floor: "U1", code: encR(bLat + 0.01035, bLon, "U1", "L2"), accessibility: verLiftAcc },
      { id: "t", label: "Clinic", kind: "room", floor: "U1", code: encR(bLat + 0.01020, bLon + 0.00020, "U1", "CLN") }
    ],
    edges: [
      { from: "s", to: "l1g", type: "corridor", meters: 15 },
      { from: "l1g", to: "l1u", type: "lift", label: "Passenger Lift", meters: 4, accessibility: verLiftAcc },
      { from: "l1u", to: "t", type: "corridor", meters: 22 },
      { from: "s", to: "l2g", type: "corridor", meters: 38 },
      { from: "l2g", to: "l2u", type: "lift", label: "Passenger Lift", meters: 4, accessibility: verLiftAcc },
      { from: "l2u", to: "t", type: "corridor", meters: 18 }
    ]
  };
  const rDupDefault = CP.computeOptimalAreaRoute(gDup.nodes[0].code, gDup.nodes[5].code, [], { venueGraph: gDup, stepFree: true });
  assert(rDupDefault.ok && rDupDefault.routeOptions && rDupDefault.routeOptions.length === 1, "Default distinct-type routing must suppress duplicate same-mode lift shaft");
  const rDup = CP.computeOptimalAreaRoute(gDup.nodes[0].code, gDup.nodes[5].code, [], { venueGraph: gDup, stepFree: true, allowSameModeAlternatives: true });
  assert(rDup.ok && rDup.routeOptions && rDup.routeOptions.length === 2, "Distinct generic-label backup lift must not be deduplicated when allowSameModeAlternatives=true");
  assert(rDup.routeOptions[0].subtitle !== rDup.routeOptions[1].subtitle, "Duplicate generic subtitles should be disambiguated");

  // (c) Security lockdown warning must appear once (no duplicate sentence)
  const rLock = CP.computeOptimalAreaRoute(gDup.nodes[5].code, encR(bLat + 0.008, bLon, "U0", "ST"), [], { venueGraph: gDup, emergencyMode: "lockdown", outsideStart: false, outsideEnd: true });
  assert.strictEqual((String(rLock.warning || "").match(/lockdown/gi) || []).length, 1, "Lockdown warning must not duplicate itself");

  // (d) skipTier2Connectors prevents speculative vertical shafts on landmark-only personal_arrival packs
  const persSpots = [
    { code: encR(bLat + 0.02, bLon, "U0", "DOOR"), label: "Entry Door", category: "entrance", status: "official" },
    { code: encR(bLat + 0.02005, bLon + 0.00005, "U0", "STAIR"), label: "Garden Stairs", category: "stairs", status: "official" },
    { code: encR(bLat + 0.02010, bLon + 0.00010, "U1", "FLAT4"), label: "Flat 4", category: "other", status: "official" }
  ];
  const rPers = CP.computeOptimalAreaRoute(persSpots[0].code, persSpots[2].code, persSpots, { skipTier2Connectors: true });
  assert(rPers.ok && rPers.tier === 3 && rPers.stops.length === 2, "skipTier2Connectors must return clean direct Tier-3 path without fabricating vertical connectors");
}
console.log("✓ Hub Directory (?hub=), Fixed Plaque (?p=1), Accessible (?a=1), 3-State Accessibility, Outage Failover, Multi-Route Edge Cases & Two-Phase Mega-Campus tests passed!");

// 11. Write official cross-language conformance test-vectors.json (v2.3.0 / Spec 1.0.0)
const vectorDoc = {
  standard: "IndoorStep Frozen Public Standard",
  spec_version: "1.0.0",
  version: CP.VERSION,
  license: "CC0-1.0 / Apache-2.0",
  checksum: "GF(32) x^5+x^2+1 Crockford Base-32",
  grid: "Power-of-2 WGS84 (TILE_LAT_DEG=0.178, 2048 cols for |lat|<60.5)",
  guarantees: {
    border_flips_per_5000: 0,
    seam_flips_per_5000: 0,
    tier0_embedded_metros: 173,
    named_places_full: CP.getCityCount()
  },
  vectors: vectors
};
const specVecPath = path.resolve(__dirname, "../../spec/test-vectors.json");
const webVecPath = path.resolve(__dirname, "../../web/test-vectors.json");
const vecJson = JSON.stringify(vectorDoc, null, 2);
fs.writeFileSync(specVecPath, vecJson);
if (fs.existsSync(path.dirname(webVecPath))) fs.writeFileSync(webVecPath, vecJson);
console.log("✓ Wrote official cross-language conformance suite: spec/test-vectors.json (" + vectors.length + " vectors)");
console.log("\nALL FROZEN v2.3 TESTS PASSED! ✓");
