// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Installer Live Compass Placement Verification Module (?verify=1)
 * Extracted from web/app-main.js for cleaner modularity.
 */
(function (root) {
  "use strict";

  const VERIFIED_LS_KEY = "indoorstep_verified_plaques_v1";
  let ivActiveSession = null;
  let ivOrientationHandler = null;
  let ivNoSensorTimer = null;
  let ivSteadySinceMs = 0;
  let _deps = {};
  let _wired = false;

  const $ = id => document.getElementById(id);
  const esc = s => (_deps.escapeHtml ? _deps.escapeHtml(s) : String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c])));
  const showToast = msg => { if (_deps.toast) _deps.toast(msg); };

  function ivFloorColor(fl) {
    const s = String(fl || "").trim().toUpperCase();
    if (!s || s === "2D") return "#334155";
    const m = s.match(/^([UD])(\d+(?:\.\d+)?)$/);
    const num = m ? (m[1] === "D" ? -Number(m[2]) : Number(m[2])) : (s === "G" ? 0 : Number(s));
    if (!isFinite(num) || num === 0) return "#1E293B";
    if (num < 0) return "#047857";
    if (num > 0 && num < 1) return "#0E7490";
    const pal = ["#1D4ED8", "#0F766E", "#B45309", "#7C3AED", "#BE123C", "#4338CA"];
    return pal[Math.min(pal.length - 1, Math.max(0, Math.round(num) - 1))];
  }

  function ivFormatFloor(fl) {
    const s = String(fl || "").trim().toUpperCase();
    if (!s || s === "2D") return "OUTDOOR / 2D";
    if (s === "U0" || s === "G") return "FLOOR G (LEVEL 0)";
    const m = s.match(/^([UD])(\d+(?:\.\d+)?)$/);
    if (m) return m[1] === "D" ? ("BASEMENT B" + m[2] + " (" + s + ")") : ("LEVEL " + m[2] + " (" + s + ")");
    return "FLOOR " + s;
  }

  function ivWedgePath(centerDeg, halfSpanDeg, r) {
    const a1 = (centerDeg - halfSpanDeg - 90) * Math.PI / 180;
    const a2 = (centerDeg + halfSpanDeg - 90) * Math.PI / 180;
    const x1 = 100 + r * Math.cos(a1), y1 = 100 + r * Math.sin(a1);
    const x2 = 100 + r * Math.cos(a2), y2 = 100 + r * Math.sin(a2);
    const lg = (halfSpanDeg * 2) > 180 ? 1 : 0;
    return "M 100 100 L " + x1.toFixed(1) + " " + y1.toFixed(1) + " A " + r + " " + r + " 0 " + lg + " 1 " + x2.toFixed(1) + " " + y2.toFixed(1) + " Z";
  }

  function ivSignedAngleDiff(currentDeg, targetDeg) {
    return ((currentDeg - targetDeg + 540) % 360) - 180;
  }

  function ivLoadVerifiedMap() {
    try { return JSON.parse(localStorage.getItem(VERIFIED_LS_KEY) || "{}") || {}; } catch (e) { return {}; }
  }

  function ivRenderVerifiedLog(code) {
    const el = $("iv-verified-log");
    if (!el) return;
    const map = ivLoadVerifiedMap();
    const total = Object.keys(map).length;
    const rec = code ? map[code] : null;
    if (rec) {
      const when = rec.at ? new Date(rec.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
      el.textContent = "✓ Verified on this device" + (when ? (" at " + when) : "") + " · " + total + " plaque" + (total === 1 ? "" : "s") + " confirmed";
    } else if (total > 0) {
      el.textContent = total + " other plaque" + (total === 1 ? "" : "s") + " already verified on this device";
    } else {
      el.textContent = "";
    }
  }

  function ivUpdateHeading(headingDeg, isLive) {
    if (!ivActiveSession) return;
    const h = ((Number(headingDeg) % 360) + 360) % 360;
    ivActiveSession.lastHeadingDeg = h;
    const needle = $("iv-live-needle");
    if (needle) needle.setAttribute("transform", "rotate(" + h.toFixed(1) + " 100 100)");
    const stEl = $("iv-status");
    const target = ivActiveSession.targetDeg;
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const hCard = dirs[Math.round(h / 45) % 8];
    if (target == null) {
      if (stEl) {
        stEl.className = "iv-status ok";
        stEl.textContent = "✓ Freestanding / Any-Side Plaque · Live heading " + Math.round(h) + "° (" + hCard + ")";
      }
      if ($("iv-chk-compass")) $("iv-chk-compass").checked = true;
      return;
    }
    const diff = ivSignedAngleDiff(h, target);
    const absDiff = Math.abs(diff);
    if (absDiff <= 25) {
      if (!ivSteadySinceMs) ivSteadySinceMs = Date.now();
      const held = (Date.now() - ivSteadySinceMs) >= 900 || !isLive;
      if (held && $("iv-chk-compass")) $("iv-chk-compass").checked = true;
      if (stEl) {
        stEl.className = "iv-status ok";
        stEl.textContent = "✓ ALIGNED (" + Math.round(h) + "° " + hCard + " · off " + Math.round(absDiff) + "°) — Wall & Facing Verified!";
      }
    } else if (absDiff >= 135) {
      ivSteadySinceMs = 0;
      if (stEl) {
        stEl.className = "iv-status bad";
        stEl.textContent = "✕ WRONG WALL (~180° OPPOSITE · reading " + Math.round(h) + "° " + hCard + ", need " + Math.round(target) + "° " + ivActiveSession.targetCard + ")";
      }
    } else {
      ivSteadySinceMs = 0;
      const turnDir = diff > 0 ? "LEFT (CCW)" : "RIGHT (CW)";
      if (stEl) {
        stEl.className = "iv-status warn";
        stEl.textContent = "Turn " + turnDir + " by " + Math.round(absDiff) + "° (reading " + Math.round(h) + "° " + hCard + ", target " + Math.round(target) + "° " + ivActiveSession.targetCard + ")";
      }
    }
  }

  function ivStopSensors() {
    if (ivOrientationHandler) {
      window.removeEventListener("deviceorientationabsolute", ivOrientationHandler, true);
      window.removeEventListener("deviceorientation", ivOrientationHandler, true);
      ivOrientationHandler = null;
    }
    if (ivNoSensorTimer) { clearTimeout(ivNoSensorTimer); ivNoSensorTimer = null; }
  }

  function ivStartSensors() {
    ivStopSensors();
    let gotReading = false;
    ivOrientationHandler = (ev) => {
      let h = null;
      if (typeof ev.webkitCompassHeading === "number" && isFinite(ev.webkitCompassHeading)) {
        h = ev.webkitCompassHeading;
      } else if (typeof ev.alpha === "number" && isFinite(ev.alpha)) {
        h = (360 - ev.alpha) % 360;
      }
      if (h == null) return;
      gotReading = true;
      if ($("iv-btn-sensor")) $("iv-btn-sensor").style.display = "none";
      if ($("iv-sim")) $("iv-sim").style.display = "none";
      ivUpdateHeading(h, true);
    };
    window.addEventListener("deviceorientationabsolute", ivOrientationHandler, true);
    window.addEventListener("deviceorientation", ivOrientationHandler, true);
    ivNoSensorTimer = setTimeout(() => {
      if (!gotReading && ivActiveSession) {
        if ($("iv-sim")) $("iv-sim").style.display = "block";
        if ($("iv-status") && ivActiveSession.targetDeg != null) {
          $("iv-status").className = "iv-status";
          $("iv-status").textContent = "No live compass sensor detected — tap button above on mobile or use manual slider to check.";
        }
      }
    }, 1800);
  }

  function closeInstallerVerifyModal() {
    ivStopSensors();
    ivActiveSession = null;
    if ($("installer-verify-modal")) $("installer-verify-modal").classList.remove("show");
  }

  function openInstallerVerifyModal(params) {
    const p = params || {};
    const cardMap = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
    const oppMap = { N: "SOUTH", NE: "SOUTH-WEST", E: "WEST", SE: "NORTH-WEST", S: "NORTH", SW: "NORTH-EAST", W: "EAST", NW: "SOUTH-EAST" };
    const fullMap = { N: "NORTH", NE: "NORTH-EAST", E: "EAST", SE: "SOUTH-EAST", S: "SOUTH", SW: "SOUTH-WEST", W: "WEST", NW: "NORTH-WEST" };
    const rawCard = String(p.d || "").trim().toUpperCase();
    const rawDeg = p.deg !== "" && p.deg != null && isFinite(Number(p.deg)) ? ((Number(p.deg) % 360) + 360) % 360 : (cardMap[rawCard] !== undefined ? cardMap[rawCard] : null);
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const targetCard = rawCard || (rawDeg != null ? dirs[Math.round(rawDeg / 45) % 8] : "");
    const fl = String(p.floor || "").trim().toUpperCase();
    const heightStr = String(p.h || "140 cm").trim();
    ivSteadySinceMs = 0;
    ivActiveSession = {
      code: String(p.code || "").trim(),
      label: String(p.label || p.sc || "Wall Plaque").trim(),
      floor: fl,
      venue: String(p.venue || "").trim(),
      num: String(p.num || "").trim(),
      targetDeg: rawDeg,
      targetCard,
      heightStr,
      lastHeadingDeg: null
    };
    const flColor = ivFloorColor(fl);
    const flText = ivFormatFloor(fl);
    if ($("iv-banner")) $("iv-banner").style.background = flColor;
    if ($("iv-kicker")) $("iv-kicker").textContent = (ivActiveSession.num ? ("JOB #" + ivActiveSession.num + " · ") : "") + (ivActiveSession.venue ? (ivActiveSession.venue.toUpperCase() + " · ") : "") + "INSTALLER CHECK";
    if ($("iv-floor-lbl")) $("iv-floor-lbl").textContent = flText;
    if ($("iv-title")) $("iv-title").textContent = ivActiveSession.label;
    if ($("iv-code")) $("iv-code").textContent = ivActiveSession.code || "Plaque orientation check";
    if ($("iv-step-box")) {
      $("iv-step-box").innerHTML = targetCard
        ? ('Mount on the <strong>' + esc(oppMap[targetCard] || "") + ' wall</strong> so QR faces <strong>' + esc(fullMap[targetCard] || targetCard) + ' (' + Math.round(rawDeg) + '°)</strong>. Stand with your <strong>back touching the mounted plaque</strong> and hold your phone <strong>flat (horizontal)</strong> pointing straight into the corridor.')
        : 'Freestanding / pillar plaque (no directional wall lock required). Confirm you are on <strong>' + esc(flText) + '</strong> and scan-test the visitor QR.';
    }
    if ($("iv-target-wedge")) $("iv-target-wedge").setAttribute("d", rawDeg != null ? ivWedgePath(rawDeg, 25, 86) : "");
    if ($("iv-danger-wedge")) $("iv-danger-wedge").setAttribute("d", rawDeg != null ? ivWedgePath((rawDeg + 180) % 360, 35, 86) : "");
    if ($("iv-target-marker")) {
      if (rawDeg != null) {
        const rad = (rawDeg - 90) * Math.PI / 180;
        const tx = 100 + 82 * Math.cos(rad), ty = 100 + 82 * Math.sin(rad);
        $("iv-target-marker").innerHTML = '<line x1="100" y1="100" x2="' + tx.toFixed(1) + '" y2="' + ty.toFixed(1) + '" stroke="#22C55E" stroke-width="2.5" stroke-dasharray="4 3"/><circle cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" r="6" fill="#22C55E" stroke="#fff" stroke-width="2"/>';
      } else {
        $("iv-target-marker").innerHTML = "";
      }
    }
    if ($("iv-chk-floor-lbl")) $("iv-chk-floor-lbl").textContent = "Confirmed I am standing on " + flText;
    if ($("iv-chk-compass-lbl")) $("iv-chk-compass-lbl").textContent = targetCard ? ("Compass aligned with " + (fullMap[targetCard] || targetCard) + " (" + Math.round(rawDeg) + "°)") : "Plaque visible to approaching visitors";
    if ($("iv-chk-height-lbl")) $("iv-chk-height-lbl").textContent = "Mounted cleanly at ~" + heightStr + " height";
    if ($("iv-chk-floor")) $("iv-chk-floor").checked = false;
    if ($("iv-chk-compass")) $("iv-chk-compass").checked = rawDeg == null;
    if ($("iv-chk-height")) $("iv-chk-height").checked = false;
    if ($("iv-sim-range")) $("iv-sim-range").value = rawDeg != null ? String(Math.round(rawDeg)) : "0";
    if ($("iv-sim-deg")) $("iv-sim-deg").textContent = (rawDeg != null ? Math.round(rawDeg) : 0) + "°";
    if ($("iv-btn-sensor")) {
      const needsTap = Boolean(window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function");
      $("iv-btn-sensor").style.display = (rawDeg != null) ? "block" : "none";
      $("iv-btn-sensor").textContent = needsTap ? "🧭 Tap to Enable iPhone Live Compass" : "🧭 Activate Live Phone Compass";
    }
    if ($("iv-dial-wrap")) $("iv-dial-wrap").style.display = rawDeg != null ? "block" : "none";
    if ($("iv-status")) {
      $("iv-status").className = rawDeg != null ? "iv-status" : "iv-status ok";
      $("iv-status").textContent = rawDeg != null ? ("Target: " + Math.round(rawDeg) + "° " + targetCard + " — waiting for compass...") : "✓ No directional wall constraint — confirm floor & height below.";
    }
    ivRenderVerifiedLog(ivActiveSession.code);
    if ($("installer-verify-modal")) $("installer-verify-modal").classList.add("show");
    if (rawDeg != null) ivStartSensors();
  }

  function init(deps) {
    _deps = deps || {};
    if (!_wired) {
      _wired = true;
      if ($("iv-close")) $("iv-close").addEventListener("click", closeInstallerVerifyModal);
      if ($("iv-btn-visitor")) $("iv-btn-visitor").addEventListener("click", () => {
        closeInstallerVerifyModal();
        if (_deps.openPinCard) _deps.openPinCard();
      });
      if ($("iv-btn-sensor")) $("iv-btn-sensor").addEventListener("click", async () => {
        try {
          if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") {
            const res = await DeviceOrientationEvent.requestPermission();
            if (res !== "granted") {
              showToast("Compass permission declined — you can verify visually using the Master Key Map.");
              if ($("iv-sim")) $("iv-sim").style.display = "block";
              return;
            }
          }
          ivStartSensors();
          showToast("Live compass listening — hold phone flat pointing straight away from the plaque.");
        } catch (e) {
          if ($("iv-sim")) $("iv-sim").style.display = "block";
        }
      });
      if ($("iv-sim-range")) $("iv-sim-range").addEventListener("input", (e) => {
        const v = Number(e.target.value) || 0;
        if ($("iv-sim-deg")) $("iv-sim-deg").textContent = Math.round(v) + "°";
        ivUpdateHeading(v, false);
      });
      if ($("iv-btn-confirm")) $("iv-btn-confirm").addEventListener("click", () => {
        if (!ivActiveSession) return;
        if ($("iv-chk-floor") && !$("iv-chk-floor").checked) {
          showToast("Tick the floor confirmation box first (" + ivFormatFloor(ivActiveSession.floor) + ").");
          return;
        }
        const map = ivLoadVerifiedMap();
        const key = ivActiveSession.code || (ivActiveSession.venue + ":" + ivActiveSession.label);
        map[key] = {
          code: ivActiveSession.code,
          label: ivActiveSession.label,
          floor: ivActiveSession.floor,
          venue: ivActiveSession.venue,
          targetDeg: ivActiveSession.targetDeg,
          headingDeg: ivActiveSession.lastHeadingDeg,
          at: Date.now()
        };
        try { localStorage.setItem(VERIFIED_LS_KEY, JSON.stringify(map)); } catch (e) {}
        ivRenderVerifiedLog(ivActiveSession.code);
        showToast("✓ Verified & saved: " + ivActiveSession.label + " (" + ivFormatFloor(ivActiveSession.floor) + ")");
      });
    }
    checkBootInstallerVerify();
  }

  function checkBootInstallerVerify() {
    try {
      const qs = new URLSearchParams(location.search);
      if (qs.get("verify") === "1") {
        openInstallerVerifyModal({
          code: qs.get("code") || qs.get("pin") || "",
          d: qs.get("d") || "",
          deg: qs.get("deg"),
          floor: qs.get("floor") || "",
          label: qs.get("label") || "",
          sc: qs.get("sc") || "",
          h: qs.get("h") || "",
          venue: qs.get("venue") || "",
          num: qs.get("num") || ""
        });
      }
    } catch (e) {}
  }

  root.IndoorStepInstallerVerify = { init, checkBootInstallerVerify, open: openInstallerVerifyModal, close: closeInstallerVerifyModal };
})(typeof window !== "undefined" ? window : globalThis);
