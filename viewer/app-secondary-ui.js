// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Lazy Secondary UI Controllers (Level 2 Offline Streets Drawer,
 * Visitor Feedback + AI Sign Photo Assist, and 60-Min Live Meet Card).
 *
 * Extracted from web/app-main.js into the on-demand `extras.*.min.js` chunk
 * to cut ~32+ KB from initial core boot JS while keeping 100% identical UX.
 */
(function (root) {
  "use strict";

  function initSecondaryUI(deps) {
    const {
      $, CP, VUX, state, IS_KIOSK_MODE, IS_EMBED_MODE,
      getOffline, getMap, getOffDrag, getQr, getActiveIndoorPack, getActiveScopedPack,
      getDecodedPackSpots, ensureExtrasChunkLoaded,
      escapeHtml, fmtDist, copyText, toast, shortFloorTag, prettyFloorName,
      cleanLandmarkName, activeCode, appApiUrl, makeStandardPoint,
      activateOfflinePack, switchToLiveOnline, setLayer,
      closeSettingsModal, closeScanModal, closePinCard,
      renderLiveSafetyBanner, submitOrQueueFeedback, inferIssueCategoryFromText,
      buildConciergeRequestPayload, persistLastScan, setIndoorFloor,
      applyDirFieldPick, applyOptimalAreaRoute, computeDirectionsBetween,
      setDestinationFromItem, launchSharedPackById,
      resolveRoomIndoorStep, shortVenueLabel, floorNumApprox,
      retraceBackTo, setReturnAnchor, clearReturnAnchor, maybeShowPwaFullscreenBanner,
      setContinuousRotation, getTrust, getQrExportMeta, buildQrUrlAndPayload, getBrand,
      openScanModal, locateMyGps, getAllActiveAreaSpots, getAllActiveAreaGraphs, navOpts,
      resolveContainingPackForSegment, getEffectiveRoutingSafetyOpts,
      getEditableRouteStops, buildActiveCombinedRoute, stepBadgeNum, timeAgo,
      PACKS, setShareTab, estimateFloorElevationText, recordVisit, setFloorSelectValue, renderUI,
      ensureJsQrLoaded, handleScannedText, gatherScopedRouteSpotPool, getSearchRefPoint,
      scoreSearchMatch, calcSearchDistMeters, wantsNearest, parseScopedRouteCombinations,
      NEAR_FACILITIES, searchIntentOf, detectEmergencyQueryClient, hasKnownUserAnchor,
      renderConciergeMatchesDropdown, mergeRouteCombinations, isBroadCategoryOrIntentQuery, hideAC
    } = deps;

    const OFFLINE_REF = () => (typeof getOffline === "function" ? getOffline() : root.IndoorStepOffline) || null;

    // =========================================================================
    // 1. LEVEL 2 OFFLINE STREETS DRAWER CONTROLLER (1-CLICK CITY & COUNTRY!)
    // =========================================================================
    function getMobileOfflineTarget() {
      if (state.offlineTarget) return state.offlineTarget;
      if (state.enc) return { lat: state.lat, lon: state.lon, name: state.enc.anchor.name, anchorId: state.enc.anchor.id };
      return { lat: state.lat, lon: state.lon, name: "Selected Spot", anchorId: "CUSTOM" };
    }
    function getMobileOfflineCountry() {
      const OFFLINE = OFFLINE_REF();
      if (!OFFLINE || !OFFLINE.findCountryByCode) return null;
      if (state.selectedCountryCode) {
        const picked = OFFLINE.findCountryByCode(state.selectedCountryCode, CP);
        if (picked) return picked;
      }
      const curCC = state.enc && state.enc.anchor && state.enc.anchor.country;
      return (curCC && OFFLINE.findCountryByCode(curCC, CP)) || OFFLINE.findCountryByCode("GB", CP);
    }
    function updateAdvancedExtractLinks() {
      const OFFLINE = OFFLINE_REF();
      if (!OFFLINE) return;
      let name = "Region", bboxArr = null;
      if (state.offlineMode === "country") {
        const c = getMobileOfflineCountry();
        if (c) { name = c.name; bboxArr = c.bbox; }
      } else {
        const tgt = getMobileOfflineTarget();
        const b = OFFLINE.computeTilesForRadius(tgt.lat, tgt.lon, Math.max(15, state.selectedRadiusKm), 14).bbox;
        name = tgt.name;
        bboxArr = [b.minLon, b.minLat, b.maxLon, b.maxLat];
      }
      if (!bboxArr) return;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "region";
      if ($("pm-cli")) {
        $("pm-cli").textContent = "pmtiles extract https://build.protomaps.com/YYYYMMDD.pmtiles " + slug + ".pmtiles --bbox=" +
          bboxArr[0].toFixed(4) + "," + bboxArr[1].toFixed(4) + "," + bboxArr[2].toFixed(4) + "," + bboxArr[3].toFixed(4);
      }
      if ($("btn-bbbike-prefill") && OFFLINE.buildBBBikeUrl) {
        $("btn-bbbike-prefill").href = OFFLINE.buildBBBikeUrl(name, bboxArr);
        $("btn-bbbike-prefill").textContent = "Get Free Pre-Boxed .pmtiles for " + name + " on BBBike ↗";
      }
    }
    function updateCountryEstimates() {
      const OFFLINE = OFFLINE_REF();
      if (!OFFLINE || !OFFLINE.computeTilesForCountry) return;
      const c = getMobileOfflineCountry();
      if (!c) return;
      const ov = OFFLINE.computeTilesForCountry(c, "overview");
      const st = OFFLINE.computeTilesForCountry(c, "standard");
      const dt = OFFLINE.computeTilesForCountry(c, "detailed");
      const active = state.selectedCountryTier === "overview" ? ov : (state.selectedCountryTier === "detailed" ? dt : st);
      if ($("off-ctry-title")) $("off-ctry-title").textContent = "Save " + c.name + " (" + c.code + ") Offline Map";
      if ($("cest-ov")) $("cest-ov").textContent = "z" + ov.maxZoom + " · ~" + ov.estMB + " MB";
      if ($("cest-st")) $("cest-st").textContent = "z" + st.maxZoom + " · ~" + st.estMB + " MB";
      if ($("cest-dt")) $("cest-dt").textContent = "z" + dt.maxZoom + " · ~" + dt.estMB + " MB";
      if ($("btn-save-country")) $("btn-save-country").textContent = "⬇ Download " + c.name + " (" + active.detailLabel + " · ~" + active.estMB + " MB)";
      updateAdvancedExtractLinks();
    }
    function updateRadiusEstimates() {
      const OFFLINE = OFFLINE_REF();
      if (!OFFLINE) return;
      const tgt = getMobileOfflineTarget();
      if ($("off-city-title")) $("off-city-title").textContent = "Save " + tgt.name + " (" + tgt.anchorId + ") OpenStreetMap Streets";
      const e25 = OFFLINE.computeTilesForRadius(tgt.lat, tgt.lon, 2.5, 14);
      const e5 = OFFLINE.computeTilesForRadius(tgt.lat, tgt.lon, 5, 14);
      const e10 = OFFLINE.computeTilesForRadius(tgt.lat, tgt.lon, 10, 14);
      const e20 = OFFLINE.computeTilesForRadius(tgt.lat, tgt.lon, 20, 14);
      if ($("est-25")) $("est-25").textContent = "~" + e25.estMB + " MB";
      if ($("est-5")) $("est-5").textContent = "~" + e5.estMB + " MB";
      if ($("est-10")) $("est-10").textContent = "~" + e10.estMB + " MB";
      if ($("est-20")) $("est-20").textContent = "~" + e20.estMB + " MB";
      const warnBox = $("off-airport-warn");
      const warnTxt = $("off-airport-warn-txt");
      if (warnBox && warnTxt && isFinite(state.lat) && isFinite(state.lon)) {
        const distM = CP.haversineMeters(tgt.lat, tgt.lon, state.lat, state.lon);
        const radKm = state.selectedRadiusKm || 5;
        if (state.offlineTarget && isFinite(distM) && distM > radKm * 850) {
          warnTxt.textContent = "⚠ Your current pin is " + fmtDist(distM, { precision: 1 }) + " from " + tgt.name + " centre. A " + fmtDist(radKm * 1000, { precision: 0 }) + " city download may miss this site/airport!";
          warnBox.classList.add("show");
        } else {
          warnBox.classList.remove("show");
        }
      }
      updateCountryEstimates();
    }
    async function refreshOfflineUI() {
      const OFFLINE = OFFLINE_REF();
      if (!OFFLINE) return;
      updateRadiusEstimates();
      const est = await OFFLINE.getStorageEstimate();
      const packs = await OFFLINE.listPacks();
      try {
        if (packs.length > 0) localStorage.setItem("indoorstep_has_offline_packs", "1");
        else localStorage.removeItem("indoorstep_has_offline_packs");
      } catch (_) {}
      const badge = $("offline-badge");
      if (badge) {
        badge.textContent = String(packs.length);
        badge.classList.toggle("show", packs.length > 0);
      }
      if ($("btn-offline")) $("btn-offline").classList.toggle("saved", !!state.offlinePack);
      if ($("btn-return-live")) $("btn-return-live").style.display = (state.offlinePack && navigator.onLine !== false) ? "block" : "none";

      const freeStr = est.quota ? (" · " + OFFLINE.formatBytes(Math.max(0, est.quota - est.used)) + " free") : "";
      if ($("off-storage")) {
        $("off-storage").innerHTML =
          "<span><strong>" + OFFLINE.formatBytes(est.packBytes) + "</strong> offline maps (" + packs.length + ")" + freeStr + "</span>" +
          "<span>" + (est.hasOpfs ? "OPFS + Cache" : "IndexedDB + Cache") + (est.persisted ? " · Persisted" : "") + "</span>";
      }

      const listEl = $("off-pack-list");
      if (listEl) {
        if (!packs.length) {
          listEl.innerHTML =
            '<div class="empty-state-card">' +
              '<div class="empty-state-ic is-green" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 10 10"/><path d="M12 6v6l4 2"/><path d="M18 2v6h6"/></svg></div>' +
              '<div class="empty-state-title">No offline street maps yet</div>' +
              '<div class="empty-state-sub">Save a city or country above for airplane mode, underground tunnels, and zero-signal basements.</div>' +
            '</div>';
        } else {
          listEl.innerHTML = packs.map(p => {
            const isAct = state.offlinePack && state.offlinePack.id === p.id;
            const isPm = p.kind === "pmtiles";
            const isCtry = p.kind === "vector-country";
            const tag = isPm
              ? '<span class="pack-tag pm">PMTiles · ' + escapeHtml((p.backend || "idb").toUpperCase()) + "</span>"
              : (isCtry
                ? '<span class="pack-tag ctry">Country · z' + (p.maxZoom || 9) + "</span>"
                : '<span class="pack-tag">City · ' + escapeHtml(fmtDist((p.radiusKm || 5) * 1000, { precision: 0 })) + "</span>");
            const actTag = isAct ? '<span class="pack-tag on">Active Offline</span>' : "";
            return '<div class="pack-row' + (isAct ? " active-pack" : "") + '">' +
              '<div class="pack-meta"><div class="pack-name">' + escapeHtml(p.name) + '</div><div class="pack-sub">' + tag + actTag + OFFLINE.formatBytes(p.byteSize) + (p.tileCount ? (" · " + p.tileCount + " tiles") : "") + '</div></div>' +
              '<div class="pack-acts">' +
                '<button class="pack-btn open" type="button" data-open-pack="' + escapeHtml(p.id) + '">' + (isAct ? "Viewing" : "Open Offline") + "</button>" +
                '<button class="pack-btn del" type="button" data-del-pack="' + escapeHtml(p.id) + '" title="Delete">&times;</button>' +
              "</div></div>";
          }).join("");
        }
      }

      const cat = await OFFLINE.getConfiguredPMTilesCatalog();
      const catEl = $("pm-catalog");
      if (catEl) {
        if (cat && cat.length) {
          catEl.innerHTML = cat.map((item, idx) =>
            '<div class="pack-row" style="margin-bottom:6px"><div class="pack-meta"><div class="pack-name">' + escapeHtml(item.name) + '</div><div class="pack-sub">' + escapeHtml(item.sizeLabel || "Regional .pmtiles") + '</div></div>' +
            '<button class="pack-btn open" type="button" data-cat-idx="' + idx + '">Download</button></div>'
          ).join("");
          catEl._items = cat;
        } else {
          catEl.innerHTML = "";
        }
      }
    }
    function setProgressUI(active, pct, text) {
      if ($("off-prog-wrap")) $("off-prog-wrap").classList.toggle("show", active);
      if ($("btn-save-city")) $("btn-save-city").disabled = active;
      if ($("btn-save-country")) $("btn-save-country").disabled = active;
      if ($("btn-pm-url")) $("btn-pm-url").disabled = active;
      if (active) {
        if ($("off-prog-fill")) $("off-prog-fill").style.width = Math.max(4, pct || 0) + "%";
        if ($("off-prog-txt")) $("off-prog-txt").textContent = text || "Downloading...";
      }
    }
    if ($("off-close")) $("off-close").addEventListener("click", () => $("offline-modal").classList.remove("show"));
    if ($("offline-modal")) $("offline-modal").addEventListener("click", ev => { if (ev.target === $("offline-modal")) $("offline-modal").classList.remove("show"); });
    if ($("off-mode-seg")) {
      $("off-mode-seg").addEventListener("click", ev => {
        const b = ev.target.closest("button[data-om]"); if (!b) return;
        state.offlineMode = b.dataset.om;
        document.querySelectorAll("#off-mode-seg button").forEach(x => x.classList.toggle("active", x === b));
        $("off-pane-city").style.display = state.offlineMode === "city" ? "block" : "none";
        $("off-pane-country").style.display = state.offlineMode === "country" ? "block" : "none";
        updateAdvancedExtractLinks();
      });
    }
    if ($("ctry-tier-row")) {
      $("ctry-tier-row").addEventListener("click", ev => {
        const b = ev.target.closest("button[data-tier]"); if (!b) return;
        state.selectedCountryTier = b.dataset.tier;
        document.querySelectorAll("#ctry-tier-row button").forEach(x => x.classList.toggle("active", x === b));
        updateCountryEstimates();
      });
    }
    if ($("off-ctry-search")) {
      $("off-ctry-search").addEventListener("input", () => {
        const OFFLINE = OFFLINE_REF();
        const q = $("off-ctry-search").value.trim(), drop = $("off-ctry-drop");
        if (!OFFLINE || !OFFLINE.searchCountries || q.length < 1) { drop.classList.remove("show"); return; }
        const hits = OFFLINE.searchCountries(q, CP, 8);
        if (!hits.length) { drop.classList.remove("show"); return; }
        drop.innerHTML = hits.map((c, idx) =>
          '<button type="button" data-ci="' + idx + '"><span><strong>' + escapeHtml(c.name) + '</strong></span><code style="font-size:11px;color:var(--blue)">' + escapeHtml(c.code) + '</code></button>'
        ).join("");
        drop._hits = hits;
        drop.classList.add("show");
      });
      $("off-ctry-drop").addEventListener("click", ev => {
        const b = ev.target.closest("button[data-ci]"); if (!b) return;
        const c = ($("off-ctry-drop")._hits || [])[parseInt(b.dataset.ci, 10)];
        if (!c) return;
        state.selectedCountryCode = c.code;
        $("off-ctry-search").value = c.name;
        $("off-ctry-drop").classList.remove("show");
        updateCountryEstimates();
      });
    }
    if ($("off-ctry-chips")) {
      $("off-ctry-chips").addEventListener("click", ev => {
        const OFFLINE = OFFLINE_REF();
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.ccCur) {
          state.selectedCountryCode = null;
          if ($("off-ctry-search")) $("off-ctry-search").value = "";
        } else if (b.dataset.cc) {
          state.selectedCountryCode = b.dataset.cc;
          const found = OFFLINE && OFFLINE.findCountryByCode(b.dataset.cc, CP);
          if ($("off-ctry-search")) $("off-ctry-search").value = found ? found.name : b.dataset.cc;
        }
        if ($("off-ctry-drop")) $("off-ctry-drop").classList.remove("show");
        updateCountryEstimates();
      });
    }
    if ($("btn-save-country")) {
      $("btn-save-country").addEventListener("click", async () => {
        const OFFLINE = OFFLINE_REF();
        if (!OFFLINE || !OFFLINE.downloadCountryVectorPack) return;
        if (navigator.onLine === false) { toast("Connect to Wi-Fi / data first to download country tiles"); return; }
        const c = getMobileOfflineCountry();
        if (!c) { toast("Select a country first"); return; }
        const ctrl = new AbortController();
        state.downloadAbort = ctrl;
        setProgressUI(true, 4, "Preparing " + c.name + " OpenStreetMap tiles...");
        try {
          const pack = await OFFLINE.downloadCountryVectorPack({
            country: c,
            tier: state.selectedCountryTier
          }, p => {
            setProgressUI(true, p.pct, p.phase + " · " + OFFLINE.formatBytes(p.bytes));
          }, ctrl.signal);
          setProgressUI(false);
          state.downloadAbort = null;
          await refreshOfflineUI();
          toast("Saved " + pack.name + " (" + OFFLINE.formatBytes(pack.byteSize) + ") for Airplane Mode!");
        } catch (err) {
          setProgressUI(false);
          state.downloadAbort = null;
          if (err && err.name === "AbortError") toast("Download cancelled");
          else toast("Save failed: " + (err && err.message ? err.message : String(err)));
        }
      });
    }
    if ($("rad-row")) {
      $("rad-row").addEventListener("click", ev => {
        const b = ev.target.closest(".rad-btn"); if (!b) return;
        state.selectedRadiusKm = parseFloat(b.dataset.km) || 5;
        document.querySelectorAll("#rad-row .rad-btn").forEach(x => x.classList.toggle("active", x === b));
        updateRadiusEstimates();
      });
    }
    if ($("off-city-search")) {
      $("off-city-search").addEventListener("input", () => {
        const q = $("off-city-search").value.trim();
        const drop = $("off-city-drop");
        if (q.length < 2) { drop.classList.remove("show"); return; }
        const hits = CP.searchCities(q, 8);
        if (!hits.length) { drop.classList.remove("show"); return; }
        drop.innerHTML = hits.map((c, idx) =>
          '<button type="button" data-moi="' + idx + '"><span><strong>' + escapeHtml(c.name) + '</strong> <small style="color:var(--muted)">' + escapeHtml(c.country || "") + '</small></span><code style="font-size:11px;color:var(--blue)">' + escapeHtml(c.id) + '</code></button>'
        ).join("");
        drop._hits = hits;
        drop.classList.add("show");
      });
      $("off-city-drop").addEventListener("click", ev => {
        const b = ev.target.closest("button[data-moi]"); if (!b) return;
        const c = ($("off-city-drop")._hits || [])[parseInt(b.dataset.moi, 10)];
        if (!c) return;
        state.offlineTarget = { lat: c.lat, lon: c.lon, name: c.name, anchorId: c.id };
        $("off-city-search").value = c.name + (c.country ? (", " + c.country) : "");
        $("off-city-drop").classList.remove("show");
        updateRadiusEstimates();
      });
    }
    if ($("off-city-chips")) {
      $("off-city-chips").addEventListener("click", ev => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.cityCur) {
          state.offlineTarget = null;
          if ($("off-city-search")) $("off-city-search").value = "";
        } else if (b.dataset.clat) {
          state.offlineTarget = { lat: parseFloat(b.dataset.clat), lon: parseFloat(b.dataset.clon), name: b.dataset.cname, anchorId: b.dataset.cid };
          if ($("off-city-search")) $("off-city-search").value = b.dataset.cname;
        }
        if ($("off-city-drop")) $("off-city-drop").classList.remove("show");
        updateRadiusEstimates();
      });
    }
    if ($("btn-off-use-cur")) {
      $("btn-off-use-cur").addEventListener("click", () => {
        state.offlineTarget = null;
        if ($("off-city-search")) $("off-city-search").value = "";
        if ($("off-city-drop")) $("off-city-drop").classList.remove("show");
        updateRadiusEstimates();
        toast("Centered offline download on your current pin!");
      });
    }
    if ($("btn-copy-pm-cli")) {
      $("btn-copy-pm-cli").addEventListener("click", () => copyText($("pm-cli").textContent, "pmtiles extract CLI command"));
    }
    if ($("off-prog-cancel")) {
      $("off-prog-cancel").addEventListener("click", () => {
        if (state.downloadAbort) { state.downloadAbort.abort(); state.downloadAbort = null; }
      });
    }
    if ($("btn-return-live")) {
      $("btn-return-live").addEventListener("click", () => {
        $("offline-modal").classList.remove("show");
        switchToLiveOnline();
      });
    }
    if ($("btn-save-city")) {
      $("btn-save-city").addEventListener("click", async () => {
        const OFFLINE = OFFLINE_REF();
        if (!OFFLINE) return;
        if (navigator.onLine === false) { toast("Connect to Wi-Fi / data first to download streets"); return; }
        const ctrl = new AbortController();
        state.downloadAbort = ctrl;
        setProgressUI(true, 4, "Connecting to OpenFreeMap (OSM)...");
        try {
          const tgt = getMobileOfflineTarget();
          const pack = await OFFLINE.downloadCityVectorPack({
            lat: tgt.lat,
            lon: tgt.lon,
            radiusKm: state.selectedRadiusKm,
            name: tgt.name,
            anchorId: tgt.anchorId
          }, p => {
            setProgressUI(true, p.pct, p.phase + " · " + OFFLINE.formatBytes(p.bytes));
          }, ctrl.signal);
          setProgressUI(false);
          state.downloadAbort = null;
          await refreshOfflineUI();
          toast("Saved " + pack.name + " OpenStreetMap (" + OFFLINE.formatBytes(pack.byteSize) + ") for Airplane Mode!");
        } catch (err) {
          setProgressUI(false);
          state.downloadAbort = null;
          if (err && err.name === "AbortError") toast("Download cancelled");
          else toast("Save failed: " + (err && err.message ? err.message : String(err)));
        }
      });
    }
    if ($("off-pack-list")) {
      $("off-pack-list").addEventListener("click", async ev => {
        const OFFLINE = OFFLINE_REF();
        if (!OFFLINE) return;
        const openBtn = ev.target.closest("[data-open-pack]");
        if (openBtn) {
          const pack = await OFFLINE.getPackMeta(openBtn.dataset.openPack);
          if (pack) {
            $("offline-modal").classList.remove("show");
            await activateOfflinePack(pack, true);
          }
          return;
        }
        const delBtn = ev.target.closest("[data-del-pack]");
        if (delBtn) {
          const id = delBtn.dataset.delPack;
          await OFFLINE.deletePack(id);
          if (state.offlinePack && state.offlinePack.id === id) {
            state.offlinePack = null;
            if (navigator.onLine !== false) await switchToLiveOnline();
            else setLayer("radar");
          }
          await refreshOfflineUI();
          toast("Deleted offline map pack");
        }
      });
    }
    async function runPMTilesUrlDownload(url, opts) {
      const OFFLINE = OFFLINE_REF();
      if (!OFFLINE) return;
      const ctrl = new AbortController();
      state.downloadAbort = ctrl;
      setProgressUI(true, 5, "Downloading .pmtiles archive...");
      try {
        const pack = await OFFLINE.downloadPMTilesPack(url, opts || {}, p => {
          const lbl = p.total
            ? ("Downloading .pmtiles (" + p.pct + "%) · " + OFFLINE.formatBytes(p.bytes))
            : ("Downloading .pmtiles · " + OFFLINE.formatBytes(p.bytes));
          setProgressUI(true, p.total ? p.pct : 50, lbl);
        }, ctrl.signal);
        setProgressUI(false);
        state.downloadAbort = null;
        if ($("pm-url-in")) $("pm-url-in").value = "";
        await refreshOfflineUI();
        toast("Saved offline street map: " + pack.name + " (" + OFFLINE.formatBytes(pack.byteSize) + ")");
      } catch (err) {
        setProgressUI(false);
        state.downloadAbort = null;
        if (err && err.name === "AbortError") toast("Download cancelled");
        else toast(err && err.message ? err.message : "Offline street map download failed");
      }
    }
    if ($("btn-pm-url")) $("btn-pm-url").addEventListener("click", () => runPMTilesUrlDownload($("pm-url-in").value));
    if ($("pm-catalog")) {
      $("pm-catalog").addEventListener("click", ev => {
        const b = ev.target.closest("[data-cat-idx]"); if (!b) return;
        const item = ($("pm-catalog")._items || [])[parseInt(b.dataset.catIdx, 10)];
        if (item && item.url) runPMTilesUrlDownload(item.url, item);
      });
    }
    async function handleLocalPMTilesImport(file) {
      const OFFLINE = OFFLINE_REF();
      if (!file || !OFFLINE) return;
      setProgressUI(true, 45, "Saving " + file.name + " to OPFS...");
      try {
        const pack = await OFFLINE.importPMTilesFile(file);
        setProgressUI(false);
        await refreshOfflineUI();
        $("offline-modal").classList.remove("show");
        await activateOfflinePack(pack, true);
      } catch (err) {
        setProgressUI(false);
        toast(err && err.message ? err.message : "Could not import offline street map file");
      }
    }
    if ($("pm-dropzone")) {
      const dz = $("pm-dropzone");
      dz.addEventListener("click", () => $("pm-file-in").click());
      dz.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("pm-file-in").click(); } });
      dz.addEventListener("dragover", ev => { ev.preventDefault(); dz.classList.add("over"); });
      dz.addEventListener("dragleave", () => dz.classList.remove("over"));
      dz.addEventListener("drop", ev => {
        ev.preventDefault(); dz.classList.remove("over");
        const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (f) handleLocalPMTilesImport(f);
      });
    }
    if ($("pm-file-in")) {
      $("pm-file-in").addEventListener("change", ev => {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (file) handleLocalPMTilesImport(file);
      });
    }

    // =========================================================================
    // 2. VISITOR FEEDBACK & PHOTO-TO-LANDMARK "WHERE AM I?" ASSIST
    // =========================================================================
    let _fbFallbackCat = "other";
    let _fbCtx = null;
    let _fbStepContext = null;
    let _fbCorrectedPin = null;

    function renderFbPinChip() {
      const chip = $("fb-pin-chip");
      const txt = $("fb-pin-chip-txt");
      if (!chip || !txt) return;
      if (!_fbCorrectedPin) { chip.hidden = true; return; }
      const loc = _fbCorrectedPin.code || (_fbCorrectedPin.lat + ", " + _fbCorrectedPin.lon);
      const fl = _fbCorrectedPin.floor ? (" · " + shortFloorTag(_fbCorrectedPin.floor)) : "";
      txt.textContent = "📍 Actual spot pinned: " + loc + fl;
      chip.hidden = false;
    }
    function finishFeedbackPinPick(pin) {
      state.pickingFeedbackPin = false;
      document.body.classList.remove("picking-fb-pin");
      if ($("fb-pick-banner")) $("fb-pick-banner").hidden = true;
      if (pin) {
        _fbCorrectedPin = pin;
        renderFbPinChip();
        toast("✓ Actual spot pinned to report");
      }
      if ($("feedback-modal")) $("feedback-modal").classList.add("show");
      setTimeout(() => { if ($("fb-msg")) $("fb-msg").focus(); }, 60);
    }
    function openFeedbackModal(ctx) {
      const modal = $("feedback-modal");
      if (!modal) return;
      const pk = getActiveIndoorPack();
      const c = ctx || {};
      _fbCtx = c;
      _fbFallbackCat = c.category || "other";
      _fbStepContext = c.stepContext || null;
      _fbCorrectedPin = null;
      renderFbPinChip();
      const spotLbl = c.spotLabel || state.note || (state.savedTarget && state.savedTarget.note) || "";
      const ctxParts = [];
      if (pk && pk.name && !pk._statelessUrlPack) ctxParts.push("Venue: " + pk.name);
      if (_fbStepContext && _fbStepContext.stepTitle) {
        const sNum = isFinite(_fbStepContext.stepIndex) ? ("Step " + (_fbStepContext.stepIndex + 1) + ": ") : "Step: ";
        ctxParts.push(sNum + _fbStepContext.stepTitle);
      } else if (spotLbl) {
        ctxParts.push("Spot: " + spotLbl);
      }
      if (c.routeSummary) ctxParts.push("Route: " + c.routeSummary);
      const effFloor = c.floor || (_fbStepContext && _fbStepContext.floor) || state.indoorFloor || "";
      if (effFloor) ctxParts.push("Floor: " + shortFloorTag(effFloor));
      if ($("fb-ctx-lbl")) {
        $("fb-ctx-lbl").textContent = ctxParts.length
          ? (ctxParts.join(" · ") + ": sent directly to the venue operator inbox (zero tracking).")
          : "Help improve IndoorStep maps, floor layouts, and routing (zero cookies or tracking).";
      }
      if ($("fb-status")) { $("fb-status").textContent = ""; $("fb-status").className = "fb-st"; }
      if ($("fb-msg")) $("fb-msg").value = "";
      const fbMic = $("fb-mic-btn");
      if (fbMic) fbMic.hidden = !Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
      modal.classList.add("show");
      setTimeout(() => { if ($("fb-msg")) $("fb-msg").focus(); }, 60);
    }
    function closeFeedbackModal() {
      if (state.pickingFeedbackPin) {
        state.pickingFeedbackPin = false;
        document.body.classList.remove("picking-fb-pin");
        if ($("fb-pick-banner")) $("fb-pick-banner").hidden = true;
      }
      if ($("feedback-modal")) $("feedback-modal").classList.remove("show");
    }
    if ($("fb-close-x")) $("fb-close-x").addEventListener("click", closeFeedbackModal);
    if ($("fb-cancel")) $("fb-cancel").addEventListener("click", closeFeedbackModal);
    if ($("feedback-modal")) $("feedback-modal").addEventListener("click", ev => { if (ev.target === $("feedback-modal")) closeFeedbackModal(); });
    if ($("fb-pick-pin-btn")) $("fb-pick-pin-btn").addEventListener("click", () => {
      state.pickingFeedbackPin = true;
      if ($("feedback-modal")) $("feedback-modal").classList.remove("show");
      document.body.classList.add("picking-fb-pin");
      if ($("fb-pick-banner")) $("fb-pick-banner").hidden = false;
    });
    if ($("fb-pick-cancel")) $("fb-pick-cancel").addEventListener("click", () => finishFeedbackPinPick(null));
    if ($("fb-pin-clear")) $("fb-pin-clear").addEventListener("click", () => { _fbCorrectedPin = null; renderFbPinChip(); });

    const readImageDataUrl = (f) => new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(f);
      img.onload = () => {
        try {
          const sc = Math.min(1, 1024 / Math.max(img.width || 1, img.height || 1));
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(img.width * sc));
          cv.height = Math.max(1, Math.round(img.height * sc));
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          resolve(cv.toDataURL("image/jpeg", 0.78));
        } catch (err) { URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read image")); };
      img.src = url;
    });

    if ($("fb-photo-btn") && $("fb-photo-in")) {
      $("fb-photo-btn").addEventListener("click", () => $("fb-photo-in").click());
      $("fb-photo-in").addEventListener("change", async ev => {
        const f = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!f) return;
        const btn = $("fb-photo-btn");
        const stEl = $("fb-status");
        const origLbl = btn ? btn.innerHTML : "";
        if (btn) { btn.disabled = true; btn.textContent = "✨ Reading sign…"; }
        if (stEl) { stEl.className = "fb-st"; stEl.textContent = "Reading photo in memory (never stored)…"; }
        try {
          const dataUrl = await readImageDataUrl(f);
          const pk = getActiveIndoorPack();
          const resp = await fetch(appApiUrl("/v1/feedback/extract-photo"), {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({
              imageDataUrl: dataUrl,
              packId: (pk && pk.id && !pk._statelessUrlPack) ? pk.id : "general",
              venueName: (pk && pk.name) || "",
              spotLabel: (_fbCtx && _fbCtx.spotLabel) || state.note || "",
              floor: (_fbCtx && _fbCtx.floor) || state.indoorFloor || ""
            })
          });
          const j = await resp.json().catch(() => null);
          if (!resp.ok || !j || !j.ok || !j.summary) {
            if (stEl) { stEl.className = "fb-st err"; stEl.textContent = (j && j.error) || "Could not read photo. Please type or speak a quick note instead."; }
            return;
          }
          if ($("fb-msg")) {
            const cur = $("fb-msg").value.trim();
            $("fb-msg").value = cur ? (cur + "-" + j.summary) : j.summary;
            $("fb-msg").focus();
          }
          if (stEl) { stEl.className = "fb-st ok"; stEl.textContent = "✓ Sign read (photo discarded immediately). Review and tap Send Report."; }
        } catch (_) {
          if (stEl) { stEl.className = "fb-st err"; stEl.textContent = "Could not process photo. Please type a quick note instead."; }
        } finally {
          if (btn) { btn.disabled = false; btn.innerHTML = origLbl; }
        }
      });
    }
    if ($("fb-mic-btn")) {
      const fbMicBtn = $("fb-mic-btn");
      fbMicBtn.addEventListener("click", () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        const ta = $("fb-msg");
        if (!SR || !ta) return;
        if (fbMicBtn._rec) { try { fbMicBtn._rec.stop(); } catch (_) {} fbMicBtn._rec = null; fbMicBtn.classList.remove("listening"); return; }
        const rec = new SR();
        fbMicBtn._rec = rec;
        rec.lang = navigator.language || "en-GB";
        rec.interimResults = true;
        fbMicBtn.classList.add("listening");
        rec.onresult = (rev) => {
          let t = "";
          for (let i = 0; i < rev.results.length; i++) t += rev.results[i][0].transcript;
          ta.value = t.trim();
        };
        rec.onend = () => { fbMicBtn._rec = null; fbMicBtn.classList.remove("listening"); };
        rec.onerror = () => { fbMicBtn._rec = null; fbMicBtn.classList.remove("listening"); };
        try { rec.start(); } catch (_) { fbMicBtn._rec = null; fbMicBtn.classList.remove("listening"); }
      });
    }
    if ($("fb-form")) {
      $("fb-form").addEventListener("submit", async ev => {
        ev.preventDefault();
        const msg = ($("fb-msg") && $("fb-msg").value || "").trim();
        const email = ($("fb-email") && $("fb-email").value || "").trim();
        const stEl = $("fb-status");
        const subBtn = $("fb-submit");
        if (msg.length < 3) {
          if (stEl) { stEl.className = "fb-st err"; stEl.textContent = "Please enter at least 3 characters."; }
          return;
        }
        const pk = getActiveIndoorPack();
        const useHostedPack = Boolean(pk && pk.id && !pk._statelessUrlPack);
        const url = useHostedPack
          ? appApiUrl("/v1/packs/" + encodeURIComponent(pk.id) + "/feedback")
          : appApiUrl("/v1/feedback");
        const routeSummary = (_fbCtx && _fbCtx.routeSummary) || ((state.lastScan && state.savedTarget)
          ? (cleanLandmarkName(state.lastScan, "Start") + " -> " + cleanLandmarkName(state.savedTarget, "Destination"))
          : "");
        const inferredCat = inferIssueCategoryFromText(msg, _fbFallbackCat);
        if (subBtn) { subBtn.disabled = true; subBtn.textContent = "Sending..."; }
        try {
          const out = await submitOrQueueFeedback(url, {
            packId: useHostedPack ? pk.id : "general",
            packName: (useHostedPack && pk.name) ? pk.name : "General IndoorStep App",
            category: inferredCat,
            spotCode: (_fbCtx && _fbCtx.spotCode) || activeCode() || "",
            spotLabel: (_fbCtx && _fbCtx.spotLabel) || state.note || (state.savedTarget && state.savedTarget.note) || "",
            floor: (_fbCtx && _fbCtx.floor) || (_fbCorrectedPin && _fbCorrectedPin.floor) || state.indoorFloor || "",
            routeSummary,
            message: msg,
            correctedPin: _fbCorrectedPin || undefined,
            stepContext: _fbStepContext || undefined,
            contactEmail: email || undefined,
            source: _fbStepContext ? "step_report" : (IS_KIOSK_MODE ? "kiosk" : (IS_EMBED_MODE ? "embed" : "app"))
          });
          if (!out.ok) {
            if (stEl) { stEl.className = "fb-st err"; stEl.textContent = out.error || "Could not submit report."; }
            return;
          }
          if (out.data && pk && Array.isArray(out.data.crowdWarnings) && out.data.crowdWarnings.length) {
            pk._crowdWarnings = out.data.crowdWarnings;
            renderLiveSafetyBanner(pk);
          }
          if (out.queued) {
            if (stEl) { stEl.className = "fb-st ok"; stEl.textContent = "✓ Saved offline. Will auto-send when back online."; }
            toast("✓ Report saved offline. Will auto-send when online");
          } else {
            if (stEl) { stEl.className = "fb-st ok"; stEl.textContent = "✓ Thank you! Your report has been sent to the venue operator."; }
            toast("✓ Feedback sent. Thank you!");
          }
          setTimeout(closeFeedbackModal, 1100);
        } finally {
          if (subBtn) { subBtn.disabled = false; subBtn.textContent = "Send Report"; }
        }
      });
    }

    // Photo-to-Landmark "Where Am I?" Assist inside Scan Modal
    async function handleScanAiPhotoFile(f) {
      if (!f) return;
      const pk = getActiveIndoorPack() || state.indoorPack;
      const resBox = $("scan-ai-results");
      if (!pk || !resBox) return;
      resBox.style.display = "block";
      resBox.innerHTML = '<strong>&#x2728; Analyzing nearest sign in memory (photo never stored)&hellip;</strong>';
      try {
        const dataUrl = await readImageDataUrl(f);
        const photoPayload = buildConciergeRequestPayload("", pk);
        const resp = await fetch(appApiUrl("/v1/ai/locate-photo"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: dataUrl,
            floorHint: state.indoorFloor || "",
            vpreview: photoPayload.vpreview,
            packId: photoPayload.packId,
            pack: photoPayload.pack
          })
        });
        const j = await resp.json().catch(() => null);
        if (!resp.ok || !j || !j.ok) {
          resBox.innerHTML = '<span style="color:#991B1B">' + escapeHtml((j && j.error) || "Could not match sign photo.") + '</span>';
          return;
        }
        if (!Array.isArray(j.matches) || !j.matches.length) {
          resBox.innerHTML = 'No matching shopfront or corridor sign detected in <strong>' + escapeHtml(pk.name) + '</strong>. Try stepping closer to a sign or scan a QR plaque.';
          return;
        }
        resBox._matches = j.matches;
        resBox.innerHTML =
          '<div style="font-weight:800;color:#4C1D95;margin-bottom:4px">&#x1F4CD; Matched nearby sign' + (j.detectedSignText ? (' (“' + escapeHtml(j.detectedSignText) + '”)') : '') + ':</div>' +
          (j.orientationHint ? ('<div style="font-size:11.3px;color:#5B21B6;margin-bottom:5px">&#x1F9ED; ' + escapeHtml(j.orientationHint) + '</div>') : '') +
          j.matches.map((m, idx) =>
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 0;border-top:1px solid rgba(91,33,182,.14)">' +
              '<div><strong>' + escapeHtml(m.label) + '</strong> <span style="opacity:.7">(' + escapeHtml(shortFloorTag(m.floor || "U0")) + ')</span><div style="font-size:11px;color:var(--muted)">' + escapeHtml(m.reason || "") + '</div></div>' +
              '<button type="button" class="off-cta prim" data-ai-anchor-idx="' + idx + '" style="padding:5px 9px;font-size:11.5px;width:auto">&#x2713; I&rsquo;m Here</button>' +
            '</div>'
          ).join("");
      } catch (err) {
        resBox.innerHTML = '<span style="color:#991B1B">' + escapeHtml(err && err.message || "Photo locate failed") + '</span>';
      }
    }
    if ($("scan-ai-results")) {
      $("scan-ai-results").addEventListener("click", ev => {
        const btn = ev.target.closest("[data-ai-anchor-idx]");
        if (!btn) return;
        const idx = parseInt(btn.dataset.aiAnchorIdx, 10);
        const m = ($("scan-ai-results")._matches || [])[idx];
        if (!m) return;
        if (typeof closeScanModal === "function") closeScanModal();
        const anchorItem = {
          code: m.code, urlCode: m.code, lat: m.lat, lon: m.lon,
          floor: m.floor || "U0", spot: "", note: m.label,
          visitedVia: "photo-ai", anchoredAt: Date.now()
        };
        state.lastScan = anchorItem;
        if (typeof persistLastScan === "function") persistLastScan();
        if (m.floor && getActiveIndoorPack()) setIndoorFloor(m.floor);
        const map = typeof getMap === "function" ? getMap() : null;
        if (map && state.mapReady && isFinite(m.lat) && isFinite(m.lon)) map.easeTo({ center: [m.lon, m.lat], zoom: 19, duration: 450 });
        if (state.dirScanForFrom && typeof applyDirFieldPick === "function") {
          state.dirScanForFrom = false;
          applyDirFieldPick("from", anchorItem);
          toast("📍 Anchored near " + m.label + " (Floor " + shortFloorTag(m.floor || "U0") + ")");
        } else if (state.savedTarget && typeof applyOptimalAreaRoute === "function") {
          applyOptimalAreaRoute(anchorItem, state.savedTarget, true, false);
          toast("📍 Anchored near " + m.label + ": guiding you now!");
        } else {
          toast("📍 Anchored near " + m.label + " (Floor " + shortFloorTag(m.floor || "U0") + "). Pick a destination to start 3D Guide!");
        }
      });
    }

    // =========================================================================
    // 3. ZERO-LOGIN EPHEMERAL 60-MIN "MEET IN THE MIDDLE" LIVE FLOOR PIN
    // =========================================================================
    const liveMeetState = { roomId: "", hostToken: "", slot: "b", room: null, shareUrl: "", pollTimer: null };
    let liveMeetRetries = 0;

    function stopLiveMeetPoll() {
      if (liveMeetState.pollTimer) { clearInterval(liveMeetState.pollTimer); liveMeetState.pollTimer = null; }
    }
    function getCurrentPinPayloadForMeet() {
      const code = activeCode() || (state.lastScan && state.lastScan.code) || "";
      const lat = isFinite(state.lat) ? state.lat : (state.lastScan && state.lastScan.lat);
      const lon = isFinite(state.lon) ? state.lon : (state.lastScan && state.lastScan.lon);
      const floor = (state.enc && state.enc.floor) || state.floor || state.indoorFloor || (state.lastScan && state.lastScan.floor) || "U0";
      const label = state.note || state.spot || (state.lastScan && cleanLandmarkName(state.lastScan, "")) || "My Floor Pin";
      if (!code || !isFinite(lat) || !isFinite(lon)) return null;
      return { code, lat, lon, floor, label };
    }
    function renderLiveMeetCard() {
      const card = $("meet-live-card"), bodyEl = $("mlc-body"), actsEl = $("mlc-acts"), ttlEl = $("mlc-ttl");
      if (!card || !bodyEl || !actsEl) return;
      const rm = liveMeetState.room;
      if (!rm) { card.hidden = true; return; }
      const remMin = Math.max(1, Math.ceil((Number(rm.remainingSec) || 0) / 60));
      if (ttlEl) ttlEl.textContent = remMin + "m left";
      const a = rm.participants && rm.participants.a;
      const b = rm.participants && rm.participants.b;
      const pk = (typeof getActiveScopedPack === "function" ? getActiveScopedPack() : null) || getActiveIndoorPack();
      const decSp = (pk && Array.isArray(pk.spots)) ? getDecodedPackSpots(pk) : [];
      const midSpot = (a && b && VUX && typeof VUX.findMeetInTheMiddleSpot === "function")
        ? VUX.findMeetInTheMiddleSpot(a, b, decSp)
        : null;

      let html = "";
      if (a) html += '<div class="mlc-row"><strong>' + escapeHtml(a.alias || "Friend A") + '</strong> &middot; ' + escapeHtml(prettyFloorName(a.floor)) + '<div style="opacity:.82">' + escapeHtml(a.label) + '</div></div>';
      if (b) html += '<div class="mlc-row"><strong>' + escapeHtml(b.alias || "Friend B") + '</strong> &middot; ' + escapeHtml(prettyFloorName(b.floor)) + '<div style="opacity:.82">' + escapeHtml(b.label) + '</div></div>';
      else html += '<div class="mlc-row" style="opacity:.8">Waiting for your friend to open the link and tap <strong>Pin My Floor</strong>&hellip;</div>';
      if (midSpot) {
        html += '<div class="mlc-mid">&#x1F3AF; Best Meet Spot: ' + escapeHtml(midSpot.label) + ' (' + escapeHtml(prettyFloorName(midSpot.floor)) + ')<div style="font-weight:500;font-size:11.3px;margin-top:2px">' + escapeHtml(fmtDist(midSpot.distFromAM)) + ' from ' + escapeHtml((a && a.alias) || "Friend A") + ' &middot; ' + escapeHtml(fmtDist(midSpot.distFromBM)) + ' from ' + escapeHtml((b && b.alias) || "Friend B") + '</div></div>';
      }
      bodyEl.innerHTML = html;

      const acts = [];
      if (liveMeetState.shareUrl) {
        acts.push('<button type="button" class="mlc-btn prim" data-mlc-act="copy">&#x1F4CB; Copy Link</button>');
        acts.push('<button type="button" class="mlc-btn" data-mlc-act="wa">&#x1F4AC; WhatsApp</button>');
      }
      acts.push('<button type="button" class="mlc-btn" data-mlc-act="pin">&#x1F4CD; ' + (liveMeetState.slot === "a" ? "Update My Floor" : (b ? "Update My Floor" : "Pin My Floor")) + '</button>');
      if (midSpot) {
        card._midSpot = midSpot;
        acts.push('<button type="button" class="mlc-btn go" data-mlc-act="go-mid">&#x1F6B6; Walk to Meet</button>');
      } else if (a && liveMeetState.slot === "b") {
        acts.push('<button type="button" class="mlc-btn go" data-mlc-act="go-a">&#x1F6B6; Walk to ' + escapeHtml(a.alias || "Friend") + '</button>');
      }
      actsEl.innerHTML = acts.join("");
      card.hidden = false;
    }
    function retryLiveMeetLater(roomId) {
      if (liveMeetRetries++ >= 5) return;
      setTimeout(() => { if (!liveMeetState.pollTimer) loadLiveMeetRoom(roomId, false); }, 20000);
    }
    async function loadLiveMeetRoom(roomId, silent, slotOverride) {
      if (!roomId) return;
      if (slotOverride) liveMeetState.slot = slotOverride;
      try {
        const resp = await fetch(appApiUrl("/v1/meet/" + encodeURIComponent(roomId)), { cache: "no-store" });
        const j = await resp.json().catch(() => null);
        if (!resp.ok || !j || !j.ok) {
          const ended = resp.status === 404 || resp.status === 410;
          if (!ended) {
            if (!silent && !liveMeetRetries) toast((j && j.error) || "Could not load Live Meet room");
            if (!liveMeetState.pollTimer && !silent) retryLiveMeetLater(roomId);
            return;
          }
          stopLiveMeetPoll();
          const wasOpen = $("meet-live-card") && !$("meet-live-card").hidden;
          if (wasOpen) $("meet-live-card").hidden = true;
          if (!silent || wasOpen) toast((j && j.error) || "Meet link expired (60-min auto-delete)");
          return;
        }
        liveMeetState.roomId = roomId;
        liveMeetState.room = j.room;
        const qPk = j.room && j.room.packId ? ("&packId=" + encodeURIComponent(j.room.packId)) : "";
        liveMeetState.shareUrl = location.origin + "/app.html?meet=" + encodeURIComponent(roomId) + qPk;
        if (!liveMeetState.hostToken) {
          try {
            const savedTok = sessionStorage.getItem("istep_meet_host_" + roomId);
            if (savedTok) { liveMeetState.hostToken = savedTok; liveMeetState.slot = "a"; }
          } catch (_) {}
        }
        renderLiveMeetCard();
        const curActPk = (typeof getActiveScopedPack === "function" ? getActiveScopedPack() : null) || getActiveIndoorPack();
        if (j.room && j.room.packId && (!curActPk || curActPk.id !== j.room.packId) && liveMeetState._loadedPackForRoom !== roomId && typeof launchSharedPackById === "function") {
          liveMeetState._loadedPackForRoom = roomId;
          launchSharedPackById(j.room.packId, { fromBoot: true }).then(() => { renderLiveMeetCard(); }).catch(() => {});
        }
        if (!liveMeetState.pollTimer) {
          liveMeetState.pollTimer = setInterval(() => {
            if (liveMeetState.roomId && $("meet-live-card") && !$("meet-live-card").hidden) loadLiveMeetRoom(liveMeetState.roomId, true);
          }, 20000);
        }
      } catch (_) {
        if (!silent && !liveMeetRetries) toast("Could not load Live Meet room");
        if (!liveMeetState.pollTimer && !silent) retryLiveMeetLater(roomId);
      }
    }
    async function createLiveMeetRoom() {
      const pin = getCurrentPinPayloadForMeet();
      if (!pin) { toast("Tap a floor or spot on the map first"); return; }
      const pk = (typeof getActiveScopedPack === "function" ? getActiveScopedPack() : null) || getActiveIndoorPack();
      try {
        const resp = await fetch(appApiUrl("/v1/meet"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ packId: (pk && pk.id) || "", packName: (pk && pk.name) || "", pin: Object.assign({}, pin, { alias: "Me" }) })
        });
        const j = await resp.json().catch(() => null);
        if (!resp.ok || !j || !j.ok) { toast((j && j.error) || "Could not start Live Meet"); return; }
        liveMeetState.roomId = j.room.roomId;
        liveMeetState.hostToken = j.hostToken || "";
        liveMeetState.slot = "a";
        liveMeetState.room = j.room;
        liveMeetState.shareUrl = j.shareUrl || (location.origin + (j.sharePath || ""));
        if (liveMeetState.hostToken) {
          try { sessionStorage.setItem("istep_meet_host_" + j.room.roomId, liveMeetState.hostToken); } catch (_) {}
        }
        if (typeof closePinCard === "function") closePinCard();
        renderLiveMeetCard();
        if (navigator.clipboard && navigator.clipboard.writeText && liveMeetState.shareUrl) {
          navigator.clipboard.writeText(liveMeetState.shareUrl).catch(() => {});
        }
        toast("🤝 60-min Live Meet link copied. Share with your friend!");
        stopLiveMeetPoll();
        liveMeetState.pollTimer = setInterval(() => {
          if (liveMeetState.roomId && $("meet-live-card") && !$("meet-live-card").hidden) loadLiveMeetRoom(liveMeetState.roomId, true);
        }, 20000);
      } catch (_) {
        toast("Live Meet requires an internet connection");
      }
    }
    async function pinMyFloorInMeetRoom() {
      if (!liveMeetState.roomId) return;
      const pin = getCurrentPinPayloadForMeet();
      if (!pin) { toast("Tap your current spot on the map first"); return; }
      try {
        const resp = await fetch(appApiUrl("/v1/meet/" + encodeURIComponent(liveMeetState.roomId) + "/pin"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            slot: liveMeetState.slot,
            hostToken: liveMeetState.slot === "a" ? liveMeetState.hostToken : undefined,
            pin: Object.assign({}, pin, { alias: liveMeetState.slot === "a" ? "Me" : "Friend" })
          })
        });
        const j = await resp.json().catch(() => null);
        if (!resp.ok || !j || !j.ok) { toast((j && j.error) || "Could not update floor pin"); return; }
        liveMeetState.room = j.room;
        renderLiveMeetCard();
        toast("📍 Updated your floor pin (" + prettyFloorName(pin.floor) + ")");
      } catch (_) {
        toast("Could not update floor pin");
      }
    }
    if ($("mlc-refresh")) $("mlc-refresh").addEventListener("click", () => { loadLiveMeetRoom(liveMeetState.roomId, false); });
    if ($("mlc-close")) $("mlc-close").addEventListener("click", () => { stopLiveMeetPoll(); if ($("meet-live-card")) $("meet-live-card").hidden = true; });
    if ($("meet-live-card")) $("meet-live-card").addEventListener("click", ev => {
      const b = ev.target.closest("[data-mlc-act]");
      if (!b) return;
      const act = b.dataset.mlcAct;
      if (act === "copy" && liveMeetState.shareUrl) { copyText(liveMeetState.shareUrl, "Live Meet link"); return; }
      if (act === "wa" && liveMeetState.shareUrl) {
        const msg = "Let's meet indoors! Open this 60-min zero-login IndoorStep link and tap 'Pin My Floor' to find the best spot between us: " + liveMeetState.shareUrl;
        window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank", "noopener");
        return;
      }
      if (act === "pin") { pinMyFloorInMeetRoom(); return; }
      if (act === "go-mid" || act === "go-a") {
        const rm = liveMeetState.room;
        const targetRaw = act === "go-mid" ? $("meet-live-card")._midSpot : (rm && rm.participants && rm.participants.a);
        if (!targetRaw || !isFinite(targetRaw.lat) || !isFinite(targetRaw.lon)) return;
        const tCode = targetRaw.code || CP.encode(targetRaw.lat, targetRaw.lon, { floor: targetRaw.floor || "U0" }).code;
        const destPt = makeStandardPoint({ code: tCode, lat: targetRaw.lat, lon: targetRaw.lon, floor: targetRaw.floor || "U0", note: targetRaw.label || "Meeting Point" });
        const fromPt = state.lastScan || (getCurrentPinPayloadForMeet() ? makeStandardPoint(getCurrentPinPayloadForMeet()) : null);
        if (destPt && fromPt && typeof computeDirectionsBetween === "function") {
          computeDirectionsBetween(fromPt, destPt, { openPanel: true });
          toast("🚶 Routing to " + (destPt.note || "Meeting Point"));
        } else if (destPt) {
          setDestinationFromItem(destPt, true);
        }
      }
    });

    // =========================================================================
    // 4. ENHANCED CAR SAVER MODAL (Bay Note + 24h Local Photo + Pay Station)
    // =========================================================================
    let _carDraftAnchor = null;
    let _carFloorPickedExplicitly = false;
    function collectVenueCarParkOptions(pack){
      const out = [];
      const seen = new Set();
      if (!pack) return out;
      const addOpt = (label, code, lat, lon, floor, spot) => {
        if (!code || !isFinite(lat) || !isFinite(lon)) return;
        const k = String(label || "").toLowerCase().trim() + "|" + String(floor || "U0").toUpperCase();
        if (seen.has(k)) return;
        seen.add(k);
        out.push({ label, code, lat, lon, floor: String(floor || "U0").toUpperCase(), spot: spot || "" });
      };
      const isRealParkingChoice = (cat, lbl) => {
        const c = String(cat || "").toLowerCase();
        const l = String(lbl || "");
        if (/^(?:lift|passenger_lift|elevator|escalator|stairs|ramp|toilet|restroom|accessible_toilet|entrance|exit|shop|dining|cafe|service)$/.test(c)) return false;
        if (/\b(?:lift|lifts|elevator|escalator|stairs|pay\s*station|payment|kiosk|machine|toilet|restroom)\b/i.test(l)) return false;
        return c === "parking" || /\b(?:car\s*park|parking|multi[- ]?storey|garage)\b/i.test(l);
      };
      if (Array.isArray(pack.indoorFloors)){
        for (const fl of pack.indoorFloors){
          for (const rm of (fl.rooms || [])){
            if (!rm || !rm.name) continue;
            if (!isRealParkingChoice(rm.category, rm.name)) continue;
            const rp = resolveRoomIndoorStep(rm, fl);
            if (rp) addOpt(rm.name, rp.code, rp.lat, rp.lon, rp.floor || fl.floor || "U0", rp.spot || "");
          }
        }
      }
      for (const sp of (pack.spots || [])){
        if (!sp || !sp.code || !isFinite(sp.lat) || !isFinite(sp.lon)) continue;
        const lbl = sp.label || sp.spot || "";
        if (!isRealParkingChoice(sp.category, lbl)) continue;
        addOpt(lbl, sp.code, sp.lat, sp.lon, sp.floor || "U0", sp.spot || "");
      }
      out.sort((a, b) => {
        const aCarPk = /\bcar\s*park|multi[- ]?storey|garage\b/i.test(a.label) ? 0 : 1;
        const bCarPk = /\bcar\s*park|multi[- ]?storey|garage\b/i.test(b.label) ? 0 : 1;
        return aCarPk - bCarPk || a.label.length - b.label.length;
      });
      return out.slice(0, 6);
    }
    function parseFloorFromBayNote(bayNote){
      const s = String(bayNote || "").trim();
      if (!s) return "";
      const bM = s.match(/\b(?:basement|b|p-|level\s*-|fl(?:oor)?\s*-)\s*(\d)\b/i);
      if (bM && /^(?:b|basement|p-|level\s*-|fl)/i.test(bM[0]) && !/\bbay\b/i.test(bM[0])) return "D" + bM[1];
      if (/\b(?:ground|gf|level\s*0|floor\s*0|fl\s*g)\b/i.test(s)) return "U0";
      const uM = s.match(/\b(?:level|floor|fl|deck|storey|p)\s*([0-9])\b/i);
      if (uM) return uM[1] === "0" ? "U0" : ("U" + uM[1]);
      return "";
    }
    function syncCarSaverDraftMeta(){
      if (!_carDraftAnchor) return;
      const flLbl = _carDraftAnchor.floor ? prettyFloorName(_carDraftAnchor.floor) : "Ground";
      if ($("car-spot-meta")){
        $("car-spot-meta").textContent = cleanLandmarkName(_carDraftAnchor, "Parked Car") + " · " + flLbl;
      }
    }
    function renderCarParkAndFloorPickers(pack, curPinFallback){
      const pkBox = $("car-park-picks"), flBox = $("car-fl-picks");
      const opts = collectVenueCarParkOptions(pack);
      if (pkBox){
        if (opts.length){
          const allOpts = opts.slice();
          if (curPinFallback && curPinFallback.code && !allOpts.some(o => o.code === curPinFallback.code)){
            allOpts.push({ label: "📍 Current Spot (" + cleanLandmarkName(curPinFallback, "Here").slice(0, 18) + ")", code: curPinFallback.code, lat: curPinFallback.lat, lon: curPinFallback.lon, floor: curPinFallback.floor || "U0", spot: curPinFallback.spot || "", _isHere: true });
          }
          pkBox._opts = allOpts;
          pkBox.innerHTML = '<div class="car-pick-lbl">Car Park / Deck</div><div class="car-pick-row">' +
            allOpts.map((op, i) => {
              const act = _carDraftAnchor && _carDraftAnchor.code === op.code;
              const hasFlInLbl = /(?:level|floor|fl\b|deck)\s*(?:g|0|[1-9]\d?|b\d)|\b(?:lower|upper)\s+mall\b/i.test(op.label || "");
              const flTag = (op._isHere || hasFlInLbl) ? "" : (" · " + shortFloorTag(op.floor));
              return '<button type="button" class="car-pick-chip' + (act ? ' active' : '') + '" data-car-park-idx="' + i + '">' + escapeHtml(op.label) + escapeHtml(flTag) + '</button>';
            }).join("") + '</div>';
          pkBox.hidden = false;
        } else {
          pkBox._opts = [];
          pkBox.innerHTML = "";
          pkBox.hidden = true;
        }
      }
      if (flBox){
        const curFl = String((_carDraftAnchor && _carDraftAnchor.floor) || "U0").toUpperCase();
        let flChoices = [];
        if (pack && Array.isArray(pack.indoorFloors) && pack.indoorFloors.length){
          const seenFl = new Set();
          const sortedFls = pack.indoorFloors.slice().sort((a, b) => floorNumApprox(a && a.floor) - floorNumApprox(b && b.floor));
          for (const flObj of sortedFls){
            const fc = String((flObj && flObj.floor) || "").toUpperCase().trim();
            if (!fc || seenFl.has(fc)) continue;
            seenFl.add(fc);
            flChoices.push({ code: fc, lbl: (flObj.shortLabel && String(flObj.shortLabel).trim()) || shortFloorTag(fc) });
          }
          if (curFl && !seenFl.has(curFl)){
            flChoices.push({ code: curFl, lbl: shortFloorTag(curFl) });
            flChoices.sort((a, b) => floorNumApprox(a.code) - floorNumApprox(b.code));
          }
        }
        if (!flChoices.length){
          flChoices = [
            { code: "D2", lbl: "B2" }, { code: "D1", lbl: "B1" }, { code: "U0", lbl: "G" },
            { code: "U1", lbl: "1" }, { code: "U2", lbl: "2" }, { code: "U3", lbl: "3" }, { code: "U4", lbl: "4" }
          ];
        }
        flBox.innerHTML = '<div class="car-pick-lbl">Parking Level / Floor</div><div class="car-pick-row">' +
          flChoices.map(fc => '<button type="button" class="car-pick-chip' + (curFl === fc.code ? ' active' : '') + '" data-car-fl="' + fc.code + '">' + escapeHtml(fc.lbl) + '</button>').join("") +
          '</div>';
        flBox.hidden = false;
      }
    }
    function renderCarPhotoPreview(){
      const prev = $("car-photo-preview"), img = $("car-photo-img"), ttl = $("car-photo-ttl"), btn = $("car-photo-btn");
      const sWrap = $("car-saved-photo-wrap"), sImg = $("car-saved-photo-img"), sTtl = $("car-saved-photo-ttl");
      const ph = VUX && typeof VUX.loadCarPhoto === "function" ? VUX.loadCarPhoto() : null;
      if (prev){
        if (ph && ph.dataUrl){
          if (img) img.src = ph.dataUrl;
          if (ttl) ttl.textContent = "Local only · auto-clears in ~" + ph.expiresInHrs + "h";
          prev.hidden = false;
          if (btn) btn.textContent = "📷 Replace Pillar Photo";
        } else {
          prev.hidden = true;
          if (img) img.removeAttribute("src");
          if (btn) btn.textContent = "📷 Add Pillar Photo";
        }
      }
      if (sWrap){
        if (ph && ph.dataUrl){
          if (sImg) sImg.src = ph.dataUrl;
          if (sTtl) sTtl.textContent = "Local only · auto-clears in ~" + ph.expiresInHrs + "h";
          sWrap.hidden = false;
        } else {
          sWrap.hidden = true;
          if (sImg) sImg.removeAttribute("src");
        }
      }
    }
    function findActivePayStationForCar(anchorFallback){
      const pk = getActiveIndoorPack();
      if (!VUX || typeof VUX.findNearestPayStation !== "function" || !pk || !Array.isArray(pk.spots)) return null;
      return VUX.findNearestPayStation(state.lastScan || anchorFallback, getDecodedPackSpots(pk));
    }
    function openCarSaverModal(opts){
      const modal = $("car-saver-modal");
      if (!modal) return;
      const o = opts || {};
      const hasSaved = Boolean(state.returnAnchor && state.returnAnchor.code);
      const savedViewEl = $("car-saved-view");
      const editFormEl = $("car-edit-form");
      const titleEl = $("car-modal-title");
      const pk = getActiveScopedPack() || getActiveIndoorPack();
      const savedIsNearPack = Boolean(hasSaved && (
        !pk || !pk.center || !isFinite(pk.center.lat) || !isFinite(pk.center.lon) ||
        !isFinite(state.returnAnchor.lat) || !isFinite(state.returnAnchor.lon) ||
        CP.haversineMeters(state.returnAnchor.lat, state.returnAnchor.lon, pk.center.lat, pk.center.lon) <= 3000
      ));
      const showSavedMode = Boolean(hasSaved && savedIsNearPack && o.viewSaved && !o.forceNew && !o.forceHere && o.mode !== "edit");
      if (showSavedMode && savedViewEl && editFormEl){
        const ra = state.returnAnchor;
        const raFlLbl = ra.floor ? prettyFloorName(ra.floor) : "Ground";
        if (titleEl) titleEl.textContent = "My Parked Car";
        if ($("car-saved-meta")){
          const titleTxt = ra.bayNote || cleanLandmarkName(ra, "My Parked Car");
          const deckTxt = (ra.deckLabel && ra.deckLabel !== titleTxt) ? ra.deckLabel : ((pk && pk.name) ? shortVenueLabel(pk) : "Saved Parking");
          $("car-saved-meta").innerHTML = '<strong>' + escapeHtml(titleTxt) + '</strong><div style="font-size:11.4px;opacity:.82;margin-top:2px">' + escapeHtml(deckTxt) + ' · ' + escapeHtml(raFlLbl) + '</div>';
        }
        renderCarPhotoPreview();
        const paySt = findActivePayStationForCar(ra);
        const payPrim = $("car-walk-pay-prim");
        if (payPrim){
          payPrim._payStation = paySt;
          payPrim.hidden = !Boolean(paySt);
        }
        savedViewEl.hidden = false;
        editFormEl.hidden = true;
        modal.classList.add("show");
        return;
      }

      if (savedViewEl) savedViewEl.hidden = true;
      if (editFormEl) editFormEl.hidden = false;
      if (titleEl) titleEl.textContent = (o.mode === "edit" && savedIsNearPack) ? "Edit Saved Car" : "Remember My Car";
      _carFloorPickedExplicitly = false;
      const useExisting = Boolean((o.editExisting || o.mode === "edit") && savedIsNearPack && !o.forceHere);
      const pinFl = (state.enc && state.enc.floor) || state.floor || state.indoorFloor || "U0";
      const curPin = (state.enc && state.enc.code && isFinite(state.lat) && isFinite(state.lon))
        ? makeStandardPoint({ code: state.enc.code, lat: state.lat, lon: state.lon, floor: pinFl, spot: "", note: state.note || "Current Spot", category: "parking" })
        : null;
      const parkOpts = collectVenueCarParkOptions(pk);
      const curPinIsPark = Boolean(curPin && /\b(?:car\s*park|parking|multi[- ]?storey|garage|bay|deck)\b/i.test(curPin.note || ""));
      const defaultPark = (!useExisting && !o.forceHere && !curPinIsPark && parkOpts.length)
        ? makeStandardPoint({ code: parkOpts[0].code, lat: parkOpts[0].lat, lon: parkOpts[0].lon, floor: parkOpts[0].floor, spot: "", note: parkOpts[0].label, category: "parking" })
        : null;
      _carDraftAnchor = useExisting
        ? Object.assign({}, state.returnAnchor)
        : (o.forceHere ? (curPin || state.lastScan) : (defaultPark || curPin || state.lastScan || (savedIsNearPack ? state.returnAnchor : null) || null));
      if (!_carDraftAnchor || !_carDraftAnchor.code){
        toast("Tap your parking spot on the map first");
        return;
      }
      syncCarSaverDraftMeta();
      renderCarParkAndFloorPickers(pk, curPin || state.lastScan);
      if ($("car-bay-in")){
        // NEVER prefill raw 7-char internal code slugs like "ENTRANC" or "ORIENTA"!
        $("car-bay-in").value = (useExisting && state.returnAnchor && state.returnAnchor.bayNote)
          ? state.returnAnchor.bayNote
          : "";
      }
      renderCarPhotoPreview();
      const qRow = $("car-quick-row"), payBtn = $("car-walk-pay");
      if (qRow) qRow.hidden = !savedIsNearPack;
      if (payBtn){
        const paySt = findActivePayStationForCar(_carDraftAnchor);
        payBtn._payStation = paySt;
        payBtn.hidden = !Boolean(savedIsNearPack && paySt);
      }
      modal.classList.add("show");
    }
    function closeCarSaverModal(){
      if ($("car-saver-modal")) $("car-saver-modal").classList.remove("show");
    }
    if ($("car-close-x")) $("car-close-x").addEventListener("click", closeCarSaverModal);
    if ($("car-saver-modal")) $("car-saver-modal").addEventListener("click", ev => { if (ev.target === $("car-saver-modal")) closeCarSaverModal(); });
    if ($("car-park-picks")) $("car-park-picks").addEventListener("click", ev => {
      const b = ev.target.closest("[data-car-park-idx]");
      if (!b) return;
      const op = ($("car-park-picks")._opts || [])[parseInt(b.dataset.carParkIdx, 10)];
      if (!op) return;
      _carDraftAnchor = makeStandardPoint({ code: op.code, lat: op.lat, lon: op.lon, floor: op.floor || "U0", spot: "", note: op._isHere ? op.label.replace(/^📍\s*Current Spot\s*\(|\)$/g, "") : op.label, category: "parking" });
      syncCarSaverDraftMeta();
      renderCarParkAndFloorPickers(getActiveScopedPack() || getActiveIndoorPack(), state.lastScan);
    });
    if ($("car-fl-picks")) $("car-fl-picks").addEventListener("click", ev => {
      const b = ev.target.closest("[data-car-fl]");
      if (!b || !_carDraftAnchor) return;
      const flCode = b.dataset.carFl || "U0";
      _carFloorPickedExplicitly = true;
      const reEnc = CP.encode(_carDraftAnchor.lat, _carDraftAnchor.lon, { floor: flCode, spot: _carDraftAnchor.spot || "" });
      _carDraftAnchor = Object.assign({}, _carDraftAnchor, { floor: flCode, code: reEnc.code, urlCode: reEnc.urlCode || reEnc.code });
      syncCarSaverDraftMeta();
      $("car-fl-picks").querySelectorAll("[data-car-fl]").forEach(el => el.classList.toggle("active", el.dataset.carFl === flCode));
    });
    if ($("car-bay-in")) $("car-bay-in").addEventListener("input", () => {
      if (_carFloorPickedExplicitly || !_carDraftAnchor) return;
      const parsedFl = parseFloorFromBayNote($("car-bay-in").value || "");
      if (parsedFl && parsedFl !== String(_carDraftAnchor.floor || "").toUpperCase()){
        const reEnc = CP.encode(_carDraftAnchor.lat, _carDraftAnchor.lon, { floor: parsedFl, spot: _carDraftAnchor.spot || "" });
        _carDraftAnchor = Object.assign({}, _carDraftAnchor, { floor: parsedFl, code: reEnc.code, urlCode: reEnc.urlCode || reEnc.code });
        syncCarSaverDraftMeta();
        if ($("car-fl-picks")){
          const hasChip = Boolean($("car-fl-picks").querySelector('[data-car-fl="' + parsedFl + '"]'));
          if (!hasChip) renderCarParkAndFloorPickers(getActiveScopedPack() || getActiveIndoorPack(), state.lastScan);
          else $("car-fl-picks").querySelectorAll("[data-car-fl]").forEach(el => el.classList.toggle("active", el.dataset.carFl === parsedFl));
        }
      }
    });
    if ($("car-walk-primary")) $("car-walk-primary").addEventListener("click", () => {
      closeCarSaverModal();
      if (state.returnAnchor) retraceBackTo(state.returnAnchor);
    });
    if ($("car-walk-pay-prim")) $("car-walk-pay-prim").addEventListener("click", () => {
      const ps = $("car-walk-pay-prim")._payStation;
      closeCarSaverModal();
      if (!state.returnAnchor) return;
      const fromHere = state.lastScan || (activeCode() ? makeStandardPoint({ code: activeCode(), lat: state.lat, lon: state.lon, floor: state.floor || state.indoorFloor || "U0", note: state.note || "Here" }) : null);
      if (ps && ps.code && fromHere){
        const payPt = makeStandardPoint({ code: ps.code, lat: ps.lat, lon: ps.lon, floor: ps.floor || "U0", spot: ps.spot || "", note: ps.label || "Pay Station" });
        state.dirViaStops = payPt ? [payPt] : [];
        computeDirectionsBetween(fromHere, state.returnAnchor, { openPanel: true });
        toast("💳 Routing via " + (ps.label || "Pay Station") + " to your car");
      } else {
        retraceBackTo(state.returnAnchor);
      }
    });
    if ($("car-mode-edit-btn")) $("car-mode-edit-btn").addEventListener("click", () => openCarSaverModal({ mode: "edit", editExisting: true, viewSaved: false }));
    if ($("car-mode-move-btn")) $("car-mode-move-btn").addEventListener("click", () => openCarSaverModal({ forceHere: true, viewSaved: false }));
    if ($("car-clear-prim")) $("car-clear-prim").addEventListener("click", () => {
      clearReturnAnchor();
      closeCarSaverModal();
      toast("Cleared saved car location");
    });
    if ($("car-photo-btn") && $("car-photo-in")){
      $("car-photo-btn").addEventListener("click", () => $("car-photo-in").click());
      $("car-photo-in").addEventListener("change", async ev => {
        const f = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!f || !VUX || typeof VUX.compressImageFileToDataUrl !== "function") return;
        try {
          const dataUrl = await VUX.compressImageFileToDataUrl(f, 480, 0.68);
          if (VUX.saveCarPhoto(dataUrl)){
            renderCarPhotoPreview();
            toast("📷 Pillar photo saved locally (never uploaded · 24h auto-clear)");
          } else {
            toast("Could not save photo in browser storage");
          }
        } catch (_) {
          toast("Could not read image");
        }
      });
    }
    if ($("car-photo-del")) $("car-photo-del").addEventListener("click", () => {
      if (VUX && typeof VUX.clearCarPhoto === "function") VUX.clearCarPhoto();
      renderCarPhotoPreview();
      toast("Removed local pillar photo");
    });
    if ($("car-save-btn")) $("car-save-btn").addEventListener("click", () => {
      if (!_carDraftAnchor || !_carDraftAnchor.code) return;
      const bayNote = ($("car-bay-in") && $("car-bay-in").value || "").trim().slice(0, 64);
      let finalAnchor = Object.assign({}, _carDraftAnchor, { category: "parking" });
      if (!_carFloorPickedExplicitly && bayNote){
        const parsedFl = parseFloorFromBayNote(bayNote);
        if (parsedFl && parsedFl !== String(finalAnchor.floor || "").toUpperCase()){
          const reEnc = CP.encode(finalAnchor.lat, finalAnchor.lon, { floor: parsedFl, spot: finalAnchor.spot || "" });
          finalAnchor = Object.assign({}, finalAnchor, { floor: parsedFl, code: reEnc.code, urlCode: reEnc.urlCode || reEnc.code });
        }
      }
      const baseNote = finalAnchor.note || "My Parked Car";
      const lbl = bayNote ? ("Car · " + bayNote) : (/park|car|bay|deck|garage/i.test(baseNote) ? baseNote : ("My Parked Car" + (baseNote ? (" · " + baseNote) : "")));
      setReturnAnchor(finalAnchor, lbl, "manual", { bayNote, deckLabel: baseNote });
      closeCarSaverModal();
      toast("🚗 Car saved" + (bayNote ? (": " + bayNote) : "") + ": tap anytime to walk back!");
      if (typeof maybeShowPwaFullscreenBanner === "function") maybeShowPwaFullscreenBanner("car");
    });
    if ($("car-walk-now")) $("car-walk-now").addEventListener("click", () => {
      closeCarSaverModal();
      if (state.returnAnchor) retraceBackTo(state.returnAnchor);
    });
    if ($("car-walk-pay")) $("car-walk-pay").addEventListener("click", () => {
      const ps = $("car-walk-pay")._payStation;
      closeCarSaverModal();
      if (!state.returnAnchor) return;
      const fromHere = state.lastScan || (activeCode() ? makeStandardPoint({ code: activeCode(), lat: state.lat, lon: state.lon, floor: state.floor || state.indoorFloor || "U0", note: state.note || "Here" }) : null);
      if (ps && ps.code && fromHere){
        const payPt = makeStandardPoint({ code: ps.code, lat: ps.lat, lon: ps.lon, floor: ps.floor || "U0", spot: ps.spot || "", note: ps.label || "Pay Station" });
        state.dirViaStops = payPt ? [payPt] : [];
        computeDirectionsBetween(fromHere, state.returnAnchor, { openPanel: true });
        toast("💳 Routing via " + (ps.label || "Pay Station") + " to your car");
      } else {
        retraceBackTo(state.returnAnchor);
      }
    });
    if ($("car-clear-btn")) $("car-clear-btn").addEventListener("click", () => {
      clearReturnAnchor();
      closeCarSaverModal();
      toast("Cleared saved car location");
    });

    async function exportSavedCarCardPng() {
      const ra = state.returnAnchor;
      if (!ra || !ra.code || !VUX || typeof VUX.renderSavedCarCardCanvas !== "function") {
        toast("Save your parked car spot first");
        return;
      }
      const pk = (typeof getActiveScopedPack === "function" ? getActiveScopedPack() : null) || getActiveIndoorPack();
      const qPack = (pk && pk.id) ? ("&packId=" + encodeURIComponent(pk.id)) : "";
      const retUrl = location.origin + "/app.html?pin=" + encodeURIComponent(ra.urlCode || ra.code) + qPack;
      const qrMod = typeof getQr === "function" ? getQr() : null;
      const qrSvg = (qrMod && typeof qrMod.makeSvg === "function") ? qrMod.makeSvg(retUrl) : "";
      const photoObj = typeof VUX.loadCarPhoto === "function" ? VUX.loadCarPhoto() : null;
      try {
        const cv = await VUX.renderSavedCarCardCanvas({
          code: ra.code,
          floorLabel: ra.floor ? prettyFloorName(ra.floor) : "Ground Floor",
          bayNote: ra.bayNote || cleanLandmarkName(ra, "My Parked Car"),
          deckLabel: ra.deckLabel || "",
          venueName: (pk && pk.name) ? shortVenueLabel(pk) : "",
          qrSvgString: qrSvg,
          photoDataUrl: photoObj ? photoObj.dataUrl : ""
        });
        const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
        if (!blob) { toast("Could not generate PNG card"); return; }
        const fileName = "indoorstep-parked-car.png";
        if (navigator.share && typeof File !== "undefined") {
          const f = new File([blob], fileName, { type: "image/png" });
          if (!navigator.canShare || navigator.canShare({ files: [f] })) {
            try {
              await navigator.share({ title: "My Parked Car. IndoorStep", text: "IndoorStep Code: " + ra.code, files: [f] });
              toast("🖼 Saved Car Card shared ✓");
              return;
            } catch (shareErr) {
              if (shareErr && shareErr.name === "AbortError") return;
            }
          }
        }
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
        toast("🖼 Offline Parked Car Card PNG downloaded ✓");
      } catch (_e) {
        toast("Could not export Parked Car Card PNG");
      }
    }

    // =========================================================================
    // 5. DRAGGABLE DIALOGS & STANDALONE COMPASS MODAL CONTROLLER
    // =========================================================================
    function makeDialogDraggable(card, handle){
      if (!card || !handle) return { reset: () => {} };
      let dx = 0, dy = 0, startX = 0, startY = 0, baseX = 0, baseY = 0, dragging = false;
      let limMinX = -9999, limMaxX = 9999, limMinY = -9999, limMaxY = 9999;
      const apply = () => {
        card.style.transform = (dx === 0 && dy === 0) ? "" : ("translate3d(" + Math.round(dx) + "px," + Math.round(dy) + "px,0)");
      };
      const reset = () => { dx = 0; dy = 0; card.classList.remove("is-dragging"); apply(); };
      handle.addEventListener("dblclick", ev => { if (!ev.target.closest("button,a,input,select")) reset(); });
      handle.addEventListener("pointerdown", ev => {
        if ((ev.button !== 0 && ev.pointerType === "mouse") || ev.target.closest("button,a,input,select") || card.classList.contains("is-3d-expanded")) return;
        dragging = true; startX = ev.clientX; startY = ev.clientY; baseX = dx; baseY = dy;
        const r = card.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
        limMinX = baseX - (r.right - 80); limMaxX = baseX + (vw - r.left - 80);
        limMinY = baseY - (r.top - 8); limMaxY = baseY + (vh - r.top - 56);
        card.classList.add("is-dragging");
        try { handle.setPointerCapture(ev.pointerId); } catch (_) {}
        ev.preventDefault();
      });
      handle.addEventListener("pointermove", ev => {
        if (!dragging) return;
        dx = Math.max(limMinX, Math.min(limMaxX, baseX + (ev.clientX - startX)));
        dy = Math.max(limMinY, Math.min(limMaxY, baseY + (ev.clientY - startY)));
        apply();
      });
      const endDrag = ev => {
        if (!dragging) return;
        dragging = false; card.classList.remove("is-dragging");
        try { if (ev && ev.pointerId !== undefined) handle.releasePointerCapture(ev.pointerId); } catch (_) {}
      };
      handle.addEventListener("pointerup", endDrag);
      handle.addEventListener("pointercancel", endDrag);
      return { reset };
    }
    const _drags = {
      off: makeDialogDraggable($("off-card"), $("off-drag-head")),
      dir: makeDialogDraggable($("dir-card"), $("dir-drag-head")),
      hist: makeDialogDraggable($("hist-card"), $("hist-drag-head")),
      scan: makeDialogDraggable($("scan-card"), $("scan-drag-head"))
    };
    function resetDialogDrag(key){ if (_drags[key]) _drags[key].reset(); }
    function updateCompassModal(){
      if (!$("compass-modal") || !$("compass-modal").classList.contains("show") || !state.enc) return;
      const goal = state.savedTarget || { code: activeCode(), lat: state.enc.center.lat, lon: state.enc.center.lon, anchorName: state.enc.anchor.name, note: state.note };
      $("cmp-target").textContent = "Destination: " + (goal.note ? (goal.note + " (" + goal.code + ")") : goal.code);
      if (state.userLat === null || state.userLon === null) return;
      const d = CP.haversineMeters(state.userLat, state.userLon, goal.lat, goal.lon);
      const p1 = state.userLat * Math.PI / 180, p2 = goal.lat * Math.PI / 180;
      const dl = CP.wrapDeltaLon(goal.lon - state.userLon) * Math.PI / 180;
      const brg = (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * 180 / Math.PI + 360) % 360;
      const rel = Number.isFinite(state.heading) ? (((brg - state.heading) % 360 + 360) % 360) : brg;
      if (typeof setContinuousRotation === "function") setContinuousRotation($("cmp-arrow"), rel);
      else if ($("cmp-arrow")) $("cmp-arrow").style.transform = "rotate(" + rel.toFixed(1) + "deg)";
      $("cmp-dist").textContent = fmtDist(d);
      $("cmp-hint").textContent = "Bearing " + Math.round(brg) + "° · Outdoor GPS (indoors/basements use Scan QR)";
    }
    function startCompassGpsWatch(){
      if (!navigator.geolocation || state.watchId !== null) return;
      state.watchId = navigator.geolocation.watchPosition(p => {
        state.userLat = p.coords.latitude; state.userLon = p.coords.longitude;
        const spdOk = !Number.isFinite(p.coords.speed) || p.coords.speed >= 0.5;
        if (!state.hasCompass && Number.isFinite(p.coords.heading) && p.coords.heading >= 0 && spdOk){
          state.heading = ((p.coords.heading % 360) + 360) % 360;
        }
        updateCompassModal();
      }, () => {}, { enableHighAccuracy: true });
    }

    async function renderQrCardPngBlob(){
      const TRUST = (typeof getTrust === "function" ? getTrust() : root.IndoorStepTrust) || null;
      if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (_e) {} }
      return new Promise((resolve, reject) => {
        const svgEl = $("qr-box") && $("qr-box").querySelector("svg");
        if (!svgEl) return reject(new Error("QR not ready"));
        const m = getQrExportMeta();
        const svgXml = new XMLSerializer().serializeToString(svgEl);
        const svgUrl = URL.createObjectURL(new Blob([svgXml], { type: "image/svg+xml;charset=utf-8" }));
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(svgUrl);
          const W = 900, H = 1140;
          const c = document.createElement("canvas");
          c.width = W; c.height = H;
          const ctx = c.getContext("2d");
          const bw = m.thermal;
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, W, H);
          ctx.strokeStyle = bw ? "#000000" : "#181A17";
          ctx.lineWidth = 10;
          ctx.strokeRect(24, 24, W - 48, H - 48);
          ctx.fillStyle = bw ? "#000000" : "#181A17";
          ctx.fillRect(24, 24, W - 48, 116);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = "800 36px 'Lato','Source Sans 3', Helvetica, Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("INDOORSTEP  ·  SCAN FOR EXACT SPOT", W / 2, 78);
          ctx.fillStyle = bw ? "#FFFFFF" : "#7FD5B0";
          ctx.font = "600 22px 'Lato','Source Sans 3', Helvetica, Arial, sans-serif";
          ctx.fillText(bw ? "203 DPI THERMAL SHIPPING / DOOR LABEL" : "100% OFFLINE · OPENS GOOGLE / APPLE MAPS & 3D GUIDE", W / 2, 116);
          const qrSize = 550;
          const qrX = (W - qrSize) / 2, qrY = 176;
          if (TRUST && TRUST.drawTamperFrameOnCanvas && !bw) {
            TRUST.drawTamperFrameOnCanvas(ctx, qrX, qrY, qrSize, { thermal: bw, verified: Boolean(state.plaqueTrust && state.plaqueTrust.status === "verified") });
          }
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, qrX, qrY, qrSize, qrSize);
          ctx.fillStyle = bw ? "#000000" : "#14533C";
          const codeFont = m.code.length > 26 ? 28 : (m.code.length > 18 ? 38 : 48);
          ctx.font = "800 " + codeFont + "px 'Source Code Pro', Consolas, Menlo, 'DejaVu Sans Mono', monospace";
          ctx.fillText(m.code, W / 2, 804, W - 110);
          const badgeParts = [];
          if (m.floor) badgeParts.push("FLOOR " + m.floor);
          if (m.spot) badgeParts.push("SIGN " + m.spot);
          if (m.note) badgeParts.push(m.note);
          if (badgeParts.length){
            const bTxt = badgeParts.join("  ·  ");
            ctx.fillStyle = bw ? "#000000" : "#C93B2B";
            ctx.fillRect(72, 832, W - 144, 62);
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "800 28px 'Lato','Source Sans 3', Helvetica, Arial, sans-serif";
            ctx.fillText(bTxt, W / 2, 873, W - 180);
          }
          ctx.fillStyle = bw ? "#000000" : "#334155";
          ctx.font = "600 23px 'Lato','Source Sans 3', Helvetica, Arial, sans-serif";
          ctx.fillText(m.subtitle, W / 2, badgeParts.length ? 940 : 882, W - 110);
          ctx.fillStyle = bw ? "#000000" : "#676D65";
          ctx.font = "600 19px 'Source Code Pro', Consolas, Menlo, 'DejaVu Sans Mono', monospace";
          ctx.fillText(m.url, W / 2, 998, W - 110);
          ctx.fillStyle = bw ? "#000000" : "#F2F8F5";
          if (!bw) ctx.fillRect(48, 1026, W - 96, 66);
          ctx.fillStyle = bw ? "#000000" : "#14533C";
          ctx.font = "800 17px 'Lato','Source Sans 3', Helvetica, Arial, sans-serif";
          ctx.fillText((TRUST && TRUST.PLAQUE_TRUST_LINE) || "LOCATION ONLY · ALWAYS indoorstep.org · NEVER ASKS FOR PAYMENT OR LOGIN", W / 2, 1054, W - 116);
          ctx.fillStyle = bw ? "#000000" : "#4A5A6D";
          ctx.font = "600 16px 'Lato','Source Sans 3', Helvetica, Arial, sans-serif";
          ctx.fillText((TRUST && TRUST.PLAQUE_CHECK_LINE) || "Check that scanned code & floor match permanent text above · indoorstep.org", W / 2, 1080, W - 116);
          c.toBlob(blob => blob ? resolve({ blob, meta: m }) : reject(new Error("PNG export failed")), "image/png");
        };
        img.onerror = () => { URL.revokeObjectURL(svgUrl); reject(new Error("SVG render failed")); };
        img.src = svgUrl;
      });
    }

    function printQrPlaqueCard(){
      const svgEl = $("qr-box") && $("qr-box").querySelector("svg");
      if (!svgEl) return;
      const TRUST = (typeof getTrust === "function" ? getTrust() : root.IndoorStepTrust) || null;
      const BRAND = (typeof getBrand === "function" ? getBrand() : root.IndoorStepBrand) || null;
      const QR = (typeof getQr === "function" ? getQr() : null);
      const m = getQrExportMeta();
      const pInfo = buildQrUrlAndPayload(true);
      const printUrl = (!state.qrThermal && pInfo && pInfo.url) ? pInfo.url : m.url;
      let printSvg = svgEl.outerHTML;
      if (!state.qrThermal && pInfo && pInfo.qrPayload){
        if (BRAND && BRAND.makeQR) printSvg = BRAND.makeQR(pInfo.qrPayload, { size: 220 }).svg;
        else if (QR && QR.makeSvg) printSvg = QR.makeSvg(pInfo.qrPayload);
      }
      const w = window.open("", "_blank", "width=540,height=740");
      if (!w){ toast("Allow popups to print door plaque"); return; }
      const tagLine = [m.floor ? ("FLOOR " + m.floor) : "", m.spot ? ("SIGN " + m.spot) : "", m.note || ""].filter(Boolean).join(" · ");
      const trustFooter = (TRUST && TRUST.PLAQUE_TRUST_LINE) || "LOCATION ONLY · ALWAYS indoorstep.org · NEVER ASKS FOR PAYMENT OR LOGIN";
      w.document.write('<!doctype html><html><head><title>IndoorStep Plaque - ' + escapeHtml(m.code) + '</title><style>body{font-family:"Lato","Source Sans 3",-apple-system,sans-serif;padding:24px;background:#F4F1EA;text-align:center}.card{max-width:420px;margin:0 auto;background:#fff;border:4px solid #181A17;border-radius:14px;padding:20px;position:relative}.hdr{background:#181A17;color:#fff;font-weight:800;font-size:13.5px;padding:7px 14px;border-radius:8px;letter-spacing:.04em;margin-bottom:14px}.qr-frame{display:inline-flex;justify-content:center;padding:10px;border:2px dashed #CBD5E1;border-radius:8px;position:relative;margin:4px 0 8px}.qr-frame::before,.qr-frame::after{content:"";position:absolute;width:22px;height:22px;border:4px solid #C93B2B}.qr-frame::before{top:-2px;left:-2px;border-right:none;border-bottom:none}.qr-frame::after{bottom:-2px;right:-2px;border-left:none;border-top:none}.code{font-family:"Source Code Pro",Consolas,Menlo,"DejaVu Sans Mono",monospace;font-size:19px;font-weight:800;color:#14533C;word-break:break-all;margin:8px 0 5px}.tag{display:inline-block;background:#C93B2B;color:#fff;font-weight:800;font-size:13.5px;padding:5px 14px;border-radius:6px;margin:5px 0}.sub{font-size:12.6px;color:#334155;margin:5px 0}.url{font-family:"Source Code Pro",Consolas,Menlo,"DejaVu Sans Mono",monospace;font-size:11.2px;color:#676D65;word-break:break-all;margin-bottom:10px}.safe{background:#F2F8F5;border:1px solid #B7D8C9;border-radius:7px;padding:7px 10px;font-size:10.5px;font-weight:800;color:#14533C;letter-spacing:.02em;line-height:1.4}.safe small{display:block;font-weight:600;color:#475569;margin-top:2px}@media print{button{display:none}body{background:#fff;padding:0}}</style></head><body><button onclick="window.print()" style="margin-bottom:14px;padding:8px 18px;font-weight:700;cursor:pointer">Print Anti-Tamper Plaque</button><div class="card"><div class="hdr">INDOORSTEP &middot; SCAN FOR EXACT SPOT</div><div class="qr-frame">' + printSvg + '</div><div class="code">' + escapeHtml(m.code) + '</div>' + (tagLine ? ('<div class="tag">' + escapeHtml(tagLine) + '</div>') : '') + '<div class="sub">' + escapeHtml(m.subtitle) + '</div><div class="url">' + escapeHtml(printUrl) + '</div><div class="safe">' + escapeHtml(trustFooter) + '<small>Verify scanned code &amp; floor match this permanent sign &middot; Mount behind acrylic or rivet</small></div></div></body></html>');
      w.document.close();
    }

    async function writeQrNfcPlaque(){
      const TRUST = (typeof getTrust === "function" ? getTrust() : root.IndoorStepTrust) || null;
      const m = getQrExportMeta();
      const pInfo = buildQrUrlAndPayload(true);
      const nfcUrl = (pInfo && pInfo.url) ? pInfo.url : m.url;
      if (!TRUST || !TRUST.writeNfcPlaque){ copyText(nfcUrl, "NFC NDEF URL"); return; }
      toast("📡 Hold blank NTAG213 tag near phone (or copying NDEF URI)...");
      const res = await TRUST.writeNfcPlaque(nfcUrl);
      if (res.ok){
        toast("✓ " + res.message);
      } else if (res.mode === "fallback"){
        copyText(nfcUrl, "NDEF URI (write & permanently lock in NFC Tools)");
        toast("Copied NDEF URI. Write & lock NTAG213 chip in NFC Tools!");
      } else {
        toast(res.message);
      }
    }

    function renderAreaDirModal(){
      const oBar = $("dir-orient-bar"), listEl = $("dir-list"), metaEl = $("dir-area-meta");
      if (!oBar || !listEl) return;
      const showUnrev = $("dir-show-unrev") ? $("dir-show-unrev").checked : true;
      if ($("dir-stepfree")) $("dir-stepfree").checked = Boolean(state.stepFree);
      const gpsAnchor = (state.userLat !== null && state.userLon !== null)
        ? CP.encode(state.userLat, state.userLon, { floor: state.floor || "" })
        : null;
      const orientPt = state.lastScan || (gpsAnchor ? { code: gpsAnchor.code, lat: state.userLat, lon: state.userLon, floor: state.floor || "", spot: "", note: "Outdoor GPS", visitedVia: "gps" } : null);
      if (orientPt){
        const viaTxt = orientPt.visitedVia === "nfc" ? "NFC" : (orientPt.visitedVia === "qr" ? "QR" : (orientPt.visitedVia === "gps" ? "GPS" : "Checked-in"));
        oBar.className = "dir-orient-bar ok";
        oBar.innerHTML = '<span class="dir-orient-lbl">Anchored (' + viaTxt + '): <strong>' + escapeHtml(orientPt.note || orientPt.spot || orientPt.code) + '</strong></span>' +
          '<div class="dir-orient-btns"><button type="button" class="dir-orient-btn" id="dir-act-scan">Scan QR</button></div>';
        if ($("dir-act-scan")) $("dir-act-scan").addEventListener("click", () => { $("dir-modal").classList.remove("show"); openScanModal("nav"); });
      } else {
        oBar.className = "dir-orient-bar";
        oBar.innerHTML = '<span class="dir-orient-lbl">Set starting point</span>' +
          '<div class="dir-orient-btns">' +
            '<button type="button" class="dir-orient-btn prim" id="dir-act-scan">Scan QR</button>' +
            '<button type="button" class="dir-orient-btn" id="dir-act-nfc">NFC</button>' +
            '<button type="button" class="dir-orient-btn" id="dir-act-gps">GPS</button>' +
          "</div>";
        if ($("dir-act-scan")) $("dir-act-scan").addEventListener("click", () => { $("dir-modal").classList.remove("show"); openScanModal("nav"); });
        if ($("dir-act-nfc")) $("dir-act-nfc").addEventListener("click", () => { $("dir-modal").classList.remove("show"); openScanModal("nav"); setTimeout(() => { if ($("btn-scan-nfc")) $("btn-scan-nfc").click(); }, 100); });
        if ($("dir-act-gps")) $("dir-act-gps").addEventListener("click", () => { $("dir-modal").classList.remove("show"); locateMyGps(); });
      }
      const offRaw = state.areaDir.official || [];
      const unrevRaw = showUnrev ? (state.areaDir.unreviewed || []) : [];
      const allForBldg = offRaw.concat(unrevRaw);
      const bldgChipsEl = $("dir-bldg-chips");
      const bldgs = state.areaDir.buildings || [];
      if (state.dirBuilding && !bldgs.includes(state.dirBuilding)) state.dirBuilding = "";
      if (bldgChipsEl){
        if (bldgs.length >= 2){
          bldgChipsEl.style.display = "flex";
          bldgChipsEl.innerHTML =
            '<button type="button" class="dir-bchip' + (!state.dirBuilding ? " active" : "") + '" data-bldg="">All (' + allForBldg.length + ")</button>" +
            bldgs.map(b => {
              const cntB = allForBldg.filter(x => x.building === b).length;
              return '<button type="button" class="dir-bchip' + (state.dirBuilding === b ? " active" : "") + '" data-bldg="' + escapeHtml(b) + '">' + escapeHtml(b) + " (" + cntB + ")</button>";
            }).join("");
        } else {
          bldgChipsEl.style.display = "none";
          bldgChipsEl.innerHTML = "";
        }
      }
      const qLow = (state.dirSearch || "").trim().toLowerCase();
      const matchesFilter = e => {
        if (state.dirBuilding && e.building !== state.dirBuilding) return false;
        if (!qLow) return true;
        const hay = ((e.label || "") + " " + (e.building || "") + " " + (e.spot || "") + " " + (e.code || "") + " " + (e.category || "")).toLowerCase();
        return hay.includes(qLow);
      };
      const off = offRaw.filter(matchesFilter);
      const unrev = unrevRaw.filter(matchesFilter);
      const allSpotsForPreview = getAllActiveAreaSpots();
      const allGraphsForPreview = getAllActiveAreaGraphs();
      if (metaEl){
        const gTag = allGraphsForPreview.length ? " · Indoor Graph" : "";
        metaEl.textContent = (off.length + unrev.length) > 0
          ? (off.length + " Official" + (unrev.length ? (" · " + unrev.length + " Community") : "") + gTag)
          : "";
      }
      const renderRow = (e, isUnrev, arrKey) => {
        let deltaTxt = (Number.isFinite(e.distanceM) ? (fmtDist(e.distanceM) + " away") : e.code);
        let smartPreview = "";
        const isHere = Boolean(orientPt && orientPt.code === e.code);
        const accInfo = CP.classifyAccessibility ? CP.classifyAccessibility(e, { isOfficial: !isUnrev }) : null;
        let accTag = "";
        let isBlockedInSF = false;
        if (accInfo){
          if (accInfo.state === "blocked"){
            accTag = '<span class="dir-acc-tag blk">' + escapeHtml(accInfo.badge) + "</span>";
            isBlockedInSF = Boolean(state.stepFree);
          } else if (accInfo.state === "verified_step_free" && (state.stepFree || e.category === "lift" || e.category === "ramp" || e.category === "entrance")){
            accTag = '<span class="dir-acc-tag ok">♿ Step-Free</span>';
          } else if (state.stepFree && (accInfo.state === "inferred_step_free" || accInfo.state === "unknown")){
            accTag = '<span class="dir-acc-tag warn">⚠ Unconfirmed</span>';
          }
        }
        if (isHere){
          deltaTxt = "📍 You are currently anchored here";
        } else if (orientPt && CP.navigate3D){
          try {
            const n = CP.navigate3D(orientPt.code, e.code, navOpts());
            const vIc = n.arrived ? "✓" : (n.verticalAction === "up" ? "▲" : (n.verticalAction === "down" ? "▼" : "→"));
            deltaTxt = vIc + " " + n.verticalHeadline + " · " + n.horizontalHeadline;
            if (CP.computeOptimalAreaRoute){
              const previewPack = getActiveIndoorPack() || resolveContainingPackForSegment(orientPt, e);
              const safetyPreview = getEffectiveRoutingSafetyOpts(previewPack);
              const opt = CP.computeOptimalAreaRoute(orientPt, e, allSpotsForPreview, Object.assign({
                venueGraphs: allGraphsForPreview, indoorFloors: previewPack && previewPack.indoorFloors, stepFree: Boolean(state.stepFree), includeUnreviewedConnectors: showUnrev,
                skipAlternatives: true
              }, safetyPreview));
              if (opt && opt.ok && opt.tier <= 2 && opt.viaConnectors && opt.viaConnectors.length){
                const pfx = opt.twoPhase ? ("🗺️ Two-Phase (" + fmtDist(opt.outdoorMeters) + " out + indoor)") : (opt.tier === 1 ? (state.stepFree ? "Step-Free A*" : "Optimal A*") : "Smart Route");
                smartPreview = '<div class="dir-item-rt">⚡ ' + escapeHtml(pfx + " · via " + opt.viaConnectors.slice(0, 3).join(" → ") + (opt.viaConnectors.length > 3 ? "…" : "") + " (" + fmtDist(opt.totalMeters) + ")") + "</div>";
              }
            }
          } catch (_err) {}
        }
        const badge = isUnrev ? '<span class="dir-pill unrev">⚠ Unofficial</span>' : '<span class="dir-pill off">✓ Official</span>';
        const tierBadge = e.accessTier === "staff"
          ? '<span class="dir-tier-pill staff">🔒 Staff</span>'
          : (e.accessTier === "courier" ? '<span class="dir-tier-pill courier">🚚 Courier</span>' : "");
        const srcBadge = e.sourceHost
          ? '<span class="dir-tier-pill hosted">🌐 ' + escapeHtml(e.sourceHost) + '</span>'
          : (e.importedPack ? '<span class="dir-tier-pill hosted">📦 Pack</span>' : "");
        const metaSub = (e.building ? (e.building + " · ") : "") + e.code;
        return '<div class="dir-item' + (isUnrev ? " unrev" : "") + (isBlockedInSF ? " acc-blk" : "") + '" data-dir-grp="' + arrKey + '" data-dir-code="' + escapeHtml(e.code) + '" role="button" tabindex="0">' +
          '<div class="dir-item-l">' +
            '<div class="dir-item-t">' + escapeHtml(e.label || e.spot || e.code) + badge + tierBadge + srcBadge + accTag + "</div>" +
            '<div class="dir-item-m">' + escapeHtml(metaSub) + "</div>" +
            '<div class="dir-item-d">' + escapeHtml(deltaTxt) + "</div>" +
            smartPreview +
          "</div>" +
          '<div class="dir-item-acts">' +
            (isHere
              ? '<span class="dir-pill off" style="margin:0;padding:5px 9px">✓ Here</span>'
              : '<button type="button" class="dir-here-btn" data-dir-here="1" title="Anchor You Are Here at this spot">📍 Here</button><button type="button" class="hub-item-r" data-dir-go="1" style="border:none;cursor:pointer">' + (orientPt ? "Guide &rarr;" : "Set Target") + "</button>") +
          "</div>" +
        "</div>";
      };
      const parts = [];
      if (off.length){
        parts.push('<div class="dir-sec-hdr off"><span>✓ Official Verified Area QR Codes (' + off.length + ')</span></div>');
        off.forEach(e => parts.push(renderRow(e, false, "off")));
      }
      if (unrev.length){
        parts.push('<div class="dir-sec-hdr unrev"><span>⚠ Unreviewed Community Submissions. Unofficial (' + unrev.length + ')</span></div>');
        unrev.forEach(e => parts.push(renderRow(e, true, "unrev")));
      }
      if (!parts.length){
        parts.push('<div class="dir-empty"><strong>' + (qLow || state.dirBuilding ? 'No matching spots' : 'No directory spots nearby') + '</strong>' +
          (qLow || state.dirBuilding ? 'Try a different search term or clear filters.' : 'Submit a spot in the Submit tab, load a Pack, or preview the 3D hospital map.') +
          '<div><button type="button" class="dir-empty-btn" data-dir-demo-hosp="1">Preview 3D Hospital Map</button></div></div>');
      }
      listEl.innerHTML = parts.join("");
    }

    // =========================================================================
    // 7. EXTRACTED COLD MODAL CONTROLLERS (History, Packs, Concierge, Hub, QR)
    // =========================================================================
  function renderHistoryDrawer(){
    const listEl = $("hist-list");
    const tripCard = $("hist-trip-card");
    if (!listEl) return;

    if ($("hist-lbl-in") && state.enc){
      $("hist-lbl-in").placeholder = "Label " + state.enc.code + " (e.g. My Car, Gate 2)...";
    }
    const routeStops = getEditableRouteStops();
    const combined = buildActiveCombinedRoute();
    if (tripCard){
      if (routeStops.length > 0){
        tripCard.classList.add("show");
        $("htc-lbl").textContent = routeStops.length >= 2
          ? (routeStops.length + "-Stop Route (" + routeStops.map((_, i) => stepBadgeNum(i)).join(" → ") + ")")
          : "Active Destination (Tap + Step below to stack stops)";
        if ($("htc-rev")) $("htc-rev").style.display = routeStops.length >= 2 ? "inline-block" : "none";
        if ($("htc-stops")){
          $("htc-stops").innerHTML = routeStops.map((s, idx) => {
            const isFinal = idx === routeStops.length - 1;
            const nm = s.note || s.spot || s.code;
            const leftBtn = idx > 0 ? '<button type="button" class="htc-stop-act" data-sact="left" data-sidx="' + idx + '" title="Move earlier">&larr;</button>' : "";
            const rightBtn = idx < routeStops.length - 1 ? '<button type="button" class="htc-stop-act" data-sact="right" data-sidx="' + idx + '" title="Move later">&rarr;</button>' : "";
            return '<span class="htc-stop' + (isFinal ? " is-final" : "") + '">' +
              '<span>' + stepBadgeNum(idx) + '</span>' +
              '<span class="htc-stop-nm" title="' + escapeHtml(s.code) + '">' + escapeHtml(nm) + '</span>' +
              leftBtn + rightBtn +
              '<button type="button" class="htc-stop-act rm" data-sact="rm" data-sidx="' + idx + '" title="Remove stop">&times;</button>' +
            '</span>';
          }).join('<span class="htc-arr">&rarr;</span>');
        }
        if (combined && routeStops.length >= 2){
          $("htc-code-box").classList.add("show");
          $("htc-code-k").textContent = "Shareable v1.0 Route Link (Tap to Copy)";
          $("htc-code-val").textContent = combined.shareUrl;
          $("htc-hint").textContent = "";
          if ($("htc-optimize")) $("htc-optimize").style.display = "inline-block";
          $("htc-copy-url").style.display = "inline-block";
          $("htc-open-qr").style.display = "inline-block";
          $("htc-open-guide").style.display = "inline-block";
        } else {
          $("htc-code-box").classList.remove("show");
          $("htc-hint").textContent = "Tap + Step on a 2nd place below (or + Scan Stop) to create a chronological route link & QR.";
          if ($("htc-optimize")) $("htc-optimize").style.display = "none";
          $("htc-copy-url").style.display = "none";
          $("htc-open-qr").style.display = "none";
          $("htc-open-guide").style.display = (state.lastScan && state.savedTarget && state.lastScan.code !== state.savedTarget.code) ? "inline-block" : "none";
        }
      } else {
        tripCard.classList.remove("show");
      }
    }

    // Render Dedicated Car / Van Return Anchor Banner (never clobbered by parcel drops or signposts)
    const retBanner = $("hist-ret-banner");
    const refHere = state.lastScan || (state.enc ? { code: state.enc.code, lat: state.enc.center.lat, lon: state.enc.center.lon, floor: state.enc.floor || "" } : null);
    if (retBanner){
      if (state.returnAnchor){
        retBanner.classList.add("show");
        if ($("hrb-title")) $("hrb-title").textContent = "🚗 Return Anchor: " + (state.returnAnchor.note || state.returnAnchor.spot || state.returnAnchor.code);
        let retDelta = "";
        if (refHere && refHere.code !== state.returnAnchor.code && CP.navigate3D){
          try {
            const rn = CP.navigate3D(refHere.code, state.returnAnchor.code, navOpts());
            retDelta = " · " + rn.verticalHeadline + " · " + rn.horizontalHeadline;
          } catch(e){}
        } else if (refHere && refHere.code === state.returnAnchor.code){
          retDelta = " · You are here now";
        }
        const viaBadge = state.returnAnchor.visitedVia === "nfc" ? "✓ NFC Tapped" : (state.returnAnchor.visitedVia === "qr" ? "✓ QR Scanned" : (state.returnAnchor.visitedVia === "gps" ? "✓ GPS Arrived" : "✓ Checked-in"));
        if ($("hrb-sub")) $("hrb-sub").textContent = state.returnAnchor.code + " · " + viaBadge + retDelta;
      } else {
        retBanner.classList.remove("show");
      }
    }

    if (!state.history.length){
      listEl.innerHTML =
        '<div class="empty-state-card">' +
          '<div class="empty-state-ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></div>' +
          '<div class="empty-state-title">No saved places yet</div>' +
          '<div class="empty-state-sub">Star any shop, ward, or parking bay to reach it in 1 tap. Works 100% offline.</div>' +
        '</div>';
      return;
    }

    // Sort: Pinned items first, then newest first
    const sorted = state.history.slice().sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      return (b.ts || 0) - (a.ts || 0);
    });

    listEl.innerHTML = sorted.map(h => {
      const stopIdx = routeStops.findIndex(s => s.code === h.code);
      const inRoute = stopIdx >= 0;
      const isFinal = inRoute && stopIdx === routeStops.length - 1;
      const isDest = Boolean(state.savedTarget && state.savedTarget.code === h.code);
      const isHere = Boolean(state.lastScan && state.lastScan.code === h.code);
      const isRet = Boolean(state.returnAnchor && state.returnAnchor.code === h.code);
      const cls = (isFinal || isDest ? "is-dest" : (inRoute ? "is-via" : (isHere ? "is-here" : ""))) + (h.delivered ? " is-deliv" : "");
      const badges = [];
      if (isRet) badges.push('<span class="hc-pill ret">↩ Return Point</span>');
      if (h.delivered) badges.push('<span class="hc-pill deliv" title="Marked delivered offline">✓ Delivered</span>');
      if (inRoute && routeStops.length >= 2){
        badges.push('<span class="hc-pill ' + (isFinal ? "dest" : "via") + '">' + stepBadgeNum(stopIdx) + (isFinal ? " Final" : (" Step " + (stopIdx + 1))) + '</span>');
      } else if (isDest){
        badges.push('<span class="hc-pill dest">🎯 Destination</span>');
      }
      if (isHere) badges.push('<span class="hc-pill here">📍 Here</span>');
      if (h.visited){
        if (h.visitedVia === "nfc"){
          badges.push('<span class="hc-pill vnfc" title="Physically tapped NFC plaque (0 m ground truth)">✓ NFC Tapped</span>');
        } else if (h.visitedVia === "qr"){
          badges.push('<span class="hc-pill vqr" title="Physically scanned QR plaque (0 m ground truth)">✓ QR Scanned</span>');
        } else if (h.visitedVia === "gps"){
          badges.push('<span class="hc-pill vgps" title="Arrived via outdoor GPS lock">✓ GPS Arrived</span>');
        } else {
          badges.push('<span class="hc-pill vman" title="Manually checked-in indoors without scanning a QR">✓ Checked-in</span>');
        }
      } else {
        const srcLbl = h.source === "parcel" ? "Parcel" : (h.source === "fingerpost" ? "Route" : (h.source === "hub" ? "Hub" : "Saved"));
        badges.push('<span class="hc-pill src">' + srcLbl + "</span>");
      }

      let deltaHtml = "";
      if (refHere && refHere.code !== h.code && CP.navigate3D){
        try {
          const n = CP.navigate3D(refHere.code, h.code, navOpts());
          const ic = n.arrived ? "✓" : (n.verticalAction === "up" ? "▲" : (n.verticalAction === "down" ? "▼" : "✓"));
          deltaHtml = '<div class="hc-delta">' + escapeHtml(ic + " " + n.verticalHeadline + " · " + n.horizontalHeadline) + "</div>";
        } catch(e){}
      }
      const title = h.note || (h.spot ? (h.spot + (h.floor ? (" · -" + h.floor) : "")) : (h.anchorName || h.code));
      const canRetrace = Boolean(h.visited && state.trail.length >= 2 && (!state.lastScan || state.lastScan.code !== h.code));
      return '<div class="hist-card ' + cls + '" data-hid="' + escapeHtml(h.id) + '">' +
        '<div class="hc-top">' +
          '<div class="hc-badges">' + badges.join("") + '</div>' +
          '<div class="hc-right">' +
            '<span class="hc-time">' + escapeHtml(timeAgo(h.visitedAt || h.ts)) + '</span>' +
            '<button class="hc-ic' + (h.pinned ? " on" : "") + '" type="button" data-hact="pin" title="Star favourite">' + (h.pinned ? "★" : "☆") + '</button>' +
            '<button class="hc-ic" type="button" data-hact="rename" title="Rename">&#x270E;</button>' +
            '<button class="hc-ic del" type="button" data-hact="del" title="Remove">&times;</button>' +
          '</div>' +
        '</div>' +
        '<div class="hc-name">' + escapeHtml(title) + '</div>' +
        '<div class="hc-code" data-hact="copy" title="Tap to copy IndoorStep Code">' + escapeHtml(h.code) + ' <span style="opacity:.6;font-size:10.5px">Copy</span></div>' +
        deltaHtml +
        '<div class="hc-acts">' +
          '<button class="hc-btn go" type="button" data-hact="dest">&#x1F9ED; Route To</button>' +
          '<button class="hc-btn here' + (isHere ? " on" : "") + '" type="button" data-hact="from">' + (isHere ? "✓ From Here" : "📍 Set From") + "</button>" +
          (canRetrace
            ? '<button class="hc-btn btn-tint-purple" type="button" data-hact="retrace" title="Reverse your verified visited trail back to this spot">↩ Retrace</button>'
            : "") +
          (!isRet ? ('<button class="hc-btn deliv' + (h.delivered ? " on" : "") + '" type="button" data-hact="deliver" title="Toggle courier drop-off proof timestamp">' + (h.delivered ? "✓ Done" : "📦 Drop") + "</button>") : "") +
        "</div></div>";
    }).join("");
  }

  function renderPacksTab(){
    const el = $("dir-packs-list");
    if (!el || !PACKS) return;
    const packs = PACKS.loadStoredPacks();
    if (!packs.length){
      el.innerHTML = '<div style="font-size:12.2px;color:var(--muted);padding:4px 0">No imported or client-hosted Area Packs installed yet. Load a hospital/campus URL below, import a <code>.isdir.json</code> file, or click a shared <code>indoorstep.org/?pack=...</code> link!</div>';
      return;
    }
    el.innerHTML = packs.map(p => {
      const tCls = p.accessTier === "staff" ? "staff" : (p.accessTier === "courier" ? "courier" : "hosted");
      const tLbl = p.accessTier === "staff" ? "🔒 Staff Only" : (p.accessTier === "courier" ? "🚚 Courier" : "🌐 Public");
      const srcTxt = p.sourceHost ? ("Hosted by " + p.sourceHost) : "Saved offline";
      const gCnt = (p.venueGraphs || []).length;
      const fCnt = (p.indoorFloors || []).length;
      return '<div class="pack-card" data-pack-id="' + escapeHtml(p.id) + '">' +
        '<div class="pack-card-top"><div>' +
          '<div class="pack-card-title">' + escapeHtml(p.name) + '<span class="dir-tier-pill ' + tCls + '">' + tLbl + '</span></div>' +
          '<div class="pack-card-meta">' + (p.spots ? p.spots.length : 0) + " spots" + (fCnt ? (" · " + fCnt + " floor map" + (fCnt > 1 ? "s" : "")) : "") + (gCnt ? (" · " + gCnt + " routing graph" + (gCnt > 1 ? "s" : "")) : "") + " · " + escapeHtml(srcTxt) + '</div>' +
        '</div></div>' +
        '<div class="pack-card-acts">' +
          (fCnt ? '<button type="button" class="pack-act-btn prim" data-pk-indoor="1">&#x1F3E2; Floor Map</button>' : "") +
          '<button type="button" class="pack-act-btn' + (fCnt ? "" : " prim") + '" data-pk-open="1">Browse Spots</button>' +
          (p.sourceUrl ? '<button type="button" class="pack-act-btn" data-pk-refresh="1">↻ Refresh</button>' : "") +
          '<button type="button" class="pack-act-btn" data-pk-share="1">📤 Share</button>' +
          '<button type="button" class="pack-act-btn danger" data-pk-del="1">✕ Remove</button>' +
        '</div>' +
      '</div>';
    }).join("");
  }
  async function shareOrExportCurrentDirPack(mode){
    if (!PACKS) return;
    const tier = $("dir-exp-tier") ? $("dir-exp-tier").value : "public";
    const pass = $("dir-exp-pass") ? $("dir-exp-pass").value.trim() : "";
    const statusEl = $("dir-pack-status");
    const showSt = (msg, ok) => { if (!statusEl) return; statusEl.style.display = "block"; statusEl.style.color = ok ? "var(--ok)" : "#B91C1C"; statusEl.textContent = msg; };
    const allSpots = getAllActiveAreaSpots();
    const allGraphs = getAllActiveAreaGraphs();
    const allFloors = (state.indoorPack && Array.isArray(state.indoorPack.indoorFloors) && state.indoorPack.indoorFloors.length)
      ? state.indoorPack.indoorFloors
      : (PACKS.getMergedStoredPacksData ? (PACKS.getMergedStoredPacksData().indoorFloors || []) : []);
    const pack = PACKS.buildAreaPack({
      name: (state.areaDir.buildings && state.areaDir.buildings[0]) || (state.enc && state.enc.anchor ? (state.enc.anchor.name + " Area Pack") : "IndoorStep Area Pack"),
      accessTier: tier,
      includePublic: tier !== "public",
      spots: allSpots,
      venueGraphs: allGraphs,
      indoorFloors: allFloors
    }, CP);
    if (!pack.spots.length){
      showSt("No " + PACKS.tierLabel(tier) + " spots found in current area to export.", false);
      return;
    }
    let payload = pack;
    let keyB64 = null;
    const isEnc = (tier === "staff" || Boolean(pass));
    if (isEnc){
      const encRes = await PACKS.encryptPack(pack, { passphrase: pass || undefined });
      payload = encRes.envelope;
      keyB64 = encRes.keyB64;
    }
    const baseOrigin = (location.protocol === "http:" || location.protocol === "https:") ? location.origin : "https://indoorstep.org";
    if (mode === "file"){
      const ext = isEnc ? ".isdir.enc" : ".isdir.json";
      const fname = pack.id + ext;
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      try {
        const file = new File([blob], fname, { type: "application/json" });
        if (navigator.canShare && navigator.canShare({ files: [file] })){
          await navigator.share({ title: pack.name, text: "IndoorStep offline Area Pack (" + pack.spots.length + " spots" + (isEnc ? ", encrypted" : "") + ")", files: [file] });
          showSt("✓ Shared " + fname + " (" + pack.spots.length + " spots)", true);
          return;
        }
      } catch (e) {}
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fname;
      a.click();
      showSt("✓ Exported " + fname + " (" + pack.spots.length + " spots" + (keyB64 ? " · key copied!" : "") + ")", true);
      if (keyB64 && navigator.clipboard) navigator.clipboard.writeText(keyB64).catch(() => {});
      return;
    }
    const param = await PACKS.encodeInlinePackParam(payload);
    const shareUrl = PACKS.buildShareablePackLink({
      baseOrigin: (location.hostname === "localhost" || location.hostname === "127.0.0.1") ? (location.origin + "/app.html") : baseOrigin,
      inlinePackParam: param,
      encrypted: isEnc,
      keyB64: keyB64
    });
    if (mode === "qr"){
      if (shareUrl.length > 2600){ showSt("Pack too large for a single screen QR (" + shareUrl.length + " chars). Use Share 1-Tap Link or Export .isdir File instead!", false); return; }
      $("dir-modal").classList.remove("show");
      openPackScreenQr(shareUrl, pack.name + " (" + PACKS.tierLabel(tier) + " · " + pack.spots.length + " spots)");
      return;
    }
    try {
      if (navigator.share){
        await navigator.share({ title: pack.name, text: "Tap to load " + pack.name + " (" + pack.spots.length + " offline spots · " + PACKS.tierLabel(tier) + ")", url: shareUrl });
        showSt("✓ Shared 1-tap link (" + shareUrl.length + " chars)", true);
        return;
      }
    } catch (e) {}
    if (navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    showSt("✓ Copied 1-tap " + PACKS.tierLabel(tier) + " link (" + pack.spots.length + " spots · " + shareUrl.length + " chars)!", true);
    toast("✓ Copied 1-tap venue map link!");
  }
  function openPackScreenQr(url, label){
    if (!$("qr-modal")) return;
    if (typeof setShareTab === "function") setShareTab("qr");
    const box = $("qr-box") || $("qr-svg");
    const qrFn = window.IndoorStepBrand && (window.IndoorStepBrand.makeQR || window.IndoorStepBrand.renderBrandedQrSVG);
    if (box && typeof qrFn === "function"){
      const q = qrFn(url, { size: 220, thermal: true });
      box.innerHTML = (q && q.svg) || "";
    }
    if ($("qr-title")) $("qr-title").textContent = label || "Venue Map QR";
    if ($("qr-sub")) $("qr-sub").textContent = "Scan face-to-face to install offline · " + url.slice(0, 72) + (url.length > 72 ? "…" : "");
    if ($("share-link-in")) $("share-link-in").value = url;
    $("qr-modal").classList.add("show");
  }
  let conciergeAbortCtrl = null;
  let conciergeReqSeq = 0;
  async function runScopedConciergeInDropdown(qTxt, pk, optBtn){
    if (!pk || !qTxt) return;
    if (conciergeAbortCtrl){ try { conciergeAbortCtrl.abort(); } catch(e){} }
    conciergeAbortCtrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    const myConcSeq = ++conciergeReqSeq;
    const origHtml = optBtn ? optBtn.innerHTML : "";
    const shimmerRowsHtml =
      '<div class="ac-shimmer-list" aria-hidden="true">' +
        '<div class="ac-shimmer-row"><span class="ac-shimmer-dot"></span><span class="ac-shimmer-lines"><span class="ac-shimmer-bar"></span><span class="ac-shimmer-bar is-sm"></span></span></div>' +
        '<div class="ac-shimmer-row"><span class="ac-shimmer-dot"></span><span class="ac-shimmer-lines"><span class="ac-shimmer-bar" style="width:60%"></span><span class="ac-shimmer-bar is-sm" style="width:38%"></span></span></div>' +
      '</div>';
    if (optBtn){
      optBtn.disabled = true;
      optBtn.innerHTML = '<span>&#x2728; Asking Indoor Concierge&hellip;</span><span class="ac-code">AI</span>';
      if (optBtn.parentNode && !optBtn.parentNode.querySelector(".ac-shimmer-list")){
        const shBox = document.createElement("div");
        shBox.innerHTML = shimmerRowsHtml;
        if (shBox.firstChild) optBtn.parentNode.insertBefore(shBox.firstChild, optBtn.nextSibling);
      }
    } else if ($("ac-list")){
      $("ac-list").innerHTML = '<div class="ac-conc-hdr"><span>&#x2728; Asking Indoor Concierge for &ldquo;' + escapeHtml(qTxt) + '&rdquo; inside ' + escapeHtml(shortVenueLabel(pk)) + '&hellip;</span><button type="button" class="ac-dir-x" data-ac-close="1" aria-label="Close">&times;</button></div>' + shimmerRowsHtml;
      $("ac-list").classList.add("show");
    }
    const localFallbackMatches = () => {
      const pool = gatherScopedRouteSpotPool(pk);
      const refPt = getSearchRefPoint("search");
      const scored = [];
      for (const sp of pool){
        const sc = scoreSearchMatch(qTxt, { name: sp.label, spot: sp.spot, code: sp.code, wing: sp.wing, category: sp.category, subCategory: sp.subCategory, note: sp.note, floorStr: sp.floorStr, aliases: sp.aliases, zone: sp.zone, roomCode: sp.roomCode });
        if (sc >= 32){
          scored.push({
            sp, sc,
            dist: calcSearchDistMeters(refPt, sp.lat, sp.lon, sp.floor || "U0")
          });
        }
      }
      if (wantsNearest(qTxt)) scored.sort((a, b) => (b.sc >= 85) - (a.sc >= 85) || (a.sc >= 85 ? a.dist - b.dist : b.sc - a.sc || a.dist - b.dist));
      else scored.sort((a, b) => b.sc - a.sc || a.dist - b.dist);
      return scored.slice(0, 35).map(x => ({
        code: x.sp.code,
        label: x.sp.label,
        floor: x.sp.floor || "U0",
        category: x.sp.category || "room",
        lat: x.sp.lat,
        lon: x.sp.lon,
        stepFree: x.sp.stepFree !== false,
        score: x.sc,
        reason: "Inside " + shortVenueLabel(pk) + " · Floor " + shortFloorTag(x.sp.floor || "U0")
      }));
    };
    const localRoutes = parseScopedRouteCombinations(qTxt, pk, 6);
    // The map already knows its toilets, lifts and exits, so no request is needed
    if (!optBtn && NEAR_FACILITIES.has(searchIntentOf(qTxt).facility) && !detectEmergencyQueryClient(qTxt)){
      const facil = localFallbackMatches().filter(m => m.score >= 85);
      if (facil.length){
        renderConciergeMatchesDropdown(pk, "Matches for \"" + qTxt + "\" inside " + shortVenueLabel(pk) + (hasKnownUserAnchor("search") ? ", nearest first:" : ":"), localRoutes, facil, false, null);
        return;
      }
      // A car park called "Canal Bank" is no answer to "atm", so say that the map has none
      if (/^(?:toilet|lift|atm|parking|prayer room|pharmacy)$/.test(searchIntentOf(qTxt).facility)){
        renderConciergeMatchesDropdown(pk, "This map shows no match for \"" + qTxt + "\" inside " + shortVenueLabel(pk) + ". Ask staff, or search outside.", localRoutes, [], false, null);
        return;
      }
    }
    try {
      if (navigator.onLine === false) throw new Error("offline");
      const resp = await fetch(appApiUrl("/v1/ai/concierge"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildConciergeRequestPayload(qTxt, pk)),
        signal: conciergeAbortCtrl ? conciergeAbortCtrl.signal : undefined
      });
      if (myConcSeq !== conciergeReqSeq) return;
      const j = await resp.json().catch(() => null);
      const srvRoutes = (j && Array.isArray(j.routes) && j.routes.length)
        ? j.routes
        : (j && j.route && j.route.from && j.route.to ? [j.route] : []);
      const mergedRoutes = mergeRouteCombinations(srvRoutes, localRoutes, 6);
      const srvMatches = (j && Array.isArray(j.matches)) ? j.matches : [];
      const emBannerFinal = (j && j.emergencyBanner) || detectEmergencyQueryClient(qTxt);
      // Merge additional local category matches for broad shopping queries, but keep emergency results strictly focused when server returned dedicated matches!
      const mergedMatches = srvMatches.slice();
      if (isBroadCategoryOrIntentQuery(qTxt) && !(emBannerFinal && srvMatches.length > 0)){
        const seenCode = new Set(mergedMatches.map(m => String(m.code || "")));
        for (const lm of localFallbackMatches()){
          if (!seenCode.has(String(lm.code || ""))){
            seenCode.add(String(lm.code || ""));
            mergedMatches.push(lm);
          }
        }
      }
      if (!resp.ok || !j || !j.ok || (!mergedMatches.length && !mergedRoutes.length)){
        const fb = localFallbackMatches();
        if (fb.length || mergedRoutes.length || emBannerFinal){
          renderConciergeMatchesDropdown(pk, fb.length ? ("Found " + fb.length + " matching places inside " + shortVenueLabel(pk) + ":") : ("Safety guidance inside " + shortVenueLabel(pk)), mergedRoutes, fb, false, emBannerFinal);
          return;
        }
        if (optBtn){
          if (optBtn.parentNode){ const sh = optBtn.parentNode.querySelector(".ac-shimmer-list"); if (sh) sh.remove(); }
          optBtn.disabled = false; optBtn.innerHTML = origHtml;
        }
        else hideAC();
        toast((j && (j.answer || j.error)) || "Concierge found no matching spot inside this venue.");
        return;
      }
      renderConciergeMatchesDropdown(pk, j.answer || ("Matches inside " + shortVenueLabel(pk)), mergedRoutes, mergedMatches, false, emBannerFinal);
    } catch (err) {
      if (myConcSeq !== conciergeReqSeq || (err && err.name === "AbortError")) return;
      const fb = localFallbackMatches();
      const emOff = detectEmergencyQueryClient(qTxt);
      if (fb.length || localRoutes.length || emOff){
        renderConciergeMatchesDropdown(pk, fb.length ? ("Matches for \"" + qTxt + "\" inside " + shortVenueLabel(pk) + ":") : ("Safety guidance inside " + shortVenueLabel(pk)), localRoutes, fb, false, emOff);
        return;
      }
      if (optBtn){
        if (optBtn.parentNode){ const sh = optBtn.parentNode.querySelector(".ac-shimmer-list"); if (sh) sh.remove(); }
        optBtn.disabled = false; optBtn.innerHTML = origHtml;
      }
      else hideAC();
      toast("Concierge unavailable offline.");
    }
  }

    function triggerBlobDownload(blob, filename){
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch(e){} }, 1200);
    }
    function downloadQrSvg(){
      const svgEl = $("qr-box") && $("qr-box").querySelector("svg");
      if (!svgEl) return;
      const m = getQrExportMeta();
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svgEl);
      triggerBlobDownload(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }), "indoorstep-" + m.slug + ".svg");
      toast("Downloaded Vector SVG!");
    }
    async function downloadQrPng(){
      try {
        const { blob, meta } = await renderQrCardPngBlob();
        triggerBlobDownload(blob, "indoorstep-" + meta.slug + ".png");
        toast("Downloaded Printable PNG Card!");
      } catch(e){ toast("Could not export PNG"); }
    }
    async function shareQrPng(){
      try {
        const { blob, meta } = await renderQrCardPngBlob();
        const file = new File([blob], "indoorstep-" + meta.slug + ".png", { type: "image/png" });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })){
          await navigator.share({ title: "IndoorStep: " + meta.code, text: meta.code + (meta.note ? (" - " + meta.note) : "") + "\n" + meta.url, files: [file] });
        } else {
          triggerBlobDownload(blob, "indoorstep-" + meta.slug + ".png");
          toast("Saved PNG Card (ready to send or print!)");
        }
      } catch(e){ if (!e || e.name !== "AbortError") toast("Share cancelled or unavailable"); }
    }
    async function copyQrPngToClipboard(){
      try {
        const { blob, meta } = await renderQrCardPngBlob();
        if (navigator.clipboard && window.ClipboardItem){
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          toast("Copied QR PNG Card to clipboard!");
        } else {
          triggerBlobDownload(blob, "indoorstep-" + meta.slug + ".png");
          toast("Clipboard image unsupported. Downloaded PNG instead!");
        }
      } catch(e){ toast("Could not copy image. Use Download PNG."); }
    }
    function copyDeliveryNote(){
      if (!state.enc) return;
      const e = state.enc;
      const comb = buildActiveCombinedRoute();
      const { url, safeNote } = buildQrUrlAndPayload();
      const lines = (comb && comb.routeLines)
        ? comb.routeLines.concat(["Driver 1-tap Sat-Nav: " + comb.shareUrl])
        : [
            "Pin: " + e.code,
            (safeNote ? (safeNote + " · ") : "") + e.summary + (e.floor ? (" · Floor " + e.floor) : "") + (e.spot ? (" · Sign " + e.spot) : ""),
            "Driver 1-tap Sat-Nav: " + url
          ];
      copyText(lines.join("\n"), "Delivery Note (ready for Amazon/Deliveroo/Uber Eats)");
    }
    function copyCmmsWorkOrder(){
      if (!state.enc) return;
      const e = state.enc;
      const comb = buildActiveCombinedRoute();
      const { url } = buildQrUrlAndPayload();
      const flStr = e.floor ? (prettyFloorName(e.floor) + " (" + e.floor + ")") : "Ground / Surface";
      const elevStr = estimateFloorElevationText(e.floor);
      const assetLabel = String(state.note || e.anchor.name || "").trim();
      const lines = [
        "WORK ORDER LOCATION | INDOORSTEP",
        "Asset / Place: " + assetLabel,
        "Floor / Level: " + flStr + (elevStr ? (" · Elev " + elevStr) : ""),
        "Tag / Sign: " + (e.spot ? (":" + e.spot) : "None"),
        "IndoorStep Code: " + e.code,
        "WGS84 GPS: " + e.center.lat.toFixed(6) + ", " + e.center.lon.toFixed(6),
        "Radio NATO: " + (CP.toNato ? CP.toNato(e.code) : e.code),
        "1-Tap Offline Map: " + (comb && comb.shareUrl ? comb.shareUrl : url)
      ];
      if (comb && comb.routeLines && comb.routeLines.length){
        lines.push("", "Route Chain:", ...comb.routeLines);
      }
      copyText(lines.join("\n"), "CMMS Work Order dispatch block");
    }

  function isStairSpot(t){ return Boolean(t && /^(STAIR|STEPS|LADDER|FIRE-?ESC)/i.test(String(t.spot || ""))); }
  function isLiftSpot(t){ return Boolean(t && /^(LIFT|ELEV|RAMP|ACCESS)/i.test(String(t.spot || ""))); }
  function renderHubList(){
    const hub = state.activeHub;
    const listEl = $("hub-list");
    if (!hub || !hub.here || !listEl) return;
    const here = hub.here;
    if ($("hub-stepfree")) $("hub-stepfree").checked = Boolean(state.stepFree);
    if ($("hub-sf-hint")) $("hub-sf-hint").textContent = state.stepFree ? "Lifts & same-floor first · Stairs flagged" : "All corridors";
    const rows = [];
    // Always surface pinned Return Anchor at top so visitor/driver can return to Car/Van in 1 tap!
    if (state.returnAnchor && state.returnAnchor.code !== here.code){
      let deltaTxt = "";
      try {
        const rn = CP.navigate3D(here.code, state.returnAnchor.code, navOpts());
        deltaTxt = rn.verticalHeadline + " · " + rn.horizontalHeadline;
      } catch(e){}
      rows.push(
        '<button type="button" class="hub-item ret" data-hub-ret="1">' +
          '<div class="hub-item-l"><strong>↩ Return to ' + escapeHtml(state.returnAnchor.note || state.returnAnchor.spot || "Car / Van") + '</strong><span>' + escapeHtml(deltaTxt || state.returnAnchor.code) + '</span></div>' +
          '<span class="hub-item-r">Retrace</span>' +
        '</button>'
      );
    }
    // Keep existing active target accessible if different from Return Anchor & HERE
    if (state.savedTarget && state.savedTarget.code !== here.code && (!state.returnAnchor || state.savedTarget.code !== state.returnAnchor.code)){
      let deltaTxt = "";
      try {
        const cn = CP.navigate3D(here.code, state.savedTarget.code, navOpts());
        deltaTxt = cn.verticalHeadline + " · " + cn.horizontalHeadline;
      } catch(e){}
      rows.push(
        '<button type="button" class="hub-item keep" data-hub-keep="1">' +
          '<div class="hub-item-l"><strong>🎯 Keep Going: ' + escapeHtml(state.savedTarget.note || state.savedTarget.spot || state.savedTarget.code) + '</strong><span>' + escapeHtml(deltaTxt || state.savedTarget.code) + '</span></div>' +
          '<span class="hub-item-r">Continue</span>' +
        '</button>'
      );
    }
    const items = hub.targets.map((t, origIdx) => {
      let nav = null;
      try { nav = CP.navigate3D(here.code, t.code, navOpts()); } catch(e){}
      const lift = isLiftSpot(t);
      const stair = isStairSpot(t);
      const sameFl = Boolean(nav && nav.verticalAction === "same");
      const sfRank = stair ? 3 : (lift ? 0 : (sameFl ? 1 : 2));
      return { t, origIdx, nav, lift, stair, sameFl, sfRank };
    });
    if (state.stepFree){
      items.sort((a, b) => (a.sfRank - b.sfRank) || (a.origIdx - b.origIdx));
    }
    items.forEach(it => {
      const { t, origIdx, nav, lift, stair, sameFl } = it;
      let deltaTxt = t.code;
      if (nav){
        const vIcon = nav.arrived ? "✓" : (nav.verticalAction === "up" ? "▲" : (nav.verticalAction === "down" ? "▼" : "→"));
        const sfNote = (state.stepFree && !sameFl && !stair && !lift) ? " · Use Lift / Ramp" : "";
        deltaTxt = vIcon + " " + nav.verticalHeadline + " · " + nav.horizontalHeadline + sfNote;
      }
      const lbl = t.spot ? (t.spot + (t.floor ? (" · -" + t.floor) : "")) : (t.floor ? (t.code + " · -" + t.floor) : t.code);
      let tagHtml = "";
      let extraCls = "";
      if (state.stepFree){
        if (lift){ tagHtml = '<span class="hub-sf-tag lift">♿ Step-Free Lift</span>'; extraCls = " sf-lift"; }
        else if (stair){ tagHtml = '<span class="hub-sf-tag stair">⚠ Stairs Only</span>'; extraCls = " sf-stair"; }
        else if (sameFl){ tagHtml = '<span class="hub-sf-tag lift">♿ Same Floor</span>'; }
      }
      rows.push(
        '<button type="button" class="hub-item' + extraCls + '" data-hub-idx="' + origIdx + '">' +
          '<div class="hub-item-l"><strong>' + escapeHtml(lbl) + tagHtml + '</strong><span>' + escapeHtml(deltaTxt) + '</span></div>' +
          '<span class="hub-item-r">Guide &rarr;</span>' +
        '</button>'
      );
    });
    listEl.innerHTML = rows.join("");
  }

  function applyHubDirectory(hub, fromQrScan, viaOverride){
    if (!hub || !hub.here || !Array.isArray(hub.targets) || !hub.targets.length) return;
    state.activeHub = hub;
    const here = hub.here;
    const via = viaOverride || ((fromQrScan || hub.facing || hub.plaque) ? "qr" : "manual");
    const hereItem = {
      code: here.code, urlCode: here.urlCode || here.code,
      lat: here.lat, lon: here.lon,
      floor: here.floor || "", spot: here.spot || "",
      note: hub.note || here.spot || "Hub Signpost",
      facing: hub.facing || null,
      summary: here.summary || "",
      anchorName: here.anchor ? here.anchor.name : "",
      source: (via === "qr" || via === "nfc") ? via : "hub",
      visitedVia: via,
      anchoredAt: Date.now()
    };
    const isPhysHub = (v) => v === "qr" || v === "nfc" || v === "photo";
    if (isPhysHub(via) && state.lastScan && isPhysHub(state.lastScan.visitedVia) && state.lastScan.code !== hereItem.code){
      state.prevScan = state.lastScan;
    } else {
      state.prevScan = null;
    }
    state.lastScan = Object.assign({}, hereItem);
    recordVisit(hereItem, via);
    persistLastScan();
    state.lat = here.lat; state.lon = here.lon;
    setFloorSelectValue(here.floor || "");
    state.spot = here.spot || "";
    state.note = hub.note || "";
    if ($("spot-in")) $("spot-in").value = state.spot;
    renderUI(true);

    if ($("hub-title")) $("hub-title").textContent = hub.note || ("Hub Directory · " + (here.spot || here.code));
    const viaTxt = via === "nfc" ? "✓ NFC Tapped" : (via === "qr" ? "✓ QR Scanned" : "✓ Checked-in");
    if ($("hub-here-box")){
      $("hub-here-box").innerHTML = "<strong>📍 You Are Here (" + viaTxt + "):</strong> " +
        escapeHtml((here.spot || here.code) + (here.floor ? (" · -" + here.floor) : "")) +
        '<div style="font-family:var(--mono);font-size:11px;opacity:.85;margin-top:2px">' + escapeHtml(here.code) + "</div>";
    }
    renderHubList();
    if ($("hub-modal")) $("hub-modal").classList.add("show");
    toast("✓ Anchored at Hub (" + (here.spot || here.code) + "). Choose your destination");
  }
  async function decodeQrPhotoFile(file){
    if (!file) return;
    const statusEl = $("scan-status");
    if (statusEl) statusEl.textContent = "Decoding QR from photo offline...";
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      URL.revokeObjectURL(url);
      let raw = "";
      if ("BarcodeDetector" in window){
        try {
          const det = new window.BarcodeDetector({ formats: ["qr_code"] });
          const hits = await det.detect(img);
          if (hits && hits.length && hits[0].rawValue) raw = hits[0].rawValue;
        } catch(e){}
      }
      if (!raw && typeof window.jsQR !== "function"){
        await ensureJsQrLoaded();
      }
      if (!raw && typeof window.jsQR === "function"){
        const cv = document.createElement("canvas");
        const scale = Math.min(1, 1024 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        cv.width = Math.max(100, Math.round((img.naturalWidth || 600) * scale));
        cv.height = Math.max(100, Math.round((img.naturalHeight || 600) * scale));
        const cx = cv.getContext("2d", { willReadFrequently: true });
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        const id = cx.getImageData(0, 0, cv.width, cv.height);
        const hit = window.jsQR(id.data, cv.width, cv.height, { inversionAttempts: "attemptBoth" });
        if (hit && hit.data) raw = hit.data;
      }
      if (raw){
        handleScannedText(raw);
      } else {
        if (statusEl) statusEl.textContent = "No QR code found in photo. Try closer lighting or paste code below.";
        toast("No QR code detected in photo");
      }
    } catch(e){
      if (statusEl) statusEl.textContent = "Could not read photo. Paste an IndoorStep Code below.";
    }
  }
  async function pasteQrFromClipboard(){
    if (navigator.clipboard && navigator.clipboard.read){
      try {
        const items = await navigator.clipboard.read();
        for (const it of items){
          const imgType = it.types.find(t => t.startsWith("image/"));
          if (imgType){
            const blob = await it.getType(imgType);
            await decodeQrPhotoFile(blob);
            return;
          }
          if (it.types.includes("text/plain")){
            const tb = await it.getType("text/plain");
            const txt = (await tb.text()).trim();
            if (txt){ handleScannedText(txt); return; }
          }
        }
        toast("Clipboard has no QR image or IndoorStep text");
        return;
      } catch (e) {}
    }
    if (navigator.clipboard && navigator.clipboard.readText){
      try {
        const txt = (await navigator.clipboard.readText()).trim();
        if (txt){ handleScannedText(txt); return; }
      } catch (e) {}
    }
    toast("Press Ctrl+V / Cmd+V to paste a QR screenshot or link!");
  }
    return {
      refreshOfflineUI,
      openFeedbackModal,
      closeFeedbackModal,
      finishFeedbackPinPick,
      handleScanAiPhotoFile,
      createLiveMeetRoom,
      loadLiveMeetRoom,
      renderLiveMeetCard,
      openCarSaverModal,
      closeCarSaverModal,
      exportSavedCarCardPng,
      renderQrCardPngBlob,
      printQrPlaqueCard,
      writeQrNfcPlaque,
      renderAreaDirModal,
      resetDialogDrag,
      updateCompassModal,
      startCompassGpsWatch,
      renderHistoryDrawer,
      renderPacksTab,
      shareOrExportCurrentDirPack,
      openPackScreenQr,
      runScopedConciergeInDropdown,
      downloadQrSvg,
      downloadQrPng,
      shareQrPng,
      copyQrPngToClipboard,
      copyDeliveryNote,
      copyCmmsWorkOrder,
      renderHubList,
      applyHubDirectory,
      decodeQrPhotoFile,
      pasteQrFromClipboard
    };
  }

  root.IndoorStepSecondaryUI = { init: initSecondaryUI };
})(typeof window !== "undefined" ? window : globalThis);
