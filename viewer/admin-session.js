// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Unified Admin Session Mode (Cookie-Verified, Zero Token Exposure)
 *
 * Detects the server-verified HMAC-SHA256 HttpOnly session cookie via `GET /v1/admin/session`
 * (`credentials: "same-origin"`). Never reads or stores raw admin secrets in JS cookies.
 *
 * Behavior:
 *   - Elements marked `data-admin-only` are hidden by default (`display:none !important`).
 *   - When authenticated via `/admin`, adds `html.is-admin-session` to reveal admin controls
 *     and shows a discreet floating Admin Mode pill with:
 *       1. "Visitor View" toggle (1-click hides all admin controls for live demos / screen-shares)
 *       2. Direct `/admin` cockpit link
 *       3. 1-click "Sign out" (calls `POST /v1/admin/session/logout` to clear the HttpOnly cookie)
 */
(function(){
  "use strict";
  if (window.IndoorStepAdminSession) return;

  const VISITOR_KEY = "indoorstep_admin_visitor_preview";
  const listeners = new Set();
  let authenticated = false;
  let viaCookie = false;
  let expiresAt = null;
  let checked = false;
  let visitorPreview = false;

  try {
    visitorPreview = sessionStorage.getItem(VISITOR_KEY) === "1";
  } catch (_e) {}

  // Inject deterministic default-hidden rules immediately so admin elements never flash for visitors
  const styleId = "is-admin-session-css";
  if (!document.getElementById(styleId)) {
    const st = document.createElement("style");
    st.id = styleId;
    st.textContent = [
      "[data-admin-only]{display:none!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only]{display:block!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='flex']{display:flex!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='inline-flex']{display:inline-flex!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='inline-block']{display:inline-block!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='inline']{display:inline!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='grid']{display:grid!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='table-row']{display:table-row!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-admin-only='list-item']{display:list-item!important}",
      "html.is-admin-session:not(.admin-visitor-preview) [data-non-admin-only]{display:none!important}",
      "#is-admin-pill{position:fixed;left:12px;bottom:12px;z-index:9990;display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:99px;background:rgba(15,23,21,.92);color:#F3F5F4;border:1px solid rgba(61,191,165,.42);box-shadow:0 6px 20px rgba(0,0,0,.28);font:700 11.2px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);max-width:calc(100vw - 24px)}",
      "#is-admin-pill.is-preview{background:rgba(15,23,21,.56);border-color:rgba(255,255,255,.22);padding:4px 8px;opacity:.75}",
      "#is-admin-pill.is-preview:hover{opacity:1}",
      "#is-admin-pill .iap-badge{display:inline-flex;align-items:center;gap:4px;color:#5EEAD4;letter-spacing:.01em}",
      "#is-admin-pill .iap-dot{width:6px;height:6px;border-radius:50%;background:#3DBFA5;box-shadow:0 0 6px #3DBFA5}",
      "#is-admin-pill .iap-btn{appearance:none;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#F3F5F4;border-radius:99px;padding:3px 8px;font:700 10.8px/1.2 inherit;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:3px;white-space:nowrap}",
      "#is-admin-pill .iap-btn:hover{background:rgba(61,191,165,.22);border-color:rgba(61,191,165,.55);color:#fff}",
      "#is-admin-pill .iap-btn.is-out:hover{background:rgba(220,38,38,.28);border-color:rgba(248,113,113,.6)}",
      "@media print{#is-admin-pill{display:none!important}}",
      "body.is-embed #is-admin-pill,body.is-kiosk #is-admin-pill{display:none!important}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(st);
  }

  function resolveApiBase() {
    if (window.INDOORSTEP_API_BASE) return String(window.INDOORSTEP_API_BASE).replace(/\/+$/, "");
    return "";
  }

  function isEmbedOrKiosk() {
    try {
      const sp = new URLSearchParams(location.search);
      return sp.get("embed") === "1" || sp.get("kiosk") === "1";
    } catch (_e) { return false; }
  }

  function isEffectiveAdmin() {
    return Boolean(authenticated && !visitorPreview);
  }

  function notifyListeners() {
    const snap = { authenticated, viaCookie, expiresAt, checked, visitorPreview, effectiveAdmin: isEffectiveAdmin() };
    listeners.forEach((fn) => { try { fn(snap); } catch (_e) {} });
    try {
      window.dispatchEvent(new CustomEvent("indoorstep:admin-session", { detail: snap }));
    } catch (_e) {}
  }

  function renderAdminPill() {
    const existing = document.getElementById("is-admin-pill");
    if (!authenticated || isEmbedOrKiosk()) {
      if (existing) existing.remove();
      return;
    }
    if (!document.body) return;
    let pill = existing;
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "is-admin-pill";
      pill.setAttribute("role", "region");
      pill.setAttribute("aria-label", "Admin session controls");
      document.body.appendChild(pill);
    }
    pill.classList.toggle("is-preview", visitorPreview);
    if (visitorPreview) {
      pill.innerHTML =
        '<button type="button" class="iap-btn" id="iap-toggle-vis" title="Restore Admin controls">&#x1F441; Exit Visitor View</button>';
    } else {
      const onAdminPage = /\/admin(?:\.html)?$/i.test(location.pathname || "");
      pill.innerHTML =
        '<span class="iap-badge"><span class="iap-dot"></span>Admin</span>' +
        '<button type="button" class="iap-btn" id="iap-toggle-vis" title="Temporarily hide all admin controls &amp; costs for live demos or screen-shares">&#x1F441; Visitor View</button>' +
        (onAdminPage ? "" : '<a class="iap-btn" href="./admin.html" target="_blank" rel="noopener" title="Open Admin Cockpit">/admin &#x2197;</a>') +
        '<button type="button" class="iap-btn is-out" id="iap-signout" title="Sign out of Admin session across all pages">Sign out</button>';
    }
    const togBtn = document.getElementById("iap-toggle-vis");
    if (togBtn) togBtn.onclick = () => toggleVisitorPreview();
    const outBtn = document.getElementById("iap-signout");
    if (outBtn) outBtn.onclick = () => logout();
  }

  function applyDomClasses() {
    const root = document.documentElement;
    root.classList.toggle("is-admin-session", authenticated);
    root.classList.toggle("admin-visitor-preview", Boolean(authenticated && visitorPreview));
    renderAdminPill();
  }

  function toggleVisitorPreview(forceVal) {
    visitorPreview = typeof forceVal === "boolean" ? forceVal : !visitorPreview;
    try {
      if (visitorPreview) sessionStorage.setItem(VISITOR_KEY, "1");
      else sessionStorage.removeItem(VISITOR_KEY);
    } catch (_e) {}
    applyDomClasses();
    notifyListeners();
    return visitorPreview;
  }

  async function logout() {
    try {
      await fetch(resolveApiBase() + "/v1/admin/session/logout", {
        method: "POST",
        credentials: "same-origin"
      });
    } catch (_e) {}
    try {
      sessionStorage.removeItem("indoorstep_admin_tok");
      sessionStorage.removeItem("indoorstep_admin_token_v1");
      sessionStorage.removeItem(VISITOR_KEY);
      localStorage.removeItem(HINT_KEY);
    } catch (_e) {}
    authenticated = false;
    viaCookie = false;
    expiresAt = null;
    visitorPreview = false;
    applyDomClasses();
    notifyListeners();
  }

  const HINT_KEY = "indoorstep_admin_hint_v1";
  function hasAdminSessionHint() {
    try {
      const hintExp = Number(localStorage.getItem(HINT_KEY) || "0");
      if (hintExp > Date.now()) return true;
      if (hintExp > 0) localStorage.removeItem(HINT_KEY);
      if (sessionStorage.getItem("indoorstep_admin_tok") || sessionStorage.getItem("indoorstep_admin_token_v1")) return true;
      const p = String(location.pathname || "").toLowerCase();
      if (/^\/(?:admin|ai-planner|venue-admin|shortlink|shortlinks)(?:\.html)?\/?$/.test(p)) return true;
      const sp = new URLSearchParams(location.search);
      if (sp.get("admin") === "1") return true;
    } catch (_e) {}
    return false;
  }

  async function refresh(forceNetwork) {
    if (location.protocol === "file:" || navigator.onLine === false) {
      checked = true;
      authenticated = false;
      applyDomClasses();
      notifyListeners();
      return { authenticated: false, effectiveAdmin: false };
    }
    // Performance: skip uncached GET /v1/admin/session on public pages (/app, /, etc.) for 99.9% of visitors
    // when no local admin session hint or admin console route is present (server HttpOnly cookie remains authoritative!).
    if (!forceNetwork && !hasAdminSessionHint()) {
      checked = true;
      authenticated = false;
      viaCookie = false;
      expiresAt = null;
      applyDomClasses();
      notifyListeners();
      return { authenticated: false, effectiveAdmin: false };
    }
    try {
      const r = await fetch(resolveApiBase() + "/v1/admin/session", {
        credentials: "same-origin",
        cache: "no-store"
      });
      const j = r && r.ok ? await r.json().catch(() => null) : null;
      authenticated = Boolean(j && j.ok && j.authenticated);
      viaCookie = Boolean(j && j.viaCookie);
      expiresAt = (j && j.expiresAt) || null;
      if (authenticated) {
        try {
          const expMs = expiresAt ? Date.parse(expiresAt) : (Date.now() + 7 * 86400000);
          localStorage.setItem(HINT_KEY, String(isFinite(expMs) ? expMs : (Date.now() + 7 * 86400000)));
        } catch (_e) {}
      } else {
        visitorPreview = false;
        try { sessionStorage.removeItem(VISITOR_KEY); localStorage.removeItem(HINT_KEY); } catch (_e) {}
      }
    } catch (_e) {
      authenticated = false;
    }
    checked = true;
    applyDomClasses();
    notifyListeners();
    return { authenticated, viaCookie, expiresAt, visitorPreview, effectiveAdmin: isEffectiveAdmin() };
  }

  const readyPromise = (async () => {
    const res = await refresh();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => renderAdminPill(), { once: true });
    }
    return res;
  })();

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }

  /**
   * Admin-only raw unit-economics telemetry badge (USD cost, tokens, tier & model).
   * Returns empty string for non-admins or while Visitor View preview is active.
   */
  function formatAdminCostBadge(plan, prov) {
    if (!isEffectiveAdmin() || !plan || typeof plan !== "object") return "";
    const tel = plan._adminTelemetry || plan.telemetry || null;
    const usd = (tel && Number.isFinite(Number(tel.estimatedUsd)))
      ? Number(tel.estimatedUsd)
      : ((plan.aiMeta && Number.isFinite(Number(plan.aiMeta.estimatedUsd))) ? Number(plan.aiMeta.estimatedUsd) : null);
    const toks = (tel && Number(tel.totalTokens))
      || (plan.aiMeta && plan.aiMeta.usage && Number(plan.aiMeta.usage.total_tokens))
      || 0;
    const model = (tel && Array.isArray(tel.modelsUsed) && tel.modelsUsed[0])
      || (plan.aiMeta && plan.aiMeta.model)
      || (prov && prov.model)
      || "";
    const tier = (tel && tel.tierUsed) ? String(tel.tierUsed).toUpperCase() : "";
    const parts = [];
    if (usd !== null) parts.push("$" + usd.toFixed(usd < 0.01 ? 4 : 3));
    if (toks > 0) parts.push((toks >= 1000 ? (toks / 1000).toFixed(1) + "k" : toks) + " tok");
    if (tier) parts.push(tier);
    if (model) parts.push(String(model).split("/").pop());
    if (!parts.length) return "";
    return ' <span class="ai-prov-pill" id="out-admin-cost-pill" data-admin-only="inline-flex" title="Admin-only generation telemetry (hidden from visitors)" style="background:rgba(15,23,21,.9);border-color:rgba(61,191,165,.45);color:#5EEAD4">&#x1F6E1; ' + escHtml(parts.join(" · ")) + '</span>';
  }

  window.IndoorStepAdminSession = {
    ready: readyPromise,
    refresh,
    logout,
    toggleVisitorPreview,
    formatAdminCostBadge,
    isAdmin: () => authenticated,
    isEffectiveAdmin,
    isVisitorPreview: () => visitorPreview,
    onChange(fn) {
      if (typeof fn !== "function") return () => {};
      listeners.add(fn);
      if (checked) {
        try { fn({ authenticated, viaCookie, expiresAt, checked, visitorPreview, effectiveAdmin: isEffectiveAdmin() }); } catch (_e) {}
      }
      return () => listeners.delete(fn);
    }
  };
})();
