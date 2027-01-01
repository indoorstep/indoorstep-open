// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Optional Google Maps Platform Layer Adapter (indoorstep.org)
 * Strictly opt-in: loads ZERO external Google scripts and makes ZERO requests unless
 * a non-placeholder GOOGLE_MAPS_API_KEY is configured via /v1/config or window.INDOORSTEP_CONFIG.
 *
 * Uses modern Google Maps JavaScript API primitives only:
 *   - Dynamic Library Import bootstrap loader (v=weekly)
 *   - google.maps.importLibrary("maps") + google.maps.importLibrary("marker")
 *   - AdvancedMarkerElement + PinElement (zero deprecated google.maps.Marker)
 *   - Mandatory attribution ID: internalUsageAttributionIds: ["gmp_git_agentskills_v1"]
 */
(function (root) {
  "use strict";

  const ATTRIBUTION_ID = "gmp_git_agentskills_v1";
  let configPromise = null;
  let libsPromise = null;
  let loadedApiKey = "";
  let authFailed = false;

  function cleanKey(val) {
    const s = String(val || "").trim();
    if (!s || s.length < 20) return "";
    if (/YOUR_|REPLACE_|EXAMPLE|CHANGEME/i.test(s)) return "";
    return s;
  }

  function cleanMapId(val) {
    const s = String(val || "").trim();
    if (!s || /YOUR_|REPLACE_/i.test(s)) return "DEMO_MAP_ID";
    return s;
  }

  function getConfig() {
    const cfg = root.INDOORSTEP_CONFIG || {};
    const apiKey = cleanKey(cfg.googleMapsApiKey);
    return {
      enabled: Boolean(apiKey),
      apiKey: apiKey,
      mapId: cleanMapId(cfg.googleMapsMapId),
      isDefault: Boolean(apiKey && cfg.googleMapsDefault)
    };
  }

  function loadConfig() {
    if (configPromise) return configPromise;
    configPromise = (async function () {
      const localCfg = getConfig();
      if (localCfg.enabled) return localCfg;
      if (typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:")) {
        try {
          if (!root.__ISTEP_CONFIG_PROMISE__) {
            root.__ISTEP_CONFIG_PROMISE__ = fetch("/v1/config", { cache: "no-cache", headers: { Accept: "application/json" } })
              .then(function (r) { return r && r.ok ? r.json().catch(function () { return null; }) : null; })
              .catch(function () { return null; });
          }
          const data = await root.__ISTEP_CONFIG_PROMISE__;
          if (data && data.ok) {
            const curCfg = Object.assign({}, root.INDOORSTEP_CONFIG || {});
            const nextCfg = Object.assign({}, curCfg, {
              pmtilesStyleUrl: curCfg.pmtilesStyleUrl || data.pmtilesStyleUrl || "",
              overtureBuildingsUrl: curCfg.overtureBuildingsUrl || data.overtureBuildingsUrl || "",
              overtureBuildingsSourceLayer: curCfg.overtureBuildingsSourceLayer || data.overtureBuildingsSourceLayer || "building",
              ukOsBuildingsUrl: curCfg.ukOsBuildingsUrl || data.ukOsBuildingsUrl || "",
              ukOsBuildingsSourceLayer: curCfg.ukOsBuildingsSourceLayer || data.ukOsBuildingsSourceLayer || "building",
              satelliteTileUrl: curCfg.satelliteTileUrl || data.satelliteTileUrl || "",
              satelliteAttribution: curCfg.satelliteAttribution || data.satelliteAttribution || "",
              googleMapsApiKey: data.googleMapsApiKey || "",
              googleMapsMapId: data.googleMapsMapId || "DEMO_MAP_ID",
              googleMapsDefault: Boolean(data.googleMapsDefault)
            });
            root.INDOORSTEP_CONFIG = nextCfg;
          }
        } catch (e) {}
      }
      return getConfig();
    })();
    return configPromise;
  }

  // Source: Google Maps Platform Code Assist
  function installBootstrapLoader(apiKey) {
    if (root.google && root.google.maps && typeof root.google.maps.importLibrary === "function") {
      return;
    }
    const g = { key: apiKey, v: "weekly" };
    let h, a, k;
    const p = "The Google Maps JavaScript API";
    const c = "google";
    const l = "importLibrary";
    const q = "__ib__";
    const m = document;
    const b = root[c] || (root[c] = {});
    const d = b.maps || (b.maps = {});
    const r = new Set();
    const e = new URLSearchParams();
    const u = () =>
      h ||
      (h = new Promise((f, n) => {
        a = m.createElement("script");
        e.set("libraries", [...r] + "");
        for (k in g) e.set(k.replace(/[A-Z]/g, (t) => "_" + t[0].toLowerCase()), g[k]);
        e.set("callback", c + ".maps." + q);
        a.src = "https://maps." + c + "apis.com/maps/api/js?" + e;
        d[q] = f;
        a.onerror = () => {
          h = null;
          n(new Error(p + " could not load."));
        };
        const nonceEl = m.querySelector("script[nonce]");
        a.nonce = (nonceEl && nonceEl.nonce) || "";
        m.head.append(a);
      }));
    d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n));
  }

  function ensureLibraries(apiKey) {
    if (authFailed) return Promise.reject(new Error("Google Maps API key authentication failed."));
    if (libsPromise && loadedApiKey === apiKey) return libsPromise;
    loadedApiKey = apiKey;
    const prevAuth = root.gm_authFailure;
    root.gm_authFailure = function () {
      authFailed = true;
      if (typeof prevAuth === "function") {
        try { prevAuth(); } catch (e) {}
      }
      root.dispatchEvent(new CustomEvent("indoorstep-gmap-auth-error"));
    };
    installBootstrapLoader(apiKey);
    libsPromise = Promise.all([
      root.google.maps.importLibrary("maps"),
      root.google.maps.importLibrary("marker")
    ]).then(([mapsLib, markerLib]) => ({
      Map: mapsLib.Map,
      Polygon: root.google.maps.Polygon,
      Polyline: root.google.maps.Polyline,
      event: root.google.maps.event,
      AdvancedMarkerElement: markerLib.AdvancedMarkerElement,
      PinElement: markerLib.PinElement
    }));
    return libsPromise;
  }

  function makeIndoorStepMarkerNode() {
    const el = document.createElement("div");
    el.style.cssText = "cursor:grab;width:36px;height:42px;display:flex;align-items:center;justify-content:center;";
    el.innerHTML =
      '<svg width="36" height="42" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M32 4C19.8 4 10 13.8 10 26C10 41 32 60 32 60C32 60 54 41 54 26C54 13.8 44.2 4 32 4Z" fill="#7C3AED" stroke="#FFFFFF" stroke-width="3.6" stroke-linejoin="round" paint-order="stroke"/>' +
      '<path d="M23.4 20.1C20.0 20.4 18.7 23.6 19.6 27.8C20.3 30.9 21.3 33.1 22.1 34.0C22.5 34.4 23.0 34.6 23.6 34.5L26.8 34.2C27.5 34.1 27.9 33.7 28.1 33.1C28.2 31.9 28.1 30.4 28.4 28.0C28.8 24.5 26.9 19.7 23.4 20.1ZM23.0 36.4L27.6 36.0C28.2 35.9 28.7 36.4 28.6 37.0L28.6 38.5C28.5 40.5 27.3 41.8 25.7 42.0C24.2 42.1 22.8 41.0 22.4 39.1L22.2 37.6C22.1 37.0 22.4 36.5 23.0 36.4ZM40.6 13.5C44.0 13.8 45.3 17.0 44.4 21.2C43.7 24.3 42.7 26.5 41.9 27.4C41.5 27.8 41.0 28.0 40.4 27.9L37.2 27.6C36.5 27.5 36.1 27.1 35.9 26.5C35.8 25.3 35.9 23.8 35.6 21.4C35.2 17.9 37.1 13.1 40.6 13.5ZM41.0 29.8L36.4 29.4C35.8 29.3 35.3 29.8 35.4 30.4L35.4 31.9C35.5 33.9 36.7 35.2 38.3 35.4C39.8 35.5 41.2 34.4 41.6 32.5L41.8 31.0C41.9 30.4 41.6 29.9 41.0 29.8Z" fill="#FFFFFF"/></svg>';
    return el;
  }

  function createController(opts) {
    const container = opts && opts.container;
    const onPick = (opts && opts.onPick) || function () {};
    const onError = (opts && opts.onError) || function () {};
    const onReady = (opts && opts.onReady) || function () {};

    let gmap = null;
    let libs = null;
    let pinMarker = null;
    let cellPoly = null;
    let gridLines = [];
    let routeLine = null;
    let routeMarkers = [];
    let currentType = "roadmap";
    let initPending = null;
    let lastState = null;

    function clearGrid() {
      for (let i = 0; i < gridLines.length; i++) gridLines[i].setMap(null);
      gridLines = [];
    }

    function clearRoute() {
      if (routeLine) { routeLine.setMap(null); routeLine = null; }
      for (let i = 0; i < routeMarkers.length; i++) routeMarkers[i].map = null;
      routeMarkers = [];
    }

    function redrawGrid() {
      clearGrid();
      if (!gmap || !libs || !lastState || !root.IndoorStep) return;
      const z = gmap.getZoom() || 16;
      if (z < 17) return;
      const b = gmap.getBounds();
      if (!b) return;
      const sw = b.getSouthWest(), ne = b.getNorthEast();
      const midLat = (sw.lat() + ne.lat()) / 2;
      const dLat = 3.3333333 / 111320;
      const dLon = 3.3333333 / (111320 * Math.max(0.15, Math.cos(midLat * Math.PI / 180)));
      const latStart = Math.floor(sw.lat() / dLat) * dLat;
      const lonStart = Math.floor(sw.lng() / dLon) * dLon;
      const strokeColor = currentType === "hybrid" ? "#FFFFFF" : "#181A17";
      const strokeOpacity = currentType === "hybrid" ? 0.34 : 0.16;

      let count = 0;
      for (let la = latStart; la <= ne.lat() && count < 70; la += dLat, count++) {
        gridLines.push(new libs.Polyline({
          map: gmap,
          clickable: false,
          geodesic: false,
          strokeColor: strokeColor,
          strokeOpacity: strokeOpacity,
          strokeWeight: 1,
          path: [{ lat: la, lng: sw.lng() }, { lat: la, lng: ne.lng() }]
        }));
      }
      count = 0;
      for (let lo = lonStart; lo <= ne.lng() && count < 70; lo += dLon, count++) {
        gridLines.push(new libs.Polyline({
          map: gmap,
          clickable: false,
          geodesic: false,
          strokeColor: strokeColor,
          strokeOpacity: strokeOpacity,
          strokeWeight: 1,
          path: [{ lat: sw.lat(), lng: lo }, { lat: ne.lat(), lng: lo }]
        }));
      }
    }

    function applyState(st) {
      lastState = st;
      if (!gmap || !libs || !st) return;
      const pos = { lat: Number(st.lat), lng: Number(st.lon) };
      if (pinMarker) {
        pinMarker.position = pos;
        pinMarker.title = st.code || "IndoorStep";
      }
      if (st.pan) {
        gmap.panTo(pos);
        if (isFinite(st.zoom)) gmap.setZoom(st.zoom);
        else if ((gmap.getZoom() || 16) < 15) gmap.setZoom(17);
      }

      // Draw exact 3.33 m / 10 m / 100 m cell polygon
      if (cellPoly) { cellPoly.setMap(null); cellPoly = null; }
      if (st.bounds) {
        const b = st.bounds;
        const sLat = isFinite(b.minLat) ? b.minLat : b.sLat;
        const nLat = isFinite(b.maxLat) ? b.maxLat : b.nLat;
        const wLon = isFinite(b.minLon) ? b.minLon : b.wLon;
        const eLon = isFinite(b.maxLon) ? b.maxLon : b.eLon;
        if (isFinite(sLat) && isFinite(nLat) && isFinite(wLon) && isFinite(eLon)) {
          const fill = st.precision === "100m" ? "#14533C" : "#C93B2B";
          cellPoly = new libs.Polygon({
            map: gmap,
            clickable: false,
            paths: [
              { lat: sLat, lng: wLon },
              { lat: nLat, lng: wLon },
              { lat: nLat, lng: eLon },
              { lat: sLat, lng: eLon }
            ],
            strokeColor: fill,
            strokeOpacity: 0.95,
            strokeWeight: 2,
            fillColor: fill,
            fillOpacity: 0.24
          });
        }
      }

      // Draw optional multi-stop route polyline and waypoint AdvancedMarkerElements
      clearRoute();
      if (Array.isArray(st.routePts) && st.routePts.length >= 2) {
        routeLine = new libs.Polyline({
          map: gmap,
          clickable: false,
          geodesic: true,
          path: st.routePts.map((pt) => ({ lat: pt.lat, lng: pt.lon })),
          strokeColor: "#14533C",
          strokeOpacity: 0.92,
          strokeWeight: 4
        });
        st.routePts.forEach((pt, idx) => {
          const isTgt = pt.role === "target";
          const isVia = pt.role === "via" || pt.role === "via-start";
          const pin = new libs.PinElement({
            background: isTgt ? "#C93B2B" : (isVia ? "#B47B15" : "#14533C"),
            borderColor: "#FFFFFF",
            glyphColor: "#FFFFFF",
            glyphText: isTgt ? "T" : (pt.role === "scan" ? "S" : String(idx + 1))
          });
          const mk = new libs.AdvancedMarkerElement({
            map: gmap,
            position: { lat: pt.lat, lng: pt.lon },
            title: pt.label || pt.code || "Waypoint"
          });
          mk.append(pin);
          routeMarkers.push(mk);
        });
      }

      redrawGrid();
    }

    async function ensureMounted(initialState, mapType) {
      const cfg = await loadConfig();
      if (!cfg.enabled) {
        throw new Error("GOOGLE_MAPS_API_KEY is not configured.");
      }
      if (navigator.onLine === false) {
        throw new Error("Offline — Google Maps requires an internet connection.");
      }
      currentType = mapType === "hybrid" ? "hybrid" : "roadmap";
      if (gmap) {
        gmap.setMapTypeId(currentType);
        if (initialState) applyState(initialState);
        return gmap;
      }
      if (initPending) return initPending;
      initPending = (async function () {
        try {
          libs = await ensureLibraries(cfg.apiKey);
          const center = initialState
            ? { lat: Number(initialState.lat), lng: Number(initialState.lon) }
            : { lat: 51.54321, lng: -0.00612 };
          const zoom = (initialState && isFinite(initialState.zoom)) ? initialState.zoom : 17;
          gmap = new libs.Map(container, {
            center: center,
            zoom: zoom,
            mapId: cfg.mapId,
            renderingType: "VECTOR",
            mapTypeId: currentType,
            mapTypeControl: false,
            streetViewControl: true,
            fullscreenControl: false,
            gestureHandling: "greedy",
            internalUsageAttributionIds: [ATTRIBUTION_ID]
          });

          pinMarker = new libs.AdvancedMarkerElement({
            map: gmap,
            position: center,
            gmpDraggable: true,
            title: (initialState && initialState.code) || "IndoorStep"
          });
          pinMarker.append(makeIndoorStepMarkerNode());

          pinMarker.addListener("dragend", function () {
            const p = pinMarker.position;
            if (!p) return;
            const lat = typeof p.lat === "function" ? p.lat() : p.lat;
            const lng = typeof p.lng === "function" ? p.lng() : p.lng;
            if (isFinite(lat) && isFinite(lng)) onPick(lat, lng);
          });

          gmap.addListener("click", function (ev) {
            if (!ev || !ev.latLng) return;
            onPick(ev.latLng.lat(), ev.latLng.lng());
          });

          gmap.addListener("idle", function () {
            redrawGrid();
          });

          root.addEventListener("indoorstep-gmap-auth-error", function () {
            onError("Google Maps API key rejected — switched back to OpenFreeMap / Offline Radar.");
          }, { once: true });

          if (initialState) applyState(initialState);
          onReady(gmap);
          return gmap;
        } catch (err) {
          initPending = null;
          onError((err && err.message) || "Google Maps unavailable — using OpenFreeMap / Offline Radar.");
          throw err;
        }
      })();
      return initPending;
    }

    return {
      ensureMounted: ensureMounted,
      sync: applyState,
      setMapType: function (t) {
        currentType = t === "hybrid" ? "hybrid" : "roadmap";
        if (gmap) {
          gmap.setMapTypeId(currentType);
          redrawGrid();
        }
      },
      resize: function () {
        if (gmap && libs && libs.event) libs.event.trigger(gmap, "resize");
      },
      isReady: function () { return Boolean(gmap) && !authFailed; },
      getZoom: function () { return gmap ? gmap.getZoom() : 17; }
    };
  }

  root.IndoorStepGoogleMaps = {
    ATTRIBUTION_ID: ATTRIBUTION_ID,
    loadConfig: loadConfig,
    getConfig: getConfig,
    isAvailable: function () { return getConfig().enabled; },
    createController: createController
  };
})(typeof window !== "undefined" ? window : globalThis);
