// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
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

  // Common words visitors use for facilities, in every language of the app, mapped to the English word that the search knows.
  // Whole words or phrases only, so a shop name that contains one of them is not changed.
  const FACILITY_WORDS = {
    "toilet": "wc loo toilets toilette toiletten|public toilet|public toilets|restroom restrooms bathroom washroom lavatory|baño baños aseo aseos servicios sanitario sanitarios lavabo lavabos|toilettes sanitaires|klo klos|banheiro banheiros sanitários lavatório|casa de banho|bagno bagni servizi|servizi igienici|tuvalet tuvaletler lavabo|toilet umum|kamar mandi|kamar kecil|トイレ お手洗い 化粧室 洗面所|화장실|厕所 洗手间 卫生间|廁所 洗手間 化妝室|مرحاض حمام حمامات مراحيض|دورة مياه|دورات المياه",
    "lift": "lifts elevator elevators|ascensor ascensores elevador elevadores|ascenseur ascenseurs|aufzug aufzüge fahrstuhl fahrstühle lifte|ascensore ascensori|asansör asansörler|エレベーター エレベータ|엘리베이터 승강기|电梯 升降机 直梯|電梯 升降機|مصعد مصاعد المصعد",
    "exit": "exits|way out|salida salidas|sortie sorties|ausgang ausgänge|saída saídas|uscita uscite|çıkış çıkışlar|keluar|pintu keluar|出口 でぐち|출구 나가는곳|مخرج مخارج خروج المخرج",
    "entrance": "entrances|way in|main entrance|step free entrance|step-free entrance|accessible entrance|entrada entradas|entrée entrées|eingang eingänge|ingresso ingressi entrata|giriş girişler|masuk|pintu masuk|入口 入り口|입구|مدخل مداخل المدخل",
    "stairs": "stair staircase|escaleras escalera|escalier escaliers|treppe treppen|escadas escada|scale scala|merdiven merdivenler|tangga|階段|계단|楼梯 樓梯|درج سلالم الدرج",
    "escalator": "escalators|escalera mecánica|escaleras mecánicas|escaliers mécaniques|escalier mécanique|rolltreppe rolltreppen|escada rolante|escadas rolantes|scala mobile|scale mobili|yürüyen merdiven|eskalator|エスカレーター|에스컬레이터|自动扶梯 扶梯|手扶梯 電扶梯|سلم متحرك|سلالم متحركة",
    "parking": "car park|car parks|carpark parkings|aparcamiento estacionamiento|parkhaus parkplatz parkplätze tiefgarage|estacionamento|parcheggio parcheggi|otopark|parkir|tempat parkir|駐車場|주차장|停车场 停車場|موقف مواقف|موقف سيارات|مواقف السيارات",
    "information": "info|information desk|info desk|information point|info point|help point|información|punto de información|informations accueil|auskunft|informação informações|informazioni|danışma bilgi|informasi|pusat informasi|案内所 インフォメーション 総合案内|안내 안내소 안내데스크|问讯处 服务台 咨询台|詢問處 服務台 服務臺|استعلامات معلومات",
    "pharmacy": "farmacia farmacias|pharmacie pharmacies|apotheke apotheken|farmácia farmácias|farmacie|eczane|apotek|薬局 ドラッグストア|약국|药店 药房|藥局 藥房|صيدلية",
    "atm": "atms cashpoint|cash point|cash machine|cash machines|cash dispenser|cajero cajeros|cajero automático|distributeur|distributeur de billets|geldautomat geldautomaten bankomat bancomat|caixa eletrônico|caixa eletrónico|multibanco|bankamatik|anjungan tunai|キャッシュマシン 現金自動預払機|현금인출기|取款机 自动取款机|提款機 自動提款機|صراف|صراف آلي|الصراف الآلي",
    "prayer room": "prayer|prayer rooms|multi faith room|multi-faith room|multifaith room|faith room|sala de oración|salle de prière|gebetsraum|sala de oração|sala di preghiera|mescit|musala mushola musholla|礼拝室 祈祷室|기도실|祈祷室 祈禱室|مصلى|غرفة الصلاة",
    "baby change": "baby changing|baby room|changing table|cambiador|espace bébé|table à langer|wickelraum wickeltisch|fraldário|fasciatoio|bebek bakım odası|ruang bayi|ベビールーム おむつ替え|수유실|母婴室 育婴室|哺乳室 育嬰室|غرفة الأطفال",
    "first aid": "primeros auxilios|premiers secours|erste hilfe|primeiros socorros|primo soccorso|pronto soccorso|ilk yardım|pertolongan pertama|救護室 医務室|의무실 응급처치|急救 急救站|إسعافات أولية|الإسعافات الأولية",
    "taxi": "taxis|taxi rank|タクシー|택시|出租车 的士|計程車|تاكسي|taksi",
    "restaurant": "restaurants restaurante restaurantes|restaurante|ristorante ristoranti|restoran restoranlar|レストラン|식당 레스토랑|餐厅 餐廳 饭店|مطعم مطاعم",
    "cafe": "cafés cafetería cafeterías|kafe|カフェ|카페|咖啡厅 咖啡店 咖啡廳|مقهى مقاهي",
    "pushchair": "pushchairs buggy buggies stroller strollers pram|cochecito poussette kinderwagen passeggino|carrinho de bebê|bebek arabası|kereta bayi|ベビーカー|유모차|婴儿车 嬰兒車|عربة أطفال"
  };
  // Lists of single words are separated by spaces; these entries are phrases that belong together
  const PHRASES = new Set(["public toilet", "public toilets", "casa de banho", "servizi igienici", "toilet umum", "kamar mandi", "kamar kecil", "دورة مياه", "دورات المياه", "way out", "pintu keluar", "way in", "main entrance", "step free entrance", "step-free entrance", "accessible entrance", "pintu masuk", "escalera mecánica", "escaleras mecánicas", "escaliers mécaniques", "escalier mécanique", "escada rolante", "escadas rolantes", "scala mobile", "scale mobili", "yürüyen merdiven", "سلم متحرك", "سلالم متحركة", "car park", "car parks", "tempat parkir", "موقف سيارات", "مواقف السيارات", "information desk", "info desk", "information point", "info point", "help point", "punto de información", "pusat informasi", "cash point", "cash machine", "cash machines", "cash dispenser", "cajero automático", "distributeur de billets", "caixa eletrônico", "caixa eletrónico", "anjungan tunai", "صراف آلي", "الصراف الآلي", "prayer rooms", "multi faith room", "multi-faith room", "multifaith room", "faith room", "sala de oración", "salle de prière", "sala de oração", "sala di preghiera", "غرفة الصلاة", "baby changing", "baby room", "changing table", "espace bébé", "table à langer", "bebek bakım odası", "ruang bayi", "غرفة الأطفال", "primeros auxilios", "premiers secours", "erste hilfe", "primeiros socorros", "primo soccorso", "pronto soccorso", "ilk yardım", "pertolongan pertama", "إسعافات أولية", "الإسعافات الأولية", "taxi rank", "carrinho de bebê", "bebek arabası", "kereta bayi", "عربة أطفال"]);
  // foldSearchText splits accents and Korean letters, so patterns have to be split the same way
  function refold(re) { return new RegExp(re.source.normalize("NFD").replace(/[\u0300-\u036f]/g, "")); }
  const FACILITY_LOOKUP = new Map();
  Object.keys(FACILITY_WORDS).forEach(function (en) {
    const parts = FACILITY_WORDS[en].split("|");
    const add = function (w) { const k = foldSearchText(w); if (k && !FACILITY_LOOKUP.has(k)) FACILITY_LOOKUP.set(k, en); };
    add(en);
    parts.forEach(function (p) {
      // A part without a Latin phrase is a list of single words
      const whole = PHRASES.has(p) || p.indexOf(" ") < 0;
      if (whole) add(p);
      else p.split(" ").forEach(add);
    });
  });

  const INTENT_LEAD_INS = [
    /^(?:please\s+)?(?:(?:i|we)\s+(?:need|want|would\s+like)(?:\s+to\s+(?:find|go\s+to|get\s+to|use|visit))?|(?:i'm|i\s+am|we're|we\s+are)\s+looking\s+for|where\s+can\s+i\s+(?:find|get|buy)|where(?:'s|\s+is|\s+are)|is\s+there|are\s+there|which\s+way\s+to|get\s+me\s+to|take\s+me\s+to|show\s+me|find\s+me|find)\s+(?:(?:the|a|an|any|some|my)\s+)?/,
    /^(?:donde\s+(?:esta|estan|hay)|ou\s+(?:est|sont)|wo\s+(?:ist|sind)|onde\s+(?:fica|ficam|esta|estao|e)|dove\s+(?:e|sono|si\s+trova)|dov'e|di\s*mana)\s+(?:(?:el|la|los|las|un|una|le|les|l'|die|der|das|ein|eine|o|a|os|as|il|lo|i|gli)\s+)?/
  ];
  const INTENT_NEAREST = [
    /^(?:the\s+)?(?:nearest|closest)\s+/, /\s+(?:nearest|closest)$/, /\s+(?:near\s+me|nearby|near\s+here|close\s+by|around\s+here|closest\s+to\s+me|nearest\s+to\s+me)$/, /^nearby\s+/,
    /\s+(?:mas\s+cercan[oa]s?|cerca(?:\s+de\s+mi)?|la\s+plus\s+proche|le\s+plus\s+proche|les\s+plus\s+proches|pres\s+de\s+moi|in\s+der\s+nahe|mais\s+proxim[oa]s?|perto\s+de\s+mim|piu\s+vicin[oaie]|vicino\s+a\s+me|terdekat)$/,
    /^(?:nachste[rsn]?|en\s+yak[iı]n|terdekat)\s+/
  ];
  const INTENT_NEAREST_CJK = [/^(?:最寄りの|近くの|一番近い)/, /^(?:最近的|附近的|离我最近的|離我最近的)/, /^(?:가장\s*)?가까운\s*/, /^(?:اقرب|أقرب)\s+/].map(refold);
  const INTENT_WHERE_CJK = [/(?:は|って)?どこ(?:です|にあります)?か?$/, /(?:在哪里|在哪裡|在哪儿|在哪|在哪兒)$/, /(?:은|는|이|가)?\s*어디(?:에\s*있(?:어요|나요|습니까)|예요|에요|인가요)?$/, /^(?:اين|أين)\s+/, /\s+nerede$/].map(refold);

  // The place that a visitor means: "i need the nearest loo please" and "baños" both become "toilet".
  // `facility` is true when it is a common facility, `nearest` when the visitor asked for the closest one.
  let _lastIntentKey = null, _lastIntent = null;
  function normalizeSearchIntent(raw) {
    const key = String(raw || "");
    if (key === _lastIntentKey) return _lastIntent;
    const orig = foldSearchText(cleanVoiceTranscript(raw)).replace(/^[¿¡]+/, "").replace(/[؟？。！]+$/, "").trim();
    let s = orig, nearest = false;
    const tryStrip = function (re) {
      const t = s.replace(re, "").trim();
      if (t === s || t.length < 1) return false;
      s = t;
      return true;
    };
    const isRouteText = /\bfrom\b.+\bto\b/.test(orig);
    if (!isRouteText && !FACILITY_LOOKUP.has(s)) {
      tryStrip(/\s+(?:please|pls|thanks|thank\s+you)$/);
      for (const re of INTENT_LEAD_INS.concat(INTENT_WHERE_CJK)) tryStrip(re);
      for (const re of INTENT_NEAREST.concat(INTENT_NEAREST_CJK)) if (tryStrip(re)) nearest = true;
    }
    let facility = FACILITY_LOOKUP.get(s) || "";
    if (!facility) facility = FACILITY_LOOKUP.get(s.replace(/^(?:the|a|an|el|la|los|las|le|les|der|die|das|den|il|lo|i|gli|o|os|as)\s+|^l'|^\u0627\u0644/, "")) || "";
    _lastIntent = { query: facility || s || orig, stripped: s || orig, facility: facility, nearest: nearest, hadLeadIn: s !== orig };
    _lastIntentKey = key;
    return _lastIntent;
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
    normalizeSearchIntent,
    stemSearchWord,
    tokenizePlaceWords,
    compactPlaceKey,
    isEditDistAtMost1,
    fuzzyTokenMatchesWord,
    matchesNormalizedPlaceQuery
  };
});
