// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Modular Venue Conversion & Consumer Sharing UX (Zero Dependencies)
 *
 * Extracted out of web/app-main.js to keep client code modular:
 *   1. B2B "Claim & Verify This Venue (Free)" modal (#claim-venue-modal)
 *      -> Opens from Unofficial AI Map badge / popover / Locations panel
 *      -> Submits cleanly to POST /v1/venue/claim
 *   2. Prominent 1-Tap WhatsApp "Meet Me Here" button (#pc-wa-meet) on #pin-card
 *      -> Formats active pin label, floor, venue & live deep-link into https://wa.me/?text=...
 */
(function (root) {
  "use strict";

  function $(id) { return document.getElementById(id); }

  function buildWhatsAppMeetUrl(info) {
    const o = info || {};
    const lang = String(o.lang || (root.IndoorStepI18n && typeof root.IndoorStepI18n.getLang === "function" ? root.IndoorStepI18n.getLang() : "en")).toLowerCase();
    const isId = lang === "id" || lang.startsWith("id-");
    const place = String(o.place || "").trim() || (isId ? "titik dalam ruangan ini" : "this indoor spot");
    const floor = String(o.floor || "").trim();
    const venue = String(o.venue || "").trim();
    const url = String(o.url || (typeof location !== "undefined" ? location.href : "https://indoorstep.org/app")).trim();
    const ctxParts = [];
    if (floor) ctxParts.push(floor);
    if (venue && !place.toLowerCase().includes(venue.toLowerCase())) ctxParts.push(venue);
    const ctx = ctxParts.length ? (" (" + ctxParts.join(" · ") + ")") : "";
    const msg = isId
      ? ("Temui saya di " + place + ctx + " — panduan jalan kaki 3D: " + url)
      : ("Meet me at " + place + ctx + " — live 3D walking directions: " + url);
    return "https://wa.me/?text=" + encodeURIComponent(msg);
  }

  function extractActivePinInfo() {
    const titleEl = $("pin-place-title") || $("pin-title") || $("pin-text") || $("pin-code");
    const subEl = $("pin-subtitle");
    const scopeEl = $("search-scope-txt");
    const sheetEl = $("main-sheet");
    const isIndoorPin = Boolean(sheetEl && sheetEl.classList.contains("is-indoor-place"));
    const activeFlBtn = isIndoorPin ? document.querySelector(".fl-btn.active") : null;
    const place = (titleEl && titleEl.textContent || "").trim();
    const sub = (subEl && subEl.textContent || "").trim();
    let floor = "";
    const flMatch = sub.match(/\b(Ground Floor|Floor\s+\d+(?:\.\d+)?|Basement\s+B?\d+|Mezzanine|Lower Ground|Fl\s+[GB0-9.]+)\b/i);
    if (flMatch) floor = flMatch[1];
    else if (isIndoorPin && activeFlBtn && activeFlBtn.textContent) floor = "Floor " + activeFlBtn.textContent.trim();
    const venue = isIndoorPin
      ? ((root.IndoorStepActiveVenueMeta && root.IndoorStepActiveVenueMeta.venueName) || (scopeEl && scopeEl.textContent || "").trim())
      : "";
    return {
      place: place || "this location",
      floor,
      venue,
      url: location.href
    };
  }

  function shareWhatsAppFromPinCard() {
    const info = extractActivePinInfo();
    const waUrl = buildWhatsAppMeetUrl(info);
    try {
      window.open(waUrl, "_blank", "noopener,noreferrer");
    } catch (_e) {
      location.href = waUrl;
    }
    return waUrl;
  }

  function openClaimModal(meta) {
    const modal = $("claim-venue-modal");
    if (!modal) return false;
    const m = meta || root.IndoorStepActiveVenueMeta || {};
    const scopeTxt = ($("search-scope-txt") && $("search-scope-txt").textContent || "").trim();
    const vIn = $("cvm-venue");
    const pIn = $("cvm-pack");
    const st = $("cvm-status");
    if (vIn) vIn.value = String(m.venueName || scopeTxt || "").trim();
    if (pIn) pIn.value = String(m.packId || "").trim();
    if (st) { st.className = "cvm-status"; st.textContent = ""; }
    const aiPop = $("indoor-ai-pop");
    if (aiPop) aiPop.classList.remove("show");
    modal.classList.add("show", "open");
    modal.setAttribute("aria-hidden", "false");
    setTimeout(() => {
      const focusTarget = (vIn && !vIn.value) ? vIn : $("cvm-name");
      if (focusTarget) try { focusTarget.focus(); } catch (_e) {}
    }, 40);
    return true;
  }

  function closeClaimModal() {
    const modal = $("claim-venue-modal");
    if (!modal) return;
    modal.classList.remove("show", "open");
    modal.setAttribute("aria-hidden", "true");
  }

  let featuredStripDismissed = false;
  try {
    featuredStripDismissed = sessionStorage.getItem("indoorstep_fv_dismissed") === "1";
  } catch (_e) {}

  function syncFeaturedVenuesStrip(isActiveVenue) {
    const strip = $("featured-venues-strip");
    if (!strip) return;
    let urlHasScope = false;
    try {
      const qs = new URLSearchParams(location.search || "");
      urlHasScope = Boolean(qs.get("packId") || qs.get("pack") || qs.get("packurl") || qs.get("dir") === "1" || qs.get("embed") === "1" || qs.get("kiosk") === "1" || qs.get("preview"));
    } catch (_e) {}
    const body = document.body;
    const blockedByUi = Boolean(
      featuredStripDismissed ||
      isActiveVenue ||
      (isActiveVenue === undefined && urlHasScope) ||
      (body && (body.classList.contains("is-embed") || body.classList.contains("is-kiosk") || body.classList.contains("has-wayfind")))
    );
    strip.classList.toggle("show", !blockedByUi);
    strip.setAttribute("aria-hidden", blockedByUi ? "true" : "false");
    if (!blockedByUi) hydrateFeaturedVenuesStrip();
  }

  let _fvHydrated = false;
  function hydrateFeaturedVenuesStrip() {
    if (_fvHydrated || typeof fetch !== "function") return;
    const box = $("fv-chips") || document.querySelector("#featured-venues-strip .fv-chips");
    if (!box) return;
    _fvHydrated = true;
    fetch("/v1/packs", { credentials: "same-origin" })
      .then((r) => (r && r.ok ? r.json() : null))
      .then((data) => {
        const list = (data && (data.packs || data.items)) || [];
        if (!Array.isArray(list) || !list.length) return;
        const sectorLbl = { mall: "Mall", hospital: "Hospital", university: "Campus", airport: "Airport", museum: "Museum", station: "Station" };
        const chips = list.slice(0, 5).map((p) => {
          const id = String(p.id || "").trim();
          const name = String(p.name || id).trim();
          const sub = [p.city || p.country || "", sectorLbl[String(p.sector || "").toLowerCase()] || "3D Map"].filter(Boolean).join(" · ");
          return '<a class="fv-chip" href="?packId=' + encodeURIComponent(id) + '"><strong>' + esc(name) + "</strong><span>" + esc(sub) + "</span></a>";
        });
        chips.push('<a class="fv-chip" href="?demo=mall"><strong>Bluewater 3D Demo</strong><span>Interactive · 3D</span></a>');
        box.innerHTML = chips.join("");
      })
      .catch(() => { _fvHydrated = false; });
  }

  function initVenueUx() {
    // 0. Dismissible unscoped "Explore Live 3D Venues" flagship strip
    const fvClose = $("fv-strip-close");
    if (fvClose) {
      fvClose.addEventListener("click", () => {
        featuredStripDismissed = true;
        try { sessionStorage.setItem("indoorstep_fv_dismissed", "1"); } catch (_e) {}
        syncFeaturedVenuesStrip(true);
      });
    }
    syncFeaturedVenuesStrip();

    // 1. Delegated click handler for all "Claim & Verify Free" triggers
    document.addEventListener("click", (ev) => {
      const claimBtn = ev.target && ev.target.closest ? ev.target.closest("[data-open-claim-venue]") : null;
      if (claimBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        openClaimModal({
          venueName: claimBtn.getAttribute("data-venue-name") || (root.IndoorStepActiveVenueMeta && root.IndoorStepActiveVenueMeta.venueName) || "",
          packId: claimBtn.getAttribute("data-pack-id") || (root.IndoorStepActiveVenueMeta && root.IndoorStepActiveVenueMeta.packId) || ""
        });
        return;
      }
      const waBtn = ev.target && ev.target.closest ? ev.target.closest("#pc-wa-meet") : null;
      if (waBtn) {
        ev.preventDefault();
        shareWhatsAppFromPinCard();
        return;
      }
      if (ev.target && ev.target.id === "claim-venue-modal") {
        closeClaimModal();
      }
    });

    const closeBtn = $("cvm-close");
    if (closeBtn) closeBtn.addEventListener("click", closeClaimModal);

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        const modal = $("claim-venue-modal");
        if (modal && modal.classList.contains("open")) closeClaimModal();
      }
    });

    // 2. Claim Venue form submission -> POST /v1/venue/claim
    const form = $("cvm-form");
    if (form) {
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const st = $("cvm-status");
        const submitBtn = $("cvm-submit");
        const payload = {
          venueName: ($("cvm-venue") && $("cvm-venue").value || "").trim(),
          packId: ($("cvm-pack") && $("cvm-pack").value || "").trim(),
          contactName: ($("cvm-name") && $("cvm-name").value || "").trim(),
          workEmail: ($("cvm-email") && $("cvm-email").value || "").trim(),
          role: ($("cvm-role") && $("cvm-role").value) || "mall_manager",
          planInterest: ($("cvm-plan") && $("cvm-plan").value) || "free_verify",
          website: ($("cvm-site") && $("cvm-site").value || "").trim(),
          notes: ($("cvm-notes") && $("cvm-notes").value || "").trim(),
          source: "app_claim_modal"
        };
        if (!payload.venueName || !payload.contactName || !payload.workEmail) {
          if (st) {
            st.className = "cvm-status err";
            st.textContent = "Please enter the venue name, your name, and work email.";
          }
          return;
        }
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Submitting…"; }
        try {
          const resp = await fetch("/v1/venue/claim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.ok) {
            if (st) {
              st.className = "cvm-status ok";
              st.textContent = (data.message || "Claim submitted!") + (data.claimId ? (" (Ref: " + data.claimId + ")") : "");
            }
            if ($("cvm-notes")) $("cvm-notes").value = "";
          } else {
            if (st) {
              st.className = "cvm-status err";
              st.textContent = data.error || "Please check your details and try again.";
            }
          }
        } catch (_err) {
          if (st) {
            st.className = "cvm-status err";
            st.textContent = "Offline or network error — you can also claim at indoorstep.org/pricing#claim.";
          }
        } finally {
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Submit Free Verification Request →"; }
        }
      });
    }
  }

  root.IndoorStepVenueUx = {
    openClaimModal,
    closeClaimModal,
    buildWhatsAppMeetUrl,
    shareWhatsAppFromPinCard,
    syncFeaturedVenuesStrip
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initVenueUx);
    } else {
      initVenueUx();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
