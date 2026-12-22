// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep MV3 Background Worker (Chrome, Edge, Brave & Firefox)
 * 100% offline — zero network requests, zero host permissions, zero tracking.
 */
"use strict";

if (typeof importScripts === "function" && typeof IndoorStep === "undefined") {
  importScripts("indoorstep.js", "indoorstep-cities.js");
}
if (globalThis.IndoorStep && globalThis.IndoorStepCities && globalThis.IndoorStep.getCityCount() < 1000 && typeof globalThis.IndoorStep.loadCityPack === "function") {
  try { globalThis.IndoorStep.loadCityPack(globalThis.IndoorStepCities); } catch (e) {}
}

const api = typeof browser !== "undefined" ? browser : chrome;

function extractCoordsFromTextOrUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const CP = globalThis.IndoorStep;
  if (CP && typeof CP.parseAny === "function") {
    try {
      const p = CP.parseAny(s);
      if (p && p.ok && isFinite(p.lat) && isFinite(p.lon)) {
        return { lat: p.lat, lon: p.lon, code: p.code || null, floor: p.floor || "", spot: p.spot || "" };
      }
    } catch (e) {}
  }
  // Google Maps precise pin marker (!3dLAT!4dLON) takes precedence over viewport center (@lat,lon)
  const gPin = s.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (gPin) return { lat: parseFloat(gPin[1]), lon: parseFloat(gPin[2]) };
  // Google Maps /@lat,lon
  const gAt = s.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (gAt) return { lat: parseFloat(gAt[1]), lon: parseFloat(gAt[2]) };
  // OpenStreetMap #map=zoom/lat/lon
  const osm = s.match(/#map=\d+\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/);
  if (osm) return { lat: parseFloat(osm[1]), lon: parseFloat(osm[2]) };
  // Apple Maps ll= / sll= / daddr= or Google Maps q= / destination=
  const qp = s.match(/[?&#](?:ll|sll|daddr|q|query|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i);
  if (qp) return { lat: parseFloat(qp[1]), lon: parseFloat(qp[2]) };
  // Bing Maps cp=lat~lon
  const bing = s.match(/[?&#]cp=(-?\d{1,2}\.\d+)(?:~|%7E)(-?\d{1,3}\.\d+)/i);
  if (bing) return { lat: parseFloat(bing[1]), lon: parseFloat(bing[2]) };
  // geo:lat,lon URI
  const geo = s.match(/geo:(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/i);
  if (geo) return { lat: parseFloat(geo[1]), lon: parseFloat(geo[2]) };
  const inRange = (la, lo) => (Math.abs(la) <= 90 && Math.abs(lo) <= 180 ? { lat: la, lon: lo } : null);
  // Coordinates with compass letters, such as 51.5007 N, 0.1246 W
  const nsew = s.match(/(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])[,;\s]*(\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])(?![A-Z])/i);
  if (nsew) return inRange(parseFloat(nsew[1]) * (/s/i.test(nsew[2]) ? -1 : 1), parseFloat(nsew[3]) * (/w/i.test(nsew[4]) ? -1 : 1));
  // Decimal coordinate pair inside other text. Whole numbers only, and at least four decimal places in one of them:
  // prices and measurements usually have fewer.
  const pair = s.match(/(?<![\d.,])(-?\d{1,2}\.\d{3,})(?:\s*,\s*|\s+)(-?\d{1,3}\.\d{3,})(?![\d.])/);
  if (pair && /\.\d{4,}/.test(pair[1] + " " + pair[2])) return inRange(parseFloat(pair[1]), parseFloat(pair[2]));
  return null;
}

function buildDeliveryNote(enc) {
  const gUrl = "https://www.google.com/maps/search/?api=1&query=" + enc.center.lat.toFixed(6) + "," + enc.center.lon.toFixed(6);
  const aUrl = "https://maps.apple.com/?daddr=" + enc.center.lat.toFixed(6) + "," + enc.center.lon.toFixed(6) + "&dirflg=d";
  return [
    "IndoorStep: " + enc.code + " (" + enc.anchor.name + ")",
    "Map: https://indoorstep.org/" + (enc.urlCode || enc.code),
    "Google Maps: " + gUrl,
    "Apple Maps: " + aUrl
  ].join("\n");
}

async function createMenus() {
  const addItems = () => {
    api.contextMenus.create({
      id: "cp-root",
      title: "IndoorStep (Offline 3.33 m)",
      contexts: ["page", "link", "selection"]
    });
    api.contextMenus.create({
      id: "cp-copy-15",
      parentId: "cp-root",
      title: "Copy IndoorStep Code (15-char)",
      contexts: ["page", "link", "selection"]
    });
    api.contextMenus.create({
      id: "cp-copy-10",
      parentId: "cp-root",
      title: "Copy 10-Char Local IndoorStep Code",
      contexts: ["page", "link", "selection"]
    });
    api.contextMenus.create({
      id: "cp-copy-note",
      parentId: "cp-root",
      title: "Copy Courier Delivery Note",
      contexts: ["page", "link", "selection"]
    });
    api.contextMenus.create({
      id: "cp-open-map",
      parentId: "cp-root",
      title: "Open in IndoorStep Map",
      contexts: ["page", "link", "selection"]
    });
  };
  if (typeof browser !== "undefined") {
    try { await api.contextMenus.removeAll(); } catch (e) {}
    addItems();
  } else {
    api.contextMenus.removeAll(addItems);
  }
}

api.runtime.onInstalled.addListener(createMenus);
if (api.runtime.onStartup) api.runtime.onStartup.addListener(createMenus);

async function copyAndToastInTab(tabId, textToCopy, toastMessage, isError) {
  if (!tabId || !api.scripting) return;
  try {
    await api.scripting.executeScript({
      target: { tabId: tabId },
      args: [textToCopy, toastMessage, Boolean(isError)],
      func: function (txt, msg, errFlag) {
        if (txt) {
          var fallbackCopy = function () {
            var ta = document.createElement("textarea");
            ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
            document.body.appendChild(ta); ta.select();
            try { document.execCommand("copy"); } catch (e) {}
            ta.remove();
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).catch(fallbackCopy);
          } else {
            fallbackCopy();
          }
        }
        var old = document.getElementById("__indoorstep_ext_toast");
        if (old) old.remove();
        var el = document.createElement("div");
        el.id = "__indoorstep_ext_toast";
        el.textContent = msg;
        el.style.cssText = "position:fixed;bottom:18px;right:18px;z-index:2147483647;padding:10px 14px;border-radius:8px;font:700 13px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;color:#fff;box-shadow:0 8px 24px rgba(15,23,42,.35);background:" + (errFlag ? "#b91c1c" : "#1b2b44") + ";border:1px solid " + (errFlag ? "#f87171" : "#f05a28") + ";";
        document.body.appendChild(el);
        setTimeout(function () { el.remove(); }, 2800);
      }
    });
  } catch (e) {}
}

api.contextMenus.onClicked.addListener(async (info, tab) => {
  const CP = globalThis.IndoorStep;
  if (!CP) return;
  const hit =
    extractCoordsFromTextOrUrl(info.selectionText) ||
    extractCoordsFromTextOrUrl(info.linkUrl) ||
    extractCoordsFromTextOrUrl(tab && tab.url) ||
    extractCoordsFromTextOrUrl(info.pageUrl);

  if (!hit) {
    await copyAndToastInTab(tab && tab.id, "", "IndoorStep: No coordinates or map URL found here.", true);
    return;
  }

  const encOpts = {};
  if (hit.floor) encOpts.floor = hit.floor;
  if (hit.spot) encOpts.spot = hit.spot;
  const enc = CP.encode(hit.lat, hit.lon, encOpts);
  if (info.menuItemId === "cp-copy-15") {
    await copyAndToastInTab(tab && tab.id, enc.code, "Copied " + enc.code + " (" + enc.anchor.name + ")", false);
  } else if (info.menuItemId === "cp-copy-10") {
    const loc = enc.local || enc.code.slice(6);
    await copyAndToastInTab(tab && tab.id, loc, "Copied Local Pin " + loc + " (" + enc.anchor.name + ")", false);
  } else if (info.menuItemId === "cp-copy-note") {
    await copyAndToastInTab(tab && tab.id, buildDeliveryNote(enc), "Copied Delivery Note for " + enc.code, false);
  } else if (info.menuItemId === "cp-open-map") {
    api.tabs.create({ url: "https://indoorstep.org/" + encodeURIComponent(enc.urlCode || enc.code).replace(/%2F/gi, "/") });
  }
});
