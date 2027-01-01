// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Interactive 3D Navigation Canvas & 2D/POV Camera Engine
 * Extracted from web/app-main.js for cleaner modularity.
 */
(function (root) {
  "use strict";

  function initNav3D(deps) {
    const {
      $, CP, I18N, state, tr, fmtDist, toast, setWfStepStatus, escapeHtml,
      getMap, getWfDrag,
      getActiveIndoorPack, getDecodedPackSpots, isPointInsideBuildingRoof, isLandmarkOnlyPack, getFloorPlanNavGeometry,
      resolveAreaRecommendedParking, resolveRoomIndoorStep,
      setIndoorFloor, syncIndoorMapView, setLayer, updateMapOverlays,
      optimizeIndoorCorridorCoords, filletPolylineCorners,
      footSegKey, isOutdoorSegment,
      cleanLandmarkName, isInternalCorridorStop, parseFloorNumeric,
      prettyFloorName, shortFloorPill,
      renderWayfindStep, updateWayfindCompass, toggleWfReanchor, stopWfWalkPreview,
      onPdrAutoAdvance,
      onPdrProgress,
      VUX, getLiveYouMarker
    } = deps;

  // INTERACTIVE 3D PROJECTED DIRECTION VISUALIZER (ZERO-DEPENDENCY, 100% OFFLINE)
  // Renders perspective floor slabs, vertical lift/stair shafts, glowing 3D path
  // ribbons, animated marching 3D chevrons, live heading cone & orbit/FPS camera.
  // -------------------------------------------------------------------------
  const wf3dDefaults = {
    mode: "map2d", // "map2d" (Live 2D Map Navigation) | "fps" (Tilted 2.5D Chase POV) | "orbit" (Full 3D Multi-Floor Stack)
    yaw: 0,
    pitch: 0.52,
    targetYaw: 0,
    targetPitch: 0.52,
    autoYaw: 0,
    zoom: 1,
    targetZoom: 1,
    minZoom: 0.78,
    maxZoom: 2.0,
    panX: 0,
    panY: 0,
    panZ: 0,
    targetPanX: 0,
    targetPanY: 0,
    targetPanZ: 0,
    inspectFloor: null,
    activeTurnLandmarks: [],
    slabHitAreas: [],
    pdrActive: false,
    pdrMeters: 0,
    pdrSteps: 0,
    userOrbited: false,
    userPanned: false,
    userZoomed: false,
    userPickedMode: false,
    map2dMoved: false,
    map2dNorthUp: false,
    map2dBearing: 0,
    preNavPitch: 0,
    loopGen: 0,
    hudRects: null,
    lastCfabDeg: "",
    dragging: false,
    panning: false,
    lastX: 0,
    lastY: 0,
    rafId: null,
    scene: null
  };
  const wf3d = deps.wf3d
    ? Object.assign(deps.wf3d, wf3dDefaults, {
        mode: deps.wf3d.mode || wf3dDefaults.mode,
        pdrActive: Boolean(deps.wf3d.pdrActive),
        pdrMeters: Number(deps.wf3d.pdrMeters || 0),
        pdrSteps: Number(deps.wf3d.pdrSteps || 0)
      })
    : wf3dDefaults;

  function hasActiveMapLibreLayer(){
    const map = getMap();
    return Boolean(map && state.mapReady && state.layer !== "radar" && state.layer !== "gmap" && state.layer !== "gsat");
  }
  function isWfMapLibrePov(modeOverride){
    return (modeOverride || wf3d.mode) === "fps" && hasActiveMapLibreLayer();
  }
  function isWfMapLibreMode(modeOverride){
    const m = modeOverride || wf3d.mode;
    return (m === "map2d" || m === "fps") && hasActiveMapLibreLayer();
  }

  function getWf3dMaxPan(z){
    const zv = isFinite(z) ? z : (wf3d.targetZoom || 1);
    // Allow gentle bounded panning even at 1.0x zoom (and wider when zoomed in) so tall/wide venues can always be inspected clearly!
    return Math.min(1.35, 0.62 + Math.max(0, zv - 1.0) * 0.90);
  }
  function clampWf3dPan(px, pz, z){
    const maxP = getWf3dMaxPan(z);
    if (maxP <= 0) return { x: 0, z: 0 };
    let x = isFinite(px) ? px : 0;
    let zz = isFinite(pz) ? pz : 0;
    const r = Math.hypot(x, zz);
    if (r > maxP){ x *= maxP / r; zz *= maxP / r; }
    return { x, z: zz };
  }
  function clampWf3dPanY(py){
    const v = isFinite(py) ? py : 0;
    return Math.max(-0.55, Math.min(0.55, v));
  }
  function getWf3dActiveStepMid(){
    const sc = wf3d.scene;
    if (!sc || !Array.isArray(sc.pts) || !sc.pts.length) return { x: 0, z: 0 };
    const sIdx = Math.max(0, Math.min(sc.pts.length - 1, isFinite(sc.focusStartIdx) ? sc.focusStartIdx : 0));
    const eIdx = Math.max(sIdx, Math.min(sc.pts.length - 1, isFinite(sc.focusEndIdx) ? sc.focusEndIdx : sIdx));
    const a = sc.pts[sIdx], b = sc.pts[eIdx] || a;
    return { x: (a.wx + b.wx) * 0.5, z: (a.wz + b.wz) * 0.5 };
  }


  function buildWf3dScene(fromPt, nextTarget, finalTarget, allVias, nav, originTag, sceneMeta){
    let meta = sceneMeta || {};
    let rawPts = [];
    if (Array.isArray(meta.fullStops) && meta.fullStops.length >= 2){
      const hereIdx = Math.max(0, Math.min(meta.fullStops.length - 1, meta.hereIdx || 0));
      rawPts = meta.fullStops.map((st, idx) => {
        const isLast = idx === meta.fullStops.length - 1;
        const isHere = idx === hereIdx;
        const isCorr = isInternalCorridorStop(st, isLast);
        const isConn = !isLast && (st.role === "connector" || /lift|stair|elev/i.test((st.note || "") + " " + (st.spot || "")));
        return Object.assign({}, st, {
          _role: isLast ? "target" : (isHere ? "origin" : (isConn ? "connector" : "via")),
          _lbl: isHere ? (originTag || "YOU") : cleanLandmarkName(st, st.spot || ("Stop " + (idx + 1))).slice(0, 26),
          _isCorridor: isCorr && !isHere && !isLast
        });
      });
    } else {
      rawPts = [Object.assign({}, fromPt, { _role: "origin", _lbl: originTag || "YOU", _isCorridor: false })];
      (allVias || []).forEach((v, idx) => {
        if (!v || !isFinite(v.lat) || !isFinite(v.lon)) return;
        const isCorr = isInternalCorridorStop(v, false);
        rawPts.push(Object.assign({}, v, {
          _role: (v.role === "connector" || /lift|stair|elev/i.test((v.note || "") + " " + (v.spot || ""))) ? "connector" : "via",
          _lbl: cleanLandmarkName(v, v.spot || ("Stop " + (idx + 2))).slice(0, 22),
          _isCorridor: isCorr
        }));
      });
      if (finalTarget && isFinite(finalTarget.lat) && isFinite(finalTarget.lon) && finalTarget.code !== fromPt.code){
        rawPts.push(Object.assign({}, finalTarget, {
          _role: "target",
          _lbl: cleanLandmarkName(finalTarget, "Target").slice(0, 28),
          _isCorridor: false
        }));
      }
    }
    // Last-line 3D Floor Separation Invariant: NEVER allow an explicit non-ground origin or finalTarget
    // to be silently flattened onto Ground (U0) inside the 3D scene!
    if (rawPts.length >= 2){
      const wantFromFl = fromPt && fromPt.floor ? String(fromPt.floor).trim().toUpperCase() : "";
      if (wantFromFl && wantFromFl !== "U0"){
        const firstFl = String(rawPts[0].floor || "U0").trim().toUpperCase();
        if (firstFl === "U0" && (!rawPts[0].code || !fromPt.code || rawPts[0].code === fromPt.code || (isFinite(rawPts[0].lat) && isFinite(fromPt.lat) && CP.haversineMeters(rawPts[0].lat, rawPts[0].lon, fromPt.lat, fromPt.lon) <= 10))){
          rawPts[0].floor = wantFromFl;
        }
      }
      const wantDestFl = finalTarget && finalTarget.floor ? String(finalTarget.floor).trim().toUpperCase() : "";
      if (wantDestFl && wantDestFl !== "U0"){
        const lastP3 = rawPts[rawPts.length - 1];
        const lastFl = String(lastP3.floor || "U0").trim().toUpperCase();
        if (lastFl === "U0" && (!lastP3.code || !finalTarget.code || lastP3.code === finalTarget.code || (isFinite(lastP3.lat) && isFinite(finalTarget.lat) && CP.haversineMeters(lastP3.lat, lastP3.lon, finalTarget.lat, finalTarget.lon) <= 10))){
          lastP3.floor = wantDestFl;
        }
      }
    }
    // Match 2D smooth outdoor footpath curves in 3D view too (inject active outdoorFootSegs between genuine outdoor stops!)
    let preOptStopMap = null;
    if (rawPts.length >= 2 && state.outdoorFootSegs && typeof footSegKey === "function" && typeof isOutdoorSegment === "function"){
      const activePkOut = typeof getActiveIndoorPack === "function" ? getActiveIndoorPack({ lat: rawPts[0].lat, lon: rawPts[0].lon }) : null;
      const expandedPts = [];
      const expandedMap = new Array(rawPts.length).fill(0);
      for (let i = 0; i < rawPts.length; i++){
        expandedPts.push(rawPts[i]);
        expandedMap[i] = expandedPts.length - 1;
        if (i < rawPts.length - 1){
          const a = rawPts[i], b = rawPts[i + 1];
          const foot = isOutdoorSegment(a, b, activePkOut) ? state.outdoorFootSegs[footSegKey(a, b)] : null;
          if (foot && foot.ok && Array.isArray(foot.coords) && foot.coords.length >= 3){
            const inner = foot.coords.slice(1, -1);
            const step = Math.max(1, Math.ceil(inner.length / 16));
            for (let k = 0; k < inner.length; k += step){
              const c = inner[k];
              if (Array.isArray(c) && isFinite(c[0]) && isFinite(c[1])){
                expandedPts.push({
                  code: a.code + "_f" + k, lat: c[1], lon: c[0],
                  floor: "U0", _role: "via", _lbl: "", _isCorridor: true, _isFillet: true, _isOutdoor: true
                });
              }
            }
          }
        }
      }
      if (expandedPts.length > rawPts.length){
        rawPts = expandedPts;
        preOptStopMap = expandedMap;
        if (isFinite(meta.hereIdx) && meta.hereIdx >= 0 && meta.hereIdx < expandedMap.length) meta = Object.assign({}, meta, { hereIdx: expandedMap[meta.hereIdx] });
        if (isFinite(meta.focusStartIdx) && meta.focusStartIdx >= 0 && meta.focusStartIdx < expandedMap.length) meta = Object.assign({}, meta, { focusStartIdx: expandedMap[meta.focusStartIdx] });
        if (isFinite(meta.focusEndIdx) && meta.focusEndIdx >= 0 && meta.focusEndIdx < expandedMap.length) meta = Object.assign({}, meta, { focusEndIdx: expandedMap[meta.focusEndIdx] });
      }
    }
    // Optimize same-floor indoor corridor sub-chains in 3D view too (bends smoothly across turns & matches 2D curves!)
    let idxMap = rawPts.map((_, i) => i);
    if (rawPts.length >= 2 && typeof optimizeIndoorCorridorCoords === "function"){
      rawPts.forEach((p, i) => { p._origIdx = i; });
      const optPts = [];
      const newMap = new Array(rawPts.length).fill(0);
      let segStart = 0;
      const flushSeg = (endIdx) => {
        const sub = rawPts.slice(segStart, endIdx + 1);
        const startOptIdx = optPts.length ? (optPts.length - 1) : 0;
        if (sub.length < 2 || sub.some(p => !isFinite(p.lat) || !isFinite(p.lon) || p._isOutdoor)){
          for (let k = (optPts.length ? 1 : 0); k < sub.length; k++){
            optPts.push(sub[k]);
            newMap[sub[k]._origIdx] = optPts.length - 1;
          }
          if (!optPts.length && sub.length) newMap[sub[0]._origIdx] = 0;
          else newMap[sub[0]._origIdx] = startOptIdx;
          return;
        }
        const firstP = sub[0], lastP = sub[sub.length - 1];
        const activePack3d = typeof getActiveIndoorPack === "function" ? getActiveIndoorPack({ lat: firstP.lat, lon: firstP.lon }) : null;
        const isPersonalSeg3d = Boolean(activePack3d && (activePack3d.sector === "personal_arrival" || isLandmarkOnlyPack(activePack3d)));
        const floorGeom3d = typeof getFloorPlanNavGeometry === "function" ? getFloorPlanNavGeometry(activePack3d, firstP.floor) : null;
        const rawC = sub.map(p => [p.lon, p.lat]);
        const cleanC = isPersonalSeg3d ? rawC : optimizeIndoorCorridorCoords(rawC, floorGeom3d);
        let segSpanM = 0;
        for (let ci = 1; ci < cleanC.length; ci++){
          segSpanM += CP.haversineMeters(cleanC[ci - 1][1], cleanC[ci - 1][0], cleanC[ci][1], cleanC[ci][0]);
        }
        const filletR = Math.max(2.6, Math.min(6.0, segSpanM * 0.045));
        const smoothDetailed = (!isPersonalSeg3d && cleanC.length >= 3 && typeof filletPolylineCorners === "function")
          ? filletPolylineCorners(cleanC, filletR, { detailed: true, floorGeom: floorGeom3d })
          : cleanC.map(c => ({ coord: c, isFillet: false, isCornerMid: false }));
        if (!optPts.length){
          optPts.push(firstP);
          newMap[firstP._origIdx] = 0;
        } else {
          newMap[firstP._origIdx] = optPts.length - 1;
        }
        // Place each original stop where the smoothed path passes closest to it, so a step starts and ends at the right point
        const placed = placeStopsOnPath(sub.slice(1, -1), smoothDetailed.map(it => it.coord));
        let nextStop = 0;
        for (let k = 0; k < smoothDetailed.length - 1; k++){
          const item = smoothDetailed[k];
          if (k > 0){
            optPts.push({
              code: firstP.code + "_c" + k, lat: item.coord[1], lon: item.coord[0],
              floor: firstP.floor, _role: "via", _lbl: "", _isCorridor: true, _isFillet: Boolean(item.isFillet)
            });
          }
          for (; nextStop < placed.length && placed[nextStop].seg === k; nextStop++){
            const at = placed[nextStop];
            const near = optPts[optPts.length - 1];
            if (CP.haversineMeters(near.lat, near.lon, at.lat, at.lon) > 2){
              optPts.push({
                code: firstP.code + "_s" + nextStop, lat: at.lat, lon: at.lon,
                floor: firstP.floor, _role: "via", _lbl: "", _isCorridor: true, _isFillet: Boolean(item.isFillet)
              });
            }
            newMap[sub[nextStop + 1]._origIdx] = optPts.length - 1;
          }
        }
        optPts.push(lastP);
        const endOptIdx = optPts.length - 1;
        newMap[lastP._origIdx] = endOptIdx;
      };
      for (let i = 1; i < rawPts.length; i++){
        const prev = rawPts[i - 1], cur = rawPts[i];
        const sameFl = String(prev.floor || "U0").toUpperCase() === String(cur.floor || "U0").toUpperCase();
        const prevBoundary = prev._role === "connector";
        const curBoundary = cur._role === "connector" || cur._role === "target" || (!cur._isCorridor && Boolean(cur._lbl) && cur._lbl !== "YOU");
        if (!sameFl){
          flushSeg(i - 1);
          segStart = i;
          optPts.push(cur);
          newMap[cur._origIdx] = optPts.length - 1;
        } else if (curBoundary){
          flushSeg(i);
          segStart = i;
        } else if (prevBoundary && segStart < i - 1){
          flushSeg(i - 1);
          segStart = i - 1;
        }
      }
      if (segStart < rawPts.length - 1) flushSeg(rawPts.length - 1);
      if (optPts.length >= 2){
        rawPts = optPts;
        idxMap = newMap;
      }
    }
    // Compute geographic center & horizontal scale (adapted cleanly for compact shortlink personal arrival paths!)
    const activePack3dPre = (rawPts.length && typeof getActiveIndoorPack === "function")
      ? getActiveIndoorPack({ lat: rawPts[0].lat, lon: rawPts[0].lon })
      : null;
    const isPersonal3d = Boolean(activePack3dPre && (activePack3dPre.sector === "personal_arrival" || isLandmarkOnlyPack(activePack3dPre)));
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    const extendBounds3d = (lat, lon) => {
      if (!isFinite(lat) || !isFinite(lon)) return;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    };
    rawPts.forEach(p => extendBounds3d(p.lat, p.lon));
    if (isPersonal3d && Array.isArray(activePack3dPre.spots) && rawPts.length){
      const ref0 = rawPts[0];
      activePack3dPre.spots.forEach(sp => {
        if (!sp || !isFinite(Number(sp.lat)) || !isFinite(Number(sp.lon))) return;
        const sLat = Number(sp.lat), sLon = Number(sp.lon);
        if (CP.haversineMeters(ref0.lat, ref0.lon, sLat, sLon) <= 120){
          extendBounds3d(sLat, sLon);
        }
      });
    }
    const cLat = (minLat + maxLat) * 0.5;
    const cLon = (minLon + maxLon) * 0.5;
    const mLat = CP.mPerDegLat(cLat);
    const mLon = CP.mPerDegLon(cLat);
    let maxHorizR = isPersonal3d ? 7.5 : 14;
    if (isPersonal3d && Array.isArray(activePack3dPre.spots) && rawPts.length){
      const ref0 = rawPts[0];
      activePack3dPre.spots.forEach(sp => {
        if (!sp || !isFinite(Number(sp.lat)) || !isFinite(Number(sp.lon))) return;
        const sLat = Number(sp.lat), sLon = Number(sp.lon);
        if (CP.haversineMeters(ref0.lat, ref0.lon, sLat, sLon) <= 120){
          const sr = Math.hypot(CP.wrapDeltaLon(sLon - cLon) * mLon, (sLat - cLat) * mLat);
          if (sr > maxHorizR) maxHorizR = sr;
        }
      });
    }
    const pts = rawPts.map(p => {
      const mx = CP.wrapDeltaLon(p.lon - cLon) * mLon;
      const mz = (p.lat - cLat) * mLat;
      const r = Math.hypot(mx, mz);
      if (r > maxHorizR) maxHorizR = r;
      const flNum = parseFloorNumeric(p.floor);
      return {
        code: p.code, role: p._role, label: p._lbl,
        edgeType: p.edgeType || "", edgeKind: p.edgeKind || "", edgeEnv: p.edgeEnv || "", category: p.category || "",
        isCorridor: Boolean(p._isCorridor), isFillet: Boolean(p._isFillet),
        floor: p.floor || "U0", flNum,
        mx, mz, isNext: Boolean(nextTarget && p.code === nextTarget.code)
      };
    });
    const hScale = (isPersonal3d ? 0.78 : 0.80) / maxHorizR;
    // Collect unique floor levels to render clean translucent architectural slabs
    const flSet = new Set();
    pts.forEach(p => flSet.add(p.flNum));
    let flList = Array.from(flSet).sort((a, b) => a - b);
    // Include intermediate floors only if they actually exist in the active venue pack (never invent phantom floors like Fl 2 in a B1/G/1/3 hospital!)
    if (flList.length >= 2){
      const lo = flList[0], hi = flList[flList.length - 1];
      if (hi - lo <= 4 && Number.isInteger(lo) && Number.isInteger(hi)){
        const packRealFlNums = (activePack3dPre && Array.isArray(activePack3dPre.indoorFloors) && activePack3dPre.indoorFloors.length > 1)
          ? new Set(activePack3dPre.indoorFloors.map(f => parseFloorNumeric(f && f.floor)))
          : null;
        const filled = [];
        for (let f = lo; f <= hi; f++){
          if (flSet.has(f) || !packRealFlNums || packRealFlNums.has(f)) filled.push(f);
        }
        if (filled.length >= 2) flList = filled;
      }
    }
    const maxStackH = flList.length > 1
      ? (flList.length === 2 ? 0.56 : Math.min(1.22, 0.44 * (flList.length - 1)))
      : 0;
    const flYMap = new Map();
    if (flList.length === 1){
      flYMap.set(flList[0], 0);
    } else {
      // Even architectural spacing by floor slot so skipped floor numbers (e.g. G, 1, 3) still breathe evenly
      const nSpan = Math.max(1, flList.length - 1);
      flList.forEach((f, fi) => { flYMap.set(f, (fi / nSpan) * maxStackH); });
    }
    const yMid = maxStackH * 0.5;
    pts.forEach(p => {
      p.wx = p.mx * hScale;
      p.wz = p.mz * hScale;
      p.wy = flYMap.has(p.flNum) ? flYMap.get(p.flNum) : 0;
    });
    // Hard 3D Geometry Invariant: NEVER draw a diagonal flying line through intermediate floors!
    // Whenever two consecutive stops change floors AND move horizontally (> 0.08 scene units),
    // split into a vertical shaft segment at the connector's (wx, wz) + a flat horizontal walk on the destination floor.
    let vMap = pts.map((_, i) => i);
    const orthoPts = [];
    for (let i = 0; i < pts.length; i++){
      if (i > 0){
        const a = pts[i - 1], b = pts[i];
        const isVertJump = Math.abs(b.wy - a.wy) > 0.04;
        const hJump = Math.hypot(b.wx - a.wx, b.wz - a.wz);
        if (isVertJump && hJump >= 0.08){
          const anchorAtA = (a.role === "connector" || (!isPersonal3d && b.role !== "connector"));
          const elbow = anchorAtA
            ? Object.assign({}, a, { code: (a.code || "v") + "_vtop", floor: b.floor, flNum: b.flNum, wy: b.wy, isCorridor: true, isFillet: false, isNext: false, label: "" })
            : Object.assign({}, b, { code: (b.code || "v") + "_vbot", floor: a.floor, flNum: a.flNum, wy: a.wy, isCorridor: true, isFillet: false, isNext: false, label: "" });
          orthoPts.push(elbow);
        }
      }
      vMap[i] = orthoPts.length;
      orthoPts.push(pts[i]);
    }
    const finalPts = orthoPts.length > pts.length ? orthoPts : pts;
    const mapStopIdx = i => {
      const baseI = (Array.isArray(idxMap) && i >= 0 && i < idxMap.length) ? Math.max(0, Math.min(pts.length - 1, idxMap[i])) : Math.max(0, Math.min(pts.length - 1, i || 0));
      const mapped = (vMap && baseI < vMap.length) ? vMap[baseI] : baseI;
      return Math.max(0, Math.min(finalPts.length - 1, mapped));
    };
    const hereIdx = mapStopIdx(meta.hereIdx || 0);
    const focusStartIdx = isFinite(meta.focusStartIdx) ? mapStopIdx(meta.focusStartIdx) : hereIdx;
    const focusEndIdx = Math.max(focusStartIdx, isFinite(meta.focusEndIdx) ? mapStopIdx(meta.focusEndIdx) : Math.min(finalPts.length - 1, hereIdx + 1));
    const orig = finalPts[hereIdx];
    const dest = finalPts[finalPts.length - 1];
    const focusStart = finalPts[focusStartIdx];
    const focusEnd = finalPts[focusEndIdx] || dest;
    // Aim initial 3D camera directly along the user's forward walking POV (never an arbitrary sideways angle!)
    let focusLook = focusEnd;
    if (Math.hypot(focusLook.wx - focusStart.wx, focusLook.wz - focusStart.wz) < 0.08){
      for (let k = focusEndIdx + 1; k < finalPts.length; k++){
        if (Math.hypot(finalPts[k].wx - focusStart.wx, finalPts[k].wz - focusStart.wz) >= 0.08){
          focusLook = finalPts[k];
          break;
        }
      }
    }
    if (Math.hypot(focusLook.wx - focusStart.wx, focusLook.wz - focusStart.wz) < 0.05){
      for (let k = focusStartIdx + 1; k <= Math.min(finalPts.length - 1, focusEndIdx); k++){
        if (Math.hypot(finalPts[k].wx - focusStart.wx, finalPts[k].wz - focusStart.wz) > 0.03){
          focusLook = finalPts[k];
          break;
        }
      }
    }
    // If standing on a final vertical lift/stair step with zero forward horizontal span, preserve incoming approach direction
    let fallbackApproachBrg = null;
    if (Math.hypot(focusLook.wx - focusStart.wx, focusLook.wz - focusStart.wz) < 0.03 && focusStartIdx > 0){
      for (let k = focusStartIdx - 1; k >= 0; k--){
        const adx = focusStart.wx - finalPts[k].wx, adz = focusStart.wz - finalPts[k].wz;
        if (Math.hypot(adx, adz) >= 0.05){
          fallbackApproachBrg = Math.atan2(adx, adz);
          break;
        }
      }
    }
    const dx = dest.wx - orig.wx, dz = dest.wz - orig.wz;
    const routeBrg = (Math.hypot(dx, dz) > 0.04) ? Math.atan2(dx, dz) : ((nav && isFinite(nav.bearing)) ? (nav.bearing * Math.PI / 180) : 0);
    const nextBrg = (Math.hypot(focusLook.wx - focusStart.wx, focusLook.wz - focusStart.wz) > 0.03)
      ? Math.atan2(focusLook.wx - focusStart.wx, focusLook.wz - focusStart.wz)
      : (fallbackApproachBrg !== null ? fallbackApproachBrg : routeBrg);
    // Always lock 3D camera yaw down the mapped corridor (never let indoor steel/lift magnetometer drift spin the 3D view!)
    const autoYaw = nextBrg;

    // Project real floorplan building footprint (shells) & walkable corridors onto each 3D slab!
    // Uses exact Sutherland-Hodgman 2D square clipping so mega-mall building shells (>400 m wide) crop cleanly onto local slabs.
    const floorPlans = new Map();
    const activePack3dAll = (typeof getActiveIndoorPack === "function") ? getActiveIndoorPack({ lat: cLat, lon: cLon }) : null;
    if (activePack3dAll && typeof getFloorPlanNavGeometry === "function"){
      const slabClipR = 1.04;
      const clipEdge = (ptsIn, isInside, intersect) => {
        if (!ptsIn.length) return [];
        const out = [];
        let prev = ptsIn[ptsIn.length - 1], prevIn = isInside(prev);
        for (let i = 0; i < ptsIn.length; i++){
          const cur = ptsIn[i], curIn = isInside(cur);
          if (curIn){
            if (!prevIn) out.push(intersect(prev, cur));
            out.push(cur);
          } else if (prevIn){
            out.push(intersect(prev, cur));
          }
          prev = cur; prevIn = curIn;
        }
        return out;
      };
      const projectPoly3d = (poly) => {
        if (!Array.isArray(poly) || poly.length < 4) return null;
        let minWx = Infinity, maxWx = -Infinity, minWz = Infinity, maxWz = -Infinity;
        const raw = [];
        const step = poly.length > 64 ? Math.ceil(poly.length / 48) : 1;
        for (let i = 0; i < poly.length; i += step){
          const pt = poly[i];
          const wx = CP.wrapDeltaLon(pt[0] - cLon) * mLon * hScale;
          const wz = (pt[1] - cLat) * mLat * hScale;
          if (wx < minWx) minWx = wx;
          if (wx > maxWx) maxWx = wx;
          if (wz < minWz) minWz = wz;
          if (wz > maxWz) maxWz = wz;
          raw.push([wx, wz]);
        }
        const overlapsSlab = !(maxWx < -slabClipR || minWx > slabClipR || maxWz < -slabClipR || minWz > slabClipR);
        if (!overlapsSlab || raw.length < 3) return null;
        let clipped = raw;
        clipped = clipEdge(clipped, p => p[0] >= -slabClipR, (a, b) => { const t = (-slabClipR - a[0]) / ((b[0] - a[0]) || 1e-9); return [-slabClipR, a[1] + (b[1] - a[1]) * t]; });
        clipped = clipEdge(clipped, p => p[0] <=  slabClipR, (a, b) => { const t = ( slabClipR - a[0]) / ((b[0] - a[0]) || 1e-9); return [ slabClipR, a[1] + (b[1] - a[1]) * t]; });
        clipped = clipEdge(clipped, p => p[1] >= -slabClipR, (a, b) => { const t = (-slabClipR - a[1]) / ((b[1] - a[1]) || 1e-9); return [a[0] + (b[0] - a[0]) * t, -slabClipR]; });
        clipped = clipEdge(clipped, p => p[1] <=  slabClipR, (a, b) => { const t = ( slabClipR - a[1]) / ((b[1] - a[1]) || 1e-9); return [a[0] + (b[0] - a[0]) * t,  slabClipR]; });
        return clipped.length >= 3 ? clipped : null;
      };
      for (let fi = 0; fi < flList.length; fi++){
        const flVal = flList[fi];
        const flCode = flVal === 0 ? "U0" : (flVal > 0 ? ("U" + flVal) : ("D" + Math.abs(flVal)));
        const fg = getFloorPlanNavGeometry(activePack3dAll, flCode);
        if (!fg) continue;
        const shells3d = [], corrs3d = [];
        for (let i = 0; i < Math.min(4, (fg.shells || []).length); i++){
          const pr = projectPoly3d(fg.shells[i].poly);
          if (pr) shells3d.push(pr);
        }
        for (let i = 0; i < (fg.corridors || []).length && corrs3d.length < 36; i++){
          const pr = projectPoly3d(fg.corridors[i].poly);
          if (pr) corrs3d.push(pr);
        }
        if (shells3d.length || corrs3d.length) floorPlans.set(flVal, { shells: shells3d, corridors: corrs3d });
      }
    }

    // Collect top nearby shop/landmark labels per floor so the 3D Multi-Floor Glass Stack shows real spatial context!
    const floorLandmarks = new Map();
    if (activePack3dAll){
      const routeNamesLow = new Set();
      finalPts.forEach(p => {
        const nl = String(p.label || "").toLowerCase().trim();
        if (nl && nl !== "you") routeNamesLow.add(nl);
      });
      if (meta.focusTargetLabel) routeNamesLow.add(String(meta.focusTargetLabel).toLowerCase().trim());
      for (let fi = 0; fi < flList.length; fi++){
        const flVal = flList[fi];
        const flCode = flVal === 0 ? "U0" : (flVal > 0 ? ("U" + flVal) : ("D" + Math.abs(flVal)));
        const flRoutePts = finalPts.filter(p => Math.abs(p.flNum - flVal) < 0.01);
        const rawCands = [];
        const seenNm = new Set();
        const tryPushLm = (name, lat, lon, cat) => {
          const cleanRaw = cleanLandmarkName({ note: name }, "");
          const cleanNm = cleanRaw.length > 32 ? (cleanRaw.slice(0, 31) + "…") : cleanRaw;
          const low = cleanNm.toLowerCase().trim();
          if (!cleanNm || cleanNm.length < 2 || routeNamesLow.has(low) || seenNm.has(low)) return;
          if (/shell|corridor|stairs|lift|escalator|parking|staff|dock|waypoint/i.test(cat || "")) return;
          const wx = CP.wrapDeltaLon(lon - cLon) * mLon * hScale;
          const wz = (lat - cLat) * mLat * hScale;
          if (Math.abs(wx) > 0.94 || Math.abs(wz) > 0.94) return;
          let minD = 9;
          for (let ri = 0; ri < flRoutePts.length; ri++){
            const d = Math.hypot(wx - flRoutePts[ri].wx, wz - flRoutePts[ri].wz);
            if (d < minD) minD = d;
          }
          seenNm.add(low);
          const isAnchor = /anchor|cinema|dining|department/i.test(cat || "");
          rawCands.push({ name: cleanNm, wx, wz, score: minD - (isAnchor ? 0.08 : 0) });
        };
        if (Array.isArray(activePack3dAll.indoorFloors)){
          const flObj3d = activePack3dAll.indoorFloors.find(f => f && String(f.floor || "").toUpperCase() === flCode);
          if (flObj3d && Array.isArray(flObj3d.rooms)){
            for (const rm of flObj3d.rooms){
              if (!rm || !rm.name) continue;
              const rp = typeof resolveRoomIndoorStep === "function" ? resolveRoomIndoorStep(rm, flObj3d) : null;
              if (rp && isFinite(rp.lat) && isFinite(rp.lon)) tryPushLm(rm.name, rp.lat, rp.lon, rm.category);
            }
          }
        }
        if (rawCands.length < 6 && Array.isArray(activePack3dAll.spots)){
          for (const sp of activePack3dAll.spots){
            if (!sp || !sp.label || String(sp.floor || "U0").toUpperCase() !== flCode) continue;
            if (isFinite(sp.lat) && isFinite(sp.lon)) tryPushLm(sp.label, sp.lat, sp.lon, sp.category);
          }
        }
        if (rawCands.length){
          rawCands.sort((a, b) => a.score - b.score);
          floorLandmarks.set(flVal, rawCands.slice(0, 12));
        }
      }
    }

    // Shortlink Personal Arrival 3D Enrichment:
    // - Sequential waypoint numbering along the host's arrival path
    // - Separate cobalt-blue 3D 'P' Recommended Parking beacon (never wired into walking ribbon!)
    // - Independent map-only landmarks (teal) & compact frosted upper-floor terrace bounds
    let totalPathMeters = 0;
    let wayCounter = 0;
    const userViaCodeSet = new Set(Array.isArray(state.dirViaStops) ? state.dirViaStops.map(v => v && String(v.code || "").toUpperCase()).filter(Boolean) : []);
    for (let pi = 0; pi < finalPts.length; pi++){
      const p = finalPts[pi];
      if (pi > 0){
        const prev = finalPts[pi - 1];
        totalPathMeters += Math.hypot(p.mx - prev.mx, p.mz - prev.mz);
      }
      if (pi > 0 && pi < finalPts.length - 1 && p.code && userViaCodeSet.has(String(p.code).toUpperCase())){
        p.isUserVia = true;
      }
      if (isPersonal3d && pi > 0 && pi < finalPts.length - 1 && !p.isCorridor && p.label && p.label !== "YOU"){
        p.wayIdx = ++wayCounter;
      }
    }
    const firstLegLen = Math.hypot((focusEnd.wx || 0) - (focusStart.wx || 0), (focusEnd.wz || 0) - (focusStart.wz || 0));
    let parkSpot3d = null;
    const indepSpots3d = [];
    const upperSlabBounds = new Map();
    if (isPersonal3d && activePack3dAll){
      const rp3 = (typeof resolveAreaRecommendedParking === "function") ? resolveAreaRecommendedParking(activePack3dAll) : activePack3dAll.recommendedParking;
      if (rp3 && isFinite(Number(rp3.lat)) && isFinite(Number(rp3.lon))){
        const pLat = Number(rp3.lat), pLon = Number(rp3.lon);
        const pWx = CP.wrapDeltaLon(pLon - cLon) * mLon * hScale;
        const pWz = (pLat - cLat) * mLat * hScale;
        if (Math.abs(pWx) <= 1.02 && Math.abs(pWz) <= 1.02){
          const dTgtM = Math.round(Math.hypot((pLon - cLon) * mLon - dest.mx, (pLat - cLat) * mLat - dest.mz));
          parkSpot3d = {
            label: String(rp3.label || "Recommended Parking").trim().slice(0, 32),
            wx: pWx,
            wz: pWz,
            wy: flYMap.has(0) ? flYMap.get(0) : (flYMap.get(flList[0]) || 0),
            distToTargetM: dTgtM
          };
        }
      }
      const routeCodeSet3d = new Set(finalPts.map(p => String(p.code || "").split(":")[0].toUpperCase()).filter(Boolean));
      const routeNameSet3d = new Set(finalPts.map(p => String(p.label || "").toLowerCase().trim()).filter(Boolean));
      if (Array.isArray(activePack3dAll.spots)){
        for (const sp of activePack3dAll.spots){
          if (!sp || !sp.label || !isFinite(Number(sp.lat)) || !isFinite(Number(sp.lon))) continue;
          if (sp.recommendedParking || sp.role === "recommended_parking" || sp.id === "recommended-parking" || sp.id === "target-main" || sp.role === "target_main") continue;
          const spCore = String(sp.code || "").split(":")[0].toUpperCase();
          const spNmLow = String(sp.label || "").toLowerCase().trim();
          if ((spCore && routeCodeSet3d.has(spCore)) || routeNameSet3d.has(spNmLow)) continue;
          const sWx = CP.wrapDeltaLon(Number(sp.lon) - cLon) * mLon * hScale;
          const sWz = (Number(sp.lat) - cLat) * mLat * hScale;
          if (Math.abs(sWx) > 0.98 || Math.abs(sWz) > 0.98) continue;
          const sFlNum = parseFloorNumeric(sp.floor || "U0");
          const sWy = flYMap.has(sFlNum) ? flYMap.get(sFlNum) : (flYMap.get(flList[0]) || 0);
          indepSpots3d.push({
            label: String(sp.label).trim().slice(0, 32),
            wx: sWx,
            wz: sWz,
            wy: sWy,
            flNum: sFlNum,
            isMapOnly: sp.inRoute === false
          });
        }
      }
      if (flList.length > 1){
        const baseF = flList[0];
        for (const flV of flList){
          if (flV === baseF) continue;
          const ptsOnFl = finalPts.filter(p => Math.abs(p.flNum - flV) < 0.01);
          if (!ptsOnFl.length) continue;
          let uMinX = Infinity, uMaxX = -Infinity, uMinZ = Infinity, uMaxZ = -Infinity;
          ptsOnFl.forEach(p => {
            if (p.wx < uMinX) uMinX = p.wx; if (p.wx > uMaxX) uMaxX = p.wx;
            if (p.wz < uMinZ) uMinZ = p.wz; if (p.wz > uMaxZ) uMaxZ = p.wz;
          });
          const padU = 0.36;
          upperSlabBounds.set(flV, {
            minX: Math.max(-1.02, uMinX - padU),
            maxX: Math.min(1.02, uMaxX + padU),
            minZ: Math.max(-1.02, uMinZ - padU),
            maxZ: Math.min(1.02, uMaxZ + padU)
          });
        }
      }
    }

    const flSpanBadge = $("wf-3d-flr-lbl");
    if (flSpanBadge){
      const firstStOut = Boolean(state.wfSteps && state.wfSteps[0] && (state.wfSteps[0].isOutdoor || state.wfSteps[0].kind === "outdoor"));
      const lastStOut = Boolean(state.wfSteps && state.wfSteps.length && (state.wfSteps[state.wfSteps.length - 1].isOutdoor || state.wfSteps[state.wfSteps.length - 1].kind === "outdoor"));
      const anyMidOut = Boolean(state.wfSteps && state.wfSteps.some(st => st && (st.isOutdoor || st.kind === "outdoor")));
      if (firstStOut && !lastStOut){
        if (orig.flNum !== 0){
          flSpanBadge.textContent = (shortFloorPill(orig.floor) || "Fl G") + " → Outdoors → " + (shortFloorPill(dest.floor) || "Fl G");
        } else {
          flSpanBadge.textContent = "Outdoors → " + (shortFloorPill(dest.floor) || "Fl G");
        }
      } else if (!firstStOut && lastStOut){
        if (dest.flNum !== 0){
          flSpanBadge.textContent = (shortFloorPill(orig.floor) || "Fl G") + " → Outdoors → " + (shortFloorPill(dest.floor) || "Fl G");
        } else {
          flSpanBadge.textContent = (shortFloorPill(orig.floor) || "Fl G") + " → Outdoors";
        }
      } else if (anyMidOut){
        flSpanBadge.textContent = (shortFloorPill(orig.floor) || "Fl G") + " → Outdoors → " + (shortFloorPill(dest.floor) || "Fl G");
      } else if (orig.flNum === dest.flNum){
        if (flList.length > 1){
          const midFlVal = flList.find(v => v !== orig.flNum);
          const midFlCode = midFlVal === 0 ? "U0" : (midFlVal > 0 ? ("U" + midFlVal) : ("D" + Math.abs(midFlVal)));
          flSpanBadge.textContent = (shortFloorPill(orig.floor) || "Fl G") + " (via " + (shortFloorPill(midFlCode) || midFlCode) + ")";
        } else {
          flSpanBadge.textContent = "Same Floor · " + (shortFloorPill(orig.floor) || "Fl G");
        }
      } else {
        const dFl = dest.flNum - orig.flNum;
        flSpanBadge.textContent = shortFloorPill(orig.floor) + " → " + shortFloorPill(dest.floor) + " (" + (dFl > 0 ? ("+" + dFl) : dFl) + " Fl)";
      }
    }
    const autoPitch = isPersonal3d ? (flList.length > 1 ? 0.42 : 0.48) : (flList.length > 1 ? 0.37 : 0.52);
    const isFreshScene = !wf3d.scene;
    wf3d.autoYaw = autoYaw;
    if (!wf3d.userOrbited){
      if (wf3d.mode === "fps"){
        const liveYaw0 = nextBrg;
        const fpsPitch0 = flList.length > 1 ? 0.34 : 0.38;
        wf3d.targetYaw = liveYaw0;
        wf3d.targetPitch = fpsPitch0;
        if (isFreshScene){ wf3d.yaw = liveYaw0; wf3d.pitch = fpsPitch0; }
      } else {
        wf3d.targetYaw = autoYaw;
        wf3d.targetPitch = autoPitch;
        if (isFreshScene){ wf3d.yaw = autoYaw; wf3d.pitch = autoPitch; }
      }
    }
    const postOptIdxMap = Array.isArray(idxMap) ? idxMap.map(i => (vMap && i >= 0 && i < vMap.length) ? vMap[i] : i) : vMap;
    // Compose outdoor footpath expansion map so wf3d.scene.idxMap ALWAYS maps original state.wfStops indices -> finalPts!
    const composedIdxMap = Array.isArray(preOptStopMap)
      ? preOptStopMap.map(i => (Array.isArray(postOptIdxMap) && i >= 0 && i < postOptIdxMap.length) ? postOptIdxMap[i] : i)
      : postOptIdxMap;
    const fStartPt0 = finalPts[focusStartIdx] || orig;
    const fEndPt0 = finalPts[focusEndIdx] || dest;
    wf3d.scene = {
      pts: finalPts, flList, flYMap, yMid, maxStackH, idxMap: composedIdxMap, floorPlans, floorLandmarks,
      origFl: orig.flNum, destFl: dest.flNum,
      focusFromFl: fStartPt0.flNum, focusToFl: fEndPt0.flNum,
      focusTargetLabel: meta.focusTargetLabel || (fEndPt0 && fEndPt0.label && fEndPt0.label !== "YOU" ? fEndPt0.label : ""),
      hereIdx, focusStartIdx, focusEndIdx,
      routeBrg, nextBrg,
      maxHorizR, hScale, totalPathMeters, firstLegLen,
      isPersonalArrival: isPersonal3d,
      parkSpot3d, indepSpots3d, upperSlabBounds,
      arrived: Boolean(meta.arrived || (nav && nav.arrived)),
      verticalAction: (nav && nav.verticalAction) || "same"
    };
  }

  function renderWf3dFrame(ts){
    const canvas = $("wf-3d-canvas");
    const sc = wf3d.scene;
    if (!canvas || !sc || wf3d.mode === "map2d" || isWfMapLibrePov() || !$("wayfind-modal") || !$("wayfind-modal").classList.contains("show")){
      stopWf3dLoop();
      return;
    }
    // Pause 3D render loop completely when tab/app is backgrounded (zero mobile battery drain!)
    if (typeof document !== "undefined" && document.hidden){
      wf3d.rafId = null;
      return;
    }
    const nowTs = ts || performance.now();
    // Adaptive 3D FPS: full 60 fps while dragging/pinching/zooming/flying; calm ~10–14 fps when sitting idle (-75% mobile battery & CPU!)
    const dYawCheck = (!wf3d.userOrbited && !wf3d.dragging) ? Math.abs(Math.atan2(Math.sin(wf3d.targetYaw - wf3d.yaw), Math.cos(wf3d.targetYaw - wf3d.yaw))) : 0;
    const dPitchCheck = (!wf3d.userOrbited && !wf3d.dragging) ? Math.abs(wf3d.targetPitch - wf3d.pitch) : 0;
    const dZoomCheck = Math.abs((wf3d.targetZoom || 1) - (wf3d.zoom || 1));
    const clampedChk = clampWf3dPan(wf3d.targetPanX, wf3d.targetPanZ, wf3d.zoom || 1);
    const dPanCheck = Math.hypot(clampedChk.x - (wf3d.panX || 0), clampedChk.z - (wf3d.panZ || 0));
    const isInteractive3d = Boolean(wf3d.dragging || wf3d.panning || dYawCheck > 0.004 || dPitchCheck > 0.004 || dZoomCheck > 0.004 || dPanCheck > 0.003 || !wf3d.lastDrawAt);
    const isMob3d = typeof window !== "undefined" && (window.innerWidth < 920 || (navigator.deviceMemory && navigator.deviceMemory <= 4) || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ""));
    const hasMultiFloor3d = Boolean(sc.flList && sc.flList.length > 1);
    const idleFrameMs = isMob3d ? (hasMultiFloor3d ? 72 : 105) : (hasMultiFloor3d ? 45 : 68);
    if (!isInteractive3d && (nowTs - wf3d.lastDrawAt) < idleFrameMs){
      const myGen = wf3d.loopGen;
      wf3d.rafId = requestAnimationFrame(t => { if (myGen === wf3d.loopGen) renderWf3dFrame(t); });
      return;
    }
    wf3d.lastDrawAt = nowTs;

    // P1-5: Reuse cached HUD bounds from syncWfHudLayout() instead of forcing 3x getBoundingClientRect() layout thrashing every frame!
    const cachedRects = wf3d.hudRects;
    const W = Math.max(260, (cachedRects && cachedRects.w) || Math.round(canvas.clientWidth || window.innerWidth || 380));
    const H = Math.max(180, (cachedRects && cachedRects.h) || Math.round(canvas.clientHeight || window.innerHeight || 224));
    const lowMem3d = (function(){ try { return localStorage.getItem("indoorstep_low_mem") === "1"; } catch (_) { return false; } })();
    const maxDpr3d = lowMem3d ? 1.25 : (isMob3d ? 1.5 : 2);
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr3d);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)){
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const tSec = nowTs * 0.001;
    const isDark3d = document.documentElement.dataset.theme === "dark";
    const isFps = wf3d.mode === "fps";
    const hereIdx = Math.max(0, Math.min(sc.pts.length - 1, sc.hereIdx || 0));
    const focusStartIdx = Math.max(0, Math.min(sc.pts.length - 1, isFinite(sc.focusStartIdx) ? sc.focusStartIdx : hereIdx));
    const focusEndIdx = Math.max(focusStartIdx, Math.min(sc.pts.length - 1, isFinite(sc.focusEndIdx) ? sc.focusEndIdx : Math.min(sc.pts.length - 1, hereIdx + 1)));
    const orig = sc.pts[hereIdx];
    const fpsOrig = sc.pts[focusStartIdx] || orig;
    const fEndNode = sc.pts[focusEndIdx] || fpsOrig;
    const dest = sc.pts[sc.pts.length - 1];
    const focusFromFl = isFinite(sc.focusFromFl) ? sc.focusFromFl : (isFinite(fpsOrig.flNum) ? fpsOrig.flNum : sc.origFl);
    const focusToFl = isFinite(sc.focusToFl) ? sc.focusToFl : (isFinite(fEndNode.flNum) ? fEndNode.flNum : sc.destFl);
    const povIsVertStep = isFps && Math.abs(focusToFl - focusFromFl) > 0.01;
    // Full-Path 3D Context: ALWAYS render ALL route floors in both 3D Stack & offline Canvas POV so the entire journey stays visible!
    const renderFlList = sc.flList;

    // Smooth damped camera transitions between steps, zoom gestures & recenter (never fights manual user drag!)
    const hasLiveCompassNow = Boolean(state.hasCompass && typeof state.heading === "number" && Number.isFinite(state.heading) && (!state.compassAt || (Date.now() - state.compassAt) <= 8000));
    const liveFpsYaw = sc.nextBrg;
    if (isFps && !wf3d.userOrbited && !wf3d.dragging){
      wf3d.targetYaw = liveFpsYaw;
      wf3d.targetPitch = povIsVertStep ? 0.30 : 0.42;
    }
    if (!wf3d.userOrbited && !wf3d.dragging){
      const dYaw = Math.atan2(Math.sin(wf3d.targetYaw - wf3d.yaw), Math.cos(wf3d.targetYaw - wf3d.yaw));
      const dPitch = wf3d.targetPitch - wf3d.pitch;
      if (Math.abs(dYaw) > 0.002) wf3d.yaw += dYaw * 0.14;
      else wf3d.yaw = wf3d.targetYaw;
      if (Math.abs(dPitch) > 0.002) wf3d.pitch += dPitch * 0.14;
      else wf3d.pitch = wf3d.targetPitch;
    }
    const dZoom = (wf3d.targetZoom || 1) - (wf3d.zoom || 1);
    if (Math.abs(dZoom) > 0.002) wf3d.zoom = (wf3d.zoom || 1) + dZoom * 0.18;
    else wf3d.zoom = wf3d.targetZoom || 1;
    const zoomScale = Math.max(wf3d.minZoom || 0.78, Math.min(wf3d.maxZoom || 2.0, wf3d.zoom || 1));

    // Smooth damped pan with bounded clamping (supports gentle panning even at 1.0x zoom & in POV!)
    const clampedTargetPan = clampWf3dPan(wf3d.targetPanX, wf3d.targetPanZ, zoomScale);
    const clampedTargetPanY = clampWf3dPanY(wf3d.targetPanY);
    const dPanX = clampedTargetPan.x - (wf3d.panX || 0);
    const dPanY = clampedTargetPanY - (wf3d.panY || 0);
    const dPanZ = clampedTargetPan.z - (wf3d.panZ || 0);
    if (Math.abs(dPanX) > 0.001) wf3d.panX = (wf3d.panX || 0) + dPanX * 0.18;
    else wf3d.panX = clampedTargetPan.x;
    if (Math.abs(dPanY) > 0.001) wf3d.panY = (wf3d.panY || 0) + dPanY * 0.18;
    else wf3d.panY = clampedTargetPanY;
    if (Math.abs(dPanZ) > 0.001) wf3d.panZ = (wf3d.panZ || 0) + dPanZ * 0.18;
    else wf3d.panZ = clampedTargetPan.z;

    // Measure live clear visual band from cached syncWfHudLayout() bounds (zero forced sync reflow during 60fps animation!)
    const measuredTop = (cachedRects && cachedRects.top) || 0;
    const measuredBot = (cachedRects && cachedRects.bot) || 0;
    const sideLayout = Boolean(cachedRects && cachedRects.side);
    const topSafeY = sideLayout ? 54 : (measuredTop > 80 && measuredTop < H * 0.45) ? (measuredTop + 10) : (H < 620 ? 168 : 210);
    const botSafeY = sideLayout ? (H - 24) : (measuredBot > topSafeY + 100 && measuredBot < H) ? (measuredBot - 10) : Math.max(topSafeY + 80, H - (H < 620 ? 174 : 186));
    const midSafeY = (topSafeY + botSafeY) * 0.5;

    // Camera parameters: Google Maps Chase POV (behind YOU looking straight down corridor) vs 3D Overview (full multi-floor isometric)
    const isPersonalScene = Boolean(sc.isPersonalArrival);
    let yaw = wf3d.yaw;
    let pitch = wf3d.pitch;
    let camDist = isPersonalScene ? (sc.flList.length > 1 ? 3.38 : 3.22) : 3.85;
    let cxOff = wf3d.panX || 0, cyOff = sc.yMid + (wf3d.panY || 0), czOff = wf3d.panZ || 0;
    let horizonY = midSafeY + 10;
    let focal = Math.min(W, H) * (isPersonalScene ? 1.40 : 1.32) * zoomScale;

    if (isFps){
      pitch = Math.max(0.10, Math.min(1.08, wf3d.pitch));
      if (povIsVertStep){
        // Vertical transition step (Lift/Escalator/Stairs): center tightly on the active shaft between origin & landing floors!
        cxOff = fpsOrig.wx + (wf3d.panX || 0);
        cyOff = (fpsOrig.wy + fEndNode.wy) * 0.5 + (wf3d.panY || 0);
        czOff = fpsOrig.wz + (wf3d.panZ || 0);
        camDist = 2.05;
        horizonY = midSafeY;
        focal = Math.min(W, H) * 1.62 * zoomScale;
      } else {
        // Horizontal walking step: intimate Google Maps chase cam behind YOU focused straight down the active corridor!
        const stepMidX = (fpsOrig.wx + fEndNode.wx) * 0.5;
        const stepMidZ = (fpsOrig.wz + fEndNode.wz) * 0.5;
        const legSpan = Math.hypot(fEndNode.wx - fpsOrig.wx, fEndNode.wz - fpsOrig.wz);
        cxOff = (legSpan > 0.06 ? (fpsOrig.wx * 0.42 + stepMidX * 0.58) : (fpsOrig.wx + Math.sin(liveFpsYaw) * 0.32)) + (wf3d.panX || 0);
        cyOff = fpsOrig.wy + 0.04 + (wf3d.panY || 0);
        czOff = (legSpan > 0.06 ? (fpsOrig.wz * 0.42 + stepMidZ * 0.58) : (fpsOrig.wz + Math.cos(liveFpsYaw) * 0.32)) + (wf3d.panZ || 0);
        camDist = Math.max(1.52, Math.min(2.18, 1.38 + legSpan * 0.85));
        horizonY = midSafeY + 2;
        focal = Math.min(W, H) * 1.72 * zoomScale;
      }
    }

    // Keep Right-Rail Compass FAB needle synced smoothly to true North relative to current 3D view yaw (diff before mutating DOM!)
    const cfabNeedle = $("wf-cfab-needle");
    if (cfabNeedle){
      const targetCfabDeg = -yaw * 180 / Math.PI;
      const degKey = targetCfabDeg.toFixed(1);
      if (wf3d.lastCfabDeg !== degKey){
        wf3d.lastCfabDeg = degKey;
        setCfabNeedleRot(cfabNeedle, targetCfabDeg);
      }
    }

    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    function toCam(wx, wy, wz){
      const rx = wx - cxOff, ry = wy - cyOff, rz = wz - czOff;
      const vx = rx * cosY - rz * sinY;
      const vz = rx * sinY + rz * cosY;
      const py = ry * cosP + vz * sinP;
      const pz = vz * cosP - ry * sinP;
      return { vx, py, depth: camDist + pz };
    }

    const hasMultiSlabAxis = Boolean(!isFps && renderFlList.length > 1);
    const isRtl3d = typeof document !== "undefined" && document.documentElement && document.documentElement.dir === "rtl";
    const hSafeAxisMargin = hasMultiSlabAxis ? (W < 640 ? 78 : 96) : 18;
    const hSafeRailMargin = W < 640 ? 60 : 94;
    const hSafeL = isRtl3d ? hSafeRailMargin : hSafeAxisMargin;
    const hSafeR = isRtl3d ? hSafeAxisMargin : hSafeRailMargin;
    const screenCenterX = hasMultiSlabAxis ? ((hSafeL + (W - hSafeR)) * 0.5) : (W * 0.5);

    // Closed-form 3D Auto-Fit Vertical Framing (+ Horizontal Safe Clamp including full multi-floor slab bounds):
    // - In POV mode: bounds ONLY the active step's points [focusStartIdx..focusEndIdx] so the current leg fills the screen cleanly!
    // - In 3D Overview: bounds ALL route points + outer slab corners so stacked slabs sit cleanly inside [hSafeL .. W - hSafeR] with a dedicated left margin for G · YOU / Fl N · TARGET!
    if (!wf3d.userZoomed && !wf3d.userPanned && Array.isArray(sc.pts) && sc.pts.length >= 2){
      const fitStart = isFps ? focusStartIdx : 0;
      const fitEnd = isFps ? focusEndIdx : (sc.pts.length - 1);
      let minPyD = Infinity, maxPyD = -Infinity;
      let minVxD = Infinity, maxVxD = -Infinity;
      const includeFitPt = (wx, wy, wz) => {
        const c3 = toCam(wx, wy, wz);
        if (c3.depth < 0.30) return;
        const rPy = c3.py / c3.depth;
        const rVx = c3.vx / c3.depth;
        if (rPy < minPyD) minPyD = rPy;
        if (rPy > maxPyD) maxPyD = rPy;
        if (rVx < minVxD) minVxD = rVx;
        if (rVx > maxVxD) maxVxD = rVx;
      };
      for (let pi = fitStart; pi <= fitEnd; pi++){
        const p3 = sc.pts[pi];
        includeFitPt(p3.wx, p3.wy, p3.wz);
      }
      if (hasMultiSlabAxis){
        const fitSlabR = 1.06;
        const botFlY = sc.flYMap.get(renderFlList[0]) || 0;
        const topFlY = sc.flYMap.get(renderFlList[renderFlList.length - 1]) || 0;
        for (const fy of [botFlY, topFlY]){
          includeFitPt(-fitSlabR, fy, -fitSlabR);
          includeFitPt(fitSlabR, fy, -fitSlabR);
          includeFitPt(fitSlabR, fy, fitSlabR);
          includeFitPt(-fitSlabR, fy, fitSlabR);
        }
      }
      if (isFinite(minPyD) && isFinite(maxPyD)){
        const bandTop = topSafeY + (isFps ? 26 : 34);
        const bandBot = botSafeY - (isFps ? 26 : 26);
        const bandH = Math.max(100, bandBot - bandTop);
        const spanPy = Math.max(0.001, maxPyD - minPyD);
        const baseFocal = focal;
        if (spanPy * focal > bandH * 0.86){
          focal = Math.max(baseFocal * 0.44, (bandH * 0.84) / spanPy);
        }
        // Horizontal safe clamp keeping slabs cleanly clear of both the left floor-axis labels and right control rail
        const availHalfW = hasMultiSlabAxis
          ? Math.max(85, ((W - hSafeR) - hSafeL) * 0.5 - 4)
          : Math.max(85, Math.min(W * 0.5 - 22, W - hSafeR - W * 0.5 - 12));
        const maxAbsVx = Math.max(Math.abs(minVxD), Math.abs(maxVxD));
        if (isFinite(maxAbsVx) && maxAbsVx > 0.001 && maxAbsVx * focal > availHalfW){
          focal = Math.max(baseFocal * 0.34, (availHalfW * 0.96) / maxAbsVx);
        }
        const topPtY = horizonY - maxPyD * focal;
        const botPtY = horizonY - minPyD * focal;
        if (topPtY < bandTop || botPtY > bandBot || isFps){
          const targetCenterY = (bandTop + bandBot) * 0.5;
          horizonY = targetCenterY + ((maxPyD + minPyD) * 0.5) * focal;
        }
      }
    }
    function camToScreen(c){
      const s = focal / c.depth;
      return { sx: screenCenterX + c.vx * s, sy: horizonY - c.py * s, depth: c.depth, s };
    }
    function proj(wx, wy, wz){
      const c = toCam(wx, wy, wz);
      if (c.depth < 0.20) return null;
      return camToScreen(c);
    }
    function projClipPoly(pts3d){
      const near = 0.22;
      const camPts = pts3d.map(p => toCam(p[0], p[1], p[2]));
      const out = [];
      for (let i = 0; i < camPts.length; i++){
        const a = camPts[i], b = camPts[(i + 1) % camPts.length];
        const aIn = a.depth >= near, bIn = b.depth >= near;
        if (aIn) out.push(a);
        if (aIn !== bIn){
          const f = (near - a.depth) / (b.depth - a.depth);
          out.push({ vx: a.vx + (b.vx - a.vx) * f, py: a.py + (b.py - a.py) * f, depth: near });
        }
      }
      return out.length >= 3 ? out.map(camToScreen) : null;
    }

    // Soft architectural studio radial vignette backdrop for compact shortlink personal arrival dioramas
    if (isPersonalScene && !isFps){
      const bgGrad = ctx.createRadialGradient(W * 0.5, midSafeY, Math.min(W, H) * 0.08, W * 0.5, midSafeY, Math.max(W, H) * 0.72);
      if (isDark3d){
        bgGrad.addColorStop(0.0, "rgba(30,45,78,0.42)");
        bgGrad.addColorStop(0.55, "rgba(15,23,42,0.18)");
        bgGrad.addColorStop(1.0, "rgba(5,10,20,0.45)");
      } else {
        bgGrad.addColorStop(0.0, "rgba(255,255,255,0.68)");
        bgGrad.addColorStop(0.58, "rgba(241,245,249,0.42)");
        bgGrad.addColorStop(1.0, "rgba(219,229,242,0.52)");
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);
    }

    // Subtle FPS horizon glow band (Light & Dark theme parity)
    if (isFps){
      const hg = ctx.createLinearGradient(0, 0, 0, H);
      if (isDark3d){
        hg.addColorStop(0, "rgba(29,99,237,0.18)");
        hg.addColorStop(0.55, "rgba(13,22,39,0)");
        hg.addColorStop(1, "rgba(0,0,0,0.32)");
      } else {
        hg.addColorStop(0, "rgba(59,130,246,0.09)");
        hg.addColorStop(0.55, "rgba(248,250,252,0)");
        hg.addColorStop(1, "rgba(148,163,184,0.16)");
      }
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, W, H);
    }

    // 1. Pre-classify Full-Path Horizontal Chains (per-floor) & Vertical Shafts BEFORE drawing slabs so we can
    //    interleave vertical cylindrical poles & gliding 3D cones floor-by-floor between translucent slabs!
    //    Full path is ALWAYS kept visible (completed muted, active next step vividly highlighted orange, rest clean blue!).
    const pulse = (tSec * 0.065) % 1;      // Ultra-calm ~15.4s gentle arrow glide (serene, never stressful!)
    const vertPulse = (tSec * 0.08) % 1;   // Ultra-calm ~12.5s serene elevator cone glide
    const ellRatio = Math.max(0.24, Math.min(0.68, Math.abs(sinP) * 0.85));
    const horizChains = [];
    const vertShafts = [];
    for (let i = 0; i < sc.pts.length - 1; i++){
      const a = sc.pts[i], b = sc.pts[i + 1];
      const isFocusLeg = i >= focusStartIdx && i < focusEndIdx;
      const isDoneLeg = i < hereIdx && !isFocusLeg;
      const tier = isFocusLeg ? "focus" : (isDoneLeg ? "done" : "rest");
      const isVert = Math.abs(b.wy - a.wy) > 0.04;
      const hDist = Math.hypot(b.wx - a.wx, b.wz - a.wz);
      const pA = proj(a.wx, a.wy, a.wz);
      const pB = proj(b.wx, b.wy, b.wz);
      if (!pA || !pB) continue;
      if (isVert && hDist < 0.14){
        const eLow = String(a.edgeType || a.edgeKind || "").toLowerCase();
        const catLow = String(a.category || b.category || "").toLowerCase();
        const metaTxt = [a.edgeType, a.edgeKind, a.category, a.label, b.label].filter(Boolean).join(" ").toLowerCase();
        const isLiftExpl = eLow === "lift" || eLow === "passenger_lift" || eLow === "platform_lift" || eLow === "elevator" || catLow === "lift" || /\b(lift|elevator)\b/.test(metaTxt);
        const isEscVert = !isLiftExpl && (eLow === "escalator" || catLow === "escalator" || /\bescalators?\b|\besc\b/.test(metaTxt));
        const vKind = isEscVert ? "escalator" : (isLiftExpl ? "lift" : "stairs");
        vertShafts.push({
          a, b, pA, pB, tier,
          kind: vKind,
          minFl: Math.min(a.flNum, b.flNum),
          maxFl: Math.max(a.flNum, b.flNum),
          minY: Math.min(a.wy, b.wy),
          maxY: Math.max(a.wy, b.wy),
          goingUp: b.wy > a.wy
        });
      } else {
        const segFl = isFinite(a.flNum) ? a.flNum : sc.origFl;
        const lastCh = horizChains.length ? horizChains[horizChains.length - 1] : null;
        if (lastCh && lastCh.tier === tier && lastCh.flNum === segFl && lastCh.endIdx === i){
          lastCh.segs.push({ a, b, pA, pB, len: Math.max(0.001, hDist) });
          lastCh.totalLen += hDist;
          lastCh.endIdx = i + 1;
        } else {
          horizChains.push({ tier, flNum: segFl, endIdx: i + 1, totalLen: hDist, segs: [{ a, b, pA, pB, len: Math.max(0.001, hDist) }] });
        }
      }
    }

    // Shared helpers for floor-interleaved rendering (horizontal ribbons, sleek graceful chevrons, floor-piercing portals & 3D cylindrical pole slices)
    const coneBrg = hasLiveCompassNow ? (state.heading * Math.PI / 180) : sc.nextBrg;
    const relDiffDeg = Math.abs(((coneBrg - sc.nextBrg) * 180 / Math.PI + 540) % 360 - 180);
    const coneAligned = hasLiveCompassNow && relDiffDeg <= 22;
    const baseFlY = sc.flYMap.get(sc.flList[0]) || 0;

    const getShaftPalette = (vs) => {
      const isFocusLeg = vs.tier === "focus";
      const isDoneLeg = vs.tier === "done";
      if (isDoneLeg){
        return {
          aura: "rgba(192,132,252,0.14)",
          cyl: ["#3B2654", "#7C5B9E", "#D8C4EC", "#6B4C8A", "#2A1A3D"],
          rimHi: "rgba(233,213,255,0.42)", rimLo: "rgba(30,15,48,0.62)",
          collarStroke: "rgba(216,180,254,0.52)", collarGlow: "rgba(168,85,247,0.16)",
          cone: ["#4C2A6E", "#A78BFA", "#F3E8FF", "#7C3AED", "#2E1065"],
          coneTop: "#DDD6FE", coneRim: "rgba(243,232,255,0.62)", coneAura: "rgba(168,85,247,0.18)"
        };
      }
      if (vs.kind === "escalator"){
        return {
          aura: isFocusLeg ? "rgba(20,184,166,0.24)" : "rgba(20,184,166,0.14)",
          cyl: ["#042F2E", "#0D9488", "#CCFBF1", "#14B8A6", "#062726"],
          rimHi: "rgba(204,251,241,0.82)", rimLo: "rgba(4,47,46,0.78)",
          collarStroke: "#5EEAD4", collarGlow: "rgba(20,184,166,0.24)",
          trackBg: "rgba(6,32,36,0.88)",
          treadHi: "#99F6E4", treadMid: "#2DD4BF", treadShadow: "rgba(3,22,26,0.78)",
          cone: ["#0F766E", "#2DD4BF", "#F0FDFA", "#14B8A6", "#042F2E"],
          coneTopHi: "#F0FDFA", coneTopLo: "#2DD4BF",
          coneRim: "rgba(240,253,250,0.80)"
        };
      }
      if (vs.kind === "stairs"){
        return {
          aura: isFocusLeg ? "rgba(217,119,6,0.22)" : "rgba(217,119,6,0.14)",
          cyl: ["#4A2108", "#B45309", "#FDE68A", "#D97706", "#361605"],
          rimHi: "rgba(254,243,199,0.72)", rimLo: "rgba(54,22,5,0.72)",
          collarStroke: "#FCD34D", collarGlow: "rgba(217,119,6,0.22)",
          trackBg: "rgba(36,18,6,0.84)",
          treadHi: "#FDE68A", treadMid: "#D97706", treadShadow: "rgba(28,12,4,0.82)",
          cone: ["#7C2D12", "#F59E0B", "#FFFBEB", "#D97706", "#5C220A"],
          coneTopHi: "#FFFBEB", coneTopLo: "#F59E0B",
          coneRim: "rgba(255,251,235,0.76)"
        };
      }
      return {
        aura: isFocusLeg ? "rgba(139,92,246,0.26)" : "rgba(139,92,246,0.16)",
        cyl: ["#2E1065", "#7C3AED", "#EDE9FE", "#9333EA", "#230B4D"],
        rimHi: "rgba(245,243,255,0.76)", rimLo: "rgba(35,11,77,0.76)",
        collarStroke: "#C4B5FD", collarGlow: "rgba(139,92,246,0.24)",
        cone: ["#4C1D95", "#A78BFA", "#F5F3FF", "#8B5CF6", "#3B0764"],
        coneTopHi: "#F5F3FF", coneTopLo: "#A78BFA",
        coneRim: "rgba(245,243,255,0.78)"
      };
    };

    const drawFloorCollar = (ptScr, rCol, pal, mode, alphaMult, vKind) => {
      // mode: "well" (top cutout opening) | "ring" (intermediate floor-piercing collar) | "socket" (lower floor landing)
      // Shape differentiates connector type right on the floor slab:
      //   - LIFT: round circular well / ring collar
      //   - ESCALATOR / STAIRS: rectangular brushed deck / comb-plate landing cutout!
      ctx.save();
      ctx.globalAlpha = Math.max(0.18, Math.min(1, alphaMult));
      if (vKind === "escalator" || vKind === "stairs"){
        const halfW = rCol * (mode === "well" ? 2.05 : 1.75);
        const halfH = Math.max(3.6, halfW * ellRatio * 0.72);
        const rx = ptScr.sx - halfW, ry = ptScr.sy - halfH;
        // Soft landing deck halo
        ctx.fillStyle = pal.collarGlow;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(rx - 3, ry - 2, halfW * 2 + 6, halfH * 2 + 4, 4);
        else ctx.rect(rx - 3, ry - 2, halfW * 2 + 6, halfH * 2 + 4);
        ctx.fill();
        // Rectangular stair/escalator cutout well
        ctx.fillStyle = mode === "well" ? "rgba(4,12,18,0.88)" : "rgba(8,18,24,0.72)";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(rx, ry, halfW * 2, halfH * 2, 3);
        else ctx.rect(rx, ry, halfW * 2, halfH * 2);
        ctx.fill();
        ctx.lineWidth = mode === "well" ? 1.9 : 1.35;
        ctx.strokeStyle = pal.collarStroke;
        ctx.stroke();
        // Escalator comb-plate entry bar ticks along front edge
        if (vKind === "escalator"){
          ctx.strokeStyle = "rgba(253,224,71,0.78)";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(rx + 2, ptScr.sy + halfH - 0.5);
          ctx.lineTo(rx + halfW * 2 - 2, ptScr.sy + halfH - 0.5);
          ctx.stroke();
        }
        ctx.restore();
        return;
      }
      const outerMult = mode === "well" ? 2.45 : (mode === "ring" ? 2.05 : 2.15);
      const holeMult = mode === "well" ? 1.72 : (mode === "ring" ? 1.42 : 1.50);
      ctx.beginPath();
      ctx.ellipse(ptScr.sx, ptScr.sy, rCol * outerMult, rCol * outerMult * ellRatio, 0, 0, Math.PI * 2);
      ctx.fillStyle = pal.collarGlow;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(ptScr.sx, ptScr.sy, rCol * holeMult, rCol * holeMult * ellRatio, 0, 0, Math.PI * 2);
      ctx.fillStyle = mode === "well" ? "rgba(4,7,18,0.88)" : "rgba(12,8,26,0.68)";
      ctx.fill();
      ctx.lineWidth = mode === "well" ? 2.2 : (mode === "ring" ? 1.5 : 1.6);
      ctx.strokeStyle = pal.collarStroke;
      ctx.stroke();
      if (mode === "well"){
        // Inner bright bevel rim so the cutout hole unmistakably looks like an opening plunging beneath this floor!
        ctx.beginPath();
        ctx.ellipse(ptScr.sx, ptScr.sy, rCol * 1.15, rCol * 1.15 * ellRatio, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.42)";
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawHorizChain = (ch, depthAlpha) => {
      const isFocusLeg = ch.tier === "focus";
      const isDoneLeg = ch.tier === "done";
      const onFocusFl = (ch.flNum === focusFromFl || ch.flNum === focusToFl);
      const isMultiFlVertView = Boolean(!isFps && renderFlList.length > 1);
      // Unified editorial visual hierarchy:
      // Active step = vibrant Coral-Orange (#EA580C); completed ground leg in multi-floor overview stays warm Coral-Orange so the full journey reads clearly; upcoming path = crisp Royal Blue (#2563EB)!
      const keepDoneWarm = Boolean(isDoneLeg && isMultiFlVertView);
      const legCol = isDoneLeg
        ? (keepDoneWarm
            ? (isDark3d ? "rgba(249,115,22,0.88)" : "rgba(234,88,12,0.95)")
            : (isDark3d ? "rgba(148,163,184,0.44)" : "rgba(100,116,139,0.48)"))
        : (isFocusLeg
            ? "#EA580C"
            : (onFocusFl
                ? (isDark3d ? "#3B82F6" : "#2563EB")
                : (isDark3d ? "rgba(96,165,250,0.78)" : "rgba(37,99,235,0.72)")));
      const legGlow = isDoneLeg
        ? (keepDoneWarm ? "rgba(234,88,12,0.26)" : (isDark3d ? "rgba(148,163,184,0.10)" : "rgba(100,116,139,0.10)"))
        : (isFocusLeg
            ? "rgba(234,88,12,0.34)"
            : (isDark3d ? "rgba(59,130,246,0.22)" : "rgba(37,99,235,0.16)"));
      const traceChain = () => {
        ctx.beginPath();
        ctx.moveTo(ch.segs[0].pA.sx, ch.segs[0].pA.sy);
        for (let s = 0; s < ch.segs.length; s++) ctx.lineTo(ch.segs[s].pB.sx, ch.segs[s].pB.sy);
      };
      ctx.save();
      ctx.globalAlpha = Math.max(isFocusLeg ? 0.94 : (keepDoneWarm ? 0.94 : 0.42), Math.min(1, isFocusLeg ? 1 : depthAlpha));
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (isDoneLeg && !keepDoneWarm) ctx.setLineDash([5, 6]);
      ctx.strokeStyle = legGlow;
      ctx.lineWidth = isFocusLeg ? 12.0 : (keepDoneWarm ? 9.0 : (isDoneLeg ? 6.4 : (onFocusFl ? 8.8 : 7.4)));
      traceChain();
      ctx.stroke();
      ctx.strokeStyle = legCol;
      ctx.lineWidth = isFocusLeg ? 5.2 : (keepDoneWarm ? 4.6 : (isDoneLeg ? 3.2 : (onFocusFl ? 4.2 : 3.6)));
      traceChain();
      ctx.stroke();
      if (isDoneLeg && !keepDoneWarm) ctx.setLineDash([]);
      if (isFocusLeg){
        ctx.strokeStyle = "rgba(255,237,213,0.62)";
        ctx.lineWidth = 1.6;
        traceChain();
        ctx.stroke();
      }

      // Sculpted, dead-center screen-space navigation arrows (1-3 per chain depending on length) gliding very calmly!
      // Positioned directly on the exact projected screen polyline (zero vertical float offset) so every arrow aligns
      // dead-center along the blue ribbon with refined ice-cyan -> pearl-white gradient shading.
      if (!isDoneLeg && ch.segs.length){
        let scrTotal = 0;
        const scrSegs = [];
        for (let s = 0; s < ch.segs.length; s++){
          const sg = ch.segs[s];
          const sdx = sg.pB.sx - sg.pA.sx, sdy = sg.pB.sy - sg.pA.sy;
          const sLen = Math.hypot(sdx, sdy);
          if (sLen > 0.5){
            scrSegs.push({ x0: sg.pA.sx, y0: sg.pA.sy, x1: sg.pB.sx, y1: sg.pB.sy, dx: sdx, dy: sdy, len: sLen, acc0: scrTotal });
            scrTotal += sLen;
          }
        }
        const sampleScrPt = (distPx) => {
          const dCl = Math.max(0, Math.min(scrTotal, distPx));
          for (let s = 0; s < scrSegs.length; s++){
            const ss = scrSegs[s];
            if (dCl <= ss.acc0 + ss.len || s === scrSegs.length - 1){
              const f = ss.len > 0.01 ? Math.max(0, Math.min(1, (dCl - ss.acc0) / ss.len)) : 0.5;
              return { x: ss.x0 + ss.dx * f, y: ss.y0 + ss.dy * f, ang: Math.atan2(ss.dy, ss.dx) };
            }
          }
          return null;
        };
        if (scrTotal >= 28 && scrSegs.length){
          const nArr = scrTotal >= 260 ? 3 : (scrTotal >= 105 ? 2 : 1);
          const arrLen = isFocusLeg ? 13.0 : 10.6;
          const arrHalfW = isFocusLeg ? 5.6 : 4.6;
          for (let c = 0; c < nArr; c++){
            const frac = (pulse + c / nArr) % 1;
            const softFade = Math.pow(Math.sin(frac * Math.PI), 0.72);
            if (softFade < 0.06) continue;
            const dPx = (frac * 0.84 + 0.08) * scrTotal;
            const ptC = sampleScrPt(dPx);
            if (!ptC) continue;
            // Smooth local tangent across +/- 7 px so arrows glide smoothly around filleted corners without jitter
            const ptPrev = sampleScrPt(dPx - 7);
            const ptNext = sampleScrPt(dPx + 7);
            const ang = (ptPrev && ptNext && Math.hypot(ptNext.x - ptPrev.x, ptNext.y - ptPrev.y) > 2)
              ? Math.atan2(ptNext.y - ptPrev.y, ptNext.x - ptPrev.x)
              : ptC.ang;
            const alpha = (isFocusLeg ? 0.96 : 0.66) * softFade * Math.max(0.32, Math.min(1, depthAlpha));
            const traceSculptedArrow = (ox, oy) => {
              const tipX = ox + arrLen * 0.62;
              const backX = ox - arrLen * 0.44;
              const notchX = ox - arrLen * 0.14;
              ctx.beginPath();
              ctx.moveTo(tipX, oy);
              ctx.quadraticCurveTo(ox + arrLen * 0.08, oy - arrHalfW * 0.58, backX, oy - arrHalfW);
              ctx.quadraticCurveTo(notchX + 0.8, oy - arrHalfW * 0.16, notchX, oy);
              ctx.quadraticCurveTo(notchX + 0.8, oy + arrHalfW * 0.16, backX, oy + arrHalfW);
              ctx.quadraticCurveTo(ox + arrLen * 0.08, oy + arrHalfW * 0.58, tipX, oy);
              ctx.closePath();
            };
            ctx.save();
            ctx.translate(ptC.x, ptC.y);
            ctx.rotate(ang);
            ctx.globalAlpha = alpha;
            // Subtle drop shadow grounding the arrow cleanly onto the glowing blue ribbon
            traceSculptedArrow(-0.8, 1.3);
            ctx.fillStyle = "rgba(10,20,44,0.44)";
            ctx.fill();
            // Luminous satin arrow fill (warm gold-white for active orange leg; ice-sky-white for upcoming blue route)
            const aGrad = ctx.createLinearGradient(-arrLen * 0.45, 0, arrLen * 0.62, 0);
            aGrad.addColorStop(0.0, isFocusLeg ? "#FDBA74" : "#93C5FD");
            aGrad.addColorStop(0.55, isFocusLeg ? "#FFEDD5" : "#E0F2FE");
            aGrad.addColorStop(1.0, "#FFFFFF");
            traceSculptedArrow(0, 0);
            ctx.fillStyle = aGrad;
            ctx.fill();
            ctx.strokeStyle = isFocusLeg ? "rgba(154,52,18,0.82)" : "rgba(30,64,175,0.62)";
            ctx.lineWidth = 0.95;
            ctx.lineJoin = "round";
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      ctx.restore();
    };

    const drawVertShaftSlice = (vs, yLo, yHi, sliceAlpha) => {
      const a = vs.a, b = vs.b;
      const isFocusLeg = vs.tier === "focus";
      const isDoneLeg = vs.tier === "done";
      const goingUp = vs.goingUp;
      const totalDy = Math.abs(b.wy - a.wy);
      if (totalDy < 0.01) return;
      // Interpolate world X/Z at yLo and yHi along the vertical shaft
      const tAtY = (yv) => Math.max(0, Math.min(1, (yv - a.wy) / (b.wy - a.wy)));
      const tLo = tAtY(yLo), tHi = tAtY(yHi);
      const xLo = a.wx + (b.wx - a.wx) * tLo, zLo = a.wz + (b.wz - a.wz) * tLo;
      const xHi = a.wx + (b.wx - a.wx) * tHi, zHi = a.wz + (b.wz - a.wz) * tHi;
      const pLo = proj(xLo, yLo, zLo);
      const pHi = proj(xHi, yHi, zHi);
      if (!pLo || !pHi) return;

      const sdx = pHi.sx - pLo.sx, sdy = pHi.sy - pLo.sy;
      const slicePx = Math.hypot(sdx, sdy);
      if (slicePx < 2) return;
      // Travel direction unit vector (ux, uy) from start -> end along shaft screen projection
      const fullDx = vs.pB.sx - vs.pA.sx, fullDy = vs.pB.sy - vs.pA.sy;
      const shaftPx = Math.max(3, Math.hypot(fullDx, fullDy));
      const ux = fullDx / shaftPx, uy = fullDy / shaftPx;
      let perpX = -uy, perpY = ux;
      if (perpX < 0 || (Math.abs(perpX) < 1e-4 && perpY < 0)){ perpX = -perpX; perpY = -perpY; }
      const ellAng = Math.atan2(perpY, perpX);

      const pal = getShaftPalette(vs);
      const worldPoleR = isFocusLeg ? 0.020 : 0.017;
      const rLo = Math.max(4.0, Math.min(8.6, worldPoleR * pLo.s));
      const rHi = Math.max(4.0, Math.min(8.6, worldPoleR * pHi.s));
      const rMid = (rLo + rHi) * 0.5;

      // ESCALATOR (Dual-Handrail Moving-Tread Track in Brushed Teal-Cyan) & STAIRS (Static Terraced Bronze Flight)
      // Visually unmistakable architectural geometry distinct from cylindrical Amethyst Lift poles!
      if (vs.kind === "escalator" || vs.kind === "stairs"){
        const isEsc = vs.kind === "escalator";
        const hwLo = rLo * 1.65, hwHi = rHi * 1.65;
        const railWLo = Math.max(2.0, rLo * 0.34), railWHi = Math.max(2.0, rHi * 0.34);
        ctx.save();
        ctx.globalAlpha = Math.max(0.22, Math.min(1, sliceAlpha));

        // 1. Dark recessed escalator track trough / stair flight backing between side stringers
        ctx.beginPath();
        ctx.moveTo(pLo.sx - perpX * hwLo, pLo.sy - perpY * hwLo);
        ctx.lineTo(pHi.sx - perpX * hwHi, pHi.sy - perpY * hwHi);
        ctx.lineTo(pHi.sx + perpX * hwHi, pHi.sy + perpY * hwHi);
        ctx.lineTo(pLo.sx + perpX * hwLo, pLo.sy + perpY * hwLo);
        ctx.closePath();
        ctx.fillStyle = pal.trackBg || "rgba(6,24,30,0.86)";
        ctx.fill();

        // 2. Step treads across the track:
        //    - ESCALATOR: smoothly gliding ribbed horizontal moving treads (moves gently UP or DOWN at calm vertPulse!)
        //    - STAIRS: static fixed architectural terraced stone/bronze steps (zero moving-belt motion!)
        const treadPitch = isEsc ? 12 : 11;
        const nTreads = Math.max(3, Math.min(14, Math.floor(slicePx / treadPitch)));
        const phaseShift = isEsc ? (goingUp ? ((vertPulse * 3) % 1) : (1 - ((vertPulse * 3) % 1))) : 0.5;
        for (let ti = 0; ti < nTreads; ti++){
          const tf = (ti + phaseShift) / nTreads;
          if (tf <= 0.04 || tf >= 0.96) continue;
          const tx = pLo.sx + sdx * tf, ty = pLo.sy + sdy * tf;
          const hw = (hwLo + (hwHi - hwLo) * tf) * 0.80;
          const treadThick = Math.max(2.2, (slicePx / nTreads) * (isEsc ? 0.36 : 0.44));
          const xL = tx - perpX * hw, yL = ty - perpY * hw;
          const xR = tx + perpX * hw, yR = ty + perpY * hw;
          // Dark vertical riser face beneath each tread
          ctx.strokeStyle = pal.treadShadow || "rgba(0,0,0,0.75)";
          ctx.lineWidth = treadThick * 0.9;
          ctx.lineCap = "butt";
          ctx.beginPath();
          ctx.moveTo(xL, yL + treadThick * 0.65);
          ctx.lineTo(xR, yR + treadThick * 0.65);
          ctx.stroke();
          // Lit horizontal step tread top surface
          ctx.strokeStyle = (ti % 2 === 0 || isEsc) ? (pal.treadHi || "#99F6E4") : (pal.treadMid || "#D97706");
          ctx.lineWidth = isEsc ? Math.max(2.0, treadThick * 0.55) : Math.max(2.4, treadThick * 0.65);
          ctx.beginPath();
          ctx.moveTo(xL, yL);
          ctx.lineTo(xR, yR);
          ctx.stroke();
        }

        // 3. Left & Right Dual Brushed Metallic Handrails (Escalator) / Side Stringers (Stairs)
        const drawRail = (sideSign) => {
          const offLo = hwLo * sideSign, offHi = hwHi * sideSign;
          const rwLo = railWLo, rwHi = railWHi;
          const rMidX = (pLo.sx + pHi.sx) * 0.5 + perpX * ((offLo + offHi) * 0.5);
          const rMidY = (pLo.sy + pHi.sy) * 0.5 + perpY * ((offLo + offHi) * 0.5);
          const rGrad = ctx.createLinearGradient(
            rMidX - perpX * rwLo, rMidY - perpY * rwLo,
            rMidX + perpX * rwLo, rMidY + perpY * rwLo
          );
          rGrad.addColorStop(0.0, pal.cyl[0]);
          rGrad.addColorStop(0.45, pal.cyl[2]);
          rGrad.addColorStop(1.0, pal.cyl[4]);
          ctx.beginPath();
          ctx.moveTo(pLo.sx + perpX * (offLo - rwLo * 0.5), pLo.sy + perpY * (offLo - rwLo * 0.5));
          ctx.lineTo(pHi.sx + perpX * (offHi - rwHi * 0.5), pHi.sy + perpY * (offHi - rwHi * 0.5));
          ctx.lineTo(pHi.sx + perpX * (offHi + rwHi * 0.5), pHi.sy + perpY * (offHi + rwHi * 0.5));
          ctx.lineTo(pLo.sx + perpX * (offLo + rwLo * 0.5), pLo.sy + perpY * (offLo + rwLo * 0.5));
          ctx.closePath();
          ctx.fillStyle = rGrad;
          ctx.fill();
          ctx.strokeStyle = pal.rimHi;
          ctx.lineWidth = isEsc ? 0.9 : 0.7;
          ctx.stroke();
        };
        drawRail(-1);
        drawRail(1);
        ctx.restore();

        // 4. Single calm sculpted directional arrow gliding smoothly along the escalator/stair centerline
        if (!isDoneLeg && shaftPx >= 18){
          const f = vertPulse;
          const cwY = a.wy + (b.wy - a.wy) * f;
          if (cwY >= yLo - 0.002 && cwY <= yHi + 0.002){
            const edgeFade = Math.pow(Math.sin(f * Math.PI), 0.72);
            const cp = edgeFade > 0.05 ? proj(a.wx + (b.wx - a.wx) * f, cwY, a.wz + (b.wz - a.wz) * f) : null;
            if (cp){
              const ang = Math.atan2(uy, ux);
              const aL = isFocusLeg ? 14.0 : 11.5;
              const aW = isFocusLeg ? 6.6 : 5.4;
              ctx.save();
              ctx.translate(cp.sx, cp.sy);
              ctx.rotate(ang);
              ctx.globalAlpha = Math.max(0.18, Math.min(0.96, edgeFade * sliceAlpha));
              ctx.beginPath();
              ctx.moveTo(aL * 0.62, 0);
              ctx.quadraticCurveTo(aL * 0.08, -aW * 0.58, -aL * 0.44, -aW);
              ctx.quadraticCurveTo(-aL * 0.10, -aW * 0.16, -aL * 0.16, 0);
              ctx.quadraticCurveTo(-aL * 0.10, aW * 0.16, -aL * 0.44, aW);
              ctx.quadraticCurveTo(aL * 0.08, aW * 0.58, aL * 0.62, 0);
              ctx.closePath();
              ctx.fillStyle = pal.coneTopHi || "#FFFFFF";
              ctx.fill();
              ctx.strokeStyle = pal.cyl[0];
              ctx.lineWidth = 1.1;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
        return;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0.22, Math.min(1, sliceAlpha));

      // Soft ambient glow behind this floor slice of the cylindrical pole
      ctx.strokeStyle = pal.aura;
      ctx.lineWidth = rMid * 3.0;
      ctx.lineCap = "butt";
      ctx.beginPath(); ctx.moveTo(pLo.sx, pLo.sy); ctx.lineTo(pHi.sx, pHi.sy); ctx.stroke();

      // 3D Shaded Cylindrical Pole Body (tapered perspective quad with cross-cylinder specular lighting!)
      const midX = (pLo.sx + pHi.sx) * 0.5, midY = (pLo.sy + pHi.sy) * 0.5;
      const cylGrad = ctx.createLinearGradient(
        midX - perpX * rMid, midY - perpY * rMid,
        midX + perpX * rMid, midY + perpY * rMid
      );
      cylGrad.addColorStop(0.00, pal.cyl[0]);
      cylGrad.addColorStop(0.24, pal.cyl[1]);
      cylGrad.addColorStop(0.45, pal.cyl[2]);
      cylGrad.addColorStop(0.72, pal.cyl[3]);
      cylGrad.addColorStop(1.00, pal.cyl[4]);
      ctx.beginPath();
      ctx.moveTo(pLo.sx - perpX * rLo, pLo.sy - perpY * rLo);
      ctx.lineTo(pHi.sx - perpX * rHi, pHi.sy - perpY * rHi);
      ctx.lineTo(pHi.sx + perpX * rHi, pHi.sy + perpY * rHi);
      ctx.lineTo(pLo.sx + perpX * rLo, pLo.sy + perpY * rLo);
      ctx.closePath();
      ctx.fillStyle = cylGrad;
      ctx.fill();

      // Glossy cylindrical highlight ridge + subtle far shadow edge
      ctx.strokeStyle = pal.rimHi;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(pLo.sx - perpX * (rLo * 0.24), pLo.sy - perpY * (rLo * 0.24));
      ctx.lineTo(pHi.sx - perpX * (rHi * 0.24), pHi.sy - perpY * (rHi * 0.24));
      ctx.stroke();
      ctx.strokeStyle = pal.rimLo;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(pLo.sx + perpX * rLo, pLo.sy + perpY * rLo);
      ctx.lineTo(pHi.sx + perpX * rHi, pHi.sy + perpY * rHi);
      ctx.stroke();

      // Subtle cylindrical banding rings along this slice to emphasize 3D vertical curvature
      const nBands = Math.max(1, Math.min(4, Math.floor(slicePx / 26)));
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 0.85;
      for (let bi = 1; bi < nBands; bi++){
        const bf = bi / nBands;
        const bx = pLo.sx + sdx * bf, by = pLo.sy + sdy * bf;
        const br = rLo + (rHi - rLo) * bf;
        ctx.beginPath();
        ctx.ellipse(bx, by, br, br * ellRatio, ellAng, 0, Math.PI);
        ctx.stroke();
      }
      ctx.restore();

      // Animated 3D Shaded Conical Arrowheads belonging to this exact [yLo, yHi] floor slice!
      // Crisp & clean (ZERO glowing globe circle around cones), sparse (1-2 cones per shaft), gliding very calmly!
      if (!isDoneLeg && shaftPx >= 18){
        const nCones = shaftPx >= 115 ? 2 : 1;
        for (let c = 0; c < nCones; c++){
          const f = (vertPulse + c / nCones) % 1;
          const cwY = a.wy + (b.wy - a.wy) * f;
          if (cwY < yLo - 0.002 || cwY > yHi + 0.002) continue;
          const edgeFade = Math.pow(Math.sin(f * Math.PI), 0.72);
          if (edgeFade <= 0.05) continue;
          const cwX = a.wx + (b.wx - a.wx) * f;
          const cwZ = a.wz + (b.wz - a.wz) * f;
          const cp = proj(cwX, cwY, cwZ);
          if (!cp) continue;
          const popScale = 0.90 + 0.10 * Math.sin(f * Math.PI);
          const coneR = Math.max(6.8, Math.min(12.8, (isFocusLeg ? 0.034 : 0.030) * cp.s)) * popScale;
          const coneH = coneR * 1.66;
          const coneRy = coneR * ellRatio;
          const baseX = cp.sx - ux * (coneH * 0.42);
          const baseY = cp.sy - uy * (coneH * 0.42);
          const tipX = cp.sx + ux * (coneH * 0.58);
          const tipY = cp.sy + uy * (coneH * 0.58);
          const leftX = baseX - perpX * coneR, leftY = baseY - perpY * coneR;
          const rightX = baseX + perpX * coneR, rightY = baseY + perpY * coneR;
          const poleRHere = Math.max(4.0, Math.min(8.6, worldPoleR * cp.s));

          ctx.save();
          ctx.globalAlpha = Math.max(0.14, Math.min(0.95, edgeFade * sliceAlpha * (isFocusLeg ? 0.96 : 0.86)));

          // Subtle drop shadow cast by cone collar onto cylindrical pole (no distracting globe halo!)
          ctx.beginPath();
          ctx.ellipse(baseX - ux * 2.0, baseY - uy * 2.0, poleRHere * 1.15, poleRHere * 0.58, ellAng, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(10,6,22,0.44)";
          ctx.fill();

          // 3D Conical Arrowhead body with sleek aerodynamic curved sides & brushed satin specular shading
          const coneGrad = ctx.createLinearGradient(leftX, leftY, rightX, rightY);
          coneGrad.addColorStop(0.00, pal.cone[0]);
          coneGrad.addColorStop(0.28, pal.cone[1]);
          coneGrad.addColorStop(0.46, pal.cone[2]);
          coneGrad.addColorStop(0.74, pal.cone[3]);
          coneGrad.addColorStop(1.00, pal.cone[4]);

          const midCtrlR_X = (tipX + rightX) * 0.5 + perpX * (coneR * 0.08);
          const midCtrlR_Y = (tipY + rightY) * 0.5 + perpY * (coneR * 0.08);
          const midCtrlL_X = (tipX + leftX) * 0.5 - perpX * (coneR * 0.08);
          const midCtrlL_Y = (tipY + leftY) * 0.5 - perpY * (coneR * 0.08);
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.quadraticCurveTo(midCtrlR_X, midCtrlR_Y, rightX, rightY);
          ctx.ellipse(baseX, baseY, coneR, coneRy, ellAng, 0, Math.PI, !goingUp);
          ctx.quadraticCurveTo(midCtrlL_X, midCtrlL_Y, tipX, tipY);
          ctx.closePath();
          ctx.fillStyle = coneGrad;
          ctx.fill();
          ctx.lineWidth = 0.9;
          ctx.strokeStyle = pal.coneRim;
          ctx.lineJoin = "round";
          ctx.stroke();

          if (!goingUp){
            // Downward-pointing cone: smooth gradient-shaded circular top cap hugging the brushed cylindrical pole
            const capGrad = ctx.createLinearGradient(leftX, leftY - coneRy, rightX, rightY + coneRy);
            capGrad.addColorStop(0.0, pal.coneTopHi || pal.cone[2]);
            capGrad.addColorStop(1.0, pal.coneTopLo || pal.cone[1]);
            ctx.beginPath();
            ctx.ellipse(baseX, baseY, coneR, coneRy, ellAng, 0, Math.PI * 2);
            ctx.fillStyle = capGrad;
            ctx.fill();
            ctx.lineWidth = 0.85;
            ctx.strokeStyle = pal.coneRim;
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(baseX, baseY, poleRHere * 0.94, poleRHere * ellRatio, ellAng, 0, Math.PI * 2);
            ctx.fillStyle = pal.cyl[2];
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.ellipse(baseX, baseY, coneR, coneRy, ellAng, 0.10, Math.PI - 0.10);
            ctx.strokeStyle = pal.coneRim;
            ctx.lineWidth = 1.15;
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(baseX - perpX * (coneR * 0.14) - ux * (coneRy * 0.86), baseY - perpY * (coneR * 0.14) - uy * (coneRy * 0.86));
            ctx.lineTo(tipX, tipY);
            ctx.strokeStyle = "rgba(255,255,255,0.52)";
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    };

    // 2. Plumb vertical projection drop-lines drawn beneath all elevated floor slabs (3D Overview only — omitted in step-focused POV!)
    if (!isFps){
      sc.pts.forEach(pt => {
        if (pt.isFillet || Math.abs(pt.wy - baseFlY) < 0.02) return;
        const top = proj(pt.wx, pt.wy, pt.wz);
        const bot = proj(pt.wx, baseFlY, pt.wz);
        if (top && bot){
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = pt.role === "target" ? "rgba(251,146,60,0.40)" : "rgba(148,163,184,0.26)";
          ctx.lineWidth = 1.0;
          ctx.beginPath(); ctx.moveTo(top.sx, top.sy); ctx.lineTo(bot.sx, bot.sy); ctx.stroke();
          ctx.restore();
          ctx.fillStyle = "rgba(0,0,0,0.32)";
          ctx.beginPath(); ctx.ellipse(bot.sx, bot.sy, 4.2, 2.0, 0, 0, Math.PI * 2); ctx.fill();
        }
      });
    }

    // 3. TRUE 3D FLOOR-BY-FLOOR INTERLEAVED RENDERING (Bottom Floor -> Top Floor):
    //    In POV mode, renders ONLY active step floor(s) (`renderFlList`); in 3D Overview, renders all stacked floors!
    const slabR = 1.06;
    const gridN = isPersonalScene ? 6 : 4;
    const slabLabelBoxes = [];
    const topFlIdx = renderFlList.length - 1;
    wf3d.slabHitAreas = [];

    for (let fi = 0; fi < renderFlList.length; fi++){
      const flVal = renderFlList[fi];
      const y = sc.flYMap.get(flVal) || 0;
      const isOrigFl = isFps ? (flVal === focusFromFl) : (flVal === sc.origFl);
      const isDestFl = isFps ? (flVal === focusToFl) : (flVal === sc.destFl);
      const isFocusFl = (flVal === focusFromFl || flVal === focusToFl);
      const slabsAbove = topFlIdx - fi;
      const baseDepthA = slabsAbove === 0 ? 1.0 : (slabsAbove === 1 ? 0.78 : 0.60);
      const floorDepthAlpha = (isFps && !isFocusFl) ? Math.min(baseDepthA, 0.46) : baseDepthA;

      const uBox = (isPersonalScene && fi > 0 && sc.upperSlabBounds && sc.upperSlabBounds.get) ? sc.upperSlabBounds.get(flVal) : null;
      const sx0 = uBox ? uBox.minX : -slabR;
      const sx1 = uBox ? uBox.maxX : slabR;
      const sz0 = uBox ? uBox.minZ : -slabR;
      const sz1 = uBox ? uBox.maxZ : slabR;

      // Soft studio drop shadow beneath bottom slab in 3D Overview
      if (fi === 0 && !isFps){
        const shC = projClipPoly([
          [sx0, y - 0.048, sz0], [sx1, y - 0.048, sz0],
          [sx1, y - 0.048, sz1], [sx0, y - 0.048, sz1]
        ]);
        if (shC){
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(shC[0].sx, shC[0].sy);
          for (let k = 1; k < shC.length; k++) ctx.lineTo(shC[k].sx, shC[k].sy);
          ctx.closePath();
          ctx.fillStyle = isDark3d ? "rgba(0,0,0,0.40)" : "rgba(15,23,42,0.08)";
          ctx.fill();
          ctx.restore();
        }
      }
      // Subtle frosted corner glass struts anchoring a compact elevated Floor terrace down to Ground slab
      if (isPersonalScene && uBox && fi > 0 && !isFps){
        const postCorners = [[sx0, sz0], [sx1, sz0], [sx1, sz1], [sx0, sz1]];
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = isDark3d ? "rgba(148,163,184,0.28)" : "rgba(100,116,139,0.26)";
        ctx.lineWidth = 0.9;
        for (const [pxC, pzC] of postCorners){
          const pTop = proj(pxC, y, pzC);
          const pBot = proj(pxC, baseFlY, pzC);
          if (pTop && pBot){
            ctx.beginPath(); ctx.moveTo(pTop.sx, pTop.sy); ctx.lineTo(pBot.sx, pBot.sy); ctx.stroke();
          }
        }
        ctx.restore();
      }

      const corners = projClipPoly([
        [sx0, y, sz0], [sx1, y, sz0],
        [sx1, y, sz1], [sx0, y, sz1]
      ]);
      if (corners){
        if (!isFps){
          const flCodeHit = flVal === 0 ? "U0" : (flVal > 0 ? ("U" + flVal) : ("D" + Math.abs(flVal)));
          wf3d.slabHitAreas.push({ flVal, flCode: flCodeHit, y, poly: corners.map(c => [c.sx, c.sy]) });
        }
        // Highlight tapped/inspected floor slab with a crisp emerald rim
        if (!isFps && wf3d.inspectFloor !== null && Math.abs(wf3d.inspectFloor - flVal) < 0.01){
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(corners[0].sx, corners[0].sy);
          for (let k = 1; k < corners.length; k++) ctx.lineTo(corners[k].sx, corners[k].sy);
          ctx.closePath();
          ctx.strokeStyle = "#10B981";
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.restore();
        }
        // Sculpted 3D architectural edge bevel thickness on ALL 3D Overview floor slabs
        if (!isFps){
          const slabThick = fi === 0 ? 0.032 : 0.020;
          const slabEdges = [
            [[sx0, sz0], [sx1, sz0]],
            [[sx1, sz0], [sx1, sz1]],
            [[sx1, sz1], [sx0, sz1]],
            [[sx0, sz1], [sx0, sz0]]
          ];
          // Draw the 2 lower-on-screen (front-facing) 3D slab edge faces
          const edgeOrder = slabEdges.map(ed => {
            const p0 = proj(ed[0][0], y, ed[0][1]);
            const p1 = proj(ed[1][0], y, ed[1][1]);
            const avgY = (p0 && p1) ? (p0.sy + p1.sy) * 0.5 : -1e9;
            return { ed, avgY };
          }).sort((a, b) => b.avgY - a.avgY).slice(0, 2);
          for (let ei = 0; ei < edgeOrder.length; ei++){
            const ed = edgeOrder[ei].ed;
            const face = projClipPoly([
              [ed[0][0], y, ed[0][1]],
              [ed[1][0], y, ed[1][1]],
              [ed[1][0], y - slabThick, ed[1][1]],
              [ed[0][0], y - slabThick, ed[0][1]]
            ]);
            if (face){
              ctx.beginPath();
              ctx.moveTo(face[0].sx, face[0].sy);
              for (let k = 1; k < face.length; k++) ctx.lineTo(face[k].sx, face[k].sy);
              ctx.closePath();
              if (isDark3d){
                ctx.fillStyle = isOrigFl && !isDestFl
                  ? (ei === 0 ? "rgba(16,185,129,0.42)" : "rgba(5,150,105,0.34)")
                  : (isDestFl && !isOrigFl
                      ? (ei === 0 ? "rgba(59,130,246,0.42)" : "rgba(37,99,235,0.34)")
                      : (ei === 0 ? "rgba(30,41,59,0.82)" : "rgba(15,23,42,0.88)"));
              } else {
                ctx.fillStyle = isOrigFl && !isDestFl
                  ? (ei === 0 ? "rgba(110,231,183,0.68)" : "rgba(52,211,153,0.56)")
                  : (isDestFl && !isOrigFl
                      ? (ei === 0 ? "rgba(147,197,253,0.56)" : "rgba(96,165,250,0.44)")
                      : (ei === 0 ? "rgba(203,213,225,0.74)" : "rgba(186,199,216,0.78)"));
              }
              ctx.fill();
              ctx.strokeStyle = isDark3d ? "rgba(148,163,184,0.24)" : "rgba(100,116,139,0.22)";
              ctx.lineWidth = 0.7;
              ctx.stroke();
            }
          }
        }
        // Translucent architectural floor slab with crisp Light & Dark theme parity
        ctx.beginPath();
        ctx.moveTo(corners[0].sx, corners[0].sy);
        for (let k = 1; k < corners.length; k++) ctx.lineTo(corners[k].sx, corners[k].sy);
        ctx.closePath();
        if (isPersonalScene && fi === 0){
          ctx.fillStyle = isDark3d ? "rgba(22,33,54,0.82)" : "rgba(255,255,255,0.88)";
          ctx.strokeStyle = isDark3d ? "rgba(129,140,248,0.46)" : "rgba(100,116,139,0.34)";
        } else if (isPersonalScene && fi > 0){
          ctx.fillStyle = isDark3d ? "rgba(59,130,246,0.20)" : "rgba(239,246,255,0.76)";
          ctx.strokeStyle = isDark3d ? "rgba(96,165,250,0.64)" : "rgba(37,99,235,0.56)";
        } else if (isDark3d){
          if (isFocusFl){
            ctx.fillStyle = isOrigFl && !isDestFl ? "rgba(16,185,129,0.17)" : "rgba(59,130,246,0.18)";
            ctx.strokeStyle = isOrigFl && !isDestFl ? "rgba(52,211,153,0.62)" : "rgba(96,165,250,0.64)";
          } else if (isDestFl && !isOrigFl){
            ctx.fillStyle = "rgba(59,130,246,0.11)";
            ctx.strokeStyle = "rgba(96,165,250,0.38)";
          } else if (isOrigFl){
            ctx.fillStyle = "rgba(16,185,129,0.11)";
            ctx.strokeStyle = "rgba(52,211,153,0.38)";
          } else {
            ctx.fillStyle = "rgba(15,23,42,0.24)";
            ctx.strokeStyle = "rgba(148,163,184,0.26)";
          }
        } else {
          if (isFocusFl){
            ctx.fillStyle = isOrigFl && !isDestFl ? "rgba(209,250,229,0.62)" : "rgba(219,234,254,0.46)";
            ctx.strokeStyle = isOrigFl && !isDestFl ? "rgba(5,150,105,0.62)" : "rgba(37,99,235,0.56)";
          } else if (isDestFl && !isOrigFl){
            ctx.fillStyle = "rgba(219,234,254,0.42)";
            ctx.strokeStyle = "rgba(37,99,235,0.44)";
          } else if (isOrigFl){
            ctx.fillStyle = "rgba(209,250,229,0.52)";
            ctx.strokeStyle = "rgba(5,150,105,0.48)";
          } else {
            ctx.fillStyle = "rgba(248,250,252,0.48)";
            ctx.strokeStyle = "rgba(148,163,184,0.46)";
          }
        }
        ctx.lineWidth = isFocusFl ? 1.5 : 0.95;
        ctx.fill();
        ctx.stroke();

        // Subtle architectural grid lines (+ soft concentric distance scale rings on personal arrival Ground slab!)
        if (isFocusFl || sc.flList.length <= 2){
          ctx.strokeStyle = isDark3d
            ? (isPersonalScene ? "rgba(148,163,184,0.08)" : (isFocusFl ? "rgba(148,163,184,0.11)" : "rgba(148,163,184,0.06)"))
            : (isPersonalScene ? "rgba(100,116,139,0.10)" : (isFocusFl ? "rgba(100,116,139,0.15)" : "rgba(100,116,139,0.09)"));
          ctx.lineWidth = isPersonalScene ? 0.6 : 0.7;
          const gCount = uBox ? 3 : gridN;
          for (let g = 1; g < gCount; g++){
            const fx = sx0 + ((sx1 - sx0) * g) / gCount;
            const fz = sz0 + ((sz1 - sz0) * g) / gCount;
            const a1 = proj(fx, y, sz0), a2 = proj(fx, y, sz1);
            const b1 = proj(sx0, y, fz), b2 = proj(sx1, y, fz);
            if (a1 && a2){ ctx.beginPath(); ctx.moveTo(a1.sx, a1.sy); ctx.lineTo(a2.sx, a2.sy); ctx.stroke(); }
            if (b1 && b2){ ctx.beginPath(); ctx.moveTo(b1.sx, b1.sy); ctx.lineTo(b2.sx, b2.sy); ctx.stroke(); }
          }
          if (isPersonalScene && fi === 0 && sc.hScale > 0){
            const ringStepM = sc.maxHorizR <= 16 ? 5 : (sc.maxHorizR <= 35 ? 10 : 25);
            const ringRadiiM = [ringStepM, ringStepM * 2];
            ctx.save();
            ctx.setLineDash([3, 4]);
            ctx.strokeStyle = isDark3d ? "rgba(129,140,248,0.18)" : "rgba(109,40,217,0.13)";
            ctx.lineWidth = 0.9;
            for (const rm of ringRadiiM){
              const rW = rm * sc.hScale;
              if (rW < 0.14 || rW > 0.98) continue;
              const segsR = 32;
              let started = false;
              ctx.beginPath();
              for (let ai = 0; ai <= segsR; ai++){
                const ang = (ai / segsR) * Math.PI * 2;
                const rx = dest.wx + Math.cos(ang) * rW;
                const rz = dest.wz + Math.sin(ang) * rW;
                if (Math.abs(rx) > slabR - 0.03 || Math.abs(rz) > slabR - 0.03){ started = false; continue; }
                const rp = proj(rx, y + 0.002, rz);
                if (!rp){ started = false; continue; }
                if (!started){ ctx.moveTo(rp.sx, rp.sy); started = true; }
                else ctx.lineTo(rp.sx, rp.sy);
              }
              ctx.stroke();
              const tickX = dest.wx + rW * 0.72, tickZ = dest.wz - rW * 0.70;
              if (Math.abs(tickX) < slabR - 0.08 && Math.abs(tickZ) < slabR - 0.08){
                const tp = proj(tickX, y + 0.003, tickZ);
                if (tp && tp.sx > 22 && tp.sx < W - 70 && tp.sy > topSafeY && tp.sy < botSafeY){
                  ctx.setLineDash([]);
                  ctx.font = "600 8.5px 'Source Code Pro',monospace";
                  ctx.fillStyle = isDark3d ? "rgba(165,180,252,0.52)" : "rgba(109,40,217,0.44)";
                  ctx.textAlign = "center";
                  ctx.textBaseline = "middle";
                  ctx.fillText(typeof fmtDist === "function" ? fmtDist(rm) : (rm + "m"), tp.sx, tp.sy);
                  ctx.setLineDash([3, 4]);
                }
              }
            }
            ctx.restore();
          }
        }

        // Real floorplan building footprint (shells) + walkable corridor traces etched onto this 3D slab
        const fp3d = sc.floorPlans && sc.floorPlans.get ? sc.floorPlans.get(flVal) : null;
        if (fp3d){
          for (let si = 0; si < fp3d.shells.length; si++){
            const shPts = projClipPoly(fp3d.shells[si].map(pt => [pt[0], y + 0.002, pt[1]]));
            if (!shPts) continue;
            ctx.beginPath();
            ctx.moveTo(shPts[0].sx, shPts[0].sy);
            for (let k = 1; k < shPts.length; k++) ctx.lineTo(shPts[k].sx, shPts[k].sy);
            ctx.closePath();
            ctx.fillStyle = isDark3d
              ? (isFocusFl ? "rgba(148,163,184,0.08)" : "rgba(148,163,184,0.04)")
              : (isFocusFl ? "rgba(255,255,255,0.42)" : "rgba(255,255,255,0.22)");
            ctx.strokeStyle = isDark3d
              ? (isFocusFl ? "rgba(148,163,184,0.22)" : "rgba(148,163,184,0.10)")
              : (isFocusFl ? "rgba(100,116,139,0.28)" : "rgba(100,116,139,0.15)");
            ctx.lineWidth = 0.85;
            ctx.fill();
            ctx.stroke();
          }
          for (let ci = 0; ci < fp3d.corridors.length; ci++){
            const coPts = projClipPoly(fp3d.corridors[ci].map(pt => [pt[0], y + 0.004, pt[1]]));
            if (!coPts) continue;
            ctx.beginPath();
            ctx.moveTo(coPts[0].sx, coPts[0].sy);
            for (let k = 1; k < coPts.length; k++) ctx.lineTo(coPts[k].sx, coPts[k].sy);
            ctx.closePath();
            ctx.fillStyle = isDark3d
              ? (isFocusFl ? "rgba(226,232,240,0.11)" : "rgba(226,232,240,0.05)")
              : (isFocusFl ? "rgba(255,255,255,0.62)" : "rgba(255,255,255,0.30)");
            ctx.strokeStyle = isDark3d
              ? (isFocusFl ? "rgba(226,232,240,0.18)" : "rgba(148,163,184,0.08)")
              : (isFocusFl ? "rgba(148,163,184,0.26)" : "rgba(148,163,184,0.14)");
            ctx.lineWidth = 0.65;
            ctx.fill();
            ctx.stroke();
          }
        }

        // Floor corner tag collected for strict top-to-bottom monotonic margin placement (never inverting upper floors below lower floors!)
        // In RTL mode, the 3D controls rail sits on the left edge, so place margin tags cleanly on the right edge!
        const edgeCorner = (renderFlList.length > 1)
          ? corners.reduce((best, c) => (isRtl3d ? (c.sx > best.sx ? c : best) : (c.sx < best.sx ? c : best)), corners[0])
          : null;
        if (edgeCorner){
          const flCodeTag = flVal === 0 ? "U0" : (flVal > 0 ? ("U" + flVal) : ("D" + Math.abs(flVal)));
          const nativeFlTag = (typeof shortFloorPill === "function" ? shortFloorPill(flCodeTag) : "").replace(/^Fl G$/, "G") || (flVal === 0 ? "G" : (flVal > 0 ? ("Fl " + flVal) : ("B" + Math.abs(flVal))));
          const tagTxt = nativeFlTag +
            (isDestFl && !isOrigFl ? " · TARGET" : (isOrigFl && renderFlList.length > 1 ? " · YOU" : ""));
          const fontStr = (isFocusFl ? "700 9.8px" : "600 9.2px") + " 'Geist','Lato',sans-serif";
          const fillCol = isDark3d
            ? (isFocusFl ? (isDestFl && !isOrigFl ? "#93C5FD" : (isOrigFl ? "#6EE7B7" : "#E2E8F0")) : "rgba(148,163,184,0.58)")
            : (isFocusFl ? (isDestFl && !isOrigFl ? "#1D4ED8" : (isOrigFl ? "#047857" : "#1E293B")) : "rgba(71,85,105,0.72)");
          slabLabelBoxes.push({ flVal, tagTxt, fontStr, fillCol, rawY: edgeCorner.sy, x: isRtl3d ? (W - 8) : 8, y: edgeCorner.sy, w: 0 });
        }
      }

      // Compass Rose (N/E/S/W) on single-floor bottom slab only (omitted on multi-floor 3D stacks where right-rail Compass FAB keeps slabs ultra-clean!)
      if (fi === 0 && renderFlList.length <= 1){
        const compassSubCol = isDark3d ? "rgba(203,213,225,0.52)" : "rgba(71,85,105,0.68)";
        const dirs3d = [
          { k: "N", x: 0, z: slabR + 0.14, col: isDark3d ? "#F87171" : "#DC2626" },
          { k: "S", x: 0, z: -(slabR + 0.14), col: compassSubCol },
          { k: "E", x: slabR + 0.14, z: 0, col: compassSubCol },
          { k: "W", x: -(slabR + 0.14), z: 0, col: compassSubCol }
        ];
        ctx.font = "800 10px 'Source Code Pro',monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        dirs3d.forEach(d => {
          const p = proj(d.x, y, d.z);
          if (p && p.sx > 10 && p.sx < W - 10 && p.sy > 24 && p.sy < H - 8){
            if (p.sx < 96 && slabLabelBoxes.some(b => Math.abs(b.rawY - p.sy) < 18)) return;
            ctx.fillStyle = d.col;
            ctx.fillText(d.k, p.sx, p.sy);
          }
        });
      }

      // Floor-piercing shaft portal collars right ON this slab
      for (let vIdx = 0; vIdx < vertShafts.length; vIdx++){
        const vs = vertShafts[vIdx];
        if (flVal < vs.minFl || flVal > vs.maxFl) continue;
        const tY = Math.max(0, Math.min(1, (y - vs.a.wy) / ((vs.b.wy - vs.a.wy) || 1e-6)));
        const px = vs.a.wx + (vs.b.wx - vs.a.wx) * tY;
        const pz = vs.a.wz + (vs.b.wz - vs.a.wz) * tY;
        const ptScr = proj(px, y, pz);
        if (!ptScr) continue;
        const pal = getShaftPalette(vs);
        const worldPoleR = vs.tier === "focus" ? 0.020 : 0.017;
        const rCol = Math.max(4.0, Math.min(8.6, worldPoleR * ptScr.s));
        const collarMode = (flVal === vs.maxFl) ? "well" : (flVal === vs.minFl ? "socket" : "ring");
        drawFloorCollar(ptScr, rCol, pal, collarMode, floorDepthAlpha, vs.kind);
      }

      // Subtle warm footpath bed beneath Ground path ribbons on personal arrival packs
      if (isPersonalScene && fi === 0 && horizChains.length){
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = isDark3d ? "rgba(148,163,184,0.16)" : "rgba(226,232,240,0.88)";
        ctx.lineWidth = 17;
        for (let cIdx = 0; cIdx < horizChains.length; cIdx++){
          const hc = horizChains[cIdx];
          if (hc.flNum !== flVal || !hc.segs.length) continue;
          ctx.beginPath();
          ctx.moveTo(hc.segs[0].pA.sx, hc.segs[0].pA.sy);
          for (let s = 0; s < hc.segs.length; s++) ctx.lineTo(hc.segs[s].pB.sx, hc.segs[s].pB.sy);
          ctx.stroke();
        }
        ctx.restore();
      }
      // Horizontal path ribbons & graceful chevrons belonging to THIS exact floor slab (drawn cleanly ON TOP of this slab!)
      for (let cIdx = 0; cIdx < horizChains.length; cIdx++){
        if (horizChains[cIdx].flNum === flVal){
          drawHorizChain(horizChains[cIdx], floorDepthAlpha);
        }
      }

      // Vertical cylindrical pole slices rising ABOVE this slab toward the next slab (fi + 1):
      // Drawn BEFORE slab (fi + 1), so slab (fi + 1)'s translucent glass visibly veils the shaft slice beneath it!
      if (fi < topFlIdx){
        const flNext = renderFlList[fi + 1];
        const yNext = sc.flYMap.get(flNext) || y;
        const slicesAboveThis = topFlIdx - (fi + 1); // 0 if connecting right under top slab, 1 if 2 levels down, etc.
        for (let vIdx = 0; vIdx < vertShafts.length; vIdx++){
          const vs = vertShafts[vIdx];
          if (vs.minFl <= flVal && vs.maxFl >= flNext){
            const isFocusLeg = vs.tier === "focus";
            // Clear, unmistakable vertical depth stratification: deeper slices are progressively softer & more veiled by slabs above!
            const baseA = isFocusLeg ? 0.88 : 0.72;
            const depthStep = slicesAboveThis === 0 ? 0.88 : (slicesAboveThis === 1 ? 0.56 : 0.38);
            drawVertShaftSlice(vs, y, yNext, baseA * depthStep);
          }
        }
      }
    }

    // Draw multi-floor left-margin tags ONCE in strict descending floor order (highest floor at top, lowest at bottom!)
    if (slabLabelBoxes.length){
      const floorTagMinY = topSafeY + 6;
      const floorTagMaxY = Math.max(floorTagMinY + 24, botSafeY - 78);
      slabLabelBoxes.sort((a, b) => b.flVal - a.flVal);
      const minGap = 18;
      for (let k = 0; k < slabLabelBoxes.length; k++){
        const cur = slabLabelBoxes[k];
        cur.y = Math.max(floorTagMinY, Math.min(floorTagMaxY, cur.rawY));
        if (k > 0 && cur.y < slabLabelBoxes[k - 1].y + minGap){
          cur.y = slabLabelBoxes[k - 1].y + minGap;
        }
      }
      const overflowY = slabLabelBoxes[slabLabelBoxes.length - 1].y - floorTagMaxY;
      if (overflowY > 0){
        for (let k = 0; k < slabLabelBoxes.length; k++){
          slabLabelBoxes[k].y = Math.max(floorTagMinY + k * minGap, slabLabelBoxes[k].y - overflowY);
        }
      }
      ctx.textAlign = isRtl3d ? "right" : "left";
      ctx.textBaseline = "middle";
      for (let k = 0; k < slabLabelBoxes.length; k++){
        const lb = slabLabelBoxes[k];
        ctx.font = lb.fontStr;
        ctx.lineWidth = 3.2;
        ctx.lineJoin = "round";
        ctx.strokeStyle = isDark3d ? "rgba(15,23,42,0.82)" : "rgba(244,248,253,0.92)";
        ctx.strokeText(lb.tagTxt, lb.x, lb.y);
        ctx.fillStyle = lb.fillCol;
        ctx.fillText(lb.tagTxt, lb.x, lb.y);
        lb.w = ctx.measureText(lb.tagTxt).width + 8;
        if (isRtl3d) lb.x = Math.max(0, lb.x - lb.w);
      }
    }

    // 4. Faint direct 3D sightline (YOU -> FINAL TARGET) in 3D Overview
    if (!isFps && sc.pts.length >= 3){
      const pA = proj(orig.wx, orig.wy, orig.wz), pB = proj(dest.wx, dest.wy, dest.wz);
      if (pA && pB){
        ctx.save();
        ctx.setLineDash([2, 5]);
        ctx.strokeStyle = isDark3d ? "rgba(248,250,252,0.18)" : "rgba(71,85,105,0.22)";
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.moveTo(pA.sx, pA.sy); ctx.lineTo(pB.sx, pB.sy); ctx.stroke();
        ctx.restore();
      }
    }

    // 6.5 High-Contrast Live Directional Compass Sweep Sector drawn strictly ABOVE ALL floor slabs
    //     so upper floors NEVER bury or wash out the heading beam in either Light or Dark theme!
    //     Scaled proportionally on short personal arrival paths so it guides clearly without swallowing nearby waypoints!
    const coneAnchor = isFps ? fpsOrig : orig;
    if (!sc.arrived && coneAnchor){
      const isShortCone = Boolean(isPersonalScene || (isFinite(sc.maxHorizR) && sc.maxHorizR <= 35));
      const coneLen = isShortCone
        ? (isFps ? 0.34 : Math.max(0.18, Math.min(0.32, (sc.firstLegLen || 0.45) * 0.56)))
        : (isFps ? 0.54 : 0.50);
      const coneSpread = isShortCone ? 0.42 : 0.56; // Focused ~±24° on short paths vs ~±32° on mega-malls
      const cO = proj(coneAnchor.wx, coneAnchor.wy + 0.014, coneAnchor.wz);
      const arcSegs = 12;
      const arcPts = [];
      for (let ai = 0; ai <= arcSegs; ai++){
        const ang = (coneBrg - coneSpread) + (2 * coneSpread * ai / arcSegs);
        const ap = proj(coneAnchor.wx + Math.sin(ang) * coneLen, coneAnchor.wy + 0.014, coneAnchor.wz + Math.cos(ang) * coneLen);
        if (ap) arcPts.push(ap);
      }
      if (cO && arcPts.length >= 3){
        const midArc = arcPts[Math.floor(arcPts.length / 2)];
        const screenRad = Math.max(26, Math.hypot(midArc.sx - cO.sx, midArc.sy - cO.sy));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cO.sx, cO.sy);
        for (let ai = 0; ai < arcPts.length; ai++) ctx.lineTo(arcPts[ai].sx, arcPts[ai].sy);
        ctx.closePath();
        const cg = ctx.createRadialGradient(cO.sx, cO.sy, 3, cO.sx, cO.sy, screenRad * 1.15);
        if (coneAligned){
          cg.addColorStop(0.00, "rgba(16,185,129,0.62)");
          cg.addColorStop(0.50, "rgba(52,211,153,0.34)");
          cg.addColorStop(1.00, "rgba(16,185,129,0.06)");
        } else if (isDark3d){
          cg.addColorStop(0.00, "rgba(56,189,248,0.58)");
          cg.addColorStop(0.50, "rgba(14,165,233,0.32)");
          cg.addColorStop(1.00, "rgba(56,189,248,0.06)");
        } else {
          cg.addColorStop(0.00, "rgba(29,99,237,0.52)");
          cg.addColorStop(0.50, "rgba(37,99,235,0.28)");
          cg.addColorStop(1.00, "rgba(59,130,246,0.05)");
        }
        ctx.fillStyle = cg;
        ctx.fill();
        // Crisp directional side boundary rays
        const firstArc = arcPts[0], lastArc = arcPts[arcPts.length - 1];
        ctx.beginPath();
        ctx.moveTo(cO.sx, cO.sy); ctx.lineTo(firstArc.sx, firstArc.sy);
        ctx.moveTo(cO.sx, cO.sy); ctx.lineTo(lastArc.sx, lastArc.sy);
        ctx.lineWidth = 1.9;
        ctx.strokeStyle = coneAligned
          ? (isDark3d ? "rgba(110,231,183,0.84)" : "rgba(5,150,105,0.82)")
          : (isDark3d ? "rgba(125,211,252,0.84)" : "rgba(29,78,216,0.78)");
        ctx.stroke();
        // Subtle outer arc rim
        ctx.beginPath();
        ctx.moveTo(arcPts[0].sx, arcPts[0].sy);
        for (let ai = 1; ai < arcPts.length; ai++) ctx.lineTo(arcPts[ai].sx, arcPts[ai].sy);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = coneAligned
          ? (isDark3d ? "rgba(110,231,183,0.56)" : "rgba(16,185,129,0.56)")
          : (isDark3d ? "rgba(125,211,252,0.52)" : "rgba(37,99,235,0.50)");
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. 3D Beacons & Non-Overlapping Floating Pills (depth-sorted back-to-front, with YOU ALWAYS strictly on top!)
    //    Always show YOU, the active step's REAL target landmark (highlighted amber-orange), and the final destination pin!
    const projNodes = sc.pts.map((pt, idx) => ({ pt, idx, p: proj(pt.wx, pt.wy, pt.wz) }))
      .filter(x => x.p && (!isFps || x.idx === focusStartIdx || x.idx === focusEndIdx || x.idx === sc.pts.length - 1));
    projNodes.sort((a, b) => {
      const aOrig = !sc.arrived && (isFps ? (a.idx === focusStartIdx) : (a.idx === hereIdx));
      const bOrig = !sc.arrived && (isFps ? (b.idx === focusStartIdx) : (b.idx === hereIdx));
      if (aOrig !== bOrig) return aOrig ? 1 : -1; // Always paint YOU strictly LAST so co-located Escalator/Lift nodes never cover YOU!
      return b.p.depth - a.p.depth;
    });
    // Reserve top floating banner, right-rail FABs, bottom floating dock & all 3D pin dots so 3D pills NEVER overlap pins or HUD!
    const rightSafePad = W < 640 ? 64 : 94;
    const placedLabels = slabLabelBoxes.concat([
      { x: 0, y: 24, w: W },
      { x: isRtl3d ? 0 : Math.max(0, W - rightSafePad), y: H * 0.5, w: rightSafePad }
    ]);
    if (isPersonalScene && !isFps){
      projNodes.forEach(({ pt, idx, p }) => {
        if (!p) return;
        const isPinNd = idx === hereIdx || idx === sc.pts.length - 1 || idx === focusEndIdx || !pt.isCorridor;
        if (isPinNd) placedLabels.push({ x: p.sx - 11, y: p.sy - 2, w: 22 });
      });
      if (sc.parkSpot3d){
        const pp0 = proj(sc.parkSpot3d.wx, sc.parkSpot3d.wy + 0.008, sc.parkSpot3d.wz);
        if (pp0) placedLabels.push({ x: pp0.sx - 12, y: pp0.sy - 2, w: 24 });
      }
    }
    projNodes.forEach(({ pt, idx, p }) => {
      const isOrig = !sc.arrived && (isFps ? (idx === focusStartIdx) : (idx === hereIdx));
      const isTgt = idx === sc.pts.length - 1;
      const isFocusLandmark = idx === focusEndIdx && !isOrig && !isTgt && (!pt.isCorridor || isFps);
      const ringPulse = 0.5 + 0.5 * Math.sin(tSec * 4.2 + (isTgt ? 1.5 : 0));

      if (isOrig){
        // Google Maps–style 3D Navigation Arrow Puck at YOU (outer radar pulse + raised white puck + directional blue chevron!)
        const puckR = isFps ? 15.5 : 12.5;
        const puckEll = Math.max(0.46, Math.min(0.82, Math.abs(sinP) * 1.15));
        const puckCol = coneAligned ? "#10B981" : "#1D63ED";
        const puckHalo = coneAligned
          ? ("rgba(16,185,129," + (0.28 + 0.32 * ringPulse).toFixed(2) + ")")
          : ("rgba(59,130,246," + (0.30 + 0.32 * ringPulse).toFixed(2) + ")");
        ctx.save();
        // Soft radar accuracy pulse halo
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, puckR * (1.45 + 0.45 * ringPulse), puckR * puckEll * (1.45 + 0.45 * ringPulse), 0, 0, Math.PI * 2);
        ctx.fillStyle = coneAligned ? "rgba(16,185,129,0.14)" : "rgba(59,130,246,0.16)";
        ctx.fill();
        ctx.strokeStyle = puckHalo;
        ctx.lineWidth = 2;
        ctx.stroke();
        // Soft drop shadow beneath puck
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy + 3.2, puckR * 1.05, puckR * puckEll * 1.05, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fill();
        // Pure white raised 3D puck disc
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, puckR, puckR * puckEll, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.strokeStyle = coneAligned ? "#6EE7B7" : "#93C5FD";
        ctx.lineWidth = 2.2;
        ctx.stroke();
        // Project forward heading vector onto screen so the navigation chevron ALWAYS points accurately down the corridor!
        const pFwd = proj(pt.wx + Math.sin(coneBrg) * 0.18, pt.wy, pt.wz + Math.cos(coneBrg) * 0.18);
        const scrAng = pFwd ? Math.atan2(pFwd.sy - p.sy, pFwd.sx - p.sx) : (-Math.PI * 0.5);
        ctx.translate(p.sx, p.sy);
        ctx.rotate(scrAng + Math.PI * 0.5);
        const aSz = isFps ? 9.5 : 7.6;
        ctx.beginPath();
        ctx.moveTo(0, -aSz);
        ctx.lineTo(aSz * 0.72, aSz * 0.78);
        ctx.lineTo(0, aSz * 0.34);
        ctx.lineTo(-aSz * 0.72, aSz * 0.78);
        ctx.closePath();
        ctx.fillStyle = puckCol;
        ctx.fill();
        ctx.restore();
      } else if (isTgt){
        const pinTop = { sx: p.sx, sy: p.sy - 19 };
        ctx.strokeStyle = sc.arrived
          ? ("rgba(34,197,94," + (0.28 + 0.4 * ringPulse).toFixed(2) + ")")
          : ("rgba(220,38,38," + (0.28 + 0.4 * ringPulse).toFixed(2) + ")");
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(p.sx, p.sy, 12 + 7 * ringPulse, 6 + 3.5 * ringPulse, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = sc.arrived ? "#22C55E" : "#EF4444";
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(p.sx, p.sy); ctx.lineTo(pinTop.sx, pinTop.sy + 6); ctx.stroke();
        ctx.fillStyle = sc.arrived ? "#16A34A" : "#DC2626";
        ctx.beginPath(); ctx.arc(pinTop.sx, pinTop.sy, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (!pt.isCorridor || isFocusLandmark){
        if (isPersonalScene && !isFps){
          // Crisp 3D grounded arrival waypoint disc + numbered step badge (violet for upcoming, vibrant orange for active focus)
          const wpR = isFocusLandmark ? 8.8 : 7.4;
          const wpCol = isFocusLandmark ? "#F97316" : "#7C3AED";
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(p.sx, p.sy + 2.2, wpR * 1.15, wpR * 0.58, 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(15,23,42,0.28)";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(p.sx, p.sy - 2, wpR, 0, Math.PI * 2);
          ctx.fillStyle = wpCol;
          ctx.fill();
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = 2.0;
          ctx.stroke();
          if (pt.wayIdx){
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "800 8.8px 'Geist','Lato',sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(pt.wayIdx), p.sx, p.sy - 1.6);
          }
          ctx.restore();
        } else {
          ctx.fillStyle = isFocusLandmark ? "#F97316" : (pt.role === "connector" ? "#38BDF8" : "#F59E0B");
          ctx.beginPath(); ctx.arc(p.sx, p.sy, isFocusLandmark ? 6.0 : 4.2, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = isFocusLandmark ? "#FFFFFF" : (isDark3d ? "#0F172A" : "#FFFFFF");
          ctx.lineWidth = isFocusLandmark ? 2.0 : 1.3;
          ctx.stroke();
        }
      }

      const isPersonalWaypointLbl = Boolean(isPersonalScene && !isFps && !isOrig && !isTgt && !isFocusLandmark && !pt.isCorridor && pt.label && pt.label !== "YOU");
      const isUserViaLbl = Boolean(!isPersonalScene && !isFps && !isOrig && !isTgt && !isFocusLandmark && pt.isUserVia && pt.label);
      const showLbl = isOrig || isTgt || isFocusLandmark || isPersonalWaypointLbl || isUserViaLbl;
      if (showLbl){
        const flExitTag = (povIsVertStep && isFocusLandmark && isFinite(focusToFl))
          ? ((focusToFl === 0 ? "Fl G" : (focusToFl > 0 ? ("Fl " + focusToFl) : ("B" + Math.abs(focusToFl)))) + " · Exit")
          : "";
        const focusLbl = (isFocusLandmark && sc.focusTargetLabel) ? sc.focusTargetLabel : "";
        let txt = isOrig ? "YOU" : (flExitTag || focusLbl || pt.label || "Next");
        ctx.font = (isOrig || isTgt ? "500 10.5px" : "400 9.8px") + " 'Roboto','Geist','Lato',sans-serif";
        const dotPad = isTgt ? 10 : 0;
        const maxPillW = Math.max(96, W - rightSafePad - 28);
        let tw = ctx.measureText(txt).width + 13 + dotPad;
        if (tw > maxPillW && txt.length > 8){
          while (txt.length > 6 && (ctx.measureText(txt + "…").width + 13 + dotPad) > maxPillW) txt = txt.slice(0, -1);
          txt = txt.trimEnd() + "…";
          tw = ctx.measureText(txt).width + 13 + dotPad;
        }
        let lx = Math.max(14, Math.min(W - tw - rightSafePad, p.sx - tw * 0.5));
        let ly = Math.max(topSafeY, Math.min(botSafeY, isTgt ? p.sy - 36 : (isOrig ? p.sy + 24 : p.sy - 22)));
        const collidesAt = (cx, cy) => placedLabels.some(o => cx < (o.x + o.w + 5) && (cx + tw + 5) > o.x && Math.abs(cy - o.y) < 21);
        if (collidesAt(lx, ly)){
          const cands = [
            [lx, ly - 22], [lx, ly + 22], [lx, ly - 44], [lx, ly + 44],
            [Math.min(W - tw - rightSafePad, lx + tw * 0.65), ly], [Math.max(14, lx - tw * 0.65), ly],
            [Math.min(W - tw - rightSafePad, lx + tw * 0.65), ly - 22], [Math.max(14, lx - tw * 0.65), ly + 22]
          ];
          for (const [cx, cy] of cands){
            const clx = Math.max(14, Math.min(W - tw - rightSafePad, cx));
            const cly = Math.max(topSafeY, Math.min(botSafeY, cy));
            if (!collidesAt(clx, cly)){ lx = clx; ly = cly; break; }
          }
        }
        ly = Math.max(topSafeY, Math.min(botSafeY, ly));
        placedLabels.push({ x: lx, y: ly, w: tw });
        // Delicate leader line connecting frosted waypoint pill back to its 3D pin when nudged
        if (isPersonalWaypointLbl && Math.hypot((lx + tw * 0.5) - p.sx, ly - p.sy) > 16){
          ctx.save();
          ctx.strokeStyle = isDark3d ? "rgba(167,139,250,0.52)" : "rgba(124,58,237,0.42)";
          ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.moveTo(p.sx, p.sy - 2); ctx.lineTo(lx + tw * 0.5, ly); ctx.stroke();
          ctx.restore();
        }
        const connMetaLow = (String(pt.category || "") + " " + String(pt.edgeKind || "") + " " + String(txt || "")).toLowerCase();
        const isLiftPill = !isTgt && !isOrig && !isPersonalWaypointLbl && /\b(lift|lifts|elevator|elevators)\b/.test(connMetaLow);
        const isEscPill = !isTgt && !isOrig && !isPersonalWaypointLbl && !isLiftPill && /\bescalator/.test(connMetaLow);
        const isStairPill = !isTgt && !isOrig && !isPersonalWaypointLbl && !isLiftPill && !isEscPill && /\bstairs?|staircase/.test(connMetaLow);
        ctx.fillStyle = isTgt
          ? (sc.arrived ? "rgba(22,163,74,0.96)" : "rgba(220,38,38,0.96)")
          : (isOrig ? "rgba(20,108,82,0.96)"
            : (isPersonalWaypointLbl
                ? (isDark3d ? "rgba(15,23,42,0.92)" : "rgba(255,255,255,0.95)")
                : (isLiftPill ? "rgba(124,58,237,0.96)"
                  : (isEscPill ? "rgba(13,148,136,0.96)"
                    : (isStairPill ? "rgba(217,119,6,0.96)" : "rgba(234,88,12,0.95)")))));
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lx, ly - 9.5, tw, 19, 9.5);
        else ctx.rect(lx, ly - 9.5, tw, 19);
        ctx.fill();
        ctx.strokeStyle = isTgt
          ? (sc.arrived ? "rgba(134,239,172,0.78)" : "rgba(254,202,202,0.78)")
          : (isOrig ? "rgba(110,231,183,0.75)"
            : (isPersonalWaypointLbl
                ? (isDark3d ? "rgba(167,139,250,0.68)" : "rgba(124,58,237,0.44)")
                : (isLiftPill ? "rgba(221,214,254,0.85)"
                  : (isEscPill ? "rgba(153,246,228,0.85)"
                    : (isStairPill ? "rgba(253,230,138,0.85)" : "rgba(253,186,116,0.82)")))));
        ctx.lineWidth = isPersonalWaypointLbl ? 1.2 : 1;
        ctx.stroke();
        if (isTgt){
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.arc(lx + 9, ly, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = isPersonalWaypointLbl ? (isDark3d ? "#F8FAFC" : "#1E293B") : "#FFFFFF";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, lx + (tw + dotPad) * 0.5, ly - 0.5);
      }
    });

    // 7.4 Live GPS / PDR Step Progress Pulse
    const liveGpsSnap3d = (state.liveGpsRouteSnap && state.liveGpsRouteSnap.ok && state.liveGpsRouteSnap.snapped && (Date.now() - (state.liveGpsRouteSnap.at || 0)) <= 30000) ? state.liveGpsRouteSnap : null;
    const hasPdrProg3d = Boolean(wf3d.pdrActive && wf3d.pdrMeters > 0.5);
    if ((liveGpsSnap3d || hasPdrProg3d) && !sc.arrived && fEndNode && fpsOrig && Math.hypot(fEndNode.wx - fpsOrig.wx, fEndNode.wz - fpsOrig.wz) > 0.03){
      const actStepObj = (state.wfSteps || [])[Math.min(state.wfActiveStepIdx || 0, Math.max(0, (state.wfSteps || []).length - 1))];
      const stepTotM = Math.max(4, Number((actStepObj && actStepObj.meters) || 20));
      const pFrac = (liveGpsSnap3d && isFinite(liveGpsSnap3d.remainingStepM) && String((actStepObj && actStepObj.floor) || "U0").toUpperCase() === "U0")
        ? Math.min(0.96, Math.max(0, 1 - (liveGpsSnap3d.remainingStepM / stepTotM)))
        : Math.min(0.96, Math.max(0, wf3d.pdrMeters / stepTotM));
      const pWx = fpsOrig.wx + (fEndNode.wx - fpsOrig.wx) * pFrac;
      const pWy = fpsOrig.wy + (fEndNode.wy - fpsOrig.wy) * pFrac;
      const pWz = fpsOrig.wz + (fEndNode.wz - fpsOrig.wz) * pFrac;
      const pp = proj(pWx, pWy + 0.012, pWz);
      if (pp){
        const pulseR = 10 + 4 * Math.sin((nowTs % 1100) / 1100 * Math.PI * 2);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pp.sx, pp.sy, pulseR, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(56,189,248,0.28)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pp.sx, pp.sy, 6.2, 0, Math.PI * 2);
        ctx.fillStyle = "#0EA5E9";
        ctx.fill();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7.5 Shortlink Personal Arrival Extras in 3D:
    //     - Separate cobalt-blue 3D 'P' Recommended Parking beacon (strictly independent from walking ribbon!)
    //     - Independent map-only landmarks (teal grounded pins + frosted pills)
    //     - Subtle leg-distance micro-badges along short walking segments
    if (isPersonalScene && !isFps){
      const drawPersonal3dPin = (sp3, bgCol, borderCol, glyphTxt, pillText) => {
        const pp = proj(sp3.wx, sp3.wy + 0.008, sp3.wz);
        if (!pp) return;
        const isP = Boolean(glyphTxt);
        const r = isP ? 10.5 : 5.6;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(pp.sx, pp.sy + 2.4, r * 1.15, r * 0.54, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(15,23,42,0.28)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pp.sx, pp.sy - 2, r, 0, Math.PI * 2);
        ctx.fillStyle = bgCol;
        ctx.fill();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2;
        ctx.stroke();
        if (glyphTxt){
          ctx.fillStyle = "#FFFFFF";
          ctx.font = "900 10.5px 'Geist','Lato',sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(glyphTxt, pp.sx, pp.sy - 1.5);
        }
        ctx.font = "700 9.4px 'Geist','Lato',sans-serif";
        let drawPillTxt = String(pillText || "");
        const maxPinPillW = Math.max(96, W - rightSafePad - 28);
        let tw = ctx.measureText(drawPillTxt).width + 14;
        if (tw > maxPinPillW && drawPillTxt.length > 10){
          while (drawPillTxt.length > 8 && (ctx.measureText(drawPillTxt + "…").width + 14) > maxPinPillW) drawPillTxt = drawPillTxt.slice(0, -1);
          drawPillTxt = drawPillTxt.trimEnd() + "…";
          tw = ctx.measureText(drawPillTxt).width + 14;
        }
        let lx = Math.max(14, Math.min(W - tw - rightSafePad, pp.sx - tw * 0.5));
        let ly = Math.max(topSafeY, Math.min(botSafeY, pp.sy + (isP ? 20 : -19)));
        const hitsAt = (cx, cy) => placedLabels.some(o => cx < (o.x + o.w + 5) && (cx + tw + 5) > o.x && Math.abs(cy - o.y) < 20);
        if (hitsAt(lx, ly)){
          const cands = [[lx, pp.sy - 21], [lx, pp.sy + 22], [pp.sx + r + 8, pp.sy], [pp.sx - r - 8 - tw, pp.sy]];
          for (const [cx, cy] of cands){
            const clx = Math.max(14, Math.min(W - tw - rightSafePad, cx));
            const cly = Math.max(topSafeY, Math.min(botSafeY, cy));
            if (!hitsAt(clx, cly)){ lx = clx; ly = cly; break; }
          }
        }
        if (!hitsAt(lx, ly)){
          placedLabels.push({ x: lx, y: ly, w: tw });
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.0;
          ctx.beginPath(); ctx.moveTo(pp.sx, pp.sy - 2); ctx.lineTo(lx + tw * 0.5, ly); ctx.stroke();
          ctx.fillStyle = isDark3d ? "rgba(15,23,42,0.92)" : "rgba(255,255,255,0.95)";
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(lx, ly - 8.5, tw, 17, 8.5);
          else ctx.rect(lx, ly - 8.5, tw, 17);
          ctx.fill();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.fillStyle = isDark3d ? (isP ? "#BFDBFE" : "#E2E8F0") : (isP ? "#1E3A8A" : "#0F172A");
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(drawPillTxt, lx + tw * 0.5, ly - 0.3);
        }
        ctx.restore();
      };
      if (sc.parkSpot3d){
        const pDistStr = sc.parkSpot3d.distToTargetM > 0 ? (typeof fmtDist === "function" ? fmtDist(sc.parkSpot3d.distToTargetM) : (sc.parkSpot3d.distToTargetM + "m")) : "";
        const pLbl = sc.parkSpot3d.label + (pDistStr && sc.parkSpot3d.label.length <= 22 ? (" · ~" + pDistStr) : "");
        drawPersonal3dPin(sc.parkSpot3d, "#1D4ED8", isDark3d ? "rgba(96,165,250,0.68)" : "rgba(29,78,216,0.48)", "P", pLbl);
      }
      if (Array.isArray(sc.indepSpots3d)){
        for (const isp of sc.indepSpots3d){
          drawPersonal3dPin(isp, isp.isMapOnly ? "#0D9488" : "#7C3AED", isp.isMapOnly ? "rgba(13,148,136,0.50)" : "rgba(124,58,237,0.45)", "", isp.label);
        }
      }
      // Crisp micro distance chips along horizontal segments (e.g. "5 m", "7 m")
      ctx.save();
      ctx.font = "700 8.6px 'Source Code Pro',monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const ch of horizChains){
        for (const sg of ch.segs){
          const segPx = Math.hypot(sg.pB.sx - sg.pA.sx, sg.pB.sy - sg.pA.sy);
          const realM = Math.round(Math.hypot(sg.b.mx - sg.a.mx, sg.b.mz - sg.a.mz));
          if (segPx < 54 || realM < 2) continue;
          const midX = (sg.pA.sx + sg.pB.sx) * 0.5;
          const midY = (sg.pA.sy + sg.pB.sy) * 0.5;
          const nx = -(sg.pB.sy - sg.pA.sy) / segPx;
          const ny = (sg.pB.sx - sg.pA.sx) / segPx;
          const chipTxt = typeof fmtDist === "function" ? fmtDist(realM) : (realM + " m");
          const cw = ctx.measureText(chipTxt).width + 8;
          const cx = midX + nx * 13 - cw * 0.5;
          const cy = midY + ny * 13;
          if (cx < 16 || cx + cw > W - rightSafePad - 6 || cy < topSafeY + 8 || cy > botSafeY - 8) continue;
          if (placedLabels.some(o => cx < (o.x + o.w + 4) && (cx + cw + 4) > o.x && Math.abs(cy - o.y) < 16)) continue;
          placedLabels.push({ x: cx, y: cy, w: cw });
          ctx.fillStyle = isDark3d ? "rgba(15,23,42,0.84)" : "rgba(255,255,255,0.90)";
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(cx, cy - 7, cw, 14, 7);
          else ctx.rect(cx, cy - 7, cw, 14);
          ctx.fill();
          ctx.strokeStyle = ch.tier === "focus" ? "rgba(249,115,22,0.55)" : (isDark3d ? "rgba(148,163,184,0.34)" : "rgba(100,116,139,0.28)");
          ctx.lineWidth = 0.9;
          ctx.stroke();
          ctx.fillStyle = ch.tier === "focus" ? (isDark3d ? "#FDBA74" : "#C2410C") : (isDark3d ? "#CBD5E1" : "#475569");
          ctx.fillText(chipTxt, cx + cw * 0.5, cy);
        }
      }
      ctx.restore();
    }

    // 8. Turn-Landmark Spotlight Pills + Muted Nearby Shop Labels
    // Always highlight the 1 to 2 named storefronts beside the active turn; keep unrelated background labels muted on single-floor/POV views
    if (!isPersonalScene && sc.floorLandmarks && sc.floorLandmarks.get){
      const turnLmsRaw = Array.isArray(wf3d.activeTurnLandmarks) ? wf3d.activeTurnLandmarks : [];
      const turnTokens = turnLmsRaw.map(s => String(s || "").trim().toLowerCase()).filter(s => s.length >= 2);
      const isTurnMatch = nm => {
        if (!nm || !turnTokens.length) return false;
        const low = String(nm).trim().toLowerCase();
        return turnTokens.some(t => low === t || (t.length >= 3 && (low.includes(t) || t.includes(low))));
      };
      const allowBgShops = Boolean(isFps || renderFlList.length <= 1);
      if (allowBgShops || turnTokens.length > 0){
        const youScrPt = orig ? proj(orig.wx, orig.wy, orig.wz) : null;
        const labelFlList = focusFromFl === focusToFl ? [focusFromFl] : [focusFromFl, focusToFl];
        let drawnShops = 0;
        let drawnTurnLms = 0;
        const maxShopLabels = W < 540 ? 3 : 5;
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (let li = 0; li < labelFlList.length && drawnShops < maxShopLabels; li++){
          const lFl = labelFlList[li];
          const lmsRaw = sc.floorLandmarks.get(lFl);
          const ly3d = sc.flYMap.get(lFl);
          if (!Array.isArray(lmsRaw) || !isFinite(ly3d)) continue;
          // Prioritize active turn landmarks before background storefronts
          const lms = lmsRaw.slice().sort((a, b) => (isTurnMatch(b.name) ? 1 : 0) - (isTurnMatch(a.name) ? 1 : 0));
          for (let k = 0; k < lms.length && drawnShops < maxShopLabels; k++){
            const lm = lms[k];
            const isTurn = isTurnMatch(lm.name) && drawnTurnLms < 2;
            if (!isTurn && !allowBgShops) continue;
            const sp = proj(lm.wx, ly3d + 0.008, lm.wz);
            if (!sp) continue;
            if (youScrPt && Math.hypot(sp.sx - youScrPt.sx, sp.sy - youScrPt.sy) < (isTurn ? 34 : 42)) continue;
            ctx.font = isTurn
              ? "700 10.5px 'Roboto','Geist','Lato',sans-serif"
              : ((isDark3d ? "500 10px" : "500 9.5px") + " 'Roboto','Geist','Lato',sans-serif");
            const tw = ctx.measureText(lm.name).width + (isTurn ? 16 : 8);
            const lx = sp.sx - tw * 0.5;
            const ly = sp.sy;
            if (lx < 14 || (lx + tw) > (W - rightSafePad - 8) || ly < (topSafeY + 10) || ly > (botSafeY - 12)) continue;
            const hits = placedLabels.some(o => lx < (o.x + o.w + 6) && (lx + tw + 6) > o.x && Math.abs(ly - o.y) < (isTurn ? 20 : 18));
            if (hits) continue;
            placedLabels.push({ x: lx, y: ly, w: tw });
            if (isTurn){
              const ph = 18;
              ctx.fillStyle = isDark3d ? "rgba(30,41,59,0.94)" : "rgba(255,251,235,0.96)";
              ctx.beginPath();
              if (ctx.roundRect) ctx.roundRect(lx, ly - ph * 0.5, tw, ph, 9);
              else ctx.rect(lx, ly - ph * 0.5, tw, ph);
              ctx.fill();
              ctx.strokeStyle = isDark3d ? "rgba(251,191,36,0.88)" : "rgba(217,119,6,0.82)";
              ctx.lineWidth = 1.3;
              ctx.stroke();
              ctx.fillStyle = isDark3d ? "#FEF3C7" : "#92400E";
              ctx.fillText(lm.name, sp.sx, ly);
              drawnTurnLms++;
            } else {
              ctx.lineWidth = isDark3d ? 3.0 : 2.6;
              ctx.lineJoin = "round";
              ctx.strokeStyle = isDark3d ? "rgba(7,13,25,0.88)" : "rgba(248,250,252,0.88)";
              ctx.strokeText(lm.name, sp.sx, ly);
              ctx.fillStyle = isDark3d ? "rgba(203,213,225,0.68)" : "rgba(51,65,85,0.62)";
              ctx.fillText(lm.name, sp.sx, ly);
            }
            drawnShops++;
          }
        }
        ctx.restore();
      }
    }

    const nextGen = wf3d.loopGen;
    wf3d.rafId = requestAnimationFrame(t => { if (nextGen === wf3d.loopGen) renderWf3dFrame(t); });
  }

  function startWf3dLoop(){
    stopWf3dLoop();
    const myGen = ++wf3d.loopGen;
    wf3d.rafId = requestAnimationFrame(t => { if (myGen === wf3d.loopGen) renderWf3dFrame(t); });
  }
  if (typeof document !== "undefined"){
    document.addEventListener("visibilitychange", () => {
      if (document.hidden){
        if (wf3d.rafId !== null){ cancelAnimationFrame(wf3d.rafId); wf3d.rafId = null; }
      } else if ($("wayfind-modal") && $("wayfind-modal").classList.contains("show") && wf3d.scene && !isWfMapLibreMode()){
        startWf3dLoop();
      }
    });
  }
  function stopWf3dLoop(){
    wf3d.loopGen = (wf3d.loopGen || 0) + 1;
    if (wf3d.rafId !== null){ cancelAnimationFrame(wf3d.rafId); wf3d.rafId = null; }
    wf3d.lastDrawAt = 0;
    const cv = $("wf-3d-canvas");
    if (cv && (!$("wayfind-modal") || !$("wayfind-modal").classList.contains("show")) && (cv.width > 1 || cv.height > 1)){
      cv.width = 1;
      cv.height = 1;
    }
  }
  let wf3dHintTimer = null;
  function syncWf3dRecenterUI(){
    const recBtn = $("wf-3d-recenter");
    const inMapNav = wf3d.mode === "map2d" || isWfMapLibrePov();
    const zoomed = Math.abs((wf3d.targetZoom || 1) - 1) > 0.03;
    const panned = Math.hypot(wf3d.targetPanX || 0, wf3d.targetPanZ || 0) > 0.03 || Math.abs(wf3d.targetPanY || 0) > 0.03;
    const inPreview = state.wfPreviewStepIdx >= 0;
    const showRec = inMapNav
      ? Boolean(wf3d.map2dMoved || inPreview)
      : Boolean(wf3d.userOrbited || zoomed || panned || inPreview || wf3d.inspectFloor !== null);
    if (recBtn) recBtn.classList.toggle("show", showRec);
    if ($("wf-3d-zoom-in")) $("wf-3d-zoom-in").disabled = inMapNav ? false : ((wf3d.targetZoom || 1) >= (wf3d.maxZoom || 2.0) - 0.02);
    if ($("wf-3d-zoom-out")) $("wf-3d-zoom-out").disabled = inMapNav ? false : ((wf3d.targetZoom || 1) <= (wf3d.minZoom || 0.78) + 0.02);
  }
  function setCfabNeedleRot(el, deg){
    if (!el || typeof deg !== "number" || !Number.isFinite(deg)) return;
    const norm = ((deg % 360) + 360) % 360;
    let next = norm;
    if (typeof el._contRotDeg === "number" && Number.isFinite(el._contRotDeg)){
      const prevNorm = ((el._contRotDeg % 360) + 360) % 360;
      const delta = ((norm - prevNorm + 540) % 360) - 180;
      next = el._contRotDeg + delta;
    }
    el._contRotDeg = next;
    el.style.transform = "rotate(" + next.toFixed(1) + "deg)";
  }
  function bindWf2dMapListeners(){
    const map = getMap();
    if (!map || map._wf2dListenersBound) return;
    map._wf2dListenersBound = true;
    const markMoved = (ev) => {
      if (isWfMapLibreMode() && $("wayfind-modal") && $("wayfind-modal").classList.contains("show") && ev && ev.originalEvent){
        if (typeof stopWfWalkPreview === "function") stopWfWalkPreview();
        wf3d.map2dMoved = true;
        syncWf3dRecenterUI();
      }
    };
    map.on("dragstart", markMoved);
    map.on("zoomstart", markMoved);
    map.on("rotatestart", markMoved);
    map.on("pitchstart", markMoved);
    map.on("rotate", () => {
      if (isWfMapLibreMode() && $("wf-cfab-needle") && typeof map.getBearing === "function"){
        const targetDeg = -map.getBearing();
        const dKey = targetDeg.toFixed(1);
        if (wf3d.lastCfabDeg !== dKey){
          wf3d.lastCfabDeg = dKey;
          setCfabNeedleRot($("wf-cfab-needle"), targetDeg);
        }
      }
    });
  }
  // A phone held sideways has the guide panels on one half of the screen and the map on the other
  function isWfSideLayout(){
    return Boolean(window.matchMedia && window.matchMedia("(min-width:560px) and (max-width:919px) and (max-height:500px)").matches);
  }
  function syncWfHudLayout(){
    const modalEl = $("wayfind-modal");
    if (!modalEl || !modalEl.classList.contains("show")) return;
    const moreOpen = Boolean($("wf-more") && $("wf-more").open);
    const reanchorOpen = Boolean($("wf-reanchor-pop") && !$("wf-reanchor-pop").hidden);
    const infoOpen = Boolean($("wf-info-drawer") && !$("wf-info-drawer").hidden);
    const arrivedOpen = Boolean($("wf-arrived-next") && $("wf-arrived-next").classList.contains("show"));
    modalEl.classList.toggle("wf-sheet-expanded", moreOpen || reanchorOpen || infoOpen || arrivedOpen);
    const topOv = modalEl.querySelector(".wf-top-overlay");
    const botFt = modalEl.querySelector(".wf-foot");
    const cv = $("wf-3d-canvas");
    const cvRect = cv ? cv.getBoundingClientRect() : null;
    const topBottom = topOv ? Math.round(topOv.getBoundingClientRect().bottom) : 0;
    const botTop = botFt ? Math.round(botFt.getBoundingClientRect().top) : 0;
    if (topOv){
      const topH = Math.max(88, topBottom);
      modalEl.style.setProperty("--wf-top-h", topH + "px");
      document.documentElement.style.setProperty("--wf-top-h", topH + "px");
    }
    if (botFt){
      const botH = Math.max(88, Math.round(window.innerHeight - botTop));
      modalEl.style.setProperty("--wf-bot-h", botH + "px");
      document.documentElement.style.setProperty("--wf-bot-h", botH + "px");
    }
    wf3d.hudRects = {
      w: Math.max(260, Math.round((cvRect && cvRect.width) || window.innerWidth || 380)),
      h: Math.max(180, Math.round((cvRect && cvRect.height) || window.innerHeight || 224)),
      top: topBottom,
      bot: botTop,
      side: isWfSideLayout()
    };
  }
  window.addEventListener("resize", () => {
    syncWfHudLayout();
    if ($("wayfind-modal") && $("wayfind-modal").classList.contains("show") && isWfMapLibreMode()){
      const map = getMap();
      try { if (map) map.resize(); } catch (_) {}
      if (!wf3d.map2dMoved) syncWf2dNavCamera();
    }
  });
  if ($("wf-more")){
    const wfMoreEl = $("wf-more");
    const syncWfMoreToggleUI = () => {
      const isOpen = Boolean(wfMoreEl.open);
      const lbl = $("wf-more-tog-lbl");
      if (lbl) {
        const tWfLbl = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
        lbl.setAttribute("data-i18n", isOpen ? "wf_hide" : "wf_show");
        lbl.textContent = isOpen ? tWfLbl("wf_hide", "Hide") : tWfLbl("wf_show", "Show");
      }
      const sum = wfMoreEl.querySelector("summary");
      if (sum) sum.setAttribute("aria-expanded", isOpen ? "true" : "false");
    };
    wfMoreEl.addEventListener("toggle", () => {
      if ($("wf-more").open && typeof toggleWfReanchor === "function") toggleWfReanchor(false);
      syncWfMoreToggleUI();
      requestAnimationFrame(syncWfHudLayout);
    });
    syncWfMoreToggleUI();
    // Intuitive mobile swipe-up to expand / swipe-down to hide on the Steps & options drawer handle/header
    const wfMoreSum = wfMoreEl.querySelector("summary");
    if (wfMoreSum){
      let _wfSwY = null;
      let _wfSwMoved = false;
      wfMoreSum.addEventListener("touchstart", ev => {
        if (!ev.touches || ev.touches.length !== 1) return;
        _wfSwY = ev.touches[0].clientY;
        _wfSwMoved = false;
      }, { passive: true });
      wfMoreSum.addEventListener("touchmove", ev => {
        if (_wfSwY === null || !ev.touches || !ev.touches.length) return;
        const dy = ev.touches[0].clientY - _wfSwY;
        if (Math.abs(dy) >= 24){
          _wfSwMoved = true;
          if (dy < -24 && !wfMoreEl.open) wfMoreEl.open = true;
          else if (dy > 24 && wfMoreEl.open) wfMoreEl.open = false;
          _wfSwY = null;
        }
      }, { passive: true });
      wfMoreSum.addEventListener("touchend", ev => {
        _wfSwY = null;
        if (_wfSwMoved){
          ev.preventDefault();
          _wfSwMoved = false;
        }
      });
    }
    const wfMoreBody = wfMoreEl.querySelector(".wf-more-body");
    if (wfMoreBody){
      let _wfBodyY = null;
      wfMoreBody.addEventListener("touchstart", ev => {
        if (!wfMoreEl.open || wfMoreBody.scrollTop > 2 || !ev.touches || ev.touches.length !== 1){ _wfBodyY = null; return; }
        _wfBodyY = ev.touches[0].clientY;
      }, { passive: true });
      wfMoreBody.addEventListener("touchmove", ev => {
        if (_wfBodyY === null || !ev.touches || !ev.touches.length) return;
        const dy = ev.touches[0].clientY - _wfBodyY;
        if (dy > 44 && wfMoreBody.scrollTop <= 2){
          wfMoreEl.open = false;
          _wfBodyY = null;
        }
      }, { passive: true });
      wfMoreBody.addEventListener("touchend", () => { _wfBodyY = null; }, { passive: true });
    }
    // Tapping outside on the live map / 3D canvas while Steps & options is open collapses it smoothly
    const wfWrapTap = $("wf-3d-wrap");
    if (wfWrapTap){
      let _tapDownPos = null;
      wfWrapTap.addEventListener("pointerdown", ev => {
        if (!wfMoreEl.open) { _tapDownPos = null; return; }
        if (ev.target && ev.target.closest("button,a,input,label,.wf-3d-hud-tr,.wf-bottom-hud-bar")) { _tapDownPos = null; return; }
        _tapDownPos = { x: ev.clientX, y: ev.clientY };
      }, { passive: true });
      wfWrapTap.addEventListener("pointerup", ev => {
        if (!_tapDownPos || !wfMoreEl.open) { _tapDownPos = null; return; }
        const moved = Math.hypot(ev.clientX - _tapDownPos.x, ev.clientY - _tapDownPos.y);
        _tapDownPos = null;
        if (moved < 10) wfMoreEl.open = false;
      }, { passive: true });
    }
  }

  // For each stop, the closest point on the path [lon, lat] that is not before the previous stop: { seg, lat, lon }
  function placeStopsOnPath(stops, path){
    if (!Array.isArray(stops) || !stops.length || !Array.isArray(path) || path.length < 2) return [];
    const mLon = Math.cos(path[0][1] * Math.PI / 180);
    let fromSeg = 0, fromT = 0;
    return stops.map(st => {
      let best = null;
      for (let k = fromSeg; k < path.length - 1; k++){
        const ax = path[k][0], ay = path[k][1];
        const dx = path[k + 1][0] - ax, dy = path[k + 1][1] - ay;
        const len2 = dx * dx * mLon * mLon + dy * dy;
        let t = len2 ? ((st.lon - ax) * dx * mLon * mLon + (st.lat - ay) * dy) / len2 : 0;
        t = Math.max(k === fromSeg ? fromT : 0, Math.min(1, t));
        const lat = ay + dy * t, lon = ax + dx * t;
        const d = CP.haversineMeters(st.lat, st.lon, lat, lon);
        if (!best || d < best.d - 0.01) best = { seg: k, t, lat, lon, d };
      }
      if (!best) best = { seg: fromSeg, t: fromT, lat: path[fromSeg][1], lon: path[fromSeg][0], d: 0 };
      fromSeg = best.seg;
      fromT = best.t;
      return best;
    });
  }

  function getWf2dStepBearing(step, stops){
    const calcBrg = (a, b) => {
      if (!a || !b || !isFinite(a.lat) || !isFinite(a.lon) || !isFinite(b.lat) || !isFinite(b.lon)) return null;
      if (CP.haversineMeters(a.lat, a.lon, b.lat, b.lon) < 1.5) return null;
      const lat1 = a.lat * Math.PI / 180, lat2 = b.lat * Math.PI / 180;
      const dLon = (b.lon - a.lon) * Math.PI / 180;
      const y = Math.sin(dLon) * Math.cos(lat2);
      const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
      return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    };
    const stepsArr = state.wfSteps || [];
    const probeStep = (st) => {
      if (!st || !stops.length) return null;
      const s0 = Math.max(0, Math.min(stops.length - 1, st.startStopIdx || 0));
      const s1 = Math.max(s0, Math.min(stops.length - 1, isFinite(st.endStopIdx) ? st.endStopIdx : s0));
      const p0 = stops[s0], pEnd = stops[s1];
      // Prefer the dominant step vector (start -> end of step) so 2D Heading-Up puts A at bottom and step target straight UP!
      // unless the walk sets off in a clearly different direction: then the first direction counts.
      if (p0 && pEnd && CP.haversineMeters(p0.lat, p0.lon, pEnd.lat, pEnd.lon) >= 8){
        const bDom = calcBrg(p0, pEnd);
        let bFirst = null;
        for (let k = s0 + 1; k < s1 && bFirst === null; k++){
          if (CP.haversineMeters(p0.lat, p0.lon, stops[k].lat, stops[k].lon) >= 4) bFirst = calcBrg(p0, stops[k]);
        }
        if (bDom !== null) return (bFirst !== null && Math.abs(((bFirst - bDom + 540) % 360) - 180) > 45) ? bFirst : bDom;
      }
      for (let k = s0 + 1; k <= s1; k++){
        const d = CP.haversineMeters(p0.lat, p0.lon, stops[k].lat, stops[k].lon);
        if (d >= 4 || k === s1){
          const b = calcBrg(p0, stops[k]);
          if (b !== null) return b;
        }
      }
      return calcBrg(st.fromPt, st.toPt);
    };
    let brg = probeStep(step);
    if (brg === null && step && stepsArr.length){
      const curI = stepsArr.indexOf(step);
      for (let j = curI + 1; j < stepsArr.length && brg === null; j++) brg = probeStep(stepsArr[j]);
      for (let j = curI - 1; j >= 0 && brg === null; j--) brg = probeStep(stepsArr[j]);
    }
    if (brg === null && stops.length >= 2) brg = calcBrg(stops[0], stops[stops.length - 1]);
    return brg !== null ? brg : 0;
  }

  function syncWf3dDropPill(stepOverride){
    const pill = $("wf-3d-drop-pill");
    const txtEl = $("wf-3d-drop-txt");
    if (!pill) return;
    const steps = state.wfSteps || [];
    const liveIdx = state.wfActiveStepIdx || 0;
    const isArrived = liveIdx >= steps.length && state.wfPreviewStepIdx < 0;
    const showIdx = state.wfPreviewStepIdx >= 0 ? state.wfPreviewStepIdx : Math.min(liveIdx, Math.max(0, steps.length - 1));
    const step = stepOverride || steps[showIdx] || null;
    const isVert = Boolean(step && (step.kind === "lift" || step.kind === "escalator" || step.kind === "stairs" || step.kind === "ramp") && step.floor && step.destFloor && step.floor !== step.destFloor);
    const shouldShow = Boolean(!isArrived && isVert && isWfMapLibreMode());
    pill.hidden = !shouldShow;
    if (!shouldShow) return;
    pill.classList.toggle("is-escalator", step.kind === "escalator");
    pill.classList.toggle("is-stairs", step.kind === "stairs");
    const verb = step.deltaFloors < 0 ? "3D Floor Drop" : "3D Floor Climb";
    if (txtEl) txtEl.textContent = verb + " · " + shortFloorPill(step.floor) + " → " + shortFloorPill(step.destFloor);
  }

  function computeClosedFormNavZoom(spanM, centerLat, availW, availH, isPovMap, isPersonalShort){
    const cosLat = Math.max(0.25, Math.cos((Number(centerLat) || 0) * Math.PI / 180));
    const mPerPxAtZ0 = 156543.03392 * cosLat;
    const minDim = Math.max(160, Math.min(availW || 360, availH || 360));
    const effSpanM = Math.max(isPersonalShort ? 8 : 16, Number(spanM) || 16);
    const margin = isPersonalShort ? (isPovMap ? 1.55 : 1.45) : (isPovMap ? 1.70 : 1.55);
    const rawZ = Math.log2((mPerPxAtZ0 * minDim) / (effSpanM * margin));
    if (!isFinite(rawZ)) return isPovMap ? 19.2 : 18.8;
    const maxZ = isPersonalShort ? (isPovMap ? 20.2 : 20.0) : (isPovMap ? 19.5 : 19.2);
    const minZ = effSpanM <= 45 ? (isPovMap ? 18.6 : 18.3)
      : (effSpanM <= 120 ? (isPovMap ? 17.9 : 17.6)
      : (effSpanM <= 350 ? (isPovMap ? 17.2 : 16.9)
      : (effSpanM <= 1200 ? 15.6 : 13.5)));
    return Math.max(minZ, Math.min(maxZ, rawZ));
  }

  function syncWf2dNavCamera(stepOverride){
    const map = getMap();
    if (!hasActiveMapLibreLayer() || !map) return;
    bindWf2dMapListeners();
    syncWfHudLayout();
    const isPovMap = isWfMapLibrePov();
    const targetPitch = isPovMap ? 54 : 0;
    const steps = state.wfSteps || [];
    const stops = state.wfStops || [];
    const isArrivedNav = Boolean(steps.length > 0 && state.wfActiveStepIdx >= steps.length && state.wfPreviewStepIdx < 0);
    const showIdx = state.wfPreviewStepIdx >= 0 ? state.wfPreviewStepIdx : Math.min(state.wfActiveStepIdx || 0, Math.max(0, steps.length - 1));
    const step = stepOverride || steps[showIdx] || null;
    if (isArrivedNav && state.savedTarget && state.savedTarget.floor && getActiveIndoorPack()){
      setIndoorFloor(state.savedTarget.floor);
    } else if (step && (step.floor || step.destFloor) && getActiveIndoorPack()){
      const isVert = step.kind === "lift" || step.kind === "stairs" || step.kind === "escalator" || step.kind === "ramp";
      setIndoorFloor(isVert ? (step.floor || step.destFloor) : (step.destFloor || step.floor));
    } else if (getActiveIndoorPack()){
      if (step && (step.isOutdoor || step.kind === "outdoor") && String(state.indoorFloor || "U0").toUpperCase() !== "U0"){
        setIndoorFloor("U0");
      } else {
        syncIndoorMapView();
      }
    }
    updateMapOverlays(false);
    const isMobNav = window.innerWidth < 920;
    const mapCanvasEl = map.getCanvas ? map.getCanvas() : null;
    const mapW = Math.max(260, (mapCanvasEl && mapCanvasEl.clientWidth) || window.innerWidth || 380);
    const mapH = Math.max(240, (mapCanvasEl && mapCanvasEl.clientHeight) || window.innerHeight || 600);
    const maxTotalVPad = Math.max(120, Math.round(mapH * 0.56));
    const topOv = document.querySelector("#wayfind-modal .wf-top-overlay");
    const botFt = document.querySelector("#wayfind-modal .wf-foot");
    let topPad = topOv ? Math.min(220, Math.max(96, Math.round(topOv.getBoundingClientRect().bottom + (isMobNav ? 12 : 18)))) : (isMobNav ? 150 : 176);
    let botPad = botFt ? Math.min(200, Math.max(92, Math.round(window.innerHeight - botFt.getBoundingClientRect().top + (isMobNav ? 12 : 18)))) : (isMobNav ? 120 : 165);
    if (topPad + botPad > maxTotalVPad){
      const scaleP = maxTotalVPad / (topPad + botPad);
      topPad = Math.max(48, Math.round(topPad * scaleP));
      botPad = Math.max(48, Math.round(botPad * scaleP));
    }
    let leftPad = isMobNav ? 24 : 48;
    let rightPad = isMobNav ? 64 : 86;
    if (isWfSideLayout()){
      const sideW = Math.round(mapW * 0.52) + 12;
      const isRtl = document.documentElement.dir === "rtl";
      topPad = 54; botPad = 24;
      leftPad = isRtl ? 24 : sideW;
      rightPad = isRtl ? sideW : 24;
    }
    const padObj = { top: topPad, bottom: botPad, left: leftPad, right: rightPad };
    const availW = Math.max(160, mapW - leftPad - rightPad);
    const availH = Math.max(160, mapH - topPad - botPad);

    const actNavPk = getActiveIndoorPack();
    const isPersonalShortNav = Boolean(actNavPk && (actNavPk.sector === "personal_arrival" || isLandmarkOnlyPack(actNavPk)));
    // Arrival close-up: keep destination pin clear AND preserve surrounding building/shop context (never zoom into a blank white patch!)
    if (isArrivedNav && state.savedTarget && isFinite(state.savedTarget.lon) && isFinite(state.savedTarget.lat)){
      const arrBrg = wf3d.map2dNorthUp ? 0 : (isFinite(wf3d.map2dBearing) ? wf3d.map2dBearing : getWf2dStepBearing(step, stops));
      let arrCtrLon = state.savedTarget.lon;
      let arrCtrLat = state.savedTarget.lat;
      const prevArrPt = (stops.length >= 2) ? stops[stops.length - 2] : (step && step.fromPt);
      if (prevArrPt && isFinite(prevArrPt.lon) && isFinite(prevArrPt.lat)){
        const dPrev = CP.haversineMeters(prevArrPt.lat, prevArrPt.lon, arrCtrLat, arrCtrLon);
        if (dPrev >= 6 && dPrev <= 55){
          arrCtrLon = arrCtrLon * 0.72 + prevArrPt.lon * 0.28;
          arrCtrLat = arrCtrLat * 0.72 + prevArrPt.lat * 0.28;
        }
      }
      wf3d.map2dMoved = false;
      try {
        map.easeTo({
          center: [arrCtrLon, arrCtrLat],
          zoom: isPersonalShortNav ? (isPovMap ? 19.6 : 19.8) : (isPovMap ? 18.35 : 18.55),
          bearing: arrBrg,
          pitch: isPovMap ? 44 : 0,
          padding: padObj,
          duration: 500
        });
      } catch (_) {}
      if ($("wf-cfab-needle")){
        const dKey = (-arrBrg).toFixed(1);
        wf3d.lastCfabDeg = dKey;
        setCfabNeedleRot($("wf-cfab-needle"), -arrBrg);
      }
      syncWf3dRecenterUI();
      syncWf3dDropPill(null);
      return;
    }

    let coords = [];
    let stepStartPt = null;
    let stepEndPt = null;
    if (step && stops.length){
      const s0 = Math.max(0, Math.min(stops.length - 1, step.startStopIdx || 0));
      const s1 = Math.max(s0, Math.min(stops.length - 1, isFinite(step.endStopIdx) ? step.endStopIdx : s0));
      stepStartPt = stops[s0] || step.fromPt || null;
      stepEndPt = stops[s1] || step.toPt || null;
      for (let k = s0; k <= s1; k++){
        const p = stops[k];
        if (p && isFinite(p.lon) && isFinite(p.lat)) coords.push([p.lon, p.lat]);
      }
      // In Tilted 2.5D Chase POV, short horizontal legs (< 28 m) softly factor in the next same-floor waypoint for framing zoom
      if (isPovMap && coords.length >= 2 && s1 + 1 < stops.length){
        const pStart = stops[s0], pEnd = stops[s1], pAhead = stops[s1 + 1];
        const legSpanM = CP.haversineMeters(pStart.lat, pStart.lon, pEnd.lat, pEnd.lon);
        const sameFlAhead = pAhead && String(pAhead.floor || "U0").toUpperCase() === String(pEnd.floor || "U0").toUpperCase();
        if (legSpanM < 28 && sameFlAhead && isFinite(pAhead.lon) && isFinite(pAhead.lat) && CP.haversineMeters(pStart.lat, pStart.lon, pAhead.lat, pAhead.lon) <= 90){
          coords.push([pAhead.lon, pAhead.lat]);
        }
      }
    }
    if (!coords.length && state.savedTarget && isFinite(state.savedTarget.lon) && isFinite(state.savedTarget.lat)){
      coords.push([state.savedTarget.lon, state.savedTarget.lat]);
    }
    if (!coords.length) return;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    coords.forEach(c => {
      if (c[0] < minLon) minLon = c[0]; if (c[0] > maxLon) maxLon = c[0];
      if (c[1] < minLat) minLat = c[1]; if (c[1] > maxLat) maxLat = c[1];
    });
    const spanM = CP.haversineMeters(minLat, minLon, maxLat, maxLon);
    // Heading-Up Map Navigation (2D flat pitch: 0 | Tilted 2.5D Chase POV pitch: 54 with extruded 3D shops!)
    // Always use closed-form zoom + map.easeTo() (NEVER map.fitBounds with pitch > 0, which can underflow zoom to city scale!).
    const stepBrg = getWf2dStepBearing(step, stops);
    wf3d.map2dBearing = stepBrg;
    const targetBearing = wf3d.map2dNorthUp ? 0 : stepBrg;
    wf3d.map2dMoved = false;
    const hasStepPair = Boolean(stepStartPt && stepEndPt && isFinite(stepStartPt.lon) && isFinite(stepStartPt.lat) && isFinite(stepEndPt.lon) && isFinite(stepEndPt.lat));
    const stepPairM = hasStepPair ? CP.haversineMeters(stepStartPt.lat, stepStartPt.lon, stepEndPt.lat, stepEndPt.lon) : 0;
    let targetCenter = [(minLon + maxLon) * 0.5, (minLat + maxLat) * 0.5];
    if (spanM < 4 || spanM > 5000){
      targetCenter = coords[0];
    } else if (isPovMap && hasStepPair && stepPairM >= 4){
      // Forward-biased chase center (42% down the active step) naturally frames YOU in the lower view looking straight ahead!
      targetCenter = [
        stepStartPt.lon * 0.58 + stepEndPt.lon * 0.42,
        stepStartPt.lat * 0.58 + stepEndPt.lat * 0.42
      ];
    }
    const targetZoom = spanM > 5000
      ? 16.5
      : (spanM < 8
          ? (isPersonalShortNav ? (isPovMap ? 20.1 : 19.9) : (isPovMap ? 19.3 : 19.0))
          : computeClosedFormNavZoom(spanM, targetCenter[1], availW, availH, isPovMap, isPersonalShortNav));
    try {
      map.easeTo({
        center: targetCenter,
        zoom: targetZoom,
        bearing: targetBearing,
        pitch: targetPitch,
        padding: padObj,
        duration: 500
      });
    } catch (_) {}
    if ($("wf-cfab-needle")){
      const dKey = (-targetBearing).toFixed(1);
      wf3d.lastCfabDeg = dKey;
      setCfabNeedleRot($("wf-cfab-needle"), -targetBearing);
    }
    if ($("wf-3d-compass-fab")){
      $("wf-3d-compass-fab").classList.toggle("is-north-up", Boolean(wf3d.map2dNorthUp));
      const cTitle = wf3d.map2dNorthUp ? "North-Up active · Tap to align to walking route" : "Heading-Up · Tap for North-Up";
      $("wf-3d-compass-fab").title = cTitle;
      $("wf-3d-compass-fab").setAttribute("aria-label", cTitle);
    }
    syncWf3dRecenterUI();
    syncWf3dDropPill(step);
  }
  function applyWf3dScreenPan(dxPx, dyPx){
    if (wf3d.mode === "map2d" || isWfMapLibrePov() || !wf3d.scene) return false;
    const maxP = getWf3dMaxPan(wf3d.targetZoom || 1);
    if (maxP <= 0) return false;
    const cv = $("wf-3d-canvas");
    const rect = cv ? cv.getBoundingClientRect() : { width: 360, height: 240 };
    const W = Math.max(260, rect.width || 360), H = Math.max(180, rect.height || 240);
    const baseDist = wf3d.mode === "fps" ? 2.1 : 3.65;
    const focal = Math.min(W, H) * 1.48 * Math.max(0.78, wf3d.zoom || 1);
    const scale = Math.max(40, focal / baseDist);
    const cosY = Math.cos(wf3d.yaw), sinY = Math.sin(wf3d.yaw);
    const sinP = Math.max(0.28, Math.sin(wf3d.pitch));
    const multiFl = Boolean(wf3d.scene && wf3d.scene.flList && wf3d.scene.flList.length > 1);
    const dvx = dxPx / scale;
    const dvz = -dyPx / (scale * sinP);
    const dCx = -(dvx * cosY + dvz * sinY);
    const dCz = dvx * sinY - dvz * cosY;
    const next = clampWf3dPan((wf3d.targetPanX || 0) + dCx, (wf3d.targetPanZ || 0) + dCz, wf3d.targetZoom || 1);
    wf3d.targetPanX = next.x;
    wf3d.targetPanZ = next.z;
    if (multiFl){
      // Gently allow vertical screen-shift on multi-floor venues so users can slide tall upper floors clear of the top banner!
      wf3d.targetPanY = clampWf3dPanY((wf3d.targetPanY || 0) + (dyPx / Math.max(180, H)) * 0.72);
    }
    wf3d.userPanned = true;
    try { sessionStorage.setItem("istep_3d_orbited", "1"); } catch (e) {}
    if ($("wf-3d-hint")) $("wf-3d-hint").classList.remove("show");
    syncWf3dRecenterUI();
    return true;
  }
  function setWf3dZoom(nextZ){
    const map = getMap();
    if (isWfMapLibreMode()){
      if (map && state.mapReady){
        const dz = (Number(nextZ) || 1) >= (wf3d.targetZoom || 1) ? 1 : -1;
        if (dz > 0) map.zoomIn({ duration: 240 });
        else map.zoomOut({ duration: 240 });
        wf3d.map2dMoved = true;
        syncWf3dRecenterUI();
      }
      return;
    }
    const prevZ = wf3d.targetZoom || 1;
    const zMin = wf3d.minZoom || 0.78, zMax = wf3d.maxZoom || 2.0;
    wf3d.targetZoom = Math.max(zMin, Math.min(zMax, Number(nextZ) || 1));
    wf3d.userZoomed = Math.abs(wf3d.targetZoom - 1) > 0.03;
    if (wf3d.mode === "orbit" && !wf3d.userPanned && wf3d.targetZoom > prevZ && prevZ <= 1.06){
      const mid = getWf3dActiveStepMid();
      const cl = clampWf3dPan(mid.x, mid.z, wf3d.targetZoom);
      wf3d.targetPanX = cl.x;
      wf3d.targetPanZ = cl.z;
    } else {
      const cl = clampWf3dPan(wf3d.targetPanX, wf3d.targetPanZ, wf3d.targetZoom);
      wf3d.targetPanX = cl.x;
      wf3d.targetPanZ = cl.z;
    }
    if (wf3d.userZoomed){
      try { sessionStorage.setItem("istep_3d_orbited", "1"); } catch (e) {}
      if ($("wf-3d-hint")) $("wf-3d-hint").classList.remove("show");
    }
    syncWf3dRecenterUI();
  }
  function showWf3dBriefHint(customTxt){
    const hint = $("wf-3d-hint");
    if (!hint) return;
    if (wf3dHintTimer){ clearTimeout(wf3dHintTimer); wf3dHintTimer = null; }
    if ((wf3d.mode === "map2d" || isWfMapLibrePov()) && !customTxt){
      hint.classList.remove("show");
      return;
    }
    if (customTxt){
      hint.textContent = customTxt;
      hint.classList.add("show");
      wf3dHintTimer = setTimeout(() => { hint.classList.remove("show"); }, 2200);
      return;
    }
    const allowAutoHint = document.body.classList.contains("is-owner-tools") || new URLSearchParams(location.search).has("demo");
    if (!allowAutoHint){ hint.classList.remove("show"); return; }
    let alreadyKnows = false;
    try { alreadyKnows = sessionStorage.getItem("istep_3d_orbited") === "1"; } catch (e) {}
    if (alreadyKnows || wf3d.userOrbited){
      hint.classList.remove("show");
      return;
    }
    const tHint = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
    hint.textContent = wf3d.mode === "fps"
      ? tHint("wf_fps_hint", "↔ Drag to look · 2-finger/right-drag to pan")
      : tHint("wf_orbit_zoom_hint", "↔ Drag to orbit · 2-finger/right-drag to pan");
    hint.classList.add("show");
    wf3dHintTimer = setTimeout(() => { hint.classList.remove("show"); }, 2500);
  }
  function setWf3dMode(mode, opts){
    const o = opts || {};
    const prevWasMapPassThrough = (wf3d.mode === "map2d") || isWfMapLibrePov();
    const nextMode = mode === "map2d" ? "map2d" : (mode === "fps" ? "fps" : "orbit");
    wf3d.mode = nextMode;
    if (o.user) wf3d.userPickedMode = true;
    wf3d.userOrbited = false;
    wf3d.userPanned = false;
    wf3d.inspectFloor = null;
    if (typeof resetWfPdrStepCounter === "function") resetWfPdrStepCounter(true);
    wf3d.userZoomed = false;
    wf3d.map2dMoved = false;
    wf3d.targetZoom = 1;
    wf3d.targetPanX = 0;
    wf3d.targetPanY = 0;
    wf3d.targetPanZ = 0;
    const is2d = wf3d.mode === "map2d";
    const isPovMap = isWfMapLibrePov();
    const isMapPassThrough = is2d || isPovMap;
    const wfModalEl = $("wayfind-modal");
    const shouldCrossFade = Boolean(wfModalEl && wfModalEl.classList.contains("show") && prevWasMapPassThrough !== isMapPassThrough);
    if (shouldCrossFade){
      wfModalEl.classList.add("wf-mode-fade");
      if (wf3d._modeFadeTimer) clearTimeout(wf3d._modeFadeTimer);
    }
    if (wfModalEl){
      wfModalEl.classList.toggle("is-nav-2d", isMapPassThrough);
      wfModalEl.classList.toggle("is-nav-pov", isPovMap);
    }
    if (shouldCrossFade){
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if ($("wayfind-modal")) $("wayfind-modal").classList.remove("wf-mode-fade");
      }));
      wf3d._modeFadeTimer = setTimeout(() => {
        if ($("wayfind-modal")) $("wayfind-modal").classList.remove("wf-mode-fade");
      }, 260);
    }
    if ($("wf-card")) $("wf-card").classList.toggle("is-nav-2d", isMapPassThrough);
    document.body.classList.toggle("has-wayfind-2d", isMapPassThrough);
    if ($("wf-3d-map2d")) $("wf-3d-map2d").classList.toggle("active", is2d);
    if ($("wf-3d-orbit")) $("wf-3d-orbit").classList.toggle("active", wf3d.mode === "orbit");
    if ($("wf-3d-fps")) $("wf-3d-fps").classList.toggle("active", wf3d.mode === "fps");
    if ($("wf-3d-mode-lbl")) {
      const mKey = is2d ? "wf_mode_2d" : (wf3d.mode === "fps" ? "wf_mode_pov" : "wf_mode_3d");
      const mLbl = (I18N && typeof I18N.t === "function") ? I18N.t(mKey) : "";
      $("wf-3d-mode-lbl").textContent = (mLbl && mLbl !== mKey) ? mLbl : (is2d ? "Map" : (wf3d.mode === "fps" ? "Walk" : "Floors"));
    }
    if (isMapPassThrough){
      stopWf3dLoop();
      if (hasActiveMapLibreLayer() && getActiveIndoorPack()) syncIndoorMapView();
      if (!o.skipCamera && hasActiveMapLibreLayer()) syncWf2dNavCamera();
    } else {
      if (wf3d.mode === "orbit"){
        wf3d.targetYaw = (wf3d.scene && isFinite(wf3d.scene.nextBrg)) ? wf3d.scene.nextBrg : wf3d.autoYaw;
        wf3d.targetPitch = (wf3d.scene && wf3d.scene.flList.length > 1) ? 0.37 : 0.52;
      } else if (wf3d.scene){
        wf3d.targetYaw = wf3d.scene.nextBrg;
        wf3d.targetPitch = (wf3d.scene.flList && wf3d.scene.flList.length > 1) ? 0.34 : 0.38;
      }
      // Snap immediately to user's forward 3D POV when entering the 3D canvas from 2D/MapLibre POV (no disorienting spin!)
      if (prevWasMapPassThrough){
        wf3d.yaw = wf3d.targetYaw;
        wf3d.pitch = wf3d.targetPitch;
      }
      if ($("wayfind-modal") && $("wayfind-modal").classList.contains("show")) startWf3dLoop();
    }
    if ($("wf-3d-compass-fab")){
      const nUp = Boolean(isWfMapLibreMode() && wf3d.map2dNorthUp);
      $("wf-3d-compass-fab").classList.toggle("is-north-up", nUp);
      const cTitle = isWfMapLibreMode()
        ? (nUp ? "North-Up active · Tap to align to walking route" : "Heading-Up · Tap for North-Up")
        : "Align 3D view to walking direction";
      $("wf-3d-compass-fab").title = cTitle;
      $("wf-3d-compass-fab").setAttribute("aria-label", cTitle);
    }
    syncWf3dRecenterUI();
    syncWf3dDropPill();
    if (typeof updateWayfindCompass === "function") updateWayfindCompass();
    wf3d.inspectFloor = null;
    syncWfSatFabState();
    showWf3dBriefHint();
    requestAnimationFrame(syncWfHudLayout);
    setTimeout(syncWfHudLayout, 80);
  }
  function syncWfSatFabState(){
    const btn = $("wf-sat-fab");
    if (!btn) return;
    const isSatOn = state.layer === "sat" || state.layer === "gsat";
    const offlineOnly = Boolean(state.offlinePack);
    const inAbstract3d = !(wf3d.mode === "map2d" || isWfMapLibrePov());
    btn.classList.toggle("is-hidden-3d", inAbstract3d);
    btn.classList.toggle("active", isSatOn && !offlineOnly);
    btn.setAttribute("aria-pressed", isSatOn && !offlineOnly ? "true" : "false");
    btn.disabled = offlineOnly;
    btn.title = offlineOnly
      ? "Satellite unavailable in offline map pack"
      : (isSatOn ? "Switch to Street map" : "Switch to Satellite imagery");
  }
  if ($("wf-sat-fab")) $("wf-sat-fab").addEventListener("click", () => {
    if (state.offlinePack){
      toast("Satellite imagery unavailable in offline pack mode");
      return;
    }
    const wantSat = state.layer !== "sat" && state.layer !== "gsat";
    const isGoogleNow = state.layer === "gmap" || state.layer === "gsat";
    const nextLayer = isGoogleNow ? (wantSat ? "gsat" : "gmap") : (wantSat ? "sat" : "street");
    setLayer(nextLayer);
    if (wantSat && wf3d.mode === "orbit" && hasActiveMapLibreLayer()){
      setWf3dMode("fps", { user: true });
    }
    syncWfSatFabState();
    showWf3dBriefHint(wantSat ? "Satellite view" : "Street map");
  });
  if ($("wf-3d-map2d")) $("wf-3d-map2d").addEventListener("click", () => setWf3dMode("map2d", { user: true }));
  if ($("wf-3d-orbit")) $("wf-3d-orbit").addEventListener("click", () => setWf3dMode("orbit", { user: true }));
  if ($("wf-3d-fps")) $("wf-3d-fps").addEventListener("click", () => setWf3dMode("fps", { user: true }));
  if ($("wf-3d-drop-pill")) $("wf-3d-drop-pill").addEventListener("click", () => setWf3dMode("orbit", { user: true }));
  if ($("wf-3d-compass-fab")) $("wf-3d-compass-fab").addEventListener("click", () => {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function"){
      DeviceOrientationEvent.requestPermission().catch(() => {});
    }
    if (isWfMapLibreMode()){
      wf3d.map2dNorthUp = !wf3d.map2dNorthUp;
      $("wf-3d-compass-fab").classList.toggle("is-north-up", wf3d.map2dNorthUp);
      const cTitle = wf3d.map2dNorthUp ? "North-Up active · Tap to align to walking route" : "Heading-Up · Tap for North-Up";
      $("wf-3d-compass-fab").title = cTitle;
      $("wf-3d-compass-fab").setAttribute("aria-label", cTitle);
      syncWf2dNavCamera();
      const modePrefix = isWfMapLibrePov() ? "POV" : "2D Map";
      showWf3dBriefHint(wf3d.map2dNorthUp ? (modePrefix + " · North-Up") : (modePrefix + " · Heading-Up"));
      return;
    }
    setWf3dMode(wf3d.mode);
  });
  if ($("wf-3d-recenter")) $("wf-3d-recenter").addEventListener("click", () => {
    wf3d.inspectFloor = null;
    if (state.wfPreviewStepIdx >= 0){
      state.wfPreviewStepIdx = -1;
      renderWayfindStep(true);
    }
    if (isWfMapLibreMode()){
      wf3d.map2dNorthUp = false;
      syncWf2dNavCamera();
      return;
    }
    setWf3dMode(wf3d.mode === "orbit" ? "orbit" : "fps");
  });
  if ($("wf-sf-badge")) $("wf-sf-badge").addEventListener("click", () => {
    const moreEl = $("wf-more");
    if (moreEl){
      moreEl.open = true;
      const sfEl = $("wf-stepfree");
      if (sfEl) setTimeout(() => { try { sfEl.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {} }, 50);
    }
  });
  if ($("wf-3d-zoom-in")) $("wf-3d-zoom-in").addEventListener("click", () => {
    const map = getMap();
    if (isWfMapLibreMode()){
      if (map && state.mapReady){ map.zoomIn({ duration: 240 }); wf3d.map2dMoved = true; syncWf3dRecenterUI(); }
      return;
    }
    setWf3dZoom((wf3d.targetZoom || 1) * 1.22);
  });
  if ($("wf-3d-zoom-out")) $("wf-3d-zoom-out").addEventListener("click", () => {
    const map = getMap();
    if (isWfMapLibreMode()){
      if (map && state.mapReady){ map.zoomOut({ duration: 240 }); wf3d.map2dMoved = true; syncWf3dRecenterUI(); }
      return;
    }
    setWf3dZoom((wf3d.targetZoom || 1) / 1.22);
  });
  if ($("wf-3d-canvas")){
    const c3d = $("wf-3d-canvas");
    const activePointers = new Map();
    let dragDist = 0;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let pinchLastMid = null;
    const getPinchMetrics = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return { dist: 0, mid: null };
      return {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        mid: { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 }
      };
    };
    c3d.addEventListener("contextmenu", ev => { ev.preventDefault(); });
    c3d.addEventListener("pointerdown", ev => {
      if (typeof stopWfWalkPreview === "function") stopWfWalkPreview();
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (activePointers.size === 1){
        const wantsPan = (ev.button === 2 || ev.button === 1 || ev.shiftKey) && wf3d.mode !== "map2d";
        wf3d.dragging = true;
        wf3d.panning = wantsPan;
        wf3d.lastX = ev.clientX;
        wf3d.lastY = ev.clientY;
        dragDist = 0;
      } else if (activePointers.size === 2){
        wf3d.dragging = false;
        wf3d.panning = false;
        const m = getPinchMetrics();
        pinchStartDist = m.dist;
        pinchLastMid = m.mid;
        pinchStartZoom = wf3d.targetZoom || 1;
      }
      try { c3d.setPointerCapture(ev.pointerId); } catch(e){}
    });
    c3d.addEventListener("pointermove", ev => {
      if (!activePointers.has(ev.pointerId)) return;
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (activePointers.size === 2 && pinchStartDist > 10){
        const m = getPinchMetrics();
        if (m.dist > 10){
          setWf3dZoom(pinchStartZoom * (m.dist / pinchStartDist));
        }
        if (m.mid && pinchLastMid && getWf3dMaxPan(wf3d.targetZoom || 1) > 0){
          applyWf3dScreenPan(m.mid.x - pinchLastMid.x, m.mid.y - pinchLastMid.y);
        }
        pinchLastMid = m.mid;
        return;
      }
      if (!wf3d.dragging) return;
      const dx = ev.clientX - wf3d.lastX;
      const dy = ev.clientY - wf3d.lastY;
      wf3d.lastX = ev.clientX;
      wf3d.lastY = ev.clientY;
      dragDist += Math.hypot(dx, dy);
      if (dragDist < 4) return;
      if (wf3d.panning){
        applyWf3dScreenPan(dx, dy);
        return;
      }
      wf3d.userOrbited = true;
      wf3d.yaw -= dx * 0.011;
      wf3d.pitch = Math.max(0.10, Math.min(1.38, wf3d.pitch + dy * 0.009));
      try { sessionStorage.setItem("istep_3d_orbited", "1"); } catch (e) {}
      if ($("wf-3d-hint")) $("wf-3d-hint").classList.remove("show");
      syncWf3dRecenterUI();
    });
    const endDrag = (ev) => {
      const wasTap = Boolean(ev && ev.type === "pointerup" && activePointers.size === 1 && dragDist < 8 && wf3d.mode === "orbit");
      if (ev && activePointers.has(ev.pointerId)) activePointers.delete(ev.pointerId);
      if (activePointers.size < 2){ pinchStartDist = 0; pinchLastMid = null; }
      if (activePointers.size === 1){
        const rem = Array.from(activePointers.values())[0];
        wf3d.lastX = rem.x; wf3d.lastY = rem.y;
        wf3d.dragging = true;
        wf3d.panning = false;
      } else {
        wf3d.dragging = false;
        wf3d.panning = false;
      }
      if (wasTap && typeof handleWf3dSlabTap === "function"){
        const rect = c3d.getBoundingClientRect();
        handleWf3dSlabTap(ev.clientX - rect.left, ev.clientY - rect.top);
      }
    };
    c3d.addEventListener("pointerup", endDrag);
    c3d.addEventListener("pointercancel", endDrag);
    c3d.addEventListener("wheel", ev => {
      if (!wf3d.scene) return;
      ev.preventDefault();
      const factor = Math.exp(-Math.max(-180, Math.min(180, ev.deltaY)) * 0.0014);
      setWf3dZoom((wf3d.targetZoom || 1) * factor);
    }, { passive: false });
    c3d.addEventListener("dblclick", () => {
      setWf3dZoom((wf3d.targetZoom || 1) > 1.25 ? 1 : 1.48);
    });
  }


  function setWf3dExpanded(exp){
    const wfDrag = getWfDrag();
    // 3D Navigation always opens full-screen automatically (no Shrink/Expand toggle); keep state synced cleanly.
    state.wfExpanded = Boolean(exp);
    const modal = $("wayfind-modal"), card = $("wf-card"), clsBtn = $("wf-close");
    if (card){
      card.classList.remove("is-min");
      if (wfDrag && typeof wfDrag.reset === "function") wfDrag.reset();
    }
    if (modal) modal.classList.toggle("is-3d-expanded", state.wfExpanded);
    if (card) card.classList.toggle("is-3d-expanded", state.wfExpanded);
    if (clsBtn){
      clsBtn.title = "Back to 2D map (Esc)";
      clsBtn.setAttribute("aria-label", "Back to 2D map");
    }
    if (wf3d.scene && modal && modal.classList.contains("show") && wf3d.mode !== "map2d" && !isWfMapLibrePov()){
      startWf3dLoop();
    }
  }


  // --- #6. TAPPABLE 3D FLOOR SLABS ---
  function handleWf3dSlabTap(sx, sy){
    if (wf3d.mode !== "orbit" || !wf3d.scene || !Array.isArray(wf3d.slabHitAreas) || !wf3d.slabHitAreas.length) return;
    const ptIn2D = (px, py, poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++){
        const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
        if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
      }
      return inside;
    };
    // Hit-test topmost drawn slab first
    let hit = null;
    for (let i = wf3d.slabHitAreas.length - 1; i >= 0; i--){
      const area = wf3d.slabHitAreas[i];
      if (area && Array.isArray(area.poly) && area.poly.length >= 3 && ptIn2D(sx, sy, area.poly)){
        hit = area; break;
      }
    }
    if (!hit) return;
    if (wf3d.inspectFloor !== null && Math.abs(wf3d.inspectFloor - hit.flVal) < 0.01){
      wf3d.inspectFloor = null;
      wf3d.targetPanY = 0;
      wf3d.targetZoom = 1;
      state.wfPreviewStepIdx = -1;
      renderWayfindStep(false);
      setWfStepStatus("Back to full 3D route overview", "info");
      return;
    }
    wf3d.inspectFloor = hit.flVal;
    wf3d.targetPanY = (hit.y - wf3d.scene.yMid) * 0.72;
    wf3d.targetZoom = Math.max(wf3d.targetZoom || 1, 1.18);
    // Jump preview to the first step on the tapped floor when available
    const steps = state.wfSteps || [];
    const matchIdx = steps.findIndex(st => st && String(st.floor || st.destFloor || "U0").toUpperCase() === hit.flCode);
    if (matchIdx >= 0){
      state.wfPreviewStepIdx = (matchIdx === state.wfActiveStepIdx) ? -1 : matchIdx;
      renderWayfindStep(false);
    }
    setWfStepStatus("Inspecting " + prettyFloorName(hit.flCode) + " · Tap slab again to reset", "info");
  }

  // ZERO-BEACON CORRIDOR-LOCKED LIVE BLUE DOT (GPS RANGE + PDR + COMPASS + TIME PHYSICS + LANDMARK SYNC)
  let _pdrDetector = null;
  let _pdrListenerBound = false;
  let _pdrReverseStreak = 0;
  let _pdrLastAutoAdvAt = 0;
  let _pdrSyncedLandmark = "";
  let _pdrSyncedAt = 0;
  let _pdrSyncedAlongM = 0;
  let _pdrLastProgressNotifyM = 0;

  function getWfPdrState(){
    return {
      active: Boolean(wf3d.pdrActive),
      meters: Number(wf3d.pdrMeters || 0),
      steps: Number(wf3d.pdrSteps || 0),
      syncedLandmark: _pdrSyncedLandmark,
      syncedAt: _pdrSyncedAt,
      syncedAlongM: _pdrSyncedAlongM,
      reverseStreak: _pdrReverseStreak
    };
  }

  function evaluateGpsRangeForPoly(poly){
    if (!poly || !poly.segs || !poly.segs.length) return null;
    if (state.userLat === null || state.userLon === null || !state.userGpsAt) return null;
    const ageMs = Date.now() - state.userGpsAt;
    if (ageMs > 60000) return null;
    const rawAcc = (Number.isFinite(state.userAcc) && state.userAcc > 0) ? state.userAcc : 22;
    if (rawAcc > 80) return null;
    const flUp = String((poly.step && poly.step.floor) || "U0").toUpperCase();
    const isIndoorFloor = Boolean(flUp !== "U0" || (poly.step && poly.step.kind !== "outdoor"));
    const radiusM = Math.max(6, Math.min(80, rawAcc + (isIndoorFloor ? 6 : 0)));
    let bestAlong = 0, bestCross = Infinity;
    for (let i = 0; i < poly.segs.length; i++){
      const sg = poly.segs[i];
      const mLat = 111320;
      const mLon = 111320 * Math.max(0.2, Math.cos(((sg.a.lat + sg.b.lat) * 0.5) * Math.PI / 180));
      const bx = (sg.b.lon - sg.a.lon) * mLon, by = (sg.b.lat - sg.a.lat) * mLat;
      const px = (state.userLon - sg.a.lon) * mLon, py = (state.userLat - sg.a.lat) * mLat;
      const len2 = bx * bx + by * by;
      const t = len2 > 0.01 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
      const d = Math.hypot(px - t * bx, py - t * by);
      if (d < bestCross){
        bestCross = d;
        bestAlong = sg.startM + t * sg.distM;
      }
    }
    const endSeg = poly.segs[poly.segs.length - 1];
    const distToEndM = CP.haversineMeters(state.userLat, state.userLon, endSeg.b.lat, endSeg.b.lon);
    return {
      ageMs,
      rawAcc,
      radiusM,
      alongM: bestAlong,
      crossM: bestCross,
      distToEndM,
      intersects: bestCross <= radiusM + 10
    };
  }

  function getActiveStepPolyline(){
    const steps = state.wfSteps || [];
    const stops = state.wfStops || [];
    const liveIdx = state.wfActiveStepIdx || 0;
    if (!steps.length || liveIdx >= steps.length) return null;
    const step = steps[liveIdx];
    if (!step || step.kind === "lift" || step.kind === "stairs" || step.kind === "escalator" || step.kind === "ramp") return null;
    const s0 = Math.max(0, Math.min(stops.length - 1, step.startStopIdx || 0));
    const s1 = Math.max(s0, Math.min(stops.length - 1, Number.isFinite(step.endStopIdx) ? step.endStopIdx : s0));
    const segPts = [];
    for (let i = s0; i <= s1; i++){
      if (stops[i] && Number.isFinite(stops[i].lat) && Number.isFinite(stops[i].lon)) segPts.push(stops[i]);
    }
    if (segPts.length < 2) return null;
    let totalM = 0;
    const segs = [];
    for (let i = 0; i < segPts.length - 1; i++){
      const a = segPts[i], b = segPts[i + 1];
      const d = CP.haversineMeters(a.lat, a.lon, b.lat, b.lon);
      if (d < 0.3) continue;
      const dLat = (b.lat - a.lat) * Math.PI / 180;
      const dLon = (b.lon - a.lon) * Math.PI / 180;
      const y = Math.sin(dLon) * Math.cos(b.lat * Math.PI / 180);
      const x = Math.cos(a.lat * Math.PI / 180) * Math.sin(b.lat * Math.PI / 180) -
                Math.sin(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.cos(dLon);
      const brg = ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
      segs.push({ a, b, distM: d, startM: totalM, endM: totalM + d, brg });
      totalM += d;
    }
    if (!segs.length) return null;
    return { step, segs, totalM };
  }

  function getWfPdrInterpolatedLatLon(){
    if (!wf3d.pdrActive || !(wf3d.pdrMeters > 0.4)) return null;
    const poly = getActiveStepPolyline();
    if (!poly) return null;
    const clamped = Math.max(0, Math.min(poly.totalM * 0.98, wf3d.pdrMeters));
    for (let i = 0; i < poly.segs.length; i++){
      const sg = poly.segs[i];
      if (clamped <= sg.endM || i === poly.segs.length - 1){
        const f = Math.max(0, Math.min(0.98, (clamped - sg.startM) / Math.max(0.5, sg.distM)));
        return { lat: sg.a.lat + (sg.b.lat - sg.a.lat) * f, lon: sg.a.lon + (sg.b.lon - sg.a.lon) * f, brg: sg.brg, totalM: poly.totalM };
      }
    }
    return null;
  }

  function syncWfPdrToPoint(lat, lon, label){
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    const poly = getActiveStepPolyline();
    if (!poly) return false;
    // Project tapped landmark onto active corridor polyline (1D corridor lock)
    let bestAlong = 0;
    let bestDist = Infinity;
    for (let i = 0; i < poly.segs.length; i++){
      const sg = poly.segs[i];
      const mLat = 111320;
      const mLon = 111320 * Math.max(0.2, Math.cos(((sg.a.lat + sg.b.lat) * 0.5) * Math.PI / 180));
      const ax = 0, ay = 0;
      const bx = (sg.b.lon - sg.a.lon) * mLon, by = (sg.b.lat - sg.a.lat) * mLat;
      const px = (lon - sg.a.lon) * mLon, py = (lat - sg.a.lat) * mLat;
      const len2 = bx * bx + by * by;
      const t = len2 > 0.01 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
      const cx = ax + t * bx, cy = ay + t * by;
      const d = Math.hypot(px - cx, py - cy);
      if (d < bestDist){
        bestDist = d;
        bestAlong = sg.startM + t * sg.distM;
      }
    }
    wf3d.pdrActive = true;
    wf3d.pdrMeters = Math.max(1, Math.min(poly.totalM * 0.96, bestAlong));
    _pdrReverseStreak = 0;
    _pdrSyncedLandmark = String(label || "").trim();
    _pdrSyncedAt = Date.now();
    _pdrSyncedAlongM = wf3d.pdrMeters;
    _pdrLastProgressNotifyM = wf3d.pdrMeters;
    const pPt = getWfPdrInterpolatedLatLon();
    const ym = typeof getLiveYouMarker === "function" ? getLiveYouMarker() : null;
    if (ym && pPt) ym.setLngLat([pPt.lon, pPt.lat]);
    syncWfPdrAndDeadlineMeta();
    const remM = Math.max(0, Math.round(poly.totalM - wf3d.pdrMeters));
    if (typeof setWfStepStatus === "function"){
      setWfStepStatus("📍 Synced at " + (_pdrSyncedLandmark || "landmark") + (remM >= 4 ? (" · ~" + fmtDist(remM) + " left") : " · Turn ahead"), "ok");
    }
    if (typeof onPdrProgress === "function") onPdrProgress(wf3d.pdrMeters, true);
    if (typeof updateMapOverlays === "function") updateMapOverlays(false);
    return true;
  }

  function onPdrDeviceMotion(ev){
    if (!wf3d.pdrActive || !_pdrDetector) return;
    // Pause PDR while high-accuracy outdoor live GPS is actively guiding the dot
    const liveSnap = state.liveGpsRouteSnap;
    if (liveSnap && liveSnap.ok && liveSnap.snapped && !liveSnap.insideRoof && (Date.now() - (liveSnap.at || 0)) <= 12000 && Number.isFinite(state.userAcc) && state.userAcc <= 16){
      return;
    }
    const acc = (ev && (ev.accelerationIncludingGravity || ev.acceleration)) || null;
    if (!acc || !Number.isFinite(acc.x) || !Number.isFinite(acc.y) || !Number.isFinite(acc.z)) return;
    const r = _pdrDetector.pushSample(acc.x, acc.y, acc.z, Date.now());
    if (r && r.stepped){
      const poly = getActiveStepPolyline();
      const strideM = 0.72;
      let deltaM = strideM;
      // Compass alignment guard: if user walks ~180 deg opposite the corridor for 4+ steps, slide dot back cleanly
      const compassFresh = Boolean(state.hasCompass && Number.isFinite(state.heading) && (!state.compassAt || (Date.now() - state.compassAt) <= 8000));
      if (poly && compassFresh){
        const curPos = getWfPdrInterpolatedLatLon() || { brg: poly.segs[0].brg };
        const diff = Math.abs((((curPos.brg - state.heading) % 360) + 540) % 360 - 180);
        if (diff >= 135){
          _pdrReverseStreak++;
          if (_pdrReverseStreak >= 4) deltaM = -strideM;
          else deltaM = 0;
        } else {
          _pdrReverseStreak = 0;
        }
      } else {
        _pdrReverseStreak = 0;
      }
      wf3d.pdrSteps = (wf3d.pdrSteps || 0) + 1;
      const maxM = poly ? poly.totalM : 1000;
      wf3d.pdrMeters = Math.max(0, Math.min(maxM, (wf3d.pdrMeters || 0) + deltaM));
      syncWfPdrAndDeadlineMeta();
      const ym = typeof getLiveYouMarker === "function" ? getLiveYouMarker() : null;
      if (ym){
        const pPt = getWfPdrInterpolatedLatLon();
        if (pPt){
          ym.setLngLat([pPt.lon, pPt.lat]);
          if (typeof updateMapHeadingCone === "function") updateMapHeadingCone();
        }
      }
      if (typeof onPdrProgress === "function" && Math.abs(wf3d.pdrMeters - _pdrLastProgressNotifyM) >= 5){
        _pdrLastProgressNotifyM = wf3d.pdrMeters;
        onPdrProgress(wf3d.pdrMeters, false);
      }
      // Sensor-fused auto-advance: fuses PDR step progress with live GPS uncertainty range, compass heading & walking speed physics
      if (poly && poly.totalM >= 12 && state.wfPreviewStepIdx < 0 && (Date.now() - _pdrLastAutoAdvAt) > 4000){
        const remM = poly.totalM - wf3d.pdrMeters;
        const gpsRange = evaluateGpsRangeForPoly(poly);
        // Gate 1 (GPS Range Veto): if fresh GPS (<=45s, acc<=40m) clearly places user outside turn range, hold auto-advance!
        const gpsVetoesArrival = Boolean(
          gpsRange && gpsRange.ageMs <= 45000 && gpsRange.rawAcc <= 40 &&
          gpsRange.distToEndM > (gpsRange.radiusM + 14)
        );
        // Gate 2 (GPS Range Boost): if fresh GPS range overlaps turn endpoint AND shows forward progress past 45% of leg, widen capture window cleanly (5.5 m -> up to 9 m)
        const gpsConfirmsRange = Boolean(
          gpsRange && gpsRange.ageMs <= 30000 && gpsRange.rawAcc <= 35 &&
          gpsRange.alongM >= poly.totalM * 0.45 &&
          gpsRange.distToEndM <= Math.min(28, gpsRange.radiusM + 6)
        );
        const autoAdvThreshM = gpsConfirmsRange ? (gpsRange.rawAcc <= 18 ? 9.0 : 7.5) : 5.5;
        // Gate 3 (Time & Walking-Speed Physics + Heading Guard): prevent spurious jumps from pocket shaking or facing backward
        const anchorAt = _pdrSyncedAt > (state.wfStepEnteredAt || 0) ? _pdrSyncedAt : (state.wfStepEnteredAt || 0);
        const anchorDist = _pdrSyncedAt > (state.wfStepEnteredAt || 0) ? _pdrSyncedAlongM : 0;
        const elapsedS = anchorAt ? Math.max(0, (Date.now() - anchorAt) / 1000) : 999;
        const maxFastWalkMps = (Number.isFinite(state.userSpeed) && state.userSpeed > 1.2 && state.userSpeed < 3.6) ? (state.userSpeed * 1.25) : 2.6;
        const physicallyPlausible = gpsConfirmsRange || (elapsedS * maxFastWalkMps + 10 >= Math.max(0, poly.totalM - anchorDist));
        const headingBlocked = _pdrReverseStreak > 0;
        if (!gpsVetoesArrival && !headingBlocked && physicallyPlausible && remM <= autoAdvThreshM){
          const steps = state.wfSteps || [];
          const liveIdx = state.wfActiveStepIdx || 0;
          const isLastLeg = liveIdx >= steps.length - 1;
          if (!isLastLeg && typeof onPdrAutoAdvance === "function"){
            _pdrLastAutoAdvAt = Date.now();
            try { if (navigator.vibrate) navigator.vibrate(25); } catch (_) {}
            onPdrAutoAdvance(poly.step);
          }
        }
      }
    }
  }
  function isMobileMotionCapable(){
    if (typeof window === "undefined" || typeof DeviceMotionEvent === "undefined") return false;
    const coarse = Boolean(window.matchMedia && (window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(hover: none)").matches));
    const mobUa = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || "");
    const touchPts = Number((typeof navigator !== "undefined" && navigator.maxTouchPoints) || 0) > 0;
    return Boolean(mobUa || (coarse && touchPts));
  }
  function syncWfPdrAndDeadlineMeta(){
    const btn = $("wf-pdr-btn");
    const hud = $("wf-pdr-hud");
    const txt = $("wf-pdr-txt");
    const mobMotion = isMobileMotionCapable();
    const pdrAllowed = Boolean(mobMotion);
    const hasVisualSync = Boolean(wf3d.pdrActive && wf3d.pdrMeters > 0.4);
    if (!mobMotion && wf3d.pdrActive && !_pdrSyncedLandmark) wf3d.pdrActive = false;
    if (btn){
      btn.hidden = !pdrAllowed;
      btn.classList.toggle("active", Boolean(wf3d.pdrActive && pdrAllowed));
      btn.setAttribute("aria-pressed", (wf3d.pdrActive && pdrAllowed) ? "true" : "false");
    }
    const steps = state.wfSteps || [];
    const liveStep = steps[Math.min(state.wfActiveStepIdx || 0, Math.max(0, steps.length - 1))] || null;
    const isArr = steps.length > 0 && state.wfActiveStepIdx >= steps.length && state.wfPreviewStepIdx < 0;
    if (hud){
      hud.hidden = !Boolean((pdrAllowed && wf3d.pdrActive || hasVisualSync) && !isArr);
      if (!hud.hidden && txt){
        const stepM = Math.max(0, Number((liveStep && liveStep.meters) || 0));
        const remM = Math.max(0, Math.round(stepM - (wf3d.pdrMeters || 0)));
        if (stepM >= 6 && remM <= 3){
          txt.textContent = "👣 Reached turn · Tap Next →";
        } else if (_pdrSyncedLandmark && !(wf3d.pdrSteps > 0)){
          txt.textContent = "📍 At " + _pdrSyncedLandmark + (stepM >= 4 ? (" · ~" + fmtDist(remM) + " left") : "");
        } else {
          txt.textContent = "👣 " + (wf3d.pdrSteps || 0) + " steps" + (stepM >= 4 ? (" · ~" + fmtDist(remM) + " left") : "");
        }
      }
    }
  }
  function autoStartWfPdrIfPermitted(){
    if (_pdrListenerBound || !isMobileMotionCapable()) return false;
    // On Android / non-iOS-prompt browsers, automatically engage corridor-locked step tracking on Start Navigation!
    if (typeof DeviceMotionEvent.requestPermission === "function") return false;
    if (!_pdrDetector && VUX && typeof VUX.createStepCadenceDetector === "function"){
      _pdrDetector = VUX.createStepCadenceDetector({ strideMeters: 0.72 });
    }
    if (_pdrDetector) _pdrDetector.reset();
    if (!wf3d.pdrActive || !_pdrSyncedLandmark){
      wf3d.pdrMeters = 0;
      wf3d.pdrSteps = 0;
      _pdrSyncedLandmark = "";
      _pdrSyncedAt = 0;
      _pdrSyncedAlongM = 0;
      _pdrLastProgressNotifyM = 0;
    }
    _pdrReverseStreak = 0;
    wf3d.pdrActive = true;
    window.addEventListener("devicemotion", onPdrDeviceMotion, { passive: true });
    _pdrListenerBound = true;
    syncWfPdrAndDeadlineMeta();
    return true;
  }
  function resetWfPdrStepCounter(silent){
    wf3d.pdrMeters = 0;
    wf3d.pdrSteps = 0;
    _pdrReverseStreak = 0;
    _pdrSyncedLandmark = "";
    _pdrSyncedAt = 0;
    _pdrSyncedAlongM = 0;
    _pdrLastProgressNotifyM = 0;
    if (_pdrDetector && typeof _pdrDetector.reset === "function") _pdrDetector.reset();
    syncWfPdrAndDeadlineMeta();
    if (typeof updateMapOverlays === "function") updateMapOverlays(false);
    if (!silent) setWfStepStatus("Step counter reset to start of leg", "info");
  }
  function stopWfPdrStepCounter(silent){
    wf3d.pdrActive = false;
    wf3d.pdrMeters = 0;
    wf3d.pdrSteps = 0;
    _pdrReverseStreak = 0;
    _pdrSyncedLandmark = "";
    _pdrSyncedAt = 0;
    _pdrSyncedAlongM = 0;
    _pdrLastProgressNotifyM = 0;
    if (_pdrListenerBound && typeof window !== "undefined"){
      window.removeEventListener("devicemotion", onPdrDeviceMotion);
      _pdrListenerBound = false;
    }
    syncWfPdrAndDeadlineMeta();
    if (typeof updateMapOverlays === "function") updateMapOverlays(false);
    if (!silent) setWfStepStatus("Step Pace paused", "info");
  }
  async function toggleWfPdrStepCounter(){
    if (wf3d.pdrActive){ stopWfPdrStepCounter(false); return; }
    if (!isMobileMotionCapable()){
      setWfStepStatus("Step Pace uses mobile motion sensors. Tap Passing Landmarks above to sync on desktop.", "warn");
      return;
    }
    if (typeof DeviceMotionEvent.requestPermission === "function"){
      try {
        const perm = await DeviceMotionEvent.requestPermission();
        if (perm !== "granted"){ setWfStepStatus("Motion sensor permission declined", "warn"); return; }
      } catch (_) {
        setWfStepStatus("Enable Motion & Orientation in browser settings", "warn");
        return;
      }
    }
    if (!_pdrDetector && VUX && typeof VUX.createStepCadenceDetector === "function"){
      _pdrDetector = VUX.createStepCadenceDetector({ strideMeters: 0.72 });
    }
    if (_pdrDetector) _pdrDetector.reset();
    wf3d.pdrMeters = 0;
    wf3d.pdrSteps = 0;
    _pdrReverseStreak = 0;
    _pdrSyncedLandmark = "";
    _pdrSyncedAt = 0;
    _pdrSyncedAlongM = 0;
    _pdrLastProgressNotifyM = 0;
    wf3d.pdrActive = true;
    if (!_pdrListenerBound){
      window.addEventListener("devicemotion", onPdrDeviceMotion, { passive: true });
      _pdrListenerBound = true;
    }
    syncWfPdrAndDeadlineMeta();
    setWfStepStatus("👣 Corridor-locked Step Pace active — your dot advances as you walk", "ok");
  }
  if ($("wf-pdr-btn")) $("wf-pdr-btn").addEventListener("click", () => { toggleWfPdrStepCounter(); });
  if ($("wf-pdr-hud")) $("wf-pdr-hud").addEventListener("pointerdown", (e) => { e.stopPropagation(); });
  if ($("wf-pdr-reset")) $("wf-pdr-reset").addEventListener("click", (e) => { e.stopPropagation(); resetWfPdrStepCounter(false); });

  let _lastWfSyncRefreshAt = 0;

  function computeDerivedCorridorEnvelope(step, stops){
    if (!step || !Array.isArray(stops)) return null;
    const s0 = Math.max(0, Math.min(stops.length - 1, step.startStopIdx || 0));
    const s1 = Math.max(s0, Math.min(stops.length - 1, Number.isFinite(step.endStopIdx) ? step.endStopIdx : s0));
    const pts = [];
    for (let i = s0; i <= s1; i++){
      if (stops[i] && isFinite(stops[i].lat) && isFinite(stops[i].lon)) pts.push(stops[i]);
    }
    if (pts.length < 2) return null;
    let totalM = 0;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++){
      const a = pts[i], b = pts[i + 1];
      const segM = CP.haversineMeters(a.lat, a.lon, b.lat, b.lon);
      if (segM < 0.3) continue;
      const dLon = (b.lon - a.lon) * Math.PI / 180;
      const p1 = a.lat * Math.PI / 180, p2 = b.lat * Math.PI / 180;
      const brg = ((Math.atan2(Math.sin(dLon) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon)) * 180 / Math.PI) + 360) % 360;
      segs.push({ a, b, distM: segM, startM: totalM, endM: totalM + segM, brg });
      totalM += segM;
    }
    if (!segs.length || totalM < 4) return null;

    const projectLatLon = (lat, lon) => {
      let bestCross = Infinity, bestAlong = 0, bestBrg = segs[0].brg;
      for (let i = 0; i < segs.length; i++){
        const sg = segs[i];
        const mLat = 111320;
        const mLon = 111320 * Math.max(0.2, Math.cos(((sg.a.lat + sg.b.lat) * 0.5) * Math.PI / 180));
        const bx = (sg.b.lon - sg.a.lon) * mLon, by = (sg.b.lat - sg.a.lat) * mLat;
        const px = (lon - sg.a.lon) * mLon, py = (lat - sg.a.lat) * mLat;
        const len2 = bx * bx + by * by;
        const t = len2 > 0.01 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
        const d = Math.hypot(px - t * bx, py - t * by);
        if (d < bestCross){
          bestCross = d;
          bestAlong = sg.startM + t * sg.distM;
          bestBrg = sg.brg;
        }
      }
      return { alongM: bestAlong, crossM: bestCross, segBrg: bestBrg };
    };

    const now = Date.now();
    const flUp = String(step.floor || "U0").toUpperCase();
    const activePack = getActiveIndoorPack();
    const isIndoorStep = Boolean(step.kind !== "outdoor" || flUp !== "U0");

    // 1. Live GPS uncertainty disk projected onto corridor (uses even coarse indoor GPS up to 80 m accuracy!)
    let gps = { valid: false };
    if (state.userLat !== null && state.userLon !== null && state.userGpsAt && (now - state.userGpsAt) <= 60000){
      const rawAcc = (isFinite(state.userAcc) && state.userAcc > 0) ? state.userAcc : 22;
      if (rawAcc <= 80){
        const insideRoof = typeof isPointInsideBuildingRoof === "function" ? isPointInsideBuildingRoof(state.userLat, state.userLon, activePack) : isIndoorStep;
        const radiusM = Math.max(6, Math.min(82, rawAcc + (insideRoof || isIndoorStep ? 6 : 0)));
        const proj = projectLatLon(state.userLat, state.userLon);
        const startPt = segs[0].a;
        const endPt = segs[segs.length - 1].b;
        const distToStartM = CP.haversineMeters(state.userLat, state.userLon, startPt.lat, startPt.lon);
        const distToEndM = CP.haversineMeters(state.userLat, state.userLon, endPt.lat, endPt.lon);
        const intersects = proj.crossM <= (radiusM + 10);
        const effR = radiusM + 6;
        const chordHalf = intersects ? Math.sqrt(Math.max(25, effR * effR - Math.min(effR * effR * 0.9, proj.crossM * proj.crossM))) : 0;
        gps = {
          valid: intersects,
          present: true,
          rawAcc: Math.round(rawAcc),
          radiusM: Math.round(radiusM),
          alongM: proj.alongM,
          crossM: proj.crossM,
          distToStartM,
          distToEndM,
          minAlongM: Math.max(0, proj.alongM - chordHalf),
          maxAlongM: Math.min(totalM, proj.alongM + chordHalf),
          insideRoof,
          contradicts: Boolean(!intersects && rawAcc <= 22 && proj.crossM > radiusM + 16)
        };
      }
    }

    // 2. Corridor-locked PDR step progress & uncertainty interval
    const pdrRaw = getWfPdrState();
    let pdr = { active: false, valid: false, meters: 0, steps: 0, syncedAt: 0, syncedAlongM: 0, reverseStreak: 0 };
    if (pdrRaw && pdrRaw.active && pdrRaw.meters > 0.4){
      const pdrR = Math.max(6, Math.min(26, 5 + pdrRaw.meters * 0.22));
      pdr = {
        active: true,
        valid: true,
        meters: pdrRaw.meters,
        steps: pdrRaw.steps,
        radiusM: pdrR,
        minAlongM: Math.max(0, pdrRaw.meters - pdrR),
        maxAlongM: Math.min(totalM, pdrRaw.meters + pdrR),
        syncedLandmark: pdrRaw.syncedLandmark || "",
        syncedAt: pdrRaw.syncedAt || 0,
        syncedAlongM: pdrRaw.syncedAlongM || 0,
        reverseStreak: pdrRaw.reverseStreak || 0
      };
    }

    // 3. Derived walking-speed & elapsed-time envelope since step entry or last hard anchor (QR/landmark)
    const stepAt = state.wfStepEnteredAt || 0;
    const scanAt = (state.lastPhysicalScan && state.lastPhysicalScan.at) ? state.lastPhysicalScan.at : 0;
    const anchorAt = Math.max(stepAt, pdr.syncedAt || 0, (scanAt > stepAt ? scanAt : 0));
    const anchorAlongM = (pdr.syncedAt && pdr.syncedAt >= stepAt) ? pdr.syncedAlongM : 0;
    const elapsedS = anchorAt ? Math.max(0, (now - anchorAt) / 1000) : 0;
    const speedMps = (Number.isFinite(state.userSpeed) && state.userSpeed > 0.35 && state.userSpeed < 3.4) ? state.userSpeed : 1.25;
    const timeExpectedAlongM = Math.min(totalM, anchorAlongM + elapsedS * speedMps);
    const timeMaxPlausibleM = anchorAt ? Math.min(totalM, anchorAlongM + elapsedS * Math.max(2.1, speedMps * 1.6) + 14) : totalM;

    // 4. Compass / GPS movement heading alignment vs active corridor bearing
    const rawHdg = (state.hasCompass && isFinite(state.heading) && (!state.compassAt || (now - state.compassAt) <= 8000))
      ? state.heading
      : ((isFinite(state.gpsMoveHeading) && (now - (state.gpsMoveAt || state.userGpsAt || 0)) <= 15000) ? state.gpsMoveHeading : null);
    let corridorBrg = segs[0].brg;
    const refAlong = pdr.valid ? pdr.meters : (gps.valid ? gps.alongM : 0);
    for (let i = 0; i < segs.length; i++){
      if (refAlong <= segs[i].endM || i === segs.length - 1){ corridorBrg = segs[i].brg; break; }
    }
    const hdgDiff = (rawHdg !== null && corridorBrg !== null) ? Math.abs(((corridorBrg - rawHdg + 540) % 360) - 180) : null;
    const facingBackward = Boolean((hdgDiff !== null && hdgDiff >= 125) || (pdr.reverseStreak >= 2));

    // 5. Inverse-variance fused position estimate & plausible corridor range [minM, maxM]
    let centerM = null, minM = 0, maxM = totalM;
    const sources = [];
    if (gps.valid && pdr.valid){
      const wG = 1 / Math.max(36, gps.radiusM * gps.radiusM);
      const wP = 1 / Math.max(36, pdr.radiusM * pdr.radiusM);
      centerM = (gps.alongM * wG + pdr.meters * wP) / (wG + wP);
      const interLo = Math.max(gps.minAlongM, pdr.minAlongM);
      const interHi = Math.min(gps.maxAlongM, pdr.maxAlongM);
      if (interLo <= interHi + 4){
        minM = Math.max(0, interLo - 4);
        maxM = Math.min(totalM, interHi + 4);
      } else {
        minM = Math.min(gps.minAlongM, pdr.minAlongM);
        maxM = Math.max(gps.maxAlongM, pdr.maxAlongM);
      }
      sources.push("gps", "pdr");
    } else if (gps.valid){
      centerM = gps.alongM;
      minM = gps.minAlongM;
      maxM = gps.maxAlongM;
      sources.push("gps");
    } else if (pdr.valid){
      centerM = pdr.meters;
      minM = pdr.minAlongM;
      maxM = pdr.maxAlongM;
      sources.push("pdr");
    } else {
      centerM = Math.min(totalM * 0.5, timeExpectedAlongM);
      minM = 0;
      maxM = timeMaxPlausibleM;
      if (elapsedS >= 4) sources.push("time");
    }

    return {
      totalM, segs, projectLatLon,
      gps, pdr,
      time: { elapsedS, speedMps, expectedAlongM: timeExpectedAlongM, maxPlausibleM: timeMaxPlausibleM },
      heading: { deg: rawHdg, deltaDeg: hdgDiff, facingBackward },
      fused: { centerM, minM, maxM, sources }
    };
  }

  function refreshWfSuggestedSyncBar(ctx){
    const lmSyncBar = $("wf-lm-sync-bar");
    if (!lmSyncBar) return;
    const wfOpen = Boolean($("wayfind-modal") && $("wayfind-modal").classList.contains("show"));
    if (!wfOpen && !ctx) return;
    const steps = state.wfSteps || [];
    const stops = (ctx && ctx.stops) || state.wfStops || [];
    const isArrived = (ctx && typeof ctx.isArrived === "boolean")
      ? ctx.isArrived
      : Boolean(steps.length > 0 && state.wfActiveStepIdx >= steps.length && state.wfPreviewStepIdx < 0);
    const isPreview = (ctx && typeof ctx.isPreview === "boolean")
      ? ctx.isPreview
      : Boolean(state.wfPreviewStepIdx >= 0);
    const step = (ctx && ctx.step) || steps[Math.min(state.wfActiveStepIdx || 0, Math.max(0, steps.length - 1))] || null;
    const destName = (ctx && ctx.destName) || (state.savedTarget ? cleanLandmarkName(state.savedTarget, "Destination") : "Destination");

    const isVertStep = Boolean(step && (step.kind === "lift" || step.kind === "stairs" || step.kind === "escalator" || step.kind === "ramp"));
    const isOutdoorLiveLocked = Boolean(
      step && step.kind === "outdoor" &&
      state.liveGpsRouteSnap && state.liveGpsRouteSnap.ok && state.liveGpsRouteSnap.snapped &&
      Number.isFinite(state.userAcc) && state.userAcc <= 16
    );
    const canQuickSync = Boolean(!isArrived && !isPreview && step && !isVertStep && !isOutdoorLiveLocked && Number(step.meters || 0) >= 12);
    if (!canQuickSync){
      lmSyncBar.innerHTML = "";
      lmSyncBar.hidden = true;
      return;
    }

    const env = computeDerivedCorridorEnvelope(step, stops);
    if (!env){
      lmSyncBar.innerHTML = "";
      lmSyncBar.hidden = true;
      return;
    }

    const esc = typeof escapeHtml === "function" ? escapeHtml : (s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
    const chips = [];
    const isLastLeg = (state.wfActiveStepIdx || 0) >= steps.length - 1;
    const endLabel = cleanLandmarkName(step.toPt, isLastLeg ? destName : "Next Turn");

    // 1. Sensor-Fused Suggested Auto-Advance Chip when GPS range or fused PDR+GPS envelope overlaps step endpoint!
    // Require genuine forward progress past corridor midpoint (never falsely flash at start of a short 15-25 m leg under ±25 m indoor GPS!)
    const gpsCloserToEnd = Boolean(env.gps.valid && env.gps.alongM >= env.totalM * 0.52 && (env.gps.distToEndM < env.gps.distToStartM || env.gps.distToEndM <= 10));
    const gpsTimeOk = Boolean(env.time.elapsedS >= Math.min(3, env.totalM / 4) || (env.gps.distToEndM <= 10 && env.gps.rawAcc <= 15));
    const gpsNearEnd = Boolean(gpsCloserToEnd && gpsTimeOk && env.gps.distToEndM <= Math.min(34, env.gps.radiusM + 8) && !env.gps.contradicts);
    const pdrNearEnd = Boolean(env.pdr.valid && (env.totalM - env.pdr.meters) <= Math.max(11, env.pdr.radiusM * 0.7));
    const fusedNearEnd = Boolean((gpsNearEnd || pdrNearEnd) && !env.heading.facingBackward && (gpsNearEnd || env.time.maxPlausibleM >= env.totalM - 8));
    if (fusedNearEnd && isFinite(step.endStopIdx)){
      chips.push({
        type: "advance",
        html: '<button type="button" class="wf-lm-sync-chip is-adv" data-wf-autoadv-stop="' + esc(String(step.endStopIdx)) + '" data-wf-sync-lbl="' + esc(endLabel) + '">✓ Reached ' + esc(endLabel) + ' →</button>'
      });
    }

    // 2. Passing Landmarks filtered & ranked by calculated GPS range + PDR distance + elapsed time envelope
    const pkSync = getActiveIndoorPack();
    const spotsSync = (pkSync && Array.isArray(pkSync.spots) && typeof getDecodedPackSpots === "function") ? getDecodedPackSpots(pkSync) : [];
    const flKeySync = String(step.floor || "U0").toUpperCase();
    const seenSync = new Set([destName.toLowerCase(), cleanLandmarkName(step.fromPt, "").toLowerCase(), endLabel.toLowerCase()]);
    if (spotsSync.length){
      const cands = [];
      const hasRangeSignal = Boolean(env.gps.valid || env.pdr.valid);
      for (const sp of spotsSync){
        if (!sp || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
        const spFl = String(sp.floor || "U0").toUpperCase();
        if (spFl !== flKeySync) continue;
        const nm = String(sp.label || sp.name || "").trim();
        if (!nm || nm.length < 2 || seenSync.has(nm.toLowerCase())) continue;
        if (/^(?:corridor|junction|node|hallway|aisle|waypoint|entrance|exit)\b/i.test(nm)) continue;
        const proj = env.projectLatLon(sp.lat, sp.lon);
        const frac = env.totalM > 1 ? (proj.alongM / env.totalM) : 0;
        if (proj.crossM > 18 || frac < 0.14 || frac > 0.88) continue;
        if (hasRangeSignal && env.fused.centerM !== null && proj.alongM < (env.fused.minM - 10)) continue;
        const inGpsRange = Boolean(env.gps.valid && proj.alongM >= env.gps.minAlongM - 6 && proj.alongM <= env.gps.maxAlongM + 6);
        if (!inGpsRange && env.time.elapsedS > 0 && env.time.elapsedS < 20 && proj.alongM > env.time.maxPlausibleM + 18) continue;
        const inFusedRange = Boolean(hasRangeSignal && proj.alongM >= env.fused.minM - 5 && proj.alongM <= env.fused.maxM + 5);
        const distFromCenter = env.fused.centerM !== null ? Math.abs(proj.alongM - env.fused.centerM) : proj.alongM;
        const aheadBias = (env.fused.centerM !== null && proj.alongM >= env.fused.centerM - 4) ? -4 : 6;
        const score = distFromCenter + aheadBias + (inGpsRange ? -18 : 0) + (inFusedRange ? -10 : 0) + proj.crossM * 0.35;
        seenSync.add(nm.toLowerCase());
        cands.push({ name: nm, lat: sp.lat, lon: sp.lon, along: proj.alongM, d: proj.crossM, inGpsRange, inFusedRange, score });
      }
      if (hasRangeSignal) cands.sort((a, b) => a.score - b.score);
      else cands.sort((a, b) => a.along - b.along);
      const maxLms = chips.length ? 1 : 2;
      const picked = [];
      for (const c of cands){
        if (picked.length >= maxLms) break;
        if (picked.some(p => Math.abs(p.along - c.along) < 10)) continue;
        picked.push(c);
      }
      picked.sort((a, b) => a.along - b.along);
      picked.forEach(lm => {
        const syncedNow = Boolean(env.pdr.syncedLandmark && env.pdr.syncedLandmark.toLowerCase() === lm.name.toLowerCase());
        const cls = "wf-lm-sync-chip" + (syncedNow ? " is-synced" : (lm.inGpsRange ? " is-gps-match" : ""));
        const prefix = lm.inGpsRange ? "📡 Near " : "📍 Passing ";
        chips.push({
          type: "sync",
          html: '<button type="button" class="' + cls + '" data-wf-sync-lat="' + esc(String(lm.lat)) + '" data-wf-sync-lon="' + esc(String(lm.lon)) + '" data-wf-sync-lbl="' + esc(lm.name) + '">' + prefix + esc(lm.name) + '</button>'
        });
      });
    }

    if (chips.length){
      let barLbl = "Tap where you are:";
      if (env.gps.valid && env.pdr.valid) barLbl = "GPS ±" + env.gps.rawAcc + "m + Steps:";
      else if (env.gps.valid) barLbl = "GPS ±" + env.gps.rawAcc + "m range:";
      else if (env.pdr.valid) barLbl = "Step Pace range:";
      lmSyncBar.innerHTML = '<span class="wf-lm-sync-lbl">' + esc(barLbl) + '</span>' + chips.map(c => c.html).join("");
      lmSyncBar.hidden = false;
    } else {
      lmSyncBar.innerHTML = "";
      lmSyncBar.hidden = true;
    }
  }

  function scheduleWfSuggestedSyncRefresh(immediate){
    const now = Date.now();
    if (!immediate && (now - _lastWfSyncRefreshAt) < 2200) return;
    _lastWfSyncRefreshAt = now;
    refreshWfSuggestedSyncBar(null);
  }

    return {
      wf3d,
      hasActiveMapLibreLayer,
      isWfMapLibrePov,
      isWfMapLibreMode,
      getWf3dMaxPan,
      clampWf3dPan,
      clampWf3dPanY,
      getWf3dActiveStepMid,
      buildWf3dScene,
      renderWf3dFrame,
      startWf3dLoop,
      stopWf3dLoop,
      syncWf3dRecenterUI,
      syncWfHudLayout,
      getWf2dStepBearing,
      syncWf3dDropPill,
      syncWf2dNavCamera,
      applyWf3dScreenPan,
      setWf3dZoom,
      showWf3dBriefHint,
      setWf3dMode,
      syncWfSatFabState,
      setWf3dExpanded,
      handleWf3dSlabTap,
      getWfPdrInterpolatedLatLon,
      getWfPdrState,
      syncWfPdrToPoint,
      refreshWfSuggestedSyncBar,
      scheduleWfSuggestedSyncRefresh,
      autoStartWfPdrIfPermitted,
      syncWfPdrAndDeadlineMeta,
      resetWfPdrStepCounter,
      stopWfPdrStepCounter
    };
  }

  root.IndoorStepNav3D = { init: initNav3D };
})(typeof window !== "undefined" ? window : globalThis);
