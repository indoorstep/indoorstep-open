#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep v1.0 (Engine v2.4.2) Offline CLI Program
 * Zero dependencies · 39,671 canonical places (210k searchable) · GF(32) typo solver · Apache-2.0 / CC0
 */
"use strict";
const fs = require("fs");
const pkg = require("./package.json");
const CP = require("./indoorstep.js");
try { const sp = require("./indoorstep-search-pack.js"); if (sp && CP.loadSearchPack) CP.loadSearchPack(sp); } catch (e) {}

const args = process.argv.slice(2);
const cmd = (args[0] || "help").toLowerCase();
function flagVal(name, fb) { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fb; }

function usage() {
  console.log([
    "IndoorStep CLI v" + pkg.version + " (engine v" + CP.VERSION + ") - Open, 100% Offline Fixed-Length Location Standard (indoorstep.org)",
    "Loaded " + CP.getCityCount().toLocaleString() + " world places (" + CP.METROS.length.toLocaleString() + " downtown metros + aligned grid tiles & corridors).",
    "",
    "Commands:",
    "  encode <lat> <lon> [--floor U3|D2.5|U38M] [--spot C42] [--checked-floor] [--grid] [--units imperial] [--lang hi]",
    "  decode <indoorstep-or-url> [refAnchor]",
    "  canonicalize <indoorstep-or-url> [refAnchor]",
    "  convert \"<any format, route, indoorstep.org URL, city name, or map URL>\"",
    "  validate <indoorstep-or-url> [refAnchor]",
    "  suggest <brokenIndoorStep> [refLat refLon] [--anchor GBLON]",
    "  distance <pinA> <pinB>",
    "  navigate <fromPin> <toPin> [--units imperial]",
    "  nearest <lat> <lon> [maxKm]           100% offline reverse-geocoder across up to 210k places",
    "  batch <input.csv>                     Convert CSV (name,lat,lon[,floor]) to IndoorStep CSV",
    "  cities [search]                       Search all offline cities & villages (Latin or native script)",
    "  --version, -v                         Show package and engine version",
    "  --help, -h                            Show this help message"
  ].join("\n"));
}

function requireArg(val, hint) {
  if (val === undefined || val === null || String(val).trim() === "") {
    console.error("Usage: indoorstep " + hint);
    process.exit(1);
  }
}

