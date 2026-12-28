// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Lazy Admin Shared-Pack Queue, Delete & Restore Controller.
 * Extracted from web/app-main.js into the lazy `extras.*.min.js` chunk
 * so public shoppers pay 0 KB boot cost for admin-only pack moderation controls.
 */
(function (root) {
  "use strict";

  function initAdminPackControls(deps) {
    const {
      $, state, PACKS,
      getActiveIndoorPack, isEffectiveAppAdmin, appApiUrl, escapeHtml, toast,
      refreshSharedRegistryPacks, launchSharedPackById, renderLiveSafetyBanner,
      syncIndoorMapView, syncActiveVenueBadge, renderVenuesPanel,
      syncDesktopPhoneQr, scheduleNavHistorySync
    } = deps;

    function getAdminSessionToken() {
      const inp = $("venues-admin-tok");
      const v = inp ? inp.value.trim() : "";
      if (v) {
        try { sessionStorage.setItem("indoorstep_admin_tok", v); } catch (_e) {}
        return v;
      }
      try { return sessionStorage.getItem("indoorstep_admin_tok") || ""; } catch (_e) { return ""; }
    }

    function syncLocalDeleteButton() {
      const btn = $("btn-local-del-active");
      if (!btn) return;
      const pk = state.indoorHidden ? null : getActiveIndoorPack();
      const isBuiltIn = pk && /^(?:st-marys-paddington-indoor|oxford-science-campus-indoor|bluewater-shopping-centre-kent|hamad-airport-doha-indoor)(?:-(?:public|courier|staff))?$/.test(String(pk.id || "").toLowerCase());
      btn.style.display = (pk && !isBuiltIn) ? "block" : "none";
    }

    async function loadAdminPendingQueue() {
      const st = $("venues-admin-st");
      const list = $("venues-admin-pend-list");
      const tok = getAdminSessionToken();
      const hasCookie = isEffectiveAppAdmin();
      if (!tok && !hasCookie) { if (st) st.textContent = "Sign in at /admin first to view pending approvals."; return; }
      if (st) st.textContent = "Loading pending approval requests...";
      try {
        const hdrs = tok ? { "Authorization": "Bearer " + tok } : {};
        const r = await fetch(appApiUrl("/v1/packs/pending"), { credentials: "same-origin", headers: hdrs });
        const j = await r.json().catch(() => ({ ok: false, error: "HTTP " + r.status }));
        if (!r.ok || !j.ok) { if (st) st.textContent = (j && j.error) || ("Auth failed (HTTP " + r.status + ")"); return; }
        if (st) st.innerHTML = "<strong>" + j.count + " pending</strong> request(s) &middot; Decide in <a href=\"./admin.html\" target=\"_blank\" rel=\"noopener\"><strong>/admin</strong> &nearr;</a>";
        if (list) {
          list.innerHTML = (j.pending || []).map((p) => {
            const ex = p.diff && p.diff.existing, pr = p.diff && p.diff.proposed;
            const summary = p.action === "delete"
              ? (p.supersededByPackId
                ? ("AUTO-DELETE OLD VERSION · replaced by " + p.supersededByPackId + " (" + (ex ? ex.spots : 0) + " → " + (pr ? pr.spots : 0) + " spots)")
                : ("DELETE · currently " + (ex ? ex.spots : 0) + " spots"))
              : ("OVERWRITE · " + (ex ? ex.spots : 0) + " → " + (pr ? pr.spots : 0) + " spots");
            return '<div class="v-pend-item">' +
              '<div><strong>' + escapeHtml(p.venueName || p.targetPackId) + '</strong> <code>' + escapeHtml(p.requestId) + '</code></div>' +
              '<div style="color:var(--muted)">' + escapeHtml(summary) + '</div>' +
              '<div><a href="./admin.html" target="_blank" rel="noopener">Review &amp; Approve in /admin &nearr;</a></div>' +
            '</div>';
          }).join("") || '<div style="font-size:11px;color:var(--muted)">No pending overwrite or delete requests.</div>';
        }
      } catch (e) {
        if (st) st.textContent = "Queue fetch failed: " + e.message;
      }
    }

    if ($("venues-admin-tok") && !$("venues-admin-tok").dataset.adminBound) {
      $("venues-admin-tok").dataset.adminBound = "1";
      try { const s = sessionStorage.getItem("indoorstep_admin_tok"); if (s) $("venues-admin-tok").value = s; } catch (_e) {}
    }
    if ($("btn-admin-load-pend") && !$("btn-admin-load-pend").dataset.adminBound) {
      $("btn-admin-load-pend").dataset.adminBound = "1";
      $("btn-admin-load-pend").addEventListener("click", loadAdminPendingQueue);
    }
    if ($("btn-admin-req-del") && !$("btn-admin-req-del").dataset.adminBound) {
      $("btn-admin-req-del").dataset.adminBound = "1";
      $("btn-admin-req-del").addEventListener("click", async () => {
        const st = $("venues-admin-st");
        const pk = state.indoorHidden ? null : getActiveIndoorPack();
        if (!pk || !pk.id) { if (st) st.textContent = "Open the shared venue pack you want to delete first."; return; }
        const tok = getAdminSessionToken();
        const hasCookie = isEffectiveAppAdmin();
        if (!tok && !hasCookie) { if (st) st.textContent = "Sign in at /admin first to authenticate delete requests."; return; }
        if (st) st.textContent = "Queueing delete request in /admin...";
        try {
          const hdrs = { "Content-Type": "application/json" };
          if (tok) hdrs["Authorization"] = "Bearer " + tok;
          const r = await fetch(appApiUrl("/v1/packs/" + encodeURIComponent(pk.id) + "/request-delete"), {
            method: "POST",
            credentials: "same-origin",
            headers: hdrs,
            body: JSON.stringify({ requestedBy: "Admin Web App", reason: "Requested delete of " + pk.name + " from Locations panel" })
          });
          const j = await r.json().catch(() => ({ ok: false, error: "HTTP " + r.status }));
          if (!r.ok || !j.ok) { if (st) st.textContent = (j && j.error) || ("Delete request failed (HTTP " + r.status + ")"); return; }
          if (st) st.innerHTML = '&#x23F3; Delete request queued (<code>' + escapeHtml(j.requestId) + '</code>). <a href="./admin.html" target="_blank" rel="noopener">Review &amp; Approve in /admin &nearr;</a>';
          toast("Delete request queued — approve in /admin");
          loadAdminPendingQueue();
        } catch (e) {
          if (st) st.textContent = "Request failed: " + e.message;
        }
      });
    }
    if ($("btn-admin-restore") && !$("btn-admin-restore").dataset.adminBound) {
      $("btn-admin-restore").dataset.adminBound = "1";
      $("btn-admin-restore").addEventListener("click", async () => {
        const st = $("venues-admin-st");
        const pk = state.indoorHidden ? null : getActiveIndoorPack();
        const targetId = (pk && pk.id) || prompt("Enter Pack ID to restore from 30-day backup (e.g. festival-place-public):");
        if (!targetId) return;
        const tok = getAdminSessionToken();
        const hasCookie = isEffectiveAppAdmin();
        if (!tok && !hasCookie) { if (st) st.textContent = "Sign in at /admin first to restore backups."; return; }
        try {
          const hdrs = { "Content-Type": "application/json" };
          if (tok) hdrs["Authorization"] = "Bearer " + tok;
          const r = await fetch(appApiUrl("/v1/packs/" + encodeURIComponent(targetId.trim()) + "/restore"), {
            method: "POST",
            credentials: "same-origin",
            headers: hdrs,
            body: JSON.stringify({})
          });
          const j = await r.json().catch(() => ({ ok: false, error: "HTTP " + r.status }));
          if (!r.ok || !j.ok) { if (st) st.textContent = (j && j.error) || ("Restore failed (HTTP " + r.status + ")"); return; }
          if (st) st.textContent = "✓ Restored " + j.packId + " to v" + j.version + " (from " + j.restoredFrom + ")";
          toast("♻ Restored " + j.packId + " (v" + j.version + ") ✓");
          await refreshSharedRegistryPacks("hard");
          await launchSharedPackById(j.packId);
        } catch (e) {
          if (st) st.textContent = "Restore failed: " + e.message;
        }
      });
    }
    if ($("btn-local-del-active") && !$("btn-local-del-active").dataset.adminBound) {
      $("btn-local-del-active").dataset.adminBound = "1";
      $("btn-local-del-active").addEventListener("click", () => {
        const pk = state.indoorHidden ? null : getActiveIndoorPack();
        if (!pk || !pk.id || !PACKS || !PACKS.deleteStoredPack) return;
        PACKS.deleteStoredPack(pk.id);
        state.indoorPack = null;
        state.indoorHidden = true;
        state.venuesDrill = { packId: "", wing: "" };
        renderLiveSafetyBanner(null);
        syncIndoorMapView();
        syncActiveVenueBadge(null);
        renderVenuesPanel();
        syncLocalDeleteButton();
        if (typeof syncDesktopPhoneQr === "function") syncDesktopPhoneQr();
        if (typeof scheduleNavHistorySync === "function") scheduleNavHistorySync("replace");
        toast("Removed \"" + pk.name + "\" from this device");
      });
    }

    return { getAdminSessionToken, syncLocalDeleteButton, loadAdminPendingQueue };
  }

  root.IndoorStepAdminControls = { init: initAdminPackControls };
})(typeof window !== "undefined" ? window : globalThis);
