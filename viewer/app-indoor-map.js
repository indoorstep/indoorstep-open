// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep MapLibre Indoor Layer Pipeline, Floor Switcher & Room Markers
 * Extracted from web/app-main.js for cleaner modularity.
 */
(function (root) {
  "use strict";

  function initIndoorMap(deps) {
    const {
      $, CP, LOD, state, tr, escapeHtml, toast, clearToast, uiIcon,
      _floorFocusSavedVis, _wayfindSavedPoiVis, floorGeoCache, perfBudget,
      getMap, getLiveYouMarker, getRouteMarkers,
      appApiUrl, getMergedClientConfig, getPackSpotMetaIndex,
      getActiveFeaturedSpot, matchesFeaturedSpot, renderOpenBadgeHtml,
      getActiveIndoorPack, getActiveScopedPack, isLandmarkOnlyPack, isUnofficialAiPack,
      ensureFloorGeometryLoaded, isFloorGeometryFetching, prefetchAdjacentLazyFloors,
      build3dBuildingHeightExpr, setBasemap3dBuildingsHidden,
      ensureRouteArrowImage, updateMapOverlays,
      buildRoutePointList, buildTransitionMarkers, findWingForPoint,
      getActiveRouteChain, hasActiveNearbyRoute,
      isItemMarkedOutage, resolveEffectiveOutagesClient,
      renderTargetBar, renderUI, setFloorSelectValue,
      syncPinHereBadge, syncActiveVenueBadge, syncIndoorUnofficialNotice,
      renderLocationScopeBar, setActiveMazePanel, openDirectionsPanel, applyDirFieldPick,
      closeHistoryDrawer, closeWayfindModal,
      shortFloorPill, getWf2dStepBearing, isWfMapLibrePov, isWfMapLibreMode,
      scheduleNavHistorySync, sendVenueTelemetry
    } = deps;

    let indoorRoomMarkers = [];
    const indoorRoomMarkerPool = new Map();
    let lastIndoorRoomClickAt = 0;
    let lastIndoorZoomLod = null;
    let activeIndoorImgUrl = "";
    let lastUploadedFloorKey = "";
  let outdoorGridClearedForIndoor = false;
    let lastFloorFocusPackId = "";
    let lastSelectedFeatureId = null;
    let lastFeaturedFeatureId = null;
    let lastFeaturedTapKey = "";

  // Apple/Mappedin-inspired warm architectural editorial palette: pure-white concourses against hushed warm stone/sand room tints so routes & anchors stand out unmistakably
  function buildIndoorRoomColorExpr(isDark){
    return ["case", ["!=", ["coalesce", ["get", "zoneColor"], ""], ""], ["coalesce", ["get", isDark ? "zoneWallDark" : "zoneWallLight"], ["get", "zoneColor"]], [
      "match", ["get", "category"],
      "skybridge",         isDark ? "#234E73" : "#DCEAF9",
      "entrance",          isDark ? "#184234" : "#DFF2E9",
      "lift",              isDark ? "#1E3A5F" : "#DFECFA",
      "escalator",         isDark ? "#1E3A5F" : "#DFECFA",
      "stairs",            isDark ? "#334155" : "#E7ECF4",
      "ward",              isDark ? "#2C3E52" : "#E8F1FA",
      "lab",               isDark ? "#26445F" : "#E2EEFA",
      "lecture",           isDark ? "#3B3459" : "#EEEAF7",
      "library",           isDark ? "#25453E" : "#E3F2EB",
      "study",             isDark ? "#2B4050" : "#E6EFF8",
      "pharmacy",          isDark ? "#1C504A" : "#DFF2EA",
      "cafe",              isDark ? "#4D3723" : "#FCEFE3",
      "dining",            isDark ? "#4A3124" : "#FBEDE1",
      "shop",              isDark ? "#2E2A42" : "#F4F1EE",
      "anchor",            isDark ? "#423724" : "#E6DFD2",
      "cinema",            isDark ? "#3D2B56" : "#EDE8F6",
      "accessible_toilet", isDark ? "#1D3B52" : "#DFEEFC",
      "toilet",            isDark ? "#24394A" : "#E4F0FA",
      "aed",               isDark ? "#5E2630" : "#FBE6E8",
      "parking",           isDark ? "#2A3340" : "#E7EBF0",
      "taxi",              isDark ? "#4D3B19" : "#FBF4DC",
      "prayer",            isDark ? "#1E4641" : "#E2F2EC",
      "dock",              isDark ? "#4C3E2A" : "#F1E9DC",
      "staff",             isDark ? "#572630" : "#F6E4E7",
      isDark ? "#2A313D" : "#F3EFE8"
    ]];
  }

  function setFloorFocusBasemapClutterHidden(hide){
    const map = getMap();
    if (!map || !state.mapReady) return;
    try {
      if (hide){
        const st = map.getStyle && map.getStyle();
        const layers = (st && Array.isArray(st.layers)) ? st.layers : [];
        for (let i = 0; i < layers.length; i++){
          const l = layers[i];
          if (!l || !l.id) continue;
          const id = l.id;
          if (id === "esri-sat-layer" || id.startsWith("istep-") || l.type === "fill-extrusion") continue;
          const isClutter = l.type === "symbol" || /poi|place|label|building|housenumber|transit|aeroway|park_label|water_name/i.test(id);
          if (!isClutter) continue;
          if (map.getLayer(id)){
            if (!_floorFocusSavedVis.has(id)){
              const curVis = _wayfindSavedPoiVis.has(id) ? _wayfindSavedPoiVis.get(id) : map.getLayoutProperty(id, "visibility");
              _floorFocusSavedVis.set(id, curVis === "none" ? "none" : "visible");
            }
            map.setLayoutProperty(id, "visibility", "none");
          }
        }
        [
          "istep-grid-line", "istep-square-fill", "istep-square-line",
          "istep-osm-3d-buildings", "istep-overture-3d-buildings", "istep-overture-3d-parts",
          "istep-uk-os-3d-buildings", "istep-uk-os-2d-buildings",
          "istep-route-other", "istep-route-other-casing"
        ].forEach(id => {
          if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
        });
      } else {
        if (_floorFocusSavedVis.size){
          _floorFocusSavedVis.forEach((origVis, id) => {
            try {
              if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", origVis);
            } catch (e) {}
          });
          _floorFocusSavedVis.clear();
        }
        [
          "istep-grid-line", "istep-square-fill", "istep-square-line",
          "istep-route-other", "istep-route-other-casing"
        ].forEach(id => {
          if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
        });
      }
    } catch (e) {}
  }

  function isActiveWayfindOutdoorStep(){
    const steps = state.wfSteps || [];
    const idx = state.wfPreviewStepIdx >= 0 ? state.wfPreviewStepIdx : state.wfActiveStepIdx;
    const st = (idx >= 0 && idx < steps.length) ? steps[idx] : null;
    return Boolean(st && st.kind === "outdoor");
  }

  function setWayfindBasemapPoisMuted(mute){
    const map = getMap();
    if (!map || !state.mapReady) return;
    try {
      if (mute && !state.floorFocus){
        const st = map.getStyle && map.getStyle();
        const layers = (st && Array.isArray(st.layers)) ? st.layers : [];
        for (let i = 0; i < layers.length; i++){
          const l = layers[i];
          if (!l || !l.id) continue;
          const id = l.id;
          if (id === "esri-sat-layer" || id.startsWith("istep-")) continue;
          if (l.type !== "symbol") continue;
          // Mute noisy off-venue OSM business/parking/housenumber pins during active indoor nav while keeping road/street names for urban orientation!
          const isNoisyPoi = /(?:^|[_-])(?:poi|pois|housenumber|amenity|parking|shop|park_label)(?:[_-]|$)/i.test(id) &&
            !/(?:road|street|highway|motorway|water|place_city|place_town|place_village|country|state)/i.test(id);
          if (!isNoisyPoi) continue;
          if (map.getLayer(id)){
            if (!_wayfindSavedPoiVis.has(id)){
              const curVis = map.getLayoutProperty(id, "visibility");
              _wayfindSavedPoiVis.set(id, curVis === "none" ? "none" : "visible");
            }
            map.setLayoutProperty(id, "visibility", "none");
          }
        }
      } else if (!mute && _wayfindSavedPoiVis.size){
        if (!state.floorFocus){
          _wayfindSavedPoiVis.forEach((origVis, id) => {
            try {
              if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", origVis);
            } catch (e) {}
          });
        }
        _wayfindSavedPoiVis.clear();
      }
    } catch (e) {}
  }

  function syncFloorFocusUI(){
    const map = getMap();
    const pack = getActiveIndoorPack();
    const active = Boolean(state.floorFocus && pack && !state.indoorHidden);
    document.body.classList.toggle("is-floor-focus", active);
    const btn = $("btn-floor-focus");
    if (btn){
      btn.classList.toggle("on", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      const flShort = (typeof shortFloorPill === "function" && state.indoorFloor) ? shortFloorPill(state.indoorFloor) : (state.indoorFloor || "Floor");
      btn.title = active
        ? ("Floorplan & Major Landmarks ON (" + flShort + "). Tap to show all shops")
        : ("Floorplan & Major Landmarks (" + flShort + "): clean architectural view");
    }
    const chip = document.querySelector("#loc-scope-bar [data-scope-floor-focus]");
    if (chip){
      chip.classList.toggle("active", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function fitFloorFocusOverview(pack){
    const map = getMap();
    if (!map || !state.mapReady || !pack || !Array.isArray(pack.indoorFloors)) return;
    const curFl = pack.indoorFloors.find(f => f && String(f.floor || "").toUpperCase() === String(state.indoorFloor || "U0").toUpperCase()) || pack.indoorFloors[0];
    if (!curFl || !Array.isArray(curFl.rooms) || !curFl.rooms.length) return;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    const addPt = (lon, lat) => {
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
    };
    const shells = curFl.rooms.filter(r => r && r.category === "shell" && Array.isArray(r.polygon) && r.polygon.length >= 4);
    if (shells.length){
      shells.forEach(s => s.polygon.forEach(p => addPt(p[0], p[1])));
    } else {
      curFl.rooms.forEach(r => { if (r && Array.isArray(r.centroid) && r.centroid.length >= 2) addPt(r.centroid[0], r.centroid[1]); });
    }
    if (!Number.isFinite(minLon) || !Number.isFinite(maxLon) || maxLon - minLon < 1e-6) return;
    const isMob = window.innerWidth < 760;
    try {
      map.fitBounds([[minLon, minLat], [maxLon, maxLat]], {
        padding: isMob ? { top: 118, bottom: 92, left: 26, right: 62 } : { top: 96, bottom: 72, left: 84, right: 92 },
        maxZoom: 18.2,
        pitch: 0,
        duration: 480
      });
    } catch (_e) {}
  }

  function toggleFloorFocus(forceVal, opts){
    const o = opts || {};
    const pack = getActiveIndoorPack();
    if (!pack || state.indoorHidden){
      state.floorFocus = false;
      setFloorFocusBasemapClutterHidden(false);
      syncFloorFocusUI();
      return;
    }
    state.floorFocus = (typeof forceVal === "boolean") ? forceVal : !state.floorFocus;
    syncIndoorMapView();
    updateMapOverlays(false);
    if (typeof renderLocationScopeBar === "function") renderLocationScopeBar(getActiveScopedPack());
    syncFloorFocusUI();
    if (state.floorFocus && !o.silent){
      const hasRt = (typeof hasActiveNearbyRoute === "function" && hasActiveNearbyRoute()) || document.body.classList.contains("has-wayfind");
      if (!hasRt){
        fitFloorFocusOverview(pack);
        if (typeof toast === "function"){
          const flShort = ((typeof shortFloorPill === "function" && state.indoorFloor) ? shortFloorPill(state.indoorFloor) : (state.indoorFloor || "Floor")).replace(/\s+/g, "\u00A0");
          const msg = (typeof tr === "function" && tr("ff_toast_landmarks", { floor: flShort }) !== "ff_toast_landmarks")
            ? tr("ff_toast_landmarks", { floor: flShort })
            : ("Floorplan · Key landmarks (" + flShort + "). Zoom in for all");
          toast(msg);
        }
      } else {
        clearToast();
      }
    } else {
      const mOff = getMap();
      if (!o.silent && state.indoor3D && mOff && state.mapReady && typeof mOff.getPitch === "function" && mOff.getPitch() < 8){
        try { mOff.easeTo({ pitch: 44, duration: 360 }); } catch (_e) {}
      }
      clearToast();
    }
  }

  function applyStudioLighting(map, isDark){
    if (!map || typeof map.setLight !== "function") return;
    try {
      map.setLight({
        anchor: "viewport",
        color: isDark ? "#DCE7F7" : "#FFFBF4",
        intensity: isDark ? 0.28 : 0.36,
        position: [1.35, 210, 38]
      });
    } catch (_) {}
  }

  function refreshIndoorThemePaint(){
    const map = getMap();
    if (!map || !state.mapReady) return;
    const isSat = state.layer === "sat" && !state.offlinePack;
    const isDark = isSat || document.documentElement.dataset.theme === "dark";
    const expr = buildIndoorRoomColorExpr(isDark);
    applyStudioLighting(map, isDark);
    try {
      const actPkPaint = getActiveIndoorPack();
      const hasIndoor = Boolean(actPkPaint && !state.indoorHidden);
      const isFloorFocus = Boolean(state.floorFocus && hasIndoor);
      const isBasement = Boolean(state.indoorFloor && /^D/i.test(state.indoorFloor) && hasIndoor);
      const isUpperCutaway = Boolean(state.indoorFloor && state.indoorFloor !== "U0" && !isBasement && hasIndoor);
      // Detect oversized coarse bounding-box shells (> 260 m) that contain only tiny point-pin squares & zero corridor polygons:
      // never paint an opaque 0.96 white curtain erasing the real city map & OSM building footprints underneath!
      let isCoarsePointShell = false;
      let isSparseGroundShell = false;
      let isSparseFloorShell = false;
      if (hasIndoor && !isSat && Array.isArray(actPkPaint.indoorFloors)){
        const curFlP = actPkPaint.indoorFloors.find(f => f && String(f.floor || "").toUpperCase() === String(state.indoorFloor || "U0").toUpperCase());
        const flRoomsP = (curFlP && Array.isArray(curFlP.rooms)) ? curFlP.rooms : [];
        let maxShellSpanM = 0, maxShellVerts = 0, realUnitPolyCnt = 0, corrPolyCnt = 0;
        for (let ri = 0; ri < flRoomsP.length; ri++){
          const rm = flRoomsP[ri];
          if (!rm || !Array.isArray(rm.polygon) || rm.polygon.length < 4) continue;
          const catP = String(rm.category || "").toLowerCase();
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (let pi = 0; pi < rm.polygon.length; pi++){
            const pt = rm.polygon[pi];
            if (pt[0] < x0) x0 = pt[0]; if (pt[0] > x1) x1 = pt[0];
            if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1];
          }
          const spanP = Math.max(CP.haversineMeters(y0, x0, y1, x0), CP.haversineMeters(y0, x0, y0, x1));
          if (catP === "shell"){ if (spanP > maxShellSpanM) maxShellSpanM = spanP; if (rm.polygon.length > maxShellVerts) maxShellVerts = rm.polygon.length; }
          else if (catP === "corridor") corrPolyCnt++;
          else if (catP !== "parking" && rm.geometrySource !== "point" && spanP > 7.5) realUnitPolyCnt++;
        }
        const hasRealOsmShell = Boolean(actPkPaint.aiProvenance && actPkPaint.aiProvenance.satelliteSnapped && maxShellVerts >= 10);
        isCoarsePointShell = Boolean(maxShellSpanM > 260 && realUnitPolyCnt === 0 && corrPolyCnt === 0);
        // On ground floorplates without 3D indoor unit wall polygons (e.g. Heathrow T5 / Westfield U0),
        // keep synthetic shells softly tinted, while real OSM-aligned building footprints match Floor 2 warm stone!
        isSparseGroundShell = Boolean(!hasRealOsmShell && !isBasement && !isUpperCutaway && realUnitPolyCnt < 4 && maxShellSpanM > 90);
        // Apply the same clean translucency to upper & basement floors that lack real 3D room/corridor geometry
        // so empty point-only levels never stamp an opaque white sheet over the surrounding city streets!
        isSparseFloorShell = Boolean(realUnitPolyCnt < 4 && corrPolyCnt === 0 && maxShellSpanM > 70);
      }
      const hasSolidIndoorGeometry = Boolean(actPkPaint && !state.indoorHidden && !isCoarsePointShell && !isSparseGroundShell && !isSparseFloorShell);
      const useStudioBackdrop = Boolean(hasSolidIndoorGeometry && !isSat && !isFloorFocus);
      if (map.getLayer("istep-floor-focus-veil")){
        map.setLayoutProperty("istep-floor-focus-veil", "visibility", (isFloorFocus || useStudioBackdrop) ? "visible" : "none");
        map.setPaintProperty("istep-floor-focus-veil", "fill-color", isDark ? "#0B1120" : (useStudioBackdrop ? "#F7F5F0" : "#F8FAFC"));
        map.setPaintProperty("istep-floor-focus-veil", "fill-opacity", isFloorFocus
          ? (isSat ? 0.68 : (isDark ? 0.78 : 0.74))
          : (isDark ? 0.30 : 0.22));
      }
      if (map.getLayer("istep-indoor-shell-shadow")){
        const showShadow = Boolean(hasSolidIndoorGeometry && !isSat);
        map.setLayoutProperty("istep-indoor-shell-shadow", "visibility", showShadow ? "visible" : "none");
        map.setPaintProperty("istep-indoor-shell-shadow", "fill-color", isDark ? "rgba(0,0,0,0.42)" : "rgba(15,23,42,0.13)");
        map.setPaintProperty("istep-indoor-shell-shadow", "fill-opacity", isFloorFocus ? 0.95 : 0.82);
      }
      setFloorFocusBasemapClutterHidden(isFloorFocus);
      if (map.getLayer("istep-indoor-shell-fill")){
        if (isCoarsePointShell && !isFloorFocus){
          // Keep real OSM streets & mall building footprints visible through coarse point-only venue shells!
          map.setPaintProperty("istep-indoor-shell-fill", "fill-color", isDark ? "#1E293B" : "#CBD5E1");
          map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", 0.12);
        } else if (isFloorFocus){
          // Crisp luminous chosen-floor architectural slab over the dimmed city veil
          map.setPaintProperty("istep-indoor-shell-fill", "fill-color", isSat ? "#132238" : (isDark ? "#17263C" : "#F5F2EB"));
          map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", isSat ? 0.56 : (isCoarsePointShell ? 0.34 : 0.95));
        } else if (isSat){
          // Satellite view keeps aerial roof context subtly visible underneath
          map.setPaintProperty("istep-indoor-shell-fill", "fill-color", "#0F172A");
          map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", 0.54);
        } else if (isBasement){
          // Basement floorplate: translucent tint on point-only basements, opaque slate when real 3D room geometry exists
          if (isSparseFloorShell){
            map.setPaintProperty("istep-indoor-shell-fill", "fill-color", "#CBD5E1");
            map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", 0.24);
          } else {
            map.setPaintProperty("istep-indoor-shell-fill", "fill-color", isDark ? "#1C2430" : "#E3E9F0");
            map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", 0.96);
          }
        } else if (isUpperCutaway){
          // Upper floorplate: translucent tint on point-only upper levels (matching Ground), opaque warm stone slab when 3D rooms exist
          if (isSparseFloorShell){
            map.setPaintProperty("istep-indoor-shell-fill", "fill-color", "#CBD5E1");
            map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", 0.22);
          } else {
            map.setPaintProperty("istep-indoor-shell-fill", "fill-color", isDark ? "#1E252D" : "#F2EFE9");
            map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", 0.96);
          }
        } else {
          // Ground floorplate: translucent tint when no 3D unit walls exist (preserves sharp OSM shop names),
          // warm architectural stone canvas when full 3D room polygons are present
          map.setPaintProperty("istep-indoor-shell-fill", "fill-color", isSparseGroundShell ? (isDark ? "#1E293B" : "#CBD5E1") : (isDark ? "#1C232A" : "#F6F3EC"));
          map.setPaintProperty("istep-indoor-shell-fill", "fill-opacity", isSparseGroundShell ? 0.22 : 0.96);
        }
      }
      if (map.getLayer("istep-indoor-shell-line")){
        if (isFloorFocus){
          map.setPaintProperty("istep-indoor-shell-line", "line-color", isDark ? "#60A5FA" : "#2563EB");
          map.setPaintProperty("istep-indoor-shell-line", "line-width", 2.2);
          map.setPaintProperty("istep-indoor-shell-line", "line-opacity", 1);
          map.setPaintProperty("istep-indoor-shell-line", "line-dasharray", [1, 0]);
        } else {
          map.setPaintProperty("istep-indoor-shell-line", "line-color", isSat ? "#94A3B8" : (isDark ? "#475569" : (isBasement ? "#7B8BA0" : (hasSolidIndoorGeometry ? "#B2ACA2" : "#94A3B8"))));
          map.setPaintProperty("istep-indoor-shell-line", "line-width", hasSolidIndoorGeometry ? 1.85 : 1.25);
          map.setPaintProperty("istep-indoor-shell-line", "line-opacity", hasSolidIndoorGeometry ? 0.95 : 0.55);
          map.setPaintProperty("istep-indoor-shell-line", "line-dasharray", hasSolidIndoorGeometry ? [1, 0] : [4, 3]);
        }
      }
      if (map.getLayer("istep-indoor-corr-fill")){
        // Bright pure-white architectural concourses on light street map; dark slate in Dark Mode & Satellite
        map.setPaintProperty("istep-indoor-corr-fill", "fill-color", isDark ? "#263344" : "#FFFFFF");
        map.setPaintProperty("istep-indoor-corr-fill", "fill-opacity", isSat ? 0.82 : (isDark ? 0.94 : 0.98));
      }
      if (map.getLayer("istep-indoor-corr-line")){
        // Keep vectorized corridor polygon outlines hidden so simplified concourse chords never slice through shops
        map.setLayoutProperty("istep-indoor-corr-line", "visibility", "none");
      }
      const mapRoomExpr = buildIndoorRoomColorExpr(isDark);
      const featFillTint = isDark ? "#5C451C" : "#FEF7DC";
      const mapRoom2dExpr = [
        "case",
        ["boolean", ["feature-state", "featured"], false],
        featFillTint,
        mapRoomExpr
      ];
      const room3dColorExpr = [
        "case",
        ["any", ["boolean", ["feature-state", "selected"], false], ["==", ["get", "selected"], 1]],
        "#3B82F6",
        ["boolean", ["feature-state", "featured"], false],
        featFillTint,
        mapRoomExpr
      ];
      if (map.getLayer("istep-indoor-rooms-2d")){
        map.setPaintProperty("istep-indoor-rooms-2d", "fill-color", mapRoom2dExpr);
        map.setPaintProperty("istep-indoor-rooms-2d", "fill-opacity", isSat ? 0.78 : (isFloorFocus ? 0.88 : 0.94));
      }
      if (map.getLayer("istep-indoor-rooms-3d")){
        map.setPaintProperty("istep-indoor-rooms-3d", "fill-extrusion-color", room3dColorExpr);
        map.setPaintProperty("istep-indoor-rooms-3d", "fill-extrusion-opacity", isSat ? 0.86 : (isFloorFocus ? 0.90 : 0.95));
        map.setPaintProperty("istep-indoor-rooms-3d", "fill-extrusion-vertical-gradient", true);
      }
      if (map.getLayer("istep-indoor-img-layer")){
        map.setPaintProperty("istep-indoor-img-layer", "raster-opacity", isFloorFocus ? 0.72 : 0.88);
      }
      if (map.getLayer("istep-indoor-rooms-line")){
        map.setPaintProperty("istep-indoor-rooms-line", "line-color", [
          "case",
          ["any", ["boolean", ["feature-state", "selected"], false], ["==", ["get", "selected"], 1]],
          "#1D63ED",
          ["boolean", ["feature-state", "featured"], false],
          "#D97706",
          isDark ? "#475569" : (isSat ? "#CBD5E1" : "#D6D3CD")
        ]);
        map.setPaintProperty("istep-indoor-rooms-line", "line-width", [
          "case",
          ["any", ["boolean", ["feature-state", "selected"], false], ["==", ["get", "selected"], 1]],
          2.6,
          ["boolean", ["feature-state", "featured"], false],
          2.2,
          1.2
        ]);
        map.setPaintProperty("istep-indoor-rooms-line", "line-opacity", 0.94);
      }
      const isWayfindActive = document.body.classList.contains("has-wayfind");
      const isCleanRouteFocus = Boolean((state.activePanel === "directions" || isWayfindActive) && state.savedTarget && (state.lastScan || (getActiveRouteChain() && getActiveRouteChain().stops.length >= 2)));
      if (map.getLayer("istep-indoor-poi-dots")){
        // Match POI dot halo strictly to map canvas luminance: crisp white halo on light Street map (even in Dark Mode), dark halo only over dark Satellite!
        map.setPaintProperty("istep-indoor-poi-dots", "circle-stroke-color", [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          "#C93B2B",
          ["boolean", ["feature-state", "featured"], false],
          "#D97706",
          isDark ? "#0F172A" : "#FFFFFF"
        ]);
        map.setPaintProperty("istep-indoor-poi-dots", "circle-stroke-width", [
          "case",
          ["boolean", ["feature-state", "selected"], false],
          3.0,
          ["boolean", ["feature-state", "featured"], false],
          2.4,
          1.6
        ]);
        // Active turn-by-turn navigation & Directions route focus hide unlabelled background POI dots completely (0 opacity) to eliminate dot soup!
        map.setPaintProperty("istep-indoor-poi-dots", "circle-opacity", isWayfindActive ? 0 : (isCleanRouteFocus ? 0 : 0.92));
        map.setPaintProperty("istep-indoor-poi-dots", "circle-stroke-opacity", isWayfindActive ? 0 : (isCleanRouteFocus ? 0 : 0.96));
        // Floor Focus architectural view keeps Tier 1 landmarks & facilities crisp while whispering non-landmark small-shop dots until deep zoom (>= 20.3).
        if (isFloorFocus && !isWayfindActive && !isCleanRouteFocus){
          map.setPaintProperty("istep-indoor-poi-dots", "circle-opacity", ["step", ["zoom"], ["case", ["any", ["==", ["get", "lodTier"], 1], ["==", ["get", "isUtil"], 1]], 0.90, 0.14], 20.3, 0.92]);
          map.setPaintProperty("istep-indoor-poi-dots", "circle-stroke-opacity", ["step", ["zoom"], ["case", ["any", ["==", ["get", "lodTier"], 1], ["==", ["get", "isUtil"], 1]], 0.95, 0.16], 20.3, 0.96]);
        }
        // Floor Focus hides any stray POI dots whose coordinates fall outside the active floor's building shell
        map.setFilter("istep-indoor-poi-dots", state.floorFocus ? ["==", ["get", "inShell"], 1] : null);
      }
      setWayfindBasemapPoisMuted(Boolean((isWayfindActive || isCleanRouteFocus) && !state.floorFocus && getActiveIndoorPack() && !state.indoorHidden && !isActiveWayfindOutdoorStep()));
      if (map.getLayer("istep-route-alt-casing")){
        map.setPaintProperty("istep-route-alt-casing", "line-color", isDark ? "rgba(15,23,42,0.82)" : "rgba(255,255,255,0.92)");
      }
      if (map.getLayer("istep-route-alt-line")){
        map.setPaintProperty("istep-route-alt-line", "line-color", isSat ? "#94A3B8" : "#8B9CB3");
        map.setPaintProperty("istep-route-alt-line", "line-opacity", isWayfindActive ? 0 : 0.84);
      }
      if (map.getLayer("istep-route-alt-other")){
        map.setPaintProperty("istep-route-alt-other", "line-color", (isDark || isSat) ? "#64748B" : "#94A3B8");
        map.setPaintProperty("istep-route-alt-other", "line-opacity", isWayfindActive ? 0 : 0.44);
      }
      if (map.getLayer("istep-route-other")){
        map.setPaintProperty("istep-route-other", "line-opacity", isCleanRouteFocus ? 0.36 : 0.56);
      }
      if (map.getLayer("istep-route-other-casing")){
        map.setPaintProperty("istep-route-other-casing", "line-color", (isDark || isSat) ? "rgba(11,18,32,0.52)" : (isCleanRouteFocus ? "rgba(255,255,255,0.34)" : "rgba(255,255,255,0.52)"));
      }
      if (map.getLayer("istep-route-glow")){
        map.setPaintProperty("istep-route-glow", "line-color", (isDark || isSat) ? "rgba(10,132,255,0.34)" : "rgba(15,23,42,0.18)");
      }
      if (map.getLayer("istep-route-casing")){
        map.setPaintProperty("istep-route-casing", "line-color", (isDark || isSat) ? "#0B1220" : "#FFFFFF");
      }
      if (map.getLayer("istep-route-line")){
        map.setPaintProperty("istep-route-line", "line-color", (isDark || isSat) ? "#0A84FF" : "#007AFF");
        map.setPaintProperty("istep-route-line", "line-gradient", (isDark || isSat)
          ? ["interpolate", ["linear"], ["line-progress"], 0, "#38BDF8", 0.5, "#0A84FF", 1, "#2563EB"]
          : ["interpolate", ["linear"], ["line-progress"], 0, "#38BDF8", 0.5, "#007AFF", 1, "#0055D4"]);
      }
      if (map.getLayer("istep-indoor-room-labels")){
        map.setPaintProperty("istep-indoor-room-labels", "text-color", (isDark || isSat) ? "#F1F5F9" : "#1E293B");
        map.setPaintProperty("istep-indoor-room-labels", "text-halo-color", (isDark || isSat) ? "rgba(15,23,42,0.92)" : "rgba(255,255,255,0.94)");
      }
      const extBldgColor = (isDark || isSat) ? "#263142" : "#D8D3C8";
      if (map.getLayer("istep-grid-line")) map.setPaintProperty("istep-grid-line", "line-color", (isDark || isSat) ? "rgba(255,255,255,0.28)" : "rgba(24,26,23,0.18)");
      if (map.getLayer("istep-uk-os-2d-buildings")){
        map.setPaintProperty("istep-uk-os-2d-buildings", "fill-color", (isDark || isSat) ? "#222B39" : "#E2DDD4");
        map.setPaintProperty("istep-uk-os-2d-buildings", "fill-outline-color", (isDark || isSat) ? "#313F54" : "#CCC5B8");
        map.setPaintProperty("istep-uk-os-2d-buildings", "fill-opacity", (isDark || isSat) ? 0.86 : 0.9);
      }
      if (map.getLayer("istep-uk-os-3d-buildings")) map.setPaintProperty("istep-uk-os-3d-buildings", "fill-extrusion-color", extBldgColor);
      if (map.getLayer("istep-osm-3d-buildings")) map.setPaintProperty("istep-osm-3d-buildings", "fill-extrusion-color", extBldgColor);
      if (map.getLayer("istep-overture-3d-buildings")) map.setPaintProperty("istep-overture-3d-buildings", "fill-extrusion-color", extBldgColor);
      if (map.getLayer("istep-overture-3d-parts")) map.setPaintProperty("istep-overture-3d-parts", "fill-extrusion-color", extBldgColor);
      if (map.getLayer("building-3d")) map.setPaintProperty("building-3d", "fill-extrusion-color", extBldgColor);
    } catch (e) {}
  }

  if (typeof MutationObserver === "function"){
    try {
      new MutationObserver(() => refreshIndoorThemePaint()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    } catch (e) {}
  }

  const _svg = (d, sw, s) => '<svg width="' + (s || 15) + '" height="' + (s || 15) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2.2) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const _exitSvg = _svg('<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>', 2.3);
  const _cardSvg = _svg('<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>');
  const POI_META = {
    accessible_toilet: { label: "Accessible Toilet", color: "#0284C7", svg: _svg('<circle cx="11" cy="4.5" r="2"/><path d="M11 8.5v5h5l2 5"/><path d="M8.5 12a5 5 0 1 0 5.5 7.5"/>', 2.3) },
    lift: { label: "Lifts & Elevators", color: "#16A34A", svg: _svg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8.5 14.5l-2-2.5 2-2.5M15.5 9.5l2 2.5-2 2.5M12 7v10"/>', 2.3) },
    aed: { label: "Defibrillator (AED)", color: "#DC2626", svg: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.7-9.5-9.2C1 8.4 3.1 4.5 6.8 4.5c2 0 3.6 1.1 5.2 2.9 1.6-1.8 3.2-2.9 5.2-2.9 3.7 0 5.8 3.9 4.3 7.3C19.5 16.3 12 21 12 21z"/><path d="M13 8l-3 5h2.5L11 17l3.5-5H12L13 8z" fill="#DC2626" stroke="#fff" stroke-width="1.2"/></svg>' },
    entrance: { label: "Entrances & Exits", color: "#14533C", svg: _exitSvg },
    pharmacy: { label: "Pharmacy", color: "#0D9488", svg: _svg('<path d="M12 5v14M5 12h14"/>', 2.7) },
    cafe: { label: "Cafe & Food", color: "#EA580C", svg: _svg('<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z"/>') },
    dining: { label: "Restaurants & Dining", color: "#D97706", svg: _svg('<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/>') },
    anchor: { label: "Department & Anchor Stores", color: "#B45309", svg: _svg('<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>') },
    shop: { label: "Shops & Retail", color: "#0284C7", svg: _svg('<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>') },
    cinema: { label: "Cinema & Leisure", color: "#7C3AED", svg: _svg('<rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>') },
    ward: { label: "Clinics & Wards", color: "#0284C7", svg: _svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 8v8M8 12h8"/>') },
    lab: { label: "Labs & Diagnostics", color: "#2563EB", svg: _svg('<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/>') },
    lecture: { label: "Lecture Theatres", color: "#7C3AED", svg: _svg('<path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/>') },
    library: { label: "Library & Study", color: "#0F766E", svg: _svg('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>') },
    study: { label: "Study Rooms", color: "#0369A1", svg: _svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4"/>') },
    parking: { label: "Parking", color: "#1D4ED8", svg: _svg('<path d="M9 18V6h5a4 4 0 0 1 0 8H9"/>', 2.5) },
    service: {
      label: "Services & Pay Stations", color: "#0369A1", svg: _cardSvg
    },
    services: { label: "Services & Pay Stations", color: "#0369A1", svg: _cardSvg },
    payment: { label: "Pay Station & ATM", color: "#0369A1", svg: _cardSvg },
    room: { label: "Rooms & Spaces", color: "#475569", svg: _svg('<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="15" cy="12" r="1"/>') },
    taxi: { label: "Taxi & Ride-Hailing", color: "#D97706", svg: _svg('<path d="M9 4h6l1 3H8l1-3z"/><path d="M5 10l2-3h10l2 3v6a1 1 0 0 1-1 1h-1v1a1 1 0 0 1-2 0v-1H9v1a1 1 0 0 1-2 0v-1H6a1 1 0 0 1-1-1v-6z"/><circle cx="8" cy="13.5" r="1"/><circle cx="16" cy="13.5" r="1"/>') },
    prayer: { label: "Prayer Room", color: "#0F766E", svg: _svg('<path d="M12 3c-2.5 2-4 4.5-4 7v11h8V10c0-2.5-1.5-5-4-7z"/><path d="M4 21v-7a2 2 0 0 1 2-2h2M20 21v-7a2 2 0 0 0-2-2h-2"/><path d="M2 21h20"/>', 2.1) },
    stairs: { label: "Stairs", color: "#D97706", svg: _svg('<path d="M4 19h5v-4h5v-4h6"/>', 2.3) },
    escalator: { label: "Escalator", color: "#0D9488", svg: _svg('<path d="M4 18h4l8-10h4"/><circle cx="10" cy="8" r="1.5"/><path d="M16 14l3 3m0 0v-3m0 3h-3"/>', 2.3) },
    toilet: { label: "Restrooms", color: "#475569", svg: _svg('<circle cx="9" cy="6" r="2"/><path d="M7 20v-6H6v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4h-1v6"/><circle cx="17" cy="6" r="2"/><path d="M15 20v-5h-1l1.5-5h3l1.5 5h-1v5"/>') },
    dock: { label: "Loading Bay", color: "#B45309", svg: _svg('<rect x="2" y="7" width="13" height="10" rx="1"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="6.5" cy="18.5" r="1.5"/><circle cx="18.5" cy="18.5" r="1.5"/>') },
    staff: { label: "Staff Only", color: "#991B1B", svg: _svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 2.3, 14) },
    first_aid: { label: "First Aid", color: "#DC2626", svg: _svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>', 2.6) },
    medical: { label: "Medical & Emergency", color: "#DC2626", svg: _svg('<path d="M12 5v14M5 12h14"/>', 2.6) },
    security: { label: "Security & Help Desk", color: "#1D4ED8", svg: _svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>') },
    fire_exit: { label: "Fire Exit (Emergency Only)", color: "#B91C1C", svg: _exitSvg },
    emergency_exit: { label: "Emergency Exit", color: "#B91C1C", svg: _exitSvg },
    refuge: { label: "Emergency Refuge / Assembly", color: "#047857", svg: _svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>') }
  };
  const UTILITY_ICON_CATS = new Set(["lift", "stairs", "escalator", "accessible_toilet", "toilet", "aed", "first_aid", "medical", "security", "fire_exit", "emergency_exit", "refuge", "cafe", "parking", "taxi", "prayer", "entrance", "pharmacy", "dock", "staff"]);

  function roomMatchesPoiCat(rm, cat){
    if (!rm || !cat) return false;
    if (cat === "library") return rm.category === "library" || rm.category === "study";
    if (cat === "toilet") return rm.category === "toilet" || rm.category === "accessible_toilet";
    if (cat === "accessible_toilet") return rm.category === "accessible_toilet" || (rm.category === "toilet" && /\b(accessible|disabled|wheelchair|changing\s+places|radar)\b/i.test((rm.name || "") + " " + (rm.note || "")));
    if (cat === "first_aid") return rm.category === "first_aid" || rm.category === "medical" || rm.category === "aed" || /\b(first\s*aid|medical\s*(?:room|point|centre|center)|a&e|accident\s*(?:&|and)\s*emergency|urgent\s*care|paramedic|defib|aed)\b/i.test(rm.name || "");
    if (cat === "security") return rm.category === "security" || /\b(security|help\s*desk|guest\s*services|customer\s*services|control\s*room|lost\s*(?:child|property)|police)\b/i.test(rm.name || "");
    if (cat === "taxi") return rm.category === "taxi" || rm.category === "cab_pickup" || rm.category === "dropoff" || rm.category === "auto_stand" || rm.category === "bike_taxi" || /\b(taxi|cab|uber|ola|rapido|careem|auto[\s-]?stand|ride[\s-]?hail|pick[\s-]?up|drop[\s-]?off|valet)\b/i.test(rm.name || "");
    if (cat === "dining") return rm.category === "dining" || rm.category === "cafe" || /\b(food\s*court|restaurant|dining)\b/i.test(rm.name || "");
    if (cat === "pharmacy") return rm.category === "pharmacy" || /\b(pharmacy|chemist|boots|apothecary|first\s*aid)\b/i.test(rm.name || "");
    if (cat === "prayer") return rm.category === "prayer" || /\b(prayer\s*room|musholla|musalla|mosque|masjid|chapel)\b/i.test(rm.name || "");
    return rm.category === cat;
  }

  function clearIndoorRoomMarkers(){
    indoorRoomMarkerPool.forEach(entry => { try { entry.mk.remove(); } catch (e) {} });
    indoorRoomMarkerPool.clear();
    indoorRoomMarkers.forEach(m => { try { m.remove(); } catch (e) {} });
    indoorRoomMarkers = [];
  }

  let indoorMarkerRefreshTimer = null;
  let indoorMarkerRafId = null;
  function renderIndoorRoomMarkers(floorObj, pack){
    const map = getMap();
    const liveYouMarker = getLiveYouMarker();
    const routeMarkers = getRouteMarkers();
    if (!map || !window.maplibregl || !floorObj || !Array.isArray(floorObj.rooms)){
      clearIndoorRoomMarkers();
      return;
    }
    const activePack = pack || getActiveIndoorPack();
    const tgtCode = state.savedTarget && state.savedTarget.code ? state.savedTarget.code : "";
    const zoom = map.getZoom();
    const canvasEl = map.getCanvas && map.getCanvas();
    const vw = canvasEl ? canvasEl.clientWidth : 1200;
    const vh = canvasEl ? canvasEl.clientHeight : 800;
    const poolFloorPrefix = String((activePack && activePack.id) || (pack && pack.id) || "pk") + "|" + String(floorObj.floor || "U0") + "|";
    const nextPoolKeys = new Set();
    const pruneUnusedIndoorMarkers = () => {
      indoorRoomMarkerPool.forEach((entry, k) => {
        if (!nextPoolKeys.has(k)){
          try { entry.mk.remove(); } catch (e) {}
          indoorRoomMarkerPool.delete(k);
        }
      });
      indoorRoomMarkers = Array.from(indoorRoomMarkerPool.values()).map(e => e.mk);
    };
    const updateMarkerLngLat = (entry, centroid) => {
      if (!entry || !Array.isArray(centroid) || centroid.length < 2) return;
      const lng = centroid[0], lat = centroid[1];
      if (entry.lng !== lng || entry.lat !== lat){
        entry.lng = lng;
        entry.lat = lat;
        entry.mk.setLngLat(centroid);
      }
    };
    const setMarkerElementClasses = (el, clsStr) => {
      if (!el) return;
      // Preserve MapLibre marker classes (`maplibregl-marker`, `maplibregl-marker-anchor-*`) so pooled
      // marker updates NEVER wipe `position: absolute; top: 0; left: 0;` and stretch pills to 100% width!
      const mlClasses = [];
      if (el.classList){
        for (const c of el.classList){
          if (c && c.startsWith("maplibregl-")) mlClasses.push(c);
        }
      }
      const next = mlClasses.length ? (clsStr + " " + mlClasses.join(" ")) : clsStr;
      if (el.className !== next) el.className = next;
    };

    // Clean Route Focus: softly quiet non-route background markers during active Directions or 3D Navigation
    // so Start, Via stops, Floor-Transfer icons, Chevron path & Destination stay visually dominant.
    const rfPts = (state.activePanel === "directions" || document.body.classList.contains("has-route-docked") || document.body.classList.contains("has-wayfind")) ? buildRoutePointList() : [];
    const rfFar = Boolean(rfPts.length >= 2 && CP.haversineMeters(rfPts[0].lat, rfPts[0].lon, rfPts[rfPts.length - 1].lat, rfPts[rfPts.length - 1].lon) > 5000);
    const isCleanRouteFocus = Boolean(rfPts.length >= 2 && !rfFar);
    const routeFocusCodes = new Set();
    const routeFocusNames = new Set();
    if (isCleanRouteFocus){
      const addRf = (pt) => {
        if (!pt) return;
        if (pt.code) routeFocusCodes.add(String(pt.code).toUpperCase());
        const nm = String(pt.note || pt.label || "").trim().toLowerCase();
        if (nm) routeFocusNames.add(nm);
      };
      addRf(state.lastScan);
      addRf(state.savedTarget);
      for (const st of rfPts) addRf(st);
      if (Array.isArray(state.dirViaStops)){
        for (const vs of state.dirViaStops) addRf(vs);
      }
      const chRf = getActiveRouteChain();
      if (chRf && Array.isArray(chRf.stops)){
        for (const st of chRf.stops) addRf(st);
      }
    }

    // Dynamic 4-Tier Semantic Zoom LOD + O(1) Spatial Hash Grid + Adaptive Device Cap
    // Keeps mobile & laptop Chrome at 60fps even on 500-2,000+ spot mega-venues!
    // In Floor Focus mode, render a clean "Architectural Floorplan + Major Landmarks only" view
    // (~8-12 major anchors/key facilities on mobile, up to 16 on desktop) unless navigating a route, zooming deeply in (>= 20.3), or filtering by POI category.
    const isFocus = Boolean(state.floorFocus && activePack && !state.indoorHidden);
    const isPersonalLandmarkPack = Boolean(
      (floorObj && floorObj.isLandmarkOverview) ||
      (activePack && activePack.sector === "personal_arrival")
    );
    const useMajorLandmarksOnly = Boolean(isFocus && !isCleanRouteFocus && !state.poiFilterCat && zoom < 20.3 && !isPersonalLandmarkPack);
    const effZoom = (isFocus && zoom >= 14.2) ? Math.max(zoom, useMajorLandmarksOnly ? 17.6 : 18.8) : zoom;
    const isMegaMobileFloor = Boolean(perfBudget.isMobile && !isFocus && floorObj.rooms.length > 80);
    const effMaxLabels = useMajorLandmarksOnly
      ? (perfBudget.isMobile ? 12 : 16)
      : (isFocus
        ? Math.min(48, Math.round(perfBudget.maxMapLabels * 1.15))
        : (isMegaMobileFloor ? Math.min(perfBudget.maxMapLabels, 26) : perfBudget.maxMapLabels));
    const isCompactFocusFloor = Boolean(useMajorLandmarksOnly && floorObj.rooms.length <= 14);
    const effCellPx = (useMajorLandmarksOnly && !isCompactFocusFloor)
      ? Math.max(58, Math.round(perfBudget.spatialCellPx * 1.25))
      : perfBudget.spatialCellPx;

    const isUnofficialAi = Boolean(activePack && isUnofficialAiPack(activePack));
    const sel = (isPersonalLandmarkPack && floorObj.rooms.length <= 20)
      ? {
          zoomTier: 3,
          items: floorObj.rooms
            .filter(rm => rm && rm.name && Array.isArray(rm.centroid) && rm.centroid.length >= 2)
            .map(rm => ({
              rm,
              isSel: Boolean((state.selectedIndoorRoom && rm.id === state.selectedIndoorRoom) || (tgtCode && rm.code && tgtCode === rm.code)),
              isPoiHit: Boolean(state.poiFilterCat && roomMatchesPoiCat(rm, state.poiFilterCat)),
              isUtil: false,
              isPointPin: true,
              isInUnit: false,
              isLargeUnit: false,
              unitMaxWidthPx: 0
            }))
        }
      : ((LOD && typeof LOD.selectVisibleIndoorLabels === "function")
      ? LOD.selectVisibleIndoorLabels(floorObj.rooms, {
          zoom: effZoom,
          project: (ll) => map.project(ll),
          viewportWidth: vw,
          viewportHeight: vh,
          maxLabels: effMaxLabels,
          cellSize: effCellPx,
          selectedRoomId: state.selectedIndoorRoom || "",
          targetCode: tgtCode,
          priorityCodes: isCleanRouteFocus ? routeFocusCodes : null,
          poiFilterCat: state.poiFilterCat || "",
          roomMatchesPoi: roomMatchesPoiCat,
          isUtil: (rm) => !(floorObj && floorObj.isLandmarkOverview) && Boolean(UTILITY_ICON_CATS.has(rm.category) && POI_META[rm.category]),
          isUnofficialAi,
          isPitch3D: Boolean(typeof map.getPitch === "function" && map.getPitch() >= 25),
          isRouteFocus: isCleanRouteFocus,
          majorLandmarksOnly: useMajorLandmarksOnly
        })
      : { zoomTier: zoom < 16.0 ? 0 : 3, items: [] });

    lastIndoorZoomLod = sel.zoomTier;

    if (sel.zoomTier === 0){
      // During active Directions route view, omit giant center-of-building title pills so they never collide with A / B / L→U pins!
      if (isCleanRouteFocus){
        pruneUnusedIndoorMarkers();
        return;
      }
      // Semantic Zoom Tier 0 (< 16.0): render crisp Wing/Terminal/Building titles only (diff/reused via pool)
      for (const entry of sel.items){
        const rm = entry.rm;
        if (!rm || !Array.isArray(rm.centroid) || rm.centroid.length < 2) continue;
        const lblTxt = rm.wing || rm.name || floorObj.building || "Building";
        const mKey = "wing|" + poolFloorPrefix + lblTxt;
        nextPoolKeys.add(mKey);
        const existing = indoorRoomMarkerPool.get(mKey);
        if (existing && existing.kind === "wing" && existing.map === map){
          existing.centroid = rm.centroid;
          updateMarkerLngLat(existing, rm.centroid);
          continue;
        }
        if (existing){ try { existing.mk.remove(); } catch (_) {} }
        const el = document.createElement("div");
        el.className = "istep-wing-lbl";
        el.textContent = lblTxt;
        el.title = "Zoom into " + lblTxt;
        const rec = { kind: "wing", map, el, centroid: rm.centroid, lng: rm.centroid[0], lat: rm.centroid[1], mk: null };
        el.addEventListener("click", ev => {
          ev.stopPropagation();
          lastIndoorRoomClickAt = Date.now();
          map.easeTo({ center: rec.centroid, zoom: 18.3, pitch: state.indoor3D ? 44 : 0, duration: 480 });
        });
        rec.mk = new window.maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(rm.centroid).addTo(map);
        indoorRoomMarkerPool.set(mKey, rec);
      }
      pruneUnusedIndoorMarkers();
      return;
    }

    const isSatMap = state.layer === "sat";
    // Collect active route marker screen positions from BOTH rendered routeMarkers AND computed transition markers
    // so indoor room/utility labels never collide with A / B / L->U / G->1 route pins (even before updateMapOverlays runs)!
    const routeMarkerPts = [];
    if (isCleanRouteFocus || isPersonalLandmarkPack){
      if (routeMarkers && routeMarkers.length){
        for (const m of routeMarkers){
          try {
            const ll = m.getLngLat();
            const p = map.project(ll);
            if (!p) continue;
            const meta = m._istepMeta || {};
            const connCat = meta.role === "badge-escalator" ? "escalator"
              : (meta.role === "badge-lift" ? "lift"
                : (meta.role === "badge-stairs" ? "stairs"
                  : (meta.role === "badge-door" ? "entrance" : "")));
            routeMarkerPts.push({
              x: p.x,
              y: p.y,
              lat: isFinite(meta.lat) ? meta.lat : ll.lat,
              lon: isFinite(meta.lon) ? meta.lon : ll.lng,
              role: meta.role || "",
              connCat,
              pillX: isFinite(meta.pillPx) ? (p.x + meta.pillPx) : p.x,
              pillY: isFinite(meta.pillPy) ? (p.y + meta.pillPy) : p.y,
              pillHalfW: isFinite(meta.pillHalfW) ? meta.pillHalfW : 0,
              pillHalfH: isFinite(meta.pillHalfH) ? meta.pillHalfH : 0
            });
          } catch (_) {}
        }
      }
      if (liveYouMarker){
        try {
          const yll = liveYouMarker.getLngLat();
          const lp = map.project(yll);
          if (lp) routeMarkerPts.push({ x: lp.x, y: lp.y, lat: yll.lat, lon: yll.lng, isYou: true });
        } catch (_) {}
      }
      try {
        const activeFlUp = String((floorObj && floorObj.floor) || state.indoorFloor || "U0").toUpperCase();
        const rPts = (typeof buildRoutePointList === "function") ? buildRoutePointList() : [];
        if (rPts.length && typeof buildTransitionMarkers === "function"){
          const tm = buildTransitionMarkers(rPts, activeFlUp);
          for (const tpt of tm){
            if (!tpt || !isFinite(tpt.lat) || !isFinite(tpt.lon)) continue;
            if (tpt.role && tpt.role.startsWith("badge-") && tpt.onActiveFl === false) continue;
            const p = map.project([tpt.lon, tpt.lat]);
            if (p){
              const connCat = tpt.role === "badge-escalator" ? "escalator"
                : (tpt.role === "badge-lift" ? "lift"
                  : (tpt.role === "badge-stairs" ? "stairs"
                    : (tpt.role === "badge-door" ? "entrance" : "")));
              routeMarkerPts.push({ x: p.x, y: p.y, lat: tpt.lat, lon: tpt.lon, role: tpt.role || "", connCat });
            }
          }
        }
      } catch (_) {}
    }

    const isWayfindActive = document.body.classList.contains("has-wayfind");
    const activeFlUpForCorridor = String((floorObj && floorObj.floor) || state.indoorFloor || "U0").toUpperCase();
    const pointToFloorRouteMeters = (lat, lon, pts, flUp) => {
      if (!isFinite(lat) || !isFinite(lon) || !Array.isArray(pts) || !pts.length) return Infinity;
      const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
      const mPerDegLat = 111320;
      const mPerDegLon = 111320 * cosLat;
      let best = Infinity;
      let matchedFl = false;
      for (let i = 0; i < pts.length; i++){
        const a = pts[i];
        if (!a || !isFinite(a.lat) || !isFinite(a.lon)) continue;
        const fa = String(a.floor || "U0").toUpperCase();
        if (flUp && fa !== flUp) continue;
        matchedFl = true;
        const ax = (a.lon - lon) * mPerDegLon, ay = (a.lat - lat) * mPerDegLat;
        const da = Math.hypot(ax, ay);
        if (da < best) best = da;
        const b = pts[i + 1];
        if (b && isFinite(b.lat) && isFinite(b.lon)){
          const fb = String(b.floor || "U0").toUpperCase();
          if (!flUp || fb === flUp){
            const bx = (b.lon - lon) * mPerDegLon, by = (b.lat - lat) * mPerDegLat;
            const dx = bx - ax, dy = by - ay;
            const len2 = dx * dx + dy * dy;
            let t = len2 > 1e-6 ? (-(ax * dx + ay * dy) / len2) : 0;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            const d = Math.hypot(ax + t * dx, ay + t * dy);
            if (d < best) best = d;
          }
        }
      }
      return matchedFl ? best : Infinity;
    };

    // During active turn-by-turn navigation (has-wayfind), switch to Corridor Focus Mode:
    // keep Origin/Destination/active connectors plus up to 7 closest passing shops within 28 m of the route,
    // hiding far-away off-route shops & off-route utility/parking/exit clutter.
    let renderList = sel.items;
    if (isWayfindActive && isCleanRouteFocus){
      if (!isPersonalLandmarkPack){
        const keptMust = [];
        const corridorBreadcrumbs = [];
        for (const c of sel.items){
          const { rm, isSel, isPoiHit, isUtil, isLargeUnit } = c;
          const onRouteItem = Boolean(
            (rm.code && routeFocusCodes.has(String(rm.code).toUpperCase())) ||
            (rm.name && routeFocusNames.has(String(rm.name).trim().toLowerCase()))
          );
          if (onRouteItem || isSel || isPoiHit){
            keptMust.push(c);
            continue;
          }
          // Suppress off-route utility icons (unrelated exit doors, P icons, unused stairs/lifts/toilets) during live nav
          if (isUtil) continue;
          if (!Array.isArray(rm.centroid) || rm.centroid.length < 2) continue;
          const dM = pointToFloorRouteMeters(rm.centroid[1], rm.centroid[0], rfPts, activeFlUpForCorridor);
          if (dM <= 28){
            const rankD = (isLargeUnit || rm.category === "anchor") ? (dM * 0.82) : dM;
            corridorBreadcrumbs.push({ c, rankD });
          }
        }
        corridorBreadcrumbs.sort((a, b) => a.rankD - b.rankD);
        renderList = keptMust.concat(corridorBreadcrumbs.slice(0, 7).map(x => x.c));
      }
    }

    const placedArrivalBoxes = [];
    const arrivalProjMap = new Map();
    const isParkArrivalRoom = (rm) => Boolean(
      rm && (
        rm.recommendedParking ||
        rm.role === "recommended_parking" ||
        rm.id === "recommended-parking" ||
        (activePack && activePack.recommendedParking && rm.code && String(rm.code).toUpperCase() === String(activePack.recommendedParking.code || "").toUpperCase())
      )
    );
    const isTargetArrivalRoom = (rm) => Boolean(
      rm && (
        rm.id === "target-main" ||
        rm.role === "target_main" ||
        (tgtCode && rm.code && String(rm.code).toUpperCase() === String(tgtCode).toUpperCase())
      )
    );
    if (isPersonalLandmarkPack){
      for (const rp of routeMarkerPts){
        if (rp.role === "scan" || rp.role === "target" || rp.isYou){
          placedArrivalBoxes.push([rp.x - 22, rp.y - 48, rp.x + 22, rp.y + 20]);
        } else if (rp.pillHalfW > 0 && rp.pillHalfH > 0){
          placedArrivalBoxes.push([rp.pillX - rp.pillHalfW - 6, rp.pillY - rp.pillHalfH - 6, rp.pillX + rp.pillHalfW + 6, rp.pillY + rp.pillHalfH + 6]);
        }
      }
      // Reserve EVERY landmark's exact GPS dot first so no label pill ever covers another pin's exact dot!
      for (const c of renderList){
        const rm = c && c.rm;
        if (!rm || !Array.isArray(rm.centroid) || rm.centroid.length < 2) continue;
        try {
          const sp = map.project(rm.centroid);
          if (!sp) continue;
          arrivalProjMap.set(rm, sp);
          const dotR = isParkArrivalRoom(rm) ? 13 : 8;
          placedArrivalBoxes.push([sp.x - dotR, sp.y - dotR, sp.x + dotR, sp.y + dotR]);
        } catch (_) {}
      }
    }
    const mapContEl = map && map.getContainer ? map.getContainer() : null;
    const mapViewW = (mapContEl && mapContEl.clientWidth) ? mapContEl.clientWidth : window.innerWidth;
    const mapViewH = (mapContEl && mapContEl.clientHeight) ? mapContEl.clientHeight : window.innerHeight;
    const isDeskArrival = window.innerWidth >= 920;
    const isDirLeftOpen = Boolean(isDeskArrival && !document.body.classList.contains("has-wayfind") && $("dir-panel") && $("dir-panel").classList.contains("show"));
    const arrivalSafeL = isDirLeftOpen ? 426 : (isDeskArrival ? 18 : 10);
    const arrivalSafeR = mapViewW - (isDeskArrival ? 72 : 58);
    let arrivalSafeT = isDeskArrival ? 16 : 184;
    let arrivalSafeB = mapViewH - (isDeskArrival ? 16 : 114);
    if (!isDeskArrival && mapContEl){
      try {
        const mRect = mapContEl.getBoundingClientRect();
        const topCard = document.body.classList.contains("has-dir-mode") ? $("dp-top-card") : document.querySelector(".top-bar");
        if (topCard && getComputedStyle(topCard).display !== "none"){
          arrivalSafeT = Math.max(arrivalSafeT, Math.round(topCard.getBoundingClientRect().bottom - mRect.top + 8));
        }
        const pbEl = $("area-park-banner");
        const rsEl = $("dp-route-sheet");
        if (pbEl && !pbEl.hidden && document.body.classList.contains("has-area-park-banner") && !document.body.classList.contains("has-dir-steps")){
          arrivalSafeB = Math.min(arrivalSafeB, Math.round(pbEl.getBoundingClientRect().top - mRect.top - 8));
        } else if (rsEl && getComputedStyle(rsEl).display !== "none"){
          arrivalSafeB = Math.min(arrivalSafeB, Math.round(rsEl.getBoundingClientRect().top - mRect.top - 8));
        }
        if (arrivalSafeB < arrivalSafeT + 90) arrivalSafeB = Math.min(mapViewH - 20, arrivalSafeT + 90);
      } catch (_) {}
    }
    for (const c of renderList){
      const { rm, isSel, isPoiHit, isUtil, isPointPin, isInUnit, isLargeUnit, unitMaxWidthPx, isZonePill, isRoomMicro, shortLabel } = c;
      if (isZonePill && Array.isArray(rm.centroid) && rm.centroid.length >= 2){
        if (isCleanRouteFocus) continue;
        const zCol = rm.zoneColor || "#475569";
        const zKey = "zpill|" + poolFloorPrefix + String(rm.fullZone || rm.name);
        const zSig = rm.name + "|" + zCol;
        nextPoolKeys.add(zKey);
        const exZ = indoorRoomMarkerPool.get(zKey);
        if (exZ && exZ.kind === "zpill" && exZ.map === map){
          if (exZ.sig !== zSig){ exZ.sig = zSig; exZ.el.textContent = rm.name; exZ.el.style.setProperty("--z-col", zCol); }
          updateMarkerLngLat(exZ, rm.centroid);
          continue;
        }
        if (exZ){ try { exZ.mk.remove(); } catch (_) {} }
        const elZ = document.createElement("div");
        elZ.className = "istep-zone-pill";
        elZ.style.setProperty("--z-col", zCol);
        elZ.textContent = rm.name;
        elZ.title = (rm.fullZone || rm.name) + ": tap to zoom in";
        const recZ = { kind: "zpill", map, el: elZ, sig: zSig, lng: rm.centroid[0], lat: rm.centroid[1], mk: null };
        elZ.addEventListener("click", ev => { ev.stopPropagation(); map.easeTo({ center: rm.centroid, zoom: Math.max(18.4, map.getZoom() + 1), duration: 420 }); });
        recZ.mk = new window.maplibregl.Marker({ element: elZ, anchor: "center" }).setLngLat(rm.centroid).addTo(map);
        indoorRoomMarkerPool.set(zKey, recZ);
        continue;
      }
      const isConnectorRoom = rm && (rm.category === "lift" || rm.category === "escalator" || rm.category === "stairs");
      if (isPersonalLandmarkPack && Array.isArray(rm.centroid) && rm.centroid.length >= 2){
        const isParkRm = isParkArrivalRoom(rm);
        const isTargetRm = isTargetArrivalRoom(rm);
        const isIndepRm = !isParkRm && !isTargetRm && rm.inRoute === false;
        const sp = arrivalProjMap.get(rm) || (() => { try { return map.project(rm.centroid); } catch (_) { return null; } })();
        const underPin = Boolean(sp && routeMarkerPts.some(rp => (rp.role === "scan" || rp.role === "target" || rp.isYou) && Math.hypot(rp.x - sp.x, rp.y - sp.y) < 18));
        const dotR = isParkRm ? 13 : 7;
        let pillDx = 0, pillDy = underPin ? 30 : -(dotR + 18);
        if (sp){
          try {
            const estW = Math.max(62, Math.min(186, Math.round(String(rm.name || "").length * 6.9 + 20)));
            const estH = 26;
            const hw = estW / 2, hh = estH / 2;
            const candOffsets = underPin
              ? [[0, 30], [hw + 24, -4], [-(hw + 24), -4], [0, -58], [hw + 20, 28], [-(hw + 20), 28], [hw + 24, -38], [-(hw + 24), -38], [0, 56]]
              : [
                  [0, -(dotR + hh + 6)],
                  [0, (dotR + hh + 6)],
                  [hw + dotR + 8, 0],
                  [-(hw + dotR + 8), 0],
                  [hw + dotR + 4, -(dotR + hh + 4)],
                  [-(hw + dotR + 4), -(dotR + hh + 4)],
                  [hw + dotR + 4, (dotR + hh + 4)],
                  [-(hw + dotR + 4), (dotR + hh + 4)],
                  [0, -(dotR + hh + 28)],
                  [0, (dotR + hh + 28)],
                  [hw + dotR + 12, -(dotR + hh + 24)],
                  [-(hw + dotR + 12), -(dotR + hh + 24)],
                  [hw + dotR + 12, (dotR + hh + 24)],
                  [-(hw + dotR + 12), (dotR + hh + 24)]
                ];
            let bestCo = candOffsets[0], bestScore = Infinity;
            for (const rawCo of candOffsets){
              const minDx = (arrivalSafeL + hw + 2) - sp.x;
              const maxDx = (arrivalSafeR - hw - 2) - sp.x;
              const dxClamped = (minDx <= maxDx) ? Math.max(minDx, Math.min(maxDx, rawCo[0])) : rawCo[0];
              const co = [Math.round(dxClamped), Math.round(rawCo[1])];
              const cx = sp.x + co[0], cy = sp.y + co[1];
              const x0 = cx - hw - 3, y0 = cy - hh - 3, x1 = cx + hw + 3, y1 = cy + hh + 3;
              let sc = Math.hypot(co[0], co[1]) * 0.55 + Math.abs(dxClamped - rawCo[0]) * 1.4;
              if (x0 < arrivalSafeL) sc += 5000 + (arrivalSafeL - x0) * 20;
              if (x1 > arrivalSafeR) sc += 5000 + (x1 - arrivalSafeR) * 20;
              if (y0 < arrivalSafeT) sc += 2400 + (arrivalSafeT - y0) * 8;
              if (y1 > arrivalSafeB) sc += 2400 + (y1 - arrivalSafeB) * 8;
              for (const b of placedArrivalBoxes){
                const ovX = Math.min(x1, b[2]) - Math.max(x0, b[0]);
                const ovY = Math.min(y1, b[3]) - Math.max(y0, b[1]);
                if (ovX > 0 && ovY > 0) sc += 1400 + ovX * ovY * 2.5;
              }
              if (sc < bestScore){
                bestScore = sc;
                bestCo = co;
                if (sc < 24) break;
              }
            }
            pillDx = bestCo[0];
            pillDy = bestCo[1];
            const fx = sp.x + pillDx, fy = sp.y + pillDy;
            placedArrivalBoxes.push([fx - hw - 3, fy - hh - 3, fx + hw + 3, fy + hh + 3]);
          } catch (_) {}
        }
        const wCls = ["istep-arrival-pin"];
        if (isParkRm) wCls.push("is-park");
        else if (isTargetRm || rm.category === "entrance") wCls.push("is-target");
        else if (isIndepRm) wCls.push("is-indep");
        if (isSel && !isCleanRouteFocus) wCls.push("is-sel");
        const wClsStr = wCls.join(" ");
        const pCls = ["istep-rm-txt", "is-point-pin", "is-arrival-lm", "iap-pill", "cat-" + (rm.category || "landmark")];
        if (isSel && !isCleanRouteFocus) pCls.push("is-sel");
        else if (isPoiHit) pCls.push("is-poi-hit");
        const pClsStr = pCls.join(" ");
        const stemDist = Math.hypot(pillDx, pillDy);
        const showStem = Boolean(!underPin && stemDist > dotR + 4);
        const dotClsStr = "iap-dot" + (isParkRm ? " is-park" : "") + (underPin && !isParkRm ? " is-under-pin" : "");
        const titleStr = rm.name + (rm.note ? (" · " + rm.note) : "") + (rm.code ? (" · " + rm.code) : "");
        const arrSig = [wClsStr, pClsStr, dotClsStr, Math.round(pillDx), Math.round(pillDy), showStem ? 1 : 0, rm.name || "", titleStr].join("|");
        const mKey = "arr|" + poolFloorPrefix + String(rm.id || rm.code || rm.name);
        nextPoolKeys.add(mKey);
        const existingArr = indoorRoomMarkerPool.get(mKey);
        if (existingArr && existingArr.kind === "arr" && existingArr.map === map){
          existingArr.roomId = rm.id;
          if (existingArr.sig !== arrSig){
            existingArr.sig = arrSig;
            const wrap = existingArr.el;
            setMarkerElementClasses(wrap, wClsStr);
            wrap.style.setProperty("--iap-px", Math.round(pillDx) + "px");
            wrap.style.setProperty("--iap-py", Math.round(pillDy) + "px");
            if (showStem){
              const stemAng = Math.atan2(pillDy, pillDx) * (180 / Math.PI);
              wrap.style.setProperty("--iap-a", stemAng.toFixed(1) + "deg");
              wrap.style.setProperty("--iap-l", Math.max(0, stemDist - 4).toFixed(1) + "px");
              if (!existingArr.stemEl){
                const stem = document.createElement("span");
                stem.className = "iap-stem";
                wrap.insertBefore(stem, wrap.firstChild);
                existingArr.stemEl = stem;
              }
            } else if (existingArr.stemEl){
              existingArr.stemEl.remove();
              existingArr.stemEl = null;
            }
            existingArr.dotEl.className = dotClsStr;
            existingArr.dotEl.textContent = isParkRm ? "P" : "";
            existingArr.pillEl.className = pClsStr;
            existingArr.pillEl.textContent = rm.name;
            wrap.title = titleStr;
          }
          updateMarkerLngLat(existingArr, rm.centroid);
          continue;
        }
        if (existingArr){ try { existingArr.mk.remove(); } catch (_) {} }
        const wrap = document.createElement("div");
        wrap.className = wClsStr;
        wrap.style.setProperty("--iap-px", Math.round(pillDx) + "px");
        wrap.style.setProperty("--iap-py", Math.round(pillDy) + "px");
        let stemEl = null;
        if (showStem){
          stemEl = document.createElement("span");
          stemEl.className = "iap-stem";
          const stemAng = Math.atan2(pillDy, pillDx) * (180 / Math.PI);
          wrap.style.setProperty("--iap-a", stemAng.toFixed(1) + "deg");
          wrap.style.setProperty("--iap-l", Math.max(0, stemDist - 4).toFixed(1) + "px");
          wrap.appendChild(stemEl);
        }
        const dot = document.createElement("span");
        dot.className = dotClsStr;
        if (isParkRm) dot.textContent = "P";
        wrap.appendChild(dot);
        const pill = document.createElement("span");
        pill.className = pClsStr;
        pill.textContent = rm.name;
        wrap.appendChild(pill);
        wrap.title = titleStr;
        const recArr = { kind: "arr", map, el: wrap, stemEl, dotEl: dot, pillEl: pill, roomId: rm.id, sig: arrSig, lng: rm.centroid[0], lat: rm.centroid[1], mk: null };
        wrap.addEventListener("click", ev => {
          ev.stopPropagation();
          lastIndoorRoomClickAt = Date.now();
          selectIndoorRoomById(recArr.roomId);
        });
        // ALWAYS mount at exact [0, 0] on rm.centroid — ZERO geographic drift!
        recArr.mk = new window.maplibregl.Marker({ element: wrap, anchor: "center" }).setLngLat(rm.centroid).addTo(map);
        indoorRoomMarkerPool.set(mKey, recArr);
        continue;
      }
      if (routeMarkerPts.length && Array.isArray(rm.centroid) && rm.centroid.length >= 2){
        try {
          const sp = map.project(rm.centroid);
          const rmLon = rm.centroid[0], rmLat = rm.centroid[1];
          const clearPx = isConnectorRoom ? 60 : 48;
          const blockedByRoute = routeMarkerPts.some(rp => {
            if (Math.hypot(rp.x - sp.x, rp.y - sp.y) < (rp.isYou ? 58 : clearPx)) return true;
            // Suppress any room/POI overlapping the placed transfer callout pill's bounding box
            if (rp.pillHalfW > 0 && rp.pillHalfH > 0){
              const padX = isConnectorRoom ? 22 : 16;
              const padY = isConnectorRoom ? 18 : 14;
              if (Math.abs(sp.x - rp.pillX) < (rp.pillHalfW + padX) && Math.abs(sp.y - rp.pillY) < (rp.pillHalfH + padY)) return true;
            }
            // Deduplicate venue connector POI squares (e.g. brown escalator icon) right beside the active route's own Escalator/Lift/Stairs transfer pill
            if (isConnectorRoom && rp.connCat && rp.connCat === rm.category){
              if (Math.hypot(rp.x - sp.x, rp.y - sp.y) < 100) return true;
              if (isFinite(rp.lat) && isFinite(rp.lon) && CP.haversineMeters(rp.lat, rp.lon, rmLat, rmLon) < 14) return true;
            }
            return false;
          });
          if (blockedByRoute) continue;
        } catch (_) {}
      }
      const onRoute = isCleanRouteFocus && Boolean(
        (rm.code && routeFocusCodes.has(String(rm.code).toUpperCase())) ||
        (rm.name && routeFocusNames.has(String(rm.name).trim().toLowerCase()))
      );
      const isQuiet = Boolean(isCleanRouteFocus && !isSel && !isPoiHit && !onRoute);
      const effOgMk = pack && pack.outages ? resolveEffectiveOutagesClient(pack.outages) : null;
      const isOutageRm = Boolean(isItemMarkedOutage(pack, rm) || (effOgMk && effOgMk.disableAllLifts && rm.category === "lift"));
      const renderAsPoiIcon = Boolean(isUtil && (!isSel || (isCleanRouteFocus && isConnectorRoom)));
      const titleStr = rm.name + (isOutageRm ? (isConnectorRoom ? " · OUT OF SERVICE" : " · TEMPORARILY CLOSED") : "") + (rm.wing ? (" · " + rm.wing) : "") + (rm.code ? (" · " + rm.code) : "");
      let clsStr = "";
      let txtStr = "";
      let maxWStr = "";
      // During active Directions, never turn lifts/escalators/stairs into giant red text pills (compact icon only, since L->U/G->1 badges already mark them)
      const zColRm = rm.zoneColor || "";
      let hostClsStr = "";
      if (renderAsPoiIcon){
        const cls = ["istep-poi-ic", "cat-" + rm.category];
        const hCls = ["istep-poi-mk"];
        if (isOutageRm) cls.push("istep-rm-pin", "is-outage");
        if (isPoiHit){ cls.push("is-poi-hit"); hCls.push("is-poi-hit"); }
        if (isSel && !isCleanRouteFocus){ cls.push("is-sel"); hCls.push("is-sel"); }
        if (isQuiet){ cls.push("is-route-quiet"); hCls.push("is-route-quiet"); }
        clsStr = cls.join(" ");
        hostClsStr = hCls.join(" ");
      } else if (isRoomMicro && !isSel && !isPoiHit){
        const gpuLabelsVisible = Boolean(
          map.getLayer("istep-indoor-room-labels") &&
          map.getLayoutProperty("istep-indoor-room-labels", "visibility") !== "none"
        );
        const hasRealUnitPolyRm = Boolean(LOD && typeof LOD.hasRealUnitPolygon === "function" ? LOD.hasRealUnitPolygon(rm, isUnofficialAi) : (Array.isArray(rm.polygon) && rm.polygon.length >= 4 && rm.geometrySource !== "point"));
        if (!isOutageRm && hasRealUnitPolyRm && zoom >= 17.8 && zoom < 19.0 && gpuLabelsVisible) continue;
        const cls = ["istep-rm-micro"];
        if (isOutageRm) cls.push("is-outage");
        if (isQuiet) cls.push("is-route-quiet");
        clsStr = cls.join(" ");
        txtStr = (isOutageRm ? "⚠" : "") + (shortLabel || rm.roomCode || rm.name);
      } else {
        const cls = ["istep-rm-txt"];
        if (isOutageRm) cls.push("is-outage");
        if (isInUnit){
          cls.push("is-in-unit", "cat-" + (rm.category || "room"));
          if (isLargeUnit) cls.push("is-anchor");
          if (unitMaxWidthPx > 0) maxWStr = Math.max(68, unitMaxWidthPx) + "px";
        } else if (isPointPin){
          cls.push("is-point-pin", "cat-" + (rm.category || "room"));
        }
        if (isSatMap && !isPointPin) cls.push("on-sat");
        if (rm.category === "skybridge") cls.push("is-sky");
        if (isSel && !isCleanRouteFocus){
          cls.push("is-sel");
          const chRt = getActiveRouteChain();
          if (chRt && Array.isArray(chRt.stops) && chRt.stops.length >= 2){
            const rmCodeUp = rm.code ? String(rm.code).toUpperCase() : "";
            const rLon = Array.isArray(rm.centroid) ? Number(rm.centroid[0]) : NaN;
            const rLat = Array.isArray(rm.centroid) ? Number(rm.centroid[1]) : NaN;
            const epMatches = (pt) => {
              if (!pt) return false;
              if (rmCodeUp && pt.code && String(pt.code).toUpperCase() === rmCodeUp) return true;
              return isFinite(rLat) && isFinite(rLon) && isFinite(pt.lat) && isFinite(pt.lon) && CP.haversineMeters(rLat, rLon, pt.lat, pt.lon) <= 8;
            };
            if (epMatches(state.savedTarget) || epMatches(state.lastScan)) cls.push("is-under-rt-pin");
          }
        }
        else if (isPoiHit) cls.push("is-poi-hit");
        else if (isQuiet) cls.push("is-route-quiet");
        clsStr = cls.join(" ");
        txtStr = (isOutageRm ? "⚠ " : "") + rm.name;
      }
      const mkKind = renderAsPoiIcon ? "poi" : "txt";
      const mKey = mkKind + "|" + poolFloorPrefix + String(rm.id || rm.code || rm.name);
      const mkSig = renderAsPoiIcon ? (hostClsStr + "|" + clsStr + "|" + rm.category + "|" + titleStr) : (clsStr + "|" + txtStr + "|" + maxWStr + "|" + zColRm + "|" + titleStr);
      nextPoolKeys.add(mKey);
      const existing = indoorRoomMarkerPool.get(mKey);
      if (existing && existing.kind === mkKind && existing.map === map){
        existing.roomId = rm.id;
        if (existing.sig !== mkSig){
          existing.sig = mkSig;
          const el = existing.el;
          if (renderAsPoiIcon){
            setMarkerElementClasses(el, hostClsStr);
            const inner = existing.innerEl;
            if (inner){
              if (inner.className !== clsStr) inner.className = clsStr;
              if (existing.cat !== rm.category){
                inner.innerHTML = POI_META[rm.category].svg;
                existing.cat = rm.category;
              }
            }
          } else {
            setMarkerElementClasses(el, clsStr);
            if (el.textContent !== txtStr) el.textContent = txtStr;
            if (el.style.maxWidth !== maxWStr) el.style.maxWidth = maxWStr;
            if (zColRm) el.style.setProperty("--z-col", zColRm);
            else el.style.removeProperty("--z-col");
          }
          if (el.title !== titleStr) el.title = titleStr;
        }
        updateMarkerLngLat(existing, rm.centroid);
        continue;
      }
      if (existing){ try { existing.mk.remove(); } catch (_) {} }
      const el = document.createElement("div");
      let innerEl = null;
      if (renderAsPoiIcon){
        el.className = hostClsStr;
        innerEl = document.createElement("span");
        innerEl.className = clsStr;
        innerEl.innerHTML = POI_META[rm.category].svg;
        el.appendChild(innerEl);
      } else {
        el.className = clsStr;
        if (maxWStr) el.style.maxWidth = maxWStr;
        if (zColRm) el.style.setProperty("--z-col", zColRm);
        el.textContent = txtStr;
      }
      el.title = titleStr;
      const rec = { kind: mkKind, map, el, innerEl, roomId: rm.id, cat: rm.category, sig: mkSig, lng: rm.centroid[0], lat: rm.centroid[1], mk: null };
      el.addEventListener("click", ev => {
        ev.stopPropagation();
        lastIndoorRoomClickAt = Date.now();
        selectIndoorRoomById(rec.roomId);
      });
      rec.mk = new window.maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(rm.centroid).addTo(map);
      indoorRoomMarkerPool.set(mKey, rec);
    }
    pruneUnusedIndoorMarkers();
  }

  function clearIndoorImageOverlay(){
    const map = getMap();
    activeIndoorImgUrl = "";
    if (!map) return;
    try {
      if (map.getLayer("istep-indoor-img-layer")) map.removeLayer("istep-indoor-img-layer");
      if (map.getSource("istep-indoor-img")) map.removeSource("istep-indoor-img");
    } catch (e) {}
  }

  function isSafeOverlayImageUrl(raw){
    const s = String(raw || "").trim();
    if (!s) return false;
    if (/^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(s)) return true;
    if (/^\/(?!\/)|^\.\//.test(s)) return true;
    try {
      const u = new URL(s, location.origin);
      return u.origin === location.origin && (u.protocol === "https:" || u.protocol === "http:");
    } catch (_) { return false; }
  }
  function syncIndoorImageOverlay(floorObj){
    const map = getMap();
    if (!map || !floorObj || !floorObj.imageOverlay || !isSafeOverlayImageUrl(floorObj.imageOverlay.url) || !Array.isArray(floorObj.imageOverlay.coordinates)){
      if (activeIndoorImgUrl) clearIndoorImageOverlay();
      return;
    }
    const ov = floorObj.imageOverlay;
    if (activeIndoorImgUrl === ov.url && map.getSource("istep-indoor-img")) return;
    clearIndoorImageOverlay();
    try {
      map.addSource("istep-indoor-img", { type: "image", url: ov.url, coordinates: ov.coordinates });
      const beforeId = map.getLayer("istep-indoor-rooms-2d") ? "istep-indoor-rooms-2d" : undefined;
      map.addLayer({
        id: "istep-indoor-img-layer",
        type: "raster",
        source: "istep-indoor-img",
        paint: { "raster-opacity": isFinite(ov.opacity) ? ov.opacity : 0.88, "raster-fade-duration": 120 }
      }, beforeId);
      activeIndoorImgUrl = ov.url;
    } catch (e) {}
  }

  function findIndoorRoomById(roomId){
    const pack = getActiveIndoorPack();
    if (!pack || !roomId || !Array.isArray(pack.indoorFloors)) return null;
    const idStr = String(roomId);
    const activeFlKey = String(state.indoorFloor || "").toUpperCase();
    const orderedFloors = pack.indoorFloors.slice().sort((a, b) => {
      const aAct = (a && String(a.floor || "").toUpperCase() === activeFlKey) ? 1 : 0;
      const bAct = (b && String(b.floor || "").toUpperCase() === activeFlKey) ? 1 : 0;
      return bAct - aAct;
    });
    for (const fl of orderedFloors){
      const list = (fl && fl.rooms) || [];
      for (let i = 0; i < list.length; i++){
        const r = list[i];
        if (r && String(r.id || ("rm_" + i)) === idStr) return { room: r, floorObj: fl, pack };
      }
    }
    return null;
  }

  function closeIndoorRoomPop(){
    const hadSel = Boolean(state.selectedIndoorRoom);
    state.selectedIndoorRoom = null;
    if (hadSel) syncIndoorMapView();
  }

  const _roomStepCache = new WeakMap();
  function resolveRoomIndoorStep(room, floorObj){
    const flKey = String((floorObj && floorObj.floor) || state.indoorFloor || "U0");
    if (room && typeof room === "object"){
      const cKey = (room.code || "") + "|" + flKey + "|" + (Array.isArray(room.centroid) ? (room.centroid[0] + "," + room.centroid[1]) : "");
      const hit = _roomStepCache.get(room);
      if (hit && hit.k === cKey) return hit.v;
    }
    let res = null;
    if (room && room.code){
      try {
        const d = CP.decode(room.code);
        res = {
          code: d.canonicalCode || d.code,
          urlCode: d.urlCode || d.code,
          lat: d.lat, lon: d.lon,
          floor: d.floor || (room && room.floor) || (floorObj && floorObj.floor) || "U0",
          spot: d.spot || "",
          anchorName: (d.anchor && d.anchor.name) || ""
        };
      } catch (e) {}
    }
    if (!res){
      const cen = (room && Array.isArray(room.centroid) && room.centroid.length >= 2) ? room.centroid : [state.lon, state.lat];
      const sp = (room && room.name ? room.name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) : "");
      const enc = CP.encode(cen[1], cen[0], { floor: flKey, spot: sp });
      res = {
        code: enc.code, urlCode: enc.urlCode || enc.code,
        lat: enc.center.lat, lon: enc.center.lon,
        floor: enc.floor || flKey, spot: enc.spot || sp,
        anchorName: (enc.anchor && enc.anchor.name) || ""
      };
    }
    if (room && typeof room === "object"){
      const cKey = (room.code || "") + "|" + flKey + "|" + (Array.isArray(room.centroid) ? (room.centroid[0] + "," + room.centroid[1]) : "");
      _roomStepCache.set(room, { k: cKey, v: res });
    }
    return res;
  }

  function safeHttpsPhotoUrl(raw){
    const s = String(raw || "").trim();
    if (!s || s.length > 300) return "";
    try {
      const u = new URL(s);
      return u.protocol === "https:" ? u.href : "";
    } catch (_e) { return ""; }
  }

  function renderPinPhotoBox(room, spotMeta){
    const box = $("pc-photo-box");
    if (!box) return;
    const photoUrl = safeHttpsPhotoUrl((spotMeta && spotMeta.photoUrl) || (room && room.photoUrl));
    if (!photoUrl){
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    const cap = String((spotMeta && spotMeta.photoCaption) || (room && room.photoCaption) || (room && room.name) || "").trim().slice(0, 80);
    box.innerHTML = '<img src="' + escapeHtml(photoUrl) + '" alt="' + escapeHtml(cap || "Doorway view") + '" loading="lazy" referrerpolicy="no-referrer">' +
      (cap ? ('<span class="pc-photo-cap">' + escapeHtml(cap) + '</span>') : "");
    const img = box.querySelector("img");
    if (img) img.addEventListener("error", () => { box.hidden = true; box.innerHTML = ""; }, { once: true });
    box.hidden = false;
  }

  function renderPinRoomBadges(room, floorObj){
    const bar = $("pc-room-bar");
    if (!bar) return;
    if (!room){
      bar.innerHTML = "";
      syncPinHereBadge();
      renderPinPhotoBox(null, null);
      renderPinMetaRows(null, null);
      renderPinFeaturedBox(null, null, null);
      renderPinTflBox(null, null, null);
      renderPinCurbsideBox(null, null);
      return;
    }
    const b = [];
    const actPkForFl = getActiveIndoorPack();
    let flLblTxt = floorObj ? (floorObj.label || ("Floor " + (floorObj.shortLabel || floorObj.floor))) : "";
    if (flLblTxt && actPkForFl && actPkForFl.name){
      const vEsc = actPkForFl.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      flLblTxt = flLblTxt.replace(new RegExp("\\s*[·\\-–—]\\s*" + vEsc + "$", "i"), "").trim();
    }
    if (flLblTxt) b.push('<span class="pc-rm-badge fl">' + escapeHtml(flLblTxt) + '</span>');
    const spotMeta = findPackSpotMetaForRoom(room, getActiveIndoorPack());
    if (spotMeta && spotMeta.zone){
      const zStyle = spotMeta.zoneColor && /^#[0-9a-fA-F]{6}$/.test(spotMeta.zoneColor) ? ('background:' + escapeHtml(spotMeta.zoneColor) + ';color:#fff;border-color:transparent') : '';
      b.push('<span class="pc-rm-badge" style="' + zStyle + '">' + escapeHtml(spotMeta.zone) + '</span>');
    } else if (room.wing && !flLblTxt.toLowerCase().includes(String(room.wing).toLowerCase())) {
      b.push('<span class="pc-rm-badge">' + escapeHtml(room.wing) + '</span>');
    }
    const hrsBadge = spotMeta && spotMeta.openingHours ? renderOpenBadgeHtml(spotMeta.openingHours, false, 0) : "";
    if (hrsBadge) b.push(hrsBadge);
    const actPkBadge = getActiveIndoorPack();
    const effOgBadge = actPkBadge && actPkBadge.outages ? resolveEffectiveOutagesClient(actPkBadge.outages) : null;
    const isOutagePin = Boolean(isItemMarkedOutage(actPkBadge, room) || (spotMeta && isItemMarkedOutage(actPkBadge, spotMeta)) || (effOgBadge && effOgBadge.disableAllLifts && room.category === "lift"));
    const isEmergencyExitPin = Boolean(room.category === "fire_exit" || room.category === "emergency_exit" || room.emergencyOnly || (spotMeta && spotMeta.emergencyOnly));
    const isNonSfRoom = room.category === "stairs" || room.category === "escalator";
    if (isOutagePin) {
      const oLbl = (room.category === "lift" || room.category === "escalator" || room.category === "stairs") ? "⚠ Out of Service" : "⚠ Temporarily Closed";
      b.push('<span class="pc-rm-badge" style="background:#FEE2E2;color:#B91C1C;border-color:#FCA5A5">' + oLbl + '</span>');
    } else if (room.stepFree && !isNonSfRoom) {
      b.push('<span class="pc-rm-badge sf">' + uiIcon("wheelchair", 11) + ' <span>Step-Free</span></span>');
    } else if (room.category === "escalator") b.push('<span class="pc-rm-badge">Escalator (Not Step-Free)</span>');
    else if (room.category === "stairs") b.push('<span class="pc-rm-badge">Stairs Only</span>');
    if (isEmergencyExitPin) b.push('<span class="pc-rm-badge" style="background:#FEE2E2;color:#991B1B;border-color:#FCA5A5">🚨 Emergency Use Only</span>');
    if (room.accessTier === "staff") b.push('<span class="pc-rm-badge staff">&#x1F512; Staff</span>');
    else if (room.accessTier === "courier") b.push('<span class="pc-rm-badge courier">&#x1F69A; Courier</span>');
    bar.innerHTML = b.join("");
    syncPinHereBadge();
    renderPinPhotoBox(room, spotMeta);
    renderPinMetaRows(room, floorObj, spotMeta);
    renderPinFeaturedBox(room, spotMeta, getActiveIndoorPack());
    renderPinTflBox(room, spotMeta, getActiveIndoorPack());
    renderPinCurbsideBox(room, floorObj);
  }

  function renderPinFeaturedBox(room, spotMeta, packArg){
    const box = $("pc-featured-box");
    if (!box) return;
    const pack = packArg || getActiveIndoorPack();
    // 1. Check Tier 1-3 Commercial Sponsor or Vacant Unit ("To Let") first across BOTH spotMeta & room
    const comm = window.IndoorStepCommercial;
    const sponsorHit = (comm && typeof comm.findSponsorForSpot === "function")
      ? (comm.findSponsorForSpot(pack, spotMeta) || comm.findSponsorForSpot(pack, room))
      : null;
    const vacantHit = (!sponsorHit && comm && typeof comm.findVacantForSpot === "function")
      ? (comm.findVacantForSpot(pack, spotMeta) || comm.findVacantForSpot(pack, room))
      : null;
    if (sponsorHit){
      const ctaHtml = sponsorHit.ctaUrl
        ? ('<a class="pc-feat-cta" href="' + escapeHtml(sponsorHit.ctaUrl) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;font-size:12px;font-weight:700;color:#2340EA;text-decoration:none">' + escapeHtml(sponsorHit.ctaLabel || "Learn more") + ' &rarr;</a>')
        : '';
      box.innerHTML =
        '<div class="pc-feat-top">' +
          '<span class="pc-feat-pill" style="background:' + escapeHtml(sponsorHit.accentColor || "#2340EA") + ';color:#fff">&#x2605; ' + escapeHtml(sponsorHit.badge || "Sponsored") + '</span>' +
          '<span style="font-size:11px;opacity:.75">Tier ' + escapeHtml(String(sponsorHit.tier || 2)) + '</span>' +
        '</div>' +
        (sponsorHit.tagline ? ('<div class="pc-feat-txt">' + escapeHtml(sponsorHit.tagline) + '</div>') : '') +
        ctaHtml;
      box.className = "pc-featured-box show";
      if (window.IndoorStepRum && typeof window.IndoorStepRum.record === "function"){
        window.IndoorStepRum.record("sponsor_click", { packId: pack && pack.id, meta: { tier: sponsorHit.tier } });
      }
      return;
    }
    if (vacantHit){
      const dims = [];
      if (vacantHit.areaSqM) dims.push(vacantHit.areaSqM + " m²");
      if (vacantHit.frontageM && vacantHit.depthM) dims.push(vacantHit.frontageM + "m × " + vacantHit.depthM + "m");
      if (vacantHit.rentHint) dims.push(vacantHit.rentHint);
      const href = vacantHit.inquiryUrl || (vacantHit.inquiryEmail ? ("mailto:" + vacantHit.inquiryEmail + "?subject=" + encodeURIComponent("Leasing inquiry: " + vacantHit.label)) : "");
      box.innerHTML =
        '<div class="pc-feat-top">' +
          '<span class="pc-feat-pill" style="background:#0f766e;color:#fff">UNIT TO LET</span>' +
          '<span style="font-size:11.5px;font-weight:700;color:#0f766e">' + escapeHtml(vacantHit.status.replace(/_/g, " ").toUpperCase()) + '</span>' +
        '</div>' +
        '<div class="pc-feat-txt">' + escapeHtml(dims.join(" · ") || "Retail / commercial space available for lease.") + '</div>' +
        (href ? ('<a class="pc-feat-cta" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;font-size:12px;font-weight:700;color:#0f766e;text-decoration:none">Inquire to Lease &rarr;</a>') : '');
      box.className = "pc-featured-box show";
      if (window.IndoorStepRum && typeof window.IndoorStepRum.record === "function"){
        window.IndoorStepRum.record("leasing_click", { packId: pack && pack.id, meta: { floor: vacantHit.floor } });
      }
      return;
    }
    // 2. Legacy Venue Spotlight fallback
    const fs = getActiveFeaturedSpot(pack);
    const isHit = Boolean(fs && (matchesFeaturedSpot(fs, room) || matchesFeaturedSpot(fs, spotMeta)));
    if (!isHit){
      box.className = "pc-featured-box";
      box.innerHTML = "";
      return;
    }
    const badge = fs.badgeLabel || "Featured";
    const offer = String(fs.offerText || "").trim();
    box.innerHTML =
      '<div class="pc-feat-top">' +
        '<span class="pc-feat-pill">&#x2605; ' + escapeHtml(badge) + '</span>' +
        (offer ? '' : '<span style="font-size:11.2px;opacity:.85">Venue Spotlight</span>') +
      '</div>' +
      (offer ? ('<div class="pc-feat-txt">' + escapeHtml(offer) + '</div>') : '');
    box.className = "pc-featured-box show";
    if (pack && pack.id && typeof sendVenueTelemetry === "function"){
      const tapKey = pack.id + "|" + (fs.spotCode || fs.spotLabel || "") + "|" + Math.floor(Date.now() / 60000);
      if (lastFeaturedTapKey !== tapKey){
        lastFeaturedTapKey = tapKey;
        sendVenueTelemetry(pack.id, "featured_tap", { destination: fs.spotLabel || (room && room.name) || (spotMeta && spotMeta.label) || "" });
      }
    }
  }

  let tflClientCache = new Map();
  let tflRenderSeq = 0;
  function renderPinTflBox(room, spotMeta, packArg){
    const box = $("pc-tfl-box");
    if (!box) return;
    const seq = ++tflRenderSeq;
    const clearBox = () => { box.className = "pc-tfl-box"; box.innerHTML = ""; };
    if (!room && !spotMeta){ clearBox(); return; }
    const pack = packArg || getActiveIndoorPack();
    const cat = String((spotMeta && spotMeta.category) || (room && room.category) || "").toLowerCase();
    const lbl = String((spotMeta && spotMeta.label) || (room && room.name) || "").toLowerCase();
    const isTransitOrExit = /^(?:entrance|exit|gate|transit|taxi|cab_pickup|dropoff|parking)$/.test(cat)
      || /\b(exit|entrance|station|tube|underground|overground|dlr|elizabeth line|bus|rail|train|taxi|drop-?off|pick-?up)\b/i.test(lbl);
    if (!isTransitOrExit){ clearBox(); return; }
    let lat = Number((spotMeta && spotMeta.lat) || (room && room.centroid && room.centroid[1]) || (pack && pack.center && pack.center.lat));
    let lon = Number((spotMeta && spotMeta.lon) || (room && room.centroid && room.centroid[0]) || (pack && pack.center && pack.center.lon));
    if (!isFinite(lat) || !isFinite(lon) || lat < 51.25 || lat > 51.72 || lon < -0.56 || lon > 0.34){
      clearBox();
      return;
    }
    const cKey = lat.toFixed(3) + "," + lon.toFixed(3);
    const draw = (data) => {
      if (seq !== tflRenderSeq) return;
      if (!data || !data.ok || !data.supported || !Array.isArray(data.stops) || !data.stops.length){ clearBox(); return; }
      const topStops = data.stops.slice(0, 2);
      const disrupted = Array.isArray(data.nearbyLineStatuses) ? data.nearbyLineStatuses.filter(l => l && l.disrupted) : [];
      const statusBadge = disrupted.length
        ? ('<span class="pc-tfl-pill warn">&#x26A0; ' + escapeHtml(disrupted[0].name + ": " + disrupted[0].statusText) + '</span>')
        : '<span class="pc-tfl-pill ok">&#x2713; Good Service</span>';
      let rows = "";
      for (const st of topStops){
        const deps = Array.isArray(st.departures) ? st.departures.slice(0, 2) : [];
        const depTxt = deps.length
          ? deps.map(d => '<strong>' + escapeHtml(d.line) + '</strong> ' + escapeHtml(d.destination ? ("→ " + d.destination.slice(0, 22)) : "") + ' (' + escapeHtml(d.expectedLabel) + ')').join(" · ")
          : (Array.isArray(st.lines) && st.lines.length ? ("Lines: " + st.lines.slice(0, 4).map(l => escapeHtml(l.name)).join(", ")) : "Nearby transit stop");
        rows +=
          '<div class="pc-tfl-row">' +
            '<div><strong>' + escapeHtml(st.name) + '</strong> <span style="opacity:.75">(' + escapeHtml(st.distanceM) + 'm · ' + escapeHtml(st.walkMins) + ' min walk)</span>' +
            '<div style="font-size:10.8px;opacity:.9;margin-top:1px">' + depTxt + '</div></div>' +
          '</div>';
      }
      box.innerHTML =
        '<div class="pc-tfl-hdr"><span>&#x1F687; Live TfL Transit Near Exit</span>' + statusBadge + '</div>' +
        rows +
        '<div style="font-size:9.8px;opacity:.68;margin-top:3px">Powered by TfL Open Data</div>';
      box.className = "pc-tfl-box show";
    };
    const hit = tflClientCache.get(cKey);
    if (hit && (Date.now() - hit.at) < 60000){ draw(hit.data); return; }
    fetch(appApiUrl("/v1/transit/tfl?lat=" + lat.toFixed(5) + "&lon=" + lon.toFixed(5) + "&radiusM=650&maxStops=3"))
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d) return;
        tflClientCache.set(cKey, { at: Date.now(), data: d });
        draw(d);
      })
      .catch(() => {});
  }

  function renderPinMetaRows(room, floorObj, spotMetaArg){
    const box = $("pc-meta-rows");
    if (!box) return;
    if (!room){
      box.className = "pc-meta-rows";
      box.innerHTML = "";
      return;
    }
    const pack = getActiveIndoorPack();
    const sm = spotMetaArg || findPackSpotMetaForRoom(room, pack);
    const rows = [];
    const unitTxt = (sm && (sm.unit || sm.roomCode)) || room.unit || room.roomCode || "";
    const zoneTxt = (sm && sm.zone) || room.zone || "";
    const zoneCol = (sm && sm.zoneColor) || room.zoneColor || "";
    const noteTxt = (sm && sm.note) || room.note || "";
    const hoursTxt = (sm && sm.openingHours) || room.openingHours || "";
    const phoneTxt = (sm && sm.phone) || room.phone || "";
    const webTxt = (sm && sm.website) || room.website || "";

    if (zoneTxt){
      const zDetail = noteTxt && noteTxt.toLowerCase() !== zoneTxt.toLowerCase() ? noteTxt : zoneTxt;
      rows.push('<div class="pc-meta-row"><span class="pc-meta-ic" aria-hidden="true"><span class="pc-zone-dot" style="background:' + escapeHtml(zoneCol || "#475569") + '"></span></span><span class="pc-meta-val">' + escapeHtml(zDetail) + '</span></div>');
    }
    if (unitTxt){
      const flShort = floorObj ? (floorObj.shortLabel || floorObj.label || floorObj.floor || "") : "";
      const venueLbl = pack && pack.name ? pack.name : "";
      const uPfx = room.category === "room" ? "Room " : "Unit ";
      const crumb = [venueLbl, flShort ? ("Fl " + flShort) : "", uPfx + unitTxt].filter(Boolean).join(" · ");
      rows.push('<div class="pc-meta-row"><span class="pc-meta-ic" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></span><span class="pc-meta-val">' + escapeHtml(crumb) + '</span></div>');
    }
    if (hoursTxt){
      rows.push('<div class="pc-meta-row"><span class="pc-meta-ic" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span><span class="pc-meta-val" title="' + escapeHtml(hoursTxt) + '">' + escapeHtml(hoursTxt) + '</span></div>');
    }
    if (phoneTxt){
      const telHref = "tel:" + phoneTxt.replace(/[^0-9+]/g, "");
      rows.push('<div class="pc-meta-row"><span class="pc-meta-ic" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg></span><span class="pc-meta-val"><a href="' + escapeHtml(telHref) + '">' + escapeHtml(phoneTxt) + '</a></span></div>');
    }
    if (webTxt && /^https?:\/\//i.test(webTxt)){
      let dispHost = webTxt;
      try { const u = new URL(webTxt); dispHost = u.hostname.replace(/^www\./i, "") + (u.pathname && u.pathname !== "/" ? u.pathname.slice(0, 28) : ""); } catch (_e) {}
      rows.push('<div class="pc-meta-row"><span class="pc-meta-ic" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></span><span class="pc-meta-val"><a href="' + escapeHtml(webTxt) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(dispHost) + ' &nearr;</a></span></div>');
    }
    if (!rows.length){
      box.className = "pc-meta-rows";
      box.innerHTML = "";
      return;
    }
    box.className = "pc-meta-rows show";
    box.innerHTML = rows.join("");
  }

  function findPackSpotMetaForRoom(room, pack){
    if (!room || !pack || !Array.isArray(pack.spots)) return null;
    const idx = getPackSpotMetaIndex(pack);
    if (!idx) return null;
    const rCode = String(room.code || "").toUpperCase();
    if (rCode && idx.byCode.has(rCode)) return idx.byCode.get(rCode);
    const rName = String(room.name || "").trim().toLowerCase();
    return (rName && idx.byLabel.get(rName)) || null;
  }

  function renderPinCurbsideBox(room, floorObj){
    const box = $("pc-curb-box");
    if (!box) return;
    const CURB = window.IndoorStepCurbside;
    if (!room || !CURB){
      box.className = "pc-curb-box";
      box.innerHTML = "";
      return;
    }
    const pack = getActiveIndoorPack();
    const spotMeta = findPackSpotMetaForRoom(room, pack);
    const merged = Object.assign({}, room, spotMeta || {}, {
      label: (spotMeta && spotMeta.label) || room.name || "",
      category: (spotMeta && spotMeta.category) || room.category || "",
      lat: state.lat,
      lon: state.lon
    });
    const info = CURB.classifyCurbsideSpot(merged);
    if (!info.isCurbside){
      box.className = "pc-curb-box";
      box.innerHTML = "";
      return;
    }
    // Find nearest retail landmark on Ground Floor for driver context ("near McDonald's")
    const decodedAll = (pack && Array.isArray(pack.spots)) ? pack.spots.map(s => {
      try {
        const d = CP.decode(s.code);
        return Object.assign({}, s, { lat: d.lat, lon: d.lon, floor: d.floor || "U0" });
      } catch (e) { return null; }
    }).filter(Boolean) : [];
    const nearLms = CURB.findNearbyLandmarksForPoint(state.lat, state.lon, (floorObj && floorObj.floor) || "U0", decodedAll, [merged.label], 35);
    const nearHint = nearLms.length ? nearLms.map(x => x.label).join(" / ") : info.landmarkHint;
    const handoff = CURB.buildDriverHandoff(merged, pack ? pack.name : "", { lat: state.lat, lon: state.lon, nearLandmark: nearHint });
    const altPickup = info.isDropoffOnly
      ? decodedAll.find(s => CURB.classifyCurbsideSpot(s).isPickup)
      : null;

    const chipsHtml = info.attrs.map(a =>
      '<span class="pc-curb-chip ' + escapeHtml(a.tone || "") + '">' + escapeHtml(a.icon) + ' ' + escapeHtml(a.label) + '</span>'
    ).join("");
    const warnHtml = info.isDropoffOnly
      ? ('<div class="pc-curb-note" style="color:#92400E;font-weight:700">&#x26A0; Drop-Off Only. Security may not allow cab pickups here.' +
          (altPickup ? (' <button type="button" class="pc-curb-btn" style="margin-left:4px;padding:2px 7px" data-curb-switch="' + escapeHtml(altPickup.code) + '">Go to ' + escapeHtml(altPickup.label) + ' &rarr;</button>') : ' Check on-site signs for the designated pickup bay.') +
        '</div>')
      : (info.isGateFallback
          ? '<div class="pc-curb-note">Pedestrian gate/exit. Follow on-site signs for the exact ' + ((isFinite(state.lat) && isFinite(state.lon) && state.lat >= 6 && state.lat <= 36 && state.lon >= 68 && state.lon <= 98) ? 'cab/auto' : 'taxi / ride-share') + ' pickup bay.' + (nearHint ? (' Landmark: near <strong>' + escapeHtml(nearHint) + '</strong>.') : '') + '</div>'
          : (nearHint || info.peakWaitNote
              ? ('<div class="pc-curb-note">' + (nearHint ? ('Near <strong>' + escapeHtml(nearHint) + '</strong>') : '') + (nearHint && info.peakWaitNote ? ' &middot; ' : '') + escapeHtml(info.peakWaitNote || "") + '</div>')
              : ''));

    box.className = "pc-curb-box show" + (info.isDropoffOnly ? " is-warn" : "");
    box.innerHTML =
      '<div class="pc-curb-chips">' + chipsHtml + '</div>' +
      warnHtml +
      '<div class="pc-curb-acts">' +
        '<a class="pc-curb-btn wa" href="' + escapeHtml(handoff.whatsappUrl) + '" target="_blank" rel="noopener">&#x1F4AC; WhatsApp Pin</a>' +
        '<button type="button" class="pc-curb-btn" data-curb-copy="' + escapeHtml(handoff.driverMessage) + '">&#x1F4CB; Copy for Driver</button>' +
        (Array.isArray(handoff.rideApps) && handoff.rideApps.length
          ? handoff.rideApps.map(ra => '<a class="pc-curb-btn" href="' + escapeHtml(ra.url) + '" target="_blank" rel="noopener">' + escapeHtml(ra.icon) + ' ' + escapeHtml(ra.label) + '</a>').join("")
          : (handoff.uberPickupUrl && info.isVerifiedCurbside && info.isPickup ? ('<a class="pc-curb-btn" href="' + escapeHtml(handoff.uberPickupUrl) + '" target="_blank" rel="noopener">&#x1F695; Uber</a>') : '')) +
        (handoff.mapsDriveUrl ? ('<a class="pc-curb-btn" href="' + escapeHtml(handoff.mapsDriveUrl) + '" target="_blank" rel="noopener">&#x1F5FA; Drive Pin</a>') : '') +
      '</div>';
  }

  function selectIndoorRoomById(roomId, opts){
    const map = getMap();
    const o = opts || {};
    // P0-1: Never allow accidental room taps on the live 2D Navigation map to open Pin Card and kill active turn-by-turn navigation!
    if ($("wayfind-modal") && $("wayfind-modal").classList.contains("show")) return;
    const found = findIndoorRoomById(roomId);
    if (!found) return;
    const { room, floorObj, pack } = found;
    if (room.category === "shell" || room.category === "corridor") return;
    const resolved = resolveRoomIndoorStep(room, floorObj);
    const cleanRoomNote = (floorObj && floorObj.isLandmarkOverview && room.name)
      ? String(room.name).replace(/\s*\((?:[UD]\d+(?:\.\d+)?|M\d+)\)\s*$/i, "").trim() || room.name
      : (room.name || "");
    state.selectedIndoorRoom = room.id;

    // When Directions is open and picking (or missing From/To), tapping ANY room directly fills From or To!
    if (state.activePanel === "directions" && typeof applyDirFieldPick === "function"){
      if (state.dirPickOpen || !state.lastScan || !state.savedTarget){
        const targetField = ((state.dirPickOpen && state.dirFocusField === "from") || !state.lastScan) ? "from" : "to";
        applyDirFieldPick(targetField, {
          code: resolved.code, urlCode: resolved.urlCode,
          lat: resolved.lat, lon: resolved.lon,
          floor: resolved.floor, spot: resolved.spot,
          note: cleanRoomNote || resolved.spot || "Room",
          summary: floorObj.building || (pack && pack.name) || ""
        });
        syncIndoorMapView();
        if (targetField !== "via") toast((targetField === "from" ? "Start set: " : "Destination set: ") + (cleanRoomNote || resolved.spot));
      }
      return;
    }

    if ($("main-sheet")) $("main-sheet").classList.remove("receiver-mode");
    state.lat = resolved.lat;
    state.lon = resolved.lon;
    setFloorSelectValue(resolved.floor || "");
    state.spot = resolved.spot || "";
    state.note = cleanRoomNote;
    if ($("spot-in")) $("spot-in").value = state.spot;
    renderPinRoomBadges(room, floorObj);
    if (!o.keepPanelOpen) openPinCard();
    renderUI(false);
    syncIndoorMapView();
    if (pack && map && state.mapReady){
      map.easeTo({ center: [resolved.lon, resolved.lat], duration: 280 });
    }
  }

  function ensureOutdoor3dBuildingsLayer(){
    const map = getMap();
    if (!map || !state.mapReady) return;
    try {
      const st = map.getStyle && map.getStyle();
      const layers = (st && Array.isArray(st.layers)) ? st.layers : [];
      const hasNative3d = layers.some(l => l && !l.id.startsWith("istep-indoor-") && !l.id.startsWith("istep-overture-") && !l.id.startsWith("istep-uk-os-") && (l.type === "fill-extrusion" || /building[-_]?3d/i.test(l.id)));
      if (hasNative3d || map.getLayer("istep-osm-3d-buildings")) return;
      const bldgLayer = layers.find(l => l && l.source && !l.id.startsWith("istep-overture-") && !l.id.startsWith("istep-uk-os-") && (l["source-layer"] === "building" || l["source-layer"] === "buildings"));
      if (!bldgLayer) return;
      map.addLayer({
        id: "istep-osm-3d-buildings",
        type: "fill-extrusion",
        source: bldgLayer.source,
        "source-layer": bldgLayer["source-layer"],
        minzoom: 13.5,
        filter: ["!=", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": document.documentElement.dataset.theme === "dark" ? "#2E3742" : "#D9D4C9",
          "fill-extrusion-height": build3dBuildingHeightExpr(),
          "fill-extrusion-base": ["to-number", ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0], 0],
          "fill-extrusion-opacity": 0.78
        }
      }, map.getLayer("istep-grid-line") ? "istep-grid-line" : undefined);
    } catch (e) {}
  }

  function syncView3DButton(){
    const btn = $("btn-view-3d");
    const is3d = getActiveIndoorPack() && !state.indoorHidden ? Boolean(state.indoor3D) : Boolean(state.view3D);
    if (btn){
      btn.classList.toggle("is-3d-on", is3d);
      btn.textContent = is3d ? "2D" : "3D";
      btn.title = is3d ? "Switch to flat 2D view" : "Switch to 3D buildings view";
    }
    if ($("btn-indoor-3d")){
      $("btn-indoor-3d").classList.toggle("on", is3d);
      $("btn-indoor-3d").textContent = is3d ? "2D" : "3D";
    }
  }

  function syncFloorRailArrows(){
    const wrap = $("rail-floor-wrap"), dock = $("floor-dock"), list = $("fl-list"), up = $("fl-up"), down = $("fl-down");
    if (!wrap || !dock || !list || !up || !down) return;
    if (!wrap.classList.contains("show")){
      up.classList.add("is-hidden");
      down.classList.add("is-hidden");
      return;
    }
    const btns = list.querySelectorAll(".fl-btn");
    if (btns.length <= 1){
      list.style.maxHeight = "";
      up.classList.add("is-hidden");
      down.classList.add("is-hidden");
      return;
    }
    // Temporarily lift max-height to measure natural height needed for ALL floors without arrows
    const prevScroll = list.scrollTop;
    list.style.maxHeight = "none";
    const needH = list.scrollHeight;
    let availNoArrows;
    if (window.innerWidth < 920){
      const dockRect = dock.getBoundingClientRect();
      let bottomLimit = window.innerHeight - 24;
      const fab = $("mob-fab-stack");
      if (fab && getComputedStyle(fab).display !== "none" && parseFloat(getComputedStyle(fab).opacity || "1") > 0.1){
        const fabRect = fab.getBoundingClientRect();
        const horizOverlap = !(fabRect.right < dockRect.left - 4 || fabRect.left > dockRect.right + 4);
        if (horizOverlap && fabRect.top > 120) bottomLimit = Math.min(bottomLimit, fabRect.top - 10);
      }
      const sheet = $("main-sheet");
      if (sheet && sheet.classList.contains("open")){
        const shTop = sheet.getBoundingClientRect().top;
        if (shTop > 120) bottomLimit = Math.min(bottomLimit, shTop - 10);
      }
      const dirSheet = $("dp-route-sheet");
      if ((document.body.classList.contains("has-dir-mode") || document.body.classList.contains("has-route-docked")) && dirSheet && getComputedStyle(dirSheet).display !== "none"){
        const dsTop = dirSheet.getBoundingClientRect().top;
        if (dsTop > 120) bottomLimit = Math.min(bottomLimit, dsTop - 10);
      }
      const dockTop = dockRect.top > 0 ? dockRect.top : 250;
      const focusEl = $("btn-floor-focus");
      const dockChromeH = (focusEl && focusEl.offsetHeight ? (focusEl.offsetHeight + 10) : 44) + 18;
      availNoArrows = Math.max(36, Math.floor(bottomLimit - dockTop - dockChromeH));
    } else {
      // Desktop .map-rail is vertically centered (translateY(-50%)), so compute exact vertical budget from viewport minus sibling controls
      const rail = dock.closest(".map-rail");
      const siblingH = rail ? Math.max(0, rail.offsetHeight - dock.offsetHeight) : 285;
      availNoArrows = Math.max(88, Math.floor(window.innerHeight - 104 - siblingH - 12));
    }
    if (needH <= availNoArrows + 2){
      // All floors fit cleanly on screen — hide up/down arrows and reset scroll!
      list.style.maxHeight = "";
      list.scrollTop = 0;
      up.classList.add("is-hidden");
      down.classList.add("is-hidden");
    } else {
      // Floors overflow available screen space — snap visible height to an exact multiple of floor row stride so no button clips half-under ▲/▼
      const rowBtnH = (btns[0] && btns[0].offsetHeight ? btns[0].offsetHeight : (window.innerWidth < 920 ? 32 : 34));
      const rowStride = rowBtnH + (window.innerWidth < 920 ? 3 : 0);
      const isHighConMob = window.innerWidth < 920 && document.documentElement.dataset.contrast === "high";
      const arrowPairH = isHighConMob ? 56 : 48;
      const minRows = (window.innerWidth < 920 && window.innerHeight <= 680) ? 1 : 2;
      const rawAvail = Math.max(rowStride * minRows, availNoArrows - arrowPairH);
      const fitRows = Math.max(minRows, Math.floor(rawAvail / rowStride));
      const availWithArrows = fitRows * rowStride;
      list.style.maxHeight = availWithArrows + "px";
      up.classList.remove("is-hidden");
      down.classList.remove("is-hidden");
      list.scrollTop = prevScroll;
      const actEl = list.querySelector(".fl-btn.active");
      if (actEl && actEl.scrollIntoView) actEl.scrollIntoView({ block: "nearest" });
      const actIdx = Array.from(btns).findIndex(b => b.classList.contains("active"));
      up.classList.toggle("is-edge", actIdx === 0);
      down.classList.toggle("is-edge", actIdx >= 0 && actIdx === btns.length - 1);
    }
  }

  function syncOutdoorFloorRail(){
    const map = getMap();
    const wrap = $("rail-floor-wrap");
    // Show the Floor switcher ONLY when inside a mapped multi-floor building (outdoor pins use the card's Floor chips)
    const hasIndoor = Boolean(getActiveIndoorPack() && !state.indoorHidden && map && state.mapReady && state.layer !== "radar" && state.layer !== "gmap" && state.layer !== "gsat");
    if (wrap) wrap.classList.toggle("show", hasIndoor);
    if (hasIndoor && wrap) requestAnimationFrame(syncFloorRailArrows);
  }

  function syncQuickFloorChips(){
    const bar = $("pc-floor-bar");
    if (!bar) return;
    const cur = String(state.floor || "").toUpperCase();
    let matched = false;
    bar.querySelectorAll("button[data-qfl]").forEach(b => {
      const isAct = Boolean(cur && b.dataset.qfl === cur);
      b.classList.toggle("active", isAct);
      if (isAct) matched = true;
    });
    const moreBtn = $("btn-floor-more");
    if (moreBtn){
      // Only highlight "Other …" as an active floor chip when the floor itself is non-preset (e.g. U7, B3);
      // NEVER render spot tags like CINEMA / EASTLEI as a bogus extra floor chip when Floor 3 / Floor 2 is already active!
      const hasCustomFloor = Boolean(cur && !matched);
      moreBtn.classList.toggle("active", hasCustomFloor);
      const customFlLbl = hasCustomFloor ? (typeof shortFloorPill === "function" ? shortFloorPill(cur) : cur) : "";
      moreBtn.textContent = hasCustomFloor ? customFlLbl : "…";
    }
    if ($("btn-floor-clear")){
      $("btn-floor-clear").style.display = cur ? "" : "none";
    }
    const tagBar = $("pc-spot-bar"), tagBtn = $("btn-pin-tag-toggle");
    if (tagBar && tagBtn){
      const hasVal = Boolean($("pc-spot-quick") && String($("pc-spot-quick").value || "").trim());
      if (hasVal) tagBar.classList.add("show");
      const open = tagBar.classList.contains("show");
      tagBtn.classList.toggle("active", open);
      tagBtn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  function syncPinFavButton(){
    const btn = $("act-fav");
    const lbl = $("act-fav-lbl");
    if (!btn || !state.enc) return;
    const isSaved = state.history.some(h => h && h.code === state.enc.code && h.pinned);
    btn.classList.toggle("saved", isSaved);
    if (lbl) lbl.textContent = isSaved ? tr("act_saved") : tr("act_save");
    btn.title = isSaved ? "Saved in Favourites (tap to view)" : "Save pin to Favourites";
  }

  // Unified Single-Sheet State Machine: ensures only ONE competing sheet/drawer/modal is visible at once
  function closeCompetingSheets(keep){
    if (keep !== "maze" && state.activePanel && typeof setActiveMazePanel === "function") setActiveMazePanel("");
    if (keep !== "pin" && state.pinCardOpen && typeof closePinCard === "function") closePinCard();
    if (keep !== "history" && $("history-modal") && $("history-modal").classList.contains("show") && typeof closeHistoryDrawer === "function") closeHistoryDrawer();
    if (keep !== "wayfind" && $("wayfind-modal") && $("wayfind-modal").classList.contains("show") && typeof closeWayfindModal === "function") closeWayfindModal({ restoreDir: false });
  }

  function openPinCard(opts){
    const o = opts || {};
    if ($("first-welcome-bar")) $("first-welcome-bar").classList.remove("show");
    // Remember if Directions was open so closing the Pin Card restores Directions instead of dropping to a collapsed state
    if (state.activePanel === "directions") state._restoreDirAfterPin = true;
    // Strict single-sheet transition: opening the pin card closes any competing drawer, panel, or wayfinding overlay
    closeCompetingSheets("pin");
    state.pinCardOpen = true;
    if ($("main-sheet")) $("main-sheet").classList.add("open");
    document.body.classList.add("has-pin-card");
    syncOutdoorFloorRail();
    setTimeout(syncFloorRailArrows, 240);
    renderTargetBar();
    if (!o.fromHistory && typeof scheduleNavHistorySync === "function"){
      scheduleNavHistorySync(o.fromBoot ? "replace" : "push");
    }
  }
  function closePinCard(opts){
    const o = opts || {};
    const wasOpen = Boolean(state.pinCardOpen);
    state.pinCardOpen = false;
    const hadSelRoom = Boolean(wasOpen && state.selectedIndoorRoom && !o.keepSelectedRoom);
    if (hadSelRoom) state.selectedIndoorRoom = null;
    if ($("main-sheet")) $("main-sheet").classList.remove("open");
    document.body.classList.remove("has-pin-card");
    if ($("pc-spot-bar") && (!($("pc-spot-quick") && String($("pc-spot-quick").value || "").trim()))){
      $("pc-spot-bar").classList.remove("show");
      if ($("btn-pin-tag-toggle")){ $("btn-pin-tag-toggle").classList.remove("active"); $("btn-pin-tag-toggle").setAttribute("aria-expanded", "false"); }
    }
    syncOutdoorFloorRail();
    setTimeout(syncFloorRailArrows, 240);
    const restoreDir = Boolean(wasOpen && state._restoreDirAfterPin && !o.fromHistory && !state.activePanel && typeof hasActiveNearbyRoute === "function" && hasActiveNearbyRoute());
    if (wasOpen || o.fromHistory) state._restoreDirAfterPin = false;
    if (restoreDir && typeof openDirectionsPanel === "function"){
      openDirectionsPanel({ fromHistory: true });
      if (typeof syncDesktopPhoneQr === "function") syncDesktopPhoneQr();
      return;
    }
    renderTargetBar();
    if (hadSelRoom) syncIndoorMapView();
    if (typeof syncDesktopPhoneQr === "function") syncDesktopPhoneQr();
    if (wasOpen && !o.fromHistory && typeof scheduleNavHistorySync === "function"){
      scheduleNavHistorySync(o.pushHistory ? "push" : "replace");
    }
  }

  function syncIndoorMapView(){
    const map = getMap();
    const dock = $("floor-dock"), hud = $("indoor-hud");
    const pack = getActiveIndoorPack();
    const curPackId = (pack && !state.indoorHidden && pack.id) ? String(pack.id) : "";
    if (lastFloorFocusPackId && curPackId !== lastFloorFocusPackId && state.floorFocus){
      state.floorFocus = false;
    }
    lastFloorFocusPackId = curPackId;
    if (pack && !state.indoorHidden && $("first-welcome-bar")) $("first-welcome-bar").classList.remove("show");
    const onMapLibre = Boolean(map && state.mapReady && state.layer !== "radar" && state.layer !== "gmap" && state.layer !== "gsat");
    const show = Boolean(pack && !state.indoorHidden && onMapLibre);
    document.body.classList.toggle("has-indoor-hud", show);
    if (typeof syncActiveVenueBadge === "function") syncActiveVenueBadge(pack && !state.indoorHidden ? pack : null);
    if (!show){
      if (map && state.mapReady) setFloorFocusBasemapClutterHidden(false);
      if (state.view3D) ensureOutdoor3dBuildingsLayer();
      setBasemap3dBuildingsHidden(!state.view3D);
      if (map && state.mapReady && map.getLayer("istep-osm-3d-buildings")){
        map.setLayoutProperty("istep-osm-3d-buildings", "visibility", state.view3D ? "visible" : "none");
      }
      if (hud) hud.classList.remove("show");
      syncIndoorUnofficialNotice(pack && !state.indoorHidden ? pack : null);
      clearIndoorRoomMarkers();
      clearIndoorImageOverlay();
      lastUploadedFloorKey = "";
      lastSelectedFeatureId = null;
      lastFeaturedFeatureId = null;
      outdoorGridClearedForIndoor = false;
      if (map && state.mapReady){
        if (map.getLayer("istep-floor-focus-veil")){
          map.setLayoutProperty("istep-floor-focus-veil", "visibility", "none");
        }
        if (map.getLayer("istep-indoor-shell-shadow")){
          map.setLayoutProperty("istep-indoor-shell-shadow", "visibility", "none");
        }
        if (map.getLayer("istep-indoor-room-labels")){
          map.setLayoutProperty("istep-indoor-room-labels", "visibility", "none");
        }
        if (typeof map.removeFeatureState === "function"){
          try {
            if (map.getSource("istep-indoor-rooms")) map.removeFeatureState({ source: "istep-indoor-rooms" });
            if (map.getSource("istep-indoor-pois")) map.removeFeatureState({ source: "istep-indoor-pois" });
          } catch (_) {}
        }
        const empty = { type: "FeatureCollection", features: [] };
        ["istep-indoor-shell", "istep-indoor-corridors", "istep-indoor-rooms", "istep-indoor-pois"].forEach(id => {
          const src = map.getSource(id);
          if (src) src.setData(empty);
        });
      }
      syncFloorFocusUI();
      syncOutdoorFloorRail();
      syncView3DButton();
      return;
    }
    const floors = pack.indoorFloors.slice().sort((a, b) => b.order - a.order);
    let floorObj = floors.find(f => f.floor === String(state.indoorFloor || "").toUpperCase());
    if (!floorObj){
      floorObj = floors.find(f => f.floor === "U0") || floors[0];
      state.indoorFloor = floorObj.floor;
    }

    // Lazy per-floor streaming: if this floor is a manifest stub, fetch its geometry on-demand now
    if (floorObj && floorObj.lazy){
      ensureFloorGeometryLoaded(pack, floorObj.floor);
    } else if (pack.lazyFloors){
      prefetchAdjacentLazyFloors(pack, floorObj.floor);
    }

    // Cached floor GeoJSON + zero-copy setFeatureState selection (no full-floor re-upload on room tap!)
    let totalHydratedRooms = 0;
    for (let fi = 0; fi < floors.length; fi++) totalHydratedRooms += (floors[fi] && Array.isArray(floors[fi].rooms)) ? floors[fi].rooms.length : 0;
    const floorCacheKey = [pack.id || "pk", pack.updatedAt || "", floorObj.floor, (floorObj.rooms || []).length, totalHydratedRooms, isUnofficialAiPack(pack) ? 1 : 0].join("|");
    let bundle = floorGeoCache.get(floorCacheKey);
    if (!bundle){
      if (LOD && LOD.buildFloorGeoJsonBundle){
        bundle = LOD.buildFloorGeoJsonBundle(floorObj, { isUnofficialAi: isUnofficialAiPack(pack), allFloors: pack.indoorFloors });
      } else {
        const emptyF = { type: "FeatureCollection", features: [] };
        bundle = { shellFC: emptyF, corrFC: emptyF, roomFC: emptyF, poiFC: emptyF, roomPolyCount: 0, poiPointCount: 0 };
      }
      if (floorGeoCache.size >= 16) floorGeoCache.clear();
      floorGeoCache.set(floorCacheKey, bundle);
    }

    const isLandmarkOverviewOnly = Boolean(
      floors.length === 1 && floorObj && floorObj.isLandmarkOverview &&
      bundle.roomPolyCount === 0 && bundle.shellFC.features.length === 0 && !floorObj.imageOverlay
    );
    if (isLandmarkOverviewOnly){
      if (state.view3D) ensureOutdoor3dBuildingsLayer();
      setBasemap3dBuildingsHidden(!state.view3D);
      if (map && state.mapReady && map.getLayer("istep-osm-3d-buildings")){
        map.setLayoutProperty("istep-osm-3d-buildings", "visibility", state.view3D ? "visible" : "none");
      }
    } else {
      setBasemap3dBuildingsHidden(true);
      if (map && state.mapReady && map.getLayer("istep-osm-3d-buildings")){
        map.setLayoutProperty("istep-osm-3d-buildings", "visibility", "none");
      }
      // Immediately clear raw 3.33m coordinate grid & outdoor cell square once when entering indoor mode
      if (map && state.mapReady && !outdoorGridClearedForIndoor){
        outdoorGridClearedForIndoor = true;
        const emptyFc = { type: "FeatureCollection", features: [] };
        const gSrcClear = map.getSource("istep-grid");
        const sqSrcClear = map.getSource("istep-square");
        if (gSrcClear) gSrcClear.setData(emptyFc);
        if (sqSrcClear) sqSrcClear.setData(emptyFc);
      }
    }

    // Defensive self-heal: if a basemap style swap cleared custom runtime sources, recreate them before uploading GeoJSON
    if (map && state.mapReady && !map.getSource("istep-indoor-rooms")){
      ensureIndoorStepLayers();
      lastUploadedFloorKey = "";
    }
    const floorDidSwitch = Boolean(lastUploadedFloorKey && lastUploadedFloorKey !== floorCacheKey);
    if (lastUploadedFloorKey !== floorCacheKey){
      if (typeof map.removeFeatureState === "function"){
        try {
          if (map.getSource("istep-indoor-rooms")) map.removeFeatureState({ source: "istep-indoor-rooms" });
          if (map.getSource("istep-indoor-pois")) map.removeFeatureState({ source: "istep-indoor-pois" });
        } catch (_) {}
      }
      const sShell = map.getSource("istep-indoor-shell");
      const sCorr  = map.getSource("istep-indoor-corridors");
      const sRooms = map.getSource("istep-indoor-rooms");
      const sPois  = map.getSource("istep-indoor-pois");
      if (sShell) sShell.setData(bundle.shellFC);
      if (sCorr)  sCorr.setData(bundle.corrFC);
      if (sRooms) sRooms.setData(bundle.roomFC);
      if (sPois)  sPois.setData(bundle.poiFC);
      lastUploadedFloorKey = floorCacheKey;
      lastSelectedFeatureId = null;
      lastFeaturedFeatureId = null;
      if (floorDidSwitch && bundle.roomPolyCount > 0 && state.indoor3D && map.getLayer("istep-indoor-rooms-3d")){
        try {
          map.setPaintProperty("istep-indoor-rooms-3d", "fill-extrusion-opacity", 0.28);
          requestAnimationFrame(() => { try { refreshIndoorThemePaint(); } catch (_) {} });
        } catch (_) {}
      }
    }

    // O(1) GPU feature-state selection & subtle Featured Shop Spotlight halo
    const tgtCode = state.savedTarget && state.savedTarget.code ? state.savedTarget.code : "";
    let activeSelId = state.selectedIndoorRoom || null;
    if (!activeSelId && tgtCode){
      const tgtRm = (floorObj.rooms || []).find(r => r && r.code === tgtCode);
      if (tgtRm) activeSelId = tgtRm.id;
    }
    if (lastSelectedFeatureId !== activeSelId){
      try {
        if (lastSelectedFeatureId){
          if (map.getSource("istep-indoor-rooms")) map.setFeatureState({ source: "istep-indoor-rooms", id: lastSelectedFeatureId }, { selected: false });
          if (map.getSource("istep-indoor-pois"))  map.setFeatureState({ source: "istep-indoor-pois", id: lastSelectedFeatureId }, { selected: false });
        }
        if (activeSelId){
          if (map.getSource("istep-indoor-rooms")) map.setFeatureState({ source: "istep-indoor-rooms", id: activeSelId }, { selected: true });
          if (map.getSource("istep-indoor-pois"))  map.setFeatureState({ source: "istep-indoor-pois", id: activeSelId }, { selected: true });
        }
      } catch (e) {}
      lastSelectedFeatureId = activeSelId;
    }

    const activeFs = getActiveFeaturedSpot(pack);
    let activeFeatId = null;
    if (activeFs && !document.body.classList.contains("has-wayfind")){
      const featRm = (floorObj.rooms || []).find(r => r && matchesFeaturedSpot(activeFs, r));
      if (featRm && featRm.id) activeFeatId = featRm.id;
    }
    if (lastFeaturedFeatureId !== activeFeatId){
      try {
        if (lastFeaturedFeatureId){
          if (map.getSource("istep-indoor-rooms")) map.setFeatureState({ source: "istep-indoor-rooms", id: lastFeaturedFeatureId }, { featured: false });
          if (map.getSource("istep-indoor-pois"))  map.setFeatureState({ source: "istep-indoor-pois", id: lastFeaturedFeatureId }, { featured: false });
        }
        if (activeFeatId){
          if (map.getSource("istep-indoor-rooms")) map.setFeatureState({ source: "istep-indoor-rooms", id: activeFeatId }, { featured: true });
          if (map.getSource("istep-indoor-pois"))  map.setFeatureState({ source: "istep-indoor-pois", id: activeFeatId }, { featured: true });
        }
      } catch (e) {}
      lastFeaturedFeatureId = activeFeatId;
    }

    // Apply Ground solid slab vs Upper-Floor translucent atrium cutaway paint cleanly on every floor switch
    refreshIndoorThemePaint();

    // Adaptive Device Budget: auto-switch ultra-dense floors (> max3dPolygons) to crisp 2D fill so low-RAM phones stay smooth!
    // Strictly separate 2D room lines from 3D extrusions so flat 2D wireframes NEVER overlap/clip through 3D walls!
    // During active turn-by-turn navigation: 2D mode stays crisp flat architectural 2D; Tilted 2.5D POV automatically extrudes 3D shop walls!
    const wfOpenNow = Boolean($("wayfind-modal") && $("wayfind-modal").classList.contains("show"));
    const wfNavPovNow = Boolean(wfOpenNow && typeof isWfMapLibrePov === "function" && isWfMapLibrePov());
    const wfNav2dNow = Boolean(wfOpenNow && typeof isWfMapLibreMode === "function" && isWfMapLibreMode() && !wfNavPovNow);
    const want3dLayer = wfNavPovNow ? true : (wfNav2dNow ? false : Boolean(state.indoor3D));
    const use3dLayer = Boolean(want3dLayer && bundle.roomPolyCount <= perfBudget.max3dPolygons);
    const hideGpuRoomLabels = Boolean(
      state.floorFocus ||
      wfOpenNow ||
      Boolean(state.poiFilterCat) ||
      ((state.activePanel === "directions") && state.savedTarget && (state.lastScan || (getActiveRouteChain() && getActiveRouteChain().stops.length >= 2)))
    );
    if (map.getLayer("istep-indoor-rooms-3d")) map.setLayoutProperty("istep-indoor-rooms-3d", "visibility", use3dLayer ? "visible" : "none");
    if (map.getLayer("istep-indoor-rooms-2d")) map.setLayoutProperty("istep-indoor-rooms-2d", "visibility", use3dLayer ? "none" : "visible");
    if (map.getLayer("istep-indoor-rooms-line")) map.setLayoutProperty("istep-indoor-rooms-line", "visibility", use3dLayer ? "none" : "visible");
    if (map.getLayer("istep-indoor-room-labels")) map.setLayoutProperty("istep-indoor-room-labels", "visibility", hideGpuRoomLabels ? "none" : "visible");
    if (map.getLayer("istep-indoor-corr-line")) map.setLayoutProperty("istep-indoor-corr-line", "visibility", "none");
    if ($("btn-indoor-3d")){
      $("btn-indoor-3d").classList.toggle("on", Boolean(state.indoor3D));
      $("btn-indoor-3d").textContent = state.indoor3D ? "3D" : "2D";
    }

    syncIndoorImageOverlay(floorObj);
    renderIndoorRoomMarkers(floorObj, pack);

    const hereFl = state.lastScan ? String(state.lastScan.floor || "U0").toUpperCase() : "";
    const destFl = state.savedTarget ? String(state.savedTarget.floor || "U0").toUpperCase() : "";
    const hasMultiFloorRoute = Boolean(hereFl && destFl && hereFl !== destFl);
    const routeChainNow = hasMultiFloorRoute ? getActiveRouteChain() : null;
    const routeFloorSet = new Set();
    if (hasMultiFloorRoute) {
      routeFloorSet.add(hereFl);
      routeFloorSet.add(destFl);
      if (routeChainNow && Array.isArray(routeChainNow.stops)) {
        for (const st of routeChainNow.stops) {
          if (st && st.floor) routeFloorSet.add(String(st.floor).toUpperCase());
        }
      }
    }
    if ($("fl-list")){
      $("fl-list").innerHTML = floors.map(f => {
        const isAct = f.floor === floorObj.floor;
        const isHereFl = Boolean(hereFl && hereFl === f.floor);
        const isDestFl = Boolean(destFl && destFl === f.floor);
        const onRoute = hasMultiFloorRoute && routeFloorSet.has(f.floor);
        const offRoute = hasMultiFloorRoute && !onRoute && !isAct;
        const dots = [];
        if (isHereFl) dots.push('<span class="fl-dot here" title="Start / You"></span>');
        if (isDestFl) dots.push('<span class="fl-dot dest" title="Destination"></span>');
        const roleNote = (isHereFl && isDestFl) ? " · Start & Destination" : (isHereFl ? " · Start / You" : (isDestFl ? " · Destination" : (onRoute ? " · On Active Route" : "")));
        const flTitle = (f.label || f.floor) + roleNote;
        const isFlLoading = Boolean(f.lazy && typeof isFloorGeometryFetching === "function" && isFloorGeometryFetching(pack.id, f.floor));
        const cls = "fl-btn" + (isAct ? " active" : "") + (isFlLoading ? " is-loading" : "") + (isHereFl ? " has-here" : "") + (isDestFl ? " has-dest" : "") + (onRoute ? " on-route" : "") + (offRoute ? " off-route" : "");
        return '<button type="button" class="' + cls + '" data-floor="' + escapeHtml(f.floor) + '" title="' + escapeHtml(flTitle) + '" aria-label="' + escapeHtml(flTitle) + '"' + (isFlLoading ? ' aria-busy="true"' : '') + (offRoute ? ' style="opacity:0.52"' : '') + '>' +
          escapeHtml(f.shortLabel || f.floor) +
          (dots.length ? ('<span class="fl-dots" aria-hidden="true">' + dots.join("") + '</span>') : "") +
        '</button>';
      }).join("");
    }
    syncIndoorUnofficialNotice(pack);


    if (isLandmarkOverviewOnly){
      if (dock) dock.classList.remove("show");
      if ($("rail-floor-wrap")) $("rail-floor-wrap").classList.remove("show");
      if (hud) hud.classList.remove("show");
      document.body.classList.remove("has-indoor-hud");
    } else {
      if (dock) dock.classList.add("show");
      if ($("rail-floor-wrap")) $("rail-floor-wrap").classList.add("show");
      if (hud) hud.classList.add("show");
    }
    syncFloorFocusUI();
    syncView3DButton();
    requestAnimationFrame(syncFloorRailArrows);
  }

  function setIndoorFloor(floorCode, opts){
    const o = opts || {};
    const pack = getActiveIndoorPack();
    if (!pack || !floorCode) return;
    const norm = String(floorCode).toUpperCase();
    const fl = pack.indoorFloors.find(f => f.floor === norm);
    if (!fl) return;
    state.indoorFloor = fl.floor;
    if (state.pinCardOpen){
      const pinInShell = Boolean(state.floor || (isFinite(state.lat) && isFinite(state.lon) && findWingForPoint(state.lat, state.lon, pack, 2.5)));
      if (pinInShell) setFloorSelectValue(fl.floor, false);
    }
    if (state.selectedIndoorRoom){
      const inNew = (fl.rooms || []).some(r => r && r.id === state.selectedIndoorRoom);
      if (!inNew){
        state.selectedIndoorRoom = null;
      }
    }
    updateMapOverlays(false);
    // Keep clickable Floor-Leg jump pills in sync whenever the floor changes from the rail or a step
    const legWrapSync = $("dp-floor-legs");
    if (legWrapSync && legWrapSync.classList.contains("show")){
      const btns = Array.from(legWrapSync.querySelectorAll(".dp-leg-card"));
      let chosenIdx = -1;
      if (isFinite(state.dirSelLegIdx) && btns[state.dirSelLegIdx] && String(btns[state.dirSelLegIdx].dataset.legFl || "").toUpperCase() === fl.floor){
        chosenIdx = state.dirSelLegIdx;
      } else {
        chosenIdx = btns.findIndex(b => String(b.dataset.legFl || "").toUpperCase() === fl.floor);
      }
      if (chosenIdx >= 0) state.dirSelLegIdx = chosenIdx;
      btns.forEach((btn, bi) => {
        const act = bi === chosenIdx;
        btn.classList.toggle("active", act);
        btn.setAttribute("aria-selected", act ? "true" : "false");
      });
    }
    if (typeof renderLocationScopeBar === "function") renderLocationScopeBar(getActiveScopedPack());
    syncFloorFocusUI();
    if (state.pinCardOpen) renderUI(false);
    if (!o.fromHistory && typeof scheduleNavHistorySync === "function") scheduleNavHistorySync("replace");
  }

  function getUserForwardMapBearing(){
    const map = getMap();
    try {
      const steps = state.wfSteps || [];
      const stops = state.wfStops || [];
      if (steps.length && stops.length >= 2 && typeof getWf2dStepBearing === "function"){
        const idx = state.wfPreviewStepIdx >= 0 ? state.wfPreviewStepIdx : Math.min(state.wfActiveStepIdx || 0, steps.length - 1);
        const st = steps[idx] || steps[0];
        const b = getWf2dStepBearing(st, stops);
        if (isFinite(b)) return b;
      }
      const fromPt = state.lastScan || ((state.userLat !== null && state.userLon !== null) ? { lat: state.userLat, lon: state.userLon } : null);
      const toPt = state.savedTarget;
      if (fromPt && toPt && isFinite(fromPt.lat) && isFinite(fromPt.lon) && isFinite(toPt.lat) && isFinite(toPt.lon) && CP.haversineMeters(fromPt.lat, fromPt.lon, toPt.lat, toPt.lon) >= 2){
        const navB = CP.navigate3D(fromPt, toPt);
        if (navB && isFinite(navB.bearing)) return navB.bearing;
      }
      if (state.hasCompass && typeof state.heading === "number" && Number.isFinite(state.heading)) return state.heading;
    } catch (_) {}
    return (map && typeof map.getBearing === "function") ? map.getBearing() : 0;
  }

  function toggleIndoor3D(){
    const map = getMap();
    const activeIndPk3d = getActiveIndoorPack();
    const hasIndoor = Boolean(activeIndPk3d && !state.indoorHidden && !isLandmarkOnlyPack(activeIndPk3d));
    if (hasIndoor){
      state.indoor3D = !state.indoor3D;
      state.view3D = state.indoor3D;
      syncIndoorMapView();
      if (map && state.mapReady){
        const povBrg = state.indoor3D ? getUserForwardMapBearing() : 0;
        map.easeTo({ pitch: state.indoor3D ? 48 : 0, bearing: povBrg, duration: 400 });
      }
      return;
    }
    if (!map || !state.mapReady || state.layer === "radar"){
      toast("3D buildings require Street Vector map");
      return;
    }
    state.view3D = !state.view3D;
    state.indoor3D = state.view3D;
    if (state.view3D) ensureOutdoor3dBuildingsLayer();
    setBasemap3dBuildingsHidden(!state.view3D);
    if (map.getLayer("istep-osm-3d-buildings")){
      map.setLayoutProperty("istep-osm-3d-buildings", "visibility", state.view3D ? "visible" : "none");
    }
    map.easeTo({
      pitch: state.view3D ? 54 : 0,
      bearing: state.view3D ? getUserForwardMapBearing() : 0,
      zoom: state.view3D ? Math.max(map.getZoom(), 15.8) : map.getZoom(),
      duration: 460
    });
    syncView3DButton();
  }

  if ($("fl-list")) $("fl-list").addEventListener("click", ev => {
    const b = ev.target.closest("button[data-floor]");
    if (b){ setIndoorFloor(b.dataset.floor); return; }
    const pb = ev.target.closest("button[data-pin-floor]");
    if (pb){
      setFloorSelectValue(pb.dataset.pinFloor, false);
      renderUI(false);
    }
  });
  function stepIndoorFloor(delta){
    const pack = getActiveIndoorPack();
    if (!pack || state.indoorHidden || !Array.isArray(pack.indoorFloors) || pack.indoorFloors.length < 2){
      const std = ["", "D1", "U0", "U1", "U2", "U3", "U4"];
      const curIdx = std.indexOf(String(state.floor || "").toUpperCase());
      const next = std[Math.max(0, Math.min(std.length - 1, (curIdx >= 0 ? curIdx : 2) + delta))];
      setFloorSelectValue(next, false);
      renderUI(false);
      return;
    }
    const asc = pack.indoorFloors.slice().sort((a, b) => a.order - b.order);
    const cur = asc.findIndex(f => f.floor === String(state.indoorFloor || "").toUpperCase());
    const nextIdx = Math.max(0, Math.min(asc.length - 1, (cur >= 0 ? cur : 0) + delta));
    if (asc[nextIdx]){
      setIndoorFloor(asc[nextIdx].floor);
      const actEl = $("fl-list") && $("fl-list").querySelector(".fl-btn.active");
      if (actEl && actEl.scrollIntoView) actEl.scrollIntoView({ block: "nearest" });
    }
  }
  if ($("fl-up")) $("fl-up").addEventListener("click", () => stepIndoorFloor(1));
  if ($("fl-down")) $("fl-down").addEventListener("click", () => stepIndoorFloor(-1));
  let _flResizeTimer = null;
  window.addEventListener("resize", () => {
    if (typeof syncFloorRailArrows === "function"){
      requestAnimationFrame(syncFloorRailArrows);
      clearTimeout(_flResizeTimer);
      _flResizeTimer = setTimeout(syncFloorRailArrows, 160);
    }
  });
  window.addEventListener("orientationchange", () => { if (typeof syncFloorRailArrows === "function") setTimeout(syncFloorRailArrows, 180); });
  if ($("btn-indoor-3d")) $("btn-indoor-3d").addEventListener("click", toggleIndoor3D);
  if ($("btn-floor-focus")) $("btn-floor-focus").addEventListener("click", () => toggleFloorFocus());
  if ($("btn-view-3d")) $("btn-view-3d").addEventListener("click", toggleIndoor3D);
  if ($("btn-zoom-in")) $("btn-zoom-in").addEventListener("click", () => { const map = getMap(); if (map && state.mapReady) map.zoomIn({ duration: 240 }); });
  if ($("btn-zoom-out")) $("btn-zoom-out").addEventListener("click", () => { const map = getMap(); if (map && state.mapReady) map.zoomOut({ duration: 240 }); });
  if ($("btn-north")) $("btn-north").addEventListener("click", () => {
    const map = getMap();
    if (map && state.mapReady){
      map.easeTo({ bearing: 0, duration: 360 });
    }
  });

  function ensureIndoorStepLayers(){
    const map = getMap();
    if (!map) return;
    const isSat = state.layer === "sat" && !state.offlinePack;
    const isDark = isSat || document.documentElement.dataset.theme === "dark";
    ensureRouteArrowImage();
    if (!state.offlinePack && !map.getSource("esri-sat")){
      const cfg = getMergedClientConfig();
      const satTile = cfg.satelliteTileUrl || "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
      const satAttr = cfg.satelliteAttribution || "Powered by Esri. Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";
      map.addSource("esri-sat", {
        type: "raster",
        tiles: [satTile],
        tileSize: 256, maxzoom: 19, attribution: satAttr
      });
      map.addLayer({ id: "esri-sat-layer", type: "raster", source: "esri-sat", layout: { visibility: state.layer === "sat" ? "visible" : "none" } });
    }
    if (!map.getSource("istep-grid")){
      map.addSource("istep-grid", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "istep-grid-line", type: "line", source: "istep-grid", paint: { "line-color": (isDark || isSat) ? "rgba(255,255,255,0.28)" : "rgba(24,26,23,0.18)", "line-width": 1 } });
    }
    if (!map.getSource("istep-square")){
      map.addSource("istep-square", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "istep-square-fill", type: "fill", source: "istep-square", paint: { "fill-color": "#C93B2B", "fill-opacity": 0.28 } });
      map.addLayer({ id: "istep-square-line", type: "line", source: "istep-square", paint: { "line-color": "#C93B2B", "line-width": 2.5 } });
    }
    if (!map.getSource("istep-floor-focus-veil-src")){
      map.addSource("istep-floor-focus-veil-src", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] }
        }
      });
      map.addLayer({
        id: "istep-floor-focus-veil",
        type: "fill",
        source: "istep-floor-focus-veil-src",
        layout: { visibility: "none" },
        paint: { "fill-color": isDark ? "#0B1120" : "#F8FAFC", "fill-opacity": isDark ? 0.78 : 0.74 }
      });
    }
    if (!map.getSource("istep-indoor-shell")){
      map.addSource("istep-indoor-shell", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("istep-indoor-corridors", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("istep-indoor-rooms", { type: "geojson", promoteId: "id", data: { type: "FeatureCollection", features: [] } });
      map.addSource("istep-indoor-pois", { type: "geojson", promoteId: "id", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "istep-indoor-shell-shadow", type: "fill", source: "istep-indoor-shell",
        layout: { visibility: "none" },
        paint: {
          "fill-color": isDark ? "rgba(0,0,0,0.42)" : "rgba(15,23,42,0.13)",
          "fill-opacity": 0.82,
          "fill-translate": [6, 8],
          "fill-translate-anchor": "viewport"
        }
      });
      applyStudioLighting(map, isDark);
      map.addLayer({
        id: "istep-indoor-shell-fill", type: "fill", source: "istep-indoor-shell",
        paint: { "fill-color": isDark ? "#1C232A" : "#CBD5E1", "fill-opacity": 0.22, "fill-opacity-transition": { duration: 180, delay: 0 } }
      });
      map.addLayer({
        id: "istep-indoor-shell-line", type: "line", source: "istep-indoor-shell",
        paint: { "line-color": isDark ? "#475569" : "#94A3B8", "line-width": 1.6 }
      });
      map.addLayer({
        id: "istep-indoor-corr-fill", type: "fill", source: "istep-indoor-corridors",
        paint: { "fill-color": isDark ? "#263344" : "#FFFFFF", "fill-opacity": isSat ? 0.82 : (isDark ? 0.94 : 0.98) }
      });
      map.addLayer({
        id: "istep-indoor-corr-line", type: "line", source: "istep-indoor-corridors",
        layout: { visibility: "none" },
        paint: { "line-color": "#CBD5E1", "line-width": 1.0, "line-opacity": 0 }
      });
      const roomColorExpr = buildIndoorRoomColorExpr(isDark);
      const room3dColorExpr = [
        "case",
        ["any", ["boolean", ["feature-state", "selected"], false], ["==", ["get", "selected"], 1]],
        "#3B82F6",
        ["boolean", ["feature-state", "featured"], false],
        (isDark ? "#5C451C" : "#FEF7DC"),
        roomColorExpr
      ];
      map.addLayer({
        id: "istep-indoor-rooms-2d", type: "fill", source: "istep-indoor-rooms",
        layout: { visibility: state.indoor3D ? "none" : "visible" },
        paint: {
          "fill-color": ["case", ["boolean", ["feature-state", "featured"], false], (isDark ? "#5C451C" : "#FEF7DC"), roomColorExpr],
          "fill-opacity": 0.94
        }
      });
      map.addLayer({
        id: "istep-indoor-rooms-line", type: "line", source: "istep-indoor-rooms",
        layout: { visibility: state.indoor3D ? "none" : "visible" },
        paint: {
          "line-color": ["case", ["any", ["boolean", ["feature-state", "selected"], false], ["==", ["get", "selected"], 1]], "#1D63ED", ["boolean", ["feature-state", "featured"], false], "#D97706", isDark ? "#475569" : "#D6D3CD"],
          "line-width": ["case", ["any", ["boolean", ["feature-state", "selected"], false], ["==", ["get", "selected"], 1]], 2.6, ["boolean", ["feature-state", "featured"], false], 2.2, 1.0],
          "line-opacity": 0.84
        }
      });
      map.addLayer({
        id: "istep-indoor-rooms-3d", type: "fill-extrusion", source: "istep-indoor-rooms",
        layout: { visibility: state.indoor3D ? "visible" : "none" },
        paint: {
          "fill-extrusion-color": room3dColorExpr,
          "fill-extrusion-height": ["max", 0.12, ["min", ["coalesce", ["to-number", ["get", "height"], 2.05], 2.05], 2.15]],
          "fill-extrusion-base": 0.08,
          "fill-extrusion-opacity": 0.95,
          "fill-extrusion-height-transition": { duration: 240, delay: 0 },
          "fill-extrusion-opacity-transition": { duration: 200, delay: 0 },
          "fill-extrusion-vertical-gradient": true
        }
      });
      // WebGL GPU Indoor POI Dots Layer: handles 1,000+ point-only shops/lifts/entrances at 60fps with ZERO DOM markers!
      map.addLayer({
        id: "istep-indoor-poi-dots", type: "circle", source: "istep-indoor-pois",
        minzoom: 16.0,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 16.0, 3.1, 18.0, 4.7, 20.0, 6.4],
          "circle-color": [
            "match", ["get", "category"],
            "lift", "#1E6B5C",
            "escalator", "#0D9488",
            "stairs", "#D97706",
            "entrance", "#14533C",
            "accessible_toilet", "#0284C7",
            "toilet", "#64748B",
            "aed", "#DC2626",
            "parking", "#475569",
            "taxi", "#D97706",
            "prayer", "#0F766E",
            "anchor", "#B45309",
            "cinema", "#4F46E5",
            "dining", "#D97706",
            "cafe", "#B45309",
            "gate", "#0284C7",
            "#3B82F6"
          ],
          "circle-stroke-width": ["case", ["boolean", ["feature-state", "selected"], false], 3.0, ["boolean", ["feature-state", "featured"], false], 2.4, 1.6],
          "circle-stroke-color": ["case", ["boolean", ["feature-state", "selected"], false], "#C93B2B", ["boolean", ["feature-state", "featured"], false], "#D97706", isSat ? "#0F172A" : "#FFFFFF"],
          "circle-opacity": 0.88
        }
      });
      const stObj = typeof map.getStyle === "function" ? map.getStyle() : null;
      if (stObj && stObj.glyphs){
        map.addLayer({
          id: "istep-indoor-room-labels", type: "symbol", source: "istep-indoor-rooms",
          minzoom: 17.8, maxzoom: 19.0,
          filter: ["!=", ["coalesce", ["get", "roomCode"], ""], ""],
          layout: {
            "text-field": ["get", "roomCode"],
            "text-font": ["Noto Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 17.8, 10.5, 18.9, 12.2],
            "text-letter-spacing": 0.02,
            "text-padding": 3
          },
          paint: {
            "text-color": isDark ? "#F1F5F9" : "#1E293B",
            "text-halo-color": isDark ? "rgba(15,23,42,0.92)" : "rgba(255,255,255,0.94)",
            "text-halo-width": 1.6,
            "text-halo-blur": 0.4
          }
        });
      }
    }
    if (!map.getSource("istep-route")){
      map.addSource("istep-route", { type: "geojson", lineMetrics: true, data: { type: "FeatureCollection", features: [] } });
      map.addSource("istep-route-pulse", { type: "geojson", lineMetrics: true, data: { type: "FeatureCollection", features: [] } });
      // Google-Maps-style clickable grey alternate route previews (sits cleanly beneath active blue route)
      map.addLayer({
        id: "istep-route-alt-casing", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-alt"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "rgba(255,255,255,0.90)", "line-width": 8.0 }
      });
      map.addLayer({
        id: "istep-route-alt-line", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-alt"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#94A3B8", "line-opacity": 0.84, "line-width": 4.8 }
      });
      map.addLayer({
        id: "istep-route-alt-other", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-alt-other"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#94A3B8", "line-opacity": 0.44, "line-width": 4.0, "line-dasharray": [2.2, 1.6] }
      });
      // Other-floor route steps: clearly visible dashed continuation (same corridor width 5.4 px) so the FULL A -> B path is shown immediately
      map.addLayer({
        id: "istep-route-other-casing", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-other"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "rgba(255,255,255,0.78)", "line-width": 8.4 }
      });
      map.addLayer({
        id: "istep-route-other", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-other"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#5B7BB2", "line-opacity": 0.76, "line-width": 5.4, "line-dasharray": [2.2, 1.4] }
      });
      map.addLayer({
        id: "istep-route-other-arrows", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "arrow-other"],
        layout: {
          "icon-image": "istep-route-arrow-dim",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.56, 16, 0.76, 18.5, 0.90, 21, 1.02],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        },
        paint: { "icon-opacity": 0.70 }
      });
      // Non-highlighted active-floor segments: sleek corridor-friendly 5.6 px width
      map.addLayer({
        id: "istep-route-dim-casing", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-dim"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "rgba(255,255,255,0.82)", "line-width": 8.6 }
      });
      map.addLayer({
        id: "istep-route-dim", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-dim"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#7CA3E0",
          "line-opacity": 0.80,
          "line-width": 5.6
        }
      });
      map.addLayer({
        id: "istep-route-dim-arrows", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "arrow-dim"],
        layout: {
          "icon-image": "istep-route-arrow-dim",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.58, 16, 0.80, 18.5, 0.96, 21, 1.08],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        },
        paint: { "icon-opacity": 0.82 }
      });
      map.addLayer({
        id: "istep-route-dim-turns", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "turn-dim"],
        layout: {
          "icon-image": ["get", "turnIcon"],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.48, 16, 0.70, 18.5, 0.86, 21, 0.98],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        },
        paint: { "icon-opacity": 0.82 }
      });
      // Default active-floor route: sleek corridor-friendly blue ribbon (5.6 px) + crisp sky-blue directional chevrons
      map.addLayer({
        id: "istep-route-glow", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": isDark ? "rgba(10,132,255,0.34)" : "rgba(15,23,42,0.18)", "line-width": 13.2, "line-blur": 3.8 }
      });
      map.addLayer({
        id: "istep-route-casing", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": isDark ? "#0B1220" : "#FFFFFF", "line-width": 9.2 }
      });
      map.addLayer({
        id: "istep-route-line", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": isDark ? "#0A84FF" : "#007AFF",
          "line-gradient": isDark
            ? ["interpolate", ["linear"], ["line-progress"], 0, "#38BDF8", 0.5, "#0A84FF", 1, "#2563EB"]
            : ["interpolate", ["linear"], ["line-progress"], 0, "#38BDF8", 0.5, "#007AFF", 1, "#0055D4"],
          "line-width": 5.8
        }
      });
      map.addLayer({
        id: "istep-route-arrows", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "arrow"],
        layout: {
          "icon-image": "istep-route-arrow",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.48, 16, 0.66, 18.5, 0.78, 21, 0.90],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        }
      });
      map.addLayer({
        id: "istep-route-turns", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "turn"],
        layout: {
          "icon-image": ["get", "turnIcon"],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.50, 16, 0.72, 18.5, 0.88, 21, 1.00],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        }
      });
      // Highlighted selected step: unmistakably distinct warm Amber-Orange ribbon with glowing halo border while rest of route stays blue!
      map.addLayer({
        id: "istep-route-focus-glow", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-focus"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "rgba(249,115,22,0.42)", "line-width": 15.5, "line-blur": 2.8 }
      });
      map.addLayer({
        id: "istep-route-focus-casing", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-focus"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#FFFBEB", "line-width": 10.2 }
      });
      map.addLayer({
        id: "istep-route-focus-line", type: "line", source: "istep-route",
        filter: ["==", ["get", "role"], "line-focus"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#F97316",
          "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "#F59E0B", 0.52, "#F97316", 1, "#EA580C"],
          "line-width": 6.2
        }
      });
      // Warm golden shimmer gliding softly inside the focused step stroke (beneath arrows/turns)
      map.addLayer({
        id: "istep-route-pulse-glow", type: "line", source: "istep-route-pulse",
        filter: ["==", ["get", "role"], "pulse-line"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#FDE68A",
          "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(253,230,138,0)", 0.5, "rgba(255,251,235,0.78)", 1, "rgba(253,230,138,0)"],
          "line-width": 4.8,
          "line-blur": 1.5,
          "line-opacity": 0
        }
      });
      map.addLayer({
        id: "istep-route-focus-arrows", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "arrow-focus"],
        layout: {
          "icon-image": "istep-route-arrow-focus",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.52, 16, 0.70, 18.5, 0.84, 21, 0.96],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        }
      });
      map.addLayer({
        id: "istep-route-focus-turns", type: "symbol", source: "istep-route",
        filter: ["==", ["get", "role"], "turn-focus"],
        layout: {
          "icon-image": ["get", "turnIcon"],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.52, 16, 0.74, 18.5, 0.90, 21, 1.02],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-padding": 0
        }
      });
      map.addLayer({
        id: "istep-route-focus-end", type: "circle", source: "istep-route",
        filter: ["==", ["get", "role"], "focus-end"],
        paint: {
          "circle-radius": 6.4,
          "circle-color": "#EA580C",
          "circle-stroke-width": 2.6,
          "circle-stroke-color": "#FFFBEB"
        }
      });
      map.addLayer({
        id: "istep-route-focus-pt", type: "circle", source: "istep-route",
        filter: ["==", ["get", "role"], "focus-point"],
        paint: {
          "circle-radius": 20,
          "circle-color": "rgba(249,115,22,0.24)",
          "circle-stroke-width": 3.6,
          "circle-stroke-color": "#F97316"
        }
      });
    }
    if (!map.getSource("istep-live-gps")){
      map.addSource("istep-live-gps", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "istep-gps-halo-solid-fill", type: "fill", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-halo-solid"],
        paint: { "fill-color": "#2563EB", "fill-opacity": 0.14 }
      });
      map.addLayer({
        id: "istep-gps-halo-solid-line", type: "line", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-halo-solid"],
        paint: { "line-color": "#2563EB", "line-width": 1.3, "line-opacity": 0.38 }
      });
      map.addLayer({
        id: "istep-gps-halo-approx-fill", type: "fill", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-halo-dashed"],
        paint: { "fill-color": "#3B82F6", "fill-opacity": 0.08 }
      });
      map.addLayer({
        id: "istep-gps-halo-approx-line", type: "line", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-halo-dashed"],
        paint: { "line-color": "#2563EB", "line-width": 1.4, "line-opacity": 0.44, "line-dasharray": [3, 2.5] }
      });
      map.addLayer({
        id: "istep-gps-rejoin-line", type: "line", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-rejoin-line"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#2563EB", "line-width": 3.2, "line-opacity": 0.88, "line-dasharray": [2.2, 2.0] }
      });
      // Top-most Directional Compass Sweep Sector layer (strictly ABOVE 3D shop extrusions, rooms & route ribbons!)
      if (!map.getSource("istep-heading-cone")){
        map.addSource("istep-heading-cone", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      }
      if (!map.getLayer("istep-heading-cone-layer")){
        map.addLayer({
          id: "istep-heading-cone-layer",
          type: "symbol",
          source: "istep-heading-cone",
          layout: {
            "icon-image": ["get", "icon"],
            "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.78, 17, 1.12, 19, 1.32, 21, 1.48],
            "icon-rotate": ["get", "bearing"],
            "icon-rotation-alignment": "map",
            "icon-pitch-alignment": "map",
            "icon-anchor": "center",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "icon-padding": 0
          },
          paint: { "icon-opacity": 0.96 }
        });
      }
      map.addLayer({
        id: "istep-gps-dot-pulse", type: "circle", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-dot"],
        paint: { "circle-radius": 13, "circle-color": "rgba(37,99,235,0.20)" }
      });
      map.addLayer({
        id: "istep-gps-dot-core", type: "circle", source: "istep-live-gps",
        filter: ["==", ["get", "role"], "gps-dot"],
        paint: {
          "circle-radius": 6.4,
          "circle-color": "#2563EB",
          "circle-stroke-width": 2.6,
          "circle-stroke-color": "#FFFFFF"
        }
      });
    }
  }
  function scheduleIndoorMarkerRefresh(){
    const pk = getActiveIndoorPack();
    if (!pk || state.indoorHidden || !Array.isArray(pk.indoorFloors) || !pk.indoorFloors.length) return;
    if (indoorMarkerRefreshTimer) clearTimeout(indoorMarkerRefreshTimer);
    indoorMarkerRefreshTimer = setTimeout(() => {
      if (indoorMarkerRafId) cancelAnimationFrame(indoorMarkerRafId);
      indoorMarkerRafId = requestAnimationFrame(() => {
        indoorMarkerRafId = null;
        const curPk = getActiveIndoorPack();
        if (!curPk || state.indoorHidden) return;
        const fl = curPk.indoorFloors.find(f => f.floor === String(state.indoorFloor || "").toUpperCase()) || curPk.indoorFloors[0];
        if (fl) renderIndoorRoomMarkers(fl, curPk);
      });
    }, 70);
  }

    return {
      POI_META,
      closeIndoorRoomPop,
      closePinCard,
      ensureIndoorStepLayers,
      ensureOutdoor3dBuildingsLayer,
      findIndoorRoomById,
      findPackSpotMetaForRoom,
      getUserForwardMapBearing,
      openPinCard,
      refreshIndoorThemePaint,
      renderIndoorRoomMarkers,
      renderPinFeaturedBox,
      renderPinRoomBadges,
      resolveRoomIndoorStep,
      roomMatchesPoiCat,
      safeHttpsPhotoUrl,
      selectIndoorRoomById,
      setIndoorFloor,
      syncFloorRailArrows,
      syncIndoorMapView,
      syncOutdoorFloorRail,
      syncPinFavButton,
      syncQuickFloorChips,
      syncView3DButton,
      toggleFloorFocus,
      scheduleIndoorMarkerRefresh,
      resetUploadedFloorKey: () => { lastUploadedFloorKey = ""; },
      resetActiveIndoorImgUrl: () => { activeIndoorImgUrl = ""; lastUploadedFloorKey = ""; lastSelectedFeatureId = null; lastFeaturedFeatureId = null; outdoorGridClearedForIndoor = false; },
      markIndoorRoomClick: () => { lastIndoorRoomClickAt = Date.now(); },
      getLastIndoorRoomClickAt: () => lastIndoorRoomClickAt,
      getLastIndoorZoomLod: () => lastIndoorZoomLod,
      setLastFeaturedTapKey: (k) => { lastFeaturedTapKey = k; }
    };
  }

  root.IndoorStepIndoorMap = { init: initIndoorMap };
})(typeof window !== "undefined" ? window : globalThis);
