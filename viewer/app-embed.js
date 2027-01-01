// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Iframe Embed Bridge (`indoorstep-embed` v1)
 *
 * Allows any mall, hospital, university, or airport website to embed IndoorStep
 * in an <iframe> and control it cleanly via origin-checked window.postMessage:
 *
 *   Inbound commands:
 *     HELLO | GET_STATE | CLEAR_ROUTE | SELECT_POI | SET_FLOOR |
 *     ROUTE_TO | SET_STEP_FREE | SET_VIEW | SET_LANG
 *   Outbound events:
 *     READY | STATE | FLOOR_CHANGED | POI_SELECTED | ROUTE_STARTED |
 *     ROUTE_CLEARED | VIEW_CHANGED | ERROR
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepEmbedBridge = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const PROTOCOL_SOURCE = "indoorstep-embed";
  const PROTOCOL_VERSION = 1;
  const DEFAULT_ORIGINS = [
    "https://indoorstep.org",
    "https://www.indoorstep.org",
    "https://indoorstep.com",
    "https://www.indoorstep.com",
    "https://indoorstep.app",
    "https://indoorsteps.org"
  ];

  function normalizeOrigin(raw) {
    try {
      if (typeof raw !== "string" || !raw.trim()) return null;
      const u = new URL(raw.trim());
      if (u.protocol !== "https:" && u.protocol !== "http:") return null;
      return u.origin;
    } catch (_e) {
      return null;
    }
  }

  function isOriginAllowed(origin, extraAllowed, allowWildcard) {
    if (allowWildcard) return Boolean(normalizeOrigin(origin));
    const norm = normalizeOrigin(origin);
    if (!norm) return false;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(norm)) return true;
    if (DEFAULT_ORIGINS.includes(norm)) return true;
    if (Array.isArray(extraAllowed)) {
      for (const item of extraAllowed) {
        if (item === "*") return true;
        if (normalizeOrigin(item) === norm) return true;
      }
    }
    return false;
  }

  function validStr(v, maxLen) {
    return typeof v === "string" && v.trim().length > 0 && v.length <= (maxLen || 200);
  }

  function parseEmbedCommand(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (raw.source && raw.source !== PROTOCOL_SOURCE) return null;
    const type = String(raw.type || "").toUpperCase();
    switch (type) {
      case "HELLO":
      case "GET_STATE":
      case "CLEAR_ROUTE":
        return { type };
      case "SELECT_POI":
        return validStr(raw.poiId || raw.code || raw.query)
          ? { type, poiId: String(raw.poiId || raw.code || raw.query).trim() }
          : null;
      case "SET_FLOOR":
        return validStr(raw.floor, 16)
          ? { type, floor: String(raw.floor).trim().toUpperCase() }
          : null;
      case "ROUTE_TO":
        if (!validStr(raw.to || raw.poiId)) return null;
        return {
          type,
          to: String(raw.to || raw.poiId).trim(),
          from: validStr(raw.from) ? String(raw.from).trim() : undefined,
          stepFree: typeof raw.stepFree === "boolean" ? raw.stepFree : undefined
        };
      case "SET_STEP_FREE":
        return typeof raw.enabled === "boolean" ? { type, enabled: raw.enabled } : null;
      case "SET_VIEW":
        return (raw.view === "2d" || raw.view === "3d") ? { type, view: raw.view } : null;
      case "SET_LANG":
        return validStr(raw.lang, 12) && /^[a-z]{2}(?:-[A-Z]{2})?$/i.test(raw.lang.trim())
          ? { type, lang: raw.lang.trim() }
          : null;
      default:
        return null;
    }
  }

  function attach(opts) {
    const win = (opts && opts.win) || (typeof window !== "undefined" ? window : null);
    if (!win || win.parent === win) {
      return { notifyChange: function () {}, emit: function () {}, detach: function () {} };
    }
    const qs = new URLSearchParams((win.location && win.location.search) || "");
    const extraOrigins = [];
    const paramOrigin = qs.get("parentOrigin") || qs.get("embedOrigin");
    if (paramOrigin) extraOrigins.push(paramOrigin);
    if (Array.isArray(opts && opts.allowedOrigins)) extraOrigins.push(...opts.allowedOrigins);
    // Embedded iframes opened explicitly with ?embed=1 allow HTTPS host origins unless restricted by pack.branding.embedOrigins
    const allowHttpsHosts = qs.get("embed") === "1" && !Array.isArray(opts && opts.strictAllowedOrigins);
    let targetOrigin = null;
    try {
      const anc = win.location && win.location.ancestorOrigins && win.location.ancestorOrigins[0];
      if (anc && (isOriginAllowed(anc, extraOrigins, allowHttpsHosts))) targetOrigin = anc;
    } catch (_e) {}
    if (!targetOrigin && paramOrigin) {
      const normParam = normalizeOrigin(paramOrigin);
      if (normParam && isOriginAllowed(normParam, extraOrigins, allowHttpsHosts)) targetOrigin = normParam;
    }

    let lastSnap = null;
    let readySent = false;

    function getState() {
      try { return typeof opts.getState === "function" ? (opts.getState() || {}) : {}; } catch (_e) { return {}; }
    }

    function emit(type, payload) {
      if (!targetOrigin) return;
      try {
        win.parent.postMessage(Object.assign({
          source: PROTOCOL_SOURCE,
          v: PROTOCOL_VERSION,
          type
        }, payload || {}), targetOrigin);
      } catch (_e) {}
    }

    function sendReady() {
      if (!targetOrigin) return;
      readySent = true;
      lastSnap = getState();
      emit("READY", { state: lastSnap });
    }

    function onMessage(ev) {
      if (ev.source !== win.parent) return;
      const strict = Array.isArray(opts && opts.strictAllowedOrigins) ? opts.strictAllowedOrigins : extraOrigins;
      if (!isOriginAllowed(ev.origin, strict, allowHttpsHosts)) return;
      const cmd = parseEmbedCommand(ev.data);
      if (!cmd) return;
      if (!targetOrigin) targetOrigin = ev.origin;
      else if (targetOrigin !== ev.origin) return;
      if (!readySent) sendReady();
      if (cmd.type === "HELLO") { sendReady(); return; }
      if (cmd.type === "GET_STATE") { emit("STATE", { state: getState() }); return; }
      try {
        const res = typeof opts.onCommand === "function" ? opts.onCommand(cmd) : null;
        if (res && typeof res.catch === "function") {
          res.catch((err) => emit("ERROR", { command: cmd.type, message: String((err && err.message) || err || "Failed") }));
        }
      } catch (err) {
        emit("ERROR", { command: cmd.type, message: String((err && err.message) || err || "Failed") });
      }
    }

    win.addEventListener("message", onMessage);
    if (targetOrigin) win.setTimeout(sendReady, 0);

    function notifyChange() {
      if (!targetOrigin || !readySent) return;
      const cur = getState();
      const prev = lastSnap || {};
      if (cur.floor !== prev.floor) emit("FLOOR_CHANGED", { floor: cur.floor });
      if (cur.poiId !== prev.poiId) emit("POI_SELECTED", { poiId: cur.poiId, label: cur.poiLabel || "" });
      if (cur.view !== prev.view) emit("VIEW_CHANGED", { view: cur.view });
      const curRouteKey = cur.route ? (cur.route.from + "->" + cur.route.to + ":" + Boolean(cur.route.stepFree)) : "";
      const prevRouteKey = prev.route ? (prev.route.from + "->" + prev.route.to + ":" + Boolean(prev.route.stepFree)) : "";
      if (curRouteKey !== prevRouteKey) {
        emit(cur.route ? "ROUTE_STARTED" : "ROUTE_CLEARED", cur.route ? { route: cur.route } : {});
      }
      lastSnap = cur;
    }

    function detach() {
      win.removeEventListener("message", onMessage);
    }

    return { notifyChange, emit, detach };
  }

  return {
    PROTOCOL_SOURCE,
    PROTOCOL_VERSION,
    isOriginAllowed,
    parseEmbedCommand,
    attach
  };
}));
