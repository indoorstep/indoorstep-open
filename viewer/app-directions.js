// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Directions Panel, Autocomplete, Route Timeline & Mobile Sheet Drag
 * Extracted from web/app-main.js for cleaner modularity.
 */
(function (root) {
  "use strict";

  function initDirections(deps) {
    const {
      $, CP, IS_KIOSK_MODE, QR, VUX, state, tr, trRoute, escapeHtml, toast, clearToast, uiIcon,
      fmtDist, fmtArrivalClock, localizeDistText, useImperialUnits,
      getMap, getLastFeaturedRouteTs, setLastFeaturedRouteTs, nextSearchDirRevSeq,
      appApiUrl, applyOptimalAreaRoute, buildActiveCombinedRoute, buildConciergeRequestPayload,
      buildGoogleMapsNavSteps, getRouteOptionMetrics, buildRoutePointList, calcSearchDistMeters, cleanLandmarkName,
      clearSavedTarget, closeHistoryDrawer, closePinCard, commitRouteStops,
      detectEmergencyQueryClient, disambiguateVenueRoomHint, drawRadar, ensureNav3dLoaded, ensurePackGraphLoaded,
      findIndoorRoomById, findOutdoorSegments, findPackMemberMeta, findPackSpotMetaForRoom, findWingForPoint,
      fitRouteBounds, footSegKey, formatDisplayWing, formatSearchDist,
      getActiveFeaturedSpot, getActiveIndoorPack, getActiveRouteChain, getActiveScopedPack,
      getAllActiveAreaGraphs, getAllActiveAreaSpots, getEffectiveAvoidConnectors,
      getEffectiveRoutingSafetyOpts, getNearbyAreaSpots, getSearchRefPoint,
      hasKnownUserAnchor, hideAC, highlightSearchText,
      isExternalOutdoorSpot, isLandmarkOnlyPack, isLongDistanceRoutePts, isOutdoorSegment,
      isPointNearPack, isPublicSearchableRoomOrSpot, isShortlinkArrivalContext,
      isSkybridgeStop, isSpuriousTwoPhasePortalDetour, isUnofficialVenueMode,
      locateMyGps, maybeStartGrantedGpsWatch, looksOutdoorPlaceQuery, matchesFeaturedSpot, matchesSavedCarQuery,
      mergeRouteCombinations, openFeedbackModal, openPrepopulatedRoutePair, openScanModal, openShareModal, openWayfindModal,
      packHasInstalledPlaques, parseFloorNumeric, parseScopedRouteCombinations,
      persistLastScan, persistTarget, prettyFloorName, refreshIndoorThemePaint,
      renderEmergencyFastPathBannerHtml, renderOpenBadgeHtml, renderRouteComboRowsHtml,
      renderTargetBar, renderVenuesPanel, resolveContainingPackForSegment, resolveEffectiveWingForPoint, resolveHealedPackSpot,
      resolveRoomIndoorStep, resolveStopDisplayNote, scheduleNavHistorySync, scoreSearchMatch,
      selectDirectionRouteOption, sendVenueTelemetry, setDestinationFromItem, setIndoorFloor, shortFloorPill, shortFloorTag,
      shortVenueLabel, stitchOutdoorFootRoutesForChain, stripLegacyStepPrefix,
      syncAutoUnitsForLocation, syncCompassOrientationListener,
      syncFloorRailArrows, syncIndoorMapView, syncStepFreeToggles, updateMapOverlays
    } = deps;

  // -------------------------------------------------------------------------
  // MAZEMAP-GRADE PANELS: FROM -> TO DIRECTIONS + VERTICAL TIMELINE,
  // POINTS OF INTEREST NEAREST ROUTER, AND LOCATIONS CAMPUS SWITCHER
  // -------------------------------------------------------------------------
  function setDirStepsExpanded(val){
    state.dirStepsExpanded = Boolean(val);
    const dirVisible = state.activePanel === "directions" || (typeof shouldDockDirectionsPanel === "function" && shouldDockDirectionsPanel());
    document.body.classList.toggle("has-dir-steps", state.dirStepsExpanded && dirVisible);
    const btn = $("dp-toggle-steps");
    if (btn){
      btn.classList.toggle("is-open", state.dirStepsExpanded);
      const cnt = Number(btn.dataset.stepCount || 0);
      const tSafeBtn = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
      btn.innerHTML = state.dirStepsExpanded
        ? (uiIcon("map", 13) + "<span>" + escapeHtml(tSafeBtn("dir_map_btn", "Map")) + "</span>")
        : (uiIcon("menu", 13) + "<span>" + escapeHtml(tSafeBtn("dir_steps_btn", "Steps")) + (cnt > 0 ? (" (" + cnt + ")") : "") + "</span>");
    }
    if (typeof syncFloorRailArrows === "function") requestAnimationFrame(syncFloorRailArrows);
  }

  function syncDirModeTabs(sfUnavail){
    const chk = $("dp-stepfree"), wrap = $("dp-mode-sf"), hint = $("dp-sf-hint");
    const isSf = Boolean(state.stepFree);
    if (chk) chk.checked = isSf;
    if (wrap){
      wrap.classList.toggle("is-on", isSf);
      wrap.classList.toggle("is-warn", Boolean(isSf && sfUnavail));
    }
    if (hint){
      const tSafe = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
      hint.textContent = (isSf && sfUnavail)
        ? ("⚠ " + tSafe("btn_stepfree_nolift", "No lift mapped"))
        : tSafe("btn_stepfree_hint", "Lifts & ramps only");
    }
  }

  function getAutoOriginForDirections(targetPt, opts){
    const o = opts || {};
    if (state.lastScan && (!targetPt || state.lastScan.code !== targetPt.code)) return state.lastScan;
    if (isFinite(state.userLat) && isFinite(state.userLon) && targetPt && isFinite(targetPt.lat) && isFinite(targetPt.lon)){
      const d = CP.haversineMeters(state.userLat, state.userLon, targetPt.lat, targetPt.lon);
      if (d > 8 && d <= 5000){
        const pk = getActiveIndoorPack();
        const inVenue = Boolean(pk && findWingForPoint(state.userLat, state.userLon, pk));
        return makeStandardPoint({
          lat: state.userLat, lon: state.userLon,
          floor: inVenue ? (state.indoorFloor || "U0") : "U0",
          note: "Your Location (GPS)",
          visitedVia: "gps"
        });
      }
    }
    // 1-tap Place Card smart fallback: scan ALL entrances in venue and pick the NEAREST Ground-Floor Main Entrance!
    if (o.allowVenueEntrance){
      const pk = (targetPt && isFinite(targetPt.lat) && isFinite(targetPt.lon))
        ? getActiveIndoorPack({ lat: targetPt.lat, lon: targetPt.lon })
        : getActiveIndoorPack();
      if (pk && !state.indoorHidden && Array.isArray(pk.indoorFloors)){
        const cands = [];
        for (const fl of pk.indoorFloors){
          const flCode = String(fl.floor || "U0").toUpperCase();
          const isGround = flCode === "U0";
          for (const rm of (fl.rooms || [])){
            if (!rm || !rm.name) continue;
            const cat = String(rm.category || "").toLowerCase();
            const nm = String(rm.name).trim();
            const isMainEnt = /\bmain\s+entrance\b/i.test(nm);
            const isEnt = cat === "entrance" || /\b(main entrance|entrance|lobby|reception|atrium|drop[- ]?off)\b/i.test(nm);
            const isPark = cat === "parking" || /\b(car park|parking|multi[- ]?storey)\b/i.test(nm);
            if (!isEnt && !isPark) continue;
            const resPt = resolveRoomIndoorStep(rm, fl);
            if (!resPt || !resPt.code) continue;
            if (targetPt && resPt.code === targetPt.code) continue;
            const distM = (targetPt && isFinite(targetPt.lat) && isFinite(targetPt.lon))
              ? CP.haversineMeters(resPt.lat, resPt.lon, targetPt.lat, targetPt.lon)
              : 0;
            if (targetPt && isFinite(targetPt.lat) && distM <= 6) continue;
            const tier = (isGround && isMainEnt) ? 0
              : (isGround && isEnt) ? 1
              : (isMainEnt ? 2 : (isEnt ? 3 : 4));
            cands.push({
              tier, distM,
              item: makeStandardPoint({ code: resPt.code, lat: resPt.lat, lon: resPt.lon, floor: resPt.floor, spot: resPt.spot, note: nm })
            });
          }
        }
        cands.sort((a, b) => a.tier - b.tier || a.distM - b.distM);
        if (cands[0] && cands[0].item){
          return Object.assign({}, cands[0].item, { _autoEntrance: true });
        }
      }
    }
    return null;
  }

  function syncDirectionsHeaderBackLabel(){
    const btn = $("dp-close");
    const lblEl = $("dp-back-lbl");
    if (!btn || !lblEl) return;
    let raw = String(state.dirPrevLabel || "").trim();
    // If user changed From/To endpoints inside Directions so neither endpoint still matches the originating place card
    // (e.g. searched "Ibox" -> opened Directions -> changed route to "Starbucks Coffee" -> "Solaria"), clear the stale back label!
    if (raw && !/^(search|explore|directions|map)$/i.test(raw) && (state.lastScan || state.savedTarget)){
      const normLbl = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const rn = normLbl(raw);
      const fromTxt = normLbl(state.lastScan ? ((state.lastScan.note || "") + " " + (state.lastScan.spot || "")) : "");
      const toTxt = normLbl(state.savedTarget ? ((state.savedTarget.note || "") + " " + (state.savedTarget.spot || "")) : "");
      const matchesRoute = Boolean(rn && ((fromTxt && (fromTxt.includes(rn) || rn.includes(fromTxt))) || (toTxt && (toTxt.includes(rn) || rn.includes(toTxt)))));
      if (!matchesRoute){
        state.dirPrevLabel = "";
        raw = "";
      }
    }
    const isPlaceLabel = Boolean(raw && !/^(search|explore|directions|map)$/i.test(raw));
    btn.classList.toggle("is-ic-only", !isPlaceLabel);
    lblEl.textContent = isPlaceLabel ? raw.slice(0, 22) : "";
    btn.title = isPlaceLabel ? ("Back to " + raw) : "Back";
    btn.setAttribute("aria-label", isPlaceLabel ? ("Back to " + raw) : "Back to previous view");
  }

  function hasActiveNearbyRoute(){
    if (!state.savedTarget) return false;
    const actPk = getActiveIndoorPack();
    if (actPk && actPk.center && isFinite(actPk.center.lat) && isFinite(state.savedTarget.lat)){
      if (CP.haversineMeters(actPk.center.lat, actPk.center.lon, state.savedTarget.lat, state.savedTarget.lon) > 1500){
        return false;
      }
    }
    return true;
  }

  function shouldDockDirectionsPanel(){
    if (!hasActiveNearbyRoute()) return false;
    if (state.activePanel === "directions" || state.activePanel === "venues") return false;
    if (state.pinCardOpen) return false;
    if (document.body.classList.contains("has-wayfind") || ($("wayfind-modal") && $("wayfind-modal").classList.contains("show"))) return false;
    if (document.body.classList.contains("has-hist-modal") || ($("history-modal") && $("history-modal").classList.contains("show"))) return false;
    return true;
  }

  function renderRouteResumeBar(){
    const bar = $("route-resume-bar");
    const txt = $("route-resume-txt");
    const dockTxt = $("dp-dock-txt");
    // Never collapse an active route into the minimized "Resume" pill — keep #dir-panel expanded instead!
    if (bar) bar.classList.remove("show");
    document.body.classList.remove("has-resume-bar");
    const docked = shouldDockDirectionsPanel();
    document.body.classList.toggle("has-route-docked", docked);
    if (!docked && state.activePanel !== "directions"){
      state.dirStepsExpanded = false;
      document.body.classList.remove("has-dir-steps");
      return;
    }
    if (!docked) return;
    const ch = getActiveRouteChain();
    const fromPt = state.lastScan || (ch && ch.stops.length >= 2 ? ch.stops[0] : null);
    const toPt = state.savedTarget;
    const toName = cleanLandmarkName(toPt, toPt && toPt.code ? toPt.code : "Destination");
    const fromName = fromPt ? cleanLandmarkName(fromPt, "") : "";
    const routeLbl = fromName ? (fromName + " → " + toName) : ("Directions to " + toName);
    if (txt) txt.textContent = routeLbl;
    if (dockTxt) dockTxt.textContent = routeLbl;
  }

  function switchDirectionsToSearch(opts){
    const o = opts || {};
    setActiveMazePanel("", { pushHistory: o.pushHistory !== false, fromHistory: Boolean(o.fromHistory) });
    renderRouteResumeBar();
    if (o.focusSearch && $("q-in")){
      setTimeout(() => {
        try { $("q-in").focus(); $("q-in").select(); } catch (e) {}
      }, 40);
    }
  }

  function closeDirectionsPanel(opts){
    const o = opts || {};
    setActiveMazePanel("", { pushHistory: Boolean(o.pushHistory), fromHistory: Boolean(o.fromHistory) });
  }

  function setActiveMazePanel(name, opts){
    const o = opts || {};
    const prevPanel = state.activePanel;
    const wasPinOpen = Boolean(state.pinCardOpen);
    const prevPinTitle = wasPinOpen ? (state.note || (state.enc && state.enc.spot) || "") : "";
    state.activePanel = (name === "directions" || name === "venues") ? name : "";
    const isDir = state.activePanel === "directions";
    if (isDir && prevPanel !== "directions" && !o.fromHistory){
      state.dirPrevLabel = o.prevLabel !== undefined ? String(o.prevLabel || "") : prevPinTitle;
    } else if (!isDir && !o.fromHistory){
      state.dirPrevLabel = "";
    }
    syncDirectionsHeaderBackLabel();
    document.body.classList.toggle("has-mm-panel", Boolean(state.activePanel));
    document.body.classList.toggle("has-dir-mode", isDir);
    const keepDocked = !isDir && shouldDockDirectionsPanel();
    if ($("dir-panel")) $("dir-panel").classList.toggle("show", isDir);
    if ($("venues-panel")) $("venues-panel").classList.toggle("show", state.activePanel === "venues");
    if ($("btn-directions")){
      $("btn-directions").classList.toggle("active", isDir);
      $("btn-directions").setAttribute("aria-expanded", isDir ? "true" : "false");
    }
    if ($("btn-venues")){
      $("btn-venues").classList.toggle("active", state.activePanel === "venues");
      $("btn-venues").setAttribute("aria-expanded", state.activePanel === "venues" ? "true" : "false");
    }
    if (!isDir){
      document.body.classList.remove("has-dir-picking");
      document.body.classList.remove("has-dir-locbar");
      if (typeof setDirTopCollapsed === "function") setDirTopCollapsed(false);
      if (typeof closeDirPicker === "function") closeDirPicker();
      if ($("dp-ac")) $("dp-ac").innerHTML = "";
      if (!keepDocked){
        state.dirStepsExpanded = false;
        document.body.classList.remove("has-dir-steps");
        if ($("dp-floor-legs")){ $("dp-floor-legs").innerHTML = ""; $("dp-floor-legs").classList.remove("show"); }
        if ($("dp-timeline")) $("dp-timeline").innerHTML = "";
        if (state.dirSelStepIdx >= 0){
          state.dirSelStepIdx = -1;
          updateMapOverlays(false);
        }
      }
      syncIndoorMapView();
    } else {
      setDirStepsExpanded(false);
    }
    if (state.activePanel !== "venues" && $("venues-list")){
      $("venues-list").innerHTML = "";
    }
    if (prevPanel === "venues" && !state.activePanel && o.restoreFocus && $("btn-venues")){
      try { $("btn-venues").focus(); } catch (e) {}
    }
    if (state.activePanel){
      hideAC();
      if ($("typo-banner")) $("typo-banner").classList.remove("show");
      if ($("history-modal") && $("history-modal").classList.contains("show")) closeHistoryDrawer();
      closePinCard({ fromHistory: true });
    }
    if (isDir) renderDirectionsPanel();
    else if (state.activePanel === "venues") renderVenuesPanel();
    renderTargetBar();
    if (!o.fromHistory && typeof scheduleNavHistorySync === "function"){
      if (state.activePanel === "directions" && prevPanel !== "directions"){
        scheduleNavHistorySync(o.fromBoot ? "replace" : "push");
      } else if (!state.activePanel && prevPanel && prevPanel !== "venues"){
        scheduleNavHistorySync(o.pushHistory ? "push" : "replace");
      } else if (state.activePanel === "directions" && o.syncHistory){
        scheduleNavHistorySync(o.pushHistory ? "push" : "replace");
      }
    }
    if (typeof syncFloorRailArrows === "function") requestAnimationFrame(syncFloorRailArrows);
    if (isDir){
      const pts = buildRoutePointList();
      if (pts.length >= 2 && !isLongDistanceRoutePts(pts)){
        setTimeout(() => fitRouteBounds(pts.map(p => [p.lon, p.lat])), 80);
      }
    }
  }

  function itemDisplayName(pt){
    if (!pt) return "";
    const resolved = (typeof resolveStopDisplayNote === "function") ? resolveStopDisplayNote(pt, "") : "";
    const nm = resolved || stripLegacyStepPrefix(pt.note || pt.label || pt.spot || pt.anchorName || pt.code || "");
    const flPill = pt.floor ? ((typeof shortFloorPill === "function" ? shortFloorPill(pt.floor) : ("Fl " + shortFloorTag(pt.floor)))) : "";
    const fl = flPill ? (" (" + flPill + ")") : "";
    const hasExistingFloorTag = /\((?:Basement\s*B?\d+|Floor\s*[GBLUDP]?\d*(?:\.\d+)?|Fl\.?\s*[GBLPUD]?\d*(?:\.\d+)?|Level\s*[GBLUDP]?\d*(?:\.\d+)?|Lower\s+Ground|Upper\s+Ground|Mezzanine|Ground|LG|UG|GF|MZ|P\d+|B\d+|L\d+|U\d+(?:\.\d+)?|D\d+(?:\.\d+)?)\)\s*$/i.test(nm);
    return (hasExistingFloorTag || (flPill && nm.includes("(" + flPill + ")")) || !pt.floor) ? nm : (nm + fl);
  }

  function makeStandardPoint(obj){
    if (!obj) return null;
    let latN = Number(obj.lat), lonN = Number(obj.lon);
    let floor = obj.floor || "";
    let spot = obj.spot || "";
    let anchorName = obj.anchorName || "";
    let summary = obj.summary || obj.building || "";
    if ((!isFinite(latN) || !isFinite(lonN)) && obj.code && CP && typeof CP.decode === "function"){
      try {
        const dec = CP.decode(String(obj.code));
        if (dec && isFinite(dec.lat) && isFinite(dec.lon)){
          latN = Number(dec.lat);
          lonN = Number(dec.lon);
          if (!floor && dec.floor) floor = dec.floor;
          if (!spot && dec.spot) spot = dec.spot;
          if (!anchorName && dec.anchor && dec.anchor.name) anchorName = dec.anchor.name;
          if (!summary && dec.summary) summary = dec.summary;
        }
      } catch(e){}
    }
    if (!isFinite(latN) || !isFinite(lonN)) return null;
    let code = obj.code || "";
    let urlCode = obj.urlCode || code;
    if (!code){
      const e = CP.encode(latN, lonN, { floor, spot });
      code = e.code; urlCode = e.urlCode || e.code;
      anchorName = (e.anchor && e.anchor.name) || anchorName;
      summary = summary || e.summary;
    }
    return {
      code, urlCode, lat: latN, lon: lonN,
      floor, spot, note: obj.note || obj.label || obj.name || spot || code,
      summary, anchorName, visitedVia: obj.visitedVia || "manual",
      ...(obj.origCode ? { origCode: obj.origCode } : {}),
      ...(obj.source ? { source: obj.source } : {}),
      ...((obj._fromCarPark || obj.visitedVia === "car_park") ? { _fromCarPark: true } : {}),
      ...((obj._isCarAnchor || obj._isSavedCarDest) ? { _isCarAnchor: true } : {}),
      ...(obj.category ? { category: obj.category } : {}),
      anchoredAt: obj.anchoredAt || Date.now()
    };
  }

  function computeDirectionsBetween(fromRaw, toRaw, opts){
    const map = getMap();
    const o = opts || {};
    let fromObj = makeStandardPoint(fromRaw);
    let toObj = makeStandardPoint(toRaw);
    if (!fromObj || !toObj) return false;
    syncAutoUnitsForLocation(fromObj.lat, fromObj.lon, { rerender: false });
    const currentPack = () => getActiveIndoorPack() || resolveContainingPackForSegment(fromObj, toObj);
    const pack = currentPack();
    if (pack && pack.lazyGraph && (!Array.isArray(pack.venueGraphs) || !pack.venueGraphs.length) && typeof ensurePackGraphLoaded === "function" && !o._afterGraphHydrate){
      ensurePackGraphLoaded(pack).then(loaded => {
        if (loaded && currentPack() === pack){
          computeDirectionsBetween(fromRaw, toRaw, Object.assign({}, o, { _afterGraphHydrate: true }));
        }
      });
    }
    const isPersonalArrivalPack = Boolean(pack && (pack.sector === "personal_arrival" || isLandmarkOnlyPack(pack)));
    // On personal arrival / landmark-only packs, self-heal any floorless cell endpoint (e.g. legacy ?to=GBWIN-N059-E004-25&tn=Near+Athelstan+Road)
    // back to its authored pack spot (e.g. Target on U1) so explicit target/landmark floors are NEVER downgraded to Ground!
    if (isPersonalArrivalPack){
      const healPersonalEndpoint = (pt) => {
        if (!pt || !pt.code) return pt;
        const hSp = resolveHealedPackSpot(pt.code, pack);
        if (!hSp) return pt;
        const hFl = (hSp.floor && String(hSp.floor).toUpperCase() !== "U0") ? String(hSp.floor).toUpperCase() : "";
        const ptFl = String(pt.floor || "").toUpperCase();
        const needsFloorHeal = Boolean(hFl && (!ptFl || ptFl === "U0"));
        const isGenericFallbackLbl = !pt.note || /^Near\s+/i.test(String(pt.note).trim()) || /^[A-Z0-9-]{3,14}$/.test(String(pt.note).trim());
        const needsLabelHeal = Boolean(hSp.label && isGenericFallbackLbl);
        if (!needsFloorHeal && !needsLabelHeal) return pt;
        return Object.assign({}, pt, {
          code: needsFloorHeal ? (hSp.code || pt.code) : pt.code,
          urlCode: needsFloorHeal ? (hSp.urlCode || hSp.code || pt.urlCode) : pt.urlCode,
          lat: (needsFloorHeal && isFinite(hSp.lat)) ? hSp.lat : pt.lat,
          lon: (needsFloorHeal && isFinite(hSp.lon)) ? hSp.lon : pt.lon,
          floor: needsFloorHeal ? hFl : pt.floor,
          note: needsLabelHeal ? hSp.label : pt.note
        });
      };
      fromObj = healPersonalEndpoint(fromObj);
      toObj = healPersonalEndpoint(toObj);
    }
    const fromWing = pack ? resolveEffectiveWingForPoint(fromObj, pack) : "";
    const toWing = pack ? resolveEffectiveWingForPoint(toObj, pack) : "";
    const fromMember = pack ? findPackMemberMeta(fromObj, pack) : null;
    const toMember = pack ? findPackMemberMeta(toObj, pack) : null;
    // Normalize any outdoor street pin that accidentally carried a stale indoor floor tag (e.g. from clicking outdoors while viewing Fl 2)
    // CRITICAL: NEVER strip floor when !pack, on personal arrival / landmark-only packs (which have no walled building shells!), OR for saved multi-storey car park anchors!
    const isSavedCarAnchorPt = (pt) => Boolean(pt && (
      pt._fromCarPark || pt._isCarAnchor || pt.visitedVia === "car_park" || pt.category === "parking" ||
      (state.returnAnchor && state.returnAnchor.code && (pt.code === state.returnAnchor.code || pt.origCode === state.returnAnchor.code)) ||
      /^car\s*·|^my\s+parked\s+car/i.test(String(pt.note || ""))
    ));
    const isKnownExternalIndoorSpot = (pt) => {
      if (!pt || !pt.floor) return false;
      const flU = String(pt.floor).toUpperCase();
      if (!flU || flU === "U0") return false;
      if (isExternalOutdoorSpot(pt)) return false;
      if (pt.source === "hub" || pt.source === "directory") return true;
      const codeU = pt.code ? String(pt.code).trim().toUpperCase() : "";
      const allSp = getAllActiveAreaSpots();
      for (let i = 0; i < allSp.length; i++){
        const s = allSp[i];
        if (!s) continue;
        const sFl = String(s.floor || "").toUpperCase();
        if (!sFl || sFl === "U0") continue;
        if (codeU && s.code && String(s.code).trim().toUpperCase() === codeU) return true;
        if (isFinite(pt.lat) && isFinite(pt.lon) && isFinite(s.lat) && isFinite(s.lon) && sFl === flU && CP.haversineMeters(pt.lat, pt.lon, s.lat, s.lon) <= 6) return true;
      }
      return false;
    };
    const normalizeOutdoorEndpoint = (pt, wing, member) => {
      if (!pack || !pt || wing || isPersonalArrivalPack || isSavedCarAnchorPt(pt) || isKnownExternalIndoorSpot(pt) || (member && !isExternalOutdoorSpot(member))) return pt;
      if (!pt.floor) return pt;
      const flNormPt = String(pt.floor).trim().toUpperCase();
      // Hard Invariant: NEVER strip a non-ground floor (U1+, D1+, M1+) from any multi-storey parking deck,
      // pack member on a non-ground floor, PK-x deck tag, or explicitly level-labeled destination!
      if (flNormPt && flNormPt !== "U0") {
        const memFl = member && member.floor ? String(member.floor).trim().toUpperCase() : "";
        if (
          pt.parkingDeck ||
          (memFl && memFl !== "U0") ||
          /^PK-[A-Z0-9]/i.test(String(pt.spot || "")) ||
          /(?:·|-|\b)(?:level|floor|fl\.?|deck|basement)\s*(?:[1-9]\b|B[1-9]\b|D[1-9]\b|LG\b|UG\b|M[1-9]\b)/i.test(String(pt.note || pt.label || ""))
        ) {
          return pt;
        }
      }
      const cleanEnc = CP.encode(pt.lat, pt.lon, { floor: "", spot: pt.spot || "" });
      return Object.assign({}, pt, { floor: "", code: cleanEnc.code, urlCode: cleanEnc.urlCode || cleanEnc.code });
    };
    fromObj = normalizeOutdoorEndpoint(fromObj, fromWing, fromMember);
    toObj = normalizeOutdoorEndpoint(toObj, toWing, toMember);
    state.dirTaxiIntent = Boolean(o.taxiIntent || (toObj && toObj.category === "taxi"));
    state.dirFromAssumed = Boolean(fromRaw && fromRaw._autoEntrance);
    state.lastScan = Object.assign({}, fromObj, state.dirFromAssumed ? { _autoEntrance: true } : {});
    persistLastScan();
    if (!o.preserveAvoid){
      state.avoidConnectors = [];
      state.avoidConnectorLabels = [];
    }
    state.prevScan = null;
    state.dirSelStepIdx = -1;
    state.wfRatedKey = "";
    if (o.clearVias) state.dirViaStops = [];
    let routed = false;
    const evalPersonalStepFree = (ptsArr) => {
      if (!state.stepFree) return { status: "standard", warning: "" };
      for (let pi = 0; pi < ptsArr.length; pi++){
        const pCur = ptsArr[pi];
        const lbl = String((pCur && (pCur.note || pCur.spot || pCur.label)) || "");
        const hasStairWord = /\b(?:stairs?|stairwell|stairway|staircase|steps?)\b/i.test(lbl) && !/\b(?:lift|elevator|ramp|step[\s-]*free)\b/i.test(lbl);
        if (hasStairWord){
          return { status: "unavailable", warning: "This arrival path uses stairs (" + cleanLandmarkName(pCur, "Stairs") + ") and is not step-free." };
        }
        if (pi + 1 < ptsArr.length){
          const pNxt = ptsArr[pi + 1];
          const fA = String((pCur && pCur.floor) || "U0").toUpperCase();
          const fB = String((pNxt && pNxt.floor) || "U0").toUpperCase();
          if (fA !== fB){
            const pairTxt = lbl + " " + String((pNxt && (pNxt.note || pNxt.spot || pNxt.label)) || "");
            if (!/\b(?:lift|elevator|ramp)\b/i.test(pairTxt)){
              return { status: "unavailable", warning: "No step-free lift or ramp is mapped for the " + shortFloorPill(fA) + " → " + shortFloorPill(fB) + " floor change on this arrival path." };
            }
          }
        }
      }
      return { status: "verified_step_free", warning: "" };
    };
    // #1 Multi-Stop Errand Stitcher: when user added 1..5 intermediate stops, compute optimal legs From -> Stop 1 -> ... -> To!
    const activeVias = Array.isArray(state.dirViaStops) ? state.dirViaStops.filter(v => v && v.code && v.code !== fromObj.code && v.code !== toObj.code) : [];
    if (activeVias.length > 0 && !o.ignoreVias){
      const allSpotsM = getAllActiveAreaSpots();
      const allGraphsM = getAllActiveAreaGraphs();
      const safetyOptsM = getEffectiveRoutingSafetyOpts(pack);
      const waypoints = [fromObj].concat(activeVias, [toObj]);
      const stitched = [];
      const usedLiftIds = new Set(), usedLiftLabels = new Set(), usedEscIds = new Set(), usedEscLabels = new Set();
      const warnAggList = [];
      let sfStatus = state.stepFree ? "verified_step_free" : "standard", anyTier1 = false, anyTier3 = false, anyOriginClosed = false, anyTargetClosed = false;
      const isDirectPersonalPack = Boolean(pack && (pack.sector === "personal_arrival" || isLandmarkOnlyPack(pack)) && !(Array.isArray(pack.venueGraphs) && pack.venueGraphs.length));
      if (isDirectPersonalPack && state.stepFree){
        const psf = evalPersonalStepFree(waypoints);
        sfStatus = psf.status;
        if (psf.warning) warnAggList.push(psf.warning);
      }
      for (let wi = 0; wi < waypoints.length - 1; wi++){
        const aPt = waypoints[wi], bPt = waypoints[wi + 1];
        let legPts = [aPt, bPt];
        if (pack && CP.computeOptimalAreaRoute && !isDirectPersonalPack){
          const aW = resolveEffectiveWingForPoint(aPt, pack);
          const bW = resolveEffectiveWingForPoint(bPt, pack);
          const aFloorSafe = aW
            ? (aPt.floor || "")
            : ((isSavedCarAnchorPt(aPt) || (!isExternalOutdoorSpot(aPt) && aPt.floor && String(aPt.floor).toUpperCase() !== "U0")) ? (aPt.floor || "") : "");
          const bFloorSafe = bW
            ? (bPt.floor || "")
            : ((isSavedCarAnchorPt(bPt) || (!isExternalOutdoorSpot(bPt) && bPt.floor && String(bPt.floor).toUpperCase() !== "U0")) ? (bPt.floor || "") : "");
          const showUnrevM = $("dir-show-unrev") ? $("dir-show-unrev").checked : false;
          const legRes = CP.computeOptimalAreaRoute(
            { code: aPt.code, lat: aPt.lat, lon: aPt.lon, floor: aFloorSafe, spot: aPt.spot || "", label: aPt.note || aPt.code },
            { code: bPt.code, lat: bPt.lat, lon: bPt.lon, floor: bFloorSafe, spot: bPt.spot || "", label: bPt.note || bPt.code },
            allSpotsM,
            Object.assign({ venueGraphs: allGraphsM, indoorFloors: pack && pack.indoorFloors, stepFree: Boolean(state.stepFree), includeUnreviewedConnectors: showUnrevM, outsideStart: !aW && !aFloorSafe, outsideEnd: !bW && !bFloorSafe }, safetyOptsM)
          );
          if (legRes && legRes.ok && Array.isArray(legRes.stops) && legRes.stops.length >= 2){
            anyTier1 = anyTier1 || legRes.tier === 1;
            if (legRes.tier && legRes.tier >= 3) anyTier3 = true;
            if (legRes.originClosed) anyOriginClosed = true;
            if (legRes.targetClosed) anyTargetClosed = true;
            const isCarLegStart = wi === 0 && isSavedCarAnchorPt(fromObj);
            const isCarLegEnd = wi === waypoints.length - 2 && isSavedCarAnchorPt(toObj);
            legPts = legRes.stops.map((st, idx) => {
              let dec = null; try { dec = CP.decode(st.code); } catch (_) {}
              const isFirstL = idx === 0;
              const isLastL = idx === legRes.stops.length - 1;
              const resFlL = (isFirstL && isCarLegStart && fromObj.floor)
                ? fromObj.floor
                : ((isLastL && isCarLegEnd && toObj.floor)
                  ? toObj.floor
                  : (st.floor || (dec && dec.floor) || ""));
              return {
                code: st.code, urlCode: (dec && dec.urlCode) || st.code,
                origCode: (isFirstL && isCarLegStart) ? (fromObj.origCode || fromObj.code) : ((isLastL && isCarLegEnd) ? (toObj.origCode || toObj.code) : ""),
                lat: st.lat, lon: st.lon, floor: resFlL,
                spot: (dec && dec.spot) || "",
                note: isFirstL ? (aPt.note || st.label || "") : (isLastL ? (bPt.note || st.label || "") : (st.label || "")),
                summary: isLastL ? (bPt.summary || st.category || "") : (st.category || ""),
                anchorName: (dec && dec.anchor && dec.anchor.name) || "",
                ...(isFirstL && isCarLegStart ? { _fromCarPark: true } : {}),
                ...(isLastL && isCarLegEnd ? { _isSavedCarDest: true } : {}),
                role: st.role || "", category: st.category || "",
                edgeType: st.edgeType || (Array.isArray(legRes.steps) && legRes.steps[idx] && legRes.steps[idx].edgeType) || "",
                edgeKind: st.edgeKind || (Array.isArray(legRes.steps) && legRes.steps[idx] && legRes.steps[idx].edgeKind) || "",
                edgeEnv: st.edgeEnv || (Array.isArray(legRes.steps) && legRes.steps[idx] && legRes.steps[idx].edgeEnv) || "",
                unverifiedConnector: Boolean(st.unverifiedConnector || (Array.isArray(legRes.steps) && legRes.steps[idx] && legRes.steps[idx].unverifiedConnector))
              };
            });
            // Preserve explicit non-ground floor on external multi-floor destination in multi-stop routes
            const extLegEndFl = (wi === waypoints.length - 2 && !bW && !isCarLegEnd && bPt.floor && String(bPt.floor).toUpperCase() !== "U0" && !isExternalOutdoorSpot(bPt))
              ? String(bPt.floor).toUpperCase()
              : "";
            if (extLegEndFl && legPts.length >= 2 && String(legPts[legPts.length - 1].floor || "U0").toUpperCase() !== extLegEndFl){
              const lLast = legPts[legPts.length - 1];
              const lBld = (bPt.summary && !/^Near\s+/i.test(bPt.summary) && bPt.summary.length <= 48) ? bPt.summary : cleanLandmarkName(bPt, "Destination");
              const lGndEnc = CP.encode(bPt.lat, bPt.lon, { floor: "U0", spot: "" });
              lLast.code = lGndEnc.code; lLast.urlCode = lGndEnc.urlCode || lGndEnc.code;
              lLast.floor = "U0"; lLast.spot = ""; lLast.note = lBld + " (Ground Entrance)";
              lLast.role = "entrance"; lLast.category = "entrance";
              lLast.edgeType = "vertical"; lLast.edgeKind = "unverified_connector"; lLast.unverifiedConnector = true;
              legPts.push({
                code: bPt.code, urlCode: bPt.urlCode || bPt.code, lat: bPt.lat, lon: bPt.lon, floor: extLegEndFl,
                spot: bPt.spot || "", note: bPt.note || bPt.label || bPt.spot || bPt.code, summary: bPt.summary || "",
                anchorName: bPt.anchorName || "", role: "destination", category: bPt.category || "",
                edgeType: "", edgeKind: "", edgeEnv: "", unverifiedConnector: false
              });
            }
            (legRes.usedLiftIds || []).forEach(x => usedLiftIds.add(x));
            (legRes.usedLiftLabels || []).forEach(x => usedLiftLabels.add(x));
            (legRes.usedEscalatorIds || []).forEach(x => usedEscIds.add(x));
            (legRes.usedEscalatorLabels || []).forEach(x => usedEscLabels.add(x));
            if (legRes.warning && !warnAggList.includes(legRes.warning)) warnAggList.push(legRes.warning);
            if (legRes.accessibilityStatus === "unavailable") sfStatus = "unavailable";
            else if (legRes.accessibilityStatus === "partial_unconfirmed" && sfStatus !== "unavailable") sfStatus = "partial_unconfirmed";
            else if ((legRes.accessibilityStatus === "verified_step_free" || legRes.accessibilityStatus === "step_free") && sfStatus !== "unavailable" && sfStatus !== "partial_unconfirmed") sfStatus = "verified_step_free";
          } else {
            anyTier3 = true;
            if (state.stepFree) sfStatus = "unavailable";
          }
        }
        // Preserve outgoing edge metadata at via-stop junctions before skipping duplicate legPts[0]
        if (stitched.length && legPts.length >= 1 && legPts[0]){
          const junc = stitched[stitched.length - 1];
          junc.edgeType = legPts[0].edgeType || "";
          junc.edgeKind = legPts[0].edgeKind || "";
          junc.edgeEnv = legPts[0].edgeEnv || "";
          junc.unverifiedConnector = Boolean(legPts[0].unverifiedConnector);
        }
        for (let k = (stitched.length ? 1 : 0); k < legPts.length; k++) stitched.push(legPts[k]);
      }
      if (stitched.length >= 2){
        commitRouteStops(stitched, { originMode: "step1", fromSmartRoute: true });
        if (state.savedTarget){
          state.savedTarget.smartRoute = {
            tier: (anyTier3 && sfStatus === "unavailable") ? 3 : (anyTier1 ? 1 : 3),
            methodLabel: "Multi-Stop Visit (" + (activeVias.length + 2) + " stops)",
            twoPhase: false,
            stepFree: Boolean(state.stepFree),
            warning: warnAggList.join(" · "),
            accessibilityStatus: sfStatus,
            originClosed: anyOriginClosed,
            targetClosed: anyTargetClosed,
            usedLiftIds: Array.from(usedLiftIds),
            usedLiftLabels: Array.from(usedLiftLabels),
            usedEscalatorIds: Array.from(usedEscIds),
            usedEscalatorLabels: Array.from(usedEscLabels),
            multiStopCount: activeVias.length,
            dynamicDirTarget: true
          };
          persistTarget();
        }
        routed = true;
      }
    }
    // Landmark-only personal arrival packs (/shortlink) with no indoor corridor graphs:
    // NEVER run speculative Tier-2 connector routing (prevents inventing fake Lifts or hijacking outdoor garden steps!).
    if (!routed && pack && (pack.sector === "personal_arrival" || isLandmarkOnlyPack(pack)) && !(Array.isArray(pack.venueGraphs) && pack.venueGraphs.length)){
      const psf2 = evalPersonalStepFree([fromObj, toObj]);
      commitRouteStops([fromObj, toObj], { originMode: "step1" });
      if (state.savedTarget){
        state.savedTarget.smartRoute = { tier: 3, methodLabel: "Host Arrival Path", twoPhase: false, stepFree: Boolean(state.stepFree), accessibilityStatus: psf2.status, warning: psf2.warning, dynamicDirTarget: true };
        persistTarget();
      }
      routed = true;
    }
    // Indoor-First Rule: NEVER leave the indoor building onto exterior streets if BOTH endpoints are genuinely inside the building!
    if (!routed && pack && fromWing && toWing && CP.computeOptimalAreaRoute){
      const allSpots = getAllActiveAreaSpots();
      const allGraphs = getAllActiveAreaGraphs();
      const safetyOptsIn = getEffectiveRoutingSafetyOpts(pack);
      const showUnrev = $("dir-show-unrev") ? $("dir-show-unrev").checked : false;
      const indoorProbe = CP.computeOptimalAreaRoute(
        { code: fromObj.code, lat: fromObj.lat, lon: fromObj.lon, floor: fromObj.floor || "", spot: fromObj.spot || "", label: fromObj.note || fromObj.spot || fromObj.code, building: fromObj.summary || "" },
        { code: toObj.code, lat: toObj.lat, lon: toObj.lon, floor: toObj.floor || "", spot: toObj.spot || "", label: toObj.note || toObj.spot || toObj.code, building: toObj.summary || "" },
        allSpots,
        Object.assign({ venueGraphs: allGraphs, indoorFloors: pack && pack.indoorFloors, stepFree: Boolean(state.stepFree), includeUnreviewedConnectors: showUnrev, outsideStart: false, outsideEnd: false }, safetyOptsIn)
      );
      if (indoorProbe && indoorProbe.ok && indoorProbe.tier === 1 && Array.isArray(indoorProbe.stops) && indoorProbe.stops.length >= 2){
        if (applyOptimalAreaRoute(fromObj, toObj, false, true, indoorProbe)) routed = true;
      }
    }
    // Helper: pick nearest allowed Ground-floor building portal inside the active pack
    // Strictly honors portalDirection (entry_only / exit_only), fire exits, accessTier, pack.outages, and state.stepFree!
    const findNearestPackEntrance = (refLat, refLon, preferWing, mode, insidePt) => {
      if (!pack) return null;
      const avoidSet = new Set(getEffectiveAvoidConnectors(pack).map(x => String(x || "").toLowerCase()));
      const candMap = new Map();
      const portalOkForMode = (item, kindStr) => {
        if (!item) return false;
        const pd = String(item.portalDirection || "").toLowerCase();
        const k = String(kindStr || item.kind || item.category || "").toLowerCase();
        const lblLow = String(item.label || item.name || item.spot || "").toLowerCase();
        // NEVER route routine pedestrian trips through alarmed Fire / Emergency Exits or restricted/service/staff doors!
        if (k === "fire_exit" || k === "emergency_exit" || item.emergencyOnly === true || item.alarmed === true || /\b(?:fire\s+(?:exit|escape|door)|emergency\s+exit|alarmed\s+exit|staff\s+only|service\s+(?:entrance|door|gate)|loading\s+(?:bay|dock))\b/i.test(lblLow)) return false;
        if (item.blocked === true || item.publicAccess === false || (item.accessibility && item.accessibility.publicAccess === false)) return false;
        const tierP = String(item.accessTier || "public").toLowerCase();
        if (tierP !== "public") return false;
        if (mode === "enter") {
          if (pd === "exit_only") return false;
          if (k === "exit" && pd !== "both" && pd !== "entry_only") return false;
        } else if (mode === "exit") {
          if (pd === "entry_only") return false;
        }
        if (avoidSet.has(String(item.id || "").toLowerCase()) || avoidSet.has(String(item.code || "").toLowerCase()) || avoidSet.has(String(item.origCode || "").toLowerCase())) {
          return false;
        }
        if (state.stepFree && (item.stepFree === false || (item.accessibility && item.accessibility.stepFree === false))) return false;
        return true;
      };
      const addCand = (c) => {
        if (!c || !c.code || !isFinite(c.lat) || !isFinite(c.lon)) return;
        const fl = String(c.floor || "U0").toUpperCase();
        if (fl !== "U0" && fl !== "") return; // Entrances to outdoor footpaths must be at Ground / street level!
        const key = String(c.code).toUpperCase();
        if (!candMap.has(key)) candMap.set(key, c);
      };
      for (const s of (pack.spots || [])){
        if (!s || !isFinite(s.lat) || !isFinite(s.lon)) continue;
        if (isExternalOutdoorSpot(s)) continue;
        const isRetailCatEnt = /^(?:shop|dining|cafe|restaurant|cinema|pharmacy|bank|office|anchor|department_store|kiosk|supermarket|health|services|entertainment)$/i.test(String(s.category || ""));
        if (s.category === "entrance" || s.category === "exit" || s.category === "gate" || (!isRetailCatEnt && /\b(entr|exit|lobby|door|gate)\b/i.test((s.label || "") + " " + (s.spot || "")))){
          if (portalOkForMode(s, s.category) && findWingForPoint(s.lat, s.lon, pack, 12)) addCand(s);
        }
      }
      for (const g of getAllActiveAreaGraphs()){
        for (const nd of (g.nodes || [])){
          if (!nd || !nd.code) continue;
          const k = String(nd.kind || "").toLowerCase();
          if (k !== "entrance" && k !== "gate" && k !== "exit") continue;
          if (!portalOkForMode(nd, k)) continue;
          let d = null; try { d = CP.decode(nd.code); } catch (e) {}
          if (!d || !isFinite(d.lat) || !isFinite(d.lon)) continue;
          if (findWingForPoint(d.lat, d.lon, pack, 12)){
            addCand({ code: d.code, lat: d.lat, lon: d.lon, floor: d.floor || "U0", spot: d.spot || "", label: nd.label || d.spot || "Entrance", category: k, portalDirection: nd.portalDirection || "" });
          }
        }
      }
      const pool = Array.from(candMap.values());
      if (!pool.length) return null;
      let bestEnt = null, bestD = Infinity;
      let wingEnt = null, wingD = Infinity;
      for (const ent of pool){
        const d = CP.haversineMeters(ent.lat, ent.lon, refLat, refLon);
        if (d < bestD){ bestD = d; bestEnt = ent; }
        if (preferWing && findWingForPoint(ent.lat, ent.lon, pack, 12) === preferWing && d < wingD){
          wingD = d; wingEnt = ent;
        }
      }
      if (wingEnt && wingD <= bestD + 85) return wingEnt;
      // On multi-building campuses, NEVER hijack an entrance belonging to a completely different building!
      const isMultiWingPack = Boolean(pack && Array.isArray(pack.indoorFloors) && pack.indoorFloors.some(f => Array.isArray(f && f.rooms) && f.rooms.filter(r => r && r.category === "shell").length >= 2));
      if (isMultiWingPack && preferWing && !wingEnt) {
        if (insidePt && isFinite(insidePt.lat) && isFinite(insidePt.lon)) {
          let nearIn = null, nearInD = 32;
          for (const ent of pool) {
            const di = CP.haversineMeters(ent.lat, ent.lon, insidePt.lat, insidePt.lon);
            if (di < nearInD) { nearInD = di; nearIn = ent; }
          }
          return nearIn;
        }
        return null;
      }
      return bestEnt;
    };
    const mapResStop = (st, idx, firstOverride, resSteps) => {
      let dec = null; try { dec = CP.decode(st.code); } catch(e){}
      return {
        code: st.code, urlCode: (dec && dec.urlCode) || st.code,
        lat: st.lat, lon: st.lon, floor: st.floor || (dec && dec.floor) || "",
        spot: (dec && dec.spot) || "", note: (idx === 0 && firstOverride) ? firstOverride : (st.label || ""),
        summary: st.category || "", anchorName: (dec && dec.anchor && dec.anchor.name) || "",
        role: st.role || "",
        category: st.category || "",
        edgeType: st.edgeType || (Array.isArray(resSteps) && resSteps[idx] && resSteps[idx].edgeType) || "",
        edgeKind: st.edgeKind || (Array.isArray(resSteps) && resSteps[idx] && resSteps[idx].edgeKind) || "",
        edgeEnv: st.edgeEnv || (Array.isArray(resSteps) && resSteps[idx] && resSteps[idx].edgeEnv) || "",
        unverifiedConnector: Boolean(st.unverifiedConnector || (Array.isArray(resSteps) && resSteps[idx] && resSteps[idx].unverifiedConnector))
      };
    };

    const toRoutePt = (pt, fl) => ({ code: pt.code, lat: pt.lat, lon: pt.lon, floor: fl !== undefined ? fl : (pt.floor || ""), spot: pt.spot || "", label: pt.note || pt.label || pt.spot || pt.code });
    const runPackRoute = (aPt, bPt, extra) => CP.computeOptimalAreaRoute(aPt, bPt, getAllActiveAreaSpots(), Object.assign({ venueGraphs: getAllActiveAreaGraphs(), indoorFloors: pack && pack.indoorFloors, stepFree: Boolean(state.stepFree) }, getEffectiveRoutingSafetyOpts(pack), extra || {}));
    const commitDirectOsmFallback = (label) => {
      commitRouteStops([fromObj, toObj], { originMode: "step1" });
      if (state.savedTarget){
        state.savedTarget.smartRoute = { tier: 3, methodLabel: label || "OpenStreetMap Walking Route", twoPhase: false, stepFree: Boolean(state.stepFree), dynamicDirTarget: true };
        persistTarget();
      }
      routed = true;
    };
    const commitTwoPhaseFallback = (stops, res, methodLabel) => {
      commitRouteStops(stops, { originMode: "step1" });
      if (state.savedTarget){
        state.savedTarget.smartRoute = {
          tier: res.tier || 1, methodLabel, twoPhase: true, stepFree: Boolean(state.stepFree),
          warning: res.warning || "", accessibilityStatus: res.accessibilityStatus || "standard",
          accessibilityBadge: res.accessibilityBadge || "",
          usedLiftIds: res.usedLiftIds || [], usedLiftLabels: res.usedLiftLabels || [],
          usedEscalatorIds: res.usedEscalatorIds || [], usedEscalatorLabels: res.usedEscalatorLabels || [],
          dynamicDirTarget: true
        };
        persistTarget();
      }
      routed = true;
    };

    // Case 1: BOTH endpoints outside active pack building shells -> prefer mapped campus footpaths (Tier 1 offline!) if tightly snapped, else direct OSM walking route
    if (!routed && pack && !fromWing && !toWing){
      if (CP.computeOptimalAreaRoute){
        const campProbe = runPackRoute(toRoutePt(fromObj, ""), toRoutePt(toObj, ""), { outsideStart: true, outsideEnd: true });
        if (campProbe && campProbe.ok && campProbe.tier === 1 && Array.isArray(campProbe.stops) && campProbe.stops.length >= 2){
          if (applyOptimalAreaRoute(fromObj, toObj, false, true, campProbe)) routed = true;
        }
      }
      if (!routed){
        const isPersDirect = Boolean(pack && (pack.sector === "personal_arrival" || isLandmarkOnlyPack(pack)));
        commitDirectOsmFallback(isPersDirect ? "Host Arrival Path" : "OpenStreetMap Walking Route");
      }
    }

    // Case 2: Indoor Room -> Outdoor Place outside pack:
    // First run the full Two-Phase Portal Optimizer (honors portalDirection=exit_only/entry_only, outages & stepFree across ALL doors!)
    if (!routed && pack && fromWing && !toWing && CP.computeOptimalAreaRoute){
      const toEndFloorSafe = (!isExternalOutdoorSpot(toObj) && toObj.floor && String(toObj.floor).toUpperCase() !== "U0") ? toObj.floor : "";
      const twoPhaseExit = runPackRoute(toRoutePt(fromObj), toRoutePt(toObj, toEndFloorSafe), { outsideStart: false, outsideEnd: !toEndFloorSafe });
      if (twoPhaseExit && twoPhaseExit.ok && twoPhaseExit.tier === 1 && Array.isArray(twoPhaseExit.stops) && twoPhaseExit.stops.length >= 2){
        if (twoPhaseExit.twoPhase && isSpuriousTwoPhasePortalDetour(twoPhaseExit.stops, fromObj, toObj, pack, "exit")){
          commitDirectOsmFallback();
        } else if (applyOptimalAreaRoute(fromObj, toObj, false, true, twoPhaseExit)) routed = true;
      }
      if (!routed){
        const bestEnt = findNearestPackEntrance(toObj.lat, toObj.lon, fromWing, "exit", fromObj);
        if (bestEnt && !isSpuriousTwoPhasePortalDetour([fromObj, bestEnt], fromObj, toObj, pack, "exit")){
          const exitRes = runPackRoute(toRoutePt(fromObj), toRoutePt(bestEnt, bestEnt.floor || "U0"));
          if (exitRes && exitRes.ok && Array.isArray(exitRes.stops) && exitRes.stops.length >= 1){
            const exitStops = exitRes.stops.map((st, idx) => mapResStop(st, idx, fromObj.note, exitRes.steps));
            if (toObj.floor && String(toObj.floor).toUpperCase() !== "U0" && !isSavedCarAnchorPt(toObj) && !isExternalOutdoorSpot(toObj)){
              const extBld2 = (toObj.summary && !/^Near\s+/i.test(toObj.summary) && toObj.summary.length <= 48) ? toObj.summary : cleanLandmarkName(toObj, "Destination");
              const gndEnc2 = CP.encode(toObj.lat, toObj.lon, { floor: "U0", spot: "" });
              exitStops.push({
                code: gndEnc2.code, urlCode: gndEnc2.urlCode || gndEnc2.code,
                lat: toObj.lat, lon: toObj.lon, floor: "U0", spot: "",
                note: extBld2 + " (Ground Entrance)", summary: toObj.summary || "",
                role: "entrance", category: "entrance",
                edgeType: "vertical", edgeKind: "unverified_connector", unverifiedConnector: true
              });
            }
            exitStops.push(toObj);
            commitTwoPhaseFallback(exitStops, exitRes, "Indoor Exit + OSM Walking Route");
          }
        }
      }
    }

    // Case 3: Outdoor Place outside pack (e.g. car park, street, station) -> Indoor Room inside pack:
    // First run the full Two-Phase Portal Optimizer (honors portalDirection=entry_only/exit_only, outages & stepFree across ALL doors!)
    if (!routed && pack && !fromWing && toWing && CP.computeOptimalAreaRoute){
      const fromStartFloorSafe = (!isExternalOutdoorSpot(fromObj) && fromObj.floor && String(fromObj.floor).toUpperCase() !== "U0") ? fromObj.floor : "";
      const twoPhaseIn = runPackRoute(toRoutePt(fromObj, fromStartFloorSafe), toRoutePt(toObj), { outsideStart: !fromStartFloorSafe, outsideEnd: false });
      if (twoPhaseIn && twoPhaseIn.ok && twoPhaseIn.tier === 1 && Array.isArray(twoPhaseIn.stops) && twoPhaseIn.stops.length >= 2){
        if (twoPhaseIn.twoPhase && isSpuriousTwoPhasePortalDetour(twoPhaseIn.stops, fromObj, toObj, pack, "enter")){
          commitDirectOsmFallback();
        } else if (applyOptimalAreaRoute(fromObj, toObj, false, true, twoPhaseIn)) routed = true;
      }
      if (!routed){
        const bestEnt = findNearestPackEntrance(fromObj.lat, fromObj.lon, toWing, "enter", toObj);
        if (bestEnt && !isSpuriousTwoPhasePortalDetour([bestEnt, toObj], fromObj, toObj, pack, "enter") && CP.haversineMeters(fromObj.lat, fromObj.lon, bestEnt.lat, bestEnt.lon) >= 10){
          const inRes = runPackRoute(toRoutePt(bestEnt, bestEnt.floor || "U0"), toRoutePt(toObj));
          if (inRes && inRes.ok && Array.isArray(inRes.stops) && inRes.stops.length >= 1){
            const inStops = inRes.stops.map((st, idx) => mapResStop(st, idx, null, inRes.steps));
            inStops[inStops.length - 1] = Object.assign({}, inStops[inStops.length - 1], { note: toObj.note });
            commitTwoPhaseFallback([fromObj].concat(inStops), inRes, "OSM Walking + Indoor Guide");
          }
        }
      }
    }
    if (!routed){
      if (!applyOptimalAreaRoute(fromObj, toObj, false, true)){
        commitRouteStops([fromObj, toObj], { originMode: "step1" });
      }
    }
    const pts = buildRoutePointList();
    const isLongDist = isLongDistanceRoutePts(pts);
    if (pts.length >= 2 && !isLongDist) stitchOutdoorFootRoutesForChain(pts);
    if (pack && !state.indoorHidden && !o.preserveView){
      const targetFl = fromWing ? (fromObj.floor || "U0") : (toObj.floor || "U0");
      if (targetFl) state.indoorFloor = String(targetFl).toUpperCase();
      state.selectedIndoorRoom = null;
      syncIndoorMapView();
    }
    updateMapOverlays(false);
    if (!o.preserveView && state.mapReady && map && state.layer !== "radar" && pts.length >= 2 && !isLongDist){
      fitRouteBounds(pts.map(p => [p.lon, p.lat]));
    }
    if (typeof closeDirPicker === "function") closeDirPicker();
    if (o.openPanel) setActiveMazePanel("directions", { fromHistory: Boolean(o.fromHistory), syncHistory: true, pushHistory: Boolean(o.pushHistory) });
    else if (state.activePanel === "directions"){
      renderDirectionsPanel();
      if (!o.fromHistory && typeof scheduleNavHistorySync === "function") scheduleNavHistorySync(o.pushHistory ? "push" : "replace");
    }
    return true;
  }

  const isTouchCoarsePointer = () => Boolean(
    (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
    ("ontouchstart" in window && window.innerWidth < 920)
  );
  let dirInputDebounceTimer = null;
  let dirDeferredClearTimer = null;
  let dirGeoTimer = null;
  let dirGeoSeq = 0;
  let dirGeoLoadingKey = "";
  let dirConciergeSeq = 0;
  let dirConciergeAbortCtrl = null;
  const dirGeoCache = new Map();
  function cancelPendingDirInputWork(){
    if (dirInputDebounceTimer){ clearTimeout(dirInputDebounceTimer); dirInputDebounceTimer = null; }
    if (dirDeferredClearTimer){ clearTimeout(dirDeferredClearTimer); dirDeferredClearTimer = null; }
    if (dirGeoTimer){ clearTimeout(dirGeoTimer); dirGeoTimer = null; }
    if (dirConciergeAbortCtrl){ try { dirConciergeAbortCtrl.abort(); } catch (_) {} dirConciergeAbortCtrl = null; }
    dirConciergeSeq++;
    dirGeoSeq++;
    dirGeoLoadingKey = "";
  }
  const DIR_NEARBY_MAX_M = 20000; // Strict 20 km radius for "Nearby & Streets" inside a venue (never another city/country!)
  const DIR_EVERYWHERE_NEAR_M = 25000; // Split "Nearby & Streets" (<=25 km) vs "Other Places" (>25 km) in Everywhere mode
  function getDirGeoAnchor(){
    const scopedPk = getActiveScopedPack();
    if (scopedPk && scopedPk.center && isFinite(scopedPk.center.lat) && isFinite(scopedPk.center.lon)){
      return { lat: scopedPk.center.lat, lon: scopedPk.center.lon };
    }
    return { lat: state.lat, lon: state.lon };
  }
  const DIR_MULTILANG_QUESTION_RE = /^(?:where|what|which|how|can\s+i|do\s+you|is\s+there|are\s+there|looking\s+for|i\s+need|i\s+want|need|want|buy|get|find|wo\b|was\b|welche[rnms]?\b|kann\s+ich|suche\b|kaufen\b|di\s+mana|dimana\b|beli\b|cari\b|ada\b|où\b|ou\s+puis|quel(?:le)?s?\b|puis-je|acheter\b|trouver\b|dónde\b|donde\b|qué\b|puedo\b|comprar\b|buscar\b|onde\b|posso\b|procurar\b|dove\b|comprare\b|cercare\b|nerede\b|nasıl\b|alabilirim\b)/i;
  const DIR_NONLATIN_QUESTION_RE = /(?:^\s*(?:أين|اين|وين|كيف|أشتري|اريد|أريد)|どこ|探す|買う|哪里|在哪|买|找|어디|찾|사)/;
  function isIndoorQuestionOrItemQuery(rawQ){
    const q = String(rawQ || "").trim();
    if (!q) return false;
    if (typeof isBroadCategoryOrIntentQuery === "function" && isBroadCategoryOrIntentQuery(q)) return true;
    return DIR_MULTILANG_QUESTION_RE.test(q) || DIR_NONLATIN_QUESTION_RE.test(q);
  }
  function makeDirGeoKey(q, nearbyOnly){
    const anc = getDirGeoAnchor();
    return (nearbyOnly ? "near|" : "all|") + String(q || "").trim().toLowerCase() + "|" + (isFinite(anc.lat) ? anc.lat.toFixed(2) : "0") + "," + (isFinite(anc.lon) ? anc.lon.toFixed(2) : "0");
  }
  function scheduleDirLiveGeocode(field, rawQ, opts){
    const o = opts || {};
    const qTrim = String(rawQ || "").trim();
    if (qTrim.length < 2 || navigator.onLine === false || !window.IndoorStepGeocode || !window.IndoorStepGeocode.searchOnline) return;
    const nearbyOnly = Boolean(o.nearbyOnly);
    const key = makeDirGeoKey(qTrim, nearbyOnly);
    if (dirGeoCache.has(key) || dirGeoLoadingKey === key) return;
    if (dirGeoTimer){ clearTimeout(dirGeoTimer); dirGeoTimer = null; }
    const mySeq = ++dirGeoSeq;
    dirGeoLoadingKey = key;
    const anc = getDirGeoAnchor();
    const runFetch = async () => {
      dirGeoTimer = null;
      try {
        const geo = await window.IndoorStepGeocode.searchOnline(qTrim, { lat: anc.lat, lon: anc.lon, limit: 6 });
        if (mySeq !== dirGeoSeq) return;
        dirGeoLoadingKey = "";
        const rawHits = (geo && geo.ok && Array.isArray(geo.results))
          ? geo.results.filter(m => m && isFinite(m.lat) && isFinite(m.lon)).map(m => {
              const distM = (isFinite(anc.lat) && isFinite(anc.lon)) ? CP.haversineMeters(anc.lat, anc.lon, m.lat, m.lon) : Infinity;
              const detailStr = m.detail ? m.detail.split(",").slice(0, 2).join(", ").trim() : "Address / Place";
              const distLbl = (isFinite(distM) && distM < 2e7) ? formatSearchDist(distM) : "";
              return {
                kind: "geo",
                name: m.name || qTrim,
                sub: distLbl ? (distLbl + " · " + detailStr) : detailStr,
                tag: "OUTSIDE",
                _distM: distM,
                _isFarOutside: isFinite(distM) && distM > DIR_EVERYWHERE_NEAR_M,
                item: { code: "", lat: m.lat, lon: m.lon, floor: "", spot: "", note: m.name || qTrim }
              };
            })
          : [];
        rawHits.sort((a, b) => (a._distM || Infinity) - (b._distM || Infinity));
        const hits = nearbyOnly
          ? rawHits.filter(h => isFinite(h._distM) && h._distM <= DIR_NEARBY_MAX_M)
          : rawHits;
        if (dirGeoCache.size >= 40) dirGeoCache.delete(dirGeoCache.keys().next().value);
        dirGeoCache.set(key, hits);
        if (state.dirPickOpen){
          const activeInp = state.dirFocusField === "from" ? $("dp-from-in") : $("dp-to-in");
          if (activeInp && activeInp.value.trim() === qTrim){
            renderDirAutocomplete(field, qTrim, { skipGeoTrigger: true });
          }
        }
      } catch (e) {
        if (mySeq === dirGeoSeq){
          dirGeoLoadingKey = "";
          if (state.dirPickOpen) renderDirAutocomplete(field, qTrim, { skipGeoTrigger: true });
        }
      }
    };
    if (o.immediate){
      runFetch();
    } else {
      dirGeoTimer = setTimeout(runFetch, 260);
    }
  }
  function syncDirScopeBar(opts){
    const o = opts || {};
    const dpScope = $("dp-scope-bar");
    if (!dpScope) return;
    const activePack = getActiveScopedPack();
    const hasRouteShown = Boolean(!state.dirPickOpen && state.lastScan && state.savedTarget && state.lastScan.code !== state.savedTarget.code);
    if (!activePack || hasRouteShown){
      dpScope.className = "dp-scope-bar";
      dpScope.innerHTML = "";
      return;
    }
    const trInside = (typeof tr === "function" && tr("lbl_inside") !== "lbl_inside") ? tr("lbl_inside") : "Inside";
    const trEverywhere = (typeof tr === "function" && tr("btn_search_outside") !== "btn_search_outside") ? tr("btn_search_outside") : "Everywhere";
    const venueShort = shortVenueLabel(activePack);
    const isOut = Boolean(state.dirIncludeOutside);
    dpScope.className = "dp-scope-bar show" + (isOut ? " is-global" : "");
    dpScope.innerHTML =
      '<div class="dp-scope-seg" role="tablist" aria-label="Search area">' +
        '<button type="button" class="dp-scope-tab' + (isOut ? '' : ' active') + '" role="tab" aria-selected="' + (isOut ? 'false' : 'true') + '" data-dp-lock-loc="1">' +
          '<span class="scope-pill-dot" aria-hidden="true"></span><span>' + escapeHtml(trInside + " " + venueShort) + '</span>' +
        '</button>' +
        '<button type="button" class="dp-scope-tab' + (isOut ? ' active' : '') + '" role="tab" aria-selected="' + (isOut ? 'true' : 'false') + '" data-dp-exit-loc="1">' +
          '<span aria-hidden="true">&#x1F310;</span><span>' + escapeHtml(trEverywhere) + '</span>' +
        '</button>' +
      '</div>';
  }
  function syncDirAcMaxHeight(){
    const ac = $("dp-ac");
    if (!ac || !ac.classList.contains("show")) return;
    const vv = window.visualViewport;
    const visH = (vv && isFinite(vv.height) && vv.height > 120) ? vv.height : (window.innerHeight || 700);
    const visTop = (vv && isFinite(vv.offsetTop)) ? vv.offsetTop : 0;
    const rect = ac.getBoundingClientRect();
    const topPos = Math.max(0, rect.top - visTop);
    const isMob = window.innerWidth < 920;
    const padBottom = isMob ? 48 : 54;
    const rawAvail = Math.floor(visH - topPos - padBottom);
    const mobCap = isMob ? Math.min(310, Math.floor(visH * 0.40)) : rawAvail;
    const avail = Math.max(72, Math.min(rawAvail, mobCap));
    ac.style.maxHeight = avail + "px";
  }
  function syncVisualViewportVars(){
    const vv = window.visualViewport;
    const vvH = (vv && isFinite(vv.height) && vv.height > 120) ? vv.height : Infinity;
    const winH = (isFinite(window.innerHeight) && window.innerHeight > 120) ? window.innerHeight : Infinity;
    const visH = isFinite(Math.min(vvH, winH)) ? Math.min(vvH, winH) : 700;
    document.documentElement.style.setProperty("--vvh", Math.round(visH) + "px");
    if (state.dirPickOpen) syncDirAcMaxHeight();
  }
  if (window.visualViewport){
    window.visualViewport.addEventListener("resize", syncVisualViewportVars, { passive: true });
    window.visualViewport.addEventListener("scroll", syncVisualViewportVars, { passive: true });
  }
  window.addEventListener("resize", syncVisualViewportVars, { passive: true });
  syncVisualViewportVars();

  function resolveSearchBoxTargetForDirections(){
    const qRaw = ($("q-in") ? $("q-in").value : "").trim();
    if (!qRaw) return null;
    // Skip multi-endpoint "from X to Y" queries (handled by dedicated From->To route combos)
    if (/\bfrom\b.+\bto\b/i.test(qRaw)) return null;
    const scopedPk = getActiveScopedPack();
    if (scopedPk && qRaw.length >= 4 && typeof parseScopedRouteCombinations === "function"){
      const rc = parseScopedRouteCombinations(qRaw, scopedPk, 1);
      if (rc && rc.length) return null;
    }
    // Don't overwrite a newer destination picked inside Directions with an older stale search query
    if (state.savedTarget && state.searchBoxRev <= state.dirTargetRev) return null;

    const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const qLow = norm(qRaw);
    const nameMatches = (candName) => {
      const cLow = norm(candName);
      return Boolean(cLow && (cLow === qLow || cLow.startsWith(qLow) || qLow.startsWith(cLow)));
    };

    // 1. Exact/matching currently selected indoor room (e.g. user searched & selected "Solaria" or "Ibox")
    if (state.selectedIndoorRoom && typeof findIndoorRoomById === "function"){
      const found = findIndoorRoomById(state.selectedIndoorRoom);
      if (found && found.room && found.room.category !== "shell" && found.room.category !== "corridor" && nameMatches(found.room.name)){
        const res = resolveRoomIndoorStep(found.room, found.floorObj);
        return {
          resolved: true,
          item: {
            code: res.code, urlCode: res.urlCode || res.code,
            lat: res.lat, lon: res.lon,
            floor: res.floor || (found.floorObj && found.floorObj.floor) || "U0",
            spot: res.spot || "",
            note: found.room.name || res.spot || qRaw,
            summary: (found.floorObj && found.floorObj.building) || (found.pack && found.pack.name) || "",
            anchorName: res.anchorName || ""
          }
        };
      }
    }

    // 2. Currently selected/pinned outdoor or searched place matching the search box text
    if (state.enc && state.enc.center && isFinite(state.enc.center.lat) && isFinite(state.enc.center.lon) &&
        (state.pinCardOpen || nameMatches(state.note)) && nameMatches(state.note || state.lastTypedPlaceQuery)){
      return {
        resolved: true,
        item: {
          code: state.enc.code, urlCode: state.enc.urlCode || state.enc.code,
          lat: state.enc.center.lat, lon: state.enc.center.lon,
          floor: state.floor || "", spot: state.spot || "",
          note: state.note || qRaw,
          summary: (state.enc.anchor && state.enc.anchor.name) || "",
          anchorName: (state.enc.anchor && state.enc.anchor.name) || ""
        }
      };
    }

    // 3. Exact or single unambiguous match in active venue / local directory candidates
    if (typeof gatherDirCandidates === "function"){
      const cands = gatherDirCandidates(qRaw, "to").filter(c => c && c.item && (c.kind === "room" || c.kind === "spot" || c.kind === "hist"));
      if (cands.length){
        const exact = cands.find(c => norm(c.name || c.title || (c.item && c.item.note) || "") === qLow);
        if (exact) return { resolved: true, item: exact.item };
        if (cands.length === 1 && (cands[0].kind === "room" || cands[0].kind === "spot")){
          return { resolved: true, item: cands[0].item };
        }
        // Multiple local matches inside the venue (e.g. "AED" -> 3 Defibrillator spots): NEVER fall through to global city parseAny!
        return { resolved: false, query: qRaw };
      }
    }

    // 4. Direct IndoorStep code or lat,lon coordinates typed in search box
    try {
      const parsed = CP.parseAny(qRaw, { referenceAnchorId: state.enc ? state.enc.anchor.id : undefined, refLat: state.lat, refLon: state.lon });
      const isOfflineCityHit = Boolean(parsed && /offline city/i.test(String(parsed.detected || "")));
      if (parsed && parsed.ok && isFinite(parsed.lat) && isFinite(parsed.lon) && !(scopedPk && !state.dirIncludeOutside && isOfflineCityHit)){
        return {
          resolved: true,
          item: {
            code: parsed.canonicalCode || parsed.code || "",
            lat: parsed.lat, lon: parsed.lon,
            floor: parsed.floor || "", spot: parsed.spot || "",
            note: parsed.note || parsed.detected || qRaw
          }
        };
      }
    } catch (e) {}

    // 5. Typed place text not uniquely resolved yet -> autofill into Destination box & open live filtered picker
    return { resolved: false, query: qRaw };
  }

  function openDirectionsPanel(opts){
    const o = opts || {};
    const searchPrefill = o.prefillFromSearch ? resolveSearchBoxTargetForDirections() : null;
    if (o.prefillFromSearch && typeof hideAC === "function") hideAC();

    setActiveMazePanel("directions", { fromHistory: Boolean(o.fromHistory), fromBoot: Boolean(o.fromBoot), prevLabel: o.prevLabel });
    const dirActPk = getActiveIndoorPack();
    if (dirActPk && dirActPk.lazyGraph && typeof ensurePackGraphLoaded === "function"){
      ensurePackGraphLoaded(dirActPk);
    }
    if (typeof syncCompassOrientationListener === "function") syncCompassOrientationListener();
    if (typeof maybeStartGrantedGpsWatch === "function") maybeStartGrantedGpsWatch();

    if (searchPrefill && searchPrefill.resolved && searchPrefill.item){
      const spItem = searchPrefill.item;
      const alreadyTarget = Boolean(state.savedTarget && spItem.code && state.savedTarget.code === spItem.code);
      if (!alreadyTarget && typeof applyDirFieldPick === "function"){
        applyDirFieldPick("to", spItem);
        return;
      }
      renderDirectionsPanel();
      if (!state.lastScan && $("dp-from-in")){
        $("dp-from-in").focus();
        openDirPicker("from", "");
      } else {
        closeDirPicker();
      }
      return;
    }

    if (searchPrefill && !searchPrefill.resolved && searchPrefill.query && $("dp-to-in")){
      state.savedTarget = null;
      state.viaPoint = null;
      state.currentNav = null;
      persistTarget();
      renderDirectionsPanel();
      $("dp-to-in").value = searchPrefill.query;
      $("dp-to-in").focus();
      openDirPicker("to", searchPrefill.query);
      syncDirClearBtns();
      return;
    }

    const allowSelect = !isTouchCoarsePointer();
    if (o.focus === "from" && $("dp-from-in")){
      $("dp-from-in").focus();
      if (allowSelect && $("dp-from-in").value) $("dp-from-in").select();
      openDirPicker("from", "");
    } else if (o.focus === "to" && $("dp-to-in")){
      $("dp-to-in").focus();
      if (allowSelect && $("dp-to-in").value) $("dp-to-in").select();
      openDirPicker("to", "");
    } else if (!state.lastScan && $("dp-from-in")){
      const deferBootPickerForParking = Boolean(o.fromBoot && document.body.classList.contains("has-area-park-banner"));
      if (deferBootPickerForParking){
        closeDirPicker();
      } else {
        $("dp-from-in").focus();
        openDirPicker("from", "");
      }
    } else if (!state.savedTarget && $("dp-to-in")){
      $("dp-to-in").focus();
      openDirPicker("to", "");
    } else {
      closeDirPicker();
    }
  }

  function buildTimelineLegs(pts){
    const legs = [];
    const details = [];
    if (!Array.isArray(pts) || pts.length < 2) return { legs, details, totalMeters: 0, totalSeconds: 0, hasOutdoorSnapped: false, hasOutdoor: false };
    const pack = getActiveIndoorPack();
    let totalMeters = 0, totalSeconds = 0, hasOutdoorSnapped = false, hasOutdoor = false;

    const pushWalkLeg = (m, sec, isOut, floor, lat, lon, label, isSnapped) => {
      const last = legs.length ? legs[legs.length - 1] : null;
      if (last && last.kind === "walk" && last.isOutdoor === isOut && last.floor === floor){
        last.meters += m;
        last.seconds += sec;
        if (isSnapped) last.snapped = true;
        if (label) last.sub = label;
      } else {
        legs.push({ kind: "walk", isOutdoor: isOut, snapped: Boolean(isSnapped), floor, lat, lon, meters: m, seconds: sec, title: isOut ? "Outdoor walk" : "Walk", sub: label || "" });
      }
    };

    details.push({
      text: "Start at " + (pts[0].note || pts[0].spot || pts[0].code) + (pts[0].floor ? (" (Floor " + shortFloorTag(pts[0].floor) + ")") : ""),
      floor: pts[0].floor || "U0", lat: pts[0].lat, lon: pts[0].lon
    });

    const segOutdoor = typeof findOutdoorSegments === "function"
      ? findOutdoorSegments(pts, pack)
      : pts.slice(0, -1).map((x, idx) => isOutdoorSegment(x, pts[idx + 1], pack));
    let accOutdoorSurveyedM = 0;

    for (let i = 0; i < pts.length - 1; i++){
      const a = pts[i], b = pts[i + 1];
      const fa = String(a.floor || "U0").toUpperCase();
      const fb = String(b.floor || "U0").toUpperCase();
      const d = CP.haversineMeters(a.lat, a.lon, b.lat, b.lon);
      if (fa !== fb && d < 42){
        const isDirectPersonalWalkThenFloor = Boolean(
          pack && (pack.sector === "personal_arrival" || isLandmarkOnlyPack(pack)) &&
          i === 0 && pts.length === 2 && d >= 8 &&
          !/\b(stairs?|stairwell|stairway|staircase|lift|elevator|escalator)\b/i.test((a.spot || "") + " " + (a.note || ""))
        );
        if (isDirectPersonalWalkThenFloor){
          const walkM = Math.round(d);
          const walkSec = Math.max(8, Math.round(walkM / 1.25));
          totalMeters += walkM;
          totalSeconds += walkSec;
          pushWalkLeg(walkM, walkSec, false, fa, b.lat, b.lon, b.note || b.spot || "Target", false);
          details.push({
            text: "Walk " + fmtDist(walkM) + " toward " + (b.note || b.spot || "Target"),
            floor: fa, lat: b.lat, lon: b.lon
          });
        }
        const vTxt = (a.spot || "") + " " + (a.note || "") + " " + (b.spot || "") + " " + (b.note || "");
        const isLiftLeg = a.edgeType === "lift" || b.edgeType === "lift" || a.edgeType === "passenger_lift" || b.edgeType === "passenger_lift" || a.edgeType === "platform_lift" || b.edgeType === "platform_lift" || a.edgeType === "elevator" || b.edgeType === "elevator" || a.category === "lift" || b.category === "lift" || /\b(LIFT|ELEVATOR)\b/i.test(vTxt);
        const isEsc = !isLiftLeg && (a.edgeType === "escalator" || b.edgeType === "escalator" || a.category === "escalator" || b.category === "escalator" || /ESCALATORS?|\bESC\b/i.test(vTxt));
        const isStair = !isLiftLeg && !isEsc;
        const flSpan = Math.abs(parseFloorNumeric(fb) - parseFloorNumeric(fa));
        const vertSec = isStair ? Math.max(15, flSpan * 18) : (isEsc ? Math.max(16, 10 + flSpan * 8) : Math.max(18, 12 + flSpan * 7));
        totalSeconds += vertSec;
        const safeStairLeg = (raw) => (raw && /\b(stairs?|stairwell|stairway|staircase|steps?)\b/i.test(raw) && !/\b(lift|elevator|escalator)\b/i.test(raw)) ? raw : "";
        const _rawCn = isEsc ? (cleanLandmarkName(a, "Escalator") || "Escalator") : (isStair ? (safeStairLeg(cleanLandmarkName(a, "")) || safeStairLeg(cleanLandmarkName(b, "")) || "Stairs") : (cleanLandmarkName(a, "Lift") || "Lift"));
        const connName = _rawCn.replace(/\s*\(?\bto\s+(?:level|floor)\s*(?:-?\d+|b\d+|g|ground)\b\)?/gi, "").replace(/\s{2,}/g, " ").trim() || _rawCn;
        legs.push({
          kind: isEsc ? "escalator" : (isStair ? "stairs" : "lift"),
          floor: fb, lat: b.lat, lon: b.lon,
          title: "Take " + connName,
          sub: "Floor " + shortFloorTag(fa) + " → Floor " + shortFloorTag(fb),
          seconds: vertSec
        });
        details.push({
          text: "Take " + connName + " from Floor " + shortFloorTag(fa) + " to Floor " + shortFloorTag(fb),
          floor: fb, lat: b.lat, lon: b.lon
        });
        continue;
      }

      const outdoor = Boolean(segOutdoor[i]);
      const foot = outdoor ? state.outdoorFootSegs[footSegKey(a, b)] : null;
      const segM = (foot && foot.ok && isFinite(foot.meters)) ? foot.meters : Math.round(d);
      const segSec = (foot && foot.ok && isFinite(foot.seconds)) ? foot.seconds : Math.max(8, Math.round(segM / 1.25));
      totalMeters += segM;
      totalSeconds += segSec;

      if (outdoor){
        hasOutdoor = true;
        if (foot && foot.ok) hasOutdoorSnapped = true;
        const isRunStart = i > 0 && !segOutdoor[i - 1];
        const isRunEnd = i + 1 < pts.length - 1 && !segOutdoor[i + 1];
        const wExit = (isRunStart && pack) ? (resolveEffectiveWingForPoint(a, pack) || resolveEffectiveWingForPoint(pts[i - 1], pack)) : "";
        const wEnter = (isRunEnd && pack) ? (resolveEffectiveWingForPoint(b, pack) || resolveEffectiveWingForPoint(pts[i + 2], pack)) : "";
        if (wExit){
          legs.push({ kind: "door", doorType: "exit", floor: fa, lat: a.lat, lon: a.lon, title: "Exit building", sub: a.note || a.spot || wExit });
          details.push({ text: "Exit building via " + (a.note || a.spot || wExit), floor: fa, lat: a.lat, lon: a.lon });
        }
        pushWalkLeg(segM, segSec, true, "U0", b.lat, b.lon, (foot && foot.ok) ? "Via OpenStreetMap footpaths" : "Outdoor walk", Boolean(foot && foot.ok));
        if (foot && foot.ok && Array.isArray(foot.steps) && foot.steps.length){
          accOutdoorSurveyedM = 0;
          foot.steps.forEach(st => {
            const stTxt = st && (st.instruction || st.text);
            if (stTxt) details.push({ text: localizeDistText(stTxt), floor: "U0", lat: st.lat || b.lat, lon: st.lon || b.lon });
          });
        } else {
          accOutdoorSurveyedM += segM;
          const bIsGenericWalkNode = Boolean(
            i + 1 < pts.length - 1 && segOutdoor[i + 1] && (
              b.category === "corridor" || b.role === "waypoint" ||
              /^C\d+$|^CORR/i.test(String(b.spot || "")) ||
              /\b(?:campus\s*walkway|hospital\s*walkway|road\s*pavement|white\s*pedestrian\s*path|pedestrian\s*path|campus\s*footpath|footpath|walkway|corridor|junction)\b/i.test(String(b.note || ""))
            )
          );
          if (!bIsGenericWalkNode){
            details.push({ text: "Walk " + fmtDist(accOutdoorSurveyedM) + " outdoors toward " + (b.note || b.spot || "Entrance"), floor: "U0", lat: b.lat, lon: b.lon });
            accOutdoorSurveyedM = 0;
          }
        }
        if (wEnter){
          legs.push({ kind: "door", doorType: "enter", floor: fb, lat: b.lat, lon: b.lon, title: "Enter building", sub: b.note || b.spot || wEnter });
          details.push({ text: "Enter building at " + (b.note || b.spot || wEnter), floor: fb, lat: b.lat, lon: b.lon });
        }
      } else if (isSkybridgeStop(b)){
        legs.push({ kind: "sky", floor: fb, lat: b.lat, lon: b.lon, title: "Cross " + (b.note || "Skybridge"), sub: "Floor " + shortFloorTag(fb) + " · " + fmtDist(segM), meters: segM, seconds: segSec });
        details.push({ text: "Cross " + (b.note || "Skybridge") + " (" + fmtDist(segM) + ", Floor " + shortFloorTag(fb) + ")", floor: fb, lat: b.lat, lon: b.lon });
      } else if (segM >= 1){
        const isLast = i + 1 === pts.length - 1;
        pushWalkLeg(segM, segSec, false, fb, b.lat, b.lon, isLast ? (b.note || b.spot || "") : ("Floor " + shortFloorTag(fb)), false);
        if (!/^CORR/i.test(b.spot || "") || isLast){
          details.push({
            text: (isLast ? "Arrive at " : "Continue via ") + (b.note || b.spot || b.code) + " (" + fmtDist(segM) + " · Floor " + shortFloorTag(fb) + ")",
            floor: fb, lat: b.lat, lon: b.lon
          });
        }
      }
    }
    return { legs, details, totalMeters: Math.round(totalMeters), totalSeconds: Math.round(totalSeconds), hasOutdoorSnapped, hasOutdoor };
  }

  function syncDirClearBtns(){
    const fi = $("dp-from-in"), ti = $("dp-to-in");
    if ($("dp-from-clr")) $("dp-from-clr").classList.toggle("show", Boolean(fi && (fi.value.trim() || fi._heldName)));
    if ($("dp-to-clr")) $("dp-to-clr").classList.toggle("show", Boolean(ti && (ti.value.trim() || ti._heldName)));
    if ($("dp-from-row")) $("dp-from-row").classList.toggle("is-active", Boolean(state.dirPickOpen && state.dirFocusField === "from"));
    if ($("dp-to-row")) $("dp-to-row").classList.toggle("is-active", Boolean(state.dirPickOpen && state.dirFocusField === "to"));
  }

  function syncDirTopCollapseUi(){
    const miniTxt = $("dp-top-mini-txt");
    if (miniTxt){
      const fromLbl = state.lastScan ? cleanLandmarkName(state.lastScan, "Start") : (($("dp-from-in") && $("dp-from-in").value.trim()) || "Choose start");
      const toLbl = state.savedTarget ? cleanLandmarkName(state.savedTarget, "Destination") : (($("dp-to-in") && $("dp-to-in").value.trim()) || "Tap map for destination");
      miniTxt.textContent = fromLbl + " → " + toLbl;
    }
    const btn = $("dp-top-collapse");
    const txt = $("dp-top-collapse-txt");
    if (btn){
      const picking = Boolean(state.dirPickOpen);
      btn.setAttribute("aria-label", picking ? "Hide place list to show map" : "Collapse directions header to show map");
      btn.title = picking ? "Hide place list" : "Collapse to show map";
      if (txt) txt.textContent = picking ? "Hide list" : "Collapse";
    }
  }
  function setDirTopCollapsed(collapsed){
    const next = Boolean(collapsed && window.innerWidth < 920 && state.activePanel === "directions" && !state.dirPickOpen);
    state.dirTopCollapsed = next;
    document.body.classList.toggle("has-dir-top-collapsed", next);
    syncDirTopCollapseUi();
    if (typeof syncFloorRailArrows === "function") requestAnimationFrame(syncFloorRailArrows);
  }

  function closeDirPicker(opts){
    cancelPendingDirInputWork();
    state.dirPickOpen = false;
    state.dirAcIdx = -1;
    document.body.classList.remove("has-dir-picking");
    if ($("dp-ac")){
      $("dp-ac").classList.remove("show");
      $("dp-ac").style.maxHeight = "";
    }
    if ($("dp-body")) $("dp-body").classList.remove("is-picking");
    if ($("dp-from-in")) $("dp-from-in").setAttribute("aria-expanded", "false");
    if ($("dp-to-in")) $("dp-to-in").setAttribute("aria-expanded", "false");
    [$("dp-from-in"), $("dp-to-in")].forEach(el => { if (el) el.removeAttribute("aria-activedescendant"); });
    if (opts && opts.blur){
      if (document.activeElement === $("dp-from-in") || document.activeElement === $("dp-to-in")){
        document.activeElement.blur();
      }
    }
    syncDirClearBtns();
    syncDirTopCollapseUi();
    if (typeof syncFloorRailArrows === "function") requestAnimationFrame(syncFloorRailArrows);
  }

  function openDirPicker(field, q){
    if (state.dirTopCollapsed) setDirTopCollapsed(false);
    state.dirFocusField = field;
    state.dirPickOpen = true;
    state.dirAcIdx = -1;
    document.body.classList.add("has-dir-picking");
    document.body.classList.remove("has-dir-locbar");
    if ($("dp-locate-bar")) $("dp-locate-bar").classList.remove("show");
    if ($("dp-body")) $("dp-body").classList.add("is-picking");
    if ($("dp-from-in")) $("dp-from-in").setAttribute("aria-expanded", field === "from" ? "true" : "false");
    if ($("dp-to-in")) $("dp-to-in").setAttribute("aria-expanded", field === "to" ? "true" : "false");
    renderDirAutocomplete(field, q);
    syncDirClearBtns();
    syncDirTopCollapseUi();
    requestAnimationFrame(syncDirAcMaxHeight);
  }

  function clearDirectionsEndpoint(field, opts){
    const o = opts || {};
    cancelPendingDirInputWork();
    state.viaPoint = null;
    state.currentNav = null;
    state.outdoorFootSegs = {};
    state.avoidConnectors = [];
    state.avoidConnectorLabels = [];
    state.dirSelStepIdx = -1;
    const clrInp = field === "from" ? $("dp-from-in") : $("dp-to-in");
    if (clrInp && clrInp._heldName){
      clrInp._heldName = "";
      const phKey = clrInp.getAttribute("data-i18n-ph");
      clrInp.placeholder = (phKey && tr(phKey) !== phKey) ? tr(phKey) : (clrInp.dataset.phBase || "");
    }
    if (field === "from"){
      state.lastScan = null;
      if (state.savedTarget){
        // Strip baked routeStops so the cleared From endpoint NEVER resurrects from old routeStops
        state.savedTarget = {
          code: state.savedTarget.code,
          urlCode: state.savedTarget.urlCode || state.savedTarget.code,
          lat: state.savedTarget.lat,
          lon: state.savedTarget.lon,
          floor: state.savedTarget.floor || "",
          spot: state.savedTarget.spot || "",
          note: state.savedTarget.note || "",
          summary: state.savedTarget.summary || "",
          anchorName: state.savedTarget.anchorName || ""
        };
      }
      if ($("dp-from-in")) $("dp-from-in").value = "";
    } else {
      state.savedTarget = null;
      state.dirTargetRev = nextSearchDirRevSeq();
      if ($("dp-to-in")) $("dp-to-in").value = "";
    }
    syncDirClearBtns();
    if (o.openPicker !== false){
      const inp = field === "from" ? $("dp-from-in") : $("dp-to-in");
      if (inp && document.activeElement !== inp) inp.focus();
      openDirPicker(field, "");
    }
    const flushHeavyClear = () => {
      if (field === "from"){
        persistLastScan();
        if (state.savedTarget) persistTarget();
      } else {
        persistTarget();
      }
      updateMapOverlays(false);
      if (state.layer === "radar") drawRadar();
      renderTargetBar();
      if (!state.dirPickOpen) renderDirectionsPanel();
    };
    if (o.deferHeavy){
      // Defer localStorage + MapLibre WebGL overlay rebuild while the user is actively typing/backspacing on mobile
      dirDeferredClearTimer = setTimeout(() => {
        dirDeferredClearTimer = null;
        flushHeavyClear();
      }, 140);
    } else {
      flushHeavyClear();
    }
  }

  function renderDirectionsPanel(){
    const panel = $("dir-panel");
    const isDocked = Boolean(state.activePanel !== "directions" && typeof shouldDockDirectionsPanel === "function" && shouldDockDirectionsPanel());
    if (!panel || (state.activePanel !== "directions" && !isDocked)) return;
    const ch = getActiveRouteChain();
    const tripOriginPt = (ch && ch.stops && ch.stops.length >= 2) ? ch.stops[0] : null;
    const RS_DIR = window.IndoorStepRouteSession;
    const fromPt = (RS_DIR && typeof RS_DIR.resolveDisplayOrigin === "function")
      ? RS_DIR.resolveDisplayOrigin(tripOriginPt, state.lastScan, { maxGpsDriftM: 2500 })
      : (state.lastScan || tripOriginPt);
    const toPt = state.savedTarget || null;
    if ($("dp-dock-txt") && toPt){
      const dTo = cleanLandmarkName(toPt, toPt.code || "Destination");
      const dFrom = fromPt ? cleanLandmarkName(fromPt, "") : "";
      $("dp-dock-txt").textContent = dFrom ? (dFrom + " → " + dTo) : ("Directions to " + dTo);
    }
    syncDirectionsHeaderBackLabel();

    if ($("dp-from-in") && document.activeElement !== $("dp-from-in")){
      $("dp-from-in").value = fromPt ? itemDisplayName(fromPt) : "";
    }
    if ($("dp-to-in") && document.activeElement !== $("dp-to-in")){
      $("dp-to-in").value = toPt ? itemDisplayName(toPt) : "";
    }
    syncDirClearBtns();
    if ($("dp-stepfree")) $("dp-stepfree").checked = Boolean(state.stepFree);
    syncDirModeTabs(false);
    // Compact inline detour chip (hidden unless populated by Pay Station car-return shortcut or shared ?vias= link)
    const stopsBarEl = $("dp-stops-bar");
    if (stopsBarEl){
      const vList = Array.isArray(state.dirViaStops) ? state.dirViaStops : [];
      if (vList.length){
        const chipsHtml = vList.map((st, idx) =>
          '<span class="dp-stop-chip"><span class="sc-t">Via ' + escapeHtml(cleanLandmarkName(st, "Stop")) + '</span><button type="button" class="sc-x" data-rm-via="' + idx + '" aria-label="Remove stop">&times;</button></span>'
        ).join("");
        stopsBarEl.innerHTML = chipsHtml;
        stopsBarEl.classList.add("show");
      } else {
        stopsBarEl.innerHTML = "";
        stopsBarEl.classList.remove("show");
      }
    }

    // Compact inline "Where am I?" bar when From was auto-assumed, from car park earlier, or empty inside an indoor venue
    syncDirTopCollapseUi();
    const dpLocBar = $("dp-locate-bar");
    if (dpLocBar){
      const activePkLoc = getActiveScopedPack();
      const isFromSavedCar = Boolean(fromPt && (
        fromPt._fromCarPark ||
        fromPt.visitedVia === "car_park" ||
        (state.returnAnchor && state.returnAnchor.code && (
          fromPt.code === state.returnAnchor.code ||
          fromPt.origCode === state.returnAnchor.code ||
          (state.returnAnchor.bayNote && String(fromPt.note || "").includes(state.returnAnchor.bayNote)) ||
          /^car\s*·|^my\s+parked\s+car/i.test(String(fromPt.note || ""))
        ))
      ));
      const isToSavedCar = Boolean(toPt && state.returnAnchor && (
        toPt._isSavedCarDest ||
        toPt.code === state.returnAnchor.code ||
        (toPt.origCode && toPt.origCode === state.returnAnchor.code) ||
        (state.returnAnchor.bayNote && String(toPt.note || "").includes(state.returnAnchor.bayNote))
      ));
      const fromCarNotReanchored = Boolean(isFromSavedCar && !isToSavedCar);
      const showLocBar = !isDocked && !state.dirPickOpen && Boolean(state.dirFromAssumed || fromCarNotReanchored || (!fromPt && activePkLoc));
      document.body.classList.toggle("has-dir-locbar", showLocBar);
      if (typeof syncFloorRailArrows === "function") requestAnimationFrame(syncFloorRailArrows);
      if (showLocBar){
        const unoffLoc = Boolean(activePkLoc && typeof isUnofficialVenueMode === "function" && isUnofficialVenueMode(activePkLoc));
        const icScanSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V4h3M20 7V4h-3M4 17v3h3M20 17v3h-3"/><line x1="7" y1="12" x2="17" y2="12"/></svg>';
        const icGpsSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
        const icPinSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';
        const scanBtnHtml = unoffLoc
          ? ('<button type="button" class="dp-loc-btn is-prim" data-dploc="photo">' + icScanSvg + '<span>Snap Sign</span></button>')
          : ('<button type="button" class="dp-loc-btn is-prim" data-dploc="qr">' + icScanSvg + '<span>Scan QR</span></button>');
        const isEmptyOrigin = Boolean(!fromPt && !state.dirFromAssumed && !fromCarNotReanchored);
        dpLocBar.classList.toggle("is-empty-from", isEmptyOrigin);
        const tLocD = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
        const leadTxt = fromCarNotReanchored
          ? 'From your parked car · Moved inside?'
          : (state.dirFromAssumed
            ? ('Start assumed (' + escapeHtml(cleanLandmarkName(fromPt, "Entrance")) + ')')
            : escapeHtml(tLocD("dp_where_start", "Where are you starting?")));
        dpLocBar.innerHTML =
          '<span class="dp-loc-lbl">' + leadTxt + '</span>' +
          '<span class="dp-loc-acts">' +
            (isEmptyOrigin ? ('<button type="button" class="dp-loc-btn is-prim" data-dploc="map">' + icPinSvg + '<span>' + escapeHtml(tLocD("dp_pick_on_map", "Pick on Map")) + '</span></button>') : '') +
            scanBtnHtml +
            '<button type="button" class="dp-loc-btn" data-dploc="gps">' + icGpsSvg + '<span>GPS</span></button>' +
            ((state.dirFromAssumed || fromCarNotReanchored) ? '<button type="button" class="dp-loc-btn" data-dploc="edit">Change</button>' : '') +
          '</span>';
        dpLocBar.classList.add("show");
      } else {
        dpLocBar.classList.remove("show", "is-empty-from");
        dpLocBar.innerHTML = "";
      }
    }

    // Directions active Location scope bar (shown while picking or before a route is set; hidden once route summary is showing)
    const activePack = getActiveScopedPack();
    syncDirScopeBar();

    const pts = buildRoutePointList();
    const optsEl = $("dp-route-opts"), sumEl = $("dp-summary"), legsEl = $("dp-floor-legs"), tlEl = $("dp-timeline"), footEl = $("dp-foot"), rSheet = $("dp-route-sheet");
    if (rSheet) rSheet.classList.toggle("has-route", pts.length >= 2);
    if (pts.length < 2){
      if (optsEl){ optsEl.innerHTML = ""; optsEl.hidden = true; }
      if (sumEl) sumEl.classList.remove("show");
      if (legsEl){ legsEl.innerHTML = ""; legsEl.classList.remove("show"); legsEl._legs = []; }
      if (tlEl){
        const tOrigD = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
        if (!fromPt){
          tlEl.innerHTML =
            '<div class="dp-origin-prompt" id="dp-origin-prompt">' +
              '<div class="dp-origin-head"><span class="dp-origin-dot" aria-hidden="true"></span><span>' + escapeHtml(tOrigD("dp_tap_where_standing", "Tap where you're standing on the map")) + '</span></div>' +
              '<div class="dp-origin-sub">' + escapeHtml(tOrigD("dp_tap_where_sub", "Or search a nearby shop or landmark in From above.")) + '</div>' +
              '<button type="button" class="dp-origin-pick-btn" data-dp-pick-origin-map="1">&#x1F4CD; ' + escapeHtml(tOrigD("dp_pick_on_map", "Pick on Map")) + '</button>' +
            '</div>';
        } else {
          tlEl.innerHTML = '<div style="font-size:12.4px;color:var(--muted);padding:10px 6px;text-align:center">Choose a <strong style="font-weight:500;color:var(--navy)">destination (To)</strong> above, or tap any room on the map.</div>';
        }
        tlEl.classList.add("show");
      }
      if (footEl) footEl.style.display = "none";
      refreshIndoorThemePaint();
      return;
    }

    // > 5 km Long-Distance Sanity Guard (delegated to modular web/search-scope.js):
    // up to 5 km walks cleanly via OSM footpaths + indoor transition; > 5 km hands off to Drive / Transit!
    const startP = pts[0], endP = pts[pts.length - 1];
    const farHandoff = (window.IndoorStepSearchScope && window.IndoorStepSearchScope.buildLongDistanceHandoff)
      ? window.IndoorStepSearchScope.buildLongDistanceHandoff(startP, endP, cleanLandmarkName(startP, "Origin"), cleanLandmarkName(endP, "Destination"), { units: useImperialUnits() ? "imperial" : "metric" })
      : null;
    if (farHandoff){
      if (sumEl) sumEl.classList.add("show");
      if (optsEl){ optsEl.innerHTML = ""; optsEl.classList.remove("show"); }
      if (legsEl){ legsEl.innerHTML = ""; legsEl.classList.remove("show"); legsEl._legs = []; }
      if ($("dp-sum-title")) $("dp-sum-title").innerHTML = '&#x1F697; Long Distance &middot; Drive / Transit';
      if ($("dp-eta")) $("dp-eta").textContent = "📍 " + farHandoff.kmStr + " apart";
      if (tlEl){
        tlEl.innerHTML = farHandoff.html;
        tlEl.classList.add("show");
      }
      if (footEl) footEl.style.display = "none";
      refreshIndoorThemePaint();
      syncIndoorMapView();
      return;
    }

    const rawSteps = buildGoogleMapsNavSteps(pts, toPt);
    const CURB_UX = window.IndoorStepCurbside;
    const decodedAllForLm = (CURB_UX && activePack && Array.isArray(activePack.spots))
      ? activePack.spots.map(s => {
          if (!s) return null;
          if (isFinite(s.lat) && isFinite(s.lon)) return Object.assign({}, s, { floor: s.floor || "" });
          try {
            const d = CP.decode(s.code);
            return Object.assign({}, s, { lat: d.lat, lon: d.lon, floor: s.floor || d.floor || "" });
          } catch (e) { return null; }
        }).filter(Boolean)
      : [];
    const dirFloorRoomsMap = {};
    if (activePack && Array.isArray(activePack.indoorFloors)){
      activePack.indoorFloors.forEach(f => { if (f && f.floor && Array.isArray(f.rooms)) dirFloorRoomsMap[String(f.floor).toUpperCase()] = f.rooms; });
    }
    const steps = (CURB_UX && decodedAllForLm.length)
      ? CURB_UX.enrichRouteStepsWithLandmarks(
          rawSteps.map(s => Object.assign({}, s, {
            lat: (s.toPt && s.toPt.lat) || (s.fromPt && s.fromPt.lat),
            lon: (s.toPt && s.toPt.lon) || (s.fromPt && s.fromPt.lon),
            floor: s.destFloor || s.floor || "U0"
          })),
          decodedAllForLm,
          [cleanLandmarkName(startP, ""), cleanLandmarkName(endP, "")],
          { pack: activePack, stops: pts, floorRoomsByFloor: dirFloorRoomsMap }
        ).map((st, idx) => Object.assign({}, st, { floor: rawSteps[idx] ? rawSteps[idx].floor : st.floor }))
      : rawSteps;
    const totalMeters = steps.reduce((acc, st) => acc + (st.meters || 0), 0);
    const totalSeconds = steps.reduce((acc, st) => acc + (st.seconds || 0), 0);
    const mins = Math.max(1, Math.round(totalSeconds / 60));
    const startFlPill = pts[0] && pts[0].floor ? shortFloorPill(pts[0].floor) : "";
    const endFlPill = pts[pts.length - 1] && pts[pts.length - 1].floor ? shortFloorPill(pts[pts.length - 1].floor) : "";
    // Full floor-hop chain badge (e.g., Outdoors → Fl G or Fl 2 → Fl G → Outdoors → Fl 2) so transitions are immediately transparent!
    const flChain = [];
    const pushFlChain = (lbl) => { if (lbl && flChain[flChain.length - 1] !== lbl) flChain.push(lbl); };
    const firstStepIsOut = Boolean(steps[0] && (steps[0].isOutdoor || steps[0].kind === "outdoor"));
    const lastStepIsOut = Boolean(steps.length && (steps[steps.length - 1].isOutdoor || steps[steps.length - 1].kind === "outdoor"));
    const hasAnyNonGroundFl = pts.some(p => p && p.floor && String(p.floor).toUpperCase() !== "U0");
    if (steps.length){
      for (let si = 0; si < steps.length; si++){
        const st = steps[si];
        if (!st) continue;
        if (st.isOutdoor || st.kind === "outdoor"){
          pushFlChain("Outdoors");
        } else {
          const sf = st.floor ? String(st.floor).toUpperCase() : (hasAnyNonGroundFl ? "U0" : "");
          const df = st.destFloor ? String(st.destFloor).toUpperCase() : "";
          const skipRedundantGnd = Boolean(flChain[flChain.length - 1] === "Outdoors" && sf === "U0" && df && df !== "U0");
          if (sf && !skipRedundantGnd) pushFlChain(shortFloorPill(sf));
          if (df) pushFlChain(shortFloorPill(df));
        }
      }
    } else {
      if (firstStepIsOut) pushFlChain("Outdoors");
      for (let i = 0; i < pts.length; i++){
        const rawFl = pts[i] && pts[i].floor ? String(pts[i].floor).toUpperCase() : "";
        const effFl = rawFl || ((hasAnyNonGroundFl && !(i === 0 && firstStepIsOut)) ? "U0" : "");
        if (effFl) pushFlChain(shortFloorPill(effFl));
      }
      if (lastStepIsOut) pushFlChain("Outdoors");
    }
    // Keep floor-hop badge compact (max 3 tokens) so multi-concourse indoor/outdoor bounces never overflow mobile summary bars!
    let compactChain = flChain.slice();
    if (compactChain.length > 3){
      const firstLbl = compactChain[0];
      const lastLbl = compactChain[compactChain.length - 1];
      const hasMidOut = compactChain.slice(1, -1).includes("Outdoors");
      const distinctIndoor = compactChain.filter(x => x !== "Outdoors");
      if (distinctIndoor.length >= 2){
        const iFirst = distinctIndoor[0], iLast = distinctIndoor[distinctIndoor.length - 1];
        if (iFirst !== iLast){
          compactChain = hasMidOut ? [iFirst, "Outdoors", iLast] : [iFirst, iLast];
        } else {
          compactChain = hasMidOut ? [iFirst, "Outdoors", iLast] : [iFirst];
        }
      } else {
        compactChain = (firstLbl !== lastLbl) ? [firstLbl, lastLbl] : [firstLbl];
      }
    }
    compactChain = compactChain.map(x => (x === "Outdoors" && typeof tr === "function" && tr("leg_outdoors") !== "leg_outdoors") ? tr("leg_outdoors") : x);
    const flSpanBadge = compactChain.length > 1
      ? ('<span class="dp-sum-fl"><bdi dir="ltr">' + escapeHtml(compactChain.join(" → ")) + "</bdi></span>")
      : (compactChain[0] ? ('<span class="dp-sum-fl"><bdi dir="ltr">' + escapeHtml(compactChain[0]) + "</bdi></span>") : (endFlPill ? ('<span class="dp-sum-fl"><bdi dir="ltr">' + escapeHtml(endFlPill) + "</bdi></span>") : ""));

    const srDir = toPt && toPt.smartRoute;
    const closedEndpointWarn = Boolean(srDir && (srDir.targetClosed || srDir.originClosed));
    const isAdvisoryApproxWarn = Boolean(srDir && srDir.warning && /^Approximate indoor path/i.test(String(srDir.warning).trim()));
    const hasNonSfRouteStep = Boolean(state.stepFree && steps.some(st => st && (st.kind === "stairs" || st.kind === "escalator" || st.unverifiedConnector)));
    const sfUnavailable = Boolean(state.stepFree && (
      hasNonSfRouteStep ||
      (srDir && (
        srDir.accessibilityStatus === "unavailable"
      ))
    ));
    // Nobody has confirmed that the whole route is free of steps. That is different from a route with no step-free path.
    const sfUnconfirmed = Boolean(state.stepFree && !sfUnavailable && !(srDir && (srDir.accessibilityStatus === "verified_step_free" || srDir.accessibilityStatus === "step_free")));
    // Check if any outdoor foot segment on this Step-Free route fell back to standard walking (OSRM without wheelchair profile)
    let outdoorSfFallbackWarn = "";
    // The walking service could not be reached, so this part is drawn as a straight line
    let outdoorApprox = false;
    if (Array.isArray(pts) && pts.length >= 2 && state.outdoorFootSegs){
      const approxPk = getActiveIndoorPack();
      outdoorApprox = pts.slice(0, -1).some((a, i) => {
        const ft = state.outdoorFootSegs[footSegKey(a, pts[i + 1])];
        return Boolean(ft && ft.offlineFallback && CP.haversineMeters(a.lat, a.lon, pts[i + 1].lat, pts[i + 1].lon) >= 25 && isOutdoorSegment(a, pts[i + 1], approxPk));
      });
    }
    if (state.stepFree && pts.length >= 2){
      for (let i = 0; i < pts.length - 1; i++){
        if (!isOutdoorSegment(pts[i], pts[i + 1], activePack)) continue;
        const ft = state.outdoorFootSegs[footSegKey(pts[i], pts[i + 1])];
        if (ft && ft.stepFreeFallback){
          outdoorSfFallbackWarn = ft.stepFreeWarning || "Outdoor wheelchair routing unavailable; showing standard walking path. Check for steps or curbs.";
          break;
        }
      }
    }
    if (sumEl) sumEl.classList.add("show");
    // Only a confirmed option may carry a "Step-Free" label
    const sfOptOk = (opt) => Boolean(opt && (opt.accessibilityStatus === "verified_step_free" || opt.accessibilityStatus === "step_free"));
    const sfBrokenDirect = Boolean(sfUnavailable && srDir && srDir.tier >= 3);
    // Google-Maps-style multi-route selector (max 3 practical options; hidden completely if <= 1 practical option)
    const dirRouteOpts = (!sfBrokenDirect && srDir && Array.isArray(srDir.routeOptions) && srDir.routeOptions.length >= 2)
      ? srDir.routeOptions.slice(0, 3)
      : [];
    const hasMultiOpts = dirRouteOpts.length >= 2;
    if (optsEl){
      if (hasMultiOpts){
        const selIdx = Math.max(0, Math.min(dirRouteOpts.length - 1, isFinite(srDir.selectedRouteIdx) ? srDir.selectedRouteIdx : 0));
        const modeCounts = Object.create(null);
        const optMetricsList = dirRouteOpts.map((o, oi) => {
          if (oi === selIdx && isFinite(totalMeters) && totalMeters > 0){
            return { meters: Math.round(totalMeters), mins: mins };
          }
          if (typeof getRouteOptionMetrics === "function") return getRouteOptionMetrics(o, toPt);
          const fm = Math.max(0, Math.round(Number(o && o.totalMeters) || 0));
          return { meters: fm, mins: Math.max(1, Number(o && o.etaMinutes) || Math.round(fm / 72)) };
        });
        let minOptMeters = Infinity, minOptMins = Infinity;
        for (let oi = 0; oi < dirRouteOpts.length; oi++){
          const mk = dirRouteOpts[oi].modeKind || "corridor";
          modeCounts[mk] = (modeCounts[mk] || 0) + 1;
          const om = optMetricsList[oi].meters || 0;
          const omin = optMetricsList[oi].mins || 1;
          if (om > 0 && om < minOptMeters) minOptMeters = om;
          if (omin > 0 && omin < minOptMins) minOptMins = omin;
        }
        const baseMeters = optMetricsList[0].meters || 0;
        const optHtml = dirRouteOpts.map((opt, oi) => {
          const isSel = oi === selIdx;
          const mk = opt.modeKind || "corridor";
          const icKind = (mk === "lift" || mk === "ramp" || mk === "escalator" || mk === "stairs")
            ? mk
            : (mk === "lift_stairs" ? "stairs" : (mk === "lift_escalator" ? "escalator" : "walk"));
          const icCls = (mk === "lift_stairs") ? "stairs" : (mk === "lift_escalator" ? "escalator" : mk);
          const dupMode = (modeCounts[mk] || 0) > 1;
          const rawTitle = (dupMode && opt.subtitle && !/^passenger lift$|^stairs$|^escalators$/i.test(opt.subtitle))
            ? opt.subtitle
            : (opt.title || (oi === 0 ? "Suggested" : "Alternate"));
          const dispTitle = trRoute(rawTitle);
          const actVenueName = (state.indoorPack && !state.indoorHidden && state.indoorPack.name) ? String(state.indoorPack.name).trim() : "";
          let cleanDispTitle = String(dispTitle || "").trim();
          if (actVenueName && cleanDispTitle.toLowerCase().startsWith(actVenueName.toLowerCase())){
            const strippedVen = cleanDispTitle.slice(actVenueName.length).replace(/^[\s·\-–—:]+/, "").trim();
            if (strippedVen.length >= 3) cleanDispTitle = strippedVen;
          }
          const compactChipTitle = cleanDispTitle
            .replace(/^(?:Backup|Main|Central|Primary|Via|Take)\s+/i, "")
            .replace(/^Passenger\s+/i, "")
            .replace(/^Lift\s*\+\s*Escalator$/i, "Lift+Esc")
            .replace(/^Lift\s*\+\s*Stairs$/i, "Lift+Stairs")
            .trim() || cleanDispTitle;
          const dispSub = (opt.subtitle && opt.subtitle.toLowerCase() !== rawTitle.toLowerCase())
            ? trRoute(opt.subtitle)
            : (mk === "lift" ? trRoute(state.stepFree && sfOptOk(opt) ? "Step-free lift access" : "Lift") : (mk === "ramp" ? trRoute(state.stepFree && sfOptOk(opt) ? "Step-Free Ramp" : "Ramp") : ""));
          const om = optMetricsList[oi].meters || 0;
          const oMin = optMetricsList[oi].mins || 1;
          const oDist = fmtDist(om);
          const diffM = oi === 0 ? 0 : Math.round(om - baseMeters);
          const diffHtml = (oi > 0 && Math.abs(diffM) >= 3)
            ? ('<span class="dp-ropt-delta' + (diffM < 0 ? " is-faster" : "") + '"><bdi dir="ltr">(' + (diffM > 0 ? "+" : "-") + escapeHtml(fmtDist(Math.abs(diffM))) + ')</bdi></span>')
            : "";
          let badgeHtml = "";
          if (sfOptOk(opt) && (mk === "lift" || mk === "ramp")){
            badgeHtml = '<span class="dp-ropt-badge is-sf">' + escapeHtml(trRoute("Step-Free")) + '</span>';
          } else if (om > 0 && om <= minOptMeters + 2){
            badgeHtml = '<span class="dp-ropt-badge">' + escapeHtml(trRoute(oMin <= minOptMins ? "Fastest" : "Shortest")) + '</span>';
          } else if (oi === 0){
            badgeHtml = '<span class="dp-ropt-badge">' + escapeHtml(trRoute("Best")) + '</span>';
          }
          return '<button type="button" class="dp-ropt' + (isSel ? " is-sel" : "") + '" role="radio" aria-checked="' + (isSel ? "true" : "false") + '" tabindex="' + (isSel ? "0" : "-1") + '" data-route-opt="' + oi + '" title="' + escapeHtml(dispTitle) + '">' +
            '<span class="dp-ropt-ic is-' + escapeHtml(icCls) + '" aria-hidden="true">' + uiIcon(icKind, 15) + '</span>' +
            '<span class="dp-ropt-mid">' +
              '<span class="dp-ropt-top"><span class="dp-ropt-title"><span class="dp-ropt-t-full">' + escapeHtml(dispTitle) + '</span><span class="dp-ropt-t-short">' + escapeHtml(compactChipTitle) + '</span></span><span class="dp-ropt-chip-meta"><bdi dir="ltr">&middot; ' + oMin + 'm</bdi></span>' + badgeHtml + '</span>' +
              (dispSub ? ('<span class="dp-ropt-sub">' + escapeHtml(dispSub) + '</span>') : "") +
            '</span>' +
            '<span class="dp-ropt-meta">' +
              '<span class="dp-ropt-eta"><bdi dir="ltr">' + oMin + ' min</bdi></span>' +
              '<span class="dp-ropt-dist"><bdi dir="ltr">' + escapeHtml(oDist) + '</bdi>' + diffHtml + '</span>' +
            '</span>' +
          '</button>';
        }).join("");
        optsEl.innerHTML = optHtml;
        optsEl.hidden = false;
      } else {
        optsEl.innerHTML = "";
        optsEl.hidden = true;
      }
    }
    if ($("dp-sum-title")){
      const tSafe = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
      const vertStep = (!sfBrokenDirect && !hasMultiOpts) ? steps.find(s => s && (s.kind === "lift" || s.kind === "escalator" || s.kind === "stairs" || s.kind === "ramp")) : null;
      const cleanViaConn = vertStep
        ? String(vertStep.connName || cleanLandmarkName(vertStep.fromPt || vertStep.toPt, vertStep.kind) || "")
            .replace(/\s*\((?:Lower|Upper|Ground|G|B\d|U\d|D\d|Fl\.?\s*[A-Z0-9]+|Level\s*[A-Z0-9]+)\)\s*$/i, "")
            .trim()
        : "";
      const viaBadge = (vertStep && cleanViaConn)
        ? ('<span class="dp-sum-fl ' + (vertStep.kind === "lift" || vertStep.kind === "ramp" ? "is-lift" : "is-vert") + '">' + uiIcon(vertStep.kind, 11) + ' <span>' + escapeHtml(trRoute("via " + cleanViaConn)) + "</span></span>")
        : "";
      let dirAltBtn = "";
      if (!sfBrokenDirect && !hasMultiOpts && srDir && Array.isArray(srDir.alternatives) && srDir.alternatives.length){
        const curLiftSet = new Set((srDir.usedLiftLabels || []).map(x => String(x || "").toLowerCase()));
        const bestAltIdx = srDir.alternatives.findIndex(a => {
          if (!a) return false;
          const lblTxt = String(a.tradeoffLabel || a.methodLabel || "");
          const isZeroDelta = /\(\+?0\s*m\)/i.test(lblTxt);
          const sameLift = a.usedLiftLabels && a.usedLiftLabels.length && a.usedLiftLabels.every(l => curLiftSet.has(String(l || "").toLowerCase()));
          return !(isZeroDelta && sameLift);
        });
        if (bestAltIdx >= 0){
          const rawAltLbl = String(srDir.alternatives[bestAltIdx].tradeoffLabel || srDir.alternatives[bestAltIdx].methodLabel || "").replace(/^(Backup Lift:\s*)+/i, "");
          const altLbl = (typeof localizeDistText === "function") ? localizeDistText(rawAltLbl) : rawAltLbl;
          dirAltBtn = '<button type="button" class="dp-sum-fl is-alt-btn" data-dp-alt="' + bestAltIdx + '" title="Switch to alternate route">&#x21C4; ' + escapeHtml(trRoute(altLbl)) + "</button>";
        }
      } else if (!sfBrokenDirect && state.avoidConnectors && state.avoidConnectors.length){
        dirAltBtn = '<button type="button" class="dp-sum-fl is-alt-btn" data-dp-reset-alt="1" title="Restore default route">&#x21BA; ' + escapeHtml(trRoute("Default")) + '</button>';
      }
      const stepWord = steps.length === 1 ? tSafe("dir_step_sg", "step") : tSafe("dir_step_pl", "steps");
      const modeWord = sfUnconfirmed ? tSafe("dir_sf_unconf", "Step-free unconfirmed") : state.stepFree ? tSafe("dir_step_free", "Step-free") : tSafe("dir_suggested", "Suggested");
      const routeLbl = sfBrokenDirect
        ? trRoute("No step-free lift route")
        : ((sfUnavailable ? trRoute("No step-free lift route") : modeWord) + " · " + steps.length + " " + stepWord);
      $("dp-sum-title").innerHTML = (sfUnavailable || sfUnconfirmed ? uiIcon("alert", 12) + " " : "") + escapeHtml(routeLbl) + flSpanBadge + viaBadge + dirAltBtn;
    }
    if ($("dp-eta")){
      const distTxt = fmtDist(totalMeters);
      const arrClock = fmtArrivalClock(totalSeconds || mins * 60);
      $("dp-eta").innerHTML = sfBrokenDirect
        ? '<span>' + escapeHtml(trRoute("No step-free lift route")) + '</span>'
        : (uiIcon("walk", 13) + ' <bdi dir="ltr">' + escapeHtml(distTxt) + " &middot; " + mins + " min &middot; " + arrClock + "</bdi>");
    }
    if ($("dp-toggle-steps")){
      const tSafeS = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
      $("dp-toggle-steps").dataset.stepCount = String(steps.length);
      $("dp-toggle-steps").innerHTML = state.dirStepsExpanded
        ? (uiIcon("map", 13) + "<span>" + escapeHtml(tSafeS("dir_map_btn", "Map")) + "</span>")
        : (uiIcon("menu", 13) + "<span>" + escapeHtml(tSafeS("dir_steps_btn", "Steps")) + " (" + steps.length + ")</span>");
    }
    syncDirModeTabs(sfUnavailable);

    const fmtDur = sec => {
      if (!sec || sec < 1) return "";
      const raw = (sec < 60)
        ? ("~" + Math.max(10, Math.round(sec / 5) * 5) + " s")
        : (Math.max(1, Math.round(sec / 60)) + " min");
      return "\u2066" + raw + "\u2069";
    };

    if (legsEl){
      // Build clickable per-floor / outdoor walking leg cards (e.g. Fl L · 97 m -> Fl U · 66 m)
      // Clicking any leg card switches to that floor and smoothly fits that leg's path into view!
      const tLeg = (k, fb) => (typeof tr === "function" && tr(k) !== k) ? tr(k) : fb;
      const floorLegs = [];
      let curLeg = null;
      const isVertKind = (k) => k === "lift" || k === "escalator" || k === "stairs" || k === "ramp";
      for (let si = 0; si < steps.length; si++){
        const st = steps[si];
        if (!st) continue;
        if (isVertKind(st.kind)){
          if (curLeg){
            curLeg.viaOut = st.unverifiedConnector ? tLeg("leg_via_access", "Access")
              : (st.kind === "lift" ? tLeg("leg_via_lift", "Lift")
                : (st.kind === "escalator" ? tLeg("leg_via_esc", "Esc")
                  : (st.kind === "ramp" ? tLeg("leg_via_ramp", "Ramp") : tLeg("leg_via_stairs", "Stairs"))));
          }
          curLeg = null;
          continue;
        }
        const isOutWalk = Boolean(st.isOutdoor || st.kind === "outdoor");
        const rawStFl = String(st.floor || st.destFloor || (st.fromPt && st.fromPt.floor) || (st.toPt && st.toPt.floor) || "").toUpperCase();
        const flNorm = isOutWalk ? "__OUTDOOR__" : (rawStFl || (hasAnyNonGroundFl ? "U0" : ""));
        if (!flNorm){ curLeg = null; continue; }
        const stepPts = [];
        if (st.fromPt && isFinite(st.fromPt.lat) && isFinite(st.fromPt.lon)) stepPts.push(st.fromPt);
        if (isFinite(st.startStopIdx) && isFinite(st.endStopIdx)){
          for (let pi = Math.max(0, st.startStopIdx); pi <= Math.min(pts.length - 1, st.endStopIdx); pi++){
            if (pts[pi] && isFinite(pts[pi].lat) && isFinite(pts[pi].lon)) stepPts.push(pts[pi]);
          }
        }
        if (st.toPt && isFinite(st.toPt.lat) && isFinite(st.toPt.lon)) stepPts.push(st.toPt);
        const fName = cleanLandmarkName(st.fromPt, tLeg("leg_start", "Start"));
        const tName = cleanLandmarkName(st.toPt, tLeg("leg_dest", "Dest"));
        if (!curLeg || curLeg.floorKey !== flNorm){
          curLeg = {
            floorKey: flNorm,
            floor: isOutWalk ? "" : flNorm,
            floorPill: isOutWalk ? tLeg("leg_outdoors", "Outdoors") : shortFloorPill(flNorm),
            meters: Math.round(st.meters || 0),
            seconds: Math.round(st.seconds || 0),
            fromName: fName,
            toName: tName,
            pts: stepPts,
            firstStepIdx: si,
            viaOut: ""
          };
          floorLegs.push(curLeg);
        } else {
          curLeg.meters += Math.round(st.meters || 0);
          curLeg.seconds += Math.round(st.seconds || 0);
          curLeg.toName = tName;
          curLeg.pts = curLeg.pts.concat(stepPts);
        }
      }
      legsEl._legs = floorLegs;
      legsEl.classList.toggle("is-many", floorLegs.length >= 4);
      if (floorLegs.length >= 2 && !(sfUnavailable && srDir && srDir.tier >= 3)){
        const curFlUp = String(state.indoorFloor || "").toUpperCase();
        let activeLegIdx = -1;
        if (isFinite(state.dirSelLegIdx) && state.dirSelLegIdx >= 0 && floorLegs[state.dirSelLegIdx] && (!curFlUp || !floorLegs[state.dirSelLegIdx].floor || floorLegs[state.dirSelLegIdx].floor === curFlUp)){
          activeLegIdx = state.dirSelLegIdx;
        } else if (floorLegs[0] && floorLegs[0].floorKey === "__OUTDOOR__"){
          activeLegIdx = 0;
        } else if (curFlUp){
          activeLegIdx = floorLegs.findIndex(lg => lg.floor === curFlUp);
        }
        if (activeLegIdx < 0) activeLegIdx = 0;
        const viewWord = tLeg("leg_view", "View");
        const legArr = document.documentElement.dir === "rtl" ? "←" : "→";
        legsEl.innerHTML = floorLegs.map((lg, li) => {
          const isAct = li === activeLegIdx;
          const dStr = fmtDist(lg.meters, { precision: 1 });
          const sepHtml = (li < floorLegs.length - 1)
            ? ('<span class="dp-leg-sep" aria-hidden="true">' + escapeHtml(lg.viaOut ? (legArr + " " + lg.viaOut + " " + legArr) : legArr) + '</span>')
            : "";
          return '<button type="button" class="dp-leg-card' + (isAct ? " active" : "") + '" role="tab" aria-selected="' + (isAct ? "true" : "false") + '" data-leg-idx="' + li + '" data-leg-fl="' + escapeHtml(lg.floor) + '" title="' + escapeHtml(viewWord + " " + lg.floorPill + ": " + lg.fromName + " → " + lg.toName) + '">' +
            '<span class="dp-leg-top"><span class="dp-leg-fl"><bdi dir="ltr">' + escapeHtml(lg.floorPill) + '</bdi></span><span class="dp-leg-dist"><bdi dir="ltr">' + escapeHtml(dStr) + '</bdi></span></span>' +
            '<span class="dp-leg-sub"><bdi>' + escapeHtml(lg.fromName) + '</bdi> &rarr; <bdi>' + escapeHtml(lg.toName) + '</bdi></span>' +
          '</button>' + sepHtml;
        }).join("");
        legsEl.classList.add("show");
      } else {
        legsEl.innerHTML = "";
        legsEl.classList.remove("show");
      }
    }

    const activeWarnMsgs = [];
    {
      if (srDir && srDir.warning && !(isAdvisoryApproxWarn && srDir.tier === 1 && !sfUnavailable && !closedEndpointWarn)){
        activeWarnMsgs.push(String(srDir.warning).replace(/^⚠\s*/, ""));
      } else if (sfUnavailable){
        activeWarnMsgs.push("No step-free passenger lift mapped for this floor change. Verify accessible lift on arrival.");
      } else if (sfUnconfirmed && !outdoorSfFallbackWarn){
        activeWarnMsgs.push((typeof tr === "function" && tr("dir_sf_unconf_msg") !== "dir_sf_unconf_msg") ? tr("dir_sf_unconf_msg") : "Step-free access is not confirmed for all of this route. Check signs or ask staff.");
      }
      if (outdoorSfFallbackWarn) activeWarnMsgs.push(outdoorSfFallbackWarn);
      if (outdoorApprox) activeWarnMsgs.push("Part of the outdoor path is approximate. Follow signs and pavements.");
      // On a phone the step list is closed at first, so the warnings are also shown under the summary
      const sumWarnEl = $("dp-sum-warn");
      if (sumWarnEl){
        const warnTxt = activeWarnMsgs.map(m => "⚠ " + trRoute(m)).join(" ");
        if (sumWarnEl.textContent !== warnTxt) sumWarnEl.textContent = warnTxt;
        sumWarnEl.hidden = !warnTxt;
      }
    }

    if (tlEl){
      const startPt = pts[0];
      const endPt = pts[pts.length - 1];
      const sfSwitchBtnHtml = sfUnavailable
        ? '<div style="margin-top:7px"><button type="button" class="dp-warn-switch-btn" data-dp-switch-fast="1">' + escapeHtml(trRoute("Show Fastest Route (Stairs / Escalators)")) + '</button></div>'
        : "";
      const warnBannerHtml = activeWarnMsgs.length
        ? ('<div class="dp-warn-banner">⚠ ' + activeWarnMsgs.map(m => escapeHtml(trRoute(m))).join("<br>⚠ ") + sfSwitchBtnHtml + '</div>')
        : "";
      // Smart "When to Book Your Cab" Realistic Exit ETA + Driver Share Banner when heading to a pickup bay, drop-off, or exit gate!
      let curbBannerHtml = "";
      if (CURB_UX && endPt){
        const endSpotMeta = decodedAllForLm.find(s =>
          (endPt.code && String(s.code || "").toUpperCase() === String(endPt.code).toUpperCase()) ||
          (endPt.note && String(s.label || "").trim().toLowerCase() === String(endPt.note).trim().toLowerCase())
        ) || null;
        const endMerged = Object.assign({}, endSpotMeta || {}, {
          label: (endSpotMeta && endSpotMeta.label) || cleanLandmarkName(endPt, "Exit"),
          category: (endSpotMeta && endSpotMeta.category) || endPt.category || "",
          lat: endPt.lat, lon: endPt.lon
        });
        const cInfo = CURB_UX.classifyCurbsideSpot(endMerged);
        const showTaxiBanner = Boolean(cInfo.isCurbside && (cInfo.isVerifiedCurbside || cInfo.isDropoffOnly || state.dirTaxiIntent));
        if (showTaxiBanner){
          const gndFlObj = activePack && Array.isArray(activePack.indoorFloors)
            ? (activePack.indoorFloors.find(f => String(f.floor || "").toUpperCase() === "U0") || activePack.indoorFloors[0])
            : null;
          const gndLbl = gndFlObj
            ? ((gndFlObj.label || prettyFloorName(gndFlObj.floor)) + " (" + shortFloorPill(gndFlObj.floor) + ")")
            : "Ground Floor (Fl G)";
          const exitEta = CURB_UX.computeRealisticExitEta({
            distanceM: totalMeters,
            steps: steps.map(s => ({ edgeType: s.kind })),
            startFloor: startPt && startPt.floor,
            endFloor: endPt && endPt.floor,
            isGateFallback: cInfo.isGateFallback,
            groundLabel: gndLbl,
            lat: endPt.lat,
            lon: endPt.lon
          });
          const endNear = CURB_UX.findNearbyLandmarksForPoint(endPt.lat, endPt.lon, endPt.floor || "U0", decodedAllForLm, [endMerged.label], 35);
          const endHint = endNear.length ? endNear.map(x => x.label).join(" / ") : cInfo.landmarkHint;
          const handoff = CURB_UX.buildDriverHandoff(endMerged, activePack ? activePack.name : "", { lat: endPt.lat, lon: endPt.lon, nearLandmark: endHint });
          const cls = cInfo.isDropoffOnly ? "dp-curb-eta is-drop" : (exitEta.bookNow ? "dp-curb-eta is-now" : "dp-curb-eta");
          const altPick = cInfo.isDropoffOnly ? decodedAllForLm.find(s => CURB_UX.classifyCurbsideSpot(s).isPickup) : null;
          curbBannerHtml =
            '<div class="' + cls + '">' +
              '<div style="font-weight:800;margin-bottom:4px">' +
                (cInfo.isDropoffOnly
                  ? ('&#x26A0; Drop-Off Only. Security may restrict cab pickups here.' + (altPick ? (' <button type="button" class="pc-curb-btn" style="margin-left:4px;padding:2px 7px" data-curb-switch="' + escapeHtml(altPick.code) + '">Switch to ' + escapeHtml(altPick.label) + '</button>') : ''))
                  : ('&#x1F695; ' + escapeHtml(exitEta.advice))) +
              '</div>' +
              '<div class="pc-curb-acts">' +
                '<a class="pc-curb-btn wa" href="' + escapeHtml(handoff.whatsappUrl) + '" target="_blank" rel="noopener">&#x1F4AC; WhatsApp Pin</a>' +
                '<button type="button" class="pc-curb-btn" data-curb-copy="' + escapeHtml(handoff.driverMessage) + '">&#x1F4CB; Copy for Driver</button>' +
                (Array.isArray(handoff.rideApps) && handoff.rideApps.length
                  ? handoff.rideApps.map(ra => '<a class="pc-curb-btn" href="' + escapeHtml(ra.url) + '" target="_blank" rel="noopener">' + escapeHtml(ra.icon) + ' ' + escapeHtml(ra.label) + '</a>').join("")
                  : (handoff.uberPickupUrl && cInfo.isVerifiedCurbside && cInfo.isPickup ? ('<a class="pc-curb-btn" href="' + escapeHtml(handoff.uberPickupUrl) + '" target="_blank" rel="noopener">&#x1F695; Uber</a>') : '')) +
              '</div>' +
            '</div>';
        }
      }
      // Kiosk "Send Route to My Phone" QR handoff card + Zone badge + Zero-PII route telemetry
      let kioskPhoneHtml = "";
      const destLabelClean = cleanLandmarkName(endPt, "");
      if (activePack && activePack.id && destLabelClean && typeof sendVenueTelemetry === "function"){
        sendVenueTelemetry(activePack.id, "route", { destination: destLabelClean });
        if (state.stepFree) sendVenueTelemetry(activePack.id, "step_free_route", { destination: destLabelClean });
        const actFsRt = getActiveFeaturedSpot(activePack);
        if (actFsRt && matchesFeaturedSpot(actFsRt, { code: toPt && toPt.code, name: destLabelClean }) && (Date.now() - getLastFeaturedRouteTs()) > 2500){
          setLastFeaturedRouteTs(Date.now());
          sendVenueTelemetry(activePack.id, "featured_route", { destination: destLabelClean });
        }
      }
      if (IS_KIOSK_MODE && fromPt && toPt){
        try {
          const kioskBase = (location.origin && location.origin !== "null" && /^https?:/i.test(location.origin)) ? (location.origin + "/app") : "https://indoorstep.org/app";
          const kPid = String((activePack && activePack.id) || "").toLowerCase();
          const kDemoMap = {
            "st-marys-paddington-indoor": "hospital",
            "oxford-science-campus-indoor": "campus",
            "bluewater-shopping-centre-kent": "mall",
            "hamad-airport-doha-indoor": "airport"
          };
          const kDemoKey = Object.keys(kDemoMap).find(k => kPid === k || kPid.startsWith(k + "-"));
          const kVenueParam = kDemoKey ? ("demo=" + kDemoMap[kDemoKey]) : ("packId=" + encodeURIComponent((activePack && activePack.id) || ""));
          const kViaCodes = (Array.isArray(state.dirViaStops) ? state.dirViaStops : []).map(v => v && (v.urlCode || v.code)).filter(Boolean).slice(0, 5);
          const shareUrl = kioskBase + "?" + kVenueParam +
            "&from=" + encodeURIComponent(fromPt.urlCode || fromPt.code || "") +
            "&to=" + encodeURIComponent(toPt.urlCode || toPt.code || "") +
            (kViaCodes.length ? ("&vias=" + encodeURIComponent(kViaCodes.join("|"))) : "") +
            "&dir=1" + (state.stepFree ? "&sf=1" : "");
          const qrObj = (window.IndoorStepBrand && typeof window.IndoorStepBrand.makeQR === "function")
            ? window.IndoorStepBrand.makeQR(shareUrl, { size: 96, logo: false })
            : { svg: QR && QR.makeSvg ? QR.makeSvg(shareUrl) : "" };
          if (qrObj && qrObj.svg){
            kioskPhoneHtml =
              '<div class="kiosk-phone-qr-card" id="kiosk-phone-qr">' +
                '<div class="kiosk-phone-qr-svg">' + qrObj.svg + '</div>' +
                '<div class="kiosk-phone-qr-txt"><strong>&#x1F4F1; Take this route on your phone</strong>Scan with any phone camera to carry 3D turn-by-turn directions with you. Zero app install.</div>' +
              '</div>';
            if (activePack && activePack.id && typeof sendVenueTelemetry === "function"){
              sendVenueTelemetry(activePack.id, "kiosk_handoff", { destination: destLabelClean });
            }
          }
        } catch (_) {}
      }
      const endSpotZone = activePack && Array.isArray(activePack.spots)
        ? activePack.spots.find(s => s && ((endPt.code && String(s.code || "").toUpperCase() === String(endPt.code).toUpperCase()) || (destLabelClean && String(s.label || "").toLowerCase() === destLabelClean.toLowerCase())))
        : null;
      const endOpenEval = (endSpotZone && endSpotZone.openingHours && VUX && typeof VUX.evaluateOpeningHours === "function")
        ? VUX.evaluateOpeningHours(endSpotZone.openingHours, new Date(), mins)
        : null;
      const openBadgeDir = endSpotZone && endSpotZone.openingHours ? renderOpenBadgeHtml(endSpotZone.openingHours, false, mins) : "";
      const hoursWarnHtml = (endOpenEval && (endOpenEval.closedBeforeArrival || endOpenEval.status === "closed" || endOpenEval.status === "closing_soon"))
        ? ('<div class="dp-hours-warn">&#x23F0; ' + escapeHtml(destLabelClean || "Destination") + ': ' + escapeHtml(endOpenEval.warnText || endOpenEval.label) + '</div>')
        : "";
      const endZoneColorSafe = (endSpotZone && endSpotZone.zoneColor && /^#[0-9a-fA-F]{6}$/.test(endSpotZone.zoneColor)) ? endSpotZone.zoneColor : "";
      const zoneLblTxt = (typeof tr === "function" && tr("lbl_zone") !== "lbl_zone") ? tr("lbl_zone") : "Zone:";
      const zoneBannerHtml = (endSpotZone && (endSpotZone.zone || openBadgeDir))
        ? ('<div style="margin:0 0 6px;font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
            (endSpotZone.zone ? ('<span><bdi>' + escapeHtml(zoneLblTxt) + '</bdi> <span class="venue-zone-badge" style="margin-left:0;' + (endZoneColorSafe ? ('background:' + escapeHtml(endZoneColorSafe) + ';color:#fff') : '') + '"><bdi>' + escapeHtml(endSpotZone.zone) + '</bdi></span></span>') : '') +
            openBadgeDir +
          '</div>')
        : "";
      // #9 When routing back to the saved car, show Bay Note + local pillar photo + optional 1-tap Pay Station detour!
      let carReturnDirHtml = "";
      const isDirToSavedCar = Boolean(!IS_KIOSK_MODE && state.returnAnchor && endPt && (
        endPt._isSavedCarDest ||
        (state.savedTarget && state.savedTarget._isSavedCarDest) ||
        state.returnAnchor.code === endPt.code ||
        (endPt.origCode && state.returnAnchor.code === endPt.origCode) ||
        (state.savedTarget && state.savedTarget.origCode && state.returnAnchor.code === state.savedTarget.origCode) ||
        (state.returnAnchor.bayNote && String(endPt.note || "").includes(state.returnAnchor.bayNote))
      ));
      if (isDirToSavedCar){
        const savedCarImg = VUX && typeof VUX.loadCarPhoto === "function" ? VUX.loadCarPhoto() : null;
        const paySt = (VUX && typeof VUX.findNearestPayStation === "function" && decodedAllForLm.length)
          ? VUX.findNearestPayStation(startPt, decodedAllForLm)
          : null;
        const payAlreadyVia = Boolean(paySt && (state.dirViaStops || []).some(v => v && String(v.code || "").toUpperCase() === String(paySt.code || "").toUpperCase()));
        if (state.returnAnchor.bayNote || savedCarImg || (paySt && !payAlreadyVia)){
          if (tlEl) tlEl._payStation = paySt;
          carReturnDirHtml =
            '<div class="dp-car-banner">' +
              (savedCarImg ? ('<img class="dp-car-thumb" src="' + escapeHtml(savedCarImg.dataUrl) + '" alt="Saved car pillar photo">') : '') +
              '<div class="dp-car-txt"><strong>&#x1F697; ' + escapeHtml(state.returnAnchor.bayNote || cleanLandmarkName(state.returnAnchor, "My Parked Car")) + '</strong>' +
                (savedCarImg ? ('<div style="font-size:10.6px;color:var(--muted)">Saved locally &middot; expires in ~' + savedCarImg.expiresInHrs + 'h</div>') : '') +
              '</div>' +
              ((paySt && !payAlreadyVia) ? '<button type="button" class="dp-pay-btn" data-dp-via-pay="1">+ Via Pay Station</button>' : '') +
            '</div>';
        }
      }
      const anchorHtml = warnBannerHtml + hoursWarnHtml + carReturnDirHtml + zoneBannerHtml + kioskPhoneHtml + curbBannerHtml +
        '<button type="button" class="dt-anchor" data-tl-idx="-1" data-tl-fl="' + escapeHtml(startPt.floor || "U0") + '" data-tl-lat="' + startPt.lat + '" data-tl-lon="' + startPt.lon + '">' +
          '<span class="dt-rail"><span class="dt-anchor-dot"></span></span>' +
          '<span class="dt-anchor-txt">' + escapeHtml(trRoute("Start")) + ' · <strong>' + escapeHtml(cleanLandmarkName(startPt, "Origin")) + '</strong></span>' +
          (startFlPill ? ('<span class="dt-anchor-fl">' + escapeHtml(trRoute(startFlPill)) + '</span>') : '<span></span>') +
        '</button>';

      // U5: Deduplicate landmarkCue when st.sub already mentions "Passing <Name>"
      const rowsHtml = (sfUnavailable && srDir && srDir.tier >= 3)
        ? ""
        : steps.map((st, idx) => {
        const isSel = state.dirSelStepIdx === idx;
        const targetPt = st.toPt || pts[pts.length - 1];
        const etaStr = fmtDur(st.seconds);
        let extraHtml = "";
        const chips = [];
        if (state.dirShowDetails){
          if (st.kind === "lift" || st.kind === "stairs" || st.kind === "escalator" || st.kind === "ramp"){
            chips.push('<span class="dt-chip">' + escapeHtml(trRoute("Enter " + prettyFloorName(st.floor) + " → Exit " + prettyFloorName(st.destFloor))) + '</span>');
          } else if (st.nav && isFinite(st.nav.bearing)){
            chips.push('<span class="dt-chip">Head ' + Math.round(st.nav.bearing) + '° ' + escapeHtml(st.nav.compassName || "") + '</span>');
          }
          if (st.sign && packHasInstalledPlaques(getActiveIndoorPack())){
            chips.push('<span class="dt-chip sign">Sign: ' + escapeHtml(st.sign) + '</span>');
          }
        }
        if (chips.length) extraHtml += '<div class="dt-extra">' + chips.join("") + '</div>';
        if (st.osmSnapped && Array.isArray(st.osmSteps) && st.osmSteps.length){
          const maxOsm = (isSel || state.dirShowDetails) ? st.osmSteps.length : 4;
          const visOsm = st.osmSteps.slice(0, maxOsm);
          const moreCnt = Math.max(0, st.osmSteps.length - visOsm.length);
          extraHtml += '<div class="dt-osm-list">' +
            visOsm.map(os => '<div class="dt-osm-row"><b>↳</b><span>' + escapeHtml(trRoute(os.instruction)) + '</span></div>').join("") +
            (moreCnt > 0 ? '<div class="dt-osm-row"><b>…</b><span>+' + moreCnt + ' more street ' + (moreCnt === 1 ? 'turn' : 'turns') + ' (tap step to expand)</span></div>' : '') +
          '</div>';
        } else if (!st.osmSnapped && Array.isArray(st.indoorTurns) && st.indoorTurns.length >= 2){
          const maxTurns = (isSel || state.dirShowDetails) ? 8 : 3;
          const visTurns = st.indoorTurns.slice(0, maxTurns);
          const moreCnt = Math.max(0, st.indoorTurns.length - visTurns.length);
          extraHtml += '<div class="dt-osm-list">' +
            visTurns.map(ts => '<div class="dt-osm-row"><b>↳</b><span>' + escapeHtml(trRoute(ts.instruction)) + '</span></div>').join("") +
            (moreCnt > 0 ? '<div class="dt-osm-row"><b>…</b><span>+' + moreCnt + ' more ' + (moreCnt === 1 ? 'turn' : 'turns') + ' (tap step to expand)</span></div>' : '') +
          '</div>';
        }
        const lmCore = st.landmarkCue ? String(st.landmarkCue).replace(/^(?:Pass|Near)\s+/i, "").trim().toLowerCase() : "";
        const subAlreadyHasLm = Boolean(lmCore && String(st.sub || "").toLowerCase().includes(lmCore));
        const lmCueHtml = (st.landmarkCue && !subAlreadyHasLm) ? ('<div class="dt-lm-cue">&#x1F4CD; ' + escapeHtml(trRoute(st.landmarkCue)) + '</div>') : "";
        return '<button type="button" class="dt-item' + (isSel ? " is-sel" : "") + '" data-tl-idx="' + idx + '" data-tl-fl="' + escapeHtml(st.destFloor || st.floor || "U0") + '" data-tl-lat="' + targetPt.lat + '" data-tl-lon="' + targetPt.lon + '">' +
          '<span class="dt-rail"><span class="dt-num ' + st.kind + '">' + (idx + 1) + '</span></span>' +
          '<span class="dt-ic ' + st.kind + '">' + uiIcon(st.kind, 14) + '</span>' +
          '<span class="dt-txt">' + escapeHtml(trRoute(st.title)) + '<small>' + escapeHtml(trRoute(st.sub)) + '</small>' + lmCueHtml + extraHtml + '</span>' +
          '<span class="dt-eta-col"><span class="dt-eta">' + escapeHtml(etaStr) + '</span>' + (st.floorPill ? ('<span class="dt-fl-pill">' + escapeHtml(trRoute(st.floorPill)) + '</span>') : '') + (!IS_KIOSK_MODE ? ('<span class="dt-flag-btn" role="button" tabindex="0" data-dp-flag-step="' + idx + '" title="Report an issue on this step" aria-label="Report an issue on step ' + (idx + 1) + '">&#x2691;</span>') : '') + '</span>' +
        '</button>';
      }).join("");

      tlEl._steps = steps;
      tlEl.innerHTML = anchorHtml + rowsHtml;
      tlEl.classList.add("show");
    }

    if ($("dp-start")){
      const blockStart = Boolean(sfUnavailable && srDir && srDir.tier >= 3);
      $("dp-start").disabled = blockStart;
      $("dp-start").style.opacity = blockStart ? "0.48" : "";
      $("dp-start").title = blockStart ? "No step-free lift route available. Switch to Fastest to navigate" : "Start Turn-by-Turn Navigation (2D & 3D)";
      if ($("dp-preview-walk")){
        const hidePrev = blockStart || !steps.length;
        $("dp-preview-walk").disabled = hidePrev;
        $("dp-preview-walk").hidden = !steps.length;
        $("dp-preview-walk").style.opacity = blockStart ? "0.48" : "";
      }
    }
    if (footEl) footEl.style.display = "flex";
    const dpSlCta = $("dp-shortlink-cta");
    if (dpSlCta){
      const showDpSl = !document.body.classList.contains("is-kiosk") && isShortlinkArrivalContext(activePack);
      dpSlCta.hidden = !showDpSl;
    }
    syncIndoorMapView();
  }

  function gatherDirCandidates(q, field){
    const qLow = String(q || "").trim().toLowerCase();
    const refPt = getSearchRefPoint(field);
    // Avoid suggesting the exact opposite endpoint (e.g. From spot when picking To)
    const oppCode = field === "to"
      ? (state.lastScan && state.lastScan.code ? String(state.lastScan.code).toUpperCase() : "")
      : (state.savedTarget && state.savedTarget.code ? String(state.savedTarget.code).toUpperCase() : "");
    const rawCands = [];

    const addCand = (cand, score, localPriority) => {
      const it = cand.item || {};
      const codeKey = it.code ? String(it.code).toUpperCase() : "";
      if (oppCode && codeKey && codeKey === oppCode) return;
      const rawDist = (isFinite(it.lat) && isFinite(it.lon))
        ? CP.haversineMeters(refPt.lat, refPt.lon, it.lat, it.lon)
        : 1e9;
      const effDist = calcSearchDistMeters(refPt, it.lat, it.lon, it.floor || "");
      rawCands.push(Object.assign({}, cand, {
        _score: score,
        _local: localPriority,
        _effDist: effDist,
        _rawDist: rawDist
      }));
    };

    const scopedPack = getActiveScopedPack();
    const strictScope = Boolean(scopedPack && !state.dirIncludeOutside);
    const showDirDist = hasKnownUserAnchor(field);

    // Show Saved Car in To/Via picker both when empty AND when query matches "car" / "my car" / "parking" / bay note!
    if (field !== "from" && state.returnAnchor && (!qLow || matchesSavedCarQuery(qLow, state.returnAnchor)) && (!strictScope || isPointNearPack(state.returnAnchor.lat, state.returnAnchor.lon, scopedPack, 1500))){
      const retFlTxt = state.returnAnchor.floor ? (" · " + shortFloorPill(state.returnAnchor.floor)) : "";
      const retNm = state.returnAnchor.bayNote ? ("My Parked Car · " + state.returnAnchor.bayNote) : cleanLandmarkName(state.returnAnchor, "Parked Car");
      addCand({
        kind: "ret", name: "🚗 " + retNm,
        sub: "Saved parking spot" + retFlTxt, tag: "CAR", item: state.returnAnchor
      }, qLow ? 130 : 95, 2);
    }

    // 1. Active indoor pack rooms (collect ALL matches across ALL floors before ranking!)
    const pack = scopedPack;
    if (pack && Array.isArray(pack.indoorFloors)){
      for (const fl of pack.indoorFloors){
        const flShort = fl.shortLabel || shortFloorTag(fl.floor);
        const flStr = (fl.label || "") + " " + flShort + " " + (fl.floor || "") + " floor " + flShort;
        for (const rm of (fl.rooms || [])){
          if (!isPublicSearchableRoomOrSpot(rm)) continue;
          const rmSpM = findPackSpotMetaForRoom(rm, pack);
          const sc = qLow
            ? scoreSearchMatch(qLow, { name: rm.name, spot: rm.spot || "", code: rm.code || "", wing: rm.wing || "", category: rm.category || "", subCategory: rm.subCategory || (rmSpM && rmSpM.subCategory) || "", aliases: rm.aliases || (rmSpM && rmSpM.aliases), zone: rm.zone || (rmSpM && rmSpM.zone) || "", roomCode: rm.roomCode || (rmSpM && rmSpM.roomCode) || "", note: rm.note || (rmSpM && rmSpM.note) || "", floorStr: flStr })
            : 60;
          if (sc <= 0) continue;
          const res = resolveRoomIndoorStep(rm, fl);
          const rawD = CP.haversineMeters(refPt.lat, refPt.lon, res.lat, res.lon);
          const dupHint = disambiguateVenueRoomHint(rm.name, fl.floor, res.lat, res.lon, pack);
          const subBits = [];
          const cleanWingD = formatDisplayWing(rm.wing, pack.name);
          if (cleanWingD) subBits.push(cleanWingD);
          if (dupHint && (!cleanWingD || !cleanWingD.toLowerCase().includes(dupHint.toLowerCase()))) subBits.push(dupHint);
          if (showDirDist && rawD < 5000) subBits.push(formatSearchDist(rawD));
          addCand({
            kind: "room", name: rm.name,
            _dupHint: dupHint,
            sub: subBits.join(" · "),
            tag: "FL " + flShort,
            _openingHours: (rmSpM && rmSpM.openingHours) || "",
            item: { code: res.code, urlCode: res.urlCode, lat: res.lat, lon: res.lon, floor: res.floor, spot: res.spot, note: dupHint ? (rm.name + " (" + dupHint + ")") : rm.name, summary: fl.building || pack.name }
          }, sc, 2);
        }
      }
    }

    // 2. Stored area directory spots — strictly limited to ACTIVE Location's own spots when a Location is selected!
    const spotPool = strictScope
      ? (Array.isArray(scopedPack.spots) ? scopedPack.spots : [])
      : (qLow ? getAllActiveAreaSpots() : getNearbyAreaSpots(refPt.lat, refPt.lon, 3000));
    for (const sp of spotPool){
      if (!sp || !sp.code) continue;
      if (!isPublicSearchableRoomOrSpot(sp)) continue;
      if (sp.eventUntil && Date.parse(sp.eventUntil) < Date.now()) continue;
      const spName = sp.label || sp.spot || sp.code;
      const spFlM = String(sp.code || "").match(/-([UD]\d+(?:\.\d+)?)(?:[:#]|$)/i);
      const spFloor = sp.floor || (spFlM ? spFlM[1].toUpperCase() : "");
      const flShort = spFloor ? shortFloorTag(spFloor) : "";
      const sc = qLow
        ? scoreSearchMatch(qLow, { name: spName, spot: sp.spot || "", code: sp.code, wing: sp.building || "", category: sp.category || "", subCategory: sp.subCategory || "", note: sp.note || "", floorStr: flShort ? ("floor " + flShort + " " + spFloor) : "", aliases: sp.aliases, roomCode: sp.roomCode, zone: sp.zone })
        : 55;
      if (sc <= 0) continue;
      const rawD = (isFinite(sp.lat) && isFinite(sp.lon)) ? CP.haversineMeters(refPt.lat, refPt.lon, sp.lat, sp.lon) : 1e9;
      if (strictScope && isFinite(rawD) && rawD > 1200 && !isPointNearPack(sp.lat, sp.lon, scopedPack, 900)) continue;
      const dupHint = (scopedPack && isFinite(sp.lat) && isFinite(sp.lon)) ? disambiguateVenueRoomHint(spName, spFloor, sp.lat, sp.lon, scopedPack) : "";
      const subBits = [];
      if (sp.building && (!scopedPack || sp.building !== scopedPack.name)) subBits.push(sp.building);
      if (dupHint) subBits.push(dupHint);
      if (showDirDist && rawD < 2e7) subBits.push(formatSearchDist(rawD));
      addCand({
        kind: "spot", name: spName,
        _dupHint: dupHint,
        sub: subBits.join(" · "),
        tag: flShort ? ("FL " + flShort) : "SPOT",
        _openingHours: sp.openingHours || "",
        item: { code: sp.code, urlCode: sp.urlCode || sp.code, lat: sp.lat, lon: sp.lon, floor: spFloor, spot: sp.spot || "", note: dupHint ? (spName + " (" + dupHint + ")") : spName, summary: sp.building || "" }
      }, sc, rawD < 3000 ? 2 : 1);
    }

    // 3. Saved favourites & recent history — strictly scoped to current venue/area (<= 800 m in venue, <= 5 km outside) unless user explicitly opts in!
    for (const h of state.history){
      if (strictScope && !isPointNearPack(h.lat, h.lon, scopedPack, 800)) continue;
      const rawD = (isFinite(h.lat) && isFinite(h.lon)) ? CP.haversineMeters(refPt.lat, refPt.lon, h.lat, h.lon) : 1e9;
      if (!state.dirIncludeOutside && !qLow && rawD > 5000) continue;
      const hName = h.note || h.spot || h.code;
      const sc = qLow
        ? scoreSearchMatch(qLow, { name: hName, spot: h.spot || "", code: h.code || "", wing: h.summary || "", floorStr: h.floor || "" })
        : (h.pinned ? 58 : 48);
      if (sc <= 0) continue;
      const distTag = rawD < 2e7 ? (" · " + formatSearchDist(rawD)) : "";
      addCand({
        kind: "hist", name: (h.pinned ? "★ " : "") + hName,
        sub: (h.floor ? ("Fl " + shortFloorTag(h.floor) + " · ") : "") + h.code + distTag,
        tag: h.pinned ? "FAV" : "RECENT", item: h
      }, sc, rawD < 3000 ? 1 : 0);
    }

    // 4. Offline cities fallback — ONLY when outside Location scope or user opted in to outside places
    // Defer expensive CP.encode() until AFTER ranking & slicing to top 12 (cuts up to 250 encodes/keystroke down to <= 12!)
    if (qLow.length >= 2 && !strictScope){
      CP.searchCities(qLow, 80).forEach(c => {
        const sc = scoreSearchMatch(qLow, { name: c.name, code: c.id, wing: c.country || "" });
        if (sc <= 0) return;
        const rawD = CP.haversineMeters(refPt.lat, refPt.lon, c.lat, c.lon);
        addCand({
          kind: "city", name: c.name + " (" + c.country + ")",
          _cityDistSuffix: rawD < 2e7 ? (" · " + formatSearchDist(rawD)) : "",
          tag: c.id, item: { code: "", lat: c.lat, lon: c.lon, floor: "", spot: "", note: c.name }
        }, sc, 0);
      });
    }

    // Sort: inside active venue, matching local rooms/spots outrank distant (>50 km) cities;
    // within each tier, highest text match wins, then physically closest 3D distance!
    const hasLocalHits = rawCands.some(c => c._local >= 2 && c._score >= 42);
    rawCands.sort((a, b) => {
      if (qLow){
        const aTier = (a._local >= 2 && a._score >= 42) ? 2 : (a._rawDist < 150000 ? 1 : 0);
        const bTier = (b._local >= 2 && b._score >= 42) ? 2 : (b._rawDist < 150000 ? 1 : 0);
        if (aTier !== bTier) return bTier - aTier;
        if (b._score !== a._score) return b._score - a._score;
        if (a._local !== b._local) return b._local - a._local;
        return a._effDist - b._effDist;
      }
      if (a.kind === "ret" && b.kind !== "ret") return -1;
      if (b.kind === "ret" && a.kind !== "ret") return 1;
      if (a._local !== b._local) return b._local - a._local;
      return a._effDist - b._effDist;
    });

    // Deduplicate AFTER sorting so the highest-scoring & closest floor copy always wins!
    const out = [];
    const seenCodes = new Set();
    const seenNames = new Set();
    let farCities = 0;
    for (const cand of rawCands){
      if (hasLocalHits && cand.kind === "city" && cand._rawDist > 50000){
        if (++farCities > 2) continue;
      }
      const codeKey = (cand.item && cand.item.code) ? String(cand.item.code).toUpperCase() : "";
      const baseNameKey = String(cand.name || "").toLowerCase().replace(/^★\s*/, "").replace(/\s*\([^)]*\)\s*$/g, "").trim();
      const candFlKey = (cand.kind === "room" || cand.kind === "spot" || cand.kind === "hist")
        ? String((cand.item && cand.item.floor) || "").toUpperCase().trim()
        : "";
      // Preserve distinct floor entries for multi-floor stores (e.g. Marks & Spencer on FL G and FL 1) while still deduplicating same-floor room/spot/history copies!
      const nameKey = (baseNameKey && candFlKey) ? (baseNameKey + "|" + candFlKey) : baseNameKey;
      const dedupNameKey = cand._dupHint ? (nameKey + "|" + String(cand._dupHint).toLowerCase()) : nameKey;
      if (codeKey && seenCodes.has(codeKey)) continue;
      if (dedupNameKey && seenNames.has(dedupNameKey)) continue;
      if (codeKey) seenCodes.add(codeKey);
      if (dedupNameKey) seenNames.add(dedupNameKey);
      // Materialize deferred opening-hours badges & city IndoorStep codes ONLY for the <= 12 visible rows!
      if (cand._openingHours && !cand.hoursHtml){
        cand.hoursHtml = renderOpenBadgeHtml(cand._openingHours, true, 0);
      }
      if (cand.kind === "city" && cand.item && !cand.item.code && isFinite(cand.item.lat) && isFinite(cand.item.lon)){
        try {
          const e = CP.encode(cand.item.lat, cand.item.lon);
          cand.item.code = e.code;
          cand.sub = e.code + (cand._cityDistSuffix || "");
        } catch (err) {
          cand.sub = (cand.tag || "") + (cand._cityDistSuffix || "");
        }
      }
      out.push(cand);
      if (out.length >= 12) break;
    }
    return out;
  }

  const _venueQuickStartCache = new WeakMap();
  function getVenueEntryQuickStarts(pack){
    if (!pack || !Array.isArray(pack.indoorFloors)) return [];
    const cacheKey = pack.indoorFloors.map(f => (f.floor || "") + ":" + ((f.rooms && f.rooms.length) || 0)).join("|");
    const cached = _venueQuickStartCache.get(pack);
    if (cached && cached.k === cacheKey) return cached.v;
    const entries = [];
    const seen = new Set();
    for (const fl of pack.indoorFloors){
      const flShort = fl.shortLabel || shortFloorTag(fl.floor);
      for (const rm of (fl.rooms || [])){
        if (!rm || !rm.name) continue;
        const cat = String(rm.category || "").toLowerCase();
        const nm = String(rm.name).trim();
        const isEnt = cat === "entrance" || /\b(main entrance|entrance|lobby|reception|atrium|drop[- ]?off)\b/i.test(nm);
        const isPark = cat === "parking" || /\b(car park|parking|multi[- ]?storey)\b/i.test(nm);
        if (!isEnt && !isPark) continue;
        const key = nm.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const resPt = resolveRoomIndoorStep(rm, fl);
        if (!resPt) continue;
        const shortQsNm = nm.replace(/\s*\(Multi[- ]?Storey\)/i, "").trim() || nm;
        entries.push({
          priority: /\bmain\s+entrance\b/i.test(nm) ? 0 : (isEnt ? 1 : 2),
          kind: isPark && !isEnt ? "parking" : "entrance",
          icon: uiIcon(isPark && !isEnt ? "parking" : "entrance", 12),
          label: shortQsNm + (flShort ? (" (" + flShort + ")") : ""),
          item: makeStandardPoint({ code: resPt.code, lat: resPt.lat, lon: resPt.lon, floor: resPt.floor, spot: resPt.spot, note: nm })
        });
      }
    }
    const entList = entries.filter(e => e.kind === "entrance").sort((a, b) => a.priority - b.priority || a.label.length - b.label.length);
    const parkList = entries.filter(e => e.kind === "parking").sort((a, b) => a.label.length - b.label.length);
    const out = [];
    if (entList[0]) out.push(entList[0]);
    if (parkList[0]) out.push(parkList[0]);
    for (const e of entList.slice(1)){
      if (out.length >= 3) break;
      if (/^entrance\b/i.test(e.label) && entList[0] && /main entrance/i.test(entList[0].label)) continue;
      out.push(e);
    }
    for (const p of parkList.slice(1)){
      if (out.length >= 3) break;
      out.push(p);
    }
    const resQuick = out.slice(0, 3);
    _venueQuickStartCache.set(pack, { k: cacheKey, v: resQuick });
    return resQuick;
  }

  function renderDirAutocomplete(field, q, opts){
    const o = opts || {};
    const ac = $("dp-ac");
    if (!ac) return;
    state.dirFocusField = field;
    const qTrim = String(q || "").trim();
    const scopedPack = getActiveScopedPack();
    syncDirScopeBar({ qTrim });
    const isMobPicker = window.innerWidth < 920;
    const rawList = gatherDirCandidates(qTrim, field);
    const list = (isMobPicker && !qTrim) ? rawList.slice(0, 6) : rawList.slice();
    const indoorMatchCount = list.length;
    const topIndoorScore = indoorMatchCount > 0 ? (Number(list[0]._score) || 0) : 0;
    const isIndoorQuestion = Boolean(scopedPack && !state.dirIncludeOutside && qTrim.length >= 2 && isIndoorQuestionOrItemQuery(qTrim));
    // Smooth auto-blend: when typing >= 3 chars inside a venue with < 3 indoor matches, automatically fetch strictly NEARBY (<= 20 km) streets/stations too — NEVER for indoor product/question queries like "jeans" or "where to buy jeans"!
    const autoBlendOutside = Boolean(
      scopedPack && !state.dirIncludeOutside && qTrim.length >= 3 && indoorMatchCount < 3 &&
      !isIndoorQuestion &&
      navigator.onLine !== false && !(typeof detectEmergencyQueryClient === "function" && detectEmergencyQueryClient(qTrim))
    );
    const allowOutsideGeo = Boolean(((!scopedPack || state.dirIncludeOutside) && qTrim.length >= 2) || autoBlendOutside);
    const geoNearbyOnly = Boolean(autoBlendOutside);
    const geoKey = allowOutsideGeo ? makeDirGeoKey(qTrim, geoNearbyOnly) : "";
    let blendedOutsideCount = 0;
    if (allowOutsideGeo && dirGeoCache.has(geoKey)){
      const geoHits = dirGeoCache.get(geoKey) || [];
      const seenGeo = new Set(list.map(x => String(x.name || "").trim().toLowerCase()));
      for (const gh of geoHits){
        const k = String(gh.name || "").trim().toLowerCase();
        if (!k || seenGeo.has(k)) continue;
        seenGeo.add(k);
        list.push(autoBlendOutside ? Object.assign({}, gh, { _isOutsideBlend: true }) : gh);
        blendedOutsideCount++;
      }
    } else if (allowOutsideGeo && !o.skipGeoTrigger && qTrim.length >= 3){
      scheduleDirLiveGeocode(field, qTrim, { immediate: Boolean(o.immediateGeo), nearbyOnly: geoNearbyOnly });
    }
    ac._items = list;
    const rows = [];
    const tipLead = (scopedPack && !state.dirIncludeOutside)
      ? (field === "from" ? "Pick starting point" : "Pick destination")
      : "Choose a place";
    const icMapPinSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';
    const icChevUpSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>';
    rows.push(
      '<div class="dp-ac-tip">' +
        '<span>' + tipLead + '</span>' +
        '<span class="dp-ac-tip-acts">' +
          '<button type="button" class="dp-ac-map-btn" data-dp-pick-map="1">' + icMapPinSvg + '<span>Map</span></button>' +
          '<button type="button" class="dp-ac-done" data-dp-done="1" aria-label="Hide place list">' + icChevUpSvg + '<span>Hide</span></button>' +
        '</span>' +
      '</div>'
    );
    if (field === "from" && !qTrim){
      const unoffMode = Boolean(scopedPack && !state.dirIncludeOutside && typeof isUnofficialVenueMode === "function" && isUnofficialVenueMode(scopedPack));
      const locChips = [];
      if (unoffMode){
        const secP = String((scopedPack && scopedPack.sector) || "").toLowerCase();
        const photoTitle = secP === "hospital" ? "Snap Nearby Department / Sign"
          : (secP === "airport" || secP === "transit" ? "Snap Nearby Gate / Sign"
            : (secP === "university" || secP === "campus" ? "Snap Nearby Building / Room Sign" : "Snap Nearby Shopfront / Sign"));
        const photoShort = secP === "hospital" ? "Snap Dept Sign"
          : (secP === "airport" || secP === "transit" ? "Snap Gate Sign"
            : (secP === "university" || secP === "campus" ? "Snap Room Sign" : "Snap Sign"));
        locChips.push('<button type="button" class="dp-loc-chip is-scan" data-dp-photo-locate="1" title="' + escapeHtml(photoTitle) + '">&#x1F4F8; ' + escapeHtml(photoShort) + '</button>');
      } else {
        locChips.push('<button type="button" class="dp-loc-chip is-scan" data-dp-scan="1">&#x1F4F7; Scan QR</button>');
      }
      locChips.push('<button type="button" class="dp-loc-chip is-gps" data-dp-gps="1">&#x1F3AF; Outdoor GPS</button>');
      const toIsSameCar = Boolean(state.returnAnchor && state.savedTarget && (
        state.savedTarget._isSavedCarDest ||
        state.savedTarget._isCarAnchor ||
        state.savedTarget.code === state.returnAnchor.code ||
        (state.savedTarget.origCode && state.savedTarget.origCode === state.returnAnchor.code)
      ));
      const hasSavedCarChip = Boolean(!toIsSameCar && state.returnAnchor && (!scopedPack || state.dirIncludeOutside || isPointNearPack(state.returnAnchor.lat, state.returnAnchor.lon, scopedPack, 1500)));
      if (hasSavedCarChip){
        const carFlShort = state.returnAnchor.floor ? (" (" + shortFloorTag(state.returnAnchor.floor) + ")") : "";
        locChips.push('<button type="button" class="dp-loc-chip is-here" data-dp-ret-car="1">&#x1F697; Saved Car' + escapeHtml(carFlShort) + '</button>');
      }
      const lastScanIsSameCar = Boolean(hasSavedCarChip && state.lastScan && (
        state.lastScan._fromCarPark ||
        state.lastScan.visitedVia === "car_park" ||
        (state.returnAnchor && (state.lastScan.code === state.returnAnchor.code || state.lastScan.origCode === state.returnAnchor.code))
      ));
      if (state.lastScan && !state.dirFromAssumed && !lastScanIsSameCar && (!scopedPack || state.dirIncludeOutside || isPointNearPack(state.lastScan.lat, state.lastScan.lon, scopedPack, 900))){
        locChips.push('<button type="button" class="dp-loc-chip is-here" data-dp-anchor="1">&#x1F4CD; ' + escapeHtml(cleanLandmarkName(state.lastScan).slice(0, 22)) + '</button>');
      }
      rows.push('<div class="dp-locate-strip">' + locChips.join("") + '</div>');
      if (scopedPack && !state.dirIncludeOutside){
        const quickStarts = getVenueEntryQuickStarts(scopedPack);
        ac._qsItems = quickStarts;
        if (quickStarts.length){
          rows.push(
            '<div class="dp-qs-strip">' +
              '<span class="dp-qs-lbl">Start at:</span>' +
              quickStarts.map((qs, qi) => '<button type="button" class="dp-qs-chip" data-dp-qs-idx="' + qi + '">' + qs.icon + ' ' + escapeHtml(qs.label) + '</button>').join("") +
            '</div>'
          );
        }
      } else {
        ac._qsItems = [];
      }
    }
    const isOutQuery = Boolean(scopedPack && !state.dirIncludeOutside && indoorMatchCount === 0 && blendedOutsideCount === 0 && looksOutdoorPlaceQuery(qTrim));
    const unifiedOutsideBtn = (scopedPack && !state.dirIncludeOutside && qTrim.length >= 2 && blendedOutsideCount === 0)
      ? ('<button type="button" class="dp-ac-row is-escape" data-dp-outside-search="1"><span><strong>' + uiIcon("globe", 13) + ' Search everywhere for &ldquo;' + escapeHtml(qTrim) + '&rdquo;</strong><span class="dp-ac-sub">Streets, stations, addresses &amp; other places</span></span><span class="dp-ac-tag">OUTSIDE</span></button>')
      : "";
    const canAskConcierge = Boolean(scopedPack && !state.dirIncludeOutside && qTrim.length >= 2 && !isOutQuery && navigator.onLine !== false);
    const conciergeProminentTop = Boolean(canAskConcierge && (indoorMatchCount === 0 || isIndoorQuestion || topIndoorScore < 85));
    const conciergeCardHtml = canAskConcierge
      ? ('<button type="button" class="dp-ac-row is-concierge" data-dp-concierge="' + escapeHtml(qTrim) + '"><span>' + uiIcon("sparkles", 13) + ' <strong>Ask Indoor Concierge</strong>: &ldquo;' + escapeHtml(qTrim) + '&rdquo;<span class="dp-ac-sub">Find best matching shops &amp; floors inside ' + escapeHtml(shortVenueLabel(scopedPack)) + '</span></span><span class="dp-ac-tag">Ask AI &rarr;</span></button>')
      : "";
    let renderedConciergeCard = false;
    if (isOutQuery && unifiedOutsideBtn){
      rows.push(unifiedOutsideBtn);
    } else if (conciergeProminentTop && conciergeCardHtml){
      rows.push(conciergeCardHtml);
      renderedConciergeCard = true;
    } else if (!list.length && qTrim && scopedPack && !state.dirIncludeOutside && dirGeoLoadingKey !== geoKey){
      rows.push('<div class="dp-ac-row" style="cursor:default;color:var(--muted)"><span>No direct match for &ldquo;' + escapeHtml(qTrim) + '&rdquo; inside ' + escapeHtml(shortVenueLabel(scopedPack)) + '</span></div>');
    }
    const hasGeoRows = list.some(it => Boolean(it._isOutsideBlend || it.kind === "geo"));
    const showGroupHeaders = Boolean(qTrim && hasGeoRows);
    let drewIndoorHdr = false, drewNearbyHdr = false, drewOtherHdr = false;
    list.forEach((it, idx) => {
      const isOutRow = Boolean(it._isOutsideBlend || it.kind === "geo");
      const isFarRow = Boolean(isOutRow && it._isFarOutside);
      if (showGroupHeaders && !isOutRow && scopedPack && !drewIndoorHdr){
        drewIndoorHdr = true;
        rows.push('<div class="dp-ac-sec-hdr"><span class="scope-pill-dot" aria-hidden="true"></span><span>Inside ' + escapeHtml(shortVenueLabel(scopedPack)) + '</span></div>');
      } else if (showGroupHeaders && isOutRow && !isFarRow && !drewNearbyHdr){
        drewNearbyHdr = true;
        rows.push('<div class="dp-ac-sec-hdr"><span aria-hidden="true">&#x1F310;</span><span>Nearby &amp; Streets</span></div>');
      } else if (showGroupHeaders && isFarRow && !drewOtherHdr){
        drewOtherHdr = true;
        rows.push('<div class="dp-ac-sec-hdr"><span aria-hidden="true">&#x1F30D;</span><span>Other Places</span></div>');
      }
      const hTag = it.hoursHtml ? (" " + it.hoursHtml) : "";
      const leadIc = it.kind === "geo" ? "&#x1F4CD; " : "";
      rows.push(
        '<button type="button" class="dp-ac-row' + (idx === state.dirAcIdx ? ' is-hi' : '') + '" data-dp-idx="' + idx + '" id="dp-opt-' + idx + '" role="option" tabindex="-1" aria-selected="' + (idx === state.dirAcIdx ? 'true' : 'false') + '">' +
          '<span>' + leadIc + '<strong>' + highlightSearchText(it.name, qTrim) + '</strong>' + hTag + (it.sub ? ('<span class="dp-ac-sub">' + escapeHtml(it.sub) + '</span>') : '') + '</span>' +
          '<span class="dp-ac-tag">' + escapeHtml(it.tag || "") + '</span>' +
        '</button>'
      );
    });
    if (allowOutsideGeo && dirGeoLoadingKey === geoKey){
      rows.push(
        list.length > 0
          ? '<div class="dp-ac-row" style="cursor:default;color:var(--muted);font-size:12px"><span>&#x1F310; Checking nearby streets for &ldquo;' + escapeHtml(qTrim) + '&rdquo;&hellip;</span></div>'
          : ('<div class="dp-ac-row" style="cursor:default;color:var(--muted)"><span>&#x1F310; Searching nearby streets for &ldquo;' + escapeHtml(qTrim) + '&rdquo;&hellip;</span></div>' +
            '<div class="ac-shimmer-list" aria-hidden="true">' +
              '<div class="ac-shimmer-row"><span class="ac-shimmer-dot"></span><span class="ac-shimmer-lines"><span class="ac-shimmer-bar"></span><span class="ac-shimmer-bar is-sm"></span></span></div>' +
              '<div class="ac-shimmer-row"><span class="ac-shimmer-dot"></span><span class="ac-shimmer-lines"><span class="ac-shimmer-bar" style="width:58%"></span><span class="ac-shimmer-bar is-sm" style="width:36%"></span></span></div>' +
            '</div>')
      );
    } else if (allowOutsideGeo && !list.length && qTrim.length >= 2 && dirGeoCache.has(geoKey) && !renderedConciergeCard){
      rows.push('<div class="dp-ac-row" style="cursor:default;color:var(--muted)"><span>No nearby street or place found for &ldquo;' + escapeHtml(qTrim) + '&rdquo;</span></div>');
    }
    if (canAskConcierge && !renderedConciergeCard && qTrim.length >= 3 && topIndoorScore < 98){
      rows.push(conciergeCardHtml);
      renderedConciergeCard = true;
    }
    if (unifiedOutsideBtn && !isOutQuery){
      rows.push(unifiedOutsideBtn);
    }
    const emDpBanner = detectEmergencyQueryClient(qTrim);
    if (emDpBanner) rows.unshift(renderEmergencyFastPathBannerHtml(emDpBanner));
    const prevScrollTop = (opts && opts.preserveScroll) ? ac.scrollTop : 0;
    ac.innerHTML = rows.join("");
    ac.scrollTop = prevScrollTop;
    ac.classList.add("show");
    [["from", $("dp-from-in")], ["to", $("dp-to-in")]].forEach(([f, el]) => {
      if (!el) return;
      if (f === field && state.dirAcIdx >= 0) el.setAttribute("aria-activedescendant", "dp-opt-" + state.dirAcIdx);
      else el.removeAttribute("aria-activedescendant");
    });
    syncDirAcMaxHeight();
    if (opts && opts.scrollActive){
      const hiRow = ac.querySelector(".dp-ac-row.is-hi");
      if (hiRow) try { hiRow.scrollIntoView({ block: "nearest" }); } catch (_) {}
    }
  }

  function applyDirFieldPick(field, rawItem){
    const pt = makeStandardPoint(rawItem);
    if (!pt) return;
    clearToast();
    closeDirPicker({ blur: true });
    const autoResolveTypedOpposite = (oppField, oppInputId, existingPt) => {
      const inp = $(oppInputId);
      const typed = inp ? String(inp.value || "").trim() : "";
      if (!typed) return { pt: existingPt || null, typed: "" };
      const existingDisp = existingPt ? itemDisplayName(existingPt).trim().toLowerCase() : "";
      if (existingPt && typed.toLowerCase() === existingDisp) return { pt: existingPt, typed };
      const cands = gatherDirCandidates(typed, oppField).filter(c => {
        if (!c || !c.item || !(c.kind === "room" || c.kind === "spot" || c.kind === "hist")) return false;
        if (c.item.code && pt.code && String(c.item.code).toUpperCase() === String(pt.code).toUpperCase()) return false;
        if (!state.dirIncludeOutside && isFinite(c.item.lat) && isFinite(c.item.lon) &&
            CP.haversineMeters(pt.lat, pt.lon, c.item.lat, c.item.lon) > 5000) return false;
        return true;
      });
      if (cands.length){
        const resolved = makeStandardPoint(cands[0].item);
        if (resolved) return { pt: resolved, typed, autoResolved: true };
      }
      return { pt: existingPt || null, typed };
    };
    if (field === "from"){
      state.dirFromAssumed = false;
      state.lastScan = Object.assign({}, pt);
      persistLastScan();
      if ($("dp-from-in")){
        const fiPick = $("dp-from-in");
        if (fiPick._heldName){
          fiPick._heldName = "";
          const fk = fiPick.getAttribute("data-i18n-ph");
          fiPick.placeholder = (fk && tr(fk) !== fk) ? tr(fk) : (fiPick.dataset.phBase || "");
        }
        fiPick.value = itemDisplayName(pt);
      }
      syncDirectionsHeaderBackLabel();
      // If cached To endpoint was left over from a distant previous location (> 5 km away) and user did NOT opt in to outside places, wipe it instead of routing across cities!
      let wipedDistantCar = false;
      if (!state.dirIncludeOutside && state.savedTarget && isFinite(state.savedTarget.lat) &&
          CP.haversineMeters(pt.lat, pt.lon, state.savedTarget.lat, state.savedTarget.lon) > 5000){
        wipedDistantCar = Boolean(state.returnAnchor && state.savedTarget.code === state.returnAnchor.code);
        state.savedTarget = null;
        state.viaPoint = null;
        state.outdoorFootSegs = {};
        persistTarget();
        if ($("dp-to-in")) $("dp-to-in").value = "";
        if (wipedDistantCar) toast("Your saved car is in another area. Tap Park to update it here");
      }
      const oppTo = autoResolveTypedOpposite("to", "dp-to-in", state.savedTarget);
      if (oppTo.autoResolved && oppTo.pt){
        state.savedTarget = Object.assign({}, oppTo.pt);
        persistTarget();
        if ($("dp-to-in")) $("dp-to-in").value = itemDisplayName(oppTo.pt);
      }
      syncDirClearBtns();
      if (state.savedTarget && state.savedTarget.code !== pt.code){
        computeDirectionsBetween(pt, state.savedTarget, { openPanel: true });
      } else {
        if (state.savedTarget && state.savedTarget.code === pt.code){
          state.savedTarget = null;
          persistTarget();
          if ($("dp-to-in")) $("dp-to-in").value = "";
        }
        renderDirectionsPanel();
        if ($("dp-to-in")){
          if (oppTo.typed && !state.savedTarget) $("dp-to-in").value = oppTo.typed;
          $("dp-to-in").focus();
          openDirPicker("to", oppTo.typed || "");
        }
      }
    } else {
      state.dirTargetRev = nextSearchDirRevSeq();
      if ($("dp-to-in")){
        const tiPick = $("dp-to-in");
        if (tiPick._heldName){
          tiPick._heldName = "";
          const tk = tiPick.getAttribute("data-i18n-ph");
          tiPick.placeholder = (tk && tr(tk) !== tk) ? tr(tk) : (tiPick.dataset.phBase || "");
        }
        tiPick.value = itemDisplayName(pt);
      }
      syncDirectionsHeaderBackLabel();
      // If cached From endpoint was left over from a distant previous location (> 5 km away) and user did NOT opt in to outside places, wipe it!
      if (!state.dirIncludeOutside && state.lastScan && isFinite(state.lastScan.lat) &&
          CP.haversineMeters(pt.lat, pt.lon, state.lastScan.lat, state.lastScan.lon) > 5000){
        state.lastScan = null;
        state.prevScan = null;
        state.outdoorFootSegs = {};
        persistLastScan();
        if ($("dp-from-in")) $("dp-from-in").value = "";
      }
      const oppFrom = autoResolveTypedOpposite("from", "dp-from-in", state.lastScan);
      if (oppFrom.autoResolved && oppFrom.pt){
        state.dirFromAssumed = false;
        state.lastScan = Object.assign({}, oppFrom.pt);
        persistLastScan();
        if ($("dp-from-in")) $("dp-from-in").value = itemDisplayName(oppFrom.pt);
      }
      syncDirClearBtns();
      const fromPt = state.lastScan || null;
      if (fromPt && fromPt.code !== pt.code){
        computeDirectionsBetween(fromPt, pt, { openPanel: true });
      } else {
        if (fromPt && fromPt.code === pt.code){
          state.lastScan = null;
          persistLastScan();
          if ($("dp-from-in")) $("dp-from-in").value = "";
        }
        setDestinationFromItem(pt, false);
        renderDirectionsPanel();
        if (!state.lastScan && $("dp-from-in")){
          if (oppFrom.typed) $("dp-from-in").value = oppFrom.typed;
          $("dp-from-in").focus();
          openDirPicker("from", oppFrom.typed || "");
        }
      }
    }
  }

  async function resolveDirTypedQuery(field, rawVal){
    cancelPendingDirInputWork();
    const q = String(rawVal || "").trim();
    if (!q){
      clearDirectionsEndpoint(field, { openPicker: true });
      return;
    }
    const scopedPk = getActiveScopedPack();
    const cands = gatherDirCandidates(q, field);
    const isQNeed = Boolean(scopedPk && !state.dirIncludeOutside && isIndoorQuestionOrItemQuery(q));
    if (isQNeed && navigator.onLine !== false && (!cands.length || (Number(cands[0]._score) || 0) < 85)){
      renderDirAutocomplete(field, q, { skipGeoTrigger: true });
      const autoConcBtn = $("dp-ac") && $("dp-ac").querySelector("[data-dp-concierge]");
      if (autoConcBtn){
        autoConcBtn.click();
        return;
      }
    }
    if (cands.length && (cands[0].kind === "room" || cands[0].kind === "spot" || cands[0].kind === "hist")){
      applyDirFieldPick(field, cands[0].item);
      return;
    }
    const looksExplicitPin = /https?:\/\/|^[A-Z0-9]{5}-[NS]\d{3}-[EW]\d{3}|^-?\d+\.\d+\s*,\s*-?\d+\.\d+/i.test(q);
    if (scopedPk && !state.dirIncludeOutside && !looksExplicitPin){
      if (looksOutdoorPlaceQuery(q)){
        state.dirIncludeOutside = true;
        syncDirScopeBar({ qTrim: q });
      } else {
        renderDirAutocomplete(field, q);
        toast("Not found inside " + shortVenueLabel(scopedPk) + ": tap 'Search outside' below");
        return;
      }
    }
    const parsed = CP.parseAny(q, { referenceAnchorId: state.enc ? state.enc.anchor.id : undefined, refLat: state.lat, refLon: state.lon });
    if (parsed && parsed.ok && isFinite(parsed.lat) && isFinite(parsed.lon)){
      applyDirFieldPick(field, {
        code: parsed.canonicalCode || parsed.code || "", lat: parsed.lat, lon: parsed.lon,
        floor: parsed.floor || "", spot: parsed.spot || "", note: parsed.note || parsed.detected || q
      });
      return;
    }
    if (window.IndoorStepGeocode && window.IndoorStepGeocode.searchOnline){
      toast("Searching \"" + q + "\"...");
      const geo = await window.IndoorStepGeocode.searchOnline(q, { lat: state.lat, lon: state.lon, limit: 3 });
      if (geo && geo.ok && geo.results && geo.results.length){
        const top = geo.results[0];
        applyDirFieldPick(field, { lat: top.lat, lon: top.lon, floor: "", spot: "", note: top.name });
        return;
      }
    }
    toast("Could not find \"" + q + "\". Pick a room, postcode, or IndoorStep");
  }


  function bindDirInput(inp, field){
    if (!inp) return;
    let selectOnMouseUp = false;
    const chosenPt = () => (field === "from" ? state.lastScan : state.savedTarget);
    const basePlaceholder = () => {
      const key = inp.getAttribute("data-i18n-ph");
      return (key && tr(key) !== key) ? tr(key) : inp.dataset.phBase;
    };
    // On a phone the chosen name moves to the placeholder while the field is in use, so typing starts empty
    // and does not mix with the old name. It comes back when nothing new was chosen.
    const holdName = () => {
      const pt = chosenPt();
      if (!pt || !inp.value || inp.value !== itemDisplayName(pt)) return;
      if (inp.dataset.phBase === undefined) inp.dataset.phBase = inp.placeholder;
      inp._heldName = inp.value;
      inp.placeholder = inp.value;
      inp.value = "";
    };
    const releaseName = () => {
      if (!inp._heldName) return;
      inp._heldName = "";
      inp.placeholder = basePlaceholder();
      const pt = chosenPt();
      inp.value = pt ? itemDisplayName(pt) : "";
      syncDirClearBtns();
    };
    inp.addEventListener("blur", releaseName);
    inp.addEventListener("focus", () => {
      cancelPendingDirInputWork();
      if (state.activePanel !== "directions" && typeof setActiveMazePanel === "function"){
        setActiveMazePanel("directions");
      }
      // On desktop mouse/keyboard, auto-select existing label for 1-keystroke replacement;
      // on touch phones (pointer: coarse), skip forced select() so iOS/Android Copy/Cut callouts
      // don't hijack taps and Backspace deletes cleanly without blocking WebGL.
      if (inp.value && !isTouchCoarsePointer()){
        selectOnMouseUp = true;
        setTimeout(() => { if (document.activeElement === inp) inp.select(); }, 0);
      } else if (isTouchCoarsePointer()){
        holdName();
      }
      openDirPicker(field, "");
    });
    inp.addEventListener("mouseup", ev => {
      if (selectOnMouseUp){
        ev.preventDefault();
        selectOnMouseUp = false;
      }
    });
    inp.addEventListener("input", e => {
      selectOnMouseUp = false;
      syncDirClearBtns();
      const v = e.target.value;
      if (dirInputDebounceTimer){ clearTimeout(dirInputDebounceTimer); dirInputDebounceTimer = null; }
      if (!v.trim() && inp._heldName){
        openDirPicker(field, "");
        return;
      }
      if (!v.trim()){
        clearDirectionsEndpoint(field, { openPicker: true, deferHeavy: true });
        return;
      }
      if (dirDeferredClearTimer){ clearTimeout(dirDeferredClearTimer); dirDeferredClearTimer = null; }
      const delayMs = isTouchCoarsePointer() ? 35 : 30;
      dirInputDebounceTimer = setTimeout(() => {
        dirInputDebounceTimer = null;
        openDirPicker(field, inp.value);
      }, delayMs);
    });
    inp.addEventListener("keydown", e => {
      const items = ($("dp-ac") && $("dp-ac")._items) || [];
      if (e.key === "Escape"){
        e.preventDefault();
        e.stopPropagation();
        closeDirPicker({ blur: true });
        renderDirectionsPanel();
        return;
      }
      if (e.key === "ArrowDown" && state.dirPickOpen && items.length){
        e.preventDefault();
        state.dirAcIdx = (state.dirAcIdx + 1) % items.length;
        renderDirAutocomplete(field, inp.value.trim() ? inp.value : "", { preserveScroll: true, scrollActive: true });
        return;
      }
      if (e.key === "ArrowUp" && state.dirPickOpen && items.length){
        e.preventDefault();
        state.dirAcIdx = (state.dirAcIdx <= 0 ? items.length - 1 : state.dirAcIdx - 1);
        renderDirAutocomplete(field, inp.value.trim() ? inp.value : "", { preserveScroll: true, scrollActive: true });
        return;
      }
      if (e.key === "Enter"){
        e.preventDefault();
        if (state.dirPickOpen && state.dirAcIdx >= 0 && items[state.dirAcIdx] && items[state.dirAcIdx].item){
          applyDirFieldPick(field, items[state.dirAcIdx].item);
          return;
        }
        if (!inp.value.trim() && inp._heldName){
          closeDirPicker({ blur: true });
          renderDirectionsPanel();
          return;
        }
        resolveDirTypedQuery(field, inp.value);
      }
    });
  }
  bindDirInput($("dp-from-in"), "from");
  bindDirInput($("dp-to-in"), "to");

  if ($("dp-ac")){
    $("dp-ac").addEventListener("mousedown", ev => {
      if (!isTouchCoarsePointer()) ev.preventDefault();
    });
    let _dpAcTouchY = 0;
    $("dp-ac").addEventListener("touchstart", ev => {
      _dpAcTouchY = (ev.touches && ev.touches[0]) ? ev.touches[0].clientY : 0;
    }, { passive: true });
    $("dp-ac").addEventListener("touchmove", ev => {
      const y = (ev.touches && ev.touches[0]) ? ev.touches[0].clientY : 0;
      if (Math.abs(y - _dpAcTouchY) > 18){
        // Dismiss software keyboard smoothly when scrolling results on mobile while keeping #dp-ac open!
        if (document.activeElement === $("dp-from-in") || document.activeElement === $("dp-to-in")){
          document.activeElement.blur();
          requestAnimationFrame(syncDirAcMaxHeight);
        }
      }
    }, { passive: true });
    $("dp-ac").addEventListener("click", ev => {
      if (ev.target.closest("[data-dp-ret-car]")){
        if (state.returnAnchor) applyDirFieldPick(state.dirFocusField, state.returnAnchor);
        return;
      }
      if (ev.target.closest("[data-dp-pick-map]")){
        const pickFld = state.dirFocusField || "from";
        closeDirPicker({ blur: true });
        renderDirectionsPanel();
        toast(pickFld === "from" ? "Tap any shop or spot on the map to set your start" : "Tap any shop or spot on the map to set destination");
        return;
      }
      if (ev.target.closest("[data-dp-done]")){
        closeDirPicker({ blur: true });
        renderDirectionsPanel();
        return;
      }
      if (ev.target.closest("[data-dp-scan]")){
        closeDirPicker({ blur: true });
        openScanModal("qr", { fromDirPicker: true });
        return;
      }
      if (ev.target.closest("[data-dp-photo-locate]")){
        closeDirPicker({ blur: true });
        openScanModal("photo", { fromDirPicker: true });
        return;
      }
      const qsBtn = ev.target.closest("[data-dp-qs-idx]");
      if (qsBtn){
        const qi = parseInt(qsBtn.dataset.dpQsIdx, 10);
        const qs = ($("dp-ac")._qsItems || [])[qi];
        if (qs && qs.item) applyDirFieldPick("from", qs.item);
        return;
      }
      if (ev.target.closest("[data-dp-anchor]")){
        if (state.lastScan) applyDirFieldPick("from", state.lastScan);
        return;
      }
      if (ev.target.closest("[data-dp-gps]")){
        if (state.userLat !== null && state.userLon !== null){
          applyDirFieldPick("from", { lat: state.userLat, lon: state.userLon, floor: "U0", note: "My Outdoor GPS", visitedVia: "gps" });
        } else {
          closeDirPicker({ blur: true });
          locateMyGps();
        }
        return;
      }
      if (ev.target.closest("[data-dp-outside-search]")){
        state.dirIncludeOutside = true;
        const inp = state.dirFocusField === "from" ? $("dp-from-in") : $("dp-to-in");
        const typedVal = inp ? inp.value.trim() : "";
        syncDirScopeBar({ qTrim: typedVal });
        if (inp && document.activeElement !== inp) inp.focus();
        if (typedVal.length >= 2){
          scheduleDirLiveGeocode(state.dirFocusField, typedVal, { immediate: true });
          renderDirAutocomplete(state.dirFocusField, typedVal, { skipGeoTrigger: true });
        } else {
          renderDirAutocomplete(state.dirFocusField, typedVal);
        }
        return;
      }
      if (ev.target.closest("[data-dp-route-combo]")){
        const idx = parseInt(ev.target.closest("[data-dp-route-combo]").dataset.dpRouteCombo, 10);
        const combo = ($("dp-ac")._routeCombos || [])[idx];
        if (combo && combo.from && combo.to) openPrepopulatedRoutePair(combo.from, combo.to, { stepFree: combo.stepFree });
        return;
      }
      if (ev.target.closest("[data-dp-concierge]")){
        const btn = ev.target.closest("[data-dp-concierge]");
        if (btn.disabled) return;
        const qTxt = btn.dataset.dpConcierge || "";
        const pk = getActiveScopedPack();
        if (!pk || !qTxt) return;
        if (dirConciergeAbortCtrl){ try { dirConciergeAbortCtrl.abort(); } catch (_) {} }
        dirConciergeAbortCtrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
        const myConcSeq = ++dirConciergeSeq;
        const origBtnHtml = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<span>&#x2728; <strong style="color:#4C1D95">Asking Indoor Concierge&hellip;</strong></span><span class="dp-ac-tag">AI</span>';
        const shEl = document.createElement("div");
        shEl.className = "ac-shimmer-list";
        shEl.setAttribute("aria-hidden", "true");
        shEl.innerHTML =
          '<div class="ac-shimmer-row"><span class="ac-shimmer-dot"></span><span class="ac-shimmer-lines"><span class="ac-shimmer-bar"></span><span class="ac-shimmer-bar is-sm"></span></span></div>' +
          '<div class="ac-shimmer-row"><span class="ac-shimmer-dot"></span><span class="ac-shimmer-lines"><span class="ac-shimmer-bar" style="width:62%"></span><span class="ac-shimmer-bar is-sm" style="width:40%"></span></span></div>';
        if (btn.parentNode) btn.parentNode.insertBefore(shEl, btn.nextSibling);
        (async () => {
          try {
            const resp = await fetch(appApiUrl("/v1/ai/concierge"), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(buildConciergeRequestPayload(qTxt, pk)),
              signal: dirConciergeAbortCtrl ? dirConciergeAbortCtrl.signal : undefined
            });
            if (myConcSeq !== dirConciergeSeq || !state.dirPickOpen) return;
            const j = await resp.json().catch(() => null);
            if (myConcSeq !== dirConciergeSeq || !state.dirPickOpen) return;
            const srvRoutes = (j && Array.isArray(j.routes) && j.routes.length)
              ? j.routes
              : (j && j.route && j.route.from && j.route.to ? [j.route] : []);
            const mergedRoutes = mergeRouteCombinations(srvRoutes, parseScopedRouteCombinations(qTxt, pk, 6), 6);
            const matchesList = (j && Array.isArray(j.matches)) ? j.matches : [];
            const emBannerDp = (j && j.emergencyBanner) || detectEmergencyQueryClient(qTxt);
            if (!resp.ok || !j || !j.ok || (!matchesList.length && !mergedRoutes.length)){
              if (emBannerDp){
                $("dp-ac")._routeCombos = [];
                $("dp-ac")._items = [];
                $("dp-ac").innerHTML =
                  renderEmergencyFastPathBannerHtml(emBannerDp) +
                  '<div class="dp-ac-tip"><span>' + escapeHtml((j && j.answer) || ("Safety guidance inside " + shortVenueLabel(pk))) + '</span><button type="button" class="dp-ac-done" data-dp-done="1" aria-label="Hide place list"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg><span>Hide</span></button></div>';
                return;
              }
              toast((j && (j.answer || j.error)) || "Concierge found no match inside " + shortVenueLabel(pk));
              btn.disabled = false;
              btn.innerHTML = origBtnHtml;
              return;
            }
            const items = matchesList.map(m => ({
              kind: "room",
              name: m.label,
              sub: (m.reason || (pk.name + " · Fl " + shortFloorTag(m.floor || "U0"))),
              tag: "FL " + shortFloorTag(m.floor || "U0"),
              item: { code: m.code, urlCode: m.code, lat: m.lat, lon: m.lon, floor: m.floor || "U0", note: m.label }
            }));
            $("dp-ac")._routeCombos = mergedRoutes;
            $("dp-ac")._items = items;
            $("dp-ac").innerHTML =
              renderEmergencyFastPathBannerHtml(emBannerDp) +
              '<div class="dp-ac-tip is-concierge-ans"><span>&#x2728; ' + escapeHtml(j.answer || "Concierge matches") + '</span><button type="button" class="dp-ac-done" data-dp-done="1" aria-label="Hide place list"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg><span>Hide</span></button></div>' +
              renderRouteComboRowsHtml(mergedRoutes, "data-dp-route-combo", shortVenueLabel(pk), "dp-ac-row") +
              items.map((it, idx) =>
                '<button type="button" class="dp-ac-row" data-dp-idx="' + idx + '"><span><strong>' + escapeHtml(it.name) + '</strong><span class="dp-ac-sub">' + escapeHtml(it.sub) + '</span></span><span class="dp-ac-tag">' + escapeHtml(it.tag) + '</span></button>'
              ).join("");
          } catch (e) {
            if (myConcSeq !== dirConciergeSeq || (e && e.name === "AbortError")) return;
            toast("Concierge unavailable. Check connection.");
            btn.disabled = false;
            btn.innerHTML = origBtnHtml;
          } finally {
            if (shEl && shEl.parentNode) shEl.remove();
          }
        })();
        return;
      }
      const row = ev.target.closest("[data-dp-idx]");
      if (!row) return;
      const idx = parseInt(row.dataset.dpIdx, 10);
      const it = ($("dp-ac")._items || [])[idx];
      if (it && it.item) applyDirFieldPick(state.dirFocusField, it.item);
    });
  }
  if ($("dp-route-opts")){
    $("dp-route-opts").addEventListener("click", ev => {
      const btn = ev.target.closest("[data-route-opt]");
      if (!btn) return;
      ev.stopPropagation();
      const idx = parseInt(btn.dataset.routeOpt || "", 10);
      if (isFinite(idx) && typeof selectDirectionRouteOption === "function"){
        selectDirectionRouteOption(idx);
      }
    });
    $("dp-route-opts").addEventListener("keydown", ev => {
      const btns = Array.from($("dp-route-opts").querySelectorAll("[data-route-opt]"));
      if (btns.length < 2) return;
      const cur = btns.indexOf(document.activeElement);
      if (cur < 0) return;
      let next = -1;
      if (ev.key === "ArrowDown" || ev.key === "ArrowRight") next = (cur + 1) % btns.length;
      else if (ev.key === "ArrowUp" || ev.key === "ArrowLeft") next = (cur - 1 + btns.length) % btns.length;
      if (next >= 0){
        ev.preventDefault();
        const idx = parseInt(btns[next].dataset.routeOpt || "", 10);
        if (isFinite(idx) && typeof selectDirectionRouteOption === "function"){
          selectDirectionRouteOption(idx);
          const refreshed = $("dp-route-opts").querySelector('[data-route-opt="' + idx + '"]');
          if (refreshed) refreshed.focus();
        }
      }
    });
  }
  if ($("dp-locate-bar")){
    $("dp-locate-bar").addEventListener("click", ev => {
      const btn = ev.target.closest("[data-dploc]");
      if (!btn) return;
      const act = btn.dataset.dploc;
      if (act === "photo"){
        openScanModal("photo", { fromDirPicker: true });
      } else if (act === "qr"){
        openScanModal("qr", { fromDirPicker: true });
      } else if (act === "gps"){
        locateMyGps();
      } else if (act === "map"){
        state.dirFocusField = "from";
        closeDirPicker({ blur: true });
        renderDirectionsPanel();
        toast("Tap any shop or spot on the map to set your start");
      } else if (act === "edit"){
        if ($("dp-from-in")){
          $("dp-from-in").focus();
          openDirPicker("from", "");
        }
      }
    });
  }
  if ($("dp-from-clr")){
    $("dp-from-clr").addEventListener("mousedown", ev => ev.preventDefault());
    $("dp-from-clr").addEventListener("click", () => {
      if (state.activePanel !== "directions" && typeof setActiveMazePanel === "function") setActiveMazePanel("directions");
      clearDirectionsEndpoint("from", { openPicker: true, deferHeavy: true });
    });
  }
  if ($("dp-to-clr")){
    $("dp-to-clr").addEventListener("mousedown", ev => ev.preventDefault());
    $("dp-to-clr").addEventListener("click", () => {
      if (state.activePanel !== "directions" && typeof setActiveMazePanel === "function") setActiveMazePanel("directions");
      clearDirectionsEndpoint("to", { openPicker: true, deferHeavy: true });
    });
  }
  if ($("dp-top-collapse")){
    let _dpColTouchY = 0;
    let _dpColSwiped = false;
    $("dp-top-collapse").addEventListener("touchstart", ev => {
      _dpColSwiped = false;
      _dpColTouchY = (ev.touches && ev.touches[0]) ? ev.touches[0].clientY : 0;
    }, { passive: true });
    $("dp-top-collapse").addEventListener("touchmove", ev => {
      const y = (ev.touches && ev.touches[0]) ? ev.touches[0].clientY : 0;
      if (!_dpColSwiped && (_dpColTouchY - y) >= 22){
        _dpColSwiped = true;
        if (state.dirPickOpen){
          closeDirPicker({ blur: true });
          renderDirectionsPanel();
        } else {
          setDirTopCollapsed(true);
        }
      }
    }, { passive: true });
    $("dp-top-collapse").addEventListener("click", () => {
      if (_dpColSwiped){ _dpColSwiped = false; return; }
      if (state.dirPickOpen){
        closeDirPicker({ blur: true });
        renderDirectionsPanel();
      } else {
        setDirTopCollapsed(true);
      }
    });
  }
  if ($("dp-top-expand")){
    $("dp-top-expand").addEventListener("click", () => {
      setDirTopCollapsed(false);
    });
  }
  if ($("dp-top-mini-clr")){
    $("dp-top-mini-clr").addEventListener("click", () => {
      setDirTopCollapsed(false);
      if ($("dp-clear-route")) $("dp-clear-route").click();
    });
  }
  document.addEventListener("pointerdown", ev => {
    if (!state.dirPickOpen) return;
    if (ev.target.closest("#dp-nav-hdr, #dp-switch-search, #dp-switch-dir, #dp-from-row, #dp-to-row, #dp-scope-bar, #dp-ac, #dp-top-collapse, #dp-top-mini, #dp-mode-bar, #dp-close, #dp-swap, #dp-stops-bar, #dp-clear-route, #map, .istep-rm-txt, .istep-poi-ic, .istep-wing-lbl, .floor-dock, #rail-floor-wrap, #top-lang-wrap")) return;
    closeDirPicker({ blur: true });
    renderDirectionsPanel();
  });
  if ($("dp-stops-bar")) $("dp-stops-bar").addEventListener("click", ev => {
    const rmBtn = ev.target.closest("[data-rm-via]");
    if (rmBtn){
      const idx = parseInt(rmBtn.dataset.rmVia, 10);
      if (Array.isArray(state.dirViaStops) && idx >= 0 && idx < state.dirViaStops.length){
        const removed = state.dirViaStops.splice(idx, 1)[0];
        if (state.lastScan && state.savedTarget) computeDirectionsBetween(state.lastScan, state.savedTarget, { openPanel: true });
        else renderDirectionsPanel();
        toast("Removed stop: " + cleanLandmarkName(removed, "Stop"));
      }
    }
  });
  if ($("dp-timeline")) $("dp-timeline").addEventListener("keydown", ev => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    const flagStepBtn = ev.target && ev.target.closest && ev.target.closest("[data-dp-flag-step]");
    if (!flagStepBtn) return;
    ev.preventDefault();
    ev.stopPropagation();
    flagStepBtn.click();
  });
  if ($("dp-timeline")) $("dp-timeline").addEventListener("click", ev => {
    const flagStepBtn = ev.target.closest("[data-dp-flag-step]");
    if (flagStepBtn && typeof openFeedbackModal === "function"){
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ev.stopPropagation();
      const sIdx = parseInt(flagStepBtn.dataset.dpFlagStep, 10);
      const st = ($("dp-timeline")._steps || [])[sIdx];
      const routeLbl = (state.lastScan && state.savedTarget)
        ? (cleanLandmarkName(state.lastScan, "Start") + " -> " + cleanLandmarkName(state.savedTarget, "Destination"))
        : "";
      openFeedbackModal({
        spotLabel: (st && st.toPt && cleanLandmarkName(st.toPt, "")) || (st && st.title) || "",
        spotCode: (st && st.toPt && st.toPt.code) || (st && st.fromPt && st.fromPt.code) || "",
        floor: (st && (st.floor || st.destFloor)) || "",
        routeSummary: routeLbl,
        category: (st && (st.kind === "lift" || st.kind === "escalator")) ? "lift_outage" : "route_issue",
        stepContext: st ? {
          stepIndex: sIdx,
          stepTitle: st.title || "",
          edgeType: st.kind || "",
          fromCode: (st.fromPt && st.fromPt.code) || "",
          toCode: (st.toPt && st.toPt.code) || "",
          floor: st.floor || st.destFloor || ""
        } : null
      });
      return;
    }
    const pickOrigBtn = ev.target.closest("[data-dp-pick-origin-map]");
    if (pickOrigBtn){
      ev.preventDefault();
      ev.stopPropagation();
      state.dirFocusField = "from";
      closeDirPicker({ blur: true });
      toast("Tap any shop or spot on the map to set your start");
      return;
    }
    const payBtn = ev.target.closest("[data-dp-via-pay]");
    if (!payBtn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const ps = $("dp-timeline")._payStation;
    if (!ps || !ps.code || !state.lastScan || !state.savedTarget) return;
    const payPt = makeStandardPoint({ code: ps.code, lat: ps.lat, lon: ps.lon, floor: ps.floor || "U0", spot: ps.spot || "", note: ps.label || "Pay Station" });
    if (!payPt) return;
    if (!Array.isArray(state.dirViaStops)) state.dirViaStops = [];
    if (!state.dirViaStops.some(v => v && v.code === payPt.code)) state.dirViaStops.unshift(payPt);
    computeDirectionsBetween(state.lastScan, state.savedTarget, { openPanel: true });
    toast("💳 Added " + (ps.label || "Pay Station") + " on your way back to the car");
  }, true);
  if ($("dp-swap")) $("dp-swap").addEventListener("click", () => {
    closeDirPicker({ blur: true });
    const ch = getActiveRouteChain();
    const tripOriginSw = (ch && ch.stops && ch.stops.length >= 2) ? ch.stops[0] : null;
    const RS_SW = window.IndoorStepRouteSession;
    const sw = (RS_SW && typeof RS_SW.computeSwapEndpoints === "function")
      ? RS_SW.computeSwapEndpoints(tripOriginSw, state.lastScan, state.savedTarget, state.dirViaStops)
      : ((tripOriginSw || state.lastScan) && state.savedTarget
        ? { ok: true, nextFrom: Object.assign({}, state.savedTarget, { visitedVia: "manual" }), nextTo: Object.assign({}, tripOriginSw || state.lastScan, { visitedVia: "manual" }), nextVias: Array.isArray(state.dirViaStops) && state.dirViaStops.length > 1 ? state.dirViaStops.slice().reverse() : (state.dirViaStops || []) }
        : { ok: false });
    if (!sw.ok){ toast("Select both From and To before swapping"); return; }
    state.dirViaStops = sw.nextVias;
    computeDirectionsBetween(sw.nextFrom, sw.nextTo, { openPanel: true });
  });
  if ($("dp-stepfree")) $("dp-stepfree").addEventListener("change", e => {
    if (state.dirPickOpen) closeDirPicker({ blur: true });
    syncStepFreeToggles(e.target.checked, true);
  });
  if ($("dp-toggle-steps")) $("dp-toggle-steps").addEventListener("click", () => {
    setDirStepsExpanded(!state.dirStepsExpanded);
  });
  let dpSheetDraggedAt = 0;
  function bindDirSheetDrag(el){
    const sheet = $("dp-route-sheet");
    if (!el || !sheet) return;
    let startY = 0, lastDy = 0, dragging = false;
    el.addEventListener("touchstart", ev => {
      if (window.innerWidth >= 920 || !ev.touches || ev.touches.length !== 1) return;
      startY = ev.touches[0].clientY;
      lastDy = 0;
      dragging = true;
    }, { passive: true });
    el.addEventListener("touchmove", ev => {
      if (!dragging || !ev.touches || !ev.touches.length) return;
      lastDy = ev.touches[0].clientY - startY;
      if (Math.abs(lastDy) > 8){
        const clamped = Math.max(-70, Math.min(110, lastDy * 0.45));
        sheet.style.transition = "none";
        sheet.style.transform = "translate3d(0," + Math.round(clamped) + "px,0)";
      }
    }, { passive: true });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      sheet.style.transition = "";
      sheet.style.transform = "";
      if (Math.abs(lastDy) > 12){
        dpSheetDraggedAt = Date.now();
        if (lastDy < -30) setDirStepsExpanded(true);
        else if (lastDy > 34) setDirStepsExpanded(false);
      }
    };
    el.addEventListener("touchend", endDrag, { passive: true });
    el.addEventListener("touchcancel", endDrag, { passive: true });
  }
  bindDirSheetDrag($("dp-sheet-handle"));
  bindDirSheetDrag($("dp-summary"));
  if ($("dp-sheet-handle")) $("dp-sheet-handle").addEventListener("click", () => {
    if (Date.now() - dpSheetDraggedAt < 350) return;
    if (window.innerWidth < 920) setDirStepsExpanded(!state.dirStepsExpanded);
  });
  if ($("dp-summary")) $("dp-summary").addEventListener("click", () => {
    if (Date.now() - dpSheetDraggedAt < 350) return;
    if (window.innerWidth < 920 && (state.activePanel === "directions" || (typeof shouldDockDirectionsPanel === "function" && shouldDockDirectionsPanel()))){
      setDirStepsExpanded(!state.dirStepsExpanded);
    }
  });
  if ($("dp-floor-legs")) $("dp-floor-legs").addEventListener("click", ev => {
    const map = getMap();
    const card = ev.target.closest("[data-leg-idx]"); if (!card) return;
    const idx = parseInt(card.dataset.legIdx, 10);
    const legs = $("dp-floor-legs")._legs || [];
    const leg = legs[idx];
    if (!leg) return;
    state.dirSelStepIdx = -1;
    state.dirSelLegIdx = idx;
    const legBtns = Array.from($("dp-floor-legs").querySelectorAll(".dp-leg-card"));
    legBtns.forEach((b, bi) => {
      const act = bi === idx;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    if (leg.floor && getActiveIndoorPack()) setIndoorFloor(leg.floor);
    updateMapOverlays(false);
    const legCoords = Array.isArray(leg.pts)
      ? leg.pts.filter(p => p && isFinite(Number(p.lon)) && isFinite(Number(p.lat))).map(p => [Number(p.lon), Number(p.lat)])
      : [];
    if (legCoords.length >= 2 && typeof fitRouteBounds === "function"){
      fitRouteBounds(legCoords);
    } else if (legCoords.length === 1 && map && state.mapReady){
      map.easeTo({ center: legCoords[0], zoom: Math.max(map.getZoom(), 18.2), duration: 420 });
    }
  });
  if ($("dp-timeline")) $("dp-timeline").addEventListener("click", ev => {
    if (ev.target.closest("[data-dp-flag-step]")) return;
    const map = getMap();
    if (ev.target.closest("[data-dp-switch-fast]")){
      if (typeof syncStepFreeToggles === "function") syncStepFreeToggles(false, true);
      return;
    }
    const row = ev.target.closest("[data-tl-idx]"); if (!row) return;
    const idx = parseInt(row.dataset.tlIdx, 10);
    if (!isFinite(idx) || idx < 0){
      state.dirSelStepIdx = -1;
    } else {
      state.dirSelStepIdx = (state.dirSelStepIdx === idx) ? -1 : idx;
    }
    const fl = row.dataset.tlFl;
    if (fl && getActiveIndoorPack()) setIndoorFloor(fl);
    updateMapOverlays(false);
    // Center map cleanly on the highlighted step segment (midpoint of from -> to), or restore full route overview when deselected!
    const pts = buildRoutePointList();
    if (state.dirSelStepIdx < 0 && pts.length >= 2 && typeof fitRouteBounds === "function"){
      fitRouteBounds(pts.map(p => [p.lon, p.lat]));
    } else {
      const selStep = (state.dirSelStepIdx >= 0 && pts.length >= 2) ? buildGoogleMapsNavSteps(pts, state.savedTarget)[state.dirSelStepIdx] : null;
      const lat = selStep && selStep.fromPt && selStep.toPt
        ? ((selStep.fromPt.lat + selStep.toPt.lat) * 0.5)
        : parseFloat(row.dataset.tlLat);
      const lon = selStep && selStep.fromPt && selStep.toPt
        ? ((selStep.fromPt.lon + selStep.toPt.lon) * 0.5)
        : parseFloat(row.dataset.tlLon);
      if (map && state.mapReady && isFinite(lat) && isFinite(lon)){
        map.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 18.2), duration: 420 });
      }
    }
    renderDirectionsPanel();
  });
  const warmNav3dOnIntent = () => {
    if (typeof ensureNav3dLoaded === "function") ensureNav3dLoaded().catch(() => {});
  };
  if ($("dp-start")){
    $("dp-start").addEventListener("pointerdown", warmNav3dOnIntent, { passive: true });
    $("dp-start").addEventListener("click", () => {
      if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function"){
        DeviceOrientationEvent.requestPermission().catch(() => {});
      }
      const ch = getActiveRouteChain();
      if (state.savedTarget && (state.lastScan || (ch && ch.stops.length >= 2))) openWayfindModal();
    });
  }
  if ($("dp-preview-walk")){
    $("dp-preview-walk").addEventListener("pointerdown", warmNav3dOnIntent, { passive: true });
    $("dp-preview-walk").addEventListener("click", () => {
      if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function"){
        DeviceOrientationEvent.requestPermission().catch(() => {});
      }
      const ch = getActiveRouteChain();
      if (state.savedTarget && (state.lastScan || (ch && ch.stops.length >= 2))){
        openWayfindModal({ autoPreviewWalk: true });
      }
    });
  }
  if ($("dp-share")) $("dp-share").addEventListener("click", () => {
    openShareModal("link", { route: Boolean(buildActiveCombinedRoute()) });
  });
  if ($("dp-clear")) $("dp-clear").addEventListener("click", () => {
    clearSavedTarget();
    state.outdoorFootSegs = {};
    renderDirectionsPanel();
  });
    return {
      applyDirFieldPick,
      closeDirPicker,
      closeDirectionsPanel,
      computeDirectionsBetween,
      getAutoOriginForDirections,
      hasActiveNearbyRoute,
      itemDisplayName,
      makeStandardPoint,
      openDirPicker,
      openDirectionsPanel,
      renderDirAutocomplete,
      renderDirectionsPanel,
      renderRouteResumeBar,
      scheduleDirLiveGeocode,
      setActiveMazePanel,
      setDirStepsExpanded,
      shouldDockDirectionsPanel,
      switchDirectionsToSearch,
      syncDirClearBtns,
      syncDirModeTabs,
      syncDirScopeBar,
      syncDirectionsHeaderBackLabel,
      syncVisualViewportVars
    };
  }

  root.IndoorStepDirections = { init: initDirections };
})(typeof window !== "undefined" ? window : globalThis);
