// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Lazy Offline 2D Compass & Floorplan Radar Controller.
 * Extracted from web/app-main.js into the lazy `extras.*.min.js` chunk
 * so standard MapLibre sessions pay 0 KB boot cost for the offline radar canvas.
 */
(function (root) {
  "use strict";

  function initRadarController(deps) {
    const {
      $, CP, state,
      getActiveIndoorPack, getFloorPlanNavGeometry, optimizeIndoorCorridorCoords,
      safeNavigate3D, fmtDist, getActiveVias, compactStopTag, activeCode,
      openPinCard, renderUI
    } = deps;

    function drawRadar() {
      const cv = $("radar");
      if (!cv) return;
      const dpr = Math.min(root.devicePixelRatio || 1, 2);
      const w = cv.clientWidth || root.innerWidth, h = cv.clientHeight || 400;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 24, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      bg.addColorStop(0, "#132038");
      bg.addColorStop(1, "#0B1220");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      const e = state.enc;
      if (!e) return;
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.35;

      const drawRadarFloorPlan = (originLat, originLon, rangeM, flCode) => {
        try {
          const pk = (typeof getActiveIndoorPack === "function") ? getActiveIndoorPack({ lat: originLat, lon: originLon }) : null;
          if (!pk || typeof getFloorPlanNavGeometry !== "function") return;
          const fg = getFloorPlanNavGeometry(pk, flCode || state.indoorFloor || "U0");
          if (!fg) return;
          const mLat = CP.mPerDegLat(originLat), mLon = CP.mPerDegLon(originLat);
          const tracePoly = (poly) => {
            if (!Array.isArray(poly) || poly.length < 4) return false;
            ctx.beginPath();
            for (let i = 0; i < poly.length; i++) {
              const px = cx + (CP.wrapDeltaLon(poly[i][0] - originLon) * mLon / rangeM) * R;
              const py = cy - ((poly[i][1] - originLat) * mLat / rangeM) * R;
              if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath();
            return true;
          };
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2);
          ctx.clip();
          for (let i = 0; i < Math.min(4, (fg.shells || []).length); i++) {
            if (!tracePoly(fg.shells[i].poly)) continue;
            ctx.fillStyle = "rgba(148,163,184,0.08)";
            ctx.strokeStyle = "rgba(148,163,184,0.26)";
            ctx.lineWidth = 1;
            ctx.fill();
            ctx.stroke();
          }
          for (let i = 0; i < Math.min(48, (fg.corridors || []).length); i++) {
            if (!tracePoly(fg.corridors[i].poly)) continue;
            ctx.fillStyle = "rgba(226,232,240,0.12)";
            ctx.strokeStyle = "rgba(226,232,240,0.22)";
            ctx.lineWidth = 0.8;
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        } catch (_err) {}
      };

      const isInternalRadarNode = (pt) => {
        if (!pt) return true;
        const cat = String(pt.category || pt.summary || "").toLowerCase();
        if (cat === "corridor" || cat === "waypoint") return true;
        const nm = String(pt.note || pt.spot || "").trim();
        return /^(?:CORR[-_\s]|C\d{1,4}\b|WP[-_\s]?\d+)/i.test(nm);
      };

      if (state.savedTarget && state.lastScan && CP.navigate3D) {
        const nav = safeNavigate3D(state.lastScan, state.savedTarget);
        const maxRange = nav.horizontalMeters <= 80 ? 100
          : (nav.horizontalMeters <= 200 ? 250
          : (nav.horizontalMeters <= 450 ? 500
          : (nav.horizontalMeters <= 900 ? 1000
          : (nav.horizontalMeters <= 2200 ? 2500 : 10000))));

        drawRadarFloorPlan(state.lastScan.lat, state.lastScan.lon, maxRange, state.indoorFloor || state.lastScan.floor || "U0");

        ctx.strokeStyle = "rgba(148,163,184,0.16)";
        ctx.lineWidth = 1;
        [0.25, 0.5, 0.75, 1].forEach((f) => {
          ctx.beginPath();
          ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "rgba(203,213,225,0.52)";
          ctx.font = "600 10.5px 'Geist','Lato',sans-serif";
          ctx.textAlign = "left";
          ctx.fillText(fmtDist(maxRange * f, { precision: 1 }), cx + 4, cy - R * f + 12);
        });
        ctx.beginPath();
        ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
        ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
        ctx.stroke();
        ctx.fillStyle = "#F87171";
        ctx.font = "700 12px 'Geist','Lato',sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("N", cx, cy - R - 10);
        ctx.fillStyle = "rgba(203,213,225,0.68)";
        ctx.fillText("S", cx, cy + R + 18);
        ctx.fillText("W", cx - R - 14, cy + 4);
        ctx.fillText("E", cx + R + 14, cy + 4);

        const tx = cx + Math.max(-R, Math.min(R, (nav.deltaE / maxRange) * R));
        const ty = cy - Math.max(-R, Math.min(R, (nav.deltaN / maxRange) * R));
        const allVias = getActiveVias().filter((v) =>
          CP.haversineMeters(v.lat, v.lon, state.lastScan.lat, state.lastScan.lon) >= 1.5 &&
          CP.haversineMeters(v.lat, v.lon, state.savedTarget.lat, state.savedTarget.lon) >= 1.5
        );
        const viaXY = allVias.map((v) => {
          const vn = safeNavigate3D(state.lastScan, v);
          return {
            x: cx + Math.max(-R, Math.min(R, (vn.deltaE / maxRange) * R)),
            y: cy - Math.max(-R, Math.min(R, (vn.deltaN / maxRange) * R)),
            pt: v,
            isInternal: isInternalRadarNode(v)
          };
        });
        const rawRadarPts = [state.lastScan].concat(allVias).concat([state.savedTarget]);
        const radarPack = (typeof getActiveIndoorPack === "function") ? getActiveIndoorPack({ lat: state.lastScan.lat, lon: state.lastScan.lon }) : null;
        const mLatR = CP.mPerDegLat(state.lastScan.lat), mLonR = CP.mPerDegLon(state.lastScan.lat);
        const coordToRadarXY = (lon, lat) => ({
          x: cx + Math.max(-R, Math.min(R, ((CP.wrapDeltaLon(lon - state.lastScan.lon) * mLonR) / maxRange) * R)),
          y: cy - Math.max(-R, Math.min(R, (((lat - state.lastScan.lat) * mLatR) / maxRange) * R))
        });
        const chainXY = [];
        for (let i = 0; i < rawRadarPts.length - 1; i++) {
          const a = rawRadarPts[i], b = rawRadarPts[i + 1];
          const fa = String(a.floor || "U0").toUpperCase(), fb = String(b.floor || "U0").toUpperCase();
          let segCoords = [[a.lon, a.lat], [b.lon, b.lat]];
          if (radarPack && fa === fb && typeof getFloorPlanNavGeometry === "function" && typeof optimizeIndoorCorridorCoords === "function") {
            const fg = getFloorPlanNavGeometry(radarPack, fa);
            if (fg) segCoords = optimizeIndoorCorridorCoords(segCoords, fg);
          }
          const startK = chainXY.length ? 1 : 0;
          for (let k = startK; k < segCoords.length; k++) chainXY.push(coordToRadarXY(segCoords[k][0], segCoords[k][1]));
        }
        if (chainXY.length < 2) {
          chainXY.length = 0;
          chainXY.push({ x: cx, y: cy });
          viaXY.forEach((v) => chainXY.push({ x: v.x, y: v.y }));
          chainXY.push({ x: tx, y: ty });
        }

        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(255,255,255,0.92)";
        ctx.lineWidth = 8;
        ctx.beginPath();
        chainXY.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
        ctx.strokeStyle = "#1D63ED";
        ctx.lineWidth = 5;
        ctx.beginPath();
        chainXY.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
        for (let i = 0; i < chainXY.length - 1; i++) {
          const a = chainXY[i], b = chainXY[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
          if (len < 18) continue;
          const ang = Math.atan2(dy, dx);
          const steps = Math.max(1, Math.floor(len / 42));
          for (let k = 1; k <= steps; k++) {
            const t = k / (steps + 1);
            ctx.save();
            ctx.translate(a.x + dx * t, a.y + dy * t);
            ctx.rotate(ang);
            ctx.fillStyle = "#FFFFFF";
            ctx.beginPath();
            ctx.moveTo(-4, -3.5); ctx.lineTo(-0.5, -3.5); ctx.lineTo(4.5, 0);
            ctx.lineTo(-0.5, 3.5); ctx.lineTo(-4, 3.5); ctx.lineTo(0.8, 0);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        ctx.fillStyle = "rgba(16,185,129,0.26)";
        ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#0F9D58";
        ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.4; ctx.stroke();
        ctx.fillStyle = "#6EE7B7";
        ctx.font = "600 11px 'Geist','Lato',sans-serif";
        ctx.fillText(compactStopTag("YOU", state.lastScan), cx, cy + 23);

        const visibleVias = viaXY.filter((v) => !v.isInternal);
        const placedViaPts = [{ x: cx, y: cy + 23 }, { x: tx, y: ty - 16 }];
        visibleVias.forEach((v, idx) => {
          ctx.save();
          ctx.translate(v.x, v.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = "#1D63ED";
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.rect(-6, -6, 12, 12);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          const ly = placedViaPts.some((p) => Math.abs(p.x - v.x) < 70 && Math.abs(p.y - (v.y + 20)) < 16) ? (v.y - 16) : (v.y + 20);
          placedViaPts.push({ x: v.x, y: ly });
          ctx.fillStyle = "#93C5FD";
          ctx.font = "600 10.5px 'Geist','Lato',sans-serif";
          ctx.fillText(compactStopTag(visibleVias.length > 1 ? ("VIA " + (idx + 1)) : "VIA", v.pt), v.x, ly);
        });

        ctx.fillStyle = "#EA580C";
        ctx.beginPath(); ctx.arc(tx, ty, 10, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.4; ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(tx, ty, 3.6, 0, Math.PI * 2); ctx.fill();
        ctx.font = "600 11.5px 'Geist','Lato',sans-serif";
        ctx.fillText(compactStopTag("TARGET", state.savedTarget), tx, ty - 16);
        const vBadge = (nav.verticalAction === "up" ? "▲ " : (nav.verticalAction === "down" ? "▼ " : "✓ ")) + nav.verticalHeadline + " · " + nav.horizontalHeadline;
        ctx.fillStyle = "#93C5FD";
        ctx.font = "600 12px 'Geist','Lato',sans-serif";
        ctx.fillText(vBadge, cx, cy + R + 38);
        return;
      }

      drawRadarFloorPlan(e.center.lat, e.center.lon, 250, e.floor || state.indoorFloor || "U0");

      ctx.strokeStyle = "rgba(148,163,184,0.14)";
      ctx.lineWidth = 1;
      [0.25, 0.5, 0.75, 1].forEach((f) => {
        ctx.beginPath();
        ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "rgba(203,213,225,0.48)";
        ctx.font = "600 10.5px 'Geist','Lato',sans-serif";
        ctx.fillText(fmtDist(f * 10000, { precision: 1 }), cx + 4, cy - R * f + 12);
      });
      ctx.beginPath();
      ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
      ctx.stroke();
      ctx.fillStyle = "#F87171";
      ctx.font = "700 12px 'Geist','Lato',sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("N", cx, cy - R - 10);
      ctx.fillStyle = "rgba(203,213,225,0.68)";
      ctx.fillText("S", cx, cy + R + 18);
      ctx.fillText("W", cx - R - 14, cy + 4);
      ctx.fillText("E", cx + R + 14, cy + 4);
      ctx.fillStyle = "#0F9D58";
      ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#CBD5E1";
      ctx.font = "600 11.5px 'Geist','Lato',sans-serif";
      ctx.fillText(e.anchor.name + " (" + e.anchor.id + ")", cx, cy + 20);
      const dN = (e.center.lat - e.anchor.lat) * CP.mPerDegLat(e.anchor.lat);
      const dE = CP.wrapDeltaLon(e.center.lon - e.anchor.lon) * CP.mPerDegLon(e.center.lat);
      const px = cx + Math.max(-R, Math.min(R, (dE / 10000) * R));
      const py = cy - Math.max(-R, Math.min(R, (dN / 10000) * R));
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#60A5FA";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, cy); ctx.lineTo(px, py); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#EA580C";
      ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.4; ctx.stroke();
      const rLbl = activeCode();
      ctx.font = "600 11.5px 'Geist','Lato',sans-serif";
      const rTw = ctx.measureText(rLbl).width + 14;
      const rLx = Math.max(8 + rTw / 2, Math.min(w - 8 - rTw / 2, px));
      const rLy = (py < cy - 12) ? (py - 22) : (py + 25);
      ctx.fillStyle = "rgba(15,23,42,0.88)";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(rLx - rTw / 2, rLy - 10, rTw, 20, 6);
      else ctx.rect(rLx - rTw / 2, rLy - 10, rTw, 20);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(rLbl, rLx, rLy);
    }

    const cvEl = $("radar");
    if (cvEl && !cvEl.dataset.radarBound) {
      cvEl.dataset.radarBound = "1";
      cvEl.addEventListener("click", (ev) => {
        if (!state.enc) return;
        const r = cvEl.getBoundingClientRect();
        const cx = r.width / 2, cy = r.height / 2, rad = Math.min(r.width, r.height) * 0.36;
        const dE = Math.max(-9900, Math.min(9900, ((ev.clientX - r.left - cx) / rad) * 10000));
        const dN = Math.max(-9900, Math.min(9900, ((cy - (ev.clientY - r.top)) / rad) * 10000));
        const anc = state.enc.anchor;
        state.lat = Math.max(-89.99, Math.min(89.99, anc.lat + dN / CP.mPerDegLat(anc.lat)));
        state.lon = CP.wrapDeltaLon(anc.lon + dE / CP.mPerDegLon(state.lat));
        openPinCard();
        renderUI(false);
      });
    }

    return { drawRadar };
  }

  root.IndoorStepRadar = { init: initRadarController };
})(typeof window !== "undefined" ? window : globalThis);
