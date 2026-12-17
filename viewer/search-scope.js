// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep Location-Scoped Search, Amenity Chips, >2 km Handoff & "Search this area" Module
 * Shared between browser (web/app.html, mobile-offline.html) and Node unit tests.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.IndoorStepSearchScope = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SCOPE_QUICK_CATS = [
    { cat: "dining", icon: "🍽️", label: "Dining" },
    { cat: "taxi", icon: "🚕", label: "Pickup" },
    { cat: "toilet", icon: "🚻", label: "Toilets" },
    { cat: "accessible_toilet", icon: "♿", label: "Accessible WC" },
    { cat: "pharmacy", icon: "💊", label: "Pharmacy" },
    { cat: "parking", icon: "🅿️", label: "Parking" },
    { cat: "lift", icon: "🛗", label: "Lifts" },
    { cat: "cafe", icon: "☕", label: "Cafes" },
    { cat: "prayer", icon: "🕌", label: "Prayer" },
    { cat: "aed", icon: "❤️", label: "AED" },
    { cat: "first_aid", icon: "🩹", label: "First Aid" },
    { cat: "security", icon: "🛡️", label: "Security" },
    { cat: "entrance", icon: "🚪", label: "Exits" }
  ];

  function getQuickCatsForPack(pack) {
    const cat = String((pack && (pack.sector || pack.category)) || "").toLowerCase();
    const nm = String((pack && pack.name) || "").toLowerCase();
    const byKey = new Map(SCOPE_QUICK_CATS.map(c => [c.cat, c]));
    let order;
    if (cat === "hospital" || /\b(hospital|clinic|medical|infirmary)\b/.test(nm)) {
      order = ["lift", "toilet", "accessible_toilet", "pharmacy", "aed", "first_aid", "parking", "cafe", "dining", "taxi", "prayer", "security", "entrance"];
    } else if (cat === "airport" || cat === "train_station" || /\b(airport|terminal|station)\b/.test(nm)) {
      order = ["taxi", "dining", "toilet", "lift", "pharmacy", "aed", "first_aid", "accessible_toilet", "prayer", "cafe", "parking", "security", "entrance"];
    } else if (cat === "campus" || cat === "university" || /\b(university|campus|college)\b/.test(nm)) {
      order = ["dining", "cafe", "toilet", "parking", "lift", "pharmacy", "aed", "first_aid", "accessible_toilet", "taxi", "prayer", "security", "entrance"];
    } else {
      // Malls & shopping venues: Dining, Taxi Pick-Up, Toilets, Parking, Lifts, Pharmacy, AED, First Aid, Accessible WC right up front
      order = ["dining", "taxi", "toilet", "parking", "lift", "pharmacy", "aed", "first_aid", "accessible_toilet", "cafe", "prayer", "security", "entrance"];
    }
    return order.map(k => byKey.get(k)).filter(Boolean);
  }

  const LONG_DISTANCE_WALK_LIMIT_M = 5000;
  const SEARCH_AREA_PAN_THRESHOLD_M = 450;

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371008.8;
    const toR = Math.PI / 180;
    const dLat = (lat2 - lat1) * toR;
    const dLon = (lon2 - lon1) * toR;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function isPointNearPack(lat, lon, pack, maxM) {
    if (!pack || !pack.center || !isFinite(lat) || !isFinite(lon)) return false;
    return haversineM(pack.center.lat, pack.center.lon, lat, lon) <= (maxM || 800);
  }

  function isExplicitGeoQuery(q) {
    return /https?:\/\/|^[A-Z0-9]{5}-[NS]\d{3}-[EW]\d{3}|^-?\d+\.\d+\s*,\s*-?\d+\.\d+/i.test(String(q || "").trim());
  }

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildLongDistanceHandoff(startP, endP, startName, endName, opts) {
    if (!startP || !endP || !isFinite(startP.lat) || !isFinite(endP.lat)) return null;
    const directDistM = haversineM(startP.lat, startP.lon, endP.lat, endP.lon);
    if (directDistM <= LONG_DISTANCE_WALK_LIMIT_M) return null;
    const o = opts || {};
    const useImperial = o.units === "imperial" || (typeof window !== "undefined" && typeof window.IndoorStepUseImperial === "function" && window.IndoorStepUseImperial());
    const kmStr = useImperial ? ((directDistM / 1609.344).toFixed(1) + " mi") : ((directDistM / 1000).toFixed(1) + " km");
    const gUrl = "https://www.google.com/maps/dir/?api=1&origin=" +
      encodeURIComponent(startP.lat.toFixed(6) + "," + startP.lon.toFixed(6)) +
      "&destination=" + encodeURIComponent(endP.lat.toFixed(6) + "," + endP.lon.toFixed(6)) +
      "&travelmode=driving";
    const aUrl = "https://maps.apple.com/?saddr=" +
      startP.lat.toFixed(6) + "," + startP.lon.toFixed(6) +
      "&daddr=" + endP.lat.toFixed(6) + "," + endP.lon.toFixed(6) + "&dirflg=d";
    const html =
      '<div class="dp-far-card">' +
        '<h4>&#x1F697; ' + escHtml(kmStr) + ' apart &mdash; outside indoor walking range</h4>' +
        '<div><strong>' + escHtml(startName || "Origin") + '</strong> and <strong>' + escHtml(endName || "Destination") +
        '</strong> are in different locations. Use outdoor navigation to travel there first, then IndoorStep guides you indoors from the entrance.</div>' +
        '<div class="dp-far-acts">' +
          '<a class="dp-far-btn prim" href="' + escHtml(gUrl) + '" target="_blank" rel="noopener">Google Maps &nearr;</a>' +
          '<a class="dp-far-btn" href="' + escHtml(aUrl) + '" target="_blank" rel="noopener">Apple Maps &nearr;</a>' +
        '</div>' +
      '</div>';
    return { directDistM, kmStr, gUrl, aUrl, html };
  }

  function evaluateSearchThisArea(curPack, mapCenter, mapZoom, catalogItems) {
    if (!curPack || !curPack.center || !mapCenter || !isFinite(mapCenter.lat) || !isFinite(mapCenter.lon) || mapZoom < 10.5) {
      return { show: false, panDistM: 0, switchVenue: null, label: "Search this area" };
    }
    const panDistM = haversineM(curPack.center.lat, curPack.center.lon, mapCenter.lat, mapCenter.lon);
    if (panDistM <= SEARCH_AREA_PAN_THRESHOLD_M) {
      return { show: false, panDistM, switchVenue: null, label: "Search this area" };
    }
    let switchVenue = null;
    if (Array.isArray(catalogItems) && catalogItems.length) {
      const cand = catalogItems
        .filter(it => it && it.id !== curPack.id && (it.enclosedInView || it.distanceM <= 1200))
        .sort((a, b) => (Number(Boolean(b.enclosedInView)) - Number(Boolean(a.enclosedInView))) || (a.distanceM - b.distanceM));
      if (cand.length) switchVenue = cand[0];
    }
    return {
      show: true,
      panDistM: Math.round(panDistM),
      switchVenue,
      label: switchVenue ? ("Search " + switchVenue.name) : "Search this area"
    };
  }

  // Shared Voice & Fuzzy Place-Name Normalization (used by browser app-main.js, backend Concierge & /v1/directory)
  // Bridges STT / typing differences: "Mark and Spencer's" <-> "Mark & Spencer" / "Marks & Spencer",
  // "H and M" <-> "H&M", "Caffe Nero" / "Cafe Nero" <-> "Caffè Nero", "Nandos" <-> "Nando's", "The Body Shop" <-> "Body Shop"
  const SEARCH_CONNECTOR_WORDS = new Set(["and", "n", "the", "of", "at"]);

  function foldSearchText(s) {
    let str = String(s || "");
    if (typeof str.normalize === "function") {
      try { str = str.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_) {}
    }
    return str
      .toLowerCase()
      .replace(/[\u2018\u2019\u02BC`´]/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanVoiceTranscript(raw) {
    return String(raw || "")
      .trim()
      .replace(/^[\s"'“”]+|[\s"'“”.,?!;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stripVoiceSearchLeadIn(raw) {
    const s = cleanVoiceTranscript(raw);
    if (!s) return "";
    if (/\bfrom\b.+\bto\b/i.test(s)) return s;
    const stripped = s.replace(
      /^(?:(?:please|can\s+you|could\s+you)\s+)?(?:find\s+me|find|search\s+for|look\s+for|looking\s+for|show\s+me|where(?:'s|\s+is|\s+are)|take\s+me\s+to|get\s+me\s+to|how\s+do\s+i\s+get\s+to|directions\s+to|navigate\s+to|go\s+to|head\s+to|walk\s+to)\s+(?:the\s+)?/i,
      ""
    ).trim();
    return stripped.length >= 2 ? stripped : s;
  }

  function stemSearchWord(rawWord) {
    let w = foldSearchText(rawWord);
    w = w.replace(/'s$/i, "").replace(/'$/i, "").replace(/'/g, "");
    w = w.replace(/[^a-z0-9]+/g, "");
    if (!w) return "";
    if (w === "saint") return "st";
    if (w.length >= 4 && w.endsWith("s") && !/(?:ss|us|is)$/.test(w)) {
      return w.slice(0, -1);
    }
    return w;
  }

  function tokenizePlaceWords(raw, opts) {
    const o = opts || {};
    const dropConnectors = Boolean(o.dropConnectors);
    const stem = Boolean(o.stem);
    let s = foldSearchText(raw);
    // Split ampersands, pluses & "'n'" connectors while preserving contractions like "L'Occitane" -> "loccitane"
    s = s.replace(/\s+['"]?n['"]?\s+/g, " ").replace(/[&+]/g, " ");
    s = s.replace(/([a-z0-9])'s\b/g, "$1").replace(/([a-z0-9])'(?=\s|$)/g, "$1").replace(/'/g, "");
    const rawToks = s.split(/[^a-z0-9]+/).filter(Boolean);
    const mapped = stem ? rawToks.map(stemSearchWord).filter(Boolean) : rawToks;
    if (!dropConnectors) return mapped;
    const filtered = mapped.filter(t => !SEARCH_CONNECTOR_WORDS.has(t));
    return filtered.length ? filtered : mapped;
  }

  function compactPlaceKey(raw, opts) {
    const o = opts || {};
    return tokenizePlaceWords(raw, {
      dropConnectors: o.dropConnectors !== false,
      stem: o.stem !== false
    }).join("");
  }

  function isEditDistAtMost1(a, b) {
    if (a === b) return true;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0, j = 0, diff = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; }
      else {
        diff++;
        if (diff > 1) return false;
        if (la > lb) i++;
        else if (lb > la) j++;
        else { i++; j++; }
      }
    }
    return true;
  }

  function fuzzyTokenMatchesWord(qTok, candWord) {
    if (!qTok || !candWord) return false;
    if (qTok === candWord) return true;
    if (qTok.length >= 4 && candWord.startsWith(qTok)) return true;
    const minL = Math.min(qTok.length, candWord.length);
    const maxL = Math.max(qTok.length, candWord.length);
    if (minL >= 4 && maxL >= 5) {
      if ((qTok[0] === candWord[0] || minL >= 6) && isEditDistAtMost1(qTok, candWord)) {
        return true;
      }
    }
    return false;
  }

  function matchesNormalizedPlaceQuery(query, haystack) {
    const qClean = stripVoiceSearchLeadIn(query);
    if (!qClean) return true;
    const hayFold = foldSearchText(haystack);
    if (hayFold.includes(foldSearchText(qClean))) return true;
    const qKey = compactPlaceKey(qClean);
    const hKey = compactPlaceKey(haystack);
    if (qKey.length >= 2 && (hKey === qKey || (qKey.length >= 4 && hKey.includes(qKey)))) return true;
    const qToks = tokenizePlaceWords(qClean, { dropConnectors: true, stem: true });
    if (!qToks.length) return false;
    const hToks = tokenizePlaceWords(haystack, { dropConnectors: true, stem: true });
    return qToks.every(qt => hToks.some(ht => fuzzyTokenMatchesWord(qt, ht)) || (qt.length >= 4 && hKey.includes(qt)));
  }

  return {
    SCOPE_QUICK_CATS,
    getQuickCatsForPack,
    LONG_DISTANCE_WALK_LIMIT_M,
    SEARCH_AREA_PAN_THRESHOLD_M,
    SEARCH_CONNECTOR_WORDS,
    haversineM,
    isPointNearPack,
    isExplicitGeoQuery,
    buildLongDistanceHandoff,
    evaluateSearchThisArea,
    foldSearchText,
    cleanVoiceTranscript,
    stripVoiceSearchLeadIn,
    stemSearchWord,
    tokenizePlaceWords,
    compactPlaceKey,
    isEditDistAtMost1,
    fuzzyTokenMatchesWord,
    matchesNormalizedPlaceQuery
  };
});
