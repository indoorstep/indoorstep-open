// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Zero-PII Real-User Monitoring (RUM) Beacon
 *
 * Collects anonymous performance & wayfinding health signals (boot timing,
 * pack load latency, route compute latency, zero-result searches, no-route
 * failures, WebGL context drops, sponsor/leasing clicks) with zero cookies,
 * zero user IDs, and zero PII. Batched via navigator.sendBeacon / keepalive.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepRum = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ALLOWED_TYPES = new Set([
    "boot", "pack_load", "route", "no_route", "zero_search",
    "webgl_error", "sponsor_click", "leasing_click"
  ]);
  const MAX_QUEUE = 25;
  const FLUSH_MS = 6000;

  let queue = [];
  let timer = null;
  let endpoint = "/v1/rum/beacon";
  let enabled = true;
  let bound = false;

  function sanitizeMeta(meta) {
    if (!meta || typeof meta !== "object") return undefined;
    const out = {};
    let count = 0;
    for (const k of Object.keys(meta)) {
      if (count >= 8) break;
      const key = String(k).replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 32);
      if (!key) continue;
      const v = meta[k];
      if (typeof v === "number" && Number.isFinite(v)) {
        out[key] = Math.round(v * 100) / 100;
        count++;
      } else if (typeof v === "boolean") {
        out[key] = v;
        count++;
      } else if (typeof v === "string") {
        // Strip email-like / phone-like tokens defensively so zero PII ever leaves browser
        const clean = v.replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "[redacted]").replace(/\+?\d[\d\s\-()]{7,}\d/g, "[redacted]").slice(0, 80);
        out[key] = clean;
        count++;
      }
    }
    return count ? out : undefined;
  }

  function record(type, opts) {
    if (!enabled || !ALLOWED_TYPES.has(type)) return;
    const o = opts && typeof opts === "object" ? opts : {};
    const ev = {
      type,
      packId: o.packId ? String(o.packId).slice(0, 80) : undefined,
      ms: (typeof o.ms === "number" && Number.isFinite(o.ms) && o.ms >= 0) ? Math.round(o.ms) : undefined,
      meta: sanitizeMeta(o.meta)
    };
    queue.push(ev);
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
    if (queue.length >= 10) flush(false);
    else if (!timer && typeof setTimeout === "function") {
      timer = setTimeout(() => flush(false), FLUSH_MS);
    }
  }

  function flush(useBeacon) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!queue.length) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const batch = queue.splice(0, MAX_QUEUE);
    const body = JSON.stringify({ events: batch });
    try {
      if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const blob = new Blob([body], { type: "application/json" });
        navigator.sendBeacon(endpoint, blob);
        return;
      }
      if (typeof fetch === "function") {
        fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: Boolean(useBeacon)
        }).catch(() => {});
      }
    } catch (_e) {}
  }

  function init(opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    if (o.endpoint) endpoint = String(o.endpoint);
    if (typeof o.enabled === "boolean") enabled = o.enabled;
    try {
      const qs = new URLSearchParams((typeof location !== "undefined" && location.search) || "");
      if (qs.get("notrack") === "1") enabled = false;
    } catch (_e) {}
    if (!bound && typeof document !== "undefined") {
      bound = true;
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flush(true);
      });
      if (typeof window !== "undefined") {
        window.addEventListener("pagehide", () => flush(true));
      }
    }
  }

  return { init, record, flush, sanitizeMeta, ALLOWED_TYPES };
}));
