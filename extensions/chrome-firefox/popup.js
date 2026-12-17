// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Extension Popup Controller (100% Offline) */
"use strict";

(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const CP = window.IndoorStep;
  const $ = (id) => document.getElementById(id);

  let current = null;

  function parseCoords(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const geo = s.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
    if (geo) return { lat: parseFloat(geo[1]), lon: parseFloat(geo[2]) };
    const gPin = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    if (gPin) return { lat: parseFloat(gPin[1]), lon: parseFloat(gPin[2]) };
    const gAt = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (gAt) return { lat: parseFloat(gAt[1]), lon: parseFloat(gAt[2]) };
    const osm = s.match(/#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
    if (osm) return { lat: parseFloat(osm[1]), lon: parseFloat(osm[2]) };
    const qp = s.match(/[?&#](?:ll|sll|daddr|q|query|center|coordinate|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i);
    if (qp) return { lat: parseFloat(qp[1]), lon: parseFloat(qp[2]) };
    const bing = s.match(/[?&#]cp=(-?\d+(?:\.\d+)?)(?:~|%7E)(-?\d+(?:\.\d+)?)/i);
    if (bing) return { lat: parseFloat(bing[1]), lon: parseFloat(bing[2]) };
    const pair = s.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if (pair) {
      const la = parseFloat(pair[1]), lo = parseFloat(pair[2]);
      if (la >= -90 && la <= 90 && lo >= -180 && lo <= 180) return { lat: la, lon: lo };
    }
    return null;
  }

  function showStatus(kind, html) {
    const el = $("status");
    if (!kind) { el.className = "status"; el.innerHTML = ""; return; }
    el.className = "status show " + kind;
    el.innerHTML = html;
  }

  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, (c) =>
      c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
    );
  }

  function renderEnc(enc) {
    current = enc;
    $("result").style.display = "block";
    $("out-code").textContent = enc.code;
    $("out-meta").textContent =
      (enc.anchor ? enc.anchor.name + " · " : "") +
      enc.center.lat.toFixed(5) + ", " + enc.center.lon.toFixed(5) +
      (enc.floor ? " · Floor " + enc.floor : "");
    $("out-nato").textContent = CP.toNato ? ("NATO: " + CP.toNato(enc.code)) : "";
  }

  function evaluate() {
    const raw = $("q").value.trim();
    const fl = $("fl").value;
    if (!raw) {
      current = null;
      $("result").style.display = "none";
      showStatus("", "");
      return;
    }

    // 1. Coordinate or map URL?
    const coords = parseCoords(raw);
    if (coords) {
      const enc = CP.encode(coords.lat, coords.lon, fl ? { floor: fl } : {});
      showStatus("", "");
      renderEnc(enc);
      return;
    }

    // 1.5. Chronological multi-stop routes (X1 -> X2 -> X3, indoorstep.org/X1/X2/X3, from X1 to X2 to X3)
    if (CP.isRouteInput && CP.isRouteInput(raw)) {
      const pr = CP.parseRoute(raw);
      if (pr && pr.ok && pr.to) {
        const dest = pr.to;
        const destCore = dest.coreCode || (CP.splitVerticalTail ? CP.splitVerticalTail(dest.code).main : dest.code);
        const enc = {
          code: pr.routeCode,
          urlCode: pr.routePath || pr.routeCode,
          shareUrl: pr.shareUrl,
          local: destCore.slice(6),
          anchor: dest.anchor,
          center: { lat: dest.lat, lon: dest.lon },
          floor: dest.floor || "",
          spot: dest.spot || ""
        };
        showStatus("ok", "Route verified offline" + (pr.via ? (" · Via " + esc(pr.via.code)) : ""));
        renderEnc(enc);
        return;
      }
    }

    // 2. Direct IndoorStep validation or universal parseAny
    const v = CP.validate(raw);
    if (v.valid) {
      const dec = CP.decode(raw);
      const useFl = fl || dec.floor || "";
      const encOpts = {};
      if (useFl) encOpts.floor = useFl;
      if (dec.spot) encOpts.spot = dec.spot;
      const enc = CP.encode(dec.lat, dec.lon, encOpts);
      showStatus(v.confusableHealed ? "ok" : "", v.confusableHealed ? "Auto-healed 0/O or 1/I/l lookalike offline." : "");
      renderEnc(enc);
      return;
    }

    if (CP.parseAny) {
      const p = CP.parseAny(raw);
      if (p && p.ok && isFinite(p.lat) && isFinite(p.lon)) {
        const encOpts = {};
        if (fl || p.floor) encOpts.floor = fl || p.floor;
        if (p.spot) encOpts.spot = p.spot;
        const enc = CP.encode(p.lat, p.lon, encOpts);
        showStatus("", "");
        renderEnc(enc);
        return;
      }
    }

    // 3. Offline GF(32) typo recovery!
    const fixes = (v.corrections && v.corrections.length) ? v.corrections : (CP.suggestCorrections ? CP.suggestCorrections(raw, null, null, 12) : []);
    current = null;
    $("result").style.display = "none";
    if (fixes.length) {
      const btns = fixes.map((c) => '<button type="button" class="fix-btn" data-fix="' + esc(c.code) + '" title="' + esc(c.explanation || "") + '">' + esc(c.code) + "</button>").join("");
      const hdr = fixes.length === 1 ? "Typo caught offline — 1 valid repair:" : ("Typo caught offline — " + fixes.length + " valid possibilities:");
      showStatus("err", hdr + '<div class="fixes">' + btns + "</div>");
      $("status").querySelectorAll("button[data-fix]").forEach((b) => {
        b.addEventListener("click", () => { $("q").value = b.getAttribute("data-fix"); evaluate(); });
      });
    } else {
      showStatus("err", esc(v.reason || "Enter an IndoorStep Code, GPS lat,lon, Plus Code, or map URL."));
    }
  }

  function copy(txt, lbl) {
    navigator.clipboard.writeText(txt).then(() => {
      showStatus("ok", "Copied " + esc(lbl) + " to clipboard.");
    }).catch(() => {
      showStatus("err", "Clipboard write blocked.");
    });
  }

  function readActiveTab() {
    if (!api.tabs || !api.tabs.query) return;
    const handleTabs = (tabs) => {
      const url = tabs && tabs[0] && tabs[0].url;
      if (!url) return;
      const c = parseCoords(url);
      if (c) {
        $("q").value = c.lat.toFixed(6) + ", " + c.lon.toFixed(6);
        evaluate();
      } else if (/indoorstep\.(?:org|com|app)/i.test(url)) {
        const pin = CP.extractIndoorStepFromUrl ? CP.extractIndoorStepFromUrl(url) : "";
        if (pin) { $("q").value = pin; evaluate(); }
      }
    };
    if (typeof browser !== "undefined") {
      api.tabs.query({ active: true, currentWindow: true }).then(handleTabs).catch(() => {});
    } else {
      api.tabs.query({ active: true, currentWindow: true }, handleTabs);
    }
  }

  $("q").addEventListener("input", evaluate);
  $("fl").addEventListener("change", evaluate);
  $("btn-tab").addEventListener("click", readActiveTab);
  $("btn-gps").addEventListener("click", () => {
    if (!navigator.geolocation) return showStatus("err", "Geolocation unavailable.");
    showStatus("ok", "Reading device GPS locally...");
    navigator.geolocation.getCurrentPosition(
      (pos) => { $("q").value = pos.coords.latitude.toFixed(6) + ", " + pos.coords.longitude.toFixed(6); evaluate(); },
      (err) => showStatus("err", esc(err && err.message ? err.message : "GPS permission denied.")),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  $("btn-copy-inline").addEventListener("click", () => current && copy(current.code, current.code));
  $("btn-copy-10").addEventListener("click", () => current && copy(current.local || current.code.slice(6), "10-Char Local Pin"));
  $("btn-copy-note").addEventListener("click", () => {
    if (!current) return;
    const note = [
      "IndoorStep: " + current.code + " (" + current.anchor.name + ")",
      "Map: " + (current.shareUrl || ("https://indoorstep.org/" + (current.urlCode || current.code))),
      "Google Maps: https://www.google.com/maps/search/?api=1&query=" + current.center.lat.toFixed(6) + "," + current.center.lon.toFixed(6),
      "Apple Maps: https://maps.apple.com/?daddr=" + current.center.lat.toFixed(6) + "," + current.center.lon.toFixed(6) + "&dirflg=d"
    ].join("\n");
    copy(note, "Courier Delivery Note");
  });
  $("btn-open-cp").addEventListener("click", () => {
    if (!current) return;
    const openUrl = current.shareUrl || ("https://indoorstep.org/" + encodeURIComponent(current.urlCode || current.code).replace(/%2F/gi, "/").replace(/%3A/gi, ":"));
    api.tabs.create({ url: openUrl });
  });
  $("btn-open-gm").addEventListener("click", () => {
    if (!current) return;
    api.tabs.create({ url: "https://www.google.com/maps/search/?api=1&query=" + current.center.lat.toFixed(6) + "," + current.center.lon.toFixed(6) });
  });

  readActiveTab();
})();