try {
  if (cmd === "--version" || cmd === "-v" || cmd === "version") {
    console.log("indoorstep@" + pkg.version + " (engine v" + CP.VERSION + ")");
  } else if (cmd === "--help" || cmd === "-h" || cmd === "help") {
    usage();
  } else if (cmd === "encode") {
    const lat = parseFloat(args[1]), lon = parseFloat(args[2]);
    if (isNaN(lat) || isNaN(lon)) { console.error("Usage: indoorstep encode <lat> <lon> [--floor U3] [--spot C42]"); process.exit(1); }
    const r = CP.encode(lat, lon, {
      floor: flagVal("--floor", ""), spot: flagVal("--spot", ""),
      checkedFloor: args.includes("--checked-floor"), forceGrid: args.includes("--grid"),
      units: flagVal("--units", "metric"), lang: flagVal("--lang", "en")
    });
    console.log("IndoorStep (3.33m): " + r.code + "   (" + r.display + ")");
    console.log("10m Building Block: " + r.building10m);
    console.log("100m Privacy Block: " + r.privacy100m);
    console.log("Raw Grid (Zero-DB): " + r.gridCode);
    console.log("Local 10-ch:        " + r.local);
    console.log("Mental Map:         " + r.summary);
    console.log("Spoken:             " + r.spoken);
  } else if (cmd === "decode") {
    requireArg(args[1], "decode <indoorstep-or-url> [refAnchor]");
    const d = CP.decode(args[1], args[2]);
    console.log("IndoorStep:  " + d.code + " (" + d.precision + ")");
    console.log("GPS Center:  " + d.lat.toFixed(6) + ", " + d.lon.toFixed(6));
    console.log("Mental Map:  " + d.summary);
    console.log("Anchor:      " + d.anchor.id + " (" + d.anchor.type + " · " + d.anchor.name + ")");
  } else if (cmd === "convert") {
    const raw = args.slice(1).join(" ").trim();
    requireArg(raw, "convert \"<any format, route, indoorstep.org URL, city name, or map URL>\"");
    const r = CP.parseAny(raw);
    if (!r.ok) {
      console.error("Error: " + r.error);
      if (r.corrections && r.corrections.length) {
        console.error("Offline GF(32) suggestions:");
        r.corrections.forEach(c => console.error("  -> " + c.code + "  [" + c.kind + ": " + c.explanation + " · " + c.anchor.name + "]"));
      }
      process.exit(1);
    }
    if (r.isRoute && r.route) {
      const rt = r.route;
      console.log("Detected:    " + r.detected);
      console.log("Route Code:  " + rt.routeCode);
      console.log("Share URL:   " + rt.shareUrl);
      console.log("From / Via:  " + rt.from.code + " (" + rt.from.anchor.name + ")");
      console.log("Destination: " + rt.to.code + " (" + rt.to.anchor.name + ")");
      if (rt.nav) console.log("3D Guidance: " + rt.nav.verticalHeadline + " · " + rt.nav.horizontalHeadline);
    } else {
      const f = r.formats;
      console.log("Detected:    " + r.detected);
      if (r.disambiguations && r.disambiguations.length > 1) {
        console.log("Other cities: " + r.disambiguations.slice(1).map(c => c.id + " (" + c.name + ", " + c.country + ")").join(" | "));
      }
      console.log("IndoorStep:  " + f.indoorstep.code + "  (" + f.indoorstep.summary + ")");
      console.log("10m / 100m:  " + f.indoorstep.building10m + "  |  " + f.indoorstep.privacy100m);
      console.log("WGS84 GPS:   " + (f.decimal || f.latLon || ""));
      console.log("DMS:         " + f.dms);
      console.log("Plus Code:   " + f.plusCode);
      console.log("Geohash:     " + f.geohash + "  |  Maidenhead: " + f.maidenhead);
      console.log("UTM / MGRS:  " + f.utm + "  |  " + f.mgrs);
      console.log("DIGIPIN:     " + f.digipin);
    }
  } else if (cmd === "validate") {
    requireArg(args[1], "validate <indoorstep-or-url> [refAnchor]");
    const v = CP.validate(args[1], args[2]);
    if (v.valid) console.log("VALID ✓  (" + v.canonicalAnchorId + " · " + v.precision + " · " + v.anchor.name + ")");
    else {
      console.error("INVALID ✗  " + v.reason);
      if (v.corrections && v.corrections.length) {
        console.error("Offline GF(32) suggestions:");
        v.corrections.forEach(c => console.error("  -> " + c.code + "  [" + c.kind + ": " + c.explanation + " · " + c.anchor.name + "]"));
      }
      process.exit(1);
    }
  } else if (cmd === "canonicalize") {
    requireArg(args[1], "canonicalize <indoorstep-or-url> [refAnchor]");
    const c = CP.canonicalize(args[1], args[2]);
    console.log("Input Code:    " + c.code);
    console.log("Canonical:     " + c.canonicalCode + (c.isCanonical ? "  (already canonical ✓)" : "  (normalized from alias/grid)"));
    console.log("GPS Center:    " + c.lat.toFixed(6) + ", " + c.lon.toFixed(6));
  } else if (cmd === "suggest") {
    requireArg(args[1], "suggest <brokenIndoorStep> [refLat refLon] [--anchor GBLON]");
    const refAnchor = flagVal("--anchor", null);
    const refLat = args[2] !== undefined && !args[2].startsWith("--") ? parseFloat(args[2]) : undefined;
    const refLon = args[3] !== undefined && !args[3].startsWith("--") ? parseFloat(args[3]) : undefined;
    const list = CP.suggestCorrections(args[1], refLat, refLon, 5, refAnchor);
    if (!list.length) console.log("No single-char or adjacent-swap corrections found (or code is already valid).");
    else list.forEach((c, idx) => console.log((idx + 1) + ". " + c.code + "  [" + c.kind + ": " + c.explanation + "]  " + c.anchor.name + " (" + c.anchor.country + ")"));
  } else if (cmd === "distance") {
    requireArg(args[1], "distance <pinA> <pinB>");
    requireArg(args[2], "distance <pinA> <pinB>");
    const d = CP.distanceBetween(args[1], args[2]);
    console.log("WGS84 Dist:  " + (d.meters < 1000 ? d.meters.toFixed(1) + " m" : (d.meters / 1000).toFixed(3) + " km"));
    console.log("Bearing:     " + d.bearing.toFixed(1) + "° (" + d.compassDirection + ")");
    if (d.sameAnchor) console.log("Mental Δ:    ΔN=" + (d.deltaN >= 0 ? "+" : "") + d.deltaN.toFixed(1) + " m, ΔE=" + (d.deltaE >= 0 ? "+" : "") + d.deltaE.toFixed(1) + " m");
  } else if (cmd === "navigate") {
    requireArg(args[1], "navigate <fromPin> <toPin> [--units imperial]");
    requireArg(args[2], "navigate <fromPin> <toPin> [--units imperial]");
    const nav = CP.navigate3D(args[1], args[2], { units: flagVal("--units", "metric") });
    console.log("Vertical:    " + nav.verticalHeadline + " (" + nav.verticalDetail + ")");
    console.log("Horizontal:  " + nav.horizontalHeadline + " (" + nav.bearing.toFixed(1) + "° " + nav.cardinalName + ")");
  } else if (cmd === "batch") {
    const file = args[1];
    if (!file || !fs.existsSync(file)) { console.error("Usage: indoorstep batch <input.csv>"); process.exit(1); }
    const rows = CP.batchEncodeCSV(fs.readFileSync(file, "utf8"));
    console.log("label,lat,lon,floor,indoorstep,privacy_100m,anchor");
    rows.forEach(r => console.log([JSON.stringify(r.label), r.lat, r.lon, r.floor, r.code, r.privacy100m, JSON.stringify(r.anchor)].join(",")));
  } else if (cmd === "nearest") {
    const lat = parseFloat(args[1]), lon = parseFloat(args[2]), maxKm = args[3] ? parseFloat(args[3]) : 50;
    if (isNaN(lat) || isNaN(lon)) { console.error("Usage: indoorstep nearest <lat> <lon> [maxKm]"); process.exit(1); }
    const np = CP.nearestPlace(lat, lon, maxKm);
    console.log(np ? (np.summary + "  [" + np.source + " · " + np.lat.toFixed(4) + ", " + np.lon.toFixed(4) + "]") : ("No place within " + maxKm + " km."));
  } else if (cmd === "anchors" || cmd === "cities") {
    const list = CP.searchCities(args.slice(1).join(" "), 40);
    list.forEach(a => console.log(a.id + "  [" + a.type.padEnd(5) + "]  " + a.name.padEnd(26) + " " + a.country + "  (" + a.lat.toFixed(4) + ", " + a.lon.toFixed(4) + ")"));
    console.log("\nShowing " + list.length + " matches out of " + (CP.getSearchPlaceCount ? CP.getSearchPlaceCount() : CP.getCityCount()).toLocaleString() + " offline places.");
  } else {
    console.error("Unknown command: " + cmd);
    usage();
    process.exit(1);
  }
} catch (err) {
  console.error("Error: " + err.message);
  process.exit(1);
}
