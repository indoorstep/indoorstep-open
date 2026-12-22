// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Settings Storage, Cache & Memory Manager Module
 * Extracted from web/app-main.js for cleaner modularity.
 */
(function (root) {
  "use strict";

  function initStorageUI(deps) {
    const {
      $, state, PACKS, floorGeoCache, markedSpotsCache,
      AREA_DIR_CACHE_KEY, AREA_DIR_GRAPHS_KEY, TRAIL_KEY, PREV_TARGET_KEY, HISTORY_KEY,
      LOW_MEM_KEY, AUTOCLEAN_KEY, TILE_CAP_MB_KEY,
      getMap, getActiveScopedPack, isLowMemMode, getAutoCleanDays, getTileCapMb,
      syncCachePrefsToSw, persistHistory, persistTrail, renderTargetBar, renderVenuesPanel,
      exitActiveLocationScope, closeSettingsModal, openOfflineModal,
      escapeHtml, tr, toast
    } = deps;

    let clearCacheConfirmTimer = null;

    function resetClearCacheButton() {
      if (clearCacheConfirmTimer) { clearTimeout(clearCacheConfirmTimer); clearCacheConfirmTimer = null; }
      const b = $("btn-clear-app-cache"), lbl = $("btn-clear-app-cache-lbl");
      if (b) { b.classList.remove("is-confirm"); b.disabled = false; delete b.dataset.armed; }
      if (lbl) lbl.textContent = (typeof tr === "function" && tr("set_reset_btn") !== "set_reset_btn") ? tr("set_reset_btn") : "Reset All Data";
    }

    function fmtStorageBytes(bytes) {
      const n = Math.max(0, Number(bytes) || 0);
      if (n < 1024) return n + " B";
      if (n < 1048576) return (n / 1024).toFixed(n >= 102400 ? 0 : 1) + " KB";
      return (n / 1048576).toFixed(1) + " MB";
    }

    async function measureSwCacheBytes(cacheName) {
      try {
        if (!("caches" in window)) return { count: 0, bytes: 0 };
        const has = await caches.has(cacheName);
        if (!has) return { count: 0, bytes: 0 };
        const c = await caches.open(cacheName);
        const ks = await c.keys();
        let bytes = 0;
        const sampleCap = Math.min(ks.length, 140);
        for (let i = 0; i < sampleCap; i++) {
          try {
            const resp = await c.match(ks[i]);
            if (!resp) continue;
            const hdrLen = parseInt(resp.headers.get("X-CP-Bytes") || resp.headers.get("Content-Length") || "0", 10);
            if (hdrLen > 0) bytes += hdrLen;
            else if (resp.type !== "opaque") {
              const blob = await resp.blob();
              bytes += blob.size || 0;
            } else {
              bytes += 22000;
            }
          } catch (e) {}
        }
        if (ks.length > sampleCap && sampleCap > 0) {
          bytes = Math.round(bytes * (ks.length / sampleCap));
        }
        return { count: ks.length, bytes };
      } catch (e) { return { count: 0, bytes: 0 }; }
    }

    function measureLocalStorageBreakdown() {
      let totalBytes = 0, recentsBytes = 0;
      const recentKeys = new Set([AREA_DIR_CACHE_KEY, AREA_DIR_GRAPHS_KEY, TRAIL_KEY, PREV_TARGET_KEY]);
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          const v = localStorage.getItem(k) || "";
          const sz = (k.length + v.length) * 2;
          totalBytes += sz;
          if (recentKeys.has(k)) recentsBytes += sz;
          else if (k === HISTORY_KEY) {
            const unpinned = (state.history || []).filter(h => h && !h.pinned);
            recentsBytes += JSON.stringify(unpinned).length * 2;
          }
        }
      } catch (e) {}
      return { totalBytes, recentsBytes };
    }

    function trimRuntimeMemory(silent) {
      let freed = 0;
      const activePk = getActiveScopedPack();
      const activeId = activePk ? activePk.id : "";
      for (const k of Array.from(floorGeoCache.keys())) {
        if (!activeId || !k.startsWith(activeId + "|")) {
          floorGeoCache.delete(k);
          freed++;
        }
      }
      if (markedSpotsCache.size) { freed += markedSpotsCache.size; markedSpotsCache.clear(); }
      if (state.activePanel !== "directions" && !document.body.classList.contains("has-wayfind")) {
        const fk = Object.keys(state.outdoorFootSegs || {}).length;
        if (fk) { state.outdoorFootSegs = {}; freed += fk; }
      }
      if (PACKS && typeof PACKS.trimInMemoryPacks === "function") {
        freed += PACKS.trimInMemoryPacks(activeId);
      }
      if (state.activePanel !== "directions") {
        if ($("dp-floor-legs")) { $("dp-floor-legs").innerHTML = ""; $("dp-floor-legs").classList.remove("show"); }
        if ($("dp-timeline")) $("dp-timeline").innerHTML = "";
        if ($("dp-ac")) $("dp-ac").innerHTML = "";
      }
      if (state.activePanel !== "venues" && $("venues-list")) $("venues-list").innerHTML = "";
      if (!document.body.classList.contains("has-wayfind") && $("wf-via-box")) $("wf-via-box").innerHTML = "";
      if ($("ac-list") && !$("ac-list").classList.contains("show")) $("ac-list").innerHTML = "";
      try {
        const map = getMap();
        if (map && map.style && map.style._sourceCaches) {
          Object.values(map.style._sourceCaches).forEach(sc => {
            if (sc && sc._cache && typeof sc._cache.reset === "function" && !activeId) sc._cache.reset();
          });
        }
      } catch (e) {}
      if (!silent) toast("✓ Memory trimmed (" + freed + " cached items released)");
      return freed;
    }

    function renderSettingsVenuesStorageList(summary) {
      const listEl = $("set-venues-storage-list");
      const cntEl = $("set-venues-cnt");
      const szEl = $("sz-venues");
      const clrUnpinBtn = $("btn-clr-unpinned-venues");
      const s = summary || ((PACKS && PACKS.getStoredPackSummaries) ? PACKS.getStoredPackSummaries() : { packs: [], totalBytes: 0, pinnedCount: 0, unpinnedCount: 0 });
      if (cntEl) cntEl.textContent = String(s.packs.length);
      if (szEl) szEl.textContent = fmtStorageBytes(s.totalBytes) + " ▾";
      if (clrUnpinBtn) clrUnpinBtn.disabled = s.unpinnedCount === 0;
      if (!listEl) return;
      if (!s.packs.length) {
        listEl.innerHTML = '<div style="font-size:11.2px;color:#64748B;padding:4px 2px">No venue packs cached on this device yet.</div>';
        return;
      }
      const fmtAge = (ts) => {
        if (!ts) return "cached";
        const d = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
        return d === 0 ? "today" : (d + "d ago");
      };
      listEl.innerHTML = s.packs.map(p =>
        '<div class="set-v-row">' +
          '<div class="set-v-info">' +
            '<span class="set-v-nm">' + escapeHtml(p.name) + '</span>' +
            '<span class="set-v-sub">' + escapeHtml(fmtStorageBytes(p.bytes)) + ' · ' + p.spotCount + ' spots · ' + fmtAge(p.lastOpenedAt) + (p.inRam ? ' · RAM' : '') + '</span>' +
          '</div>' +
          '<div class="set-v-acts">' +
            '<button type="button" class="set-v-ic' + (p.pinnedOffline ? ' is-pin' : '') + '" data-st-pin="' + escapeHtml(p.id) + '" data-st-pinned="' + (p.pinnedOffline ? '1' : '0') + '" title="' + (p.pinnedOffline ? 'Pinned offline (protected from auto-clean)' : 'Pin to keep offline') + '">' + (p.pinnedOffline ? 'Pinned' : 'Pin') + '</button>' +
            '<button type="button" class="set-v-ic is-del" data-st-del="' + escapeHtml(p.id) + '" title="Delete this cached venue">&times;</button>' +
          '</div>' +
        '</div>'
      ).join("");
    }

    async function refreshSettingsCacheSummary() {
      try {
        if ($("set-low-mem-chk")) $("set-low-mem-chk").checked = isLowMemMode();
        if ($("set-autoclean-chk")) $("set-autoclean-chk").checked = getAutoCleanDays() > 0;
        if ($("set-tile-cap-sel")) $("set-tile-cap-sel").value = String(getTileCapMb());

        const venueSum = (PACKS && PACKS.getStoredPackSummaries) ? PACKS.getStoredPackSummaries() : { packs: [], totalBytes: 0, pinnedCount: 0, unpinnedCount: 0 };
        renderSettingsVenuesStorageList(venueSum);

        const lsInfo = measureLocalStorageBreakdown();
        const [tileStat, streetStat, allCacheNames] = await Promise.all([
          measureSwCacheBytes("indoorstep-tiles-v1"),
          measureSwCacheBytes("indoorstep-offline-streets-v1"),
          ("caches" in window && caches.keys) ? caches.keys().catch(() => []) : Promise.resolve([])
        ]);
        const shellName = (allCacheNames || []).find(k => /^indoorstep-v/i.test(k));
        const shellStat = shellName ? await measureSwCacheBytes(shellName) : { count: 0, bytes: 0 };

        const bTiles = tileStat.bytes || 0;
        const bVenues = venueSum.totalBytes || 0;
        const bStreets = streetStat.bytes || 0;
        const bShell = shellStat.bytes || 0;
        const bLocal = lsInfo.totalBytes || 0;
        const sumMeasured = bTiles + bVenues + bStreets + bShell + bLocal;

        let quotaStr = "";
        if (navigator.storage && typeof navigator.storage.estimate === "function") {
          try {
            const est = await navigator.storage.estimate();
            if (est && est.quota) quotaStr = " of " + (est.quota >= 1073741824 ? ((est.quota / 1073741824).toFixed(1) + " GB") : fmtStorageBytes(est.quota));
          } catch (e) {}
        }

        if ($("set-storage-total")) {
          $("set-storage-total").innerHTML = '<bdi dir="ltr">' + escapeHtml(fmtStorageBytes(sumMeasured) + quotaStr) + '</bdi>';
        }
        if ($("sz-tiles")) $("sz-tiles").textContent = bTiles ? fmtStorageBytes(bTiles) : "0 KB";
        if ($("btn-clr-tiles")) $("btn-clr-tiles").disabled = bTiles === 0;
        if ($("sz-recents")) $("sz-recents").textContent = fmtStorageBytes(lsInfo.recentsBytes);
        if ($("sz-streets")) $("sz-streets").textContent = bStreets ? fmtStorageBytes(bStreets) : "0 KB";
        if ($("sz-ram")) $("sz-ram").textContent = (floorGeoCache.size + markedSpotsCache.size) + " cached";

        const denom = Math.max(1, sumMeasured);
        const pct = (b) => b > 0 ? Math.max(2, Math.round((b / denom) * 100)) + "%" : "0%";
        if ($("sb-tiles")) $("sb-tiles").style.width = pct(bTiles);
        if ($("sb-venues")) $("sb-venues").style.width = pct(bVenues);
        if ($("sb-streets")) $("sb-streets").style.width = pct(bStreets);
        if ($("sb-shell")) $("sb-shell").style.width = pct(bShell);
        if ($("sb-local")) $("sb-local").style.width = pct(bLocal);

        if ($("set-storage-legend")) {
          const leg = [
            { cls: "#2563EB", lbl: "Tiles " + fmtStorageBytes(bTiles) },
            { cls: "#10B981", lbl: "Venues " + fmtStorageBytes(bVenues) },
            { cls: "#F59E0B", lbl: "Streets " + fmtStorageBytes(bStreets) },
            { cls: "#8B5CF6", lbl: "App " + fmtStorageBytes(bShell) }
          ];
          $("set-storage-legend").innerHTML = leg.map(it =>
            '<span class="set-leg-it"><span class="set-leg-dot" style="background:' + it.cls + '"></span><span>' + escapeHtml(it.lbl) + '</span></span>'
          ).join("");
        }
        if ($("set-cache-meta")) {
          $("set-cache-meta").textContent = (typeof tr === "function" && tr("set_factory_reset_sub") !== "set_factory_reset_sub")
            ? tr("set_factory_reset_sub")
            : "Deletes Saved Favourites, preferences, IndexedDB & reloads";
        }
      } catch (e) {}
    }

    async function clearAllAppCachesAndReload() {
      const b = $("btn-clear-app-cache"), lbl = $("btn-clear-app-cache-lbl");
      if (b) b.disabled = true;
      if (lbl) lbl.textContent = "Clearing…";
      const raceWithTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => {}), new Promise(r => setTimeout(r, ms))]);
      await raceWithTimeout((async () => {
        try {
          if (PACKS && typeof PACKS.clearAllStoredPacks === "function") {
            await raceWithTimeout(PACKS.clearAllStoredPacks(), 900);
          }
        } catch (e) {}
        try { localStorage.clear(); } catch (e) {}
        try { sessionStorage.clear(); } catch (e) {}
        try {
          if (typeof indexedDB !== "undefined") {
            const dbNames = new Set(["indoorstep_packs_v1", "indoorstep-offline-db"]);
            if (typeof indexedDB.databases === "function") {
              try {
                const dbs = await raceWithTimeout(indexedDB.databases(), 500);
                (dbs || []).forEach(d => { if (d && d.name) dbNames.add(d.name); });
              } catch (e) {}
            }
            await Promise.all(Array.from(dbNames).map(name => new Promise(resolve => {
              const timer = setTimeout(resolve, 650);
              try {
                const req = indexedDB.deleteDatabase(name);
                req.onsuccess = req.onerror = req.onblocked = () => { clearTimeout(timer); resolve(); };
              } catch (e) { clearTimeout(timer); resolve(); }
            })));
          }
        } catch (e) {}
        try {
          if ("caches" in window && caches.keys) {
            const keys = await raceWithTimeout(caches.keys(), 600);
            if (Array.isArray(keys)) await Promise.all(keys.map(k => raceWithTimeout(caches.delete(k), 500)));
          }
        } catch (e) {}
        try {
          if ("serviceWorker" in navigator && navigator.serviceWorker.getRegistrations) {
            const regs = await raceWithTimeout(navigator.serviceWorker.getRegistrations(), 500);
            if (Array.isArray(regs)) await Promise.all(regs.map(r => raceWithTimeout(r.unregister(), 500)));
          }
        } catch (e) {}
      })(), 2200);
      toast("✓ App cache & storage cleared — reloading…");
      setTimeout(() => {
        try { window.location.reload(); } catch (e) { window.location.href = window.location.href; }
      }, 180);
    }

    if ($("btn-clr-tiles")) $("btn-clr-tiles").addEventListener("click", async () => {
      try {
        if ("caches" in window) await caches.delete("indoorstep-tiles-v1");
        toast("✓ Map tiles cache cleared (Saved places & venues kept)");
        refreshSettingsCacheSummary();
      } catch (e) { toast("Could not clear map tiles cache"); }
    });
    if ($("btn-clr-recents")) $("btn-clr-recents").addEventListener("click", () => {
      try {
        state.history = (state.history || []).filter(h => h && h.pinned);
        persistHistory();
        state.trail = [];
        persistTrail();
        state.prevTarget = null;
        state.areaDir = { official: [], unreviewed: [], buildings: [], venueGraphs: [], lastLat: null, lastLon: null, lastAt: 0 };
        localStorage.removeItem(AREA_DIR_CACHE_KEY);
        localStorage.removeItem(AREA_DIR_GRAPHS_KEY);
        localStorage.removeItem(PREV_TARGET_KEY);
        renderTargetBar();
        toast("✓ Cleared recent searches & trail (Saved Favourites kept)");
        refreshSettingsCacheSummary();
      } catch (e) {}
    });
    if ($("btn-manage-offline-streets")) $("btn-manage-offline-streets").addEventListener("click", () => {
      closeSettingsModal();
      openOfflineModal();
    });
    if ($("btn-trim-ram")) $("btn-trim-ram").addEventListener("click", () => {
      trimRuntimeMemory(false);
      refreshSettingsCacheSummary();
    });
    if ($("btn-clr-unpinned-venues")) $("btn-clr-unpinned-venues").addEventListener("click", async () => {
      if (!PACKS || !PACKS.clearUnpinnedStoredPacks) return;
      const removed = await PACKS.clearUnpinnedStoredPacks();
      markedSpotsCache.clear();
      if (state.activePanel === "venues") renderVenuesPanel();
      toast(removed ? ("✓ Removed " + removed + " unpinned cached venue" + (removed === 1 ? "" : "s")) : "All cached venues are pinned");
      refreshSettingsCacheSummary();
    });
    if ($("set-venues-storage-list")) $("set-venues-storage-list").addEventListener("click", ev => {
      const pinB = ev.target.closest("[data-st-pin]");
      if (pinB && PACKS && PACKS.setPackPinnedOffline) {
        const next = pinB.dataset.stPinned !== "1";
        PACKS.setPackPinnedOffline(pinB.dataset.stPin, next);
        toast(next ? "Pinned venue for offline use" : "Unpinned venue");
        refreshSettingsCacheSummary();
        return;
      }
      const delB = ev.target.closest("[data-st-del]");
      if (delB && PACKS && PACKS.removeStoredPack) {
        const pid = delB.dataset.stDel;
        PACKS.removeStoredPack(pid);
        if (state.indoorPack && state.indoorPack.id === pid) exitActiveLocationScope({ silent: true });
        markedSpotsCache.clear();
        toast("✓ Deleted cached venue");
        refreshSettingsCacheSummary();
      }
    });
    if ($("set-low-mem-chk")) $("set-low-mem-chk").addEventListener("change", e => {
      const on = Boolean(e.target.checked);
      try { localStorage.setItem(LOW_MEM_KEY, on ? "1" : "0"); } catch (err) {}
      if (on) {
        state.view3D = false;
        trimRuntimeMemory(true);
      }
      syncCachePrefsToSw();
      toast(on ? "Low-Memory / Data-Saver ON (DPR applies on next reload)" : "Low-Memory / Data-Saver OFF");
    });
    if ($("set-autoclean-chk")) $("set-autoclean-chk").addEventListener("change", e => {
      const days = e.target.checked ? 30 : 0;
      try { localStorage.setItem(AUTOCLEAN_KEY, String(days)); } catch (err) {}
      if (days > 0 && PACKS && PACKS.pruneExpiredStoredPacks) PACKS.pruneExpiredStoredPacks(days).then(() => refreshSettingsCacheSummary()).catch(() => {});
      toast(days > 0 ? "Auto-clean enabled for unpinned venues > 30 days" : "Auto-clean disabled");
    });
    if ($("set-tile-cap-sel")) $("set-tile-cap-sel").addEventListener("change", e => {
      const mb = parseInt(e.target.value, 10);
      try { localStorage.setItem(TILE_CAP_MB_KEY, String(isFinite(mb) ? mb : 25)); } catch (err) {}
      syncCachePrefsToSw();
      if (mb === 0 && "caches" in window) caches.delete("indoorstep-tiles-v1").then(() => refreshSettingsCacheSummary()).catch(() => {});
      toast(mb === 0 ? "Map tile disk caching turned OFF" : ("Map tile cache cap set to " + mb + " MB"));
    });
    if ($("btn-clear-app-cache")) $("btn-clear-app-cache").addEventListener("click", () => {
      const b = $("btn-clear-app-cache"), lbl = $("btn-clear-app-cache-lbl");
      if (!b || b.disabled) return;
      if (b.dataset.armed === "1") {
        if (clearCacheConfirmTimer) { clearTimeout(clearCacheConfirmTimer); clearCacheConfirmTimer = null; }
        clearAllAppCachesAndReload();
        return;
      }
      b.dataset.armed = "1";
      b.classList.add("is-confirm");
      if (lbl) lbl.textContent = "Confirm: Clear & Reload?";
      if (clearCacheConfirmTimer) clearTimeout(clearCacheConfirmTimer);
      clearCacheConfirmTimer = setTimeout(resetClearCacheButton, 8000);
    });

    return {
      resetClearCacheButton,
      fmtStorageBytes,
      trimRuntimeMemory,
      renderSettingsVenuesStorageList,
      refreshSettingsCacheSummary,
      clearAllAppCachesAndReload
    };
  }

  root.IndoorStepStorageUI = { init: initStorageUI };
})(typeof window !== "undefined" ? window : globalThis);
