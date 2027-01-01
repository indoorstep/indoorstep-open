// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/*!
 * IndoorStep Drop-In E-Commerce Checkout Widget (<indoorstep-input>) v1.0.0
 * Zero dependencies · 100% offline GF(32) validation, typo healing, GPS & interactive 3.33 m picker.
 * License: Apache-2.0 / CC0 (https://indoorstep.org)
 *
 * Usage:
 *   <script src="https://indoorstep.org/widget.js" defer></script>
 *   <indoorstep-input name="delivery_pin" allow-floor allow-via></indoorstep-input>
 */
(function (root) {
  "use strict";
  if (typeof window === "undefined" || !window.customElements) return;

  // Resolve base URL from this script tag so indoorstep.js can be lazy-loaded if not present
  var WIDGET_BASE = (function () {
    try {
      var cur = document.currentScript;
      if (cur && cur.src) return cur.src.replace(/[^/?#]+([?#].*)?$/, "");
      var scripts = document.getElementsByTagName("script");
      for (var i = scripts.length - 1; i >= 0; i--) {
        if (/widget\.js([?#].*)?$/i.test(scripts[i].src || "")) {
          return scripts[i].src.replace(/[^/?#]+([?#].*)?$/, "");
        }
      }
    } catch (e) {}
    return "./";
  })();

  var enginePromise = null;
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("Failed to load " + src)); };
      document.head.appendChild(s);
    });
  }

  function ensureEngine() {
    if (window.IndoorStep && typeof window.IndoorStep.encode === "function") {
      return Promise.resolve(window.IndoorStep);
    }
    if (!enginePromise) {
      enginePromise = loadScript(WIDGET_BASE + "indoorstep.js").then(function () {
        // Load full 39k city pack opportunistically; Tier-0 173 metros already work immediately
        loadScript(WIDGET_BASE + "indoorstep-cities.js").then(function () {
          if (window.IndoorStep && window.IndoorStepCities && window.IndoorStep.getCityCount() < 1000 && typeof window.IndoorStep.loadCityPack === "function") {
            try { window.IndoorStep.loadCityPack(window.IndoorStepCities); } catch (e) {}
          }
        }).catch(function () {});
        return window.IndoorStep;
      });
    }
    return enginePromise;
  }

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;";
    });
  }

  var ICON_GPS = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="8"/></svg>';
  var ICON_MAP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';
  var ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
  var ICON_WARN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".6" fill="currentColor"/></svg>';

  var STYLES = [
    ":host{display:block;font-family:'Lato',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:var(--cpw-ink);--cpw-bg:#ffffff;--cpw-soft:#f6f8fa;--cpw-ink:#181A17;--cpw-muted:#5a6b82;--cpw-line:#d6dee8;--cpw-accent:#C93B2B;--cpw-blue:#1e6fd9;--cpw-ok:#15803d;--cpw-ok-bg:#eefaf2;--cpw-ok-bd:#bfe8cc;--cpw-warn:#9a5b00;--cpw-warn-bg:#fff8eb;--cpw-warn-bd:#f7d89c;--cpw-err:#b91c1c;--cpw-err-bg:#fef2f2;--cpw-err-bd:#f7c4c4;--cpw-input-bg:#ffffff;--cpw-shadow:0 10px 30px rgba(15,23,42,.18);}",
    ":host([data-cpw-dark='1']){--cpw-bg:#0f172a;--cpw-soft:#1e293b;--cpw-ink:#f1f5f9;--cpw-muted:#94a3b8;--cpw-line:#334155;--cpw-accent:#ff7849;--cpw-blue:#60a5fa;--cpw-ok:#4ade80;--cpw-ok-bg:#0d2818;--cpw-ok-bd:#166534;--cpw-warn:#fbbf24;--cpw-warn-bg:#2a1f08;--cpw-warn-bd:#784c0a;--cpw-err:#f87171;--cpw-err-bg:#2d1115;--cpw-err-bd:#7f1d1d;--cpw-input-bg:#0b1220;}",
    "*{box-sizing:border-box;}",
    ".cpw-wrap{background:var(--cpw-bg);border:1px solid var(--cpw-line);border-radius:8px;padding:12px 14px;}",
    ".cpw-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;}",
    ".cpw-label{font-size:13px;font-weight:700;color:var(--cpw-ink);display:flex;align-items:center;gap:6px;}",
    ".cpw-badge{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;padding:2px 6px;border-radius:4px;background:var(--cpw-soft);color:var(--cpw-muted);border:1px solid var(--cpw-line);}",
    ".cpw-row{display:flex;gap:6px;align-items:stretch;flex-wrap:wrap;}",
    ".cpw-input{flex:1 1 210px;min-width:min(100%,210px);padding:9px 11px;border:1.5px solid var(--cpw-line);border-radius:6px;background:var(--cpw-input-bg);color:var(--cpw-ink);font-family:'Source Code Pro',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-variant-numeric:slashed-zero tabular-nums;font-size:14px;font-weight:700;letter-spacing:.02em;outline:none;transition:border-color .15s;}",
    ".cpw-input::placeholder{font-family:'Lato',sans-serif;font-weight:400;color:var(--cpw-muted);letter-spacing:0;}",
    ".cpw-input:focus{border-color:var(--cpw-blue);}",
    ".cpw-input.is-ok{border-color:var(--cpw-ok);}",
    ".cpw-input.is-err{border-color:var(--cpw-err);}",
    ".cpw-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:8px 11px;border:1px solid var(--cpw-line);border-radius:6px;background:var(--cpw-soft);color:var(--cpw-ink);font:600 12.5px/1.1 inherit;cursor:pointer;white-space:nowrap;transition:border-color .15s,background .15s;}",
    ".cpw-btn:hover{border-color:var(--cpw-blue);}",
    ".cpw-btn-primary{background:var(--cpw-accent);border-color:var(--cpw-accent);color:#fff;}",
    ".cpw-btn-primary:hover{filter:brightness(1.06);border-color:var(--cpw-accent);}",
    ".cpw-btn-blue{background:var(--cpw-blue);border-color:var(--cpw-blue);color:#fff;}",
    ".cpw-opts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;}",
    ".cpw-select,.cpw-mini{padding:6px 8px;border:1px solid var(--cpw-line);border-radius:6px;background:var(--cpw-input-bg);color:var(--cpw-ink);font:600 12px/1.2 inherit;outline:none;}",
    ".cpw-mini{font-family:'Source Code Pro',ui-monospace,monospace;font-variant-numeric:slashed-zero tabular-nums;flex:1;min-width:0;width:100%;}",
    ".cpw-status{margin-top:8px;border-radius:6px;padding:8px 10px;font-size:12.5px;line-height:1.45;display:none;}",
    ".cpw-status.show{display:block;}",
    ".cpw-status.ok{background:var(--cpw-ok-bg);border:1px solid var(--cpw-ok-bd);color:var(--cpw-ok);}",
    ".cpw-status.err{background:var(--cpw-err-bg);border:1px solid var(--cpw-err-bd);color:var(--cpw-err);}",
    ".cpw-status.warn{background:var(--cpw-warn-bg);border:1px solid var(--cpw-warn-bd);color:var(--cpw-warn);}",
    ".cpw-st-head{display:flex;align-items:center;gap:6px;font-weight:700;}",
    ".cpw-st-meta{margin-top:3px;color:var(--cpw-ink);font-size:12px;}",
    ".cpw-mono{font-family:'Source Code Pro',ui-monospace,monospace;font-variant-numeric:slashed-zero tabular-nums;font-weight:700;}",
    ".cpw-fixes{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px;}",
    ".cpw-fix{display:inline-flex;align-items:center;gap:5px;padding:5px 9px;border-radius:5px;border:1px solid var(--cpw-blue);background:var(--cpw-bg);color:var(--cpw-blue);font:700 12px/1.2 'Source Code Pro',ui-monospace,monospace;font-variant-numeric:slashed-zero tabular-nums;cursor:pointer;}",
    ".cpw-fix:hover{background:var(--cpw-blue);color:#fff;}",
    ".cpw-fix small{font-family:'Lato',sans-serif;font-weight:500;opacity:.85;}",
    ".cpw-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:7px;font-size:11.5px;color:var(--cpw-muted);flex-wrap:wrap;}",
    ".cpw-foot a{color:var(--cpw-blue);text-decoration:none;font-weight:600;}",
    ".cpw-foot a:hover{text-decoration:underline;}",
    "/* Interactive Picker Modal */",
    ".cpw-modal-bg{position:fixed;inset:0;background:rgba(10,18,32,.62);z-index:2147483000;display:none;align-items:center;justify-content:center;padding:14px;}",
    ".cpw-modal-bg.open{display:flex;}",
    ".cpw-modal{width:100%;max-width:460px;background:var(--cpw-bg);color:var(--cpw-ink);border:1px solid var(--cpw-line);border-radius:10px;box-shadow:var(--cpw-shadow);overflow:hidden;}",
    ".cpw-m-head{display:flex;align-items:center;justify-content:space-between;padding:11px 14px;border-bottom:1px solid var(--cpw-line);background:var(--cpw-soft);}",
    ".cpw-m-head h3{margin:0;font-size:14.5px;font-weight:800;}",
    ".cpw-m-body{padding:12px 14px;}",
    ".cpw-search-row{display:flex;gap:6px;margin-bottom:8px;}",
    ".cpw-hits{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;}",
    ".cpw-hit{padding:4px 8px;border-radius:5px;border:1px solid var(--cpw-line);background:var(--cpw-soft);color:var(--cpw-ink);font:600 11.5px/1.2 inherit;cursor:pointer;}",
    ".cpw-hit:hover{border-color:var(--cpw-blue);color:var(--cpw-blue);}",
    ".cpw-stage{position:relative;height:210px;border-radius:7px;border:1px solid var(--cpw-line);background:var(--cpw-soft);overflow:hidden;cursor:crosshair;touch-action:none;user-select:none;}",
    ".cpw-stage canvas{display:block;width:100%;height:100%;}",
    ".cpw-cross{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;border:2.5px solid var(--cpw-accent);border-radius:4px;pointer-events:none;box-shadow:0 0 0 2px rgba(255,255,255,.85);}",
    ".cpw-cross:after{content:'';position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:var(--cpw-accent);}",
    ".cpw-kp-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;flex-wrap:wrap;}",
    ".cpw-kp{display:grid;grid-template-columns:repeat(3,30px);gap:4px;}",
    ".cpw-kp button{height:28px;border-radius:4px;border:1px solid var(--cpw-line);background:var(--cpw-soft);color:var(--cpw-ink);font:700 12px 'Source Code Pro',monospace;cursor:pointer;}",
    ".cpw-kp button.active{background:var(--cpw-accent);border-color:var(--cpw-accent);color:#fff;}",
    ".cpw-m-code{font-family:'Source Code Pro',monospace;font-variant-numeric:slashed-zero tabular-nums;font-size:15px;font-weight:800;color:var(--cpw-ink);}",
    ".cpw-m-sub{font-size:11.5px;color:var(--cpw-muted);margin-top:2px;}",
    ".cpw-m-foot{display:flex;justify-content:flex-end;gap:8px;padding:10px 14px;border-top:1px solid var(--cpw-line);background:var(--cpw-soft);}"
  ].join("\n");

  class IndoorStepInput extends HTMLElement {
    static get observedAttributes() {
      return ["value", "name", "label", "placeholder", "theme", "allow-floor", "allow-via", "required"];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._cp = null;
      this._detail = { valid: false, code: "", raw: "" };
      this._pickLat = 51.507351;
      this._pickLon = -0.127758;
      this._pickZoom = 18; // ~1.2m/px grid canvas
      this._drag = null;
      this._hiddenInputs = {};
      this._viaCode = ""; // the first stop that the parking field stands for
      this._pendingFloor = false; // chosen before a code was entered
      this._pendingVia = false;
      this._formRoot = null;
      this._themeObs = null;
      this._mq = null;
      this._mqHandler = null;
    }

    connectedCallback() {
      this._render();
      this._syncTheme();
      this._watchTheme();
      this._ensureHiddenInputs();
      this._guardForm();
      var initVal = this.getAttribute("value") || "";
      var self = this;
      ensureEngine().then(function (cp) {
        self._cp = cp;
        if (initVal) {
          self._elInput.value = initVal;
          self._validate();
        }
      }).catch(function () {
        self._showStatus("warn", "Offline engine unavailable", "Ensure indoorstep.js is hosted alongside widget.js.");
      });
    }

    // The visible field is inside a shadow root, where the browser does not check it before a form is sent
    _guardForm() {
      var self = this;
      this._onSubmit = function (ev) {
        var form = ev.target;
        if (!self.hasAttribute("required") || !form || !form.contains || !form.contains(self)) return;
        if (form.noValidate || (ev.submitter && ev.submitter.formNoValidate)) return;
        if (!self._cp && self._elInput.value.trim()) return; // the code cannot be checked without the engine
        if (self.checkValidity()) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        self.reportValidity();
      };
      this._formRoot = this.getRootNode();
      this._formRoot.addEventListener("submit", this._onSubmit, true);
    }

    disconnectedCallback() {
      if (this._formRoot) {
        this._formRoot.removeEventListener("submit", this._onSubmit, true);
        this._formRoot = null;
      }
      if (this._themeObs) {
        this._themeObs.disconnect();
        this._themeObs = null;
      }
      if (this._mq && this._mqHandler && this._mq.removeEventListener) {
        this._mq.removeEventListener("change", this._mqHandler);
        this._mq = null;
        this._mqHandler = null;
      }
    }

    attributeChangedCallback(attr, oldVal, newVal) {
      if (oldVal === newVal || !this.shadowRoot || !this._elInput) return;
      if (attr === "value" && this._elInput.value !== (newVal || "")) {
        this._elInput.value = newVal || "";
        this._validate();
      } else if (attr === "theme") {
        this._syncTheme();
      } else if (attr === "label" && this._elLabel) {
        this._elLabel.textContent = newVal || "Exact Delivery IndoorStep Code";
      } else if (attr === "placeholder" && this._elInput) {
        this._elInput.placeholder = newVal || "e.g. GBLON-N398-E843-30 or tap My GPS";
      } else if (attr === "name") {
        this._ensureHiddenInputs();
        this._syncHiddenInputs();
      } else if (attr === "required" && this._elInput) {
        this._elInput.required = this.hasAttribute("required");
        this._syncValidity();
      }
    }

    checkValidity() {
      this._syncValidity();
      return this._elInput ? this._elInput.checkValidity() : true;
    }

    reportValidity() {
      this._syncValidity();
      return this._elInput ? this._elInput.reportValidity() : true;
    }

    _syncValidity() {
      if (!this._elInput) return;
      var raw = this._elInput.value.trim();
      if (this.hasAttribute("required") && !raw) {
        this._elInput.setCustomValidity("Enter a valid IndoorStep Code.");
      } else if (raw && !(this._detail && this._detail.valid)) {
        this._elInput.setCustomValidity((this._detail && this._detail.reason) || "Invalid IndoorStep Code.");
      } else {
        this._elInput.setCustomValidity("");
      }
    }

    get value() {
      return this._detail && this._detail.valid ? this._detail.code : (this._elInput ? this._elInput.value.trim() : "");
    }

    set value(v) {
      var str = v == null ? "" : String(v);
      if (this._elInput) {
        this._elInput.value = str;
        this._validate();
        this._applyPending();
      } else {
        this.setAttribute("value", str);
      }
    }

    getDetail() {
      return Object.assign({}, this._detail);
    }

    _syncTheme() {
      var pref = (this.getAttribute("theme") || "auto").toLowerCase();
      var isDark = false;
      if (pref === "dark") {
        isDark = true;
      } else if (pref === "auto") {
        var docAttr = document.documentElement.getAttribute("data-theme");
        if (docAttr === "dark") isDark = true;
        else if (docAttr === "light") isDark = false;
        else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) isDark = true;
      }
      this.setAttribute("data-cpw-dark", isDark ? "1" : "0");
    }

    _watchTheme() {
      var self = this;
      if (typeof MutationObserver !== "undefined") {
        this._themeObs = new MutationObserver(function () { self._syncTheme(); });
        this._themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
      }
      if (window.matchMedia) {
        this._mq = window.matchMedia("(prefers-color-scheme: dark)");
        this._mqHandler = function () { self._syncTheme(); };
        if (this._mq.addEventListener) this._mq.addEventListener("change", this._mqHandler);
      }
    }

    _ensureHiddenInputs() {
      var baseName = this.getAttribute("name") || "indoorstep";
      var suffixes = ["", "_lat", "_lon", "_floor", "_spot", "_via", "_google_maps", "_apple_maps", "_valid"];
      for (var i = 0; i < suffixes.length; i++) {
        var key = suffixes[i] || "_code";
        var fieldName = baseName + suffixes[i];
        var inp = this._hiddenInputs[key];
        if (!inp) {
          inp = document.createElement("input");
          inp.type = "hidden";
          inp.setAttribute("data-cpw-field", key);
          this.appendChild(inp);
          this._hiddenInputs[key] = inp;
        }
        inp.name = fieldName;
      }
    }

    _syncHiddenInputs() {
      var d = this._detail || {};
      var set = function (el, val) { if (el) el.value = val == null ? "" : String(val); };
      set(this._hiddenInputs._code, d.valid ? d.code : (this._elInput ? this._elInput.value.trim() : ""));
      set(this._hiddenInputs._lat, d.valid && isFinite(d.lat) ? d.lat.toFixed(6) : "");
      set(this._hiddenInputs._lon, d.valid && isFinite(d.lon) ? d.lon.toFixed(6) : "");
      set(this._hiddenInputs._floor, d.valid ? (d.floor || "") : "");
      set(this._hiddenInputs._spot, d.valid ? (d.spot || "") : "");
      set(this._hiddenInputs._via, d.valid ? (d.via || "") : "");
      set(this._hiddenInputs._google_maps, d.valid ? (d.googleMapsUrl || "") : "");
      set(this._hiddenInputs._apple_maps, d.valid ? (d.appleMapsUrl || "") : "");
      set(this._hiddenInputs._valid, d.valid ? "true" : "false");
    }

    _render() {
      var label = this.getAttribute("label") || "Exact Delivery IndoorStep Code";
      var ph = this.getAttribute("placeholder") || "e.g. GBLON-N398-E843-30 or tap My GPS";
      var allowFloor = this.hasAttribute("allow-floor");
      var allowVia = this.hasAttribute("allow-via");

      this.shadowRoot.innerHTML =
        "<style>" + STYLES + "</style>" +
        '<div class="cpw-wrap">' +
          '<div class="cpw-head">' +
            '<label class="cpw-label" part="label"><span id="cpw-lbl">' + escHtml(label) + '</span></label>' +
            '<span class="cpw-badge">Offline Verified &middot; 3.33 m</span>' +
          '</div>' +
          '<div class="cpw-row">' +
            '<input id="cpw-inp" class="cpw-input" part="input" type="text" autocomplete="off" spellcheck="false" placeholder="' + escHtml(ph) + '" aria-label="' + escHtml(label) + '"' + (this.hasAttribute("required") ? ' required' : '') + '>' +
            '<button type="button" id="cpw-gps" class="cpw-btn" part="button">' + ICON_GPS + '<span>My GPS</span></button>' +
            '<button type="button" id="cpw-map" class="cpw-btn cpw-btn-blue" part="button">' + ICON_MAP + '<span>Pick Pin</span></button>' +
          '</div>' +
          (allowFloor || allowVia ? (
            '<div class="cpw-opts">' +
              (allowFloor ? (
                '<select id="cpw-fl" class="cpw-select" aria-label="Floor or level">' +
                  '<option value="">2D (Street / Gate)</option>' +
                  '<option value="U0">U0 (Ground Floor)</option>' +
                  '<option value="U1">U1 (Up 1 Floor)</option>' +
                  '<option value="U2">U2 (Up 2 Floors)</option>' +
                  '<option value="U3">U3 (Up 3 Floors)</option>' +
                  '<option value="U4">U4 (Up 4 Floors)</option>' +
                  '<option value="D1">D1 (Down 1 Basement)</option>' +
                  '<option value="D2">D2 (Down 2 Basement)</option>' +
                '</select>'
              ) : "") +
              (allowVia ? (
                '<input id="cpw-via" class="cpw-mini" type="text" autocomplete="off" spellcheck="false" placeholder="Optional parking / gate pin (via)">'
              ) : "") +
            '</div>'
          ) : "") +
          '<div id="cpw-st" class="cpw-status" role="status" aria-live="polite"></div>' +
          '<div class="cpw-foot">' +
            '<span>Auto-heals typos &amp; 0/O lookalikes with zero API fees.</span>' +
            '<a href="https://indoorstep.org/" target="_blank" rel="noopener">Find my IndoorStep Code &rarr;</a>' +
          '</div>' +
        '</div>' +
        '<div id="cpw-modal-bg" class="cpw-modal-bg" role="dialog" aria-modal="true" aria-label="Pick IndoorStep location">' +
          '<div class="cpw-modal">' +
            '<div class="cpw-m-head">' +
              '<h3>Pick Exact 3.33 m Delivery Spot</h3>' +
              '<button type="button" id="cpw-m-close" class="cpw-btn">Close</button>' +
            '</div>' +
            '<div class="cpw-m-body">' +
              '<div class="cpw-search-row">' +
                '<input id="cpw-m-q" class="cpw-input" style="font-family:inherit;font-weight:500;font-size:13px" type="text" placeholder="Jump to city or landmark (e.g. London, Paris, Tokyo)...">' +
                '<button type="button" id="cpw-m-gps" class="cpw-btn">' + ICON_GPS + '<span>GPS</span></button>' +
              '</div>' +
              '<div id="cpw-m-hits" class="cpw-hits"></div>' +
              '<div id="cpw-stage" class="cpw-stage" title="Drag to fine-tune pin on the 3.33 m grid">' +
                '<canvas id="cpw-canvas"></canvas>' +
                '<div class="cpw-cross"></div>' +
              '</div>' +
              '<div class="cpw-kp-row">' +
                '<div>' +
                  '<div id="cpw-m-code" class="cpw-m-code">GBLON-N000-E000-5C</div>' +
                  '<div id="cpw-m-sub" class="cpw-m-sub">Drag grid or tap 3.33 m keypad (1&ndash;9) to fine-tune</div>' +
                '</div>' +
                '<div id="cpw-kp" class="cpw-kp" aria-label="3.33m sub-spot keypad">' +
                  '<button type="button" data-kp="1">1</button><button type="button" data-kp="2">2</button><button type="button" data-kp="3">3</button>' +
                  '<button type="button" data-kp="4">4</button><button type="button" data-kp="5">5</button><button type="button" data-kp="6">6</button>' +
                  '<button type="button" data-kp="7">7</button><button type="button" data-kp="8">8</button><button type="button" data-kp="9">9</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="cpw-m-foot">' +
              '<button type="button" id="cpw-m-cancel" class="cpw-btn">Cancel</button>' +
              '<button type="button" id="cpw-m-apply" class="cpw-btn cpw-btn-primary">Use This Pin</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      var sr = this.shadowRoot;
      this._elLabel = sr.getElementById("cpw-lbl");
      this._elInput = sr.getElementById("cpw-inp");
      this._elFloor = sr.getElementById("cpw-fl");
      this._elVia = sr.getElementById("cpw-via");
      this._elStatus = sr.getElementById("cpw-st");
      this._elModalBg = sr.getElementById("cpw-modal-bg");
      this._elStage = sr.getElementById("cpw-stage");
      this._elCanvas = sr.getElementById("cpw-canvas");
      this._elMCode = sr.getElementById("cpw-m-code");
      this._elMSub = sr.getElementById("cpw-m-sub");
      this._elMQ = sr.getElementById("cpw-m-q");
      this._elMHits = sr.getElementById("cpw-m-hits");
      this._elKp = sr.getElementById("cpw-kp");

      var self = this;
      this._elInput.addEventListener("input", function () { self._validate(); });
      this._elInput.addEventListener("change", function () { self._applyPending(); });
      if (this._elFloor) {
        this._elFloor.addEventListener("change", function () { self._pendingFloor = true; self._applyFloorOrVia(); });
      }
      if (this._elVia) {
        this._elVia.addEventListener("input", function () { self._pendingVia = true; self._applyFloorOrVia(); });
      }
      sr.getElementById("cpw-gps").addEventListener("click", function () { self._locateGPS(false); });
      sr.getElementById("cpw-map").addEventListener("click", function () { self._openModal(); });
      sr.getElementById("cpw-m-close").addEventListener("click", function () { self._closeModal(); });
      sr.getElementById("cpw-m-cancel").addEventListener("click", function () { self._closeModal(); });
      sr.getElementById("cpw-m-gps").addEventListener("click", function () { self._locateGPS(true); });
      sr.getElementById("cpw-m-apply").addEventListener("click", function () { self._applyModalPin(); });
      this._elModalBg.addEventListener("click", function (ev) {
        if (ev.target === self._elModalBg) self._closeModal();
      });
      this._elMQ.addEventListener("input", function () { self._searchModalCities(); });
      this._elKp.addEventListener("click", function (ev) {
        var btn = ev.target.closest("button[data-kp]");
        if (!btn || !self._cp) return;
        self._nudgeToKeypad(parseInt(btn.getAttribute("data-kp"), 10));
      });
      this._bindStageDrag();
    }

    _showStatus(kind, title, metaHtml, fixes) {
      var st = this._elStatus;
      if (!kind) {
        st.className = "cpw-status";
        st.innerHTML = "";
        return;
      }
      var icon = kind === "ok" ? ICON_CHECK : ICON_WARN;
      var fixHtml = "";
      if (fixes && fixes.length) {
        fixHtml = '<div class="cpw-fixes">' + fixes.map(function (c) {
          var hint = c.explanation || (c.anchor && c.anchor.name ? c.anchor.name : "");
          return '<button type="button" class="cpw-fix" data-fix="' + escHtml(c.code) + '">' +
            escHtml(c.code) + (hint ? ' <small>(' + escHtml(hint) + ')</small>' : '') +
            '</button>';
        }).join("") + '</div>';
      }
      st.className = "cpw-status show " + kind;
      st.innerHTML =
        '<div class="cpw-st-head">' + icon + '<span>' + escHtml(title) + '</span></div>' +
        (metaHtml ? '<div class="cpw-st-meta">' + metaHtml + '</div>' : '') +
        fixHtml;

      var self = this;
      var btns = st.querySelectorAll("button[data-fix]");
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener("click", function () {
          self._elInput.value = this.getAttribute("data-fix");
          self._validate();
        });
      }
    }

    _applyPending() {
      if ((this._pendingFloor || this._pendingVia) && this._detail && this._detail.valid) this._applyFloorOrVia();
    }

    // Splits the entered text into the final code and the stops before it
    _parts(raw) {
      var CP = this._cp;
      if (typeof CP.isRouteInput === "function" && CP.isRouteInput(raw)) {
        var pr = CP.parseRoute(raw);
        if (!pr || !pr.ok) return null;
        var pre = (pr.waypoints && pr.waypoints.length) ? pr.waypoints : (pr.stops || []).slice(0, -1);
        return { dest: CP.decode(pr.to.code), before: pre.map(function (s) { return s.code; }) };
      }
      return CP.validate(raw).valid ? { dest: CP.decode(raw), before: [] } : null;
    }

    // Rebuilds the code from the final code, the chosen floor and the parking or gate pin
    _applyFloorOrVia() {
      var CP = this._cp;
      if (!CP) return;
      var raw = this._elInput.value.trim();
      if (!raw) return;
      var parts = this._parts(raw);
      if (!parts) {
        this._validate();
        return;
      }
      var dec = parts.dest;
      var fl = this._elFloor ? this._elFloor.value : (dec.floor || "");
      var core = dec.coreCode || (CP.splitVerticalTail ? CP.splitVerticalTail(dec.code).main : dec.code);
      var suf = CP.formatVerticalSuffix ? CP.formatVerticalSuffix(fl, dec.spot, "", false) : ((fl ? ("-" + fl) : "") + (dec.spot ? (":" + dec.spot) : ""));
      var out = core + suf;
      var before = parts.before;
      var viaBad = "";
      if (this._elVia) {
        if (this._viaCode && before[0] === this._viaCode) before = before.slice(1);
        this._viaCode = "";
        var viaVal = this._elVia.value.trim();
        if (viaVal && CP.validate(viaVal, dec.anchor.id).valid) {
          this._viaCode = CP.decode(viaVal, dec.anchor.id).code;
          before = [this._viaCode].concat(before);
        } else {
          viaBad = viaVal;
        }
      }
      if (before.length) {
        out = typeof CP.buildRouteUrl === "function"
          ? CP.buildRouteUrl(before.concat(out)).routeCode
          : before.concat(out).join(" -> ");
      }
      this._pendingFloor = this._pendingVia = false;
      this._elInput.value = out;
      this._validate(true, viaBad);
    }

    // Shows the floor and first stop of the entered code in the two extra fields, unless the person is setting them now
    _showParts(floor, firstStop, fromFields) {
      if (this._elFloor && !this._pendingFloor) {
        if (floor && !this._elFloor.querySelector('option[value="' + floor + '"]')) {
          var opt = document.createElement("option");
          opt.value = opt.textContent = floor;
          this._elFloor.appendChild(opt);
        }
        this._elFloor.value = floor || "";
      }
      if (this._elVia && !this._pendingVia && !fromFields) {
        this._elVia.value = firstStop || "";
        this._viaCode = firstStop || "";
      }
    }

    _validate(fromFields, viaBad) {
      var CP = this._cp;
      var raw = this._elInput.value.trim();
      if (!raw) {
        this._elInput.classList.remove("is-ok", "is-err");
        this._showStatus("", "", "");
        this._detail = { valid: false, code: "", raw: "" };
        this._syncHiddenInputs();
        this._emitChange();
        return;
      }
      if (!CP) return;

      // Support unified chronological chains (STEP1 -> STEP2 -> FINAL, STEP1/STEP2/FINAL) & forgiving via aliases
      if (typeof CP.isRouteInput === "function" && CP.isRouteInput(raw)) {
        var pr = CP.parseRoute(raw);
        if (pr && pr.ok) {
          if (viaBad) {
            this._elInput.classList.remove("is-ok");
            this._detail = { valid: false, code: "", raw: raw, reason: "The parking or gate pin is not a valid IndoorStep Code." };
            this._showStatus("err", this._detail.reason, "Correct it or clear the field.");
            this._syncHiddenInputs();
            this._emitChange();
            return;
          }
          var dest = pr.to;
          var preStops = (pr.waypoints && pr.waypoints.length) ? pr.waypoints : ((pr.stops && pr.stops.length > 1) ? pr.stops.slice(0, -1) : []);
          var firstStep = preStops[0] || pr.from;
          var lockStep1 = pr.originMode === "step1" && pr.from && pr.from.code !== dest.code;
          var midStops = lockStep1 ? preStops.slice(1) : preStops;
          var wpStr = midStops.slice(0, 9).map(function (v) { return v.lat.toFixed(6) + "," + v.lon.toFixed(6); }).join("|");
          var gUrl = "https://www.google.com/maps/dir/?api=1&destination=" + dest.lat.toFixed(6) + "," + dest.lon.toFixed(6) +
            (lockStep1 ? "&origin=" + pr.from.lat.toFixed(6) + "," + pr.from.lon.toFixed(6) : "") +
            (wpStr ? "&waypoints=" + encodeURIComponent(wpStr) : "");
          var aTarget = firstStep || dest;
          var aUrl = lockStep1
            ? ("https://maps.apple.com/?saddr=" + pr.from.lat.toFixed(6) + "," + pr.from.lon.toFixed(6) + "&daddr=" + dest.lat.toFixed(6) + "," + dest.lon.toFixed(6) + "&dirflg=d")
            : ("https://maps.apple.com/?daddr=" + aTarget.lat.toFixed(6) + "," + aTarget.lon.toFixed(6) + "&dirflg=d");
          this._elInput.classList.add("is-ok");
          this._elInput.classList.remove("is-err");
          this._pickLat = dest.lat;
          this._pickLon = dest.lon;
          this._showParts(dest.floor, firstStep ? firstStep.code : "", fromFields);
          this._detail = {
            valid: true,
            code: pr.routeCode,
            lat: dest.lat,
            lon: dest.lon,
            floor: dest.floor || "",
            spot: dest.spot || "",
            via: firstStep ? firstStep.code : "",
            city: dest.anchor ? dest.anchor.name : "",
            googleMapsUrl: gUrl,
            appleMapsUrl: aUrl,
            raw: raw
          };
          this._showStatus(
            "ok",
            "Verified " + (pr.stops ? pr.stops.length : 2) + "-Step Route: " + pr.routeCode,
            (firstStep ? 'Step 1 (Park / Gate): <span class="cpw-mono">' + escHtml(firstStep.code) + '</span> &rarr; ' : '') +
            'Final: <span class="cpw-mono">' + escHtml(dest.code) + '</span>'
          );
          this._syncHiddenInputs();
          this._emitChange();
          return;
        }
      }

      var v = CP.validate(raw);
      if (v.valid && viaBad) {
        // Without this, the order would be sent without the parking or gate pin that the person is entering
        this._elInput.classList.remove("is-ok");
        this._detail = { valid: false, code: "", raw: raw, reason: "The parking or gate pin is not a valid IndoorStep Code." };
        this._showStatus("err", this._detail.reason, "Correct it or clear the field.");
        this._syncHiddenInputs();
        this._emitChange();
        return;
      }
      if (v.valid) {
        var dec = CP.decode(raw);
        var gMaps = "https://www.google.com/maps/search/?api=1&query=" + dec.lat.toFixed(6) + "," + dec.lon.toFixed(6);
        var aMaps = "https://maps.apple.com/?q=" + dec.lat.toFixed(6) + "," + dec.lon.toFixed(6) + "&ll=" + dec.lat.toFixed(6) + "," + dec.lon.toFixed(6);
        this._elInput.classList.add("is-ok");
        this._elInput.classList.remove("is-err");
        this._pickLat = dec.lat;
        this._pickLon = dec.lon;
        this._showParts(dec.floor, "", fromFields);
        this._detail = {
          valid: true,
          code: dec.code,
          lat: dec.lat,
          lon: dec.lon,
          floor: dec.floor || "",
          spot: dec.spot || "",
          via: "",
          city: dec.anchor ? dec.anchor.name : "",
          googleMapsUrl: gMaps,
          appleMapsUrl: aMaps,
          raw: raw
        };
        var extra = (dec.anchor ? escHtml(dec.anchor.name) + " &middot; " : "") +
          dec.lat.toFixed(5) + ", " + dec.lon.toFixed(5) +
          (dec.floor ? " &middot; Floor " + escHtml(dec.floor) : "") +
          (v.confusableHealed ? " &middot; Auto-healed 0/O or 1/I/l" : "");
        this._showStatus("ok", "Verified 3.33 m Pin: " + dec.code, extra);
        this._syncHiddenInputs();
        this._emitChange();
        return;
      }

      // Forgiving shorthand auto-padding (e.g. gboxfN12E21q -> GBOXF-N012-E002-1Q) via CP.parseAny
      if (typeof CP.parseAny === "function" && /^[A-Z0-9]{5}[-·\s]?[NS]/i.test(raw)) {
        var pa = CP.parseAny(raw);
        if (pa && pa.ok && pa.autoPadded && pa.canonicalCode) {
          var pDec = CP.decode(pa.canonicalCode);
          var gMapsP = "https://www.google.com/maps/search/?api=1&query=" + pDec.lat.toFixed(6) + "," + pDec.lon.toFixed(6);
          var aMapsP = "https://maps.apple.com/?q=" + pDec.lat.toFixed(6) + "," + pDec.lon.toFixed(6) + "&ll=" + pDec.lat.toFixed(6) + "," + pDec.lon.toFixed(6);
          this._elInput.classList.add("is-ok");
          this._elInput.classList.remove("is-err");
          this._pickLat = pDec.lat;
          this._pickLon = pDec.lon;
          this._detail = {
            valid: true, code: pDec.code, lat: pDec.lat, lon: pDec.lon,
            floor: pDec.floor || "", spot: pDec.spot || "", via: "",
            city: pDec.anchor ? pDec.anchor.name : "",
            googleMapsUrl: gMapsP, appleMapsUrl: aMapsP, raw: raw
          };
          this._showStatus(
            "ok",
            "Auto-expanded shorthand → " + pDec.code,
            (pDec.anchor ? escHtml(pDec.anchor.name) + " &middot; " : "") + pDec.lat.toFixed(5) + ", " + pDec.lon.toFixed(5),
            [{ code: pDec.code, anchor: pDec.anchor }]
          );
          this._syncHiddenInputs();
          this._emitChange();
          return;
        }
      }

      // Invalid -> show GF(32) offline typo / shorthand suggestions!
      this._elInput.classList.add("is-err");
      this._elInput.classList.remove("is-ok");
      var fixes = (v.corrections && v.corrections.length) ? v.corrections : (CP.suggestCorrections ? CP.suggestCorrections(raw, null, null, 12) : []);
      this._detail = { valid: false, code: "", raw: raw, reason: v.reason || "Invalid IndoorStep Code" };
      this._showStatus(
        "err",
        fixes.length ? ("Typo caught offline - " + fixes.length + " valid " + (fixes.length === 1 ? "repair:" : "possibilities (pick one):")) : (v.reason || "Invalid IndoorStep Code format"),
        fixes.length ? escHtml(v.reason || "GF(32) checksum caught a typo before dispatch.") : "Expected format: GBLON-N398-E843-30 (optional -U2 floor or :GATE2 label)",
        fixes
      );
      this._syncHiddenInputs();
      this._emitChange();
    }

    _emitChange() {
      this._syncValidity();
      var detail = this.getDetail();
      this.dispatchEvent(new CustomEvent("indoorstep-change", {
        bubbles: true,
        composed: true,
        detail: detail
      }));
    }

    // A new final position keeps the parking or gate pin that is already in its field
    _setPin(code) {
      this._elInput.value = code;
      if (this._elVia && this._elVia.value.trim()) this._applyFloorOrVia();
      else this._validate();
    }

    _locateGPS(inModal) {
      var self = this;
      if (!navigator.geolocation) {
        this._showStatus("warn", "GPS unavailable in this browser", "Tap Pick Pin to drop a pin manually.");
        return;
      }
      this._showStatus("warn", "Reading device GPS...", "Pin is computed 100% locally in your browser.");
      navigator.geolocation.getCurrentPosition(function (pos) {
        self._pickLat = pos.coords.latitude;
        self._pickLon = pos.coords.longitude;
        if (inModal) {
          self._drawGridStage();
        } else if (self._cp) {
          var fl = self._elFloor ? self._elFloor.value : "";
          var enc = self._cp.encode(self._pickLat, self._pickLon, fl ? { floor: fl } : {});
          self._setPin(enc.code);
        }
      }, function (err) {
        self._showStatus("warn", "Could not read GPS", escHtml(err && err.message ? err.message : "Permission denied. Use Pick Pin instead."));
      }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 15000 });
    }

    _openModal() {
      this._elModalBg.classList.add("open");
      var self = this;
      ensureEngine().then(function (cp) {
        self._cp = cp;
        requestAnimationFrame(function () { self._drawGridStage(); });
      });
    }

    _closeModal() {
      this._elModalBg.classList.remove("open");
    }

    _searchModalCities() {
      if (!this._cp || !this._cp.searchCities) return;
      var q = this._elMQ.value.trim();
      if (q.length < 2) {
        this._elMHits.innerHTML = "";
        return;
      }
      var hits = this._cp.searchCities(q, 5) || [];
      var self = this;
      this._elMHits.innerHTML = hits.map(function (h, i) {
        return '<button type="button" class="cpw-hit" data-hi="' + i + '">' + escHtml(h.name) + ' (' + escHtml(h.id) + ')</button>';
      }).join("");
      var btns = this._elMHits.querySelectorAll("button[data-hi]");
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener("click", function () {
          var h = hits[parseInt(this.getAttribute("data-hi"), 10)];
          if (!h) return;
          self._pickLat = h.lat;
          self._pickLon = h.lon;
          self._elMHits.innerHTML = "";
          self._elMQ.value = h.name;
          self._drawGridStage();
        });
      }
    }

    _nudgeToKeypad(kp) {
      if (!this._cp || kp < 1 || kp > 9) return;
      var cur = this._cp.encode(this._pickLat, this._pickLon);
      var core14 = cur.code.slice(0, 5) + cur.code.slice(6, 10) + cur.code.slice(11, 15) + String(kp);
      var chk = this._cp.calcCheckChar(core14);
      if (!chk) return;
      var dec = this._cp.decode(core14 + chk);
      this._pickLat = dec.lat;
      this._pickLon = dec.lon;
      this._drawGridStage();
    }

    _bindStageDrag() {
      var self = this;
      var st = this._elStage;
      var metersPerPx = 0.28; // ~12px per 3.33 m square
      function start(x, y) { self._drag = { x: x, y: y, lat: self._pickLat, lon: self._pickLon }; }
      function move(x, y) {
        if (!self._drag || !self._cp) return;
        var dx = x - self._drag.x;
        var dy = y - self._drag.y;
        var dN = dy * metersPerPx; // drag down -> move north
        var dE = -dx * metersPerPx; // drag right -> move west
        var mLat = self._cp.mPerDegLat ? self._cp.mPerDegLat(self._drag.lat) : 111132.9;
        var nLat = Math.max(-89.99, Math.min(89.99, self._drag.lat + dN / mLat));
        var mLon = self._cp.mPerDegLon ? self._cp.mPerDegLon(nLat) : (111320 * Math.cos(nLat * Math.PI / 180));
        var nLon = self._drag.lon + dE / Math.max(100, mLon);
        self._pickLat = nLat;
        self._pickLon = ((nLon + 180) % 360 + 360) % 360 - 180;
        self._drawGridStage();
      }
      function end() { self._drag = null; }
      st.addEventListener("pointerdown", function (e) {
        st.setPointerCapture && st.setPointerCapture(e.pointerId);
        start(e.clientX, e.clientY);
      });
      st.addEventListener("pointermove", function (e) { if (self._drag) move(e.clientX, e.clientY); });
      st.addEventListener("pointerup", end);
      st.addEventListener("pointercancel", end);
    }

    _drawGridStage() {
      if (!this._cp || !this._elCanvas) return;
      var enc = this._cp.encode(this._pickLat, this._pickLon);
      var fl = this._elFloor ? this._elFloor.value : "";
      var displayCode = enc.code + (fl ? "/" + fl : "");
      this._elMCode.textContent = displayCode;
      this._elMSub.textContent = (enc.anchor ? enc.anchor.name + " · " : "") +
        this._pickLat.toFixed(5) + ", " + this._pickLon.toFixed(5) + " · Drag grid to adjust 3.33 m square";

      var kpDigit = parseInt(enc.code[16], 10);
      var kpBtns = this._elKp.querySelectorAll("button[data-kp]");
      for (var i = 0; i < kpBtns.length; i++) {
        kpBtns[i].classList.toggle("active", parseInt(kpBtns[i].getAttribute("data-kp"), 10) === kpDigit);
      }

      var rect = this._elStage.getBoundingClientRect();
      var w = Math.max(260, Math.round(rect.width || 420));
      var h = Math.max(180, Math.round(rect.height || 210));
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      this._elCanvas.width = w * dpr;
      this._elCanvas.height = h * dpr;
      var ctx = this._elCanvas.getContext("2d");
      ctx.scale(dpr, dpr);

      var dark = this.getAttribute("data-cpw-dark") === "1";
      ctx.fillStyle = dark ? "#0b1220" : "#f4f7fb";
      ctx.fillRect(0, 0, w, h);

      // Draw crisp 10 m blocks and 3.33 m IndoorStep sub-squares anchored to real WGS84 meters
      var mPerPx = 0.28;
      var pxPer3m = (10 / 3) / mPerPx;
      var pxPer10m = 10 / mPerPx;
      var dec = this._cp.decode(enc.code);
      var mLat = this._cp.mPerDegLat ? this._cp.mPerDegLat(enc.anchor.lat) : 111132.9;
      var mLon = this._cp.mPerDegLon ? this._cp.mPerDegLon(this._pickLat) : (111320 * Math.cos(this._pickLat * Math.PI / 180));
      var offN = (this._pickLat - enc.anchor.lat) * mLat;
      var dLon = this._cp.wrapDeltaLon ? this._cp.wrapDeltaLon(this._pickLon - enc.anchor.lon) : (this._pickLon - enc.anchor.lon);
      var offE = dLon * mLon;
      var posMod = function (v, m) { return ((v % m) + m) % m; };
      var ox = (w / 2) - (posMod(offE, 10) / mPerPx);
      var oy = (h / 2) + (posMod(offN, 10) / mPerPx);

      // 3.33 m fine grid
      ctx.strokeStyle = dark ? "rgba(148,163,184,.18)" : "rgba(24,26,23,.12)";
      ctx.lineWidth = 1;
      for (var gx = posMod(ox, pxPer3m); gx < w; gx += pxPer3m) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (var gy = posMod(oy, pxPer3m); gy < h; gy += pxPer3m) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }
      // 10 m major block grid
      ctx.strokeStyle = dark ? "rgba(96,165,250,.38)" : "rgba(30,111,217,.30)";
      ctx.lineWidth = 1.3;
      for (var bx = posMod(ox, pxPer10m); bx < w; bx += pxPer10m) {
        ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx, h); ctx.stroke();
      }
      for (var by = posMod(oy, pxPer10m); by < h; by += pxPer10m) {
        ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(w, by); ctx.stroke();
      }
      // Highlight current snapped 3.33 m square
      var cellDx = ((dec.lon - this._pickLon) * mLon) / mPerPx;
      var cellDy = -((dec.lat - this._pickLat) * mLat) / mPerPx;
      ctx.fillStyle = "rgba(240,90,40,.22)";
      ctx.strokeStyle = "#C93B2B";
      ctx.lineWidth = 2;
      ctx.fillRect(w / 2 + cellDx - pxPer3m / 2, h / 2 + cellDy - pxPer3m / 2, pxPer3m, pxPer3m);
      ctx.strokeRect(w / 2 + cellDx - pxPer3m / 2, h / 2 + cellDy - pxPer3m / 2, pxPer3m, pxPer3m);

      // Compass rose N label
      ctx.fillStyle = dark ? "#94a3b8" : "#475569";
      ctx.font = "700 11px sans-serif";
      ctx.fillText("N ↑", 10, 18);
      ctx.fillText("10 m blocks · 3.33 m squares", 10, h - 10);
    }

    _applyModalPin() {
      if (!this._cp) return;
      var fl = this._elFloor ? this._elFloor.value : "";
      var enc = this._cp.encode(this._pickLat, this._pickLon, fl ? { floor: fl } : {});
      this._setPin(enc.code);
      this._closeModal();
    }
  }

  if (!window.customElements.get("indoorstep-input")) {
    window.customElements.define("indoorstep-input", IndoorStepInput);
  }
  root.IndoorStepWidget = { version: "1.0.0", elementName: "indoorstep-input" };
})(typeof window !== "undefined" ? window : globalThis);
