// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Light / Dark / Auto Theme Controller (Zero Dependencies, Offline-Ready) */
(function(global){
  "use strict";

  const KEY = "indoorstep_theme";
  const LANG_KEY = "indoorstep_lang_v1";
  // One-time silent migration of pre-rebrand browser storage keys -> indoorstep_* (preserves saved favourites, packs & settings)
  try {
    if (typeof localStorage !== "undefined" && !localStorage.getItem("indoorstep_storage_migrated_v1")) {
      const legacyPrefix = ["comp", "ass", "pin_"].join("");
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
      for (const k of keys) {
        if (k && k.startsWith(legacyPrefix)) {
          const nk = "indoorstep_" + k.slice(legacyPrefix.length);
          if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k));
          localStorage.removeItem(k);
        }
      }
      localStorage.setItem("indoorstep_storage_migrated_v1", "1");
    }
  } catch (e) {}
  const VALID = ["auto", "dark", "light"];
  const SITE_LANGS = [
    { code: "en",    short: "EN",    label: "EN · English" },
    { code: "en-US", short: "EN·US", label: "EN·US · English (US)" },
    { code: "es",    short: "ES",    label: "ES · Español" },
    { code: "fr",    short: "FR",    label: "FR · Français" },
    { code: "de",    short: "DE",    label: "DE · Deutsch" },
    { code: "pt",    short: "PT",    label: "PT · Português" },
    { code: "it",    short: "IT",    label: "IT · Italiano" },
    { code: "ja",    short: "日本語", label: "日本語" },
    { code: "ko",    short: "한국어", label: "한국어" },
    { code: "zh",    short: "中文",   label: "简体中文" },
    { code: "zh-TW", short: "繁體",   label: "繁體中文" },
    { code: "ar",    short: "العربية",label: "العربية" },
    { code: "tr",    short: "TR",    label: "TR · Türkçe" },
    { code: "id",    short: "ID",    label: "ID · Bahasa Indonesia" }
  ];
  const SITE_LANG_CODES = new Set(SITE_LANGS.map(l => l.code));

  function normalizeSiteLang(raw){
    if (!raw) return null;
    const s = String(raw).trim().replace(/_/g, "-");
    const low = s.toLowerCase();
    if (low === "en-us") return "en-US";
    if (low === "zh-tw" || low === "zh-hk" || low === "zh-mo" || low === "zh-hant") return "zh-TW";
    if (low.startsWith("zh")) return "zh";
    const base = low.split("-")[0];
    return SITE_LANG_CODES.has(base) ? base : null;
  }

  function getSiteLang(){
    try {
      const qLang = new URLSearchParams(location.search || "").get("lang");
      const nq = normalizeSiteLang(qLang);
      if (nq) return nq;
    } catch (e) {}
    try {
      const saved = localStorage.getItem(LANG_KEY);
      const ns = normalizeSiteLang(saved);
      if (ns) return ns;
    } catch (e) {}
    return "en";
  }

  function getApiLang(){
    const l = getSiteLang();
    if (l === "en-US") return "en";
    if (l === "zh-TW") return "zh";
    return l.split("-")[0] || "en";
  }

  function syncSiteLangPickers(code){
    const norm = normalizeSiteLang(code) || getSiteLang();
    const meta = SITE_LANGS.find(l => l.code === norm) || SITE_LANGS[0];
    document.querySelectorAll("select[data-site-lang-picker], select[data-lang-picker]").forEach(sel => {
      sel.value = norm;
      sel.setAttribute("data-selected-lang", norm);
      if (meta && meta.label) sel.title = "Language: " + meta.label;
      Array.prototype.forEach.call(sel.options || [], o => {
        const isSel = (o.value === norm);
        o.selected = isSel;
        o.defaultSelected = isSel;
      });
    });
    return norm;
  }

  function syncUrlLangQuery(norm){
    try {
      if (typeof window === "undefined" || !window.location || !window.history || typeof window.history.replaceState !== "function") return;
      const u = new URL(window.location.href);
      if (u.searchParams.has("lang") && u.searchParams.get("lang") !== norm) {
        u.searchParams.set("lang", norm);
        window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
      }
    } catch (e) {}
  }

  function setSiteLang(code){
    const norm = normalizeSiteLang(code) || "en";
    try { localStorage.setItem(LANG_KEY, norm); } catch (e) {}
    syncUrlLangQuery(norm);
    if (global.IndoorStepI18n && typeof global.IndoorStepI18n.setLang === "function") {
      global.IndoorStepI18n.setLang(norm, true);
    } else if (document.documentElement) {
      document.documentElement.lang = norm === "en-US" ? "en-US" : (norm === "en" ? "en" : norm);
      document.documentElement.dataset.cpLang = norm;
    }
    syncSiteLangPickers(norm);
    try {
      window.dispatchEvent(new CustomEvent("indoorstep-lang-change", { detail: { lang: norm, apiLang: getApiLang() } }));
    } catch (e) {}
    return norm;
  }

  function mountLangControl(){
    // Skip auto-injecting inside app.html which mounts its own dedicated top-right map pill + settings picker
    if (document.getElementById("top-lang-sel") || document.getElementById("set-lang-sel")) return;
    if (document.querySelector("[data-site-lang-picker]")) return;
    const navIn = document.querySelector(".site-nav .nav-in");
    const wrap = document.createElement("span");
    wrap.className = navIn ? "lang-wrap" : "lang-wrap lang-fab";
    const sel = document.createElement("select");
    sel.className = "lang-sel";
    sel.setAttribute("data-site-lang-picker", "1");
    sel.setAttribute("aria-label", "Language");
    const cur = getSiteLang();
    const curMeta = SITE_LANGS.find(l => l.code === cur) || SITE_LANGS[0];
    sel.title = "Language: " + (curMeta ? curMeta.label : "EN · English");
    SITE_LANGS.forEach(l => {
      const opt = document.createElement("option");
      opt.value = l.code;
      opt.textContent = l.short;
      opt.title = l.label;
      const isCur = (l.code === cur);
      opt.selected = isCur;
      opt.defaultSelected = isCur;
      sel.appendChild(opt);
    });
    sel.value = cur;
    sel.setAttribute("data-selected-lang", cur);
    sel.addEventListener("change", () => setSiteLang(sel.value));
    wrap.appendChild(sel);
    if (navIn) {
      const themeBtn = navIn.querySelector("[data-theme-toggle]");
      const ctaAnchor = navIn.querySelector(".nav-cta-group") || navIn.querySelector(".nav-cta");
      if (themeBtn && themeBtn.parentNode === navIn) navIn.insertBefore(wrap, themeBtn);
      else if (ctaAnchor && ctaAnchor.parentNode === navIn) navIn.insertBefore(wrap, ctaAnchor);
      else navIn.appendChild(wrap);
    } else if (document.body) {
      document.body.appendChild(wrap);
    }
    syncSiteLangPickers(cur);
  }

  function mountQuickToolButtons(){
    const navIn = document.querySelector(".site-nav .nav-in");
    if (!navIn) return;
    if (navIn.querySelector(".nav-cta-group")) return;
    const cta = navIn.querySelector(".nav-cta");
    if (!cta || cta.parentNode !== navIn) return;
    const pathNow = String((location && location.pathname) || "").toLowerCase();
    const useAbs = /^\/(venues|pricing|onboarding|docs|developers|shortlink|ai-planner|runbooks|privacy|studio|tools|app)/.test(pathNow);
    const aiHref = useAbs ? "/ai-planner" : "ai-planner.html";
    const slHref = useAbs ? "/shortlink" : "shortlink.html";
    const grp = document.createElement("div");
    grp.className = "nav-cta-group";
    const aiBtn = document.createElement("a");
    aiBtn.className = "nav-cta-sec is-ai" + (/ai-planner/.test(pathNow) ? " is-current" : "");
    aiBtn.href = aiHref;
    aiBtn.setAttribute("data-admin-only", "inline-flex");
    aiBtn.title = "Admin-only: Map indoor floorplans with AI";
    aiBtn.textContent = "✨ AI Planner";
    const slBtn = document.createElement("a");
    slBtn.className = "nav-cta-sec is-shortlink" + (/shortlink/.test(pathNow) ? " is-current" : "");
    slBtn.href = slHref;
    slBtn.title = "Create a free doorstep / indoor arrival route link & istep.to QR";
    slBtn.textContent = "🔗 Short Link";
    navIn.insertBefore(grp, cta);
    grp.appendChild(aiBtn);
    grp.appendChild(slBtn);
    grp.appendChild(cta);
  }
  function hydrateAdminSessionIfHinted(){
    try {
      if (window.IndoorStepAdminSession || document.querySelector('script[src*="admin-session.js"]')) return;
      if (Number(localStorage.getItem("indoorstep_admin_hint_v1") || 0) > Date.now() || /[?&]admin=1(?:&|$)/.test(location.search || "") || sessionStorage.getItem("indoorstep_admin_tok")) {
        const s = document.createElement("script");
        s.src = /^\/(venues|venue|pricing|onboarding|docs|developers|shortlink|ai-planner|runbooks|privacy|studio|tools|app)/.test((location.pathname || "").toLowerCase()) ? "/admin-session.js" : "./admin-session.js";
        s.defer = true;
        (document.head || document.documentElement).appendChild(s);
      }
    } catch (_e) {}
  }
  const mql = (typeof window !== "undefined" && window.matchMedia)
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  function getPref(){
    try {
      const v = localStorage.getItem(KEY);
      if (VALID.includes(v)) return v;
    } catch (e) {}
    return "auto";
  }

  function resolveTheme(pref){
    if (pref === "dark" || pref === "light") return pref;
    return (mql && mql.matches) ? "dark" : "light";
  }

  function updateButtons(pref, resolved){
    const meta = pref === "auto"
      ? { icon: "◐", label: "Auto", title: "Theme: Auto (" + resolved + ") — click to switch to Dark" }
      : (pref === "dark"
        ? { icon: "☾", label: "Dark", title: "Theme: Dark — click to switch to Light" }
        : { icon: "☀", label: "Light", title: "Theme: Light — click to switch to Auto" });

    document.querySelectorAll("[data-theme-toggle]").forEach(btn => {
      const isCompact = btn.classList.contains("compact");
      btn.innerHTML = '<span class="th-ic" aria-hidden="true">' + meta.icon + "</span>" +
        (isCompact ? "" : '<span class="th-lbl">' + meta.label + "</span>");
      btn.setAttribute("title", meta.title);
      btn.setAttribute("aria-label", meta.title);
    });
  }

  function applyTheme(pref){
    const p = VALID.includes(pref) ? pref : "auto";
    const resolved = resolveTheme(p);
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePref = p;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", resolved === "dark" ? "#121412" : "#F4F1EA");
    updateButtons(p, resolved);
    try {
      window.dispatchEvent(new CustomEvent("indoorstep-theme-change", { detail: { pref: p, resolved } }));
    } catch (e) {}
  }

  function setPref(pref){
    const p = VALID.includes(pref) ? pref : "auto";
    try { localStorage.setItem(KEY, p); } catch (e) {}
    applyTheme(p);
  }

  function cyclePref(){
    const cur = getPref();
    const next = cur === "auto" ? "dark" : (cur === "dark" ? "light" : "auto");
    setPref(next);
  }

  function mountControls(){
    const existing = document.querySelectorAll("[data-theme-toggle]");
    if (!existing.length) {
      const navIn = document.querySelector(".site-nav .nav-in");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-theme-toggle", "");
      if (navIn) {
        btn.className = "theme-btn";
        const ctaAnchor = navIn.querySelector(".nav-cta-group") || navIn.querySelector(".nav-cta");
        if (ctaAnchor && ctaAnchor.parentNode === navIn) navIn.insertBefore(btn, ctaAnchor);
        else navIn.appendChild(btn);
      } else {
        // Standalone report / spec page without .site-nav -> clean corner pill
        btn.className = "theme-btn theme-fab";
        document.body.appendChild(btn);
      }
    }
    document.querySelectorAll("[data-theme-toggle]").forEach(btn => {
      if (btn._cpThemeWired) return;
      btn._cpThemeWired = true;
      btn.addEventListener("click", cyclePref);
    });
    applyTheme(getPref());
    mountQuickToolButtons();
    hydrateAdminSessionIfHinted();
    mountLangControl();
  }

  // Apply immediately (FOUC prevention)
  applyTheme(getPref());

  if (mql) {
    const onSysChange = () => { if (getPref() === "auto") applyTheme("auto"); };
    if (typeof mql.addEventListener === "function") mql.addEventListener("change", onSysChange);
    else if (typeof mql.addListener === "function") mql.addListener(onSysChange);
  }

  window.addEventListener("storage", ev => {
    if (ev.key === KEY) applyTheme(getPref());
    if (ev.key === LANG_KEY) syncSiteLangPickers(normalizeSiteLang(ev.newValue) || getSiteLang());
  });
  window.addEventListener("pageshow", () => {
    applyTheme(getPref());
    syncSiteLangPickers(getSiteLang());
  });
  window.addEventListener("indoorstep-lang-change", ev => {
    const next = ev && ev.detail && ev.detail.lang;
    if (next) syncSiteLangPickers(next);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountControls);
  } else {
    mountControls();
  }

  global.IndoorStepTheme = { getPref, setPref, cyclePref, applyTheme };
  global.IndoorStepLang = { getLang: getSiteLang, getApiLang, setLang: setSiteLang, LANGUAGES: SITE_LANGS };
})(typeof window !== "undefined" ? window : globalThis);
