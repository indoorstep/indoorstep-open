// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
/**
 * IndoorStep v2.4 (Frozen Public Standard 1.0) — Open, Offline Fixed-Length 3D Location Standard
 * Unified Domain: https://indoorstep.org  |  API: https://api.indoorstep.org
 * License: Apache-2.0 / CC0-1.0  |  City data: GeoNames (CC-BY 4.0, geonames.org)
 *
 * Frozen Spec Guarantees:
 *   1. Two-Layer Zero-Overlap Partition + Zero Corridor Gaps:
 *        - Layer 1: 1,251 frozen non-overlapping downtown Metro Boxes (±9.98 km around real city centers)
 *                   with 167 iconic Tier-0 metros embedded directly inside indoorstep.js (~5.7 KB) for
 *                   zero-external-file deployments!
 *        - Layer 2: Power-of-2 Constant Meridian WGS84 Grid (2048 cols across 60.5°S..60.5°N = 99.7% of humanity,
 *                   zero East-West cliff across N-S seams!) + 22,284 non-overlapping town & metro-corridor aliases
 *                   (23,535 total named places, closing all metro-donut and inter-metro gaps).
 *   2. Exact Latitude-Coupled WGS84 Ellipsoid Math + Universal Fixed-Point Border Guard:
 *        - Decodes latCell first, then applies mPerDegLon(latCell) => 0.0 m corner skew globally + <0.5 mm Vincenty distance.
 *        - Guarantees 100.000% encode(decode(code)) == code idempotency even along ±9,980 m Layer-1 borders & tile seams!
 *   3. Universal Fixed 15-Char GF(32) Safe Crockford Checksum + O(1) Offline Typo Recovery:
 *        - 3.33 m Pinpoint : AAAAA-NDDD-EDDD-P·C  (P = 1..9 visual keypad, C = GF(32) Crockford char, never I/L/O/U)
 *        - 10 m Building   : AAAAA-NDDD-EDDD-0·C  (P = 0 whole 10 m block, full GF(32) check)
 *        - 100 m Privacy   : AAAAA-NDDX-EDDX-0·C  (X + P = 0 whole 100 m block, STILL fixed 15 chars + full GF(32) check!)
 *        - suggestCorrections(): O(1) GF(32) syndrome inversion + adjacent-swap solver (< 0.1 ms, 100% offline!).
 *   4. Lazy-Indexed Low-RAM Registry (< 0.6 MB heap for 23,535 places), Native-Script Search, Disambiguation, & Batch CSV.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    var api = factory();
    try {
      var pack = require("./indoorstep-cities.js");
      if (pack) api.loadCityPack(pack);
    } catch (e) {
      try {
        var liteMod = "./indoorstep-cities" + "-lite.js";
        var lite = require(liteMod);
        if (lite) api.loadCityPack(lite);
      } catch (e2) { /* standalone zero-DB grid mode */ }
    }
    module.exports = api;
  } else {
    var api = factory();
    if (root.IndoorStepCities) api.loadCityPack(root.IndoorStepCities);
    if (root.IndoorStepSearchPack) api.loadSearchPack(root.IndoorStepSearchPack);
    root.IndoorStep = api;
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "2.4.2";
  const CELL_M = 10.0 / 3.0;
  const TILE_LAT_DEG = 0.178;
  const GRID_ROWS = Math.ceil(180.0 / TILE_LAT_DEG); // 1012
  const METRO_HALF_M = 9980.0;

  const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";       // Crockford Base-32 (0..31, no I/L/O/U)
  const CITY_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; // 32 exact symbols for City Aliases

  const KEYPAD_LABELS = {
    0: "Whole block",
    1: "NW corner", 2: "North edge", 3: "NE corner",
    4: "West edge", 5: "Center",     6: "East edge",
    7: "SW corner", 8: "South edge", 9: "SE corner"
  };

  const LANG_DIRS = {
    en: {
      N: "North", S: "South", E: "East", W: "West", spot: "Spot", floor: "Floor", sign: "Sign",
      dirs8: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"],
      dirNames8: ["North", "North-East", "East", "South-East", "South", "South-West", "West", "North-West"],
      ground: "Ground", groundUS: "1st Floor (Ground)", mezzanine: "Mezzanine", lowerGround: "Lower Ground",
      upFloor: "Up {n} floor", upFloors: "Up {n} floors", downFloor: "Down {n} floor", downFloors: "Down {n} floors",
      upHeight: "Up {n} m", downHeight: "Down {n} m", elev: "{n} m elev.",
      goUpFloor: "GO UP {n} FLOOR", goUpFloors: "GO UP {n} FLOORS", goDownFloor: "GO DOWN {n} FLOOR", goDownFloors: "GO DOWN {n} FLOORS",
      goUpMeters: "GO UP {n} METERS", goDownMeters: "GO DOWN {n} METERS",
      sameFloor: "SAME FLOOR ({raw})", groundLevel: "GROUND LEVEL ({raw})", ground2d: "GROUND / 2D LEVEL",
      flat2d: "2D (GROUND / OUTDOOR)", flat2dDetail: "Flat 2D navigation — no floor change specified",
      targetUnspec: "TARGET FLOOR UNSPECIFIED (2D)", sameHeight: "SAME HEIGHT ({raw})", sameHeightDetail: "Target is at the same elevation",
      alreadyOn: "Already on target level {label}", fromTo: "From {from} → {to}", targetPrefix: "TARGET: {label}",
      arrivedAt: "Arrived at {target}", withinSq: "Within 3.33 m square", steps: "~{n} steps", bearing: "Bearing {deg}° {dir}",
      arrivedSpoken: "You have arrived at {target}{floorPart}.", onFloor: " on {label}",
      stayFloor: "Stay on this floor and ", checkFloor: "Check floor level, then ", thenJoin: ", then ",
      walkSpoken: "walk {dist} {dir}{signPart}.", lookSign: ", looking for sign {sign}", yourTarget: "your target",
      bcp47: "en-GB", rtl: false
    },
    es: {
      N: "Norte", S: "Sur", E: "Este", W: "Oeste", spot: "Punto", floor: "Planta", sign: "Cartel",
      dirs8: ["N", "NE", "E", "SE", "S", "SO", "O", "NO"],
      dirNames8: ["Norte", "Noreste", "Este", "Sureste", "Sur", "Suroeste", "Oeste", "Noroeste"],
      ground: "Planta baja", mezzanine: "Entresuelo", lowerGround: "Semisótano",
      upFloor: "Subir {n} planta", upFloors: "Subir {n} plantas", downFloor: "Bajar {n} planta", downFloors: "Bajar {n} plantas",
      upHeight: "+{n} m arriba", downHeight: "-{n} m abajo", elev: "{n} m alt.",
      goUpFloor: "SUBE {n} PLANTA", goUpFloors: "SUBE {n} PLANTAS", goDownFloor: "BAJA {n} PLANTA", goDownFloors: "BAJA {n} PLANTAS",
      goUpMeters: "SUBE {n} METROS", goDownMeters: "BAJA {n} METROS",
      sameFloor: "MISMA PLANTA ({raw})", groundLevel: "PLANTA BAJA ({raw})", ground2d: "NIVEL DE CALLE / 2D",
      flat2d: "2D (CALLE / EXTERIOR)", flat2dDetail: "Navegación 2D plana — sin cambio de planta",
      targetUnspec: "PLANTA DE DESTINO SIN DEFINIR (2D)", sameHeight: "MISMA ALTURA ({raw})", sameHeightDetail: "El destino está a la misma altura",
      alreadyOn: "Ya estás en el nivel {label}", fromTo: "De {from} → {to}", targetPrefix: "DESTINO: {label}",
      arrivedAt: "Llegaste a {target}", withinSq: "Dentro del cuadro de 3,33 m", steps: "~{n} pasos", bearing: "Rumbo {deg}° {dir}",
      arrivedSpoken: "Has llegado a {target}{floorPart}.", onFloor: " en {label}",
      stayFloor: "Quédate en esta planta y ", checkFloor: "Comprueba la planta y ", thenJoin: ", luego ",
      walkSpoken: "camina {dist} hacia el {dir}{signPart}.", lookSign: ", busca el cartel {sign}", yourTarget: "tu destino",
      bcp47: "es-ES", rtl: false
    },
    fr: {
      N: "Nord", S: "Sud", E: "Est", W: "Ouest", spot: "Point", floor: "Étage", sign: "Panneau",
      dirs8: ["N", "NE", "E", "SE", "S", "SO", "O", "NO"],
      dirNames8: ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ouest", "Ouest", "Nord-Ouest"],
      ground: "Rez-de-chaussée", mezzanine: "Mezzanine", lowerGround: "Rez-de-jardin",
      upFloor: "Monter {n} étage", upFloors: "Monter {n} étages", downFloor: "Descendre {n} étage", downFloors: "Descendre {n} étages",
      upHeight: "+{n} m haut", downHeight: "-{n} m bas", elev: "{n} m alt.",
      goUpFloor: "MONTEZ {n} ÉTAGE", goUpFloors: "MONTEZ {n} ÉTAGES", goDownFloor: "DESCENDEZ {n} ÉTAGE", goDownFloors: "DESCENDEZ {n} ÉTAGES",
      goUpMeters: "MONTEZ {n} MÈTRES", goDownMeters: "DESCENDEZ {n} MÈTRES",
      sameFloor: "MÊME ÉTAGE ({raw})", groundLevel: "REZ-DE-CHAUSSÉE ({raw})", ground2d: "NIVEAU SOL / 2D",
      flat2d: "2D (SOL / EXTÉRIEUR)", flat2dDetail: "Navigation 2D à plat — aucun changement d'étage",
      targetUnspec: "ÉTAGE NON PRÉCISÉ (2D)", sameHeight: "MÊME HAUTEUR ({raw})", sameHeightDetail: "La destination est à la même hauteur",
      alreadyOn: "Déjà au bon niveau ({label})", fromTo: "De {from} → {to}", targetPrefix: "CIBLE : {label}",
      arrivedAt: "Arrivé à {target}", withinSq: "Dans le carré de 3,33 m", steps: "~{n} pas", bearing: "Cap {deg}° {dir}",
      arrivedSpoken: "Vous êtes arrivé à {target}{floorPart}.", onFloor: " au {label}",
      stayFloor: "Restez à cet étage et ", checkFloor: "Vérifiez l'étage puis ", thenJoin: ", puis ",
      walkSpoken: "marchez {dist} vers le {dir}{signPart}.", lookSign: ", cherchez {sign}", yourTarget: "votre destination",
      bcp47: "fr-FR", rtl: false
    },
    de: {
      N: "Nord", S: "Süd", E: "Ost", W: "West", spot: "Feld", floor: "Etage", sign: "Schild",
      dirs8: ["N", "NO", "O", "SO", "S", "SW", "W", "NW"],
      dirNames8: ["Nord", "Nordost", "Ost", "Südost", "Süd", "Südwest", "West", "Nordwest"],
      ground: "Erdgeschoss", mezzanine: "Zwischengeschoss", lowerGround: "Tiefparterre",
      upFloor: "{n} Etage hoch", upFloors: "{n} Etagen hoch", downFloor: "{n} Etage runter", downFloors: "{n} Etagen runter",
      upHeight: "+{n} m hoch", downHeight: "-{n} m tief", elev: "{n} m Höhe",
      goUpFloor: "{n} ETAGE HOCH", goUpFloors: "{n} ETAGEN HOCH", goDownFloor: "{n} ETAGE RUNTER", goDownFloors: "{n} ETAGEN RUNTER",
      goUpMeters: "{n} METER HOCH", goDownMeters: "{n} METER RUNTER",
      sameFloor: "GLEICHE ETAGE ({raw})", groundLevel: "ERDGESCHOSS ({raw})", ground2d: "ERDGESCHOSS / 2D",
      flat2d: "2D (BODEN / AUSSEN)", flat2dDetail: "Flache 2D-Navigation — kein Etagenwechsel",
      targetUnspec: "ZIELETAGE NICHT ANGEGEBEN (2D)", sameHeight: "GLEICHE HÖHE ({raw})", sameHeightDetail: "Ziel liegt auf gleicher Höhe",
      alreadyOn: "Bereits auf Zielebene {label}", fromTo: "Von {from} → {to}", targetPrefix: "ZIEL: {label}",
      arrivedAt: "Angekommen bei {target}", withinSq: "Im 3,33-m-Quadrat", steps: "~{n} Schritte", bearing: "Kurs {deg}° {dir}",
      arrivedSpoken: "Sie haben {target}{floorPart} erreicht.", onFloor: " auf {label}",
      stayFloor: "Bleiben Sie auf dieser Etage und ", checkFloor: "Etage prüfen, dann ", thenJoin: ", dann ",
      walkSpoken: "gehen Sie {dist} Richtung {dir}{signPart}.", lookSign: ", Schild {sign}", yourTarget: "Ihr Ziel",
      bcp47: "de-DE", rtl: false
    },
    pt: {
      N: "Norte", S: "Sul", E: "Leste", W: "Oeste", spot: "Ponto", floor: "Andar", sign: "Placa",
      dirs8: ["N", "NE", "L", "SE", "S", "SO", "O", "NO"],
      dirNames8: ["Norte", "Nordeste", "Leste", "Sudeste", "Sul", "Sudoeste", "Oeste", "Noroeste"],
      ground: "Térreo", mezzanine: "Mezanino", lowerGround: "Subsolo",
      upFloor: "Subir {n} andar", upFloors: "Subir {n} andares", downFloor: "Descer {n} andar", downFloors: "Descer {n} andares",
      upHeight: "+{n} m acima", downHeight: "-{n} m abaixo", elev: "{n} m alt.",
      goUpFloor: "SUBA {n} ANDAR", goUpFloors: "SUBA {n} ANDARES", goDownFloor: "DESÇA {n} ANDAR", goDownFloors: "DESÇA {n} ANDARES",
      goUpMeters: "SUBA {n} METROS", goDownMeters: "DESÇA {n} METROS",
      sameFloor: "MESMO ANDAR ({raw})", groundLevel: "TÉRREO ({raw})", ground2d: "NÍVEL TÉRREO / 2D",
      flat2d: "2D (RUA / EXTERIOR)", flat2dDetail: "Navegação 2D plana — sem troca de andar",
      targetUnspec: "ANDAR DE DESTINO NÃO INFORMADO (2D)", sameHeight: "MESMA ALTURA ({raw})", sameHeightDetail: "Destino na mesma altura",
      alreadyOn: "Você já está no nível {label}", fromTo: "De {from} → {to}", targetPrefix: "DESTINO: {label}",
      arrivedAt: "Você chegou a {target}", withinSq: "Dentro do quadrado de 3,33 m", steps: "~{n} passos", bearing: "Rumo {deg}° {dir}",
      arrivedSpoken: "Você chegou a {target}{floorPart}.", onFloor: " no {label}",
      stayFloor: "Permaneça neste andar e ", checkFloor: "Verifique o andar e ", thenJoin: ", depois ",
      walkSpoken: "caminhe {dist} para {dir}{signPart}.", lookSign: ", procure a placa {sign}", yourTarget: "seu destino",
      bcp47: "pt-BR", rtl: false
    },
    it: {
      N: "Nord", S: "Sud", E: "Est", W: "Ovest", spot: "Punto", floor: "Piano", sign: "Cartello",
      dirs8: ["N", "NE", "E", "SE", "S", "SO", "O", "NO"],
      dirNames8: ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ovest", "Ovest", "Nord-Ovest"],
      ground: "Piano terra", mezzanine: "Ammezzato", lowerGround: "Seminterrato",
      upFloor: "Sali {n} piano", upFloors: "Sali {n} piani", downFloor: "Scendi {n} piano", downFloors: "Scendi {n} piani",
      upHeight: "+{n} m su", downHeight: "-{n} m giù", elev: "{n} m alt.",
      goUpFloor: "SALI {n} PIANO", goUpFloors: "SALI {n} PIANI", goDownFloor: "SCENDI {n} PIANO", goDownFloors: "SCENDI {n} PIANI",
      goUpMeters: "SALI {n} METRI", goDownMeters: "SCENDI {n} METRI",
      sameFloor: "STESSO PIANO ({raw})", groundLevel: "PIANO TERRA ({raw})", ground2d: "LIVELLO STRADA / 2D",
      flat2d: "2D (STRADA / ESTERNO)", flat2dDetail: "Navigazione 2D — nessun cambio di piano",
      targetUnspec: "PIANO NON SPECIFICATO (2D)", sameHeight: "STESSA ALTEZZA ({raw})", sameHeightDetail: "Destinazione alla stessa quota",
      alreadyOn: "Già al livello {label}", fromTo: "Da {from} → {to}", targetPrefix: "DESTINAZIONE: {label}",
      arrivedAt: "Arrivato a {target}", withinSq: "Nel quadrato di 3,33 m", steps: "~{n} passi", bearing: "Rotta {deg}° {dir}",
      arrivedSpoken: "Sei arrivato a {target}{floorPart}.", onFloor: " al {label}",
      stayFloor: "Resta a questo piano e ", checkFloor: "Controlla il piano, poi ", thenJoin: ", poi ",
      walkSpoken: "cammina per {dist} verso {dir}{signPart}.", lookSign: ", cerca {sign}", yourTarget: "la destinazione",
      bcp47: "it-IT", rtl: false
    },
    ja: {
      N: "北", S: "南", E: "東", W: "西", spot: "区画", floor: "階", sign: "表示",
      dirs8: ["北", "北東", "東", "南東", "南", "南西", "西", "北西"],
      dirNames8: ["北", "北東", "東", "南東", "南", "南西", "西", "北西"],
      ground: "1階 / 地上", mezzanine: "中2階", lowerGround: "半地下",
      upFloor: "{n}階上へ", upFloors: "{n}階上へ", downFloor: "{n}階下へ", downFloors: "{n}階下へ",
      upHeight: "上へ{n}m", downHeight: "下へ{n}m", elev: "標高{n}m",
      goUpFloor: "{n}階 上へ移動", goUpFloors: "{n}階 上へ移動", goDownFloor: "{n}階 下へ移動", goDownFloors: "{n}階 下へ移動",
      goUpMeters: "{n}m 上へ移動", goDownMeters: "{n}m 下へ移動",
      sameFloor: "同じ階 ({raw})", groundLevel: "地上階 ({raw})", ground2d: "地上 / 2Dレベル",
      flat2d: "2D（地上・屋外）", flat2dDetail: "階移動なしの平面ナビゲーション",
      targetUnspec: "目的地の階が未指定 (2D)", sameHeight: "同じ高さ ({raw})", sameHeightDetail: "目的地は同じ高さです",
      alreadyOn: "すでに目的階（{label}）にいます", fromTo: "{from} → {to}", targetPrefix: "目的地: {label}",
      arrivedAt: "{target} に到着", withinSq: "3.33 m エリア内", steps: "約{n}歩", bearing: "方位 {deg}° {dir}",
      arrivedSpoken: "{target}{floorPart}に到着しました。", onFloor: "（{label}）",
      stayFloor: "同じ階のまま、", checkFloor: "階を確認してから、", thenJoin: "、その後 ",
      walkSpoken: "{dir}へ{dist}進んでください{signPart}。", lookSign: "（目印：{sign}）", yourTarget: "目的地",
      bcp47: "ja-JP", rtl: false
    },
    ko: {
      N: "북", S: "남", E: "동", W: "서", spot: "구역", floor: "층", sign: "표지",
      dirs8: ["북", "북동", "동", "남동", "남", "남서", "서", "북서"],
      dirNames8: ["북쪽", "북동쪽", "동쪽", "남동쪽", "남쪽", "남서쪽", "서쪽", "북서쪽"],
      ground: "1층 / 지상", mezzanine: "중층", lowerGround: "반지하",
      upFloor: "{n}층 위로", upFloors: "{n}층 위로", downFloor: "{n}층 아래로", downFloors: "{n}층 아래로",
      upHeight: "위로 {n}m", downHeight: "아래로 {n}m", elev: "고도 {n}m",
      goUpFloor: "{n}층 위로 이동", goUpFloors: "{n}층 위로 이동", goDownFloor: "{n}층 아래로 이동", goDownFloors: "{n}층 아래로 이동",
      goUpMeters: "{n}m 위로 이동", goDownMeters: "{n}m 아래로 이동",
      sameFloor: "같은 층 ({raw})", groundLevel: "지상층 ({raw})", ground2d: "지상 / 2D",
      flat2d: "2D (지상 / 실외)", flat2dDetail: "층 이동 없는 평면 안내",
      targetUnspec: "목적지 층 미지정 (2D)", sameHeight: "같은 높이 ({raw})", sameHeightDetail: "목적지가 같은 높이에 있습니다",
      alreadyOn: "이미 목표 층({label})에 있습니다", fromTo: "{from} → {to}", targetPrefix: "목적지: {label}",
      arrivedAt: "{target} 도착", withinSq: "3.33 m 구역 내", steps: "약 {n}걸음", bearing: "방위 {deg}° {dir}",
      arrivedSpoken: "{target}{floorPart}에 도착했습니다.", onFloor: " ({label})",
      stayFloor: "이 층에서 ", checkFloor: "층을 확인한 뒤 ", thenJoin: " 후 ",
      walkSpoken: "{dir}으로 {dist} 걸어가세요{signPart}.", lookSign: " (표지: {sign})", yourTarget: "목적지",
      bcp47: "ko-KR", rtl: false
    },
    zh: {
      N: "北", S: "南", E: "东", W: "西", spot: "格", floor: "层", sign: "标识",
      dirs8: ["北", "东北", "东", "东南", "南", "西南", "西", "西北"],
      dirNames8: ["正北", "东北", "正东", "东南", "正南", "西南", "正西", "西北"],
      ground: "1层 / 地面", mezzanine: "夹层", lowerGround: "半地下",
      upFloor: "上行{n}层", upFloors: "上行{n}层", downFloor: "下行{n}层", downFloors: "下行{n}层",
      upHeight: "向上{n}米", downHeight: "向下{n}米", elev: "海拔{n}米",
      goUpFloor: "上 {n} 层", goUpFloors: "上 {n} 层", goDownFloor: "下 {n} 层", goDownFloors: "下 {n} 层",
      goUpMeters: "向上 {n} 米", goDownMeters: "向下 {n} 米",
      sameFloor: "同一楼层 ({raw})", groundLevel: "地面层 ({raw})", ground2d: "地面 / 2D",
      flat2d: "2D（地面 / 室外）", flat2dDetail: "平面2D导航 — 无需换层",
      targetUnspec: "目标楼层未指定 (2D)", sameHeight: "相同高度 ({raw})", sameHeightDetail: "目标位于同一高度",
      alreadyOn: "已在目标楼层（{label}）", fromTo: "从 {from} → {to}", targetPrefix: "目标：{label}",
      arrivedAt: "已到达 {target}", withinSq: "在 3.33 米方格内", steps: "约 {n} 步", bearing: "方位 {deg}° {dir}",
      arrivedSpoken: "您已到达{target}{floorPart}。", onFloor: "（{label}）",
      stayFloor: "保持在当前楼层，", checkFloor: "请确认楼层后，", thenJoin: "，然后",
      walkSpoken: "向{dir}步行{dist}{signPart}。", lookSign: "，寻找标识 {sign}", yourTarget: "目的地",
      bcp47: "zh-CN", rtl: false
    },
    "zh-TW": {
      N: "北", S: "南", E: "東", W: "西", spot: "格", floor: "樓", sign: "標示",
      dirs8: ["北", "東北", "東", "東南", "南", "西南", "西", "西北"],
      dirNames8: ["正北", "東北", "正東", "東南", "正南", "西南", "正西", "西北"],
      ground: "1樓 / 地面", mezzanine: "夾層", lowerGround: "半地下",
      upFloor: "上行{n}樓", upFloors: "上行{n}樓", downFloor: "下行{n}樓", downFloors: "下行{n}樓",
      upHeight: "向上{n}公尺", downHeight: "向下{n}公尺", elev: "海拔{n}公尺",
      goUpFloor: "上 {n} 層樓", goUpFloors: "上 {n} 層樓", goDownFloor: "下 {n} 層樓", goDownFloors: "下 {n} 層樓",
      goUpMeters: "向上 {n} 公尺", goDownMeters: "向下 {n} 公尺",
      sameFloor: "同一樓層 ({raw})", groundLevel: "地面層 ({raw})", ground2d: "地面 / 2D",
      flat2d: "2D（地面 / 戶外）", flat2dDetail: "平面2D導航 — 無需換層",
      targetUnspec: "目標樓層未指定 (2D)", sameHeight: "相同高度 ({raw})", sameHeightDetail: "目標位於相同高度",
      alreadyOn: "已在目標樓層（{label}）", fromTo: "從 {from} → {to}", targetPrefix: "目標：{label}",
      arrivedAt: "已抵達 {target}", withinSq: "在 3.33 公尺方格內", steps: "約 {n} 步", bearing: "方位 {deg}° {dir}",
      arrivedSpoken: "您已抵達{target}{floorPart}。", onFloor: "（{label}）",
      stayFloor: "保持在目前樓層，", checkFloor: "請確認樓層後，", thenJoin: "，然後",
      walkSpoken: "往{dir}步行{dist}{signPart}。", lookSign: "，尋找標示 {sign}", yourTarget: "目的地",
      bcp47: "zh-TW", rtl: false
    },
    ar: {
      N: "شمال", S: "جنوب", E: "شرق", W: "غرب", spot: "نقطة", floor: "طابق", sign: "لوحة",
      dirs8: ["شمال", "ش.شرق", "شرق", "ج.شرق", "جنوب", "ج.غرب", "غرب", "ش.غرب"],
      dirNames8: ["الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي"],
      ground: "الطابق الأرضي", mezzanine: "الميزانين", lowerGround: "الطابق السفلي",
      upFloor: "اصعد طابقاً واحداً", upFloors: "اصعد {n} طوابق", downFloor: "انزل طابقاً واحداً", downFloors: "انزل {n} طوابق",
      upHeight: "أعلى {n} م", downHeight: "أسفل {n} م", elev: "ارتفاع {n} م",
      goUpFloor: "اصعد {n} طابق", goUpFloors: "اصعد {n} طوابق", goDownFloor: "انزل {n} طابق", goDownFloors: "انزل {n} طوابق",
      goUpMeters: "اصعد {n} متراً", goDownMeters: "انزل {n} متراً",
      sameFloor: "نفس الطابق ({raw})", groundLevel: "الطابق الأرضي ({raw})", ground2d: "المستوى الأرضي / 2D",
      flat2d: "2D (أرضي / خارجي)", flat2dDetail: "ملاحة مسطحة — بدون تغيير طابق",
      targetUnspec: "الطابق غير محدد (2D)", sameHeight: "نفس الارتفاع ({raw})", sameHeightDetail: "الوجهة على نفس الارتفاع",
      alreadyOn: "أنت بالفعل في {label}", fromTo: "من {from} ← {to}", targetPrefix: "الوجهة: {label}",
      arrivedAt: "وصلت إلى {target}", withinSq: "ضمن مربع 3.33 م", steps: "~{n} خطوة", bearing: "الاتجاه {deg}° {dir}",
      arrivedSpoken: "لقد وصلت إلى {target}{floorPart}.", onFloor: " في {label}",
      stayFloor: "ابقَ في هذا الطابق ثم ", checkFloor: "تحقق من الطابق ثم ", thenJoin: "، ثم ",
      walkSpoken: "امشِ {dist} باتجاه {dir}{signPart}.", lookSign: "، ابحث عن لوحة {sign}", yourTarget: "وجهتك",
      bcp47: "ar-SA", rtl: true
    },
    tr: {
      N: "Kuzey", S: "Güney", E: "Doğu", W: "Batı", spot: "Nokta", floor: "Kat", sign: "Tabela",
      dirs8: ["K", "KD", "D", "GD", "G", "GB", "B", "KB"],
      dirNames8: ["Kuzey", "Kuzeydoğu", "Doğu", "Güneydoğu", "Güney", "Güneybatı", "Batı", "Kuzeybatı"],
      ground: "Zemin Kat", mezzanine: "Asma Kat", lowerGround: "Alt Zemin",
      upFloor: "{n} kat yukarı", upFloors: "{n} kat yukarı", downFloor: "{n} kat aşağı", downFloors: "{n} kat aşağı",
      upHeight: "+{n} m yukarı", downHeight: "-{n} m aşağı", elev: "{n} m rakım",
      goUpFloor: "{n} KAT YUKARI ÇIK", goUpFloors: "{n} KAT YUKARI ÇIK", goDownFloor: "{n} KAT AŞAĞI İN", goDownFloors: "{n} KAT AŞAĞI İN",
      goUpMeters: "{n} METRE YUKARI ÇIK", goDownMeters: "{n} METRE AŞAĞI İN",
      sameFloor: "AYNI KAT ({raw})", groundLevel: "ZEMİN KAT ({raw})", ground2d: "ZEMİN / 2D SEVİYE",
      flat2d: "2D (ZEMİN / DIŞ MEKAN)", flat2dDetail: "Düz 2D yönlendirme — kat değişikliği yok",
      targetUnspec: "HEDEF KAT BELİRTİLMEDİ (2D)", sameHeight: "AYNI YÜKSEKLİK ({raw})", sameHeightDetail: "Hedef aynı yükseklikte",
      alreadyOn: "Zaten hedef kattasınız ({label})", fromTo: "{from} → {to}", targetPrefix: "HEDEF: {label}",
      arrivedAt: "{target} noktasına ulaşıldı", withinSq: "3,33 m kare içinde", steps: "~{n} adım", bearing: "Yön {deg}° {dir}",
      arrivedSpoken: "{target}{floorPart} noktasına ulaştınız.", onFloor: " ({label})",
      stayFloor: "Bu katta kalın ve ", checkFloor: "Katı kontrol edin, sonra ", thenJoin: ", ardından ",
      walkSpoken: "{dir} yönüne {dist} yürüyün{signPart}.", lookSign: ", {sign} tabelasına bakın", yourTarget: "hedefiniz",
      bcp47: "tr-TR", rtl: false
    },
    hi: { N: "उत्तर", S: "दक्षिण", E: "पूर्व", W: "पश्चिम", spot: "बिंदु", floor: "तल", sign: "संकेत" }
  };

  function normalizeLang(raw) {
    if (!raw) return "en";
    const s = String(raw).trim().replace(/_/g, "-");
    const low = s.toLowerCase();
    if (low === "zh-tw" || low === "zh-hk" || low === "zh-mo" || low === "zh-hant") return "zh-TW";
    if (low.startsWith("zh")) return "zh";
    if (low === "en-us") return "en-US";
    const base = low.split("-")[0];
    if (LANG_DIRS[base]) return base;
    return "en";
  }

  function getLangPack(raw) {
    const code = normalizeLang(raw);
    const base = code === "en-US" ? "en" : code;
    const p = LANG_DIRS[base] || LANG_DIRS.en;
    return p.dirs8 ? p : LANG_DIRS.en;
  }

  function tplStr(str, vars) {
    return String(str || "").replace(/\{(\w+)\}/g, function (_, k) {
      return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : "";
    });
  }

  function formatFloorLabel(fInfo, rawLang) {
    if (!fInfo) return "";
    const norm = normalizeLang(rawLang);
    if (!rawLang || norm === "en") return fInfo.label;
    const p = getLangPack(norm);
    if (fInfo.kind === "floor") {
      if (fInfo.signedValue === 0) return (norm === "en-US" && p.groundUS) ? p.groundUS : (p.ground || fInfo.label);
      if (fInfo.signedValue === 0.5 && p.mezzanine) return p.mezzanine;
      if (fInfo.signedValue === -0.5 && p.lowerGround) return p.lowerGround;
      const absV = Math.abs(fInfo.signedValue);
      if (fInfo.signedValue > 0) return tplStr(absV === 1 ? p.upFloor : p.upFloors, { n: absV });
      return tplStr(absV === 1 ? p.downFloor : p.downFloors, { n: absV });
    }
    if (fInfo.kind === "height") {
      const absH = Math.abs(fInfo.signedValue);
      return tplStr(fInfo.signedValue >= 0 ? p.upHeight : p.downHeight, { n: absH });
    }
    if (fInfo.kind === "altitude") return tplStr(p.elev, { n: fInfo.signedValue });
    return fInfo.label;
  }

  const COUNTRY_ALIASES = { UK: "GB", EN: "GB", EL: "GR" };

  // Compact multilingual native-script & exonym offline search dictionary
  const NATIVE_CITY_ALIASES = {
    "東京": "JPTYO", "とうきょう": "JPTYO", "大阪": "JPOSA", "おおさか": "JPOSA", "京都": "JPKYO", "横浜": "JPYOK", "名古屋": "JPNAG", "札幌": "JPSAP", "福岡": "JPFKK",
    "दिल्ली": "INDEL", "नई दिल्ली": "INDEL", "बेंगलुरु": "INBLR", "बंगलौर": "INBLR", "ಬೆಂಗಳೂರು": "INBLR",
    "मुंबई": "INBOM", "मुम्बई": "INBOM", "चेन्नई": "INMAA", "சென்னை": "INMAA",
    "कोयंबटूर": "INCJB", "கோயம்புத்தூர்": "INCJB", "कोच्चि": "INCOK", "കൊച്ചി": "INCOK",
    "हैदराबाद": "INHYD", "హైదరాబాద్": "INHYD", "कोलकाता": "INCCU", "কলকাতা": "INCCU",
    "पुणे": "INPNQ", "जयपुर": "INJAI", "अहमदाबाद": "INAMD", "मैसूर": "INMYS", "ಮೈಸೂರು": "INMYS",
    "मदुरै": "INMAD", "மதுரை": "INMAD", "वाराणसी": "INVAR", "आगरा": "INAGR", "लखनऊ": "INLKO",
    "القاهرة": "EGCAI", "الإسكندرية": "EGALE", "دبي": "AEDXB", "أبوظبي": "AEAUH", "الرياض": "SARUH",
    "جدة": "SAJED", "الدوحة": "QADOH", "مسقط": "OMMUS", "مكة": "SAMAK", "باريس": "FRPAR", "لندن": "GBLON", "نيويورك": "USNYC",
    "서울": "KRSEL", "부산": "KRBUS",
    "北京": "CNBJS", "上海": "CNSHA", "深圳": "CNSZX", "广州": "CNGUA", "成都": "CNCHE", "杭州": "CNHAN", "武汉": "CNWUH", "西安": "CNXAN", "香港": "HKHKG", "台北": "TWTPE", "臺北": "TWTPE", "新加坡": "SGSIN",
    "москва": "RUMOS", "санкт-петербург": "RUSAI", "київ": "UAKYI", "киев": "UAKYI",
    "αθήνα": "GRATH", "กรุงเทพ": "THBKK", "กรุงเทพมหานคร": "THBKK", "תל אביב": "ILTEL", "ירושלים": "ILJER",
    "munchen": "DEMUC", "koln": "DEKOE", "zurich": "CHZRH", "wien": "ATVIE", "praha": "CZPRG", "warszawa": "PLWAW",
    "kobenhavn": "DKCPH", "roma": "ITROM", "milano": "ITMIL", "napoli": "ITNAP", "londres": "GBLON", "nueva york": "USNYC",
    "bangalore": "INBLR", "bombay": "INBOM", "madras": "INMAA", "calcutta": "INCCU", "cochin": "INCOK", "peking": "CNBJS",
    "인천": "KRINC", "대구": "KRDAE", "重庆": "CNCHO", "天津": "CNTIA", "南京": "CNNAN", "苏州": "CNSUZ",
    "الدار البيضاء": "MACAS", "بغداد": "IQBAG", "عمان": "JOAMM", "казань": "RUKAZ", "екатеринбург": "RUYEK",
    "reykjavík": "ISREK", "göteborg": "SEGOT", "malmö": "SEMAL", "são paulo": "BRSAO", "bogotá": "COBOG", "méxico": "MXMEX",
    "hà nội": "VNHAN", "hồ chí minh": "VNSGN"
  };

  // Embedded Tier-0 World Metro Core (173 iconic frozen downtown metros incl. 6 Nordic/Alaskan hubs, ~5.9 KB)
  // Ensures zero-external-file deployments decode major global cities offline out-of-the-box!
  const TIER0_METRO_PACK = [
    "GBLON|51.507351|-0.127758|London",
    "GBLHR|51.470022|-0.454295|London Heathrow",
    "GBMAN|53.480759|-2.242631|Manchester",
    "GBBHX|52.486243|-1.890401|Birmingham",
    "GBEDI|55.953252|-3.188267|Edinburgh",
    "GBGLW|55.864237|-4.251806|Glasgow",
    "GBBRS|51.454513|-2.587910|Bristol",
    "GBLIV|53.408371|-2.991573|Liverpool",
    "GBLDS|53.800755|-1.549077|Leeds",
    "GBOXF|51.752021|-1.257726|Oxford",
    "GBCAM|52.205337|0.121817|Cambridge",
    "GBCDF|51.481581|-3.179090|Cardiff",
    "GBBEL|54.597285|-5.930120|Belfast",
    "FRPAR|48.853410|2.348800|Paris",
    "FRLYO|45.764043|4.835659|Lyon",
    "FRMAR|43.296950|5.381070|Marseille",
    "DEBER|52.520007|13.404954|Berlin",
    "DEMUC|48.137154|11.576124|Munich",
    "DEFRA|50.110922|8.682127|Frankfurt",
    "DEHAM|53.551085|9.993682|Hamburg",
    "ESMAD|40.416775|-3.703790|Madrid",
    "ESBCN|41.387015|2.170047|Barcelona",
    "ITROM|41.895466|12.482324|Rome",
    "ITMIL|45.464204|9.189982|Milan",
    "ITNAP|40.852160|14.268110|Naples",
    "NLAMS|52.373056|4.892222|Amsterdam",
    "NLROT|51.922500|4.479170|Rotterdam",
    "BEBRU|50.846557|4.351697|Brussels",
    "CHZRH|47.376887|8.541694|Zurich",
    "CHGVA|46.204391|6.143158|Geneva",
    "ATVIE|48.208174|16.373819|Vienna",
    "CZPRG|50.087811|14.420460|Prague",
    "PLWAW|52.229676|21.012229|Warsaw",
    "DKCPH|55.676097|12.568337|Copenhagen",
    "SESTO|59.329323|18.068581|Stockholm",
    "NOOSL|59.913869|10.752245|Oslo",
    "FIHEL|60.169856|24.938379|Helsinki",
    "NOBGO|60.391263|5.322054|Bergen",
    "FITMP|61.497752|23.760954|Tampere",
    "FITKU|60.451813|22.266630|Turku",
    "NOTRD|63.430515|10.395053|Trondheim",
    "ISREK|64.146582|-21.942635|Reykjavik",
    "IEDUB|53.349805|-6.260310|Dublin",
    "PTLIS|38.713909|-9.139400|Lisbon",
    "GRATH|37.975496|23.734827|Athens",
    "TRIST|41.008238|28.978359|Istanbul",
    "TRANK|39.919870|32.854270|Ankara",
    "RUMOS|55.752040|37.617810|Moscow",
    "RUSAI|59.938630|30.314130|Saint Petersburg",
    "UAKYI|50.454660|30.523800|Kyiv",
    "HUBUD|47.498350|19.040450|Budapest",
    "ROBUC|44.432250|26.106260|Bucharest",
    "INDEL|28.631451|77.216667|New Delhi",
    "INBLR|12.975600|77.599300|Bengaluru",
    "INWFD|12.969800|77.795000|Bengaluru Whitefield",
    "INBOM|18.938771|72.835335|Mumbai",
    "INMAA|13.082680|80.270718|Chennai",
    "INHYD|17.385044|78.486671|Hyderabad",
    "INCCU|22.572646|88.363895|Kolkata",
    "INPNQ|18.520430|73.856744|Pune",
    "INCJB|11.016844|76.955832|Coimbatore",
    "INCOK|9.931233|76.267304|Kochi",
    "INAMD|23.022505|72.571362|Ahmedabad",
    "INJAI|26.912434|75.787271|Jaipur",
    "INLKO|26.846694|80.946166|Lucknow",
    "INIXC|30.733315|76.779418|Chandigarh",
    "INAGR|27.176670|78.008075|Agra",
    "INSUR|21.195940|72.830230|Surat",
    "ININD|22.717920|75.833300|Indore",
    "INBHO|23.254690|77.402890|Bhopal",
    "INPAT|25.594080|85.135630|Patna",
    "INVAR|25.316680|83.010410|Varanasi",
    "INMYS|12.297910|76.639250|Mysuru",
    "INMAN|12.917230|74.856030|Mangaluru",
    "INTHI|8.485500|76.949240|Thiruvananthapuram",
    "INMAD|9.919000|78.119530|Madurai",
    "INVIJ|16.507450|80.646600|Vijayawada",
    "INNAG|21.146310|79.084910|Nagpur",
    "INTHA|19.197040|72.963550|Thane",
    "INGHA|28.665350|77.439150|Ghaziabad",
    "INFAR|28.411240|77.313160|Faridabad",
    "PKKHI|24.860734|67.001136|Karachi",
    "PKLHE|31.520370|74.358747|Lahore",
    "PKHYD|25.396890|68.377180|Hyderabad",
    "PKRAW|33.597330|73.047900|Rawalpindi",
    "BDDAC|23.810332|90.412518|Dhaka",
    "LKCMB|6.927079|79.861243|Colombo",
    "NPKTM|27.717245|85.323961|Kathmandu",
    "JPTYO|35.681236|139.767125|Tokyo",
    "JPOSA|34.702485|135.495951|Osaka",
    "JPKYO|34.985849|135.758767|Kyoto",
    "JPYOK|35.433330|139.650000|Yokohama",
    "JPNAG|35.181470|136.906410|Nagoya",
    "JPSAP|43.066670|141.350000|Sapporo",
    "JPFKK|33.600000|130.416670|Fukuoka",
    "KRSEL|37.566535|126.977969|Seoul",
    "KRBUS|35.101680|129.030040|Busan",
    "CNBJS|39.904211|116.407395|Beijing",
    "CNSHA|31.230416|121.473701|Shanghai",
    "CNSZX|22.543099|114.057868|Shenzhen",
    "CNGUA|23.116670|113.250000|Guangzhou",
    "CNCHE|30.666670|104.066670|Chengdu",
    "CNHAN|30.293650|120.161420|Hangzhou",
    "CNWUH|30.583330|114.266670|Wuhan",
    "CNXAN|34.258330|108.928610|Xi'an",
    "CNCHO|29.560260|106.557710|Chongqing",
    "CNTIA|39.142220|117.176670|Tianjin",
    "HKHKG|22.281944|114.158056|Hong Kong",
    "TWTPE|25.047908|121.517315|Taipei",
    "SGSIN|1.286920|103.854570|Singapore",
    "MYKUL|3.149922|101.694462|Kuala Lumpur",
    "THBKK|13.756331|100.501765|Bangkok",
    "IDJKT|-6.175392|106.827153|Jakarta",
    "PHMNL|14.582640|120.978689|Manila",
    "VNSGN|10.776889|106.700806|Ho Chi Minh City",
    "VNHAN|21.024500|105.841170|Hanoi",
    "AEDXB|25.197197|55.274376|Dubai",
    "AEAUH|24.453884|54.377344|Abu Dhabi",
    "SARUH|24.713552|46.675296|Riyadh",
    "SAJED|21.490120|39.186240|Jeddah",
    "QADOH|25.285447|51.531040|Doha",
    "OMMUS|23.584130|58.407780|Muscat",
    "ILTEL|32.080880|34.780570|Tel Aviv",
    "ILJER|31.769040|35.216330|Jerusalem",
    "EGCAI|30.044420|31.235712|Cairo",
    "EGALE|31.201760|29.915820|Alexandria",
    "ZAJNB|-26.204103|28.047305|Johannesburg",
    "ZACPT|-33.924869|18.424055|Cape Town",
    "KENBO|-1.286389|36.817223|Nairobi",
    "NGLOS|6.454066|3.394673|Lagos",
    "NGABU|9.057850|7.495080|Abuja",
    "GHACC|5.556020|-0.196900|Accra",
    "ETADD|9.024970|38.746890|Addis Ababa",
    "MACAS|33.588310|-7.611380|Casablanca",
    "TZDAR|-6.823490|39.269510|Dar es Salaam",
    "USNYC|40.758000|-73.985500|New York",
    "USLAX|34.052234|-118.243685|Los Angeles",
    "USCHI|41.878114|-87.629798|Chicago",
    "USSFO|37.774929|-122.419416|San Francisco",
    "USSJC|37.338208|-121.886329|San Jose",
    "USSEA|47.606209|-122.332071|Seattle",
    "USBOS|42.360082|-71.058880|Boston",
    "USMIA|25.761680|-80.191790|Miami",
    "USWAS|38.897676|-77.036530|Washington DC",
    "USDFW|32.776664|-96.796988|Dallas",
    "USHOU|29.760427|-95.369803|Houston",
    "USATL|33.748995|-84.387982|Atlanta",
    "USPHL|39.952584|-75.165222|Philadelphia",
    "USPHX|33.448377|-112.074037|Phoenix",
    "USDEN|39.739236|-104.990251|Denver",
    "USATX|30.267153|-97.743061|Austin",
    "USLAS|36.174970|-115.137220|Las Vegas",
    "USSDI|32.715710|-117.164720|San Diego",
    "USPOR|45.523450|-122.676210|Portland",
    "USMIN|44.979970|-93.263840|Minneapolis",
    "USANC|61.218056|-149.900278|Anchorage",
    "CATOR|43.653226|-79.383184|Toronto",
    "CAVAN|49.282729|-123.120738|Vancouver",
    "CAMTR|45.501689|-73.567256|Montreal",
    "CAOTT|45.411170|-75.698120|Ottawa",
    "MXMEX|19.432608|-99.133208|Mexico City",
    "BRSAO|-23.550520|-46.633309|Sao Paulo",
    "BRRIO|-22.906847|-43.172896|Rio de Janeiro",
    "BRBRA|-15.779720|-47.929720|Brasilia",
    "ARBUE|-34.603739|-58.381570|Buenos Aires",
    "CLSCL|-33.437778|-70.650278|Santiago",
    "COBOG|4.598056|-74.075833|Bogota",
    "PELIM|-12.043180|-77.028240|Lima",
    "AUSYD|-33.868820|151.209296|Sydney",
    "AUMEL|-37.813628|144.963058|Melbourne",
    "AUBNE|-27.469771|153.025124|Brisbane",
    "AUPER|-31.952240|115.861400|Perth",
    "NZAKL|-36.848460|174.763332|Auckland"
  ].join("\n");

  // =========================================================================
  // 1. EXACT WGS84 ELLIPSOID MATH
  // =========================================================================
  function mPerDegLat(latDeg) {
    const phi = latDeg * Math.PI / 180.0;
    return 111132.954 - 559.822 * Math.cos(2.0 * phi) + 1.175 * Math.cos(4.0 * phi);
  }

  function mPerDegLon(latDeg) {
    const phi = latDeg * Math.PI / 180.0;
    return Math.max(0.001, 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3.0 * phi));
  }

  function wrapDeltaLon(dLon) {
    let d = Number(dLon);
    if (!isFinite(d)) return NaN;
    if (d >= -180.0 && d <= 180.0) return d === 0 ? 0 : d;
    d = (((d + 180.0) % 360.0) + 360.0) % 360.0 - 180.0;
    return d === -180.0 && dLon > 0 ? 180.0 : (d === 0 ? 0 : d);
  }

  // =========================================================================
  // 2. POWER-OF-2 CONSTANT MERIDIAN GLOBAL GRID (ZERO N-S SEAM CLIFF 60.5°S..60.5°N)
  // =========================================================================
  function colsForAbsLat(absLat) {
    if (absLat < 60.5) return 2048;
    if (absLat < 76.0) return 1024;
    if (absLat < 83.2) return 512;
    if (absLat < 86.7) return 256;
    if (absLat < 88.5) return 128;
    return 64;
  }

  const ROW_COLS = new Uint16Array(GRID_ROWS);
  const ROW_CUM = new Uint32Array(GRID_ROWS + 1);
  (function initGrid() {
    let acc = 0;
    for (let r = 0; r < GRID_ROWS; r++) {
      const lat0 = Math.min(89.95, -90.0 + (r + 0.5) * TILE_LAT_DEG);
      const cols = colsForAbsLat(Math.abs(lat0));
      ROW_COLS[r] = cols;
      ROW_CUM[r] = acc;
      acc += cols;
    }
    ROW_CUM[GRID_ROWS] = acc; // 1,626,048 tiles (< 2 * 32^4 = 2,097,152)
  })();
  const TOTAL_GRID_TILES = ROW_CUM[GRID_ROWS];

  function encodeTileId(tileIdx) {
    const hi = Math.floor(tileIdx / 1048576);
    let rem = tileIdx % 1048576;
    let s = "";
    for (let i = 0; i < 4; i++) {
      s = B32[rem % 32] + s;
      rem = Math.floor(rem / 32);
    }
    return String(hi) + s;
  }

  function decodeTileIdToIdx(id) {
    if (!/^[01][0-9A-HJKMNP-TV-Z]{4}$/.test(id)) return -1;
    const hi = id.charCodeAt(0) - 48;
    let rem = 0;
    for (let i = 1; i < 5; i++) {
      const v = B32.indexOf(id[i]);
      if (v < 0) return -1;
      rem = rem * 32 + v;
    }
    const idx = hi * 1048576 + rem;
    return idx < TOTAL_GRID_TILES ? idx : -1;
  }

  function tileIdxToInfo(tileIdx) {
    let lo = 0, hi = GRID_ROWS - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tileIdx < ROW_CUM[mid]) hi = mid - 1;
      else if (tileIdx >= ROW_CUM[mid + 1]) lo = mid + 1;
      else { lo = mid; break; }
    }
    const r = lo;
    const c = tileIdx - ROW_CUM[r];
    const lat0 = Math.min(89.95, -90.0 + (r + 0.5) * TILE_LAT_DEG);
    const tileLon = 360.0 / ROW_COLS[r];
    const lon0 = -180.0 + (c + 0.5) * tileLon;
    return { tileIdx: tileIdx, tileId: encodeTileId(tileIdx), row: r, col: c, lat: lat0, lon: lon0 };
  }

  function tileIdxForLatLon(lat, lon) {
    const cLat = Math.max(-89.995, Math.min(89.995, lat));
    const nLon = (((lon + 180.0) % 360.0) + 360.0) % 360.0;
    const r = Math.min(GRID_ROWS - 1, Math.max(0, Math.floor((cLat + 90.0) / TILE_LAT_DEG)));
    const cols = ROW_COLS[r];
    const c = Math.min(cols - 1, Math.max(0, Math.floor((nLon / 360.0) * cols)));
    return ROW_CUM[r] + c;
  }

  // =========================================================================
  // 3. LAZY-INDEXED LOW-RAM TWO-LAYER REGISTRY (1,251 METROS + 21,163 TILES)
  // =========================================================================
  const METROS = [];                       // Compact objects only for ~1,251 Layer-1 Metros
  const METRO_BY_ID = Object.create(null); // alias -> metro obj
  const METRO_BUCKETS = Object.create(null); // "bLat,bLon" -> [metro...]

  // Layer-2 tiles stored in raw compact string with lightweight integer line-index maps!
  // Compact Typed-Array Layer-2 City Store (slashes 39,671-city V8 heap from ~15.7 MB -> ~2.5 MB!)
  // - L2_TILE_IDXS (Int32Array, ~158 KB): strictly ascending tile indices -> O(log N) binary search
  // - L2_ALIAS_CODES (Uint32Array, ~158 KB): 5-char Base-36 packed alias codes
  // - L2_ALIAS_SORTED_CODES + L2_ALIAS_SORTED_POS (~316 KB): sorted alias index -> O(log N) binary search
  // - L2_NAMES (flat string array): city names only (no duplicate alias+tileId string concatenation)
  // - NATIVE_PACK_RAW: deferred native-script alias parsing until first non-ASCII lookup
  let L2_COUNT = 0;
  let L2_TILE_IDXS = new Int32Array(0);
  let L2_ALIAS_CODES = new Uint32Array(0);
  let L2_ALIAS_SORTED_CODES = new Uint32Array(0);
  let L2_ALIAS_SORTED_POS = new Int32Array(0);
  let L2_NAME_OFFSETS = new Int32Array(0);
  let L2_NAME_BLOB = "";
  let NATIVE_PACK_RAW = "";
  const ALIAS36_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  function l2NameAt(i) {
    if (i < 0 || i >= L2_COUNT) return "";
    return L2_NAME_BLOB.slice(L2_NAME_OFFSETS[i], L2_NAME_OFFSETS[i + 1]);
  }

  function packAlias5(s) {
    if (!s || s.length !== 5) return 0xFFFFFFFF;
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const c = s.charCodeAt(i);
      const d = (c >= 48 && c <= 57) ? (c - 48) : ((c >= 65 && c <= 90) ? (c - 55) : -1);
      if (d < 0) return 0xFFFFFFFF;
      v = v * 36 + d;
    }
    return v >>> 0;
  }

  function unpackAlias5(v) {
    if (v === 0xFFFFFFFF) return "";
    let n = v >>> 0;
    const c4 = ALIAS36_CHARS[n % 36]; n = (n / 36) | 0;
    const c3 = ALIAS36_CHARS[n % 36]; n = (n / 36) | 0;
    const c2 = ALIAS36_CHARS[n % 36]; n = (n / 36) | 0;
    const c1 = ALIAS36_CHARS[n % 36]; n = (n / 36) | 0;
    const c0 = ALIAS36_CHARS[n % 36];
    return c0 + c1 + c2 + c3 + c4;
  }

  function findL2ByTileIdx(tIdx) {
    let lo = 0, hi = L2_COUNT - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const v = L2_TILE_IDXS[mid];
      if (v === tIdx) return mid;
      if (v < tIdx) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  function findL2ByAlias(aliasStr) {
    const code = packAlias5(aliasStr);
    if (code === 0xFFFFFFFF || L2_COUNT === 0) return -1;
    let lo = 0, hi = L2_COUNT - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const v = L2_ALIAS_SORTED_CODES[mid];
      if (v === code) return L2_ALIAS_SORTED_POS[mid];
      if (v < code) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  function ensureNativeAliasesLoaded() {
    if (!NATIVE_PACK_RAW) return;
    const raw = NATIVE_PACK_RAW;
    NATIVE_PACK_RAW = "";
    const nLines = raw.split("\n");
    for (let i = 0; i < nLines.length; i++) {
      const ln = nLines[i];
      const sep = ln.indexOf("|");
      if (sep < 2) continue;
      const nKey = ln.slice(0, sep);
      const nCode = ln.slice(sep + 1);
      if (nCode.length === 5 && !NATIVE_CITY_ALIASES[nKey]) {
        NATIVE_CITY_ALIASES[nKey] = nCode;
        const low = nKey.toLowerCase();
        if (low !== nKey && !NATIVE_CITY_ALIASES[low]) NATIVE_CITY_ALIASES[low] = nCode;
      }
    }
  }
  const CUSTOM_ALIASES = Object.create(null);  // user-registered custom aliases

  function indexMetroSpatial(m) {
    const bLat = Math.floor(m.lat * 2);
    const bLon = Math.floor(m.lon * 2);
    for (let dl = -1; dl <= 1; dl++) {
      for (let dox = -1; dox <= 1; dox++) {
        const k = (bLat + dl) + "," + (bLon + dox);
        if (!METRO_BUCKETS[k]) METRO_BUCKETS[k] = [];
        METRO_BUCKETS[k].push(m);
      }
    }
  }

  function loadCityPack(pack) {
    if (!pack) return 0;
    let count = 0;
    if (typeof pack === "object" && typeof pack.m === "string") {
      // Layer-1 Frozen Downtown Metros
      const mLines = pack.m ? pack.m.split("\n") : [];
      for (let i = 0; i < mLines.length; i++) {
        const ln = mLines[i];
        if (!ln) continue;
        const p = ln.split("|");
        if (p.length < 4 || METRO_BY_ID[p[0]]) continue;
        const lat = parseFloat(p[1]), lon = parseFloat(p[2]);
        const m = {
          id: p[0], alias: p[0], tileId: encodeTileId(tileIdxForLatLon(lat, lon)),
          tileIdx: -1, // Layer-1 Metro owns its frozen ±9.98 km downtown box
          name: p[3], country: p[0].slice(0, 2),
          lat: lat, lon: lon,
          landmark: "Frozen Downtown Metro Center",
          type: "metro"
        };
        METROS.push(m);
        METRO_BY_ID[m.id] = m;
        indexMetroSpatial(m);
        count++;
      }
      // Layer-2 Typed-Array Compact Grid Tile Aliases (v2.3+ prefix-delta format `pack.d`)
      if (typeof pack.d === "string" && pack.d.length) {
        const dLines = pack.d.split("\n");
        const maxN = dLines.length;
        const tmpTiles = new Int32Array(maxN);
        const tmpCodes = new Uint32Array(maxN);
        const tmpNames = new Array(maxN);
        const seenAlias = new Set();
        let prevIdx = 0, prevCc = "", outLen = 0;
        for (let i = 0; i < maxN; i++) {
          const ln = dLines[i];
          if (!ln) continue;
          const p1 = ln.indexOf("|");
          if (p1 < 1) continue;
          const p2 = ln.indexOf("|", p1 + 1);
          if (p2 < 0) continue;
          const delta = parseInt(ln.slice(0, p1), 36);
          const codePart = ln.slice(p1 + 1, p2);
          const name = ln.slice(p2 + 1);
          const tIdx = prevIdx + delta;
          prevIdx = tIdx;
          const alias = codePart.length === 3 ? (prevCc + codePart) : codePart;
          prevCc = alias.slice(0, 2);
          const packed = packAlias5(alias);
          if (tIdx >= 0 && tIdx < TOTAL_GRID_TILES && packed !== 0xFFFFFFFF && !METRO_BY_ID[alias] && !seenAlias.has(packed)) {
            seenAlias.add(packed);
            tmpTiles[outLen] = tIdx;
            tmpCodes[outLen] = packed;
            tmpNames[outLen] = name;
            outLen++;
            count++;
          }
        }
        L2_COUNT = outLen;
        L2_TILE_IDXS = tmpTiles.subarray(0, outLen).slice();
        L2_ALIAS_CODES = tmpCodes.subarray(0, outLen).slice();
        tmpNames.length = outLen;
        // Pack all 39k city names into ONE contiguous flat string + Int32Array offsets (zero per-city V8 string headers & detaches pack.d for GC!)
        L2_NAME_OFFSETS = new Int32Array(outLen + 1);
        let nameOff = 0;
        for (let i = 0; i < outLen; i++) {
          L2_NAME_OFFSETS[i] = nameOff;
          nameOff += tmpNames[i].length;
        }
        L2_NAME_OFFSETS[outLen] = nameOff;
        L2_NAME_BLOB = tmpNames.join("");

        // Build sorted alias lookup arrays (Uint32Array + Int32Array -> 316 KB vs ~5 MB JS dictionary!)
        const order = new Array(outLen);
        for (let i = 0; i < outLen; i++) order[i] = i;
        order.sort(function (a, b) { return L2_ALIAS_CODES[a] - L2_ALIAS_CODES[b]; });
        L2_ALIAS_SORTED_CODES = new Uint32Array(outLen);
        L2_ALIAS_SORTED_POS = new Int32Array(outLen);
        for (let i = 0; i < outLen; i++) {
          const pos = order[i];
          L2_ALIAS_SORTED_CODES[i] = L2_ALIAS_CODES[pos];
          L2_ALIAS_SORTED_POS[i] = pos;
        }
      }
      // Native-Script Multilingual Aliases (`pack.n`): keep compact raw string until first non-ASCII lookup!
      if (typeof pack.n === "string" && pack.n.length) {
        NATIVE_PACK_RAW = NATIVE_PACK_RAW ? (NATIVE_PACK_RAW + "\n" + pack.n) : pack.n;
      }
      return count;
    }
    return 0;
  }

  // Auto-seed the embedded 167-metro Tier-0 core immediately for zero-external-file operation!
  loadCityPack({ m: TIER0_METRO_PACK });

  function materializeL2(lineIdx) {
    if (lineIdx < 0 || lineIdx >= L2_COUNT) return null;
    const alias = unpackAlias5(L2_ALIAS_CODES[lineIdx]);
    const tileIdx = L2_TILE_IDXS[lineIdx];
    const tileId = encodeTileId(tileIdx);
    const name = l2NameAt(lineIdx);
    const tInfo = tileIdxToInfo(tileIdx);
    return {
      id: alias, alias: alias, tileId: tileId, tileIdx: tileIdx,
      name: name, country: alias.slice(0, 2),
      lat: tInfo.lat, lon: tInfo.lon,
      landmark: "Power-of-2 Grid Tile (" + tileId + ")",
      type: "city"
    };
  }

  function getCityCount() {
    return METROS.length + L2_COUNT + Object.keys(CUSTOM_ALIASES).length;
  }

  // =========================================================================
  // 3B. OPTIONAL OFFLINE SEARCH & REVERSE-GEOCODING PACK (133k+ VILLAGES)
  // Zero effect on canonical 15-char codes; powers nearestPlace() & 173k search!
  // =========================================================================
  let SP_COUNT = 0;
  let SP_LATS = new Float32Array(0);
  let SP_LONS = new Float32Array(0);
  let SP_CC = [];
  let SP_NAMES = [];
  let SP_A1 = [];
  let SP_LOW = [];
  let SP_BY_CH = Object.create(null);
  let SP_BUCKETS = Object.create(null);
  let SP_NATIVE = Object.create(null);

  function loadSearchPack(pack) {
    if (!pack || typeof pack.p !== "string" || !pack.p.length) return 0;
    const lines = pack.p.split("\n");
    const n = lines.length;
    SP_LATS = new Float32Array(n);
    SP_LONS = new Float32Array(n);
    SP_CC = new Array(n);
    SP_NAMES = new Array(n);
    SP_A1 = new Array(n);
    SP_LOW = new Array(n);
    SP_BY_CH = Object.create(null);
    SP_BUCKETS = Object.create(null);
    SP_NATIVE = Object.create(null);

    let out = 0, prevCc = "", prevQlat = 0;
    for (let i = 0; i < n; i++) {
      const ln = lines[i];
      if (!ln) continue;
      const p1 = ln.indexOf("|");
      if (p1 < 0) continue;
      const p2 = ln.indexOf("|", p1 + 1);
      if (p2 < 0) continue;
      const p3 = ln.indexOf("|", p2 + 1);
      if (p3 < 0) continue;
      const p4 = ln.indexOf("|", p3 + 1);
      const ccTok = ln.slice(0, p1);
      const dLat = parseInt(ln.slice(p1 + 1, p2), 36);
      const qLon = parseInt(ln.slice(p2 + 1, p3), 36);
      const name = p4 < 0 ? ln.slice(p3 + 1) : ln.slice(p3 + 1, p4);
      const a1 = p4 < 0 ? "" : ln.slice(p4 + 1);
      let qLat;
      if (ccTok) { prevCc = ccTok; qLat = dLat; }
      else { qLat = prevQlat + dLat; }
      prevQlat = qLat;
      const lat = qLat / 1000.0 - 90.0;
      const lon = qLon / 1000.0 - 180.0;
      const low = name.toLowerCase();
      SP_LATS[out] = lat;
      SP_LONS[out] = lon;
      SP_CC[out] = prevCc;
      SP_NAMES[out] = name;
      SP_A1[out] = a1;
      SP_LOW[out] = low;

      const ch = low[0] || "_";
      if (!SP_BY_CH[ch]) SP_BY_CH[ch] = [];
      SP_BY_CH[ch].push(out);

      const bk = Math.floor(lat * 2) + "," + Math.floor(lon * 2);
      if (!SP_BUCKETS[bk]) SP_BUCKETS[bk] = [];
      SP_BUCKETS[bk].push(out);
      out++;
    }
    SP_COUNT = out;
    if (typeof pack.n === "string" && pack.n.length) {
      const nLines = pack.n.split("\n");
      for (let i = 0; i < nLines.length; i++) {
        const ln = nLines[i];
        const sep = ln.indexOf("|");
        if (sep < 2) continue;
        const k = ln.slice(0, sep);
        const idx = parseInt(ln.slice(sep + 1), 36);
        if (idx >= 0 && idx < SP_COUNT) {
          SP_NATIVE[k] = idx;
          const kl = k.toLowerCase();
          if (kl !== k) SP_NATIVE[kl] = idx;
        }
      }
    }
    return SP_COUNT;
  }

  function getSearchPlaceCount() {
    return getCityCount() + SP_COUNT;
  }

  function materializeSearchPlace(idx) {
    const lat = SP_LATS[idx], lon = SP_LONS[idx];
    const cc = SP_CC[idx], name = SP_NAMES[idx], a1 = SP_A1[idx];
    const anc = anchorForLatLon(lat, lon, false);
    const label = a1 ? (name + ", " + a1) : name;
    return {
      id: anc.id, alias: anc.id, tileId: anc.tileId, tileIdx: anc.tileIdx,
      name: label, country: cc, lat: lat, lon: lon,
      landmark: "Offline Search Place (" + anc.id + ")", type: "place"
    };
  }

  // O(1) 100% Offline Reverse-Geocoder across ALL loaded metros, tiles & 171k+ villages (< 0.05 ms!)
  function nearestPlace(lat, lon, maxDistKm) {
    if (lat === null || lat === undefined || lat === "" || typeof lat === "boolean" || typeof lat === "object") return null;
    if (lon === null || lon === undefined || lon === "" || typeof lon === "boolean" || typeof lon === "object") return null;
    const la = Number(lat), rawLo = Number(lon);
    if (!isFinite(la) || !isFinite(rawLo) || la < -90 || la > 90) return null;
    const lo = wrapDeltaLon(rawLo);
    const maxM = (maxDistKm > 0 ? maxDistKm : 50) * 1000;
    let best = null, bestD = maxM;

    function consider(name, a1, cc, pLat, pLon, source) {
      const d = haversineMeters(la, lo, pLat, pLon);
      if (d < bestD) {
        bestD = d;
        best = { name: name, admin1: a1 || "", country: cc, lat: pLat, lon: pLon, distanceM: d, source: source };
      }
    }

    const bLat = Math.floor(la * 2), bLon = Math.floor(lo * 2);
    // 1. Check Layer-1 Metros bucket
    const mList = METRO_BUCKETS[bLat + "," + bLon];
    if (mList) {
      for (let i = 0; i < mList.length; i++) {
        const m = mList[i];
        consider(m.name, "", m.country, m.lat, m.lon, "metro");
      }
    }
    // 2. Check adaptive ring of optional 171k+ search places (respects maxDistKm, high latitudes & +-180° antimeridian!)
    if (SP_COUNT > 0) {
      const latRad = Math.min(4, Math.max(1, Math.ceil(maxM / 55500)));
      const lonRad = Math.min(8, Math.max(1, Math.ceil(maxM / Math.max(6000, 55500 * Math.cos(la * Math.PI / 180)))));
      for (let dl = -latRad; dl <= latRad; dl++) {
        for (let dox = -lonRad; dox <= lonRad; dox++) {
          let nLon = bLon + dox;
          if (nLon >= 360) nLon -= 720;
          else if (nLon < -360) nLon += 720;
          const list = SP_BUCKETS[(bLat + dl) + "," + nLon];
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const idx = list[i];
            consider(SP_NAMES[idx], SP_A1[idx], SP_CC[idx], SP_LATS[idx], SP_LONS[idx], "village");
          }
        }
      }
    }
    // 3. Check 3x3 nearby Layer-2 tile centroids ONLY when search pack isn't loaded or found nothing nearby
    if (SP_COUNT === 0 || !best) {
      const latStep = TILE_LAT_DEG;
      const lonStep = 360.0 / colsForAbsLat(Math.abs(la));
      for (let dr = -1; dr <= 1; dr++) {
        const pLat = Math.max(-89.9, Math.min(89.9, la + dr * latStep));
        for (let dc = -1; dc <= 1; dc++) {
          const tIdx = tileIdxForLatLon(pLat, lo + dc * lonStep);
          const l2 = findL2ByTileIdx(tIdx);
          if (l2 >= 0) {
            const a = materializeL2(l2);
            consider(a.name, "", a.country, a.lat, a.lon, "city");
          }
        }
      }
    }
    if (!best) return null;
    const brg = bearingDeg(best.lat, best.lon, la, lo);
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const dir = dirs[Math.round(brg / 45) % 8];
    const lbl = best.admin1 ? (best.name + ", " + best.admin1 + " (" + best.country + ")") : (best.name + " (" + best.country + ")");
    const distTxt = best.distanceM < 150 ? ("In " + lbl)
      : (best.distanceM < 1000 ? (Math.round(best.distanceM) + " m " + dir + " of " + lbl)
      : ((best.distanceM / 1000).toFixed(1) + " km " + dir + " of " + lbl));
    best.bearing = brg;
    best.compassDirection = dir;
    best.summary = distTxt;
    return best;
  }

  function findLayer1Metro(lat, lon) {
    const k = Math.floor(lat * 2) + "," + Math.floor(lon * 2);
    const list = METRO_BUCKETS[k];
    if (!list) return null;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const mLat0 = mPerDegLat(m.lat);
      const dN = (lat - m.lat) * mLat0;
      if (Math.abs(dN) >= METRO_HALF_M) continue; // strict < 9980 => n10 <= 997 => center <= 9978.33 m
      // Compute exact quantized cell latitude so mPerDegLon matches encode/decode bit-for-bit!
      const absN = Math.abs(dN);
      const n10 = Math.floor(absN / 10.0);
      const remN = Math.max(0, absN - n10 * 10.0);
      const row = dN >= 0
        ? (2 - Math.min(2, Math.floor(remN / CELL_M)))
        : Math.min(2, Math.floor(remN / CELL_M));
      const cellCenterDN = dN >= 0
        ? (n10 * 10.0 + (2 - row + 0.5) * CELL_M)
        : (-(n10 * 10.0 + (row + 0.5) * CELL_M));
      const latCell = Math.max(-89.995, Math.min(89.995, m.lat + cellCenterDN / mLat0));
      const dE = wrapDeltaLon(lon - m.lon) * mPerDegLon(latCell);
      if (Math.abs(dE) < METRO_HALF_M) return m; // strict < 9980 => e10 <= 997 => center <= 9978.33 m
    }
    return null;
  }

  function getAnchor(id) {
    const raw = String(id || "").toUpperCase().trim();
    if (CUSTOM_ALIASES[raw]) return CUSTOM_ALIASES[raw];
    if (METRO_BY_ID[raw]) return METRO_BY_ID[raw];
    const directL2 = findL2ByAlias(raw);
    if (directL2 >= 0) return materializeL2(directL2);

    const ccFix = COUNTRY_ALIASES[raw.slice(0, 2)];
    if (ccFix) {
      const mapped = ccFix + raw.slice(2);
      const mapL2 = findL2ByAlias(mapped);
      const hit = CUSTOM_ALIASES[mapped] || METRO_BY_ID[mapped] ||
        (mapL2 >= 0 ? materializeL2(mapL2) : null);
      if (hit) return Object.assign({}, hit, { aliasedFrom: raw });
    }

    const idx = decodeTileIdToIdx(raw);
    if (idx >= 0) {
      const tInfo = tileIdxToInfo(idx);
      const l2Idx = findL2ByTileIdx(idx);
      const l2Name = l2Idx >= 0 ? l2NameAt(l2Idx) : null;
      const l2Alias = l2Idx >= 0 ? unpackAlias5(L2_ALIAS_CODES[l2Idx]) : null;
      return {
        id: tInfo.tileId,
        alias: l2Alias,
        tileId: tInfo.tileId,
        tileIdx: idx,
        name: l2Name ? l2Name + " (Grid " + tInfo.tileId + ")"
          : "Grid " + (tInfo.lat >= 0 ? tInfo.lat.toFixed(1) + "°N" : (-tInfo.lat).toFixed(1) + "°S") + ", " +
            (tInfo.lon >= 0 ? tInfo.lon.toFixed(1) + "°E" : (-tInfo.lon).toFixed(1) + "°W"),
        country: l2Alias ? l2Alias.slice(0, 2) : "Global Open Grid",
        lat: tInfo.lat, lon: tInfo.lon,
        landmark: "Immutable 20 km Power-of-2 Tile",
        type: "grid"
      };
    }
    return null;
  }

  function anchorForLatLon(lat, lon, forceGrid) {
    if (!forceGrid) {
      const m = findLayer1Metro(lat, lon);
      if (m) return m;
    }
    const tileIdx = tileIdxForLatLon(lat, lon);
    if (!forceGrid) {
      const l2Idx = findL2ByTileIdx(tileIdx);
      if (l2Idx >= 0) return materializeL2(l2Idx);
    }
    return getAnchor(encodeTileId(tileIdx));
  }

  function registerTileAlias(aliasCode, lat, lon, name) {
    const alias = String(aliasCode || "").toUpperCase().trim();
    if (!/^[A-Z]{2}[A-Z2-7]{3}$/.test(alias)) {
      throw new Error("Alias must be 5 chars: 2 letters + 3 chars in A-Z or 2-7 (no 0/1).");
    }
    const tileIdx = tileIdxForLatLon(Number(lat), Number(lon));
    const tInfo = tileIdxToInfo(tileIdx);
    const entry = {
      id: alias, alias: alias, tileId: tInfo.tileId, tileIdx: tileIdx,
      name: name || alias, country: alias.slice(0, 2),
      lat: tInfo.lat, lon: tInfo.lon,
      landmark: "Custom Alias on Tile " + tInfo.tileId,
      type: "custom"
    };
    CUSTOM_ALIASES[alias] = entry;
    return entry;
  }

  function stripDiacritics(str) {
    try { return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
    catch (e) { return String(str || ""); }
  }

  // Curated Global IATA Airports & Iconic Urban Districts (zero effect on canonical codes; fixes JFK/Soho/Manhattan/Shinjuku search!)
  const CURATED_PLACES = [
    ["jfk", "JFK Airport (New York)", "US", 40.64131, -73.77814],
    ["lhr", "London Heathrow Airport", "GB", 51.47002, -0.45429],
    ["cdg", "Paris Charles de Gaulle Airport", "FR", 49.00969, 2.54792],
    ["dxb", "Dubai International Airport", "AE", 25.25317, 55.36567],
    ["sin", "Singapore Changi Airport", "SG", 1.36442, 103.99153],
    ["hnd", "Tokyo Haneda Airport", "JP", 35.54939, 139.77984],
    ["nrt", "Tokyo Narita Airport", "JP", 35.77199, 140.39285],
    ["lax", "Los Angeles International Airport", "US", 33.94159, -118.40853],
    ["sfo", "San Francisco International Airport", "US", 37.62131, -122.37896],
    ["ord", "Chicago O'Hare Airport", "US", 41.97416, -87.90732],
    ["fra", "Frankfurt Airport", "DE", 50.03793, 8.56215],
    ["ams", "Amsterdam Schiphol Airport", "NL", 52.31054, 4.76827],
    ["syd", "Sydney Airport", "AU", -33.93992, 151.17528],
    ["blr", "Bengaluru Kempegowda Airport", "IN", 13.19863, 77.70659],
    ["del", "Delhi Indira Gandhi Airport", "IN", 28.55616, 77.09996],
    ["bom", "Mumbai Chhatrapati Shivaji Airport", "IN", 19.08956, 72.86561],
    ["indiranagar", "Indiranagar, Bengaluru", "IN", 12.97837, 77.64083],
    ["koramangala", "Koramangala, Bengaluru", "IN", 12.93519, 77.62448],
    ["hsr layout", "HSR Layout, Bengaluru", "IN", 12.91162, 77.63886],
    ["electronic city", "Electronic City, Bengaluru", "IN", 12.84521, 77.66017],
    ["bandra", "Bandra, Mumbai", "IN", 19.05956, 72.82953],
    ["connaught place", "Connaught Place, New Delhi", "IN", 28.63145, 77.21667],
    ["hauz khas", "Hauz Khas, New Delhi", "IN", 28.54945, 77.20014],
    ["soho", "Soho, London", "GB", 51.51361, -0.13655],
    ["shoreditch", "Shoreditch, London", "GB", 51.52456, -0.07807],
    ["canary wharf", "Canary Wharf, London", "GB", 51.50543, -0.02353],
    ["manhattan", "Manhattan, New York", "US", 40.78306, -73.97125],
    ["brooklyn", "Brooklyn, New York", "US", 40.67818, -73.94416],
    ["times square", "Times Square, New York", "US", 40.75800, -73.98554],
    ["central park", "Central Park, New York", "US", 40.78286, -73.96536],
    ["shibuya", "Shibuya, Tokyo", "JP", 35.65948, 139.70055],
    ["shinjuku", "Shinjuku, Tokyo", "JP", 35.68961, 139.70057],
    ["ginza", "Ginza, Tokyo", "JP", 35.67174, 139.76494],
    ["montmartre", "Montmartre, Paris", "FR", 48.88670, 2.34310],
    ["la defense", "La Defense, Paris", "FR", 48.89198, 2.23803],
    ["marina bay", "Marina Bay, Singapore", "SG", 1.28340, 103.86070]
  ];

  // Instant <2ms offline search across ALL 39,671+ canonical places, 171k search pack & curated hubs
  function searchCities(query, limit) {
    const max = limit || 50;
    const raw = String(query || "").trim();
    if (raw.length > 128) return [];
    const qRaw = raw.toLowerCase();
    const q = stripDiacritics(raw).toLowerCase();
    const out = [];
    const seen = Object.create(null);
    const seenNameKey = Object.create(null);

    function pushItem(item) {
      if (!item) return false;
      const bn = item.name.split(",")[0].split("(")[0].trim().toLowerCase();
      const dk = item.id + "|" + bn;
      if (seenNameKey[dk] !== undefined) {
        const prev = out[seenNameKey[dk]];
        if (prev && prev.type === "city" && item.type === "place") { prev.lat = item.lat; prev.lon = item.lon; }
        return false;
      }
      seenNameKey[dk] = out.length;
      if (item.type !== "place") seen[item.id] = 1;
      out.push(item);
      return out.length >= max;
    }

    function materializeCurated(cp) {
      const anc = anchorForLatLon(cp[3], cp[4], false);
      return {
        id: anc.id, alias: anc.id, tileId: anc.tileId, tileIdx: anc.tileIdx,
        name: cp[1], country: cp[2], lat: cp[3], lon: cp[4],
        landmark: "Curated Hub (" + anc.id + ")", type: "place"
      };
    }

    // 0. Exact curated airports & iconic urban districts (e.g. JFK, Soho, Manhattan, Shinjuku)
    const partialCurated = [];
    if (q) {
      for (let i = 0; i < CURATED_PLACES.length; i++) {
        const cp = CURATED_PLACES[i];
        const cname = cp[1].toLowerCase();
        if (cp[0] === q || cname === q) {
          if (pushItem(materializeCurated(cp))) return out;
        } else if (cp[0].startsWith(q) || cname.includes(q)) {
          partialCurated.push(cp);
        }
      }
    }

    // 1. Native-script & multilingual exonym alias map (e.g. 東京, القاهرة, München, 서울)
    let exactNativeHit = false;
    if (qRaw) {
      if (NATIVE_PACK_RAW && (/[^\x00-\x7F]/.test(raw) || !NATIVE_CITY_ALIASES[raw])) ensureNativeAliasesLoaded();
      const directId = NATIVE_CITY_ALIASES[raw] || NATIVE_CITY_ALIASES[qRaw] || NATIVE_CITY_ALIASES[q];
      if (directId) {
        const hit = getAnchor(directId);
        if (hit && !seen[hit.id]) { exactNativeHit = true; if (pushItem(hit)) return out; }
      }
      if (!exactNativeHit && raw.length <= 64 && /[^\x00-\x7F]/.test(raw)) {
        for (const k in NATIVE_CITY_ALIASES) {
          if ((qRaw.length >= 2 && k.includes(qRaw)) || (k.length >= 2 && qRaw.length >= 3 && qRaw.includes(k))) {
            const hit = getAnchor(NATIVE_CITY_ALIASES[k]);
            if (hit && !seen[hit.id] && pushItem(hit)) return out;
          }
        }
      }
    }

    // 2. Exact Layer-1 Metro matches
    const startMetros = [], subMetros = [], idMetros = [];
    for (let i = 0; i < METROS.length; i++) {
      const m = METROS[i];
      if (seen[m.id]) continue;
      const mName = m.name.toLowerCase(), mId = m.id.toLowerCase();
      if (!q || mName === q || mId === q) {
        if (pushItem(m)) return out;
      } else if (mName.startsWith(q) || m.country.toLowerCase() === q) {
        startMetros.push(m);
      } else if (mName.includes(q)) {
        subMetros.push(m);
      } else if (mId.includes(q)) {
        idMetros.push(m);
      }
    }

    // 3. Scan Layer-2 tiles: push EXACT name/ID matches first; defer partial name & partial ID matches!
    const startL2 = [], subL2 = [], idL2 = [];
    const exactCodeHit = (q.length === 5) ? findL2ByAlias(q.toUpperCase()) : -1;
    if (exactCodeHit >= 0) {
      const a0 = unpackAlias5(L2_ALIAS_CODES[exactCodeHit]);
      if (!seen[a0] && pushItem(materializeL2(exactCodeHit))) return out;
    }
    for (let i = 0; i < L2_COUNT; i++) {
      const rawNm = l2NameAt(i);
      if (!rawNm) continue;
      const lName = rawNm.toLowerCase();
      if (!q) {
        const alias = unpackAlias5(L2_ALIAS_CODES[i]);
        if (!seen[alias] && pushItem(materializeL2(i))) return out;
        continue;
      }
      const commaIdx = lName.indexOf(",");
      const lBase = commaIdx >= 0 ? lName.slice(0, commaIdx).trim() : lName;
      if (lName === q || lBase === q) {
        const alias = unpackAlias5(L2_ALIAS_CODES[i]);
        if (!seen[alias] && pushItem(materializeL2(i))) return out;
      } else if (lBase.startsWith(q)) {
        startL2.push(i);
      } else if (lName.includes(q)) {
        subL2.push(i);
      } else if (q.length <= 5 && idL2.length < max * 2) {
        const aliasLow = unpackAlias5(L2_ALIAS_CODES[i]).toLowerCase();
        if (aliasLow.includes(q)) idL2.push(i);
      }
    }

    // 4. Exact Search Pack matches (before ANY partial name or code-ID substring match!)
    const seenPlace = Object.create(null);
    const spPart = [];
    if (SP_COUNT > 0 && q && out.length < max) {
      const spNatIdx = SP_NATIVE[raw] !== undefined ? SP_NATIVE[raw] : SP_NATIVE[qRaw];
      if (spNatIdx !== undefined) {
        seenPlace[spNatIdx] = 1;
        if (pushItem(materializeSearchPlace(spNatIdx))) return out;
      }
      if (!exactNativeHit && spNatIdx === undefined && /[^\x00-\x7F]/.test(raw) && raw.length <= 64) {
        for (const k in SP_NATIVE) {
          if (qRaw.length >= 2 && k.includes(qRaw)) {
            const idx = SP_NATIVE[k];
            if (!seenPlace[idx]) { seenPlace[idx] = 1; if (pushItem(materializeSearchPlace(idx))) return out; }
          }
        }
      }
      const bucket = SP_BY_CH[q[0]];
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (seenPlace[idx]) continue;
          const nm = SP_LOW[idx];
          if (nm === q) {
            seenPlace[idx] = 1;
            if (pushItem(materializeSearchPlace(idx))) return out;
          } else if (nm.startsWith(q)) {
            spPart.push(idx);
          }
        }
      }
    }

    // 5. Partial matches in clean priority order: Metros -> Curated -> L2 names -> Search Pack -> Code-ID substrings LAST!
    for (let i = 0; i < startMetros.length && out.length < max; i++) pushItem(startMetros[i]);
    for (let i = 0; i < partialCurated.length && out.length < max; i++) pushItem(materializeCurated(partialCurated[i]));
    for (let i = 0; i < subMetros.length && out.length < max; i++) pushItem(subMetros[i]);
    for (let i = 0; i < startL2.length && out.length < max; i++) pushItem(materializeL2(startL2[i]));
    for (let i = 0; i < spPart.length && out.length < max; i++) {
      const idx = spPart[i];
      if (!seenPlace[idx]) { seenPlace[idx] = 1; pushItem(materializeSearchPlace(idx)); }
    }
    for (let i = 0; i < subL2.length && out.length < max; i++) pushItem(materializeL2(subL2[i]));
    for (let i = 0; i < idMetros.length && out.length < max; i++) pushItem(idMetros[i]);
    for (let i = 0; i < idL2.length && out.length < max; i++) pushItem(materializeL2(idL2[i]));
    return out;
  }

  // =========================================================================
  // 4. GF(32) SAFE CROCKFORD BASE-32 POLYNOMIAL CHECKSUM
  // Handles 3.33m (keypad 1..9), 10m (keypad 0), AND 100m privacy (X + keypad 0)!
  // NEVER emits I, L, O, U. Proven 100% single-typo & 100% adjacent-swap detection!
  // =========================================================================
  const GF32_WEIGHTS = [1, 2, 4, 8, 16, 5, 10, 20, 13, 26, 17, 7, 14, 28];

  function gf32Mul(a, b) {
    let p = 0, x = a, y = b;
    for (let i = 0; i < 5; i++) {
      if (y & 1) p ^= x;
      const hi = x & 16;
      x = (x << 1) & 31;
      if (hi) x ^= 5;
      y >>= 1;
    }
    return p;
  }

  // Precomputed multiplicative inverses in GF(32) for O(1) offline typo recovery!
  const GF32_INV = new Uint8Array(32);
  (function initGf32Inv() {
    for (let a = 1; a < 32; a++) {
      for (let b = 1; b < 32; b++) {
        if (gf32Mul(a, b) === 1) { GF32_INV[a] = b; break; }
      }
    }
  })();

  function calcCheckChar(core14) {
    const s = String(core14 || "").toUpperCase();
    if (s.length !== 14) return null;
    const isCity = s[0] >= "A" && s[0] <= "Z";
    const isGrid = s[0] === "0" || s[0] === "1";
    if (!isCity && !isGrid) return null;
    let acc = 0;
    for (let i = 0; i < 14; i++) {
      const ch = s[i];
      const v = (i < 5 && isCity) ? CITY_SAFE.indexOf(ch) : B32.indexOf(ch);
      if (v < 0) return null;
      acc ^= gf32Mul(v, GF32_WEIGHTS[i]);
    }
    return B32[acc];
  }

  // Optional GF(32) check character for mission-critical 3D vertical + spot (-U3*K, -U4:WARD3B*Q, :GATE2*M)
  function calcFloorCheckChar(core14, floor, spot) {
    const baseChk = calcCheckChar(core14);
    const fl = normalizeVertical(floor);
    const sp = normalizeSpot(spot);
    if (!baseChk || (!fl && !sp)) return null;
    const payload = fl + (sp ? ":" + sp : "");
    let acc = B32.indexOf(baseChk);
    for (let i = 0; i < payload.length; i++) {
      const ch = payload[i];
      let v = B32.indexOf(ch);
      if (v < 0) v = ch === "+" ? 29 : (ch === "-" ? 30 : (ch === "." ? 27 : ((ch === "/" || ch === ":") ? 28 : (ch.charCodeAt(0) & 31))));
      acc ^= gf32Mul(v, GF32_WEIGHTS[(i + 5) % 14]);
    }
    return B32[acc];
  }

  function normalizeSpot(s) {
    if (!s) return "";
    const raw = String(s).toUpperCase().trim();
    if (!raw || /[^A-Z0-9\-]/.test(raw) || raw.length > 12) return "";
    return raw.replace(/^-+|-+$/g, "");
  }

  function normalizeVertical(v) {
    if (v === undefined || v === null) return "";
    const raw = String(v).toUpperCase().trim().replace(/^\//, "");
    if (!raw) return "";
    // Literal text aliases first (before confusable-digit healing so LG/UG/GROUND/MEZZ stay exact)
    if (raw === "G" || raw === "G0" || raw === "GO" || raw === "GROUND" || raw === "0" || raw === "O") return "U0";
    if (raw === "LG") return "D0.5";
    if (raw === "UG" || raw === "M1" || raw === "ML" || raw === "MI" || raw === "MEZZ") return "U0.5";

    // Auto-heal visual lookalikes (O->0, I/L->1) inside numeric vertical slots (/UO->/U0, /Ul->/U1, /258OM->/2580M)
    const fixNum = function (s) { return String(s).replace(/O/g, "0").replace(/[IL]/g, "1"); };

    // Already canonical 6-way compass 3D: U0, U3, U2.5, D2, D2.5, U38M, D18M, 2580M
    let m = raw.match(/^([UD])([0-9OIL]{1,3})(\.5)?$/);
    if (m) {
      const n = parseInt(fixNum(m[2]), 10);
      if (m[1] === "D" && n === 0 && !m[3]) return "U0";
      if ((m[1] === "U" && n <= 199) || (m[1] === "D" && n <= 99)) return m[1] + String(n) + (m[3] || "");
    }
    m = raw.match(/^([UD])([0-9OIL]{1,4})M$/);
    if (m) return m[1] + String(parseInt(fixNum(m[2]), 10)) + "M";
    m = raw.match(/^([0-9OIL]{1,4})M$/);
    if (m) return String(parseInt(fixNum(m[1]), 10)) + "M";

    // Forgiving aliases -> canonical 6-way compass U (Up) / D (Down) / M (Meters)
    m = raw.match(/^([+-])([0-9OIL]{1,4})M$/);
    if (m) return (m[1] === "-" ? "D" : "U") + String(parseInt(fixNum(m[2]), 10)) + "M";
    m = raw.match(/^H([+-]?)([0-9OIL]{1,4})M?$/);
    if (m) return (m[1] === "-" ? "D" : "U") + String(parseInt(fixNum(m[2]), 10)) + "M";
    m = raw.match(/^A\+?([0-9OIL]{1,4})M?$/);
    if (m) return String(parseInt(fixNum(m[1]), 10)) + "M";
    m = raw.match(/^([+-])([0-9OIL]{1,3})(\.5)?$/);
    if (m) {
      const n = parseInt(fixNum(m[2]), 10);
      if (n === 0 && !m[3]) return "U0";
      return (m[1] === "-" ? "D" : "U") + String(n) + (m[3] || "");
    }
    m = raw.match(/^([FL])([0-9OIL]{1,3})(\.5)?$/);
    if (m) return "U" + String(parseInt(fixNum(m[2]), 10)) + (m[3] || "");
    m = raw.match(/^B([0-9OIL]{1,2})(\.5)?$/);
    if (m) return "D" + String(parseInt(fixNum(m[1]), 10)) + (m[2] || "");
    m = raw.match(/^([0-9OIL]{1,2})(\.5)?$/);
    if (m) return "U" + String(parseInt(fixNum(m[1]), 10)) + (m[2] || "");
    return "";
  }

  function isValidVertical(v) {
    return /^(?:[UD](?:\d{1,3}(?:\.5)?|\d{1,4}M)|\d{1,4}M)$/.test(String(v || ""));
  }

  function parseVerticalInfo(v) {
    const norm = normalizeVertical(v);
    if (!norm) return null;
    let m = norm.match(/^([UD])(\d{1,4})M$/);
    if (m) {
      const n = parseInt(m[2], 10);
      const signed = m[1] === "D" ? -n : n;
      return { raw: norm, kind: "height", direction: m[1], value: n, signedValue: signed, label: (m[1] === "D" ? "Down " : "Up ") + n + " m" };
    }
    m = norm.match(/^(\d{1,4})M$/);
    if (m) {
      const n = parseInt(m[1], 10);
      return { raw: norm, kind: "altitude", direction: "A", value: n, signedValue: n, label: n.toLocaleString() + " m elevation" };
    }
    m = norm.match(/^([UD])(\d{1,3}(?:\.5)?)$/);
    if (m) {
      const n = parseFloat(m[2]);
      if (n === 0) return { raw: "U0", kind: "floor", direction: "U", value: 0, signedValue: 0, label: "Ground (U0)" };
      const signed = m[1] === "D" ? -n : n;
      const unit = n === 1 ? "floor" : "floors";
      return { raw: norm, kind: "floor", direction: m[1], value: n, signedValue: signed, label: (m[1] === "D" ? "Down " : "Up ") + n + " " + unit };
    }
    return null;
  }

  const FORMAT_VERSION = 1;

  // Detect optional explicit format version prefix (/v1/..., indoorstep.org/v2/..., https://selfhosted.org/v2/..., v2/...)
  // v1 is accepted as a transparent alias; v2+ is reserved so future breaking formats degrade gracefully.
  const OFFICIAL_HOST_RE = /^(?:https?:\/\/)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app)\//i;
  const SELF_HOST_PIN_LEAD_RE = /^(?:(?:from|via)\/)?(?:[0-9A-Z]{5}[-.\s·]?)?[NS][0-9OIL]{1,3}[0-9OILX]?[-.\s·]?[EW][0-9OIL]{1,3}/i;
  function detectFormatVersion(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > 65536) return null;
    const isOfficial = OFFICIAL_HOST_RE.test(raw);
    const m = raw.match(/^(?:(?:https?:\/\/)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app)|https?:\/\/[^\/\s]+)?\/?v([1-9]\d*)\/(.+)$/i);
    if (!m) return null;
    const ver = parseInt(m[1], 10);
    const rest = m[2];
    if (/^(?:encode|decode|validate|canonicalize|suggest|convert|distance|navigate|route|nearest|geocode|config|health|cities|batch)(?:[/?#]|$)/i.test(rest)) return null;
    const isBarePrefix = /^\/?v[1-9]\d*\//i.test(raw);
    // On arbitrary third-party/self-hosted URLs, require the payload to look like an IndoorStep (avoid catching random /v2/users URLs)
    if (!isOfficial && !isBarePrefix && !SELF_HOST_PIN_LEAD_RE.test(rest)) return null;
    return { version: ver, rest: rest };
  }

  // Canonical v1 slash-free vertical + spot suffix:
  //   -U4 | -U4:FLAT402 | :GATE2 | -U4:FLAT402::H (100% QR-Alphanumeric, RFC 3986 safe & zero WhatsApp/Markdown * collision!)
  function formatVerticalSuffix(floor, spot, floorCheck, useCheckedFloor) {
    const f = floor ? ("-" + floor) : "";
    const s = spot ? (":" + spot) : "";
    const c = (useCheckedFloor && floorCheck && (floor || spot)) ? ("::" + floorCheck) : "";
    return f + s + c;
  }

  // Splits optional canonical v1 slash-free tail: -<VERT>[:<SPOT>][::<CHK>]
  function splitVerticalTail(rawUpper) {
    let main = String(rawUpper || "").trim();
    if (main.length > 512 || main.indexOf("/") >= 0) {
      return { main: main, floor: "", spot: "", floorCheck: "", validTail: false };
    }

    let floorCheck = "";
    let spot = "";
    let floor = "";
    let swappedFloorCand = "";
    let swappedFloorSpot = false;
    let healedSpot = false;

    // 1. Extract canonical trailing checked 3D/spot guard (::H)
    const chkM = main.match(/::([0-9A-Z])$/);
    if (chkM) {
      floorCheck = normalizeCheckChar(chkM[1]);
      main = main.slice(0, chkM.index).trim();
    }

    // 2. Extract optional :SPOT (works with or without a floor, e.g. :FLAT402 or :GATE2)
    //    Also auto-reorders swapped :SPOT-FLOOR (e.g. :FLAT402-U4 -> -U4:FLAT402) and heals spaces/underscores (:FLAT 402 -> :FLAT-402)!
    const colonIdx = main.indexOf(":");
    if (colonIdx >= 0) {
      let spRaw = main.slice(colonIdx + 1).trim();
      const origSpRaw = spRaw;
      main = main.slice(0, colonIdx).trim();
      const swapM = spRaw.match(/^(.+?)-([UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$/);
      if (swapM) {
        const nfSwap = normalizeVertical(swapM[2]);
        if (nfSwap && isValidVertical(nfSwap)) {
          swappedFloorCand = nfSwap;
          spRaw = swapM[1].trim();
        }
      }
      let spNorm = normalizeSpot(spRaw);
      if (!spNorm && /[\s_]/.test(spRaw) && !/[\/?#]/.test(spRaw)) {
        const spClean = spRaw.replace(/[\s_]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
        if (normalizeSpot(spClean)) {
          spNorm = normalizeSpot(spClean);
          healedSpot = true;
        }
      }
      if (!spNorm) {
        const spClean2 = spRaw.replace(/[\s_]+/g, "-").replace(/[^A-Z0-9\-]/g, "").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
        const suggestedSpot = spClean2.slice(0, 12).replace(/^-+|-+$/g, "");
        const reason = /[^A-Z0-9\-\s_]/.test(origSpRaw)
          ? ("Sign label ':" + origSpRaw + "' has unsupported characters (use A-Z, 0-9, or '-' up to 12 chars; put free text in ?n=).")
          : (spClean2.length > 12
            ? ("Sign label ':" + origSpRaw + "' is " + spClean2.length + " chars (max 12 chars, A-Z/0-9/- only). Use ?n= for longer descriptions!")
            : ("Invalid sign label ':" + origSpRaw + "'. Use 1-12 chars (A-Z, 0-9, or '-')."));
        return {
          main: main, floor: swappedFloorCand, spot: "", floorCheck: floorCheck, validTail: false,
          invalidSpot: origSpRaw, invalidSpotReason: reason, suggestedSpot: suggestedSpot
        };
      }
      spot = spNorm;
    }

    // 3. Extract optional trailing vertical chunk (-U4, -D2.5, -U38M, -2580M, plus human aliases -G/-B2/-F4/-MEZZ)
    // Linear-time backward scan (zero regex backtracking / ReDoS-safe)
    let hyPrefix = "", hyLastTok = "";
    {
      const end = main.length;
      let tokStart = end;
      while (tokStart > 0 && /[A-Z0-9.+]/.test(main[tokStart - 1])) tokStart--;
      if (tokStart < end && tokStart > 0) {
        let sepStart = tokStart;
        while (sepStart > 0 && /[-·\s]/.test(main[sepStart - 1])) sepStart--;
        if (sepStart < tokStart && sepStart > 0) {
          hyPrefix = main.slice(0, sepStart).trim();
          hyLastTok = main.slice(tokStart, end).trim();
        }
      }
    }
    if (hyPrefix && hyLastTok) {
      const prefix = hyPrefix;
      const lastTok = hyLastTok;
      const prefClean = prefix.replace(/[^0-9A-Z]/g, "");
      const prefCleanLen = prefClean.length;
      const prefSegs = prefix.split(/[-·\s_]+/).filter(Boolean);
      const prefHasCompleteCore = (prefSegs.length >= 4) ||
        (prefSegs.length === 3 && /^[NS][0-9OIL]{1,3}[0-9OILX]?$/i.test(prefSegs[0])) ||
        (prefSegs.length === 1 && (
          prefCleanLen === 15 || prefCleanLen === 10 ||
          /^(?:[0-9A-Z]{5})?[NS][0-9OIL]{1,3}[0-9OILX]?[EW][0-9OIL]{1,3}[0-9OILX]?[0-9OIL][0-9A-Z]$/.test(prefClean)
        ));
      const isUD = prefHasCompleteCore && /^[UD](?:[0-9OIL]{1,3}(?:\.5)?|[0-9OIL]{1,4}M)$/.test(lastTok);
      const isAltM = prefHasCompleteCore && /^[0-9OIL]{1,4}M$/.test(lastTok);
      const isForgivingAlias = prefHasCompleteCore && /^(?:G|G0|GO|GROUND|LG|UG|MEZZ|M1|ML|MI|[FL][0-9OIL]{1,3}(?:\.5)?|B[0-9OIL]{1,2}(?:\.5)?|H[+-]?[0-9OIL]{1,4}M?|A\+?[0-9OIL]{1,4}M?|[+-][0-9OIL]{1,4}M?)$/.test(lastTok);
      if (isUD || isAltM || isForgivingAlias) {
        const nf = normalizeVertical(lastTok);
        if (!nf || !isValidVertical(nf)) {
          return { main: prefix, floor: "", spot: spot, floorCheck: "", validTail: false };
        }
        floor = nf;
        main = prefix;
      } else if (prefHasCompleteCore && /^[UD]\d{3,}$/.test(lastTok)) {
        return { main: prefix, floor: "", spot: spot, floorCheck: "", validTail: false };
      }
    } else {
      // Unhyphenated compact form: GBLONN398E84330U4 or N398E84330U4
      const compM = main.match(/^([0-9A-Z]{5}[NS][0-9OIL]{2}[0-9OILX][EW][0-9OIL]{2}[0-9OILX][0-9OIL][0-9A-Z]|[NS][0-9OIL]{2}[0-9OILX][EW][0-9OIL]{2}[0-9OILX][0-9OIL][0-9A-Z])([UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$/);
      if (compM) {
        const nf = normalizeVertical(compM[2]);
        if (!nf || !isValidVertical(nf)) {
          return { main: compM[1], floor: "", spot: spot, floorCheck: "", validTail: false };
        }
        floor = nf;
        main = compM[1];
      }
    }

    if (!floor && swappedFloorCand) {
      floor = swappedFloorCand;
      swappedFloorSpot = true;
    }

    if (floorCheck && !floor && !spot) {
      return { main: main, floor: "", spot: "", floorCheck: "", validTail: false };
    }
    return {
      main: main, floor: floor, spot: spot, floorCheck: floorCheck, validTail: true,
      swappedFloorSpot: swappedFloorSpot, healedSpot: healedSpot
    };
  }

  const MAX_ROUTE_INPUT_LEN = 65536;
  const MAX_ROUTE_STOPS = 50;

  // Extract an IndoorStep string from own or self-hosted share URLs:
  //   indoorstep.org/[v1/]..., https://selfhosted.org/[v1/]<PIN>, ?pin=...
  function extractIndoorStepFromUrl(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > MAX_ROUTE_INPUT_LEN) return null;
    const vf = detectFormatVersion(raw);
    if (vf && vf.version > FORMAT_VERSION) return null;
    const m = raw.match(/^(?:https?:\/\/)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app)\/(?:(?:v1|pin|p|spot|place)\/)?([^\s?#]+)(?:\?[^#]*)?(?:#.*)?$/i);
    if (m && m[1]) {
      try { return decodeURIComponent(m[1]).replace(/\/+$/, ""); } catch (e) { return m[1].replace(/\/+$/, ""); }
    }
    if (vf && vf.version === FORMAT_VERSION) {
      const stripped = vf.rest.split(/[?#]/)[0].replace(/\/+$/, "");
      try { return decodeURIComponent(stripped); } catch (e) { return stripped; }
    }
    // Generic self-hosted IndoorStep URL: https://any-domain.example/[v1/|pin/|p/]<PIN-OR-JOURNEY>
    const selfM = raw.match(/^https?:\/\/[^\/\s]+\/(?:(?:v1|pin|p|spot|place)\/)?([^\s?#]+)(?:\?[^#]*)?(?:#.*)?$/i);
    if (selfM && selfM[1]) {
      let cand = selfM[1].replace(/\/+$/, "");
      try { cand = decodeURIComponent(cand); } catch (e) {}
      if (SELF_HOST_PIN_LEAD_RE.test(cand)) return cand;
    }
    const qm = raw.match(/[?&#]pin=([^&#\s]+)/i);
    if (qm && qm[1]) {
      try { return decodeURIComponent(qm[1]); } catch (e) { return qm[1]; }
    }
    return null;
  }

  // Optional non-canonical QR plaque description (?n=...): max 40 chars + anti-phishing guard!
  // Blocks URLs, domains (.com/.org), emails (@), and phone numbers (6+ digits) so fake stickers
  // can never borrow indoorstep.org's trust for social engineering or payment scams.
  const MAX_NOTE_LEN = 40;
  function validateNote(raw) {
    if (raw === undefined || raw === null) return { ok: true, text: "", reason: "" };
    const rawStr = String(raw);
    if (rawStr.length > 1024) {
      return { ok: false, text: "", reason: "Note exceeds maximum input length." };
    }
    if (/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/.test(rawStr)) {
      return { ok: false, text: "", reason: "Bidirectional override characters are blocked in plaque notes for anti-spoofing safety." };
    }
    let s = rawStr.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[\x00-\x1F\x7F<>\"`]/g, " ").replace(/\s+/g, " ").trim();
    if (!s) return { ok: true, text: "", reason: "" };
    const probe = s.replace(/[\uFF0E\u3002\uFF61\uFE52]/g, ".").replace(/\uFF0F/g, "/");
    if (/(?:https?:\/\/|ftp:\/\/|javascript:|www\.)/i.test(probe)) {
      return { ok: false, text: "", reason: "Links/URLs are blocked in plaque notes for anti-phishing safety." };
    }
    if (probe.indexOf(".") >= 0 && (/[a-z0-9\-]+\.(?:com|org|net|app|io|co|uk|in|de|fr|jp|gov|edu|xyz|ly|me|gg|to|info|biz|site|shop|pay|ai|dev|ru|cn|tk|cc|click|link|top|vip|pro|au|ca|eu|ch|sg|nz|br|mx|za|page|live|online|store|cloud|win|bid|zip)\b/i.test(probe) ||
        /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(probe))) {
      return { ok: false, text: "", reason: "Web domains are blocked in plaque notes for anti-phishing safety." };
    }
    if (/@/.test(probe)) {
      return { ok: false, text: "", reason: "Email addresses & handles (@) are blocked in plaque notes." };
    }
    if (/(?:\d[\s\-().]?){6,}/.test(probe)) {
      return { ok: false, text: "", reason: "Phone numbers (6+ digits) are blocked in plaque notes for anti-scam safety." };
    }
    if (s.length > MAX_NOTE_LEN) s = s.slice(0, MAX_NOTE_LEN).trim();
    return { ok: true, text: s, reason: "" };
  }

  function sanitizeNote(raw) {
    const r = validateNote(raw);
    return r.ok ? r.text : "";
  }

  function extractNoteFromUrl(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > MAX_ROUTE_INPUT_LEN) return "";
    const qm = raw.match(/[?&#](?:n|note|label)=([^&#]+)/i);
    if (!qm || !qm[1]) return "";
    try {
      return sanitizeNote(decodeURIComponent(qm[1].replace(/\+/g, " ")));
    } catch (e) {
      return sanitizeNote(qm[1].replace(/\+/g, " "));
    }
  }

  function extractFromNoteFromUrl(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > MAX_ROUTE_INPUT_LEN) return "";
    const qm = raw.match(/[?&#](?:f|fromNote|from_note)=([^&#]+)/i);
    if (!qm || !qm[1]) return "";
    try {
      return sanitizeNote(decodeURIComponent(qm[1].replace(/\+/g, " ")));
    } catch (e) {
      return sanitizeNote(qm[1].replace(/\+/g, " "));
    }
  }

  // Optional plaque wall-facing direction (?d=N|NE|E|SE|S|SW|W|NW or 0..359 deg)
  // Indicates which compass direction the physical plaque FACES OUTWARD.
  // A person standing in front of a plaque facing South (?d=S) is looking North (0 deg)!
  const FACING_MAP = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
  function normalizeFacing(raw) {
    if (raw === undefined || raw === null || raw === "") return null;
    const s = String(raw).trim().toUpperCase();
    if (FACING_MAP[s] !== undefined) return { code: s, plaqueFacingDeg: FACING_MAP[s], viewerHeadingDeg: (FACING_MAP[s] + 180) % 360 };
    if (/^\d{1,3}$/.test(s)) {
      const deg = ((parseInt(s, 10) % 360) + 360) % 360;
      const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
      return { code: dirs[Math.round(deg / 45) % 8], plaqueFacingDeg: deg, viewerHeadingDeg: (deg + 180) % 360 };
    }
    return null;
  }

  function extractFacingFromUrl(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > MAX_ROUTE_INPUT_LEN) return null;
    const re = /[?&#](d|dir|face|facing)=([^&#\s]+)/gi;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const key = m[1].toLowerCase();
      const val = m[2];
      // ?dir=1 / ?dir=true is the Directions panel view flag, NEVER a 1-degree North wall plaque facing!
      if (key === "dir" && /^(?:0|1|true|false|yes|no)$/i.test(val)) continue;
      const norm = normalizeFacing(val);
      if (norm) return norm;
    }
    return null;
  }

  function extractFixedPlaqueFromUrl(input) {
    return /[?&](?:p|plaque|fixed)=(?:1|true|yes)(?:[&#]|$)/i.test(String(input || ""));
  }

  function extractAccessibleFromUrl(input) {
    return /[?&](?:a|acc|accessible|sf|stepfree)=(?:1|true|yes)(?:[&#]|$)/i.test(String(input || ""));
  }

  function buildShareUrl(codeOrEnc, options) {
    const opts = options || {};
    const codeStr = (codeOrEnc && typeof codeOrEnc === "object")
      ? (codeOrEnc.urlCode || codeOrEnc.code || "")
      : String(codeOrEnc || "");
    const base = "https://indoorstep.org/" + codeStr;
    const params = [];
    const safeNote = sanitizeNote(opts.note);
    if (safeNote) params.push("n=" + encodeURIComponent(safeNote).replace(/%20/g, "+"));
    const face = normalizeFacing(opts.facing);
    if (face) params.push("d=" + face.code);
    else if (opts.plaque) params.push("p=1");
    if (opts.accessible) params.push("a=1");
    return params.length ? (base + "?" + params.join("&")) : base;
  }

  // Format a single decoded IndoorStep leg (zero slashes!) for URL-safe & QR-Alphanumeric Routes
  function formatRouteLeg(dec, refAnchorId, compact) {
    const core15 = dec.coreCode || splitVerticalTail(dec.code).main;
    const local10 = core15.indexOf("-") === 5 ? core15.slice(6) : core15;
    const base = (compact !== false && refAnchorId && dec.anchor && dec.anchor.id === refAnchorId)
      ? local10
      : core15;
    return base + formatVerticalSuffix(dec.floor, dec.spot, dec.floorCheck, dec.floorChecked);
  }

  // Build a clean Chronological Multi-Stop Route URL (2..50 stops, 100% QR-Alphanumeric):
  //   Human text:  X1 -> X2 -> X3
  //   Share URL:   https://indoorstep.org/X1/X2/X3
  //   Call as:     buildRouteUrl([x1, x2, x3], opts) OR buildRouteUrl(from, to, { vias, note, facing })
  function buildRouteUrl(fromCode, toCode, options) {
    const opts = (Array.isArray(fromCode) && !options && toCode && typeof toCode === "object") ? toCode : (options || {});
    let fStr = "";
    let tStr = "";
    const midListRaw = [];

    if (Array.isArray(fromCode)) {
      const cleanStops = fromCode.map(function (it) {
        return (it && typeof it === "object") ? (it.urlCode || it.code || "") : String(it || "").trim();
      }).filter(Boolean);
      if (cleanStops.length >= 2) {
        fStr = cleanStops[0];
        tStr = cleanStops[cleanStops.length - 1];
        for (let i = 1; i < cleanStops.length - 1; i++) midListRaw.push(cleanStops[i]);
      }
    } else {
      fStr = (fromCode && typeof fromCode === "object") ? (fromCode.urlCode || fromCode.code || "") : String(fromCode || "").trim();
      tStr = (toCode && typeof toCode === "object") ? (toCode.urlCode || toCode.code || "") : String(toCode || "").trim();
      if (Array.isArray(opts.vias)) {
        for (let i = 0; i < opts.vias.length; i++) {
          const it = opts.vias[i];
          const s = (it && typeof it === "object") ? (it.urlCode || it.code || "") : String(it || "").trim();
          if (s) midListRaw.push(s);
        }
      } else if (opts.via) {
        const list = Array.isArray(opts.via) ? opts.via : [opts.via];
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          const s = (it && typeof it === "object") ? (it.urlCode || it.code || "") : String(it || "").trim();
          if (s) midListRaw.push(s);
        }
      }
    }

    const compact = opts.compact !== false;
    const safeNote = sanitizeNote(opts.note);
    const safeFromNote = sanitizeNote(opts.fromNote);
    const isMovable = Boolean(opts.movable);
    const face = isMovable ? null : normalizeFacing(opts.facing);
    const isPlaque = Boolean(!isMovable && (face || opts.plaque));
    const extraParams = [];
    if (safeNote) extraParams.push("n=" + encodeURIComponent(safeNote).replace(/%20/g, "+"));
    if (safeFromNote) extraParams.push("f=" + encodeURIComponent(safeFromNote).replace(/%20/g, "+"));
    if (face) extraParams.push("d=" + face.code);
    else if (isPlaque) extraParams.push("p=1");
    if (opts.accessible) extraParams.push("a=1");
    if (isMovable) extraParams.push("m=1");

    // Unified Chronological Route Chain (2..50 stops):
    //   STEP1 -> STEP2 -> FINAL   |   https://indoorstep.org/STEP1/STEP2/FINAL
    if (!fStr || !tStr) {
      throw new Error("Route requires at least 2 IndoorStep stops (e.g. STEP1 -> FINAL).");
    }
    if (midListRaw.length + 2 > MAX_ROUTE_STOPS) {
      throw new Error("Route exceeds maximum of " + MAX_ROUTE_STOPS + " stops.");
    }
    const fromDec = decode(fStr, opts.refAnchorId, opts.refLat, opts.refLon);
    let curAnc = fromDec.anchor.id, curLat = fromDec.lat, curLon = fromDec.lon;
    const midDecs = [];
    for (let i = 0; i < midListRaw.length; i++) {
      const vd = decode(midListRaw[i], curAnc, curLat, curLon);
      midDecs.push(vd);
      curAnc = vd.anchor.id; curLat = vd.lat; curLon = vd.lon;
    }
    const toDec = decode(tStr, curAnc, curLat, curLon);
    let allStops = [fromDec].concat(midDecs).concat([toDec]);

    // Collapse consecutive identical stops (e.g. X1 -> X2 -> X2 -> [X1, X2]) & reject self-only routes (X1 -> X1)
    const dedupedStops = [];
    for (let di = 0; di < allStops.length; di++) {
      if (!dedupedStops.length || dedupedStops[dedupedStops.length - 1].code !== allStops[di].code) {
        dedupedStops.push(allStops[di]);
      }
    }
    if (dedupedStops.length < 2) {
      throw new Error("Route requires at least 2 distinct IndoorStep locations.");
    }
    allStops = dedupedStops;

    const firstStop = allStops[0];
    const lastStop = allStops[allStops.length - 1];
    const midStops = allStops.slice(1, -1);
    const waypoints = allStops.slice(0, -1);
    // All-Same-Anchor Compression Only: if the route crosses 2+ anchors, emit explicit 15-char codes on EVERY stop!
    const allSameAnchor = allStops.every(function (st) { return st.anchor.id === firstStop.anchor.id; });
    const stopSegs = allStops.map(function (st, idx) {
      return formatRouteLeg(st, idx === 0 ? null : firstStop.anchor.id, idx > 0 && compact && allSameAnchor);
    });
    const routeCode = stopSegs.join(" -> ");
    const routePath = stopSegs.join("/");
    const routeLines = stopSegs.map(function (seg, idx) {
      if (idx === stopSegs.length - 1) return "Final: " + seg;
      return "Step " + (idx + 1) + ": " + seg;
    });
    const qs = extraParams.length ? ("?" + extraParams.join("&")) : "";
    const shareUrl = "https://indoorstep.org/" + routePath + qs;
    const fullShareUrl = "https://indoorstep.org/" + routePath + qs;
    const shortShareUrl = "https://indoorstep.org/" + routePath + qs;
    return {
      ok: true,
      routeKind: "chain",
      originMode: (!isMovable && isPlaque) ? "step1" : "gps",
      movable: isMovable,
      plaque: isPlaque,
      allSameAnchor: allSameAnchor,
      routeCode: routeCode,
      routePath: routePath,
      routeLines: routeLines,
      shareUrl: shareUrl,
      fullShareUrl: fullShareUrl,
      shortShareUrl: shortShareUrl,
      qrPayload: extraParams.length ? shareUrl : shareUrl.toUpperCase(),
      compactTo: Boolean(compact && allSameAnchor),
      hasVia: midStops.length > 0,
      note: safeNote,
      fromNote: safeFromNote,
      facing: face,
      from: firstStop,
      via: midStops[0] || null,
      vias: midStops,
      waypoints: waypoints,
      to: lastStop,
      stops: allStops
    };
  }

  // Detect & parse chronological v1.0 multi-stop routes (2..50 stops):
  //   1) Canonical URL / QR chain:  indoorstep.org/X1/X2[/X3/...]  (and /v1/X1/X2/...)
  //   2) Canonical text arrows:     X1 -> X2 -> X3  |  X1 → X2 → X3
  //   3) Chronological English:     from X1 to X2 [to X3]
  const PIN_LOOKAHEAD_STR = "(?:[A-Z0-9]{5}[-\\s·.]?[NS][0-9OIL]{1,3}[0-9OILX]?[-\\s·.]?[EW][0-9OIL]{1,3}|[NS][0-9OIL]{1,3}[0-9OILX]?[-\\s·.]?[EW][0-9OIL]{1,3})";
  const PIN_LEAD_RE = new RegExp("^" + PIN_LOOKAHEAD_STR, "i");
  const ROUTE_ARROW_SPLIT_RE = new RegExp("\\s*(?:->|→)\\s*(?=" + PIN_LOOKAHEAD_STR + ")", "i");
  const ROUTE_ENG_TO_SPLIT_RE = new RegExp("\\s+TO\\s+(?=" + PIN_LOOKAHEAD_STR + ")", "i");
  const ROUTE_BARE_SLASH_SPLIT_RE = new RegExp("\\s*\\/\\s*(?=" + PIN_LOOKAHEAD_STR + ")", "i");

  const ROUTE_FLAT_LBL_SPLIT_RE = new RegExp("\\s+(?=(?:Exact\\s+Delivery\\s+Pin|Delivery\\s+Pin|IndoorStep|Pin|Step\\s+\\d+|Start|From|Stop\\s+\\d+|Final|End|To)\\s*:\\s*" + PIN_LOOKAHEAD_STR + "|(?:Map|Driver\\s+1-tap\\s+Sat-Nav)\\s*:\\s*https?:\\/\\/|Note\\s*:)", "gi");

  // Forgivingly normalize pasted multi-line (or browser-<input>-flattened single-line) WhatsApp / Delivery / History blocks:
  //   "Step 1: ...\nStep 2: ...\nFinal: ...\nNote: ...\nMap: https://indoorstep.org/..."
  //   "Start: ...\nEnd: ..." | "IndoorStep: ..." | bare multi-line pins
  function normalizeMultilineInput(input) {
    const raw = String(input || "").trim();
    if (!raw || raw.length > MAX_ROUTE_INPUT_LEN) return raw;
    const hasNL = /[\r\n]/.test(raw);
    const hasLeadLbl = /^(?:Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin|Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To|Map|Driver\s+1-tap\s+Sat-Nav)\s*:\s*/i.test(raw);
    if (!hasNL && !hasLeadLbl && !ROUTE_FLAT_LBL_SPLIT_RE.test(raw)) return raw;
    ROUTE_FLAT_LBL_SPLIT_RE.lastIndex = 0;

    const expanded = raw.replace(ROUTE_FLAT_LBL_SPLIT_RE, "\n");
    const lines = expanded.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    let urlFound = "";
    let noteVal = "";
    const orderedStops = [];
    let singlePin = "";
    const barePins = [];

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const urlM = ln.match(/https?:\/\/[^\s]+/i);
      if (urlM && extractIndoorStepFromUrl(urlM[0])) {
        urlFound = urlM[0].replace(/[.,;!?)]+$/, "");
        continue;
      }
      const noteM = ln.match(/^Note\s*:\s*(.+)$/i);
      if (noteM && noteM[1]) {
        noteVal = sanitizeNote(noteM[1].replace(/^["']|["']$/g, ""));
        continue;
      }
      const stepM = ln.match(/^(?:Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To)\s*:\s*(.+)$/i);
      if (stepM && stepM[1]) {
        const val = stepM[1].trim().split(/\s+[—–-]\s+/)[0].trim();
        if (PIN_LEAD_RE.test(val)) { orderedStops.push(val); continue; }
      }
      const pinM = ln.match(/^(?:Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin)\s*:\s*(.+)$/i);
      if (pinM && pinM[1]) {
        let pv = pinM[1].trim();
        const dashCut = pv.match(/\s+[—–]\s+/);
        if (dashCut) pv = pv.slice(0, dashCut.index).trim();
        const parenNote = pv.match(/^(.+?)\s*\(([^()]{1,40})\)$/);
        if (parenNote && PIN_LEAD_RE.test(parenNote[1].trim())) {
          pv = parenNote[1].trim();
          if (!noteVal) noteVal = sanitizeNote(parenNote[2]);
        }
        if (PIN_LEAD_RE.test(pv)) { singlePin = pv; continue; }
      }
      if (PIN_LEAD_RE.test(ln)) {
        barePins.push(ln);
      }
    }

    const withNote = function (str) {
      if (!noteVal || /[?&](?:n|note|label)=/i.test(str)) return str;
      return str + (str.indexOf("?") >= 0 ? "&" : "?") + "n=" + encodeURIComponent(noteVal).replace(/%20/g, "+");
    };
    if (urlFound) return withNote(urlFound);
    if (orderedStops.length >= 2) return withNote(orderedStops.join(" -> "));
    if (barePins.length >= 2) return withNote(barePins.join(" -> "));
    if (singlePin) return withNote(singlePin);
    if (orderedStops.length === 1) return withNote(orderedStops[0]);
    return raw;
  }

  function isRouteInput(input) {
    const s = normalizeMultilineInput(input);
    if (!s || s.length > MAX_ROUTE_INPUT_LEN) return false;
    const vf = detectFormatVersion(s);
    if (vf && vf.version > FORMAT_VERSION) return false;
    const fromOwnUrl = extractIndoorStepFromUrl(s);
    const probe = (fromOwnUrl || s.split(/[?#]/)[0]).trim();
    return ROUTE_ARROW_SPLIT_RE.test(probe) ||
      ROUTE_ENG_TO_SPLIT_RE.test(probe) ||
      ROUTE_BARE_SLASH_SPLIT_RE.test(probe);
  }

  // Collision-safe multi-anchor stop validator:
  // If a route has already crossed 2+ anchors and a subsequent stop is written as a bare 10-char local code,
  // check ALL seen anchors so a 1-in-32 GF(32) coincidence can never silently pick the wrong city!
  function validateRouteStop(legRaw, curAnc, curLat, curLon, seenAnchors) {
    const p = parseParts(legRaw, curAnc);
    if (p && p.isLocal && seenAnchors.length > 1) {
      const matched = [];
      for (let ai = 0; ai < seenAnchors.length; ai++) {
        const candAnc = seenAnchors[ai];
        const vCand = validate(legRaw, candAnc, curLat, curLon, true);
        if (vCand.valid) matched.push({ anc: candAnc, dec: decode(legRaw, candAnc, curLat, curLon, true) });
      }
      if (matched.length >= 2) {
        const names = matched.map(function (m) { return m.anc; }).join(" and ");
        return {
          valid: false,
          ambiguousAnchor: true,
          reason: "Ambiguous 10-char local stop '" + legRaw + "' in a multi-city route (matches both " + names + "). Include the 5-char city prefix!",
          corrections: matched.map(function (m) {
            return {
              code: m.dec.code,
              display: m.dec.code,
              kind: "anchor-disambiguation",
              pos: 0,
              explanation: "Explicit " + m.anc + " city prefix",
              lat: m.dec.lat,
              lon: m.dec.lon,
              distanceM: null,
              anchor: { id: m.dec.anchor.id, name: m.dec.anchor.name, country: m.dec.anchor.country, type: m.dec.anchor.type }
            };
          })
        };
      }
      if (matched.length === 1 && matched[0].anc !== curAnc) {
        const m0 = matched[0];
        return {
          valid: false,
          ambiguousAnchor: true,
          reason: "Local stop '" + legRaw + "' does not match previous stop's city (" + curAnc + ") — it matches " + m0.anc + ". Include the 5-char prefix (" + m0.dec.code + ") when switching cities!",
          corrections: [{
            code: m0.dec.code,
            display: m0.dec.code,
            kind: "anchor-disambiguation",
            pos: 0,
            explanation: "Add explicit " + m0.anc + " prefix",
            lat: m0.dec.lat,
            lon: m0.dec.lon,
            distanceM: null,
            anchor: { id: m0.dec.anchor.id, name: m0.dec.anchor.name, country: m0.dec.anchor.country, type: m0.dec.anchor.type }
          }]
        };
      }
    }
    return validate(legRaw, curAnc, curLat, curLon);
  }

  function parseRoute(input, options) {
    const opts = options || {};
    const raw = normalizeMultilineInput(input);
    if (!raw || raw.length > MAX_ROUTE_INPUT_LEN) return { ok: false, isRoute: false, error: "Empty or overlong route input." };

    const vf = detectFormatVersion(raw);
    if (vf && vf.version > FORMAT_VERSION) {
      return {
        ok: false, isRoute: false, unsupportedVersion: vf.version,
        error: "This link uses IndoorStep Format v" + vf.version + ". Please update your app to open it."
      };
    }

    const note = extractNoteFromUrl(raw);
    const fromNote = extractFromNoteFromUrl(raw);
    const movable = extractMovableFromUrl(raw);
    const facing = movable ? null : extractFacingFromUrl(raw);
    const plaque = Boolean(!movable && (facing || extractFixedPlaqueFromUrl(raw)));
    const fromOwnUrl = extractIndoorStepFromUrl(raw);
    let pathStr = (fromOwnUrl || raw.split(/[?#]/)[0]).trim().replace(/^\/+|\/+$/g, "");
    pathStr = pathStr.replace(/^FROM\s+(?=[A-Z0-9]{5}[-\s·.]?[NS][0-9OIL]|[NS][0-9OIL])/i, "");
    let parts = null;

    if (ROUTE_ARROW_SPLIT_RE.test(pathStr)) {
      parts = pathStr.split(ROUTE_ARROW_SPLIT_RE).map(function (x) { return x.trim(); }).filter(Boolean);
    } else if (ROUTE_ENG_TO_SPLIT_RE.test(pathStr)) {
      parts = pathStr.split(ROUTE_ENG_TO_SPLIT_RE).map(function (x) { return x.trim(); }).filter(Boolean);
    } else if (ROUTE_BARE_SLASH_SPLIT_RE.test(pathStr)) {
      parts = pathStr.split(ROUTE_BARE_SLASH_SPLIT_RE).map(function (x) { return x.trim(); }).filter(Boolean);
    } else {
      return { ok: false, isRoute: false, error: "Not a Route URL or code." };
    }

    if (!parts || parts.length < 2) {
      return { ok: false, isRoute: true, failedLeg: "route", error: "Route requires at least 2 IndoorStep stops (e.g. X1 -> X2 or indoorstep.org/X1/X2)." };
    }
    if (parts.length > MAX_ROUTE_STOPS) {
      return { ok: false, isRoute: true, failedLeg: "route", error: "Route exceeds maximum of " + MAX_ROUTE_STOPS + " stops (" + parts.length + " provided)." };
    }
    const fromRaw = parts[0];
    const toRaw = parts[parts.length - 1];
    const viaRaws = parts.slice(1, -1);

    // Helper: wrap single-leg typo fixes into full route suggestions so 1-click UI repair preserves every other stop!
    function wrapLegFixes(legCorrections, builderFn) {
      if (!legCorrections || !legCorrections.length) return [];
      return legCorrections.slice(0, 6).map(function (c) {
        const rebuilt = builderFn(c.code);
        return {
          code: rebuilt,
          legCode: c.code,
          display: rebuilt,
          kind: c.kind,
          pos: c.pos,
          explanation: c.explanation,
          lat: c.lat,
          lon: c.lon,
          distanceM: c.distanceM,
          anchor: c.anchor
        };
      });
    }

    function tryCanonicalRouteCode(fromItem, toItem, midItems) {
      try {
        const b = buildRouteUrl(fromItem, toItem, { vias: midItems, note: note, facing: facing ? facing.code : "", compact: true });
        if (b && b.ok) return b.routeCode;
      } catch (e) {}
      return [String(fromItem)].concat(midItems || []).concat([String(toItem)]).join(" -> ");
    }

    const vFrom = validate(fromRaw, opts.referenceAnchorId, opts.refLat, opts.refLon);
    if (!vFrom.valid) {
      const wrapped = wrapLegFixes(vFrom.corrections, function (fix) {
        return tryCanonicalRouteCode(fix, toRaw, viaRaws);
      });
      const corr = wrapped.length ? wrapped : (vFrom.corrections || []);
      return { ok: false, isRoute: true, failedLeg: "from", ambiguousAnchor: !!vFrom.ambiguousAnchor, error: "Invalid origin (FROM) IndoorStep: " + vFrom.reason, corrections: corr, validation: Object.assign({}, vFrom, { corrections: corr }) };
    }
    const fromDec = decode(fromRaw, opts.referenceAnchorId, opts.refLat, opts.refLon);
    let curAnc = fromDec.anchor.id, curLat = fromDec.lat, curLon = fromDec.lon;
    const seenAnchors = [curAnc];

    const viaDecs = [];
    for (let i = 0; i < viaRaws.length; i++) {
      const vVia = validateRouteStop(viaRaws[i], curAnc, curLat, curLon, seenAnchors);
      if (!vVia.valid) {
        const wrapped = wrapLegFixes(vVia.corrections, function (fix) {
          const copy = viaRaws.slice(); copy[i] = fix;
          return tryCanonicalRouteCode(fromDec.code, toRaw, copy);
        });
        const corr = wrapped.length ? wrapped : (vVia.corrections || []);
        return { ok: false, isRoute: true, failedLeg: "via", ambiguousAnchor: !!vVia.ambiguousAnchor, error: "Invalid waypoint (VIA #" + (i + 1) + ") IndoorStep: " + vVia.reason, corrections: corr, validation: Object.assign({}, vVia, { corrections: corr }) };
      }
      const vd = decode(viaRaws[i], curAnc, curLat, curLon);
      viaDecs.push(vd);
      curAnc = vd.anchor.id; curLat = vd.lat; curLon = vd.lon;
      if (seenAnchors.indexOf(curAnc) < 0) seenAnchors.push(curAnc);
    }

    const vTo = validateRouteStop(toRaw, curAnc, curLat, curLon, seenAnchors);
    if (!vTo.valid) {
      const wrapped = wrapLegFixes(vTo.corrections, function (fix) {
        return tryCanonicalRouteCode(fromDec.code, fix, viaDecs.map(function (v) { return v.code; }));
      });
      const corr = wrapped.length ? wrapped : (vTo.corrections || []);
      return { ok: false, isRoute: true, failedLeg: "to", ambiguousAnchor: !!vTo.ambiguousAnchor, error: "Invalid destination (TO) IndoorStep: " + vTo.reason, corrections: corr, validation: Object.assign({}, vTo, { corrections: corr }) };
    }
    const toDec = decode(toRaw, curAnc, curLat, curLon);

    const rawChain = [fromDec].concat(viaDecs).concat([toDec]);
    const chain = [];
    for (let ci = 0; ci < rawChain.length; ci++) {
      if (!chain.length || chain[chain.length - 1].code !== rawChain[ci].code) chain.push(rawChain[ci]);
    }
    if (chain.length < 2) {
      return { ok: false, isRoute: true, failedLeg: "route", error: "Route stops are identical — enter at least 2 distinct IndoorStep locations." };
    }
    const startDec = chain[0];
    const finalDec = chain[chain.length - 1];
    const midDecs = chain.slice(1, -1);
    const directNav = navigate3D(startDec, finalDec, opts);
    const legs = [];
    let totalMeters = 0, totalSteps = 0;
    for (let i = 0; i < chain.length - 1; i++) {
      const leg = navigate3D(chain[i], chain[i + 1], opts);
      legs.push(leg);
      totalMeters += leg.horizontalMeters;
      totalSteps += leg.stepsEstimate;
    }
    let spokenSummary = directNav.spokenSummary;
    if (midDecs.length > 0) {
      const toLbl = note || (finalDec.spot ? ("Sign " + finalDec.spot) : "your destination");
      spokenSummary = legs.length + "-step route to " + toLbl + ". " + legs.map(function (lg, idx) {
        return "Step " + (idx + 1) + ": " + lg.spokenSummary;
      }).join(" ");
    } else if (note) {
      spokenSummary = "Route to " + note + ". " + directNav.spokenSummary;
    }

    const firstStepTurn = facing ? computeRelativeTurn(facing.viewerHeadingDeg, legs[0].bearing) : null;
    const built = buildRouteUrl(chain, null, { note: note, fromNote: fromNote, facing: facing ? facing.code : "", plaque: plaque && !facing, movable: movable, compact: true });
    return {
      ok: true,
      isRoute: true,
      routeKind: "chain",
      originMode: (!movable && plaque) ? "step1" : "gps",
      movable: movable,
      plaque: plaque,
      allSameAnchor: built.allSameAnchor,
      from: startDec,
      via: midDecs[0] || null,
      vias: midDecs,
      waypoints: chain.slice(0, -1),
      to: finalDec,
      note: note,
      fromNote: fromNote,
      facing: facing,
      firstStepTurn: firstStepTurn,
      nav: directNav,
      legs: legs,
      totalMeters: Math.round(totalMeters * 10) / 10,
      totalHorizontalMeters: Math.round(totalMeters * 10) / 10,
      totalSteps: totalSteps,
      totalStepsEstimate: totalSteps,
      spokenSummary: spokenSummary,
      routeCode: built.routeCode,
      routePath: built.routePath,
      routeLines: built.routeLines,
      stops: built.stops,
      shareUrl: built.shareUrl,
      fullShareUrl: built.fullShareUrl,
      qrPayload: built.qrPayload
    };
  }

  // Compass-Free Relative Turn Calculator (works from Scan1->Scan2 walk vector OR plaque wall-facing ?d=!)
  function computeRelativeTurn(viewerHeadingDeg, targetBearingDeg) {
    let diff = ((targetBearingDeg - viewerHeadingDeg) % 360 + 540) % 360 - 180; // -180..+180
    const abs = Math.abs(diff);
    let action = "straight", arrow = "⬆️", headline = "Keep Going Straight";
    if (abs <= 25) { action = "straight"; arrow = "⬆️"; headline = "Keep Going Straight"; }
    else if (abs <= 65) {
      action = diff > 0 ? "slight-right" : "slight-left";
      arrow = diff > 0 ? "↗️" : "↖️";
      headline = diff > 0 ? "Bear Slight Right" : "Bear Slight Left";
    } else if (abs <= 115) {
      action = diff > 0 ? "right" : "left";
      arrow = diff > 0 ? "➡️" : "⬅️";
      headline = diff > 0 ? "Turn Right" : "Turn Left";
    } else if (abs <= 150) {
      action = diff > 0 ? "sharp-right" : "sharp-left";
      arrow = diff > 0 ? "↘️" : "↙️";
      headline = diff > 0 ? "Sharp Right Turn" : "Sharp Left Turn";
    } else {
      action = "u-turn"; arrow = "↩️"; headline = "Head the opposite way";
    }
    return { turnDeg: Math.round(diff), action: action, arrow: arrow, headline: headline };
  }

  // Evaluate consecutive indoor QR scans (Zero Magnetometer Needed!):
  // Gives instant Warmer/Colder progress + Compass-Free Turn-Left/Right from the walk vector (prevScan -> currScan)!
  function evaluateWalkStep(prevScan, currScan, target, options) {
    const opts = options || {};
    const currNav = navigate3D(currScan.code || currScan, target.code || target, opts);
    const facing = currScan && currScan.facing ? normalizeFacing(currScan.facing.code || currScan.facing) : null;
    if (!prevScan || (prevScan.code && currScan.code && prevScan.code === currScan.code)) {
      const turn = facing ? computeRelativeTurn(facing.viewerHeadingDeg, currNav.bearing) : null;
      return {
        status: "locked",
        deltaMeters: 0,
        progressLabel: turn ? (turn.arrow + " " + turn.headline + " (from sign facing " + facing.code + ")") : "Position locked (0 m error)",
        walkHeadingDeg: facing ? facing.viewerHeadingDeg : null,
        relativeTurn: turn,
        turnSource: facing ? "plaque-facing" : "none",
        nav: currNav
      };
    }
    const prevNav = navigate3D(prevScan.code || prevScan, target.code || target, opts);
    const stepMeters = haversineMeters(prevNav.from.lat, prevNav.from.lon, currNav.from.lat, currNav.from.lon);
    const deltaMeters = currNav.horizontalMeters - prevNav.horizontalMeters;
    const sameFloorMove = (prevNav.from.floor || "U0") === (currNav.from.floor || "U0");
    let status = "steady", progressLabel = "Position updated (0 m error)";
    if (currNav.arrived) {
      status = "arrived"; progressLabel = "✓ You have arrived!";
    } else if (deltaMeters <= -4) {
      status = "warmer";
      progressLabel = "✓ On track · " + formatDist(Math.abs(deltaMeters), opts.units) + " closer";
    } else if (deltaMeters >= 15 && sameFloorMove) {
      status = "colder";
      progressLabel = "↩ Heading away (+" + formatDist(deltaMeters, opts.units) + " farther) — check direction";
    } else if (Math.abs(currNav.verticalDelta) < Math.abs(prevNav.verticalDelta)) {
      status = "warmer";
      progressLabel = "✓ Closer to destination floor";
    }
    let walkHeadingDeg = null, relativeTurn = null, turnSource = "none";
    if (facing) {
      walkHeadingDeg = facing.viewerHeadingDeg;
      relativeTurn = computeRelativeTurn(walkHeadingDeg, currNav.bearing);
      turnSource = "plaque-facing";
    } else if (stepMeters >= 5 && sameFloorMove) {
      walkHeadingDeg = bearingDeg(prevNav.from.lat, prevNav.from.lon, currNav.from.lat, currNav.from.lon);
      relativeTurn = computeRelativeTurn(walkHeadingDeg, currNav.bearing);
      turnSource = "walk-vector";
    }
    return {
      status: status,
      stepMeters: stepMeters,
      deltaMeters: deltaMeters,
      progressLabel: progressLabel,
      walkHeadingDeg: walkHeadingDeg,
      relativeTurn: relativeTurn,
      turnSource: turnSource,
      nav: currNav
    };
  }

  // Ariadne's Thread: Reverse a recorded indoor Breadcrumb Trail [Car, Lift-D3, Lobby-U0] -> [Lobby-U0 -> Lift-D3 -> Car]
  // Works with ZERO floor plan! Collapses detours/loops (A -> B -> C -> B -> D => A -> B -> D) and returns a clean return route.
  function reverseBreadcrumbRoute(trail, options) {
    const opts = options || {};
    if (!Array.isArray(trail) || trail.length < 2) {
      return { ok: false, error: "Need at least 2 breadcrumbs (e.g. Car + Lift) to build an Ariadne's Thread return trail." };
    }
    const clean = [];
    for (let i = 0; i < trail.length; i++) {
      const item = trail[i];
      const c = typeof item === "string" ? item : (item && item.code);
      if (!c) continue;
      if (clean.length && clean[clean.length - 1] === c) continue;
      // Collapse revisited loops (e.g. A -> B -> C -> B => A -> B) unless keepLoops=true
      if (!opts.keepLoops) {
        const prevIdx = clean.indexOf(c);
        if (prevIdx >= 0) {
          clean.splice(prevIdx + 1);
          continue;
        }
      }
      clean.push(c);
    }
    if (clean.length < 2) return { ok: false, error: "Need at least 2 distinct breadcrumb locations." };
    const rev = clean.slice().reverse();
    const fromCode = rev[0];
    const toCode = rev[rev.length - 1];
    const vias = rev.slice(1, -1);
    const built = buildRouteUrl(fromCode, toCode, { vias: vias, note: opts.note || "" });
    const parsed = parseRoute(built.shareUrl, opts);
    return Object.assign(parsed, { isBreadcrumbReturn: true, breadcrumbCount: rev.length });
  }

  // =========================================================================
  // HUB / MULTI-TARGET DIRECTORY QR (?hub=TARGET1,TARGET2,...) & ORIGIN GUARD
  // =========================================================================
  const MAX_HUB_TARGETS = 25;

  function isHubInput(raw) {
    return /[?&]hub=[^&#\s]+/i.test(String(raw || ""));
  }

  function buildHubUrl(hereCode, targetCodes, options) {
    const opts = options || {};
    const hv = validate(hereCode);
    if (!hv || !hv.valid) {
      return { ok: false, error: "Invalid Hub origin IndoorStep: " + hereCode };
    }
    const hereDec = decode(hereCode);
    const list = Array.isArray(targetCodes) ? targetCodes : [targetCodes];
    if (!list.length) return { ok: false, error: "Hub QR requires at least 1 target IndoorStep." };
    if (list.length > MAX_HUB_TARGETS) return { ok: false, error: "Hub QR supports at most " + MAX_HUB_TARGETS + " targets." };
    const seen = Object.create(null);
    seen[hereDec.code] = true;
    const targets = [];
    for (let i = 0; i < list.length; i++) {
      const raw = String(list[i] || "").trim();
      if (!raw) continue;
      const tv = validate(raw, hereDec.anchor.id);
      if (!tv || !tv.valid) return { ok: false, error: "Invalid Hub target #" + (i + 1) + ": " + raw };
      const d = decode(raw, hereDec.anchor.id);
      if (seen[d.code]) continue;
      seen[d.code] = true;
      targets.push(d);
    }
    if (!targets.length) return { ok: false, error: "Hub QR requires at least 1 distinct target different from origin." };
    const allSameAnchor = targets.every(function (t) { return t.anchor.id === hereDec.anchor.id; });
    const segs = targets.map(function (t) {
      const c = t.urlCode || t.code;
      return (allSameAnchor && c.indexOf(hereDec.anchor.id + "-") === 0) ? c.slice(hereDec.anchor.id.length + 1) : c;
    });
    const base = "https://indoorstep.org/";
    const qs = ["hub=" + segs.join(",")];
    const facingObj = opts.facing ? normalizeFacing(typeof opts.facing === "object" ? opts.facing.code : opts.facing) : null;
    const isPlaque = Boolean(facingObj || opts.plaque !== false);
    if (facingObj && facingObj.code) qs.push("d=" + facingObj.code);
    else if (opts.plaque !== false) qs.push("p=1");
    if (opts.accessible) qs.push("a=1");
    const safeNote = opts.note ? sanitizeNote(opts.note) : "";
    if (safeNote) qs.push("n=" + encodeURIComponent(safeNote));
    const shareUrl = base + (hereDec.urlCode || hereDec.code) + "?" + qs.join("&");
    return {
      ok: true,
      isHub: true,
      here: hereDec,
      targets: targets,
      allSameAnchor: allSameAnchor,
      facing: facingObj,
      plaque: isPlaque,
      accessible: Boolean(opts.accessible),
      note: safeNote,
      count: targets.length,
      shareUrl: shareUrl,
      qrPayload: shareUrl
    };
  }

  function parseHub(input, options) {
    const opts = options || {};
    const s = String(input || "").trim();
    if (!isHubInput(s)) return { ok: false, error: "Not an IndoorStep Hub (?hub=) URL." };
    const m = s.match(/[?&]hub=([^&#]+)/i);
    if (!m || !m[1]) return { ok: false, error: "Missing ?hub= targets." };
    const qIdx = s.indexOf("?");
    const basePart = qIdx >= 0 ? s.slice(0, qIdx) : s;
    const herePinStr = extractIndoorStepFromUrl(basePart) || basePart;
    const hereVal = validate(herePinStr, opts.referenceAnchorId, opts.refLat, opts.refLon);
    if (!hereVal || !hereVal.valid) {
      return { ok: false, isHub: true, error: "Invalid Hub location code: " + (hereVal ? hereVal.reason : herePinStr), corrections: (hereVal && hereVal.corrections) || [] };
    }
    const hereDec = decode(herePinStr, opts.referenceAnchorId, opts.refLat, opts.refLon);
    let rawHub = m[1];
    try { rawHub = decodeURIComponent(rawHub); } catch (e) {}
    const rawTargets = rawHub.split(/[|,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!rawTargets.length) return { ok: false, isHub: true, error: "No targets found in ?hub=." };
    if (rawTargets.length > MAX_HUB_TARGETS) return { ok: false, isHub: true, error: "Too many Hub targets (max " + MAX_HUB_TARGETS + ")." };
    const targets = [];
    const seen = Object.create(null);
    for (let i = 0; i < rawTargets.length; i++) {
      const tok = rawTargets[i];
      const tv = validate(tok, hereDec.anchor.id, hereDec.lat, hereDec.lon);
      if (!tv || !tv.valid) {
        return { ok: false, isHub: true, failedTarget: i + 1, error: "Invalid Hub target #" + (i + 1) + " ('" + tok + "'): " + (tv ? tv.reason : "malformed"), corrections: (tv && tv.corrections) || [] };
      }
      const td = decode(tok, hereDec.anchor.id, hereDec.lat, hereDec.lon);
      if (seen[td.code] || td.code === hereDec.code) continue;
      seen[td.code] = true;
      const nav = navigate3D(hereDec.code, td.code, { units: opts.units || "metric" });
      targets.push(Object.assign({}, td, { nav: nav }));
    }
    if (!targets.length) return { ok: false, isHub: true, error: "Hub ?hub= has no distinct destinations." };
    const facing = extractFacingFromUrl(s);
    const plaque = Boolean(facing || extractFixedPlaqueFromUrl(s));
    const accessible = extractAccessibleFromUrl(s);
    const note = extractNoteFromUrl(s);
    const built = buildHubUrl(hereDec.code, targets.map(function (t) { return t.code; }), { facing: facing, plaque: plaque, accessible: accessible, note: note });
    return {
      ok: true,
      isHub: true,
      here: hereDec,
      targets: targets,
      allSameAnchor: built.allSameAnchor,
      facing: facing,
      plaque: plaque,
      accessible: accessible,
      note: note,
      count: targets.length,
      shareUrl: built.shareUrl,
      qrPayload: built.qrPayload
    };
  }

  function extractMovableFromUrl(input) {
    return /[?&](?:m|movable|parcel)=(?:1|true|yes)(?:[&#]|$)/i.test(String(input || ""));
  }

  // Deterministic Fixed Signpost vs. Movable Parcel Origin Guard (4-Layer Defense in Depth)
  const VEHICLE_STOP_RE = /^(PARK|PARKING|GATE[A-Z0-9-]*|DOCK[A-Z0-9-]*|DROP[A-Z0-9-]*|VAN[A-Z0-9-]*|CURB[A-Z0-9-]*)$/i;
  function classifyRouteOrigin(route, options) {
    const opts = options || {};
    const maxLocalM = isFinite(opts.maxLocalMeters) ? opts.maxLocalMeters : 150;
    const accM = (isFinite(opts.gpsAccuracyM) && opts.gpsAccuracyM > 0) ? opts.gpsAccuracyM : 0;
    const localThreshM = Math.max(maxLocalM, accM * 2.5);
    const stops = (route && Array.isArray(route.stops)) ? route.stops : [];
    const st1 = stops[0] || (route && route.from) || null;
    if (!st1) return { originMode: "gps", reason: "no-step1", stampStep1Visited: false, isMovableParcel: false, distanceToStep1M: null };
    // Layer 1: Explicit wire-level movable/parcel flag (?m=1) — 100% deterministic even indoors with 0 GPS!
    if (route.movable) {
      return { originMode: "gps", reason: "movable-flag", stampStep1Visited: false, isMovableParcel: true, distanceToStep1M: null };
    }
    let distM = null;
    if (isFinite(opts.userLat) && isFinite(opts.userLon) && isFinite(st1.lat) && isFinite(st1.lon)) {
      distM = haversineMeters(opts.userLat, opts.userLon, st1.lat, st1.lon);
    }
    // Layer 2: Fixed wall plaque (?p=1 OR optional ?d=N/E/S/W) — zero direction work required!
    if (route.facing || route.plaque) {
      if (!opts.fromQrScan && distM !== null && distM > Math.max(500, accM * 4)) {
        return { originMode: "gps", reason: "remote-forwarded-plaque", stampStep1Visited: false, isMovableParcel: false, distanceToStep1M: Math.round(distM) };
      }
      return { originMode: "step1", reason: route.facing ? "wall-facing" : "fixed-plaque", stampStep1Visited: true, isMovableParcel: false, distanceToStep1M: distM !== null ? Math.round(distM) : null };
    }
    // Layer 3: Outdoor GPS accuracy-aware sanity guard (> max(150m, 2.5*acc))
    if (distM !== null && distM > localThreshM) {
      return { originMode: "gps", reason: "remote-gps", stampStep1Visited: false, isMovableParcel: true, distanceToStep1M: Math.round(distM) };
    }
    // Layer 4: Live camera scan heuristic (vehicle-stop without floor vs indoor floored signpost)
    if (opts.fromQrScan) {
      const spot = String(st1.spot || "").trim();
      const hasFloor = Boolean(st1.floor);
      if (spot && VEHICLE_STOP_RE.test(spot) && !hasFloor) {
        return { originMode: "gps", reason: "vehicle-stop", stampStep1Visited: false, isMovableParcel: true, distanceToStep1M: distM !== null ? Math.round(distM) : null };
      }
      return { originMode: "step1", reason: "indoor-signpost", stampStep1Visited: true, isMovableParcel: false, distanceToStep1M: distM !== null ? Math.round(distM) : null };
    }
    return { originMode: route.originMode === "step1" ? "step1" : "gps", reason: "shared-link", stampStep1Visited: false, isMovableParcel: false, distanceToStep1M: distM !== null ? Math.round(distM) : null };
  }

  // Offline Courier Multi-Drop Order Optimizer (Greedy Nearest-Neighbor + Same-Floor Grouping)
  function optimizeMultiDropOrder(startInput, dropInputs, options) {
    const opts = options || {};
    const list = Array.isArray(dropInputs) ? dropInputs : [];
    if (list.length < 2) return { ok: false, error: "Need at least 2 drops to optimize order." };
    const resolveStop = function (x, refAnc) {
      if (!x) return null;
      const code = typeof x === "string" ? x : (x.code || x.urlCode || "");
      if (!code) return null;
      const v = validate(code, refAnc);
      if (!v || !v.valid) return null;
      const d = decode(code, refAnc);
      return { raw: x, dec: d, code: d.code, lat: d.lat, lon: d.lon, floorInfo: parseVerticalInfo(d.floor || "") };
    };
    const startObj = startInput ? resolveStop(startInput, opts.refAnchorId) : null;
    const refAnc = startObj ? startObj.dec.anchor.id : opts.refAnchorId;
    const seen = Object.create(null);
    const items = [];
    for (let i = 0; i < list.length; i++) {
      const r = resolveStop(list[i], refAnc);
      if (!r || seen[r.code]) continue;
      seen[r.code] = true;
      items.push(r);
    }
    if (items.length < 2) return { ok: false, error: "Need at least 2 valid distinct drops to optimize." };
    const floorVal = function (it) {
      return (it && it.floorInfo && it.floorInfo.kind === "floor") ? it.floorInfo.signedValue : 0;
    };
    const pathMeters = function (origin, arr) {
      let sum = 0, prev = origin || arr[0];
      for (let i = (origin ? 0 : 1); i < arr.length; i++) {
        sum += haversineMeters(prev.lat, prev.lon, arr[i].lat, arr[i].lon);
        prev = arr[i];
      }
      return sum;
    };
    const beforeMeters = pathMeters(startObj, items);
    const remaining = items.slice();
    const ordered = [];
    let cur = startObj || remaining.shift();
    if (!startObj) ordered.push(cur);
    let floorChanges = 0;
    const floorPenaltyBase = isFinite(opts.floorPenaltyM) ? opts.floorPenaltyM : 18;
    const floorPenaltyPer = isFinite(opts.floorPenaltyPerLevelM) ? opts.floorPenaltyPerLevelM : 14;
    while (remaining.length > 0) {
      let bestIdx = 0, bestCost = Infinity;
      const curFl = floorVal(cur);
      const curHasFl = Boolean(cur.dec.floor);
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const horiz = haversineMeters(cur.lat, cur.lon, cand.lat, cand.lon);
        const fDiff = Math.abs(floorVal(cand) - curFl);
        const flChanged = (curHasFl || Boolean(cand.dec.floor)) && (cur.dec.floor || "U0") !== (cand.dec.floor || "U0");
        const vPen = flChanged ? (floorPenaltyBase + fDiff * floorPenaltyPer) : 0;
        const cost = horiz + vPen;
        if (cost < bestCost) { bestCost = cost; bestIdx = i; }
      }
      const pick = remaining.splice(bestIdx, 1)[0];
      if ((cur.dec.floor || "") !== (pick.dec.floor || "")) floorChanges++;
      ordered.push(pick);
      cur = pick;
    }
    const totalMeters = pathMeters(startObj, ordered);
    return {
      ok: true,
      start: startObj ? startObj.dec : null,
      stops: ordered.map(function (o) { return o.raw; }),
      decodedStops: ordered.map(function (o) { return o.dec; }),
      orderedCodes: ordered.map(function (o) { return o.code; }),
      beforeMeters: Math.round(beforeMeters),
      totalMeters: Math.round(totalMeters),
      savedMeters: Math.max(0, Math.round(beforeMeters - totalMeters)),
      floorChanges: floorChanges
    };
  }

  // 3-State Accessibility Classifier (Structured Metadata First; Deny-List-First & Multilingual Label Fallback)
  // Never fakes a green verified badge on untagged/inferred spots or blocked staff/freight/dock connectors!
  const ACC_HARD_RESTRICT_RE = /(?:^|[\s\-_:\/])(NO[\s\-_]?LIFT|LIFT[\s\-_]?OUT|OUT[\s\-_]?OF[\s\-_]?SERVICE|STAFF[\s\-_]?ONLY|STAFF[\s\-_]?LIFT|SERVICE[\s\-_]?LIFT|FREIGHT[\s\-_]?LIFT|GOODS[\s\-_]?LIFT|CARGO[\s\-_]?LIFT|LOADING[\s\-_]?DOCK|LOADING[\s\-_]?BAY|PLANT[\s\-_]?ROOM|BIOHAZARD|RADIATION|ISOLATION|AUTHORIZED[\s\-_]?ONLY)(?:$|[\s\-_:\/])/i;
  const ACC_CONNECTOR_RESTRICT_RE = /(?:^|[\s\-_:\/])(UNAVAILABLE|BROKEN|CLOSED|STAFF|FREIGHT|GOODS|DOCK|CARGO|LOADING)(?:$|[\s\-_:\/])/i;
  const ACC_RETAIL_SAFE_CATS = { shop: 1, dining: 1, cafe: 1, restaurant: 1, cinema: 1, pharmacy: 1, bank: 1, services: 1, entertainment: 1, anchor: 1, supermarket: 1, department_store: 1, kiosk: 1, health: 1, office: 1, hotel: 1, bar: 1, bakery: 1 };
  const ACC_RETAIL_GOODS_RE = /\b(?:sporting|home|baked|dry|leather|canned|general|luxury|fashion|household|electrical|white|soft|vintage|handmade)\s+goods\b/i;
  const EMERGENCY_EXIT_RE = /(?:^|[\s\-_:\/])(FIRE[\s\-_]?EXIT|EMERGENCY[\s\-_]?EXIT|ALARMED[\s\-_]?EXIT|EMERGENCY[\s\-_]?DOOR|FIRE[\s\-_]?DOOR)(?:$|[\s\-_:\/])/i;
  const RESTRICTED_TIER_RE = /^(?:staff|courier|restricted|private|internal|security|admin|clinical|hazard|partner|delivery|service)$/i;
  function isEmergencyExitItem(obj) {
    if (!obj || typeof obj !== "object") return false;
    const cat = String(obj.category || obj.kind || obj.type || "").toLowerCase();
    if (cat === "fire_exit" || cat === "emergency_exit") return true;
    if (obj.emergencyOnly === true || obj.alarmed === true) return true;
    const txt = String((obj.label || "") + " " + (obj.spot || "") + " " + (obj.note || "")).trim();
    return Boolean(txt && EMERGENCY_EXIT_RE.test(txt));
  }
  const ACC_STEP_RE = /(?:^|[\s\-_:\/])(STAIRS?|STAIRWELLS?|STAIRWAYS?|STAIRCASES?|STEPS|ESCALATORS?|LADDER|TURNSTILE)(?:$|[\s\-_:\/])/i;
  const ACC_LIFT_ALLOW_RE = /(?:^|[\s\-_:\/])(LIFT|ELEV|ELEVATOR|ASCENSEUR|AUFZUG|ASCENSOR|ASCENSORE)(?:$|[\s\-_:\/])|エレベーター|लिफ्ट/i;
  const ACC_RAMP_ALLOW_RE = /(?:^|[\s\-_:\/])(RAMP|RAMPE|RAMPA|STEP[\s\-_]?FREE|WHEELCHAIR|PMR|ACCESSIBLE)(?:$|[\s\-_:\/])/i;

  function classifyAccessibility(item, options) {
    const opts = options || {};
    const maxSlope = (isFinite(opts.maxSlopePct) && opts.maxSlopePct > 0) ? opts.maxSlopePct : 8.3;
    const minWidth = (isFinite(opts.minWidthCm) && opts.minWidthCm > 0) ? opts.minWidthCm : 0;
    const obj = (item && typeof item === "object") ? item : { label: String(item || "") };
    const acc = (obj.accessibility && typeof obj.accessibility === "object") ? obj.accessibility : null;
    const cat = String(obj.category || obj.type || obj.kind || "").toLowerCase();
    const accKind = String((acc && acc.kind) || "").toLowerCase();
    const isOfficial = obj.status !== undefined
      ? (String(obj.status).toLowerCase() === "official")
      : (opts.isOfficial !== false);
    const text = String((obj.label || "") + " " + (obj.spot || "") + " " + (obj.note || "")).trim();
    const isGraphEdge = Boolean(opts.isGraphEdge);
    const isExplicitLift = cat === "lift" || accKind === "passenger_lift" || accKind === "platform_lift" || (text && ACC_LIFT_ALLOW_RE.test(text));

    // 1. Hard Blocked Rules (ALWAYS win — escalators & stairs are NEVER step-free, even if a noisy pack sets stepFree: true!)
    if (obj.blocked === true) {
      return { state: "blocked", reason: "blocked", kind: cat || "blocked", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Blocked" };
    }
    if (acc && (acc.status === "out_of_service" || acc.status === "restricted")) {
      return { state: "blocked", reason: acc.status, kind: acc.kind || cat || "lift", penalty: Infinity, trustPenalty: Infinity, badge: acc.status === "out_of_service" ? "🚫 Out of Service" : "🚫 Restricted" };
    }
    if (acc && acc.publicAccess === false) {
      return { state: "blocked", reason: "staff-only", kind: acc.kind || cat || "restricted", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Staff / Freight Only" };
    }
    if (cat === "escalator" || accKind === "escalator" || (text && /\bescalators?\b/i.test(text) && !isExplicitLift)) {
      return { state: "blocked", reason: "escalator", kind: "escalator", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Escalator (Not Step-Free)" };
    }
    if (cat === "stairs" || accKind === "stairs" || cat === "steps" || accKind === "steps" || cat === "dock") {
      return { state: "blocked", reason: cat === "dock" ? "dock" : "stairs", kind: cat === "dock" ? "dock" : (cat === "steps" || accKind === "steps" ? "steps" : "stairs"), penalty: Infinity, trustPenalty: Infinity, badge: cat === "dock" ? "🚫 Loading Dock" : "🚫 Stairs / Steps (Not Step-Free)" };
    }
    if ((acc && acc.stepFree === false) || obj.stepFree === false) {
      return { state: "blocked", reason: "not-step-free", kind: (acc && acc.kind) || cat || "steps", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Steps / Not Step-Free" };
    }
    if (acc && isFinite(acc.maxSlopePct) && acc.maxSlopePct > maxSlope) {
      return { state: "blocked", reason: "steep-slope", kind: acc.kind || "ramp", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Steep Ramp (>" + maxSlope + "%)" };
    }
    if (minWidth > 0 && acc && isFinite(acc.minWidthCm) && acc.minWidthCm < minWidth) {
      return { state: "blocked", reason: "too-narrow", kind: acc.kind || cat, penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Too Narrow (<" + minWidth + "cm)" };
    }
    if (text && ACC_HARD_RESTRICT_RE.test(text)) {
      return { state: "blocked", reason: "label-blocked", kind: "blocked", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Not Public Step-Free" };
    }
    const isRetailDestCat = Boolean(ACC_RETAIL_SAFE_CATS[cat]);
    if (text && !isRetailDestCat && ACC_CONNECTOR_RESTRICT_RE.test(text) && !ACC_RETAIL_GOODS_RE.test(text)) {
      return { state: "blocked", reason: "label-blocked", kind: "blocked", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Not Public Step-Free" };
    }
    const isTypedLift = cat === "lift" || accKind === "passenger_lift" || accKind === "platform_lift";
    if (text && ACC_STEP_RE.test(text) && !isTypedLift && !(acc && acc.stepFree === true && acc.publicAccess === true && acc.status !== "out_of_service" && isExplicitLift)) {
      return { state: "blocked", reason: "label-blocked", kind: "blocked", penalty: Infinity, trustPenalty: Infinity, badge: "🚫 Not Public Step-Free" };
    }

    // Helper for equivalent-meter accessibility penalties
    const calcKindPen = function (kindName) {
      const k = String(kindName || "").toLowerCase();
      if (k === "ramp") return 8;
      if (k === "platform_lift") return 45;
      if (k === "passenger_lift" || k === "lift") return 18;
      return 0;
    };
    const slopePen = (acc && isFinite(acc.maxSlopePct) && acc.maxSlopePct > 5.0) ? 10 : 0;
    const doorPen = (acc && acc.autoDoor === false) ? 12 : 0;

    // 2. Explicit Structured Verified Step-Free (never award on fabricated bridges or inferred lift shafts!)
    const isSynthesizedUnverified = Boolean(obj.unverifiedBridge === true || obj.inferredShaft === true || (acc && acc.stepFree === "unknown"));
    if (acc && acc.stepFree === true && !isSynthesizedUnverified) {
      const kind = acc.kind || (cat === "ramp" ? "ramp" : (cat === "lift" ? "passenger_lift" : "level_door"));
      const basePen = calcKindPen(kind) + slopePen + doorPen;
      if (isOfficial) {
        return {
          state: "verified_step_free", reason: "verified", kind: kind,
          autoDoor: acc.autoDoor !== false, maxSlopePct: acc.maxSlopePct || 0,
          penalty: basePen, trustPenalty: 0, badge: "✓ Verified Step-Free"
        };
      }
      return {
        state: "inferred_step_free", reason: "community-unverified", kind: kind,
        autoDoor: acc.autoDoor !== false, maxSlopePct: acc.maxSlopePct || 0,
        penalty: basePen + 60, trustPenalty: 60, badge: "⚠ Unverified Community Step-Free"
      };
    }

    // Official Venue Graph edges (corridor / ramp / lift) when accessibility.stepFree is not "unknown" and not fabricated/inferred
    if (isGraphEdge && isOfficial && !isSynthesizedUnverified) {
      if (cat === "ramp" || cat === "lift" || cat === "corridor") {
        const kind = (acc && acc.kind) || (cat === "ramp" ? "ramp" : (cat === "lift" ? "passenger_lift" : "corridor"));
        const basePen = calcKindPen(kind) + slopePen + doorPen;
        return {
          state: "verified_step_free", reason: "official-graph", kind: kind,
          autoDoor: !(acc && acc.autoDoor === false), maxSlopePct: (acc && acc.maxSlopePct) || 0,
          penalty: basePen, trustPenalty: 0, badge: "✓ Verified Step-Free"
        };
      }
    }

    // 3. Multilingual Label Allow-List Fallback -> Inferred Only (NEVER faked as Verified!)
    const isLiftHint = cat === "lift" || (text && ACC_LIFT_ALLOW_RE.test(text));
    const isRampHint = cat === "ramp" || (text && ACC_RAMP_ALLOW_RE.test(text));
    if (isLiftHint || isRampHint) {
      const kind = isRampHint && !isLiftHint ? "ramp" : "passenger_lift";
      const trustP = isOfficial ? 40 : 60;
      return {
        state: "inferred_step_free", reason: "label-inferred", kind: kind,
        autoDoor: true, maxSlopePct: 0,
        penalty: calcKindPen(kind) + slopePen + doorPen + trustP,
        trustPenalty: trustP, badge: "⚠ Inferred (Unconfirmed)"
      };
    }

    // 4. Unknown (Unconfirmed)
    const unkTrust = isOfficial ? 45 : 65;
    return {
      state: "unknown", reason: "unconfirmed", kind: cat || "other",
      autoDoor: true, maxSlopePct: 0,
      penalty: doorPen + unkTrust, trustPenalty: unkTrust,
      badge: "⚠ Step-Free Unconfirmed"
    };
  }

  // Centralized, scale-independent routing parameters (exported as IndoorStep.ROUTING_CONFIG)
  // Physical walking-effort equivalents + dimensionless ratios so behavior scales smoothly from 40 m boutiques to 1.5 km airports.
  const ROUTING_CONFIG = Object.freeze({
    outdoorDetourEquivM: 220,
    vertBoardLiftM: 28,
    vertBoardStairsM: 22,
    vertBoardEscalatorM: 18,
    vertBoardGenericM: 26,
    vertModeSwitchM: 55,
    perFloorLiftM: 4,
    perFloorStairsM: 14,
    perFloorEscalatorM: 7,
    wrongDirVertM: 260,
    turnCostMinDeg: 28,
    turnCostAt90DegM: 1.6,
    altMinWalkM: 45,
    altEdgePenaltyMult: 1.85,
    altEdgePenaltyEscMult: 3.0,
    altMinDivergenceRatio: 0.12,
    altMinDivergenceFloorM: 14,
    altMinDivergenceCeilM: 35,
    altMaxSharedRatio: 0.65,
    altMaxDetourRatio: 1.40,
    altMaxDetourAbsM: 140,
    altMaxVertDetourRatio: 1.75,
    altMaxVertDetourAbsM: 220,
    doorwayHealTriggerM: 16,
    doorwayCoLocatedM: 2.5,
    doorwayPerimeterMaxM: 14,
    osrmMaxBridgeRatio: 0.85,
    osrmMinWalkToBridgeRatio: 0.55,
    osrmSidewaysScopeM: 120
  });

  // Offline 3D Venue Maze Solver (Lexicographic-Tuple State-Aware Dijkstra over an optional 3-15 KB IndoorStep Venue Graph JSON)
  // Supports walls/corridors, lifts, stairs, escalators, ramps, blocked-lift rerouting, turn effort & Weighted Step-Free Accessibility!
  function solveVenueMaze(graph, fromCode, toCode, options) {
    const opts = options || {};
    if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
      return { ok: false, error: "Invalid IndoorStep Venue Graph (requires nodes[] and edges[])." };
    }
    const stepFree = Boolean(opts.stepFree);
    const emergencyMode = String(opts.emergencyMode || "none").toLowerCase();
    const disableAllLifts = Boolean(opts.disableAllLifts || emergencyMode === "fire_evacuation");
    const skipLifts = Boolean(disableAllLifts || opts.avoidLiftsPreference);
    const graphOfficial = String(graph.status || "official").toLowerCase() === "official";
    const explicitAllowedTiers = Array.isArray(opts.allowedTiers)
      ? opts.allowedTiers.map(function (t) { return String(t || "").toLowerCase(); })
      : null;
    const stripFloorParen = function (val) {
      return String(val || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
    };
    const normConnectorBaseName = function (val) {
      const s = String(val || "")
        .replace(/\s*\([^)]*\)\s*/g, " ")
        .replace(/\b(?:floor|fl\.?|level|lvl\.?)\s*[a-z0-9.\-]+\b/gi, " ")
        .replace(/\b(?:ground|basement|mezzanine|upper|lower)\b/gi, " ")
        .replace(/\b(?:u\d+(?:\.\d+)?|d\d+(?:\.\d+)?|b\d+|l\d+)\b/gi, " ")
        .replace(/[^a-z0-9]+/gi, " ")
        .trim()
        .toLowerCase();
      if (!s || /^(?:(?:passenger|public|main)\s+)?(?:lifts?|elevators?|escalators?|stairs?|staircases?|stairwells?|stairways?|ramps?)$/.test(s)) return "";
      return s;
    };
    const ignoreStaticBlocks = Boolean(opts.ignoreStaticBlocks);
    let hasStaticBlock = false;
    const blockedExactSet = Object.create(null);
    const blockedNamedSet = Object.create(null);
    const addBlockedKey = function (val) {
      const s = String(val || "").trim();
      if (!s) return;
      blockedExactSet[s] = true;
      blockedExactSet[s.toLowerCase()] = true;
      const base = stripFloorParen(s);
      const baseClean = normConnectorBaseName(s);
      if (base && base.length >= 3 && baseClean) {
        blockedNamedSet[base.toLowerCase()] = true;
        blockedNamedSet[baseClean] = true;
      }
    };
    if (Array.isArray(opts.avoidNodes)) opts.avoidNodes.forEach(addBlockedKey);
    if (Array.isArray(opts.avoidCodes)) opts.avoidCodes.forEach(addBlockedKey);
    const isInBlockedSet = function (nd) {
      if (!nd) return false;
      const exactKs = [nd.id, nd.code, nd.origCode];
      for (let ki = 0; ki < exactKs.length; ki++) {
        const v = exactKs[ki];
        if (!v) continue;
        const s = String(v).trim();
        if (blockedExactSet[s] || blockedExactSet[s.toLowerCase()]) return true;
      }
      const labelKs = [nd.label, nd.dec && nd.dec.spot];
      for (let ki = 0; ki < labelKs.length; ki++) {
        const v = labelKs[ki];
        if (!v) continue;
        const s = String(v).trim();
        const baseClean = normConnectorBaseName(s);
        if (baseClean && (blockedExactSet[s] || blockedExactSet[s.toLowerCase()] || blockedNamedSet[stripFloorParen(s).toLowerCase()] || blockedNamedSet[baseClean])) {
          return true;
        }
      }
      return false;
    };
    const isHardBlockedItem = function (obj) {
      if (!obj || ignoreStaticBlocks) return false;
      if (obj.blocked === true || obj.publicAccess === false) { hasStaticBlock = true; return true; }
      const stTop = String(obj.status || "").toLowerCase();
      if (stTop === "out_of_service" || stTop === "closed" || stTop === "restricted" || stTop === "unavailable" || stTop === "broken") { hasStaticBlock = true; return true; }
      const a = obj.accessibility;
      if (a && typeof a === "object") {
        const st = String(a.status || "").toLowerCase();
        if (st === "out_of_service" || st === "closed" || st === "restricted" || st === "unavailable" || st === "broken") { hasStaticBlock = true; return true; }
        if (a.publicAccess === false) { hasStaticBlock = true; return true; }
      }
      return false;
    };
    // The closure probe asks "is there a route once the closures end?", so a closure must not count as a step-free barrier there
    const withoutStaticBlock = function (obj) {
      const acc = (obj.accessibility && typeof obj.accessibility === "object") ? Object.assign({}, obj.accessibility) : obj.accessibility;
      if (acc && typeof acc === "object") { delete acc.status; delete acc.publicAccess; }
      return Object.assign({}, obj, { blocked: false, accessibility: acc });
    };
    const isLiftLikeNode = function (nd) {
      if (!nd) return false;
      const k = String(nd.kind || nd.category || "").toLowerCase();
      const ak = String((nd.accessibility && nd.accessibility.kind) || "").toLowerCase();
      return k === "lift" || k === "elevator" || ak === "passenger_lift" || ak === "platform_lift" || ak === "lift";
    };
    const blockedEdgeSet = Object.create(null);
    if (Array.isArray(opts.avoidEdges)) opts.avoidEdges.forEach(function (k) {
      const s = String(k || "").trim();
      if (!s) return;
      blockedEdgeSet[s] = true;
      blockedEdgeSet[s.toLowerCase()] = true;
    });
    const isEdgeBlocked = function (e) {
      if (!e) return true;
      if (!ignoreStaticBlocks && (e.blocked || isHardBlockedItem(e))) { hasStaticBlock = true; return true; }
      if (e.id && (blockedEdgeSet[e.id] || blockedEdgeSet[String(e.id).toLowerCase()])) return true;
      const fwd = String(e.from || "") + "->" + String(e.to || "");
      const rev = String(e.to || "") + "->" + String(e.from || "");
      if (blockedEdgeSet[fwd] || blockedEdgeSet[fwd.toLowerCase()] || blockedEdgeSet[rev] || blockedEdgeSet[rev.toLowerCase()]) return true;
      if (e.label) {
        const el = String(e.label).trim().toLowerCase();
        if (el && blockedEdgeSet[el]) return true;
      }
      return false;
    };

    const rcRoot = (opts._routeCache && typeof opts._routeCache === "object") ? opts._routeCache : null;
    let gCache = null;
    if (rcRoot) {
      if (!rcRoot.graphs) rcRoot.graphs = new Map();
      let perG = rcRoot.graphs.get(graph);
      const cacheKey = (ignoreStaticBlocks ? "1" : "0") + "|" + (graphOfficial ? "1" : "0");
      if (!perG) { perG = Object.create(null); rcRoot.graphs.set(graph, perG); }
      if (perG[cacheKey] && perG[cacheKey].nodeCount === graph.nodes.length && perG[cacheKey].edgeCount === graph.edges.length) {
        gCache = perG[cacheKey];
      } else {
        gCache = { nodeCount: graph.nodes.length, edgeCount: graph.edges.length, nodeMap: null, decodedNodes: null, shaftAdj: null, floorsRef: null, geomByFl: null, entRetailWalls: null, edgeWallHits: null };
        perG[cacheKey] = gCache;
      }
    }

    let nodeMap;
    let decodedNodes;
    if (gCache && gCache.nodeMap && gCache.decodedNodes) {
      nodeMap = gCache.nodeMap;
      decodedNodes = gCache.decodedNodes;
    } else {
      nodeMap = Object.create(null);
      decodedNodes = [];
      for (let i = 0; i < graph.nodes.length; i++) {
        const n = graph.nodes[i];
        if (!n || !n.id) return { ok: false, error: "Invalid venue graph node at index " + i + "." };
        let nodeCode = n.code;
        if (!nodeCode && isFinite(Number(n.lat)) && isFinite(Number(n.lon))) {
          try { nodeCode = encode(Number(n.lat), Number(n.lon), { floor: n.floor || "U0" }).code; } catch (_) {}
        }
        if (!nodeCode) return { ok: false, error: "Invalid venue graph node at index " + i + "." };
        let dec;
        try { dec = decode(nodeCode); } catch (err) {
          return { ok: false, error: "Invalid IndoorStep on venue node '" + n.id + "': " + err.message };
        }
        const nAcc = classifyAccessibility(ignoreStaticBlocks ? withoutStaticBlock(n) : n, { isOfficial: graphOfficial });
        const nFl = dec.floor || n.floor || "U0";
        const nVi = parseVerticalInfo(nFl);
        let nFlN = 0;
        if (nVi && nVi.kind === "floor") nFlN = nVi.signedValue;
        else { const fm = String(nFl).toUpperCase().match(/^([UD])(\d+(?:\.\d+)?)$/); if (fm) nFlN = (fm[1] === "D" ? -1 : 1) * parseFloat(fm[2]); }
        const entry = Object.assign({}, n, { code: nodeCode, dec: dec, lat: dec.lat, lon: dec.lon, floor: nFl, _acc: nAcc, _flN: nFlN });
        nodeMap[n.id] = entry;
        decodedNodes.push(entry);
      }
      if (gCache) { gCache.nodeMap = nodeMap; gCache.decodedNodes = decodedNodes; }
    }

    // Full vertical shaft outage propagation: blocking ANY lift/escalator/stairs landing node
    // propagates across the entire connected vertical shaft AND any co-located (<= 6 m XY) same-kind shaft duplicate (vl_* vs n_*)!
    const normShaftKind = function (nd) {
      if (!nd) return "";
      if (isLiftLikeNode(nd)) return "lift";
      const k = String(nd.kind || nd.category || "").toLowerCase();
      if (k === "escalator" || k === "stairs") return k;
      return "";
    };
    let shaftAdj;
    if (gCache && gCache.shaftAdj) {
      shaftAdj = gCache.shaftAdj;
    } else {
      shaftAdj = Object.create(null);
      for (let i = 0; i < graph.edges.length; i++) {
        const e = graph.edges[i];
        const a = nodeMap[e.from], b = nodeMap[e.to];
        if (!a || !b || a.floor === b.floor) continue;
        const et = String(e.type || e.kind || (e.accessibility && e.accessibility.kind) || "").toLowerCase();
        if (et !== "lift" && et !== "elevator" && et !== "passenger_lift" && et !== "platform_lift" && et !== "escalator" && et !== "stairs") continue;
        if (!shaftAdj[a.id]) shaftAdj[a.id] = [];
        if (!shaftAdj[b.id]) shaftAdj[b.id] = [];
        shaftAdj[a.id].push(b.id);
        shaftAdj[b.id].push(a.id);
      }
      if (gCache) gCache.shaftAdj = shaftAdj;
    }
    const shaftBlockedIds = Object.create(null);
    const seedQueue = [];
    for (let i = 0; i < decodedNodes.length; i++) {
      const nd = decodedNodes[i];
      const sk = normShaftKind(nd);
      if (!sk) continue;
      if (isInBlockedSet(nd) || isHardBlockedItem(nd) || (skipLifts && sk === "lift")) {
        if (!shaftBlockedIds[nd.id]) {
          shaftBlockedIds[nd.id] = true;
          seedQueue.push(nd);
        }
      }
    }
    while (seedQueue.length) {
      const cur = seedQueue.shift();
      const curK = normShaftKind(cur);
      const nbrs = shaftAdj[cur.id] || [];
      for (let ni = 0; ni < nbrs.length; ni++) {
        const nid = nbrs[ni];
        if (!shaftBlockedIds[nid] && nodeMap[nid]) {
          shaftBlockedIds[nid] = true;
          addBlockedKey(nid);
          seedQueue.push(nodeMap[nid]);
        }
      }
      // Also catch co-located duplicate shaft nodes (e.g. vl_U1_0 & n_U1_lift within <= 6 m horizontally),
      // WITHOUT closing distinct adjacent lifts/escalators in a bank (e.g. Lift A vs Lift B sitting 3 m apart!).
      const curBaseName = normConnectorBaseName(cur.label);
      const curIsDup = Boolean(cur.synthetic || /^vl_/i.test(String(cur.id || "")));
      for (let j = 0; j < decodedNodes.length; j++) {
        const o = decodedNodes[j];
        if (shaftBlockedIds[o.id]) continue;
        if (!curK || normShaftKind(o) !== curK) continue;
        const oBaseName = normConnectorBaseName(o.label);
        if (curBaseName && oBaseName && curBaseName !== oBaseName) continue;
        const oIsDup = Boolean(o.synthetic || /^vl_/i.test(String(o.id || "")));
        const sameExplicitName = Boolean(curBaseName && oBaseName && curBaseName === oBaseName);
        if (!sameExplicitName && !curIsDup && !oIsDup) continue;
        const maxDupM = sameExplicitName ? 6 : 3.5;
        if (haversineMeters(cur.lat, cur.lon, o.lat, o.lon) <= maxDupM) {
          shaftBlockedIds[o.id] = true;
          addBlockedKey(o.id);
          seedQueue.push(o);
        }
      }
    }

    const ptInPolyRing = function (lon, lat, ring) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
      }
      return inside;
    };

    function snapToNode(codeOrId) {
      if (nodeMap[codeOrId]) return { node: nodeMap[codeOrId], snapMeters: 0, dec: nodeMap[codeOrId].dec };
      if (typeof codeOrId === "string") {
        const exact = decodedNodes.find(function (nd) { return nd.code === codeOrId || nd.origCode === codeOrId; });
        if (exact) return { node: exact, snapMeters: 0, dec: exact.dec };
      }
      let dec;
      try { dec = typeof codeOrId === "string" ? decode(codeOrId) : codeOrId; } catch (err) { return null; }
      if (!dec || !isFinite(dec.lat) || !isFinite(dec.lon)) return null;
      const canon = dec.canonicalCode || dec.code;
      if (canon) {
        const exactC = decodedNodes.find(function (nd) { return nd.code === canon || nd.origCode === canon; });
        if (exactC) return { node: exactC, snapMeters: 0, dec: exactC.dec || dec };
      }
      const fl = dec.floor || "U0";
      const isSnapBlocked = function (nd) {
        if (isInBlockedSet(nd) || isHardBlockedItem(nd) || shaftBlockedIds[nd.id]) return true;
        if (skipLifts && isLiftLikeNode(nd)) return true;
        if (isEmergencyExitItem(nd)) return true;
        const nt = String(nd.accessTier || "public").toLowerCase();
        if (RESTRICTED_TIER_RE.test(nt) && !(explicitAllowedTiers && explicitAllowedTiers.indexOf(nt) >= 0)) return true;
        if (stepFree && nd._acc && nd._acc.state === "blocked") {
          const r = nd._acc.reason;
          const isStairLanding = nd.kind === "stairs" || nd.kind === "escalator";
          if (nd.kind === "steps") return true;
          if (!(r === "stairs" || r === "escalator" || (isStairLanding && (r === "not-step-free" || r === "label-blocked")))) return true;
        }
        return false;
      };
      // If the tapped coordinate lies strictly inside a mapped room/building polygon on this floor (e.g. tapping
      // the south half of Pathology), snap directly to that room's own graph node instead of jumping across an
      // exterior wall onto a nearby back-wall road (like Burma Road)!
      if (Array.isArray(opts.indoorFloors) && opts.indoorFloors.length) {
        for (let fi = 0; fi < opts.indoorFloors.length; fi++) {
          const fo = opts.indoorFloors[fi];
          if (!fo || String(fo.floor || "U0").trim().toUpperCase() !== fl) continue;
          let hitNd = null, hitD = Infinity;
          for (const rm of (fo.rooms || [])) {
            if (!rm || !rm.code || !Array.isArray(rm.polygon) || rm.polygon.length < 4) continue;
            if (/^(?:shell|corridor|walkway|hallway|concourse|parking)$/i.test(String(rm.category || ""))) continue;
            if (!ptInPolyRing(dec.lon, dec.lat, rm.polygon)) continue;
            const rcU = String(rm.code).trim().toUpperCase();
            const mNd = decodedNodes.find(nd => nd && nd.floor === fl && !isSnapBlocked(nd) && (String(nd.code || "").toUpperCase() === rcU || String(nd.origCode || "").toUpperCase() === rcU));
            if (mNd) {
              const dNd = haversineMeters(dec.lat, dec.lon, mNd.lat, mNd.lon);
              if (dNd < hitD) { hitD = dNd; hitNd = mNd; }
            }
          }
          if (hitNd) return { node: hitNd, snapMeters: hitD, dec: dec, wrongFloor: false, requestedFloor: fl };
        }
      }
      // Prefer unblocked public corridor/portal nodes over private shops when snapping non-exact coordinates > 4.5 m away
      // so a map tap or GPS fix in a corridor never snaps across a partition wall into a neighboring shop!
      const PUBLIC_SNAP_KINDS = { corridor: 1, concourse: 1, walkway: 1, hallway: 1, atrium: 1, lobby: 1, foyer: 1, entrance: 1, exit: 1, gate: 1, lift: 1, elevator: 1, ramp: 1, skybridge: 1, bridge: 1 };
      let best = null, bestD = Infinity, bestSc = Infinity;
      let fallback = null, fallbackD = Infinity;
      for (let i = 0; i < decodedNodes.length; i++) {
        const nd = decodedNodes[i];
        if (nd.floor !== fl) continue;
        const d = haversineMeters(dec.lat, dec.lon, nd.lat, nd.lon);
        const snapKindPen = (d > 4.5 && !PUBLIC_SNAP_KINDS[String(nd.kind || "room").toLowerCase()]) ? 8 : 0;
        const sc = d + snapKindPen;
        if (!isSnapBlocked(nd)) {
          if (sc < bestSc) { bestSc = sc; bestD = d; best = nd; }
        } else if (d < fallbackD) {
          fallbackD = d; fallback = nd;
        }
      }
      if (best) return { node: best, snapMeters: bestD, dec: dec, wrongFloor: false, requestedFloor: fl };
      if (fallback) return { node: fallback, snapMeters: fallbackD, dec: dec, wrongFloor: false, requestedFloor: fl };
      for (let i = 0; i < decodedNodes.length; i++) {
        const nd = decodedNodes[i];
        const d = haversineMeters(dec.lat, dec.lon, nd.lat, nd.lon);
        if (!isSnapBlocked(nd)) {
          if (d < bestD) { bestD = d; best = nd; }
        } else if (d < fallbackD) {
          fallbackD = d; fallback = nd;
        }
      }
      const picked = best || fallback;
      const pickedD = best ? bestD : fallbackD;
      return picked ? { node: picked, snapMeters: pickedD, dec: dec, wrongFloor: Boolean(picked.floor !== fl), requestedFloor: fl } : null;
    }

    const startSnap = snapToNode(fromCode);
    const endSnap = snapToNode(toCode);
    if (!startSnap || !endSnap) return { ok: false, error: "Could not snap start/end to venue graph." };
    const startTierLow = String((startSnap.node && startSnap.node.accessTier) || "public").toLowerCase();
    const endTierLow = String((endSnap.node && endSnap.node.accessTier) || "public").toLowerCase();
    const isTierPermitted = function (tierStr) {
      const t = String(tierStr || "public").toLowerCase();
      if (!RESTRICTED_TIER_RE.test(t)) return true;
      if (explicitAllowedTiers) return explicitAllowedTiers.indexOf(t) >= 0;
      return t === startTierLow || t === endTierLow;
    };
    const targetIsEmergencyExit = isEmergencyExitItem(endSnap.node);
    const isNodeBlocked = function (nd) {
      if (!nd) return true;
      const isEnd = (nd.id === startSnap.node.id || nd.id === endSnap.node.id);
      if (skipLifts && isLiftLikeNode(nd)) {
        if (!isEnd || !opts.allowClosedEndpoint) return true;
      }
      if (isInBlockedSet(nd) || shaftBlockedIds[nd.id]) {
        if (!isEnd || !opts.allowClosedEndpoint) return true;
      }
      if (isHardBlockedItem(nd)) {
        if (!isEnd || !opts.allowClosedEndpoint) return true;
      }
      // During Security Lockdown, block all exterior building entrances/exits/gates so visitors are never directed outside!
      if (emergencyMode === "lockdown") {
        const lk = String(nd.kind || nd.category || "").toLowerCase();
        if (lk === "entrance" || lk === "exit" || lk === "gate" || lk === "fire_exit" || lk === "emergency_exit") {
          return true;
        }
      }
      // Never route everyday visitors THROUGH alarmed Fire / Emergency Exits (only allow reaching one as explicit destination!)
      if (!isEnd && isEmergencyExitItem(nd)) return true;
      // Enforce access-tier isolation (never route public visitors through staff/courier/loading dock/restricted zones!)
      if (!isEnd && !isTierPermitted(nd.accessTier)) return true;
      if (isEnd) return false;
      if (stepFree && nd._acc && nd._acc.state === "blocked") {
        // Outdoor/pedestrian steps nodes are strictly blocked in step-free mode; only indoor stairwell/escalator landings along a flat corridor may be passed horizontally
        if (nd.kind === "steps") return true;
        const r = nd._acc.reason;
        const isStairLanding = nd.kind === "stairs" || nd.kind === "escalator";
        if (r === "stairs" || r === "escalator" || (isStairLanding && (r === "not-step-free" || r === "label-blocked"))) {
          return false;
        }
        return true;
      }
      return false;
    };

    // Pre-scan cross-floor vertical shafts (lifts / escalators / stairs) to detect & reject physically impossible
    // diagonal teleport branches (e.g. a ground lift 23 m away branching onto another lift's already-aligned 0 m shaft!).
    const vertMinByNodeFp = Object.create(null);
    const vertMinByFp = Object.create(null);
    const classifyVertType = function (e) {
      const rawEtype = String(e.type || "").toLowerCase();
      const ekind = String(e.kind || (e.accessibility && e.accessibility.kind) || "").toLowerCase();
      const etype = rawEtype || (ekind === "passenger_lift" || ekind === "platform_lift" || ekind === "lift" ? "lift" : (ekind === "escalator" || ekind === "stairs" || ekind === "ramp" ? ekind : "corridor"));
      if (etype === "lift" || etype === "elevator" || ekind === "passenger_lift" || ekind === "platform_lift" || ekind === "lift") return "lift";
      if (etype === "escalator" || etype === "stairs" || ekind === "escalator" || ekind === "stairs") return "step";
      return "";
    };
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      if (isEdgeBlocked(e)) continue;
      const a = nodeMap[e.from], b = nodeMap[e.to];
      if (!a || !b || a.floor === b.floor || isNodeBlocked(a) || isNodeBlocked(b)) continue;
      const vCat = classifyVertType(e);
      if (!vCat) continue;
      if (stepFree) {
        const preAcc = classifyAccessibility(e, { isOfficial: graphOfficial, isGraphEdge: true });
        if (preAcc.state === "blocked" || vCat !== "lift") continue;
      }
      const hM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
      const fp = a.floor < b.floor ? (a.floor + "|" + b.floor) : (b.floor + "|" + a.floor);
      const fpKey = fp + "|" + vCat;
      const kA = a.id + "|" + fpKey;
      const kB = b.id + "|" + fpKey;
      if (!(fpKey in vertMinByFp) || hM < vertMinByFp[fpKey]) vertMinByFp[fpKey] = hM;
      if (!(kA in vertMinByNodeFp) || hM < vertMinByNodeFp[kA]) vertMinByNodeFp[kA] = hM;
      if (!(kB in vertMinByNodeFp) || hM < vertMinByNodeFp[kB]) vertMinByNodeFp[kB] = hM;
    }

    // Track which floors have mapped/synthesized public corridors so corridor-bearing floors strictly forbid private-shop pass-throughs,
    // while sparse corridor-less upper floors (e.g. 3-room same-shell floors with 0 corridors) never bounce down to Ground and back up!
    const hasCorridorByFl = Object.create(null);
    for (let i = 0; i < decodedNodes.length; i++) {
      const nk = String(decodedNodes[i].kind || "").toLowerCase();
      if (nk === "corridor" || nk === "concourse" || nk === "walkway" || nk === "hallway" || nk === "atrium" || nk === "lobby") {
        hasCorridorByFl[decodedNodes[i].floor] = true;
      }
    }

    // Build per-floor shell, corridor & room-wall geometry BEFORE adjacency so:
    //   1) single-shop interior entrance doors (e.g. OSM entrance=yes inside Radley London / Slim Chickens) are NEVER used as public pass-through tunnels,
    //   2) endpoint doorway healing & wall/corridor-safe string-pulling share exact floor geometry!
    // True when the straight segment p -> q runs through a room for 5 m or more, or for about half of its length
    const segCutsRoom = function (p, q, ring, lenM) {
      const dx = q.lon - p.lon, dy = q.lat - p.lat;
      const ts = [0, 1];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ex = ring[i][0] - ring[j][0], ey = ring[i][1] - ring[j][1];
        const den = dx * ey - dy * ex;
        if (!den) continue;
        const wx = ring[j][0] - p.lon, wy = ring[j][1] - p.lat;
        const t = (wx * ey - wy * ex) / den, u = (wx * dy - wy * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
      if (ts.length === 2) return false;
      ts.sort(function (x, y) { return x - y; });
      let inside = 0;
      for (let i = 1; i < ts.length; i++) {
        const mid = (ts[i - 1] + ts[i]) / 2;
        if (ts[i] > ts[i - 1] && ptInPolyRing(p.lon + dx * mid, p.lat + dy * mid, ring)) inside += ts[i] - ts[i - 1];
      }
      return inside * lenM >= 5 || inside >= 0.45;
    };
    const segsCross2D = function (ax, ay, bx, by, cx, cy, dx, dy) {
      const ccw = function (p1x, p1y, p2x, p2y, p3x, p3y) {
        return (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
      };
      return (ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy)) &&
             (ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy));
    };
    const crossedEdgeIdx = function (ax, ay, bx, by, poly) {
      let hit = -1, cnt = 0;
      for (let pi = 0; pi < poly.length - 1; pi++) {
        if (segsCross2D(ax, ay, bx, by, poly[pi][0], poly[pi][1], poly[pi + 1][0], poly[pi + 1][1])) {
          hit = pi; cnt++;
        }
      }
      return cnt === 1 ? hit : (cnt === 0 ? -1 : -2);
    };
    const distPtToPolyRingM = function (lon, lat, ring) {
      const cosLat = Math.cos(lat * Math.PI / 180) || 1;
      const mLon = 111320 * cosLat, mLat = 111320;
      let best = Infinity;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = (ring[j][0] - lon) * mLon, ay = (ring[j][1] - lat) * mLat;
        const bx = (ring[i][0] - lon) * mLon, by = (ring[i][1] - lat) * mLat;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 1e-9 ? (-(ax * dx + ay * dy) / len2) : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const d = Math.hypot(ax + dx * t, ay + dy * t);
        if (d < best) best = d;
      }
      return best;
    };
    const RETAIL_ENT_WALL_CATS = { shop: 1, dining: 1, cafe: 1, restaurant: 1, cinema: 1, pharmacy: 1, bank: 1, office: 1, health: 1, services: 1, entertainment: 1, anchor: 1, supermarket: 1, department_store: 1, kiosk: 1 };
    const canUseFloorCache = Boolean(gCache && Array.isArray(opts.indoorFloors) && gCache.floorsRef === opts.indoorFloors && gCache.geomByFl && gCache.entRetailWalls);
    const geomByFl = canUseFloorCache ? gCache.geomByFl : Object.create(null);
    const shopInteriorEntIds = Object.create(null);
    const startEndOwnWalls = Object.create(null);
    if (Array.isArray(opts.indoorFloors)) {
      if (!canUseFloorCache) {
      const NON_WALL_CATS = { shell: 1, corridor: 1, skybridge: 1, entrance: 1, exit: 1, gate: 1, lobby: 1, atrium: 1, foyer: 1, concourse: 1, walkway: 1, plaza: 1, courtyard: 1, forecourt: 1, lift: 1, elevator: 1, escalator: 1, stairs: 1, ramp: 1, transit: 1 };
      const ringAreaM2 = function (ring) {
        if (!Array.isArray(ring) || ring.length < 4) return 0;
        const lat0 = ring[0][1];
        const mLon = 111320 * (Math.cos(lat0 * Math.PI / 180) || 1), mLat = 111320;
        let a = 0;
        for (let i = 0; i < ring.length - 1; i++) {
          a += (ring[i][0] * mLon) * (ring[i + 1][1] * mLat) - (ring[i + 1][0] * mLon) * (ring[i][1] * mLat);
        }
        return Math.abs(a) * 0.5;
      };
      for (let fi = 0; fi < opts.indoorFloors.length; fi++) {
        const fo = opts.indoorFloors[fi];
        if (!fo || !Array.isArray(fo.rooms)) continue;
        const fk = String(fo.floor || "U0").trim().toUpperCase();
        const shells = [], corrPolys = [], rawWalls = [];
        const rawFloorsShellMeta = [];
        for (let ri = 0; ri < fo.rooms.length; ri++) {
          const rm = fo.rooms[ri];
          if (!rm || !Array.isArray(rm.polygon) || rm.polygon.length < 4) continue;
          const cat = String(rm.category || "").toLowerCase();
          if (cat === "shell") {
            shells.push(rm.polygon);
            rawFloorsShellMeta.push({ poly: rm.polygon, name: String(rm.name || rm.label || "") });
            continue;
          }
          if (cat === "corridor") {
            let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity;
            for (let pi = 0; pi < rm.polygon.length; pi++) {
              const p = rm.polygon[pi];
              if (p[0] < cMinX) cMinX = p[0]; if (p[0] > cMaxX) cMaxX = p[0];
              if (p[1] < cMinY) cMinY = p[1]; if (p[1] > cMaxY) cMaxY = p[1];
            }
            corrPolys.push({ poly: rm.polygon, minX: cMinX, maxX: cMaxX, minY: cMinY, maxY: cMaxY });
            continue;
          }
          if (NON_WALL_CATS[cat] || rm.geometrySource === "point") continue;
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (let pi = 0; pi < rm.polygon.length; pi++) {
            const p = rm.polygon[pi];
            if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
          }
          const spanM = Math.max(haversineMeters(minY, minX, maxY, minX), haversineMeters(minY, minX, minY, maxX));
          if (spanM > 5.5) rawWalls.push({ poly: rm.polygon, cat: cat, minX: minX, maxX: maxX, minY: minY, maxY: maxY, area: ringAreaM2(rm.polygon) });
        }
        const shAreas = shells.map(ringAreaM2);
        const totalShArea = shAreas.reduce(function (s, a) { return s + a; }, 0);
        const flCorrs = decodedNodes.filter(function (n) { return n && n.floor === fk && n.kind === "corridor"; });
        const isMultiBldgCampus = shells.length >= 2;
        if (isMultiBldgCampus) {
          const LINK_SHELL_RE = /\b(?:link\s*corridor|walkway|skybridge|footbridge|bridge|concourse|atrium|passage|courtyard|plaza|arcade)\b/i;
          for (let si = 0; si < rawFloorsShellMeta.length; si++) {
            const sm = rawFloorsShellMeta[si];
            if (!sm || LINK_SHELL_RE.test(sm.name)) continue;
            const sa = shAreas[si] || 0;
            if (sa < 35 || (totalShArea > 0 && sa >= totalShArea * 0.60)) continue;
            let sMinX = Infinity, sMaxX = -Infinity, sMinY = Infinity, sMaxY = -Infinity;
            for (let pi = 0; pi < sm.poly.length; pi++) {
              const p = sm.poly[pi];
              if (p[0] < sMinX) sMinX = p[0]; if (p[0] > sMaxX) sMaxX = p[0];
              if (p[1] < sMinY) sMinY = p[1]; if (p[1] > sMaxY) sMaxY = p[1];
            }
            rawWalls.push({ poly: sm.poly, cat: "campus_building", minX: sMinX, maxX: sMaxX, minY: sMinY, maxY: sMaxY, area: sa });
          }
        }
        const walls = rawWalls.filter(function (w) {
          if (totalShArea > 0 && w.area >= totalShArea * 0.60) return false;
          // Single-building indoor mall container demotion ONLY (never demote standalone wings on multi-building campuses!)
          if (!isMultiBldgCampus && shAreas.some(function (sa) { return sa > 500 && w.area >= sa * 0.60; })) return false;
          if (flCorrs.length >= 5) {
            let insideCnt = 0;
            for (let ci = 0; ci < flCorrs.length; ci++) {
              const cm = flCorrs[ci];
              if (cm.lon >= w.minX && cm.lon <= w.maxX && cm.lat >= w.minY && cm.lat <= w.maxY && ptInPolyRing(cm.lon, cm.lat, w.poly)) {
                if (++insideCnt >= 5) return false;
              }
            }
          }
          return true;
        });
        geomByFl[fk] = { shells: shells, corrPolys: corrPolys, walls: walls };
      }
      }
      const PUBLIC_ENT_LBL_RE = /\b(?:main|north|south|east|west|central|car\s*park|station|terminal|atrium|lobby|plaza|gate|concourse)\b/i;
      const epOwnNodes = [startSnap.node, endSnap.node];
      for (let ei = 0; ei < epOwnNodes.length; ei++) {
        const ep = epOwnNodes[ei];
        if (!ep) continue;
        const fkEp = String(ep.floor || "U0").trim().toUpperCase();
        const gFlEp = geomByFl[fkEp];
        if (!gFlEp || !gFlEp.walls.length) continue;
        for (let wi = 0; wi < gFlEp.walls.length; wi++) {
          const w = gFlEp.walls[wi];
          if (ep.lon >= w.minX && ep.lon <= w.maxX && ep.lat >= w.minY && ep.lat <= w.maxY && ptInPolyRing(ep.lon, ep.lat, w.poly)) {
            startEndOwnWalls[fkEp + "|" + wi] = true;
          }
        }
      }
      let entRetailWalls = canUseFloorCache ? gCache.entRetailWalls : null;
      if (!entRetailWalls) {
        entRetailWalls = [];
        for (let ni = 0; ni < decodedNodes.length; ni++) {
          const nd = decodedNodes[ni];
          if (!nd) continue;
          const nk = String(nd.kind || "").toLowerCase();
          if (nk !== "entrance" && nk !== "exit" && nk !== "gate" && nk !== "doorway" && nk !== "door") continue;
          const fkNd = String(nd.floor || "U0").trim().toUpperCase();
          const gFl = geomByFl[fkNd];
          if (!gFl || !gFl.walls.length) continue;
          const isBareEnt = !PUBLIC_ENT_LBL_RE.test(String(nd.label || ""));
          const wallKeys = [];
          for (let wi = 0; wi < gFl.walls.length; wi++) {
            const w = gFl.walls[wi];
            if (!RETAIL_ENT_WALL_CATS[w.cat]) continue;
            if ((nd.lon >= w.minX && nd.lon <= w.maxX && nd.lat >= w.minY && nd.lat <= w.maxY && ptInPolyRing(nd.lon, nd.lat, w.poly)) ||
                (isBareEnt && distPtToPolyRingM(nd.lon, nd.lat, w.poly) <= 2.0)) {
              wallKeys.push(fkNd + "|" + wi);
            }
          }
          if (wallKeys.length) entRetailWalls.push({ id: nd.id, wallKeys: wallKeys });
        }
        if (gCache) {
          gCache.floorsRef = opts.indoorFloors;
          gCache.geomByFl = geomByFl;
          gCache.entRetailWalls = entRetailWalls;
          gCache.edgeWallHits = new Array(graph.edges.length);
        }
      }
      for (let ei = 0; ei < entRetailWalls.length; ei++) {
        const entry = entRetailWalls[ei];
        let touchesOwnShop = false;
        for (let ki = 0; ki < entry.wallKeys.length; ki++) {
          if (startEndOwnWalls[entry.wallKeys[ki]]) { touchesOwnShop = true; break; }
        }
        // Only block third-party shop doors as intermediate pass-throughs; ALWAYS allow entering/exiting the origin or destination shop's OWN front door!
        if (!touchesOwnShop) shopInteriorEntIds[entry.id] = true;
      }
    }

    // Build bidirectional adjacency list with weighted accessibility & outage filtering
    const floorBandNum = function (flStr) {
      const vi = parseVerticalInfo(flStr || "U0");
      if (vi && vi.kind === "floor") return vi.signedValue;
      const m = String(flStr || "U0").toUpperCase().match(/^([UD])(\d+(?:\.\d+)?)$/);
      return m ? ((m[1] === "D" ? -1 : 1) * parseFloat(m[2])) : 0;
    };
    const startFlN = floorBandNum(startSnap.node.floor);
    const endFlN = floorBandNum(endSnap.node.floor);
    const bandLo = Math.min(startFlN, endFlN);
    const bandHi = Math.max(startFlN, endFlN);
    const OUTDOOR_LBL_RE = /\b(crossing|crosswalk|outdoor|exterior)\b/i;
    const PASSAGE_LBL_RE = /\b(?:link\s*corridor|skybridge|footbridge|covered\s*passage|underpass|tunnel)\b/i;
    const TRANSIT_SAFE_KINDS = { corridor: 1, concourse: 1, walkway: 1, hallway: 1, atrium: 1, lobby: 1, foyer: 1, entrance: 1, exit: 1, doorway: 1, door: 1, lift: 1, elevator: 1, escalator: 1, stairs: 1, ramp: 1, skybridge: 1, bridge: 1, gate: 1, transit: 1, parking: 1, car_park: 1, dropoff: 1, drop_off: 1, taxi: 1, forecourt: 1, courtyard: 1, plaza: 1, square: 1 };
    const RETAIL_BLOCK_CATS = { shop: 1, dining: 1, cafe: 1, restaurant: 1, cinema: 1, pharmacy: 1, bank: 1, office: 1, health: 1, services: 1, entertainment: 1, anchor: 1, supermarket: 1, department_store: 1, kiosk: 1 };
    const PASS_THROUGH_ROOM_RE = /\b(?:link\s*corridor|concourse|atrium|passage|lobby|foyer|walkway|skybridge|footbridge|hallway|car[\s-]?park|parking|forecourt|courtyard|plaza|drop[\s-]?off)\b/i;
    const NON_PASS_ROOM_RE = /\b(?:caf[eé]|coffee|bar|restaurant|kitchen|bistro|bakery|optician|jewel|boutique|store|shop|salon|clinic|bank|cinema)\b/i;
    if (!gCache || !gCache.privReady) {
      for (let i = 0; i < decodedNodes.length; i++) {
        const dn = decodedNodes[i];
        const dk = String(dn.kind || "room").toLowerCase();
        const dc = String(dn.category || "").toLowerCase();
        if (TRANSIT_SAFE_KINDS[dk] || dn.passThrough === true || TRANSIT_SAFE_KINDS[dc]) dn._isPrivBase = false;
        else if (RETAIL_BLOCK_CATS[dc]) dn._isPrivBase = true;
        else {
          const lbl = String(dn.label || "");
          dn._isPrivBase = !(PASS_THROUGH_ROOM_RE.test(lbl) && !NON_PASS_ROOM_RE.test(lbl));
        }
      }
      if (gCache) gCache.privReady = true;
    }
    if (gCache && !gCache.edgeMeta) gCache.edgeMeta = new Array(graph.edges.length);

    const adj = Object.create(null);
    for (let i = 0; i < decodedNodes.length; i++) adj[decodedNodes[i].id] = [];
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      if (isEdgeBlocked(e)) continue;
      if (!isTierPermitted(e.accessTier)) continue;
      const a = nodeMap[e.from], b = nodeMap[e.to];
      if (!a || !b || isNodeBlocked(a) || isNodeBlocked(b)) continue;
      let em = gCache ? gCache.edgeMeta[i] : null;
      if (!em) {
        const rawEtype = String(e.type || "").toLowerCase();
        const ekind0 = String(e.kind || (e.accessibility && e.accessibility.kind) || "").toLowerCase();
        const normRawEtype = (rawEtype === "elevator" || rawEtype === "passenger_lift" || rawEtype === "platform_lift") ? "lift" : rawEtype;
        const etype0 = normRawEtype || (ekind0 === "elevator" || ekind0 === "passenger_lift" || ekind0 === "platform_lift" || ekind0 === "lift" ? "lift" : (ekind0 === "escalator" || ekind0 === "stairs" || ekind0 === "steps" || ekind0 === "ramp" ? ekind0 : "corridor"));
        const crosses0 = a.floor !== b.floor;
        const eAcc0 = classifyAccessibility(ignoreStaticBlocks ? withoutStaticBlock(e) : e, { isOfficial: graphOfficial, isGraphEdge: true });
        const rawH0 = haversineMeters(a.lat, a.lon, b.lat, b.lon);
        const rawMetersNum = (typeof e.meters === "number" && isFinite(e.meters))
          ? e.meters
          : ((typeof e.meters === "string" && e.meters.trim() !== "" && isFinite(Number(e.meters))) ? Number(e.meters) : NaN);
        const distM0 = (isFinite(rawMetersNum) && rawMetersNum > 0) ? rawMetersNum : (crosses0 ? Math.max(3, rawH0) : rawH0);
        const rawEnv = String(e.environment || "").toLowerCase();
        const isOut0 = Boolean(
          rawEnv === "outdoor" ||
          e.outdoor === true ||
          etype0 === "outdoor" ||
          etype0 === "street" ||
          ekind0 === "outdoor" ||
          (!crosses0 && rawEnv !== "indoor" && OUTDOOR_LBL_RE.test(String(e.label || "")))
        );
        const edgeEnv0 = (rawEnv === "indoor" || rawEnv === "outdoor" || rawEnv === "portal")
          ? rawEnv
          : (isOut0 ? "outdoor" : ((ekind0 === "skybridge" || etype0 === "skybridge") ? "indoor" : ""));
        const isPass0 = Boolean(
          e.isBuildingPassage === true ||
          ekind0 === "skybridge" || etype0 === "skybridge" ||
          PASSAGE_LBL_RE.test(String(e.label || ""))
        );
        em = { ekind: ekind0, etype: etype0, crossesFloor: crosses0, eAcc: eAcc0, rawH: rawH0, distM: distM0, isOutdoorEdge: isOut0, edgeEnv: edgeEnv0, isPassageEdge: isPass0 };
        if (gCache) gCache.edgeMeta[i] = em;
      }
      const ekind = em.ekind, etype = em.etype, crossesFloor = em.crossesFloor, eAcc = em.eAcc, distM = em.distM, isOutdoorEdge = em.isOutdoorEdge, edgeEnv = em.edgeEnv, isPassageEdge = em.isPassageEdge;
      if (skipLifts && (etype === "lift" || etype === "elevator" || ekind === "passenger_lift" || ekind === "platform_lift" || ekind === "lift" || (crossesFloor && (a.kind === "lift" || a.kind === "elevator" || b.kind === "lift" || b.kind === "elevator")))) continue;
      if (crossesFloor) {
        const vCat = classifyVertType(e);
        if (vCat) {
          const hM = em.rawH;
          const fp = a.floor < b.floor ? (a.floor + "|" + b.floor) : (b.floor + "|" + a.floor);
          const fpKey = fp + "|" + vCat;
          const bestA = vertMinByNodeFp[a.id + "|" + fpKey];
          const bestB = vertMinByNodeFp[b.id + "|" + fpKey];
          const bestFp = vertMinByFp[fpKey];
          const hasTightNodeShaft = (isFinite(bestA) && (bestA <= 8 || bestA <= hM * 0.45)) || (isFinite(bestB) && (bestB <= 8 || bestB <= hM * 0.45));
          const isDiagonalDuplicate = hM > 12 && hasTightNodeShaft;
          const isImplausibleDiagonalLift = vCat === "lift" && hM > 35 && isFinite(bestFp) && bestFp <= 10;
          if (isDiagonalDuplicate || isImplausibleDiagonalLift) continue;
        }
      }
      const endpointIsNonSfVert = (a.kind === "escalator" || a.kind === "stairs" || a.kind === "steps" || b.kind === "escalator" || b.kind === "stairs" || b.kind === "steps");
      if (stepFree) {
        if (etype === "stairs" || etype === "escalator" || etype === "steps" || ekind === "stairs" || ekind === "escalator" || ekind === "steps" || eAcc.state === "blocked") continue;
        // Cross-floor transitions in Step-Free mode MUST use a passenger lift, ramp, or step-free skybridge: never escalators, stairs, or mislabeled shafts!
        if (crossesFloor && ((etype !== "lift" && etype !== "ramp" && etype !== "skybridge" && ekind !== "skybridge") || endpointIsNonSfVert)) continue;
      }
      const isShellCut = e.cutsOutsideShell === true;
      let isWallCut = e.piercesWall === true;
      const isMultiBldgFl = Boolean(geomByFl[a.floor] && geomByFl[a.floor].shells && geomByFl[a.floor].shells.length >= 2);
      // Detect unflagged same-floor edges (both indoor AND outdoor campus walkways!) cutting directly across solid room/building polygons
      if (!isWallCut && !crossesFloor && !isPassageEdge && (!isOutdoorEdge || isMultiBldgFl) && distM >= 6 && geomByFl[a.floor] && geomByFl[a.floor].walls.length) {
        const bothCampusCorridors = isMultiBldgFl && a.kind === "corridor" && b.kind === "corridor";
        const useEdgeCache = Boolean(gCache && gCache.floorsRef === opts.indoorFloors && gCache.edgeWallHits);
        if (useEdgeCache && gCache.edgeWallHits[i] !== undefined) {
          const hits = gCache.edgeWallHits[i];
          if (hits !== null) {
            for (let hi = 0; hi < hits.length; hi++) {
              if (bothCampusCorridors || !startEndOwnWalls[hits[hi]]) { isWallCut = true; break; }
            }
          }
        } else {
          const flWList = geomByFl[a.floor].walls;
          const eMinX = Math.min(a.lon, b.lon), eMaxX = Math.max(a.lon, b.lon);
          const eMinY = Math.min(a.lat, b.lat), eMaxY = Math.max(a.lat, b.lat);
          let hitKeys = null;
          for (let wi = 0; wi < flWList.length; wi++) {
            if (!useEdgeCache && !bothCampusCorridors && startEndOwnWalls[a.floor + "|" + wi]) continue;
            const w = flWList[wi];
            if (eMaxX < w.minX || eMinX > w.maxX || eMaxY < w.minY || eMinY > w.maxY) continue;
            const aInW = a.lon >= w.minX && a.lon <= w.maxX && a.lat >= w.minY && a.lat <= w.maxY && ptInPolyRing(a.lon, a.lat, w.poly);
            const bInW = b.lon >= w.minX && b.lon <= w.maxX && b.lat >= w.minY && b.lat <= w.maxY && ptInPolyRing(b.lon, b.lat, w.poly);
            if (!bothCampusCorridors && (aInW || bInW)) continue;
            if (segCutsRoom(a, b, w.poly, distM)) {
              const wk = a.floor + "|" + wi;
              if (useEdgeCache) {
                if (!hitKeys) hitKeys = [];
                hitKeys.push(wk);
                if (bothCampusCorridors || !startEndOwnWalls[wk]) isWallCut = true;
              } else {
                isWallCut = true;
                break;
              }
            }
          }
          if (useEdgeCache) gCache.edgeWallHits[i] = hitKeys;
        }
      }
      // Charge the full outdoorDetourEquivM (+220 m) ONCE on indoor->outdoor transitions inside Dijkstra
      // rather than on every 12 m outdoor footpath vertex, plus a mild 8% distance preference so real multi-hop
      // campus footpaths NEVER lose to coarse 2-hop detours while indoor malls still stay inside covered concourses!
      const outdoorEffPen = isOutdoorEdge ? Math.max(0.5, distM * 0.08) : 0;
      const outdoorPen = isOutdoorEdge ? Math.max(0.5, distM * 0.08) : (isShellCut ? 25000 : 0);
      const wallPiercePen = isWallCut ? 50000 : 0;
      const isPrivateTransitNode = function (dstNode) {
        if (!dstNode || dstNode.id === endSnap.node.id || dstNode.id === startSnap.node.id) return false;
        // Single-shop interior entrance doors (e.g. OSM entrance=yes inside Radley London / Slim Chickens) are NEVER public pass-through tunnels!
        if (shopInteriorEntIds[dstNode.id]) return true;
        return Boolean(dstNode._isPrivBase);
      };
      const isUnvBridge = Boolean(e.unverifiedBridge === true);
      const isInfShaft = Boolean(e.inferredShaft === true);
      const isUnvEdge = Boolean(e.unverifiedConnector || ekind === "unverified_connector");
      const unvBridgePen = (isUnvBridge ? 90 : 0) + (isInfShaft ? 45 : 0);
      const calcCostTo = function (srcNode, dstNode) {
        // Lexicographic tuple components: [hardDelta, unvDelta, offBandDelta, effCost]
        // Prevents flat-scalar penalty collisions on large venues (>500 m airports/campuses) while keeping
        // outdoor vs indoor (220 m equiv) and vertical effort cleanly comparable inside effCost!
        const srcFlN = srcNode._flN;
        const dstFlN = dstNode._flN;
        const isOffBand = Boolean(crossesFloor && (dstFlN < bandLo || dstFlN > bandHi));
        const offBandPen = isOffBand ? 450 : 0;
        const isWrongDirVert = Boolean(crossesFloor && startFlN !== endFlN && ((endFlN > startFlN && dstFlN < srcFlN) || (endFlN < startFlN && dstFlN > srcFlN)));
        const wrongDirVertPen = isWrongDirVert ? ROUTING_CONFIG.wrongDirVertM : 0;
        // Prefer official footpaths/corridors/concourses over walking THROUGH closed intermediate rooms or private tenant shops
        // (e.g. never shortcut through Mako Cake & Bakery, Papyrus, anchor stores, or Microbiology lab when a public corridor exists),
        // while keeping genuine pass-through lobbies/atria/link corridors penalty-free.
        const dstIsPriv = isPrivateTransitNode(dstNode);
        const strictPriv = Boolean(dstIsPriv && hasCorridorByFl[dstNode.floor]);
        const roomTransitPen = dstIsPriv ? (hasCorridorByFl[dstNode.floor] ? 20000 : 180) : 0;
        const softRoomPen = (dstIsPriv && !hasCorridorByFl[dstNode.floor]) ? 180 : 0;
        const hardDelta = (isWallCut ? 4 : 0) + (isShellCut ? 2 : 0) + (strictPriv ? 1 : 0);
        const unvDelta = isUnvEdge ? 1 : 0;
        const offBandDelta = (isOffBand ? 1 : 0) + (isWrongDirVert ? 1 : 0);
        if (stepFree) {
          // Avoid double-charging trustPenalty on lift exit landings (already charged on the lift edge) and
          // avoid adding redundant entrance trustPenalty on unofficial packs where every node shares the same baseline status.
          const isLiftArrival = Boolean(crossesFloor && (etype === "lift" || etype === "ramp"));
          const isEntPass = dstNode.kind === "entrance" || dstNode.kind === "gate";
          const isVertNode = dstNode.kind === "lift" || dstNode.kind === "ramp";
          const nodeTrustPen = (isVertNode && !isLiftArrival)
            ? (dstNode._acc ? dstNode._acc.trustPenalty : 0)
            : (isEntPass && graphOfficial && dstNode._acc ? dstNode._acc.trustPenalty : 0);
          const nodePen = ((isEntPass || isVertNode) && dstNode._acc)
            ? (nodeTrustPen + (dstNode._acc.autoDoor === false ? 12 : 0))
            : 0;
          const rampPen = etype === "ramp" ? 8 : 0;
          // NEVER route wheelchair/step-free users horizontally through a staircase, steps, or escalator landing when a public corridor exists!
          const isMidNonSfLanding = Boolean(dstNode.id !== endSnap.node.id && (dstNode.kind === "escalator" || dstNode.kind === "stairs" || dstNode.kind === "steps"));
          const sfHardDelta = hardDelta + (isMidNonSfLanding && hasCorridorByFl[dstNode.floor] ? 1 : 0);
          const landingAvoidPen = isMidNonSfLanding ? 65 : 0;
          // Apply accessibility trustPenalty to vertical/portal transitions (lifts/ramps/doors), NEVER +60m per corridor polyline vertex!
          const effEdgeAccPen = (!crossesFloor && etype === "corridor")
            ? Math.min(4, isFinite(eAcc.penalty) ? Math.max(0, eAcc.penalty - (eAcc.trustPenalty || 0)) : 0)
            : (isFinite(eAcc.penalty) ? eAcc.penalty : 0);
          const effCost = distM + effEdgeAccPen + rampPen + nodePen + landingAvoidPen + wrongDirVertPen + outdoorEffPen + softRoomPen + unvBridgePen;
          return {
            hardDelta: sfHardDelta, unvDelta: unvDelta, offBandDelta: offBandDelta, effCost: effCost,
            scalarCost: distM + effEdgeAccPen + rampPen + nodePen + landingAvoidPen + (isMidNonSfLanding && hasCorridorByFl[dstNode.floor] ? 20000 : 0) + offBandPen + wrongDirVertPen + outdoorPen + wallPiercePen + roomTransitPen + unvBridgePen
          };
        }
        const perFloorPen = etype === "lift" ? ROUTING_CONFIG.perFloorLiftM : (etype === "stairs" ? ROUTING_CONFIG.perFloorStairsM : (etype === "escalator" ? ROUTING_CONFIG.perFloorEscalatorM : 0));
        const unverifiedVertPen = (e.unverifiedConnector || ekind === "unverified_connector") ? 900 : 0;
        const effCost = distM + perFloorPen + wrongDirVertPen + outdoorEffPen + softRoomPen + unvBridgePen;
        return {
          hardDelta: hardDelta, unvDelta: unvDelta, offBandDelta: offBandDelta, effCost: effCost,
          scalarCost: distM + perFloorPen + unverifiedVertPen + offBandPen + wrongDirVertPen + outdoorPen + wallPiercePen + roomTransitPen + unvBridgePen
        };
      };
      const costAB = calcCostTo(a, b);
      const costBA = calcCostTo(b, a);
      const strictAvoidAB = costAB.hardDelta > 0;
      const strictAvoidBA = costBA.hardDelta > 0;
      adj[e.from].push({ to: e.to, type: etype, kind: ekind, environment: edgeEnv, isOutdoor: isOutdoorEdge, crossesFloor: crossesFloor, meters: distM, cost: costAB.scalarCost, effCost: costAB.effCost, hardDelta: costAB.hardDelta, unvDelta: costAB.unvDelta, offBandDelta: costAB.offBandDelta, label: e.label || "", unverifiedConnector: Boolean(e.unverifiedConnector || ekind === "unverified_connector"), unverifiedBridge: isUnvBridge, inferredShaft: isInfShaft, acc: eAcc, strictAvoid: strictAvoidAB });
      // Pedestrians ALWAYS walk bidirectionally on outdoor roads, footpaths & campus walkways (never apply vehicle one-way restrictions!)
      const allowReverseEdge = Boolean((isOutdoorEdge && etype !== "escalator" && ekind !== "escalator") || (!e.oneWay && e.bidirectional !== false));
      if (allowReverseEdge) adj[e.to].push({ to: e.from, type: etype, kind: ekind, environment: edgeEnv, isOutdoor: isOutdoorEdge, crossesFloor: crossesFloor, meters: distM, cost: costBA.scalarCost, effCost: costBA.effCost, hardDelta: costBA.hardDelta, unvDelta: costBA.unvDelta, offBandDelta: costBA.offBandDelta, label: e.label || "", unverifiedConnector: Boolean(e.unverifiedConnector || ekind === "unverified_connector"), unverifiedBridge: isUnvBridge, inferredShaft: isInfShaft, acc: eAcc, strictAvoid: strictAvoidBA });
    }

    // Runtime Wall-Free Nearest-Doorway Attachment for badly-wired indoor endpoints (e.g. L-shaped corner stores like Ibox
    // wired 43 m behind the block when a wall-free corridor sits 8 m outside its storefront, or entrances wired 30 m away from a 0 m corridor!).
    if (Array.isArray(opts.indoorFloors)) {
      const epPair = [startSnap.node, endSnap.node];
      const SKIP_DOORWAY_KINDS = { corridor: 1, lift: 1, elevator: 1, stairs: 1, escalator: 1, ramp: 1, skybridge: 1, parking: 1, car_park: 1, transit: 1, bus: 1, train: 1, station: 1, doorway: 1, door: 1 };
      for (let ei = 0; ei < epPair.length; ei++) {
        const ep = epPair[ei];
        if (!ep || !adj[ep.id]) continue;
        const epKindLow = String(ep.kind || "").toLowerCase();
        const epCatLow = String(ep.category || "").toLowerCase();
        if (SKIP_DOORWAY_KINDS[epKindLow] || SKIP_DOORWAY_KINDS[epCatLow]) continue;
        const fk = String(ep.floor || "U0").trim().toUpperCase();
        const gFl = geomByFl[fk];
        if (!gFl) continue;
        let minWiredCorM = Infinity;
        let hasExplicitDoorEp = false;
        const existingNbrs = Object.create(null);
        for (let ai = 0; ai < adj[ep.id].length; ai++) {
          const nb = adj[ep.id][ai];
          existingNbrs[nb.to] = true;
          const nbNd = nodeMap[nb.to];
          if (!nb.strictAvoid && !nb.crossesFloor && nbNd) {
            if (nbNd.kind === "corridor") {
              const dm = haversineMeters(ep.lat, ep.lon, nbNd.lat, nbNd.lon);
              if (dm < minWiredCorM) minWiredCorM = dm;
            } else if (nbNd.kind === "entrance" || nbNd.kind === "exit" || nbNd.kind === "doorway" || nbNd.kind === "door") {
              hasExplicitDoorEp = true;
            }
          }
        }
        // NEVER bypass an explicit mapped shop entrance door (e.g. John Lewis -> n_U0_10) to punch a fake runtime back-door!
        if (hasExplicitDoorEp) continue;
        if (shopInteriorEntIds[ep.id] && isFinite(minWiredCorM)) continue;
        const dwTriggerM = ROUTING_CONFIG.doorwayHealTriggerM;
        const dwCoLocM = ROUTING_CONFIG.doorwayCoLocatedM;
        if (minWiredCorM <= dwTriggerM && minWiredCorM > dwCoLocM) {
          // Still check for a co-located <= 2.5 m corridor (e.g., 0 m entrance on top of a corridor node!)
        } else if (minWiredCorM <= dwCoLocM) {
          continue;
        }
        const ownWallIdxs = Object.create(null);
        let primaryOwnWall = null;
        for (let wi = 0; wi < gFl.walls.length; wi++) {
          const w = gFl.walls[wi];
          if (ep.lon >= w.minX && ep.lon <= w.maxX && ep.lat >= w.minY && ep.lat <= w.maxY && ptInPolyRing(ep.lon, ep.lat, w.poly)) {
            ownWallIdxs[wi] = true;
            if (!primaryOwnWall) primaryOwnWall = w;
          }
        }
        const maxScanM = minWiredCorM > dwTriggerM ? Math.min(26, minWiredCorM - 5) : dwCoLocM;
        if (maxScanM < dwCoLocM) continue;
        const candCorrs = [];
        for (let ni = 0; ni < decodedNodes.length; ni++) {
          const cn = decodedNodes[ni];
          if (!cn || cn.id === ep.id || cn.floor !== ep.floor || cn.kind !== "corridor" || existingNbrs[cn.id] || isNodeBlocked(cn)) continue;
          const d = haversineMeters(ep.lat, ep.lon, cn.lat, cn.lon);
          if (d <= maxScanM) candCorrs.push({ cn: cn, d: d });
        }
        if (!candCorrs.length) continue;
        candCorrs.sort(function (a, b) { return a.d - b.d; });
        const segClearOfOtherWalls = function (ax, ay, bx, by, skipOwn) {
          if (gFl.shells.length) {
            const aIn = gFl.shells.some(function (sh) { return ptInPolyRing(ax, ay, sh); });
            const bIn = gFl.shells.some(function (sh) { return ptInPolyRing(bx, by, sh); });
            if (aIn && bIn) {
              for (let si = 1; si <= 5; si++) {
                const t = si / 6;
                if (!gFl.shells.some(function (sh) { return ptInPolyRing(ax + (bx - ax) * t, ay + (by - ay) * t, sh); })) return false;
              }
            }
          }
          const sMinX = Math.min(ax, bx), sMaxX = Math.max(ax, bx), sMinY = Math.min(ay, by), sMaxY = Math.max(ay, by);
          for (let wi = 0; wi < gFl.walls.length; wi++) {
            const w = gFl.walls[wi];
            if (sMaxX < w.minX || sMinX > w.maxX || sMaxY < w.minY || sMinY > w.maxY) continue;
            if (ownWallIdxs[wi]) {
              if (!skipOwn) {
                const ce = crossedEdgeIdx(ax, ay, bx, by, w.poly);
                if (ce === -2) return false;
              }
              continue;
            }
            for (let si = 1; si <= 5; si++) {
              const t = si / 6;
              if (ptInPolyRing(ax + (bx - ax) * t, ay + (by - ay) * t, w.poly)) return false;
            }
            for (let pi = 0; pi < w.poly.length - 1; pi++) {
              if (segsCross2D(ax, ay, bx, by, w.poly[pi][0], w.poly[pi][1], w.poly[pi + 1][0], w.poly[pi + 1][1])) return false;
            }
          }
          return true;
        };
        let added = 0;
        const scanCap = Math.min(candCorrs.length, 8);
        for (let ci = 0; ci < scanCap && added < 1; ci++) {
          const cn = candCorrs[ci].cn;
          const d = candCorrs[ci].d;
          let wallFree = d <= 2.5 || segClearOfOtherWalls(ep.lon, ep.lat, cn.lon, cn.lat, false);
          if (!wallFree && primaryOwnWall && d <= 26) {
            // Check storefront boundary edge midpoints for L-shaped / corner shops whose centroid sits behind a neighbour!
            const poly = primaryOwnWall.poly;
            for (let pi = 0; pi < poly.length - 1; pi++) {
              const mLon = (poly[pi][0] + poly[pi + 1][0]) * 0.5;
              const mLat = (poly[pi][1] + poly[pi + 1][1]) * 0.5;
              if (haversineMeters(mLat, mLon, cn.lat, cn.lon) <= 14 && segClearOfOtherWalls(mLon, mLat, cn.lon, cn.lat, true)) {
                wallFree = true;
                break;
              }
            }
          }
          if (!wallFree) continue;
          const vAcc = { state: "verified_step_free", penalty: 0, trustPenalty: 0, kind: "corridor" };
          const rtEnv = (cn.environment === "outdoor" || ep.environment === "outdoor") ? "outdoor" : "indoor";
          adj[ep.id].push({ to: cn.id, type: "corridor", kind: "corridor", environment: rtEnv, isOutdoor: rtEnv === "outdoor", crossesFloor: false, meters: d, cost: d, effCost: d, hardDelta: 0, unvDelta: 0, offBandDelta: 0, label: cn.label || "Corridor", unverifiedConnector: false, acc: vAcc, strictAvoid: false });
          adj[cn.id].push({ to: ep.id, type: "corridor", kind: "corridor", environment: rtEnv, isOutdoor: rtEnv === "outdoor", crossesFloor: false, meters: d, cost: d, effCost: d, hardDelta: 0, unvDelta: 0, offBandDelta: 0, label: ep.label || "Doorway", unverifiedConnector: false, acc: vAcc, strictAvoid: false });
          added++;
        }
      }
    }

    // Two-pass Lexicographic-Tuple State-Aware Dijkstra (binary min-heap on [nodeId, transitMode, lastVertMode]):
    // Cost tuple = [hardViolations, unvCount, offBandCount, effMeters]
    // Pass 1 strictly forbids wall-piercing edges, concave-shell exits, and private-shop pass-throughs.
    // Pass 2 runs ONLY if Pass 1 finds no connected path (degenerate/legacy graph fallback), still minimizing violations lexicographically!
    const vertBoardPen = function (et) {
      if (et === "lift") return ROUTING_CONFIG.vertBoardLiftM;
      if (et === "stairs") return ROUTING_CONFIG.vertBoardStairsM;
      if (et === "escalator") return ROUTING_CONFIG.vertBoardEscalatorM;
      if (et === "vertical") return ROUTING_CONFIG.vertBoardGenericM;
      return 0;
    };
    const modeOfEdge = function (nb) {
      const et = nb.type;
      if (et === "lift" || et === "escalator" || et === "stairs") return et;
      return nb.crossesFloor ? "vertical" : "walk";
    };
    const cmpCostTuple = function (a, b) {
      if (a[0] !== b[0]) return a[0] - b[0];
      if (a[1] !== b[1]) return a[1] - b[1];
      if (a[2] !== b[2]) return a[2] - b[2];
      return a[3] - b[3];
    };
    const tupleToScalarCost = function (t) {
      if (!t) return Infinity;
      return t[0] * 20000 + t[1] * 10000 + t[2] * 450 + t[3];
    };
    const edgePenMap = (opts.edgePenalties && typeof opts.edgePenalties === "object") ? opts.edgePenalties : null;
    const getEdgePenaltyMult = function (uId, vId) {
      if (!edgePenMap) return 1;
      const m1 = edgePenMap[uId + "|" + vId];
      if (isFinite(m1) && m1 > 1) return m1;
      const m2 = edgePenMap[vId + "|" + uId];
      if (isFinite(m2) && m2 > 1) return m2;
      return 1;
    };
    // Search and shorten the path between two nodes. Returns null when they are not connected.
    const findMazePath = function (sNode, eNode, links) {
    const runMazeDijkstra = function (strictCleanOnly) {
      const dist = Object.create(null), prevState = Object.create(null), prevEdgeState = Object.create(null), prevNodeOf = Object.create(null);
      const startKey = sNode.id + "|walk||0";
      const zeroTuple = [0, 0, 0, 0];
      dist[startKey] = zeroTuple;
      prevNodeOf[startKey] = null;
      const heap = [[zeroTuple, startKey, sNode.id, "walk", "", 0]];
      const heapPush = function (item) {
        heap.push(item);
        let ci = heap.length - 1;
        while (ci > 0) {
          const pi = (ci - 1) >> 1;
          if (cmpCostTuple(heap[pi][0], heap[ci][0]) <= 0) break;
          const tmp = heap[pi]; heap[pi] = heap[ci]; heap[ci] = tmp;
          ci = pi;
        }
      };
      const heapPop = function () {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          let ci = 0;
          while (true) {
            let l = ci * 2 + 1, r = l + 1, sm = ci;
            if (l < heap.length && cmpCostTuple(heap[l][0], heap[sm][0]) < 0) sm = l;
            if (r < heap.length && cmpCostTuple(heap[r][0], heap[sm][0]) < 0) sm = r;
            if (sm === ci) break;
            const tmp = heap[ci]; heap[ci] = heap[sm]; heap[sm] = tmp;
            ci = sm;
          }
        }
        return top;
      };
      let bestEndKey = null, bestEndTuple = null;
      while (heap.length) {
        const curItem = heapPop();
        const curTuple = curItem[0], curKey = curItem[1], u = curItem[2], curMode = curItem[3], curVert = curItem[4], curOut = curItem[5] || 0;
        const curBest = dist[curKey];
        if (curBest && cmpCostTuple(curTuple, curBest) > 0) continue;
        if (u === eNode.id) { bestEndKey = curKey; bestEndTuple = curTuple; break; }
        const prevU = prevNodeOf[curKey];
        const pNd = prevU ? nodeMap[prevU] : null;
        const uNd = nodeMap[u];
        const nbrs = links[u] || [];
        for (let i = 0; i < nbrs.length; i++) {
          const nb = nbrs[i];
          if (strictCleanOnly && nb.strictAvoid) continue;
          if (opts.sameFloorOnly && (nb.crossesFloor || nb.type === "lift" || nb.type === "stairs" || nb.type === "escalator")) continue;
          const nxtMode = modeOfEdge(nb);
          const nxtVert = nxtMode !== "walk" ? nxtMode : curVert;
          const boardPen = (nxtMode !== "walk" && curMode !== nxtMode) ? vertBoardPen(nxtMode) : 0;
          const modeSwitchPen = (nxtMode !== "walk" && curVert && curVert !== nxtMode) ? ROUTING_CONFIG.vertModeSwitchM : 0;
          // O(1) gentle turn-angle effort on same-floor walk->walk transitions (> 28 deg) so smooth corridors beat jagged ties
          let turnPen = 0;
          if (pNd && uNd && prevU !== nb.to && curMode === "walk" && nxtMode === "walk" && !nb.crossesFloor) {
            const vNd = nodeMap[nb.to];
            if (vNd && pNd.floor === uNd.floor && uNd.floor === vNd.floor) {
              const dPrev = haversineMeters(pNd.lat, pNd.lon, uNd.lat, uNd.lon);
              const dNext = haversineMeters(uNd.lat, uNd.lon, vNd.lat, vNd.lon);
              if (dPrev >= 0.8 && dNext >= 0.8) {
                const b1 = bearingDeg(pNd.lat, pNd.lon, uNd.lat, uNd.lon);
                const b2 = bearingDeg(uNd.lat, uNd.lon, vNd.lat, vNd.lon);
                const turnAbs = Math.abs(((b2 - b1 + 540) % 360) - 180);
                if (turnAbs > ROUTING_CONFIG.turnCostMinDeg) {
                  turnPen = ROUTING_CONFIG.turnCostAt90DegM * ((turnAbs - ROUTING_CONFIG.turnCostMinDeg) / (90 - ROUTING_CONFIG.turnCostMinDeg));
                }
              }
            }
          }
          const edgeMult = (!nb.crossesFloor && nb.type === "corridor") ? getEdgePenaltyMult(u, nb.to) : 1;
          const baseEff = isFinite(nb.effCost) ? nb.effCost : nb.cost;
          const nxtOut = nb.isOutdoor ? 1 : 0;
          const outdoorEntryPen = (nxtOut === 1 && curOut === 0) ? ROUTING_CONFIG.outdoorDetourEquivM : 0;
          const nxtTuple = [
            curTuple[0] + (nb.hardDelta || 0),
            curTuple[1] + (nb.unvDelta || 0),
            curTuple[2] + (nb.offBandDelta || 0),
            curTuple[3] + baseEff * edgeMult + boardPen + modeSwitchPen + turnPen + outdoorEntryPen
          ];
          const nxtKey = nb.to + "|" + nxtMode + "|" + nxtVert + "|" + nxtOut;
          const prevBest = dist[nxtKey];
          if (!prevBest || cmpCostTuple(nxtTuple, prevBest) < 0) {
            dist[nxtKey] = nxtTuple;
            prevState[nxtKey] = curKey;
            prevEdgeState[nxtKey] = nb;
            prevNodeOf[nxtKey] = u;
            heapPush([nxtTuple, nxtKey, nb.to, nxtMode, nxtVert, nxtOut]);
          }
        }
      }
      return { bestEndKey: bestEndKey, bestEndTuple: bestEndTuple, bestEndCost: tupleToScalarCost(bestEndTuple), prevState: prevState, prevEdgeState: prevEdgeState };
    };
    let searchRes = runMazeDijkstra(true);
    let usedWallFallback = false;
    if (!searchRes.bestEndKey || !isFinite(searchRes.bestEndCost)) {
      searchRes = runMazeDijkstra(false);
      usedWallFallback = Boolean(searchRes.bestEndKey && isFinite(searchRes.bestEndCost));
    }
    const bestEndKey = searchRes.bestEndKey;
    const bestEndTuple = searchRes.bestEndTuple;
    const bestEndCost = searchRes.bestEndCost;
    const prevState = searchRes.prevState;
    const prevEdgeState = searchRes.prevEdgeState;

    if (!bestEndKey || !isFinite(bestEndCost)) {
      return null;
    }

    const pathIds = [];
    const pathEdges = [];
    let curK = bestEndKey;
    while (curK !== undefined) {
      const sep = curK.indexOf("|");
      pathIds.push(sep >= 0 ? curK.slice(0, sep) : curK);
      if (prevEdgeState[curK]) pathEdges.push(prevEdgeState[curK]);
      curK = prevState[curK];
    }
    pathIds.reverse();
    pathEdges.reverse();

    // Deduplicate zero-meter consecutive same-floor corridor nodes (eliminates redundant 0 m corridor stalls)
    for (let dk = pathIds.length - 2; dk >= 1; dk--) {
      const prevNd = nodeMap[pathIds[dk - 1]], curNd = nodeMap[pathIds[dk]];
      const ePrev = pathEdges[dk - 1], eCur = pathEdges[dk];
      if (!prevNd || !curNd || !ePrev || !eCur) continue;
      if (curNd.kind !== "corridor" || prevNd.floor !== curNd.floor || ePrev.crossesFloor || eCur.crossesFloor) continue;
      if (haversineMeters(prevNd.lat, prevNd.lon, curNd.lat, curNd.lon) < 0.6) {
        pathIds.splice(dk, 1);
        pathEdges.splice(dk - 1, 2, Object.assign({}, eCur));
      }
    }
    // Preserve the raw graph node chain before string-pulling so penalty-based K-shortest alternates can penalize exact graph edges!
    const rawPathIds = pathIds.slice();
    const rawMeters = pathEdges.reduce(function (t, ed) { return t + ed.meters; }, 0);

    // Wall- & shell-safe string-pulling across synthetic hubs, sharp hairpins & multi-hop pretzel loops:
    // eliminates artificial V-detours, 150° hairpins & start/end loops without ever cutting real shop walls or leaving concave building shells!
    if (pathIds.length >= 3) {
      const distPtToSegM = function (pLon, pLat, ax, ay, bx, by) {
        const cosL = Math.cos(pLat * Math.PI / 180) || 1;
        const mLon = 111320 * cosL, mLat = 111320;
        const dx = (bx - ax) * mLon, dy = (by - ay) * mLat;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 1e-9 ? (((pLon - ax) * mLon * dx + (pLat - ay) * mLat * dy) / len2) : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        return haversineMeters(pLat, pLon, py, px);
      };
      const canShortcutSynCorr = function (aNd, bNd, cNd, relaxOwnStorefront, allowBoomerangRetrace, cNdB) {
        const cB = cNdB || cNd;
        const fk = String(aNd.floor || "U0").trim().toUpperCase();
        const gFl = geomByFl[fk];
        // Never string-pull blindly when floor geometry wasn't provided (preserves wall-avoiding corner waypoints!)
        if (!gFl) return false;
        const shells = gFl.shells, corrPolys = gFl.corrPolys || [], walls = gFl.walls;
        // When a floor explicitly maps public corridor polygons (>= 2), never string-pull a corridor-to-corridor shortcut
        // outside mapped corridors across unmapped atria, circular food-court islands, or back-of-shop voids!
        if (corrPolys.length >= 2 && aNd.kind === "corridor" && bNd.kind === "corridor") {
          const ptDistCorr = function (lon, lat) {
            let best = Infinity;
            for (let ci = 0; ci < corrPolys.length; ci++) {
              const cp = corrPolys[ci];
              if (lon >= cp.minX && lon <= cp.maxX && lat >= cp.minY && lat <= cp.maxY && ptInPolyRing(lon, lat, cp.poly)) return 0;
              const dm = distPtToPolyRingM(lon, lat, cp.poly);
              if (dm < best) best = dm;
            }
            return best;
          };
          if (ptDistCorr(aNd.lon, aNd.lat) <= 1.5 && ptDistCorr(bNd.lon, bNd.lat) <= 1.5) {
            for (let si = 1; si <= 5; si++) {
              const t = si / 6;
              if (ptDistCorr(aNd.lon + (bNd.lon - aNd.lon) * t, aNd.lat + (bNd.lat - aNd.lat) * t) > 3.5) return false;
            }
          }
        }
        if (shells.length) {
          const aIn = shells.some(function (sh) { return ptInPolyRing(aNd.lon, aNd.lat, sh); });
          const bIn = shells.some(function (sh) { return ptInPolyRing(bNd.lon, bNd.lat, sh); });
          if (aIn && bIn) {
            for (let si = 1; si <= 9; si++) {
              const t = si / 10;
              const sLon = aNd.lon + (bNd.lon - aNd.lon) * t;
              const sLat = aNd.lat + (bNd.lat - aNd.lat) * t;
              if (!shells.some(function (sh) { return ptInPolyRing(sLon, sLat, sh); })) {
                // Euclidean boomerang retrace theorem: if collapsing a >=145 deg backtrack and this out-of-shell
                // point lies <= 6 m from the ALREADY-WALKED segments a->c or c->b, we enter zero new exterior space!
                if (allowBoomerangRetrace) {
                  const dWalked = Math.min(
                    distPtToSegM(sLon, sLat, aNd.lon, aNd.lat, cNd.lon, cNd.lat),
                    distPtToSegM(sLon, sLat, cNd.lon, cNd.lat, bNd.lon, bNd.lat)
                  );
                  if (dWalked <= 6.0) continue;
                }
                return false;
              }
            }
          }
        }
        if (walls.length) {
          let aWallIdx = -1, bWallIdx = -1;
          for (let wi = 0; wi < walls.length; wi++) {
            const w = walls[wi];
            if (aWallIdx < 0 && aNd.lon >= w.minX && aNd.lon <= w.maxX && aNd.lat >= w.minY && aNd.lat <= w.maxY && ptInPolyRing(aNd.lon, aNd.lat, w.poly)) aWallIdx = wi;
            if (bWallIdx < 0 && bNd.lon >= w.minX && bNd.lon <= w.maxX && bNd.lat >= w.minY && bNd.lat <= w.maxY && ptInPolyRing(bNd.lon, bNd.lat, w.poly)) bWallIdx = wi;
          }
          // Never directly bridge two distinct real shop/room polygons without stepping into the concourse
          if (aWallIdx >= 0 && bWallIdx >= 0 && aWallIdx !== bWallIdx) return false;
          const sMinX = Math.min(aNd.lon, bNd.lon), sMaxX = Math.max(aNd.lon, bNd.lon);
          const sMinY = Math.min(aNd.lat, bNd.lat), sMaxY = Math.max(aNd.lat, bNd.lat);
          for (let wi = 0; wi < walls.length; wi++) {
            const w = walls[wi];
            if (sMaxX < w.minX || sMinX > w.maxX || sMaxY < w.minY || sMinY > w.maxY) continue;
            if (wi === aWallIdx && wi === bWallIdx) continue;
            if (wi === aWallIdx) {
              const newEdge = crossedEdgeIdx(aNd.lon, aNd.lat, bNd.lon, bNd.lat, w.poly);
              const origEdge = crossedEdgeIdx(aNd.lon, aNd.lat, cNd.lon, cNd.lat, w.poly);
              const isOpenTransitA = /^(?:lift|elevator|escalator|stairs|ramp|entrance|gate|lobby|atrium|foyer)$/.test(String(aNd.kind || "").toLowerCase());
              if (relaxOwnStorefront) {
                const vx1 = cNd.lon - aNd.lon, vy1 = cNd.lat - aNd.lat;
                const vx2 = bNd.lon - aNd.lon, vy2 = bNd.lat - aNd.lat;
                if (newEdge < 0 || (!isOpenTransitA && (vx1 * vx2 + vy1 * vy2) <= 0)) return false;
              } else {
                if (origEdge < 0 || newEdge !== origEdge) return false;
                // Preserve a closed retail shop's front doorstep corridor unless shortcut stays within 45 deg of the front exit vector
                if (!isOpenTransitA && !allowBoomerangRetrace) {
                  const bOrig = bearingDeg(aNd.lat, aNd.lon, cNd.lat, cNd.lon);
                  const bNew = bearingDeg(aNd.lat, aNd.lon, bNd.lat, bNd.lon);
                  if (Math.abs(((bNew - bOrig + 540) % 360) - 180) > 45) return false;
                }
              }
              continue;
            }
            if (wi === bWallIdx) {
              const newEdge = crossedEdgeIdx(aNd.lon, aNd.lat, bNd.lon, bNd.lat, w.poly);
              const origEdge = crossedEdgeIdx(cB.lon, cB.lat, bNd.lon, bNd.lat, w.poly);
              const isOpenTransitB = /^(?:lift|elevator|escalator|stairs|ramp|entrance|gate|lobby|atrium|foyer)$/.test(String(bNd.kind || "").toLowerCase());
              if (relaxOwnStorefront) {
                const vx1 = cB.lon - bNd.lon, vy1 = cB.lat - bNd.lat;
                const vx2 = aNd.lon - bNd.lon, vy2 = aNd.lat - bNd.lat;
                if (newEdge < 0 || (!isOpenTransitB && (vx1 * vx2 + vy1 * vy2) <= 0)) return false;
              } else {
                if (origEdge < 0 || newEdge !== origEdge) return false;
                if (!isOpenTransitB && !allowBoomerangRetrace) {
                  const bOrig = bearingDeg(bNd.lat, bNd.lon, cB.lat, cB.lon);
                  const bNew = bearingDeg(bNd.lat, bNd.lon, aNd.lat, aNd.lon);
                  if (Math.abs(((bNew - bOrig + 540) % 360) - 180) > 45) return false;
                }
              }
              continue;
            }
            for (let si = 1; si <= 9; si++) {
              const t = si / 10;
              if (ptInPolyRing(aNd.lon + (bNd.lon - aNd.lon) * t, aNd.lat + (bNd.lat - aNd.lat) * t, w.poly)) return false;
            }
            for (let pi = 0; pi < w.poly.length - 1; pi++) {
              if (segsCross2D(aNd.lon, aNd.lat, bNd.lon, bNd.lat, w.poly[pi][0], w.poly[pi][1], w.poly[pi + 1][0], w.poly[pi + 1][1])) return false;
            }
          }
        }
        return true;
      };
      const accRank = function (a) {
        if (!a || !a.state) return 1;
        if (a.state === "blocked") return 0;
        if (a.state === "unknown") return 1;
        if (a.state === "inferred_step_free") return 2;
        if (a.state === "verified_step_free") return 3;
        return 1;
      };
      const weakestAcc = function (list) {
        let best = null, bestR = Infinity;
        for (let ai = 0; ai < list.length; ai++) {
          const item = list[ai];
          if (!item) continue;
          const r = accRank(item);
          if (r < bestR) { bestR = r; best = item; }
        }
        return best;
      };
      // Direction-symmetric single-hop pulling: always collapse the highest-saving shortcut first
      // so A->B and B->A collapse nodes in the exact same order (eliminates Doha 126 m vs 41 m U-turn asymmetry!).
      let pulled = true, pullGuard = 24;
      while (pulled && pullGuard-- > 0 && pathIds.length >= 3) {
        pulled = false;
        let bestPull = null;
        for (let k = 1; k < pathIds.length - 1; k++) {
          const aNd = nodeMap[pathIds[k - 1]], cNd = nodeMap[pathIds[k]], bNd = nodeMap[pathIds[k + 1]];
          const e1 = pathEdges[k - 1], e2 = pathEdges[k];
          if (!aNd || !cNd || !bNd || !e1 || !e2) continue;
          if (cNd.kind !== "corridor") continue;
          if (e1.type !== "corridor" || e2.type !== "corridor" || e1.kind === "skybridge" || e2.kind === "skybridge") continue;
          if (e1.environment === "outdoor" || e2.environment === "outdoor") continue;
          if (e1.unverifiedConnector || e2.unverifiedConnector) continue;
          if (aNd.floor !== cNd.floor || cNd.floor !== bNd.floor) continue;
          const dDirect = haversineMeters(aNd.lat, aNd.lon, bNd.lat, bNd.lon);
          const dVia = haversineMeters(aNd.lat, aNd.lon, cNd.lat, cNd.lon) + haversineMeters(cNd.lat, cNd.lon, bNd.lat, bNd.lon);
          const isSynC = Boolean(cNd.synthetic || /^syn_c_|^hub_|^bend_c_|^tj_/i.test(String(cNd.id || "")));
          let isSharpHairpin = false;
          let turnAbsVal = 0;
          if (dDirect <= 115 && dVia > dDirect * 1.18) {
            const b1 = bearingDeg(aNd.lat, aNd.lon, cNd.lat, cNd.lon);
            const b2 = bearingDeg(cNd.lat, cNd.lon, bNd.lat, bNd.lon);
            turnAbsVal = Math.abs(((b2 - b1 + 540) % 360) - 180);
            if (turnAbsVal >= 105) isSharpHairpin = true;
          }
          if (!isSynC && !isSharpHairpin) continue;
          const isFloorEndK = (k === 1 || k === pathIds.length - 2 ||
            (k >= 2 && pathEdges[k - 2] && pathEdges[k - 2].crossesFloor) ||
            (k + 1 < pathEdges.length && pathEdges[k + 1] && pathEdges[k + 1].crossesFloor));
          const isEndHairpin = Boolean(isSharpHairpin && turnAbsVal >= 135 && isFloorEndK && dVia > dDirect * 1.32);
          const isBoomerang = Boolean(turnAbsVal >= 145 && dVia >= dDirect * 1.55);
          if (dDirect <= 115 && dDirect <= dVia + 0.5 && canShortcutSynCorr(aNd, bNd, cNd, isEndHairpin, isBoomerang)) {
            const saving = dVia - dDirect;
            const tieKey = aNd.id < bNd.id ? (aNd.id + "|" + cNd.id + "|" + bNd.id) : (bNd.id + "|" + cNd.id + "|" + aNd.id);
            if (!bestPull || saving > bestPull.saving + 0.05 || (Math.abs(saving - bestPull.saving) <= 0.05 && tieKey < bestPull.tieKey)) {
              bestPull = { k: k, bNd: bNd, e1: e1, e2: e2, dDirect: dDirect, saving: saving, tieKey: tieKey };
            }
          }
        }
        if (bestPull) {
          pathIds.splice(bestPull.k, 1);
          pathEdges.splice(bestPull.k - 1, 2, Object.assign({}, bestPull.e1, {
            to: bestPull.bNd.id,
            meters: bestPull.dDirect,
            unverifiedBridge: Boolean(bestPull.e1.unverifiedBridge || bestPull.e2.unverifiedBridge),
            inferredShaft: Boolean(bestPull.e1.inferredShaft || bestPull.e2.inferredShaft),
            acc: weakestAcc([bestPull.e1.acc, bestPull.e2.acc])
          }));
          pulled = true;
        }
      }
      // Multi-hop wall- & shell-safe loop/pretzel pulling (span 2..5), also direction-symmetric by largest saving:
      let multiPulled = true, multiGuard = 12;
      while (multiPulled && multiGuard-- > 0 && pathIds.length >= 4) {
        multiPulled = false;
        let bestMulti = null;
        for (let i = 0; i < pathIds.length - 3; i++) {
          const aNd = nodeMap[pathIds[i]];
          if (!aNd) continue;
          const maxJ = Math.min(pathIds.length - 1, i + 5);
          for (let j = maxJ; j >= i + 2; j--) {
            const bNd = nodeMap[pathIds[j]];
            if (!bNd || aNd.floor !== bNd.floor) continue;
            let allCleanCorr = true, dVia = 0, maxTurnAbs = 0, cumTurnAbs = 0, anyUnvBridge = false, anyInfShaft = false;
            const sliceAccs = [];
            for (let m = i; m < j; m++) {
              const nm = nodeMap[pathIds[m]], nm2 = nodeMap[pathIds[m + 1]], em = pathEdges[m];
              if (!nm || !nm2 || !em || nm.floor !== aNd.floor || nm2.floor !== aNd.floor) { allCleanCorr = false; break; }
              if (m > i && nm.kind !== "corridor") { allCleanCorr = false; break; }
              if (em.type !== "corridor" || em.kind === "skybridge" || em.unverifiedConnector || em.environment === "outdoor") { allCleanCorr = false; break; }
              if (em.acc) sliceAccs.push(em.acc);
              if (em.unverifiedBridge) anyUnvBridge = true;
              if (em.inferredShaft) anyInfShaft = true;
              dVia += haversineMeters(nm.lat, nm.lon, nm2.lat, nm2.lon);
              if (m > i) {
                const nmPrev = nodeMap[pathIds[m - 1]];
                const b1 = bearingDeg(nmPrev.lat, nmPrev.lon, nm.lat, nm.lon);
                const b2 = bearingDeg(nm.lat, nm.lon, nm2.lat, nm2.lon);
                const tAbs = Math.abs(((b2 - b1 + 540) % 360) - 180);
                if (tAbs > maxTurnAbs) maxTurnAbs = tAbs;
                cumTurnAbs += tAbs;
              }
            }
            if (!allCleanCorr) continue;
            // Only collapse genuine pretzel/triangle/hairpin loops (sharp >=95° bend or >=155° cumulative turn), preserving smooth curved corridor skeletons!
            const dDirect = haversineMeters(aNd.lat, aNd.lon, bNd.lat, bNd.lon);
            if (dDirect <= 75 && (maxTurnAbs >= 95 || cumTurnAbs >= 155) && dVia > dDirect * 1.25 && (dVia - dDirect) >= 7) {
              const isSegBoundary = Boolean(
                i === 0 || (i > 0 && pathEdges[i - 1] && pathEdges[i - 1].crossesFloor) ||
                j === pathIds.length - 1 || (j < pathEdges.length && pathEdges[j] && pathEdges[j].crossesFloor)
              );
              const relaxEnd = Boolean(isSegBoundary && dDirect <= 24 && dVia > dDirect * 1.32);
              if (canShortcutSynCorr(aNd, bNd, nodeMap[pathIds[i + 1]], relaxEnd, false, nodeMap[pathIds[j - 1]])) {
                const saving = dVia - dDirect;
                const tieKey = aNd.id < bNd.id ? (aNd.id + "|" + bNd.id) : (bNd.id + "|" + aNd.id);
                if (!bestMulti || saving > bestMulti.saving + 0.05 || (Math.abs(saving - bestMulti.saving) <= 0.05 && tieKey < bestMulti.tieKey)) {
                  bestMulti = { i: i, j: j, bNd: bNd, dDirect: dDirect, saving: saving, tieKey: tieKey, acc: weakestAcc(sliceAccs), anyUnvBridge: anyUnvBridge, anyInfShaft: anyInfShaft };
                }
              }
            }
          }
        }
        if (bestMulti) {
          const eFirst = pathEdges[bestMulti.i];
          pathIds.splice(bestMulti.i + 1, bestMulti.j - bestMulti.i - 1);
          pathEdges.splice(bestMulti.i, bestMulti.j - bestMulti.i, Object.assign({}, eFirst, {
            to: bestMulti.bNd.id,
            meters: bestMulti.dDirect,
            unverifiedBridge: bestMulti.anyUnvBridge,
            inferredShaft: bestMulti.anyInfShaft,
            acc: bestMulti.acc || eFirst.acc
          }));
          multiPulled = true;
        }
      }
    }

    const pulledMeters = pathEdges.reduce(function (t, ed) { return t + ed.meters; }, 0);
    return {
      pathIds: pathIds, pathEdges: pathEdges, rawPathIds: rawPathIds, usedWallFallback: usedWallFallback, bestEndCost: bestEndCost, tuple: bestEndTuple,
      rank: [bestEndTuple[0], bestEndTuple[1], bestEndTuple[2], bestEndTuple[3] - rawMeters + pulledMeters]
    };
    };
    let found = findMazePath(startSnap.node, endSnap.node, adj);
    if (!found) {
      return {
        ok: false,
        stepFree: stepFree,
        hasStaticBlock: hasStaticBlock,
        error: stepFree
          ? "No accessible step-free path available (check if a lift is blocked or out of service)."
          : "No walkable corridor path connects these two venue nodes."
      };
    }
    // Turn costs and path shortening depend on the order in which the graph is explored, so also search backwards from the
    // destination and keep the better path. A -> B and B -> A then compare the same candidates. The backward search follows
    // every link against its direction, at the cost of the forward direction, so one-way links stay valid.
    if (found.pathIds.length >= 3) {
      const adjBack = Object.create(null);
      for (const id in adj) {
        for (let ai = 0; ai < adj[id].length; ai++) {
          const lk = adj[id][ai];
          (adjBack[lk.to] || (adjBack[lk.to] = [])).push(Object.assign({}, lk, { to: id }));
        }
      }
      const back = findMazePath(endSnap.node, startSnap.node, adjBack);
      if (back && cmpCostTuple(back.rank, found.rank) < 0) {
        const revIds = back.pathIds.slice().reverse();
        back.pathEdges = back.pathEdges.slice().reverse().map(function (ed, ei) { return Object.assign({}, ed, { to: revIds[ei + 1] }); });
        back.pathIds = revIds;
        back.rawPathIds = back.rawPathIds.slice().reverse();
        found = back;
      }
    }
    const pathIds = found.pathIds, pathEdges = found.pathEdges, rawPathIds = found.rawPathIds, bestEndCost = found.bestEndCost;
    let usedWallFallback = found.usedWallFallback;

    const customFloorShortMap = Object.create(null);
    if (Array.isArray(opts.indoorFloors)) {
      for (let fi = 0; fi < opts.indoorFloors.length; fi++) {
        const fo = opts.indoorFloors[fi];
        if (fo && fo.floor && fo.shortLabel && String(fo.shortLabel).trim().length <= 5) {
          customFloorShortMap[String(fo.floor).trim().toUpperCase()] = String(fo.shortLabel).trim().toUpperCase();
        }
      }
    }
    const shortFloorDisp = function (flStr) {
      const s = String(flStr || "U0").trim().toUpperCase();
      if (customFloorShortMap[s]) return customFloorShortMap[s];
      if (s === "U0" || s === "G" || s === "0") return "G";
      if (s === "U0.5") return "M";
      if (s === "D0.5") return "LG";
      if (s.charAt(0) === "U") return s.slice(1);
      if (s.charAt(0) === "D") return "B" + s.slice(1);
      return s;
    };
    const steps = [];
    let rawTotalMeters = 0;
    let prevBearing = null;
    for (let i = 0; i < pathIds.length - 1; i++) {
      const a = nodeMap[pathIds[i]], b = nodeMap[pathIds[i + 1]], edge = pathEdges[i];
      rawTotalMeters += edge.meters;
      const segHorizM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
      const brg = segHorizM >= 1.5 ? bearingDeg(a.lat, a.lon, b.lat, b.lon) : (prevBearing !== null ? prevBearing : 0);
      let instruction = "";
      let icon = "⬆️";
      if (edge.type === "lift" || edge.type === "stairs" || edge.type === "escalator") {
        const aDecFl = Object.assign({}, a.dec, { floor: a.floor || a.dec.floor || "U0" });
        const bDecFl = Object.assign({}, b.dec, { floor: b.floor || b.dec.floor || "U0" });
        const navV = navigate3D(aDecFl, bDecFl, opts);
        icon = navV.verticalAction === "up" ? "▲" : (navV.verticalAction === "down" ? "▼" : "↕");
        const modeName = edge.unverifiedConnector ? "floor access (follow on-site signs)" : (edge.type === "lift" ? "Lift" : (edge.type === "escalator" ? "Escalator" : "Stairs"));
        const vertAct = (navV.verticalAction === "up" || navV.verticalAction === "down")
          ? String(navV.verticalHeadline || "").toLowerCase().replace(/^go\s+/, "")
          : "";
        const connLbl = edge.unverifiedConnector ? modeName : (edge.label || modeName);
        instruction = "Take " + connLbl + (vertAct ? (" " + vertAct) : "") + " (" + shortFloorDisp(a.floor) + " → " + shortFloorDisp(b.floor) + ")";
        prevBearing = null; // Reset corridor heading after vertical transition
      } else {
        const turn = (prevBearing !== null && segHorizM >= 1.5) ? computeRelativeTurn(prevBearing, brg) : null;
        icon = turn ? turn.arrow : "🚶";
        const turnPrefix = turn && turn.action !== "straight" ? (turn.headline + " and walk ") : "Walk ";
        const isSkyEdge = edge.kind === "skybridge" || edge.type === "skybridge";
        const viaCue = (isSkyEdge && edge.label) ? (" via " + edge.label) : "";
        instruction = turnPrefix + formatDist(edge.meters, opts.units) + viaCue + " to " + (b.label || b.dec.spot || b.id) +
          (edge.type === "ramp" ? " (Step-free ramp)" : "");
        if (segHorizM >= 1.5) prevBearing = brg;
      }
      steps.push({
        index: i + 1,
        fromId: a.id, toId: b.id,
        fromCode: a.code, toCode: b.code,
        fromLabel: a.label || a.id, toLabel: b.label || b.id,
        fromFloor: a.floor, toFloor: b.floor,
        edgeType: edge.type,
        edgeKind: edge.kind || "",
        edgeEnv: edge.environment || "",
        unverifiedConnector: Boolean(edge.unverifiedConnector),
        label: edge.label || "",
        meters: Math.round(edge.meters * 10) / 10,
        bearing: Math.round(brg),
        icon: icon,
        instruction: instruction
      });
    }

    const totalMeters = Math.round(rawTotalMeters);
    const totalSteps = Math.max(1, Math.round(totalMeters / 0.72));
    const spokenSummary = (stepFree ? "Accessible step-free route: " : "Indoor maze route: ") +
      steps.map(function (st) { return "Step " + st.index + ", " + st.instruction + "."; }).join(" ");

    const unconfirmedStops = [];
    const usedLiftIds = [];
    const usedLiftLabels = [];
    const usedEscalatorIds = [];
    const usedEscalatorLabels = [];
    let hasRamp = false;
    for (let i = 0; i < pathIds.length; i++) {
      const nd = nodeMap[pathIds[i]];
      if (!nd) continue;
      if (nd.kind === "ramp") hasRamp = true;
      if (stepFree && (nd.kind === "entrance" || nd.kind === "gate" || nd.kind === "lift" || nd.kind === "ramp")) {
        if (nd._acc && nd._acc.state !== "verified_step_free") {
          const lb = nd.label || nd.id;
          if (unconfirmedStops.indexOf(lb) < 0) unconfirmedStops.push(lb);
        }
      }
    }
    let usedUnverifiedBridge = false;
    let usedInferredShaft = false;
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const ed = pathEdges[i];
      const aNd = nodeMap[pathIds[i]], bNd = nodeMap[pathIds[i + 1]];
      if (ed && ed.type === "ramp") hasRamp = true;
      if (ed && ed.unverifiedBridge) usedUnverifiedBridge = true;
      if (ed && ed.inferredShaft) usedInferredShaft = true;
      // Post-check: if any remaining same-floor indoor segment crosses an intermediate mapped room polygon, flag approximate path
      if (!usedWallFallback && aNd && bNd && ed && aNd.floor === bNd.floor && ed.environment !== "outdoor" && geomByFl[aNd.floor] && geomByFl[aNd.floor].walls.length) {
        const segD = haversineMeters(aNd.lat, aNd.lon, bNd.lat, bNd.lon);
        if (segD >= 6) {
          const flW = geomByFl[aNd.floor].walls;
          const sMinX = Math.min(aNd.lon, bNd.lon), sMaxX = Math.max(aNd.lon, bNd.lon);
          const sMinY = Math.min(aNd.lat, bNd.lat), sMaxY = Math.max(aNd.lat, bNd.lat);
          for (let wi = 0; wi < flW.length; wi++) {
            if (startEndOwnWalls[aNd.floor + "|" + wi]) continue;
            const w = flW[wi];
            if (sMaxX < w.minX || sMinX > w.maxX || sMaxY < w.minY || sMinY > w.maxY) continue;
            const aIn = aNd.lon >= w.minX && aNd.lon <= w.maxX && aNd.lat >= w.minY && aNd.lat <= w.maxY && ptInPolyRing(aNd.lon, aNd.lat, w.poly);
            const bIn = bNd.lon >= w.minX && bNd.lon <= w.maxX && bNd.lat >= w.minY && bNd.lat <= w.maxY && ptInPolyRing(bNd.lon, bNd.lat, w.poly);
            if (aIn || bIn) continue;
            if (segCutsRoom(aNd, bNd, w.poly, segD)) { usedWallFallback = true; break; }
          }
        }
      }
      // Only record lifts/escalators that were ACTUALLY traversed via vertical edges (never flat corridor pass-throughs)
      if (st.edgeType === "lift") {
        [aNd, bNd].forEach(function (vNd) {
          if (!vNd) return;
          if (usedLiftIds.indexOf(vNd.id) < 0) usedLiftIds.push(vNd.id);
          const baseLbl = String(vNd.label || (ed && ed.label) || vNd.id).replace(/\s*\([^)]*\)\s*$/, "").trim();
          if (baseLbl && usedLiftLabels.indexOf(baseLbl) < 0) usedLiftLabels.push(baseLbl);
        });
      } else if (st.edgeType === "escalator") {
        [aNd, bNd].forEach(function (vNd) {
          if (!vNd) return;
          if (usedEscalatorIds.indexOf(vNd.id) < 0) usedEscalatorIds.push(vNd.id);
          const baseLbl = String(vNd.label || (ed && ed.label) || vNd.id).replace(/\s*\([^)]*\)\s*$/, "").trim();
          if (baseLbl && usedEscalatorLabels.indexOf(baseLbl) < 0) usedEscalatorLabels.push(baseLbl);
        });
      }
      if (stepFree && ed && ((ed.acc && ed.acc.state !== "verified_step_free") || ed.unverifiedBridge || ed.inferredShaft)) {
        const lb = ed.label || steps[i].toLabel || (ed.unverifiedBridge ? "Unverified walkway" : "Lift");
        if (lb && unconfirmedStops.indexOf(lb) < 0) unconfirmedStops.push(lb);
      }
    }
    // Check BOTH start and destination for non-step-free status (never award "Verified Step-Free" if either endpoint has steps!)
    let startNotStepFreeWarn = "";
    if (stepFree && startSnap && startSnap.node && startSnap.node._acc && startSnap.node._acc.state === "blocked") {
      const startLb = startSnap.node.label || startSnap.node.id;
      if (startLb && unconfirmedStops.indexOf(startLb) < 0) unconfirmedStops.push(startLb);
      startNotStepFreeWarn = "⚠ Starting point (" + startLb + ") is marked not step-free.";
    }
    let endNotStepFreeWarn = "";
    if (stepFree && endSnap && endSnap.node && endSnap.node._acc && endSnap.node._acc.state === "blocked") {
      const endLb = endSnap.node.label || endSnap.node.id;
      if (endLb && unconfirmedStops.indexOf(endLb) < 0) unconfirmedStops.push(endLb);
      endNotStepFreeWarn = "⚠ Destination (" + endLb + ") is marked not step-free.";
    }
    let wrongFloorWarn = "";
    if (endSnap && endSnap.wrongFloor) {
      wrongFloorWarn = "⚠ Destination floor (" + shortFloorDisp(endSnap.requestedFloor) + ") is not mapped on this indoor graph — route ends on floor " + shortFloorDisp(endSnap.node.floor) + ".";
      if (stepFree && unconfirmedStops.indexOf("Unmapped floor " + shortFloorDisp(endSnap.requestedFloor)) < 0) {
        unconfirmedStops.push("Unmapped floor " + shortFloorDisp(endSnap.requestedFloor));
      }
    } else if (startSnap && startSnap.wrongFloor) {
      wrongFloorWarn = "⚠ Starting floor (" + shortFloorDisp(startSnap.requestedFloor) + ") is not mapped on this indoor graph — route starts on floor " + shortFloorDisp(startSnap.node.floor) + ".";
      if (stepFree && unconfirmedStops.indexOf("Unmapped floor " + shortFloorDisp(startSnap.requestedFloor)) < 0) {
        unconfirmedStops.push("Unmapped floor " + shortFloorDisp(startSnap.requestedFloor));
      }
    }
    if (stepFree && usedWallFallback && unconfirmedStops.indexOf("Approximate indoor path") < 0) {
      unconfirmedStops.push("Approximate indoor path");
    }
    const emergExitWarn = targetIsEmergencyExit
      ? "⚠ Alarmed emergency exit — emergency use only. In an emergency, follow physical illuminated exit signs & alarms; do NOT use lifts."
      : "";
    const mazeWarnings = [];
    if (emergencyMode === "fire_evacuation") {
      mazeWarnings.push("🚨 Fire evacuation active — all lifts disabled. Follow illuminated physical exit signs and venue staff immediately.");
    } else if (emergencyMode === "lockdown") {
      mazeWarnings.push("🚨 SECURITY LOCKDOWN ACTIVE — Shelter in place and follow venue staff or police instructions immediately. Exterior exits are blocked.");
    } else if (emergencyMode === "hazard") {
      mazeWarnings.push("⚠ ACTIVE VENUE HAZARD ALERT — Follow on-site safety signs and venue staff instructions.");
    } else if (disableAllLifts) {
      mazeWarnings.push("⚠ All lifts are currently disabled venue-wide.");
    }
    if (emergExitWarn) mazeWarnings.push(emergExitWarn);
    if (startNotStepFreeWarn) mazeWarnings.push(startNotStepFreeWarn);
    if (endNotStepFreeWarn) mazeWarnings.push(endNotStepFreeWarn);
    if (wrongFloorWarn) mazeWarnings.push(wrongFloorWarn);
    if (usedUnverifiedBridge) mazeWarnings.push("⚠ Route includes an unverified walkway — follow on-site signs.");
    if (usedWallFallback) mazeWarnings.push("Approximate indoor path — follow on-site corridor signs.");
    const accStatus = !stepFree ? "standard" : ((unconfirmedStops.length || usedWallFallback || usedUnverifiedBridge || usedInferredShaft || (endSnap && endSnap.wrongFloor) || (startSnap && startSnap.wrongFloor)) ? "partial_unconfirmed" : "verified_step_free");
    const accBadge = !stepFree ? "" : (accStatus !== "verified_step_free"
      ? ("⚠ Step-Free Unconfirmed at " + (unconfirmedStops[0] || "route") + " — verify on arrival")
      : "✓ Verified Step-Free");

    return {
      ok: true,
      venueName: graph.name || "Indoor Venue",
      stepFree: stepFree,
      nodeIds: pathIds,
      rawNodeIds: rawPathIds,
      nodes: pathIds.map(function (id) { return { id: id, code: nodeMap[id].code, label: nodeMap[id].label, floor: nodeMap[id].floor, kind: nodeMap[id].kind, lat: nodeMap[id].lat, lon: nodeMap[id].lon, accessibility: nodeMap[id].accessibility || null, accState: nodeMap[id]._acc ? nodeMap[id]._acc.state : "unknown" }; }),
      steps: steps,
      totalMeters: totalMeters,
      totalSteps: totalSteps,
      costTuple: found.tuple.slice(),
      effectiveCost: Math.round(bestEndCost),
      spokenSummary: spokenSummary,
      startSnapMeters: Math.round(startSnap.snapMeters),
      endSnapMeters: Math.round(endSnap.snapMeters),
      startWrongFloor: Boolean(startSnap && startSnap.wrongFloor),
      endWrongFloor: Boolean(endSnap && endSnap.wrongFloor),
      requestedStartFloor: startSnap ? startSnap.requestedFloor : "",
      requestedEndFloor: endSnap ? endSnap.requestedFloor : "",
      accessibilityStatus: accStatus,
      accessibilityBadge: accBadge,
      unconfirmedStops: unconfirmedStops,
      usedLiftIds: usedLiftIds,
      usedLiftLabels: usedLiftLabels,
      usedEscalatorIds: usedEscalatorIds,
      usedEscalatorLabels: usedEscalatorLabels,
      usesRamp: hasRamp,
      usedWallFallback: usedWallFallback,
      usedUnverifiedBridge: usedUnverifiedBridge,
      usedInferredShaft: usedInferredShaft,
      hasStaticBlock: hasStaticBlock,
      warning: mazeWarnings.join(" ")
    };
  }

  // Dynamic 3-Tier Optimal Area / Campus Router (100% Offline, < 1 ms):
  //   Tier 1: Official/cached Campus Corridor A* Graph (solveVenueMaze) when covering origin & target
  //   Tier 2: Zero-Graph Smart Connector Routing (auto-selects closest building Entrance + optimal Lift/Stairs from Area Directory spots)
  //   Tier 3: Direct 3D Vector Fallback (navigate3D)
  function computeOptimalAreaRoute(fromInput, targetInput, directorySpots, options) {
    const opts = options || {};
    const units = opts.units || "metric";
    const stepFree = Boolean(opts.stepFree);
    const includeUnreviewed = Boolean(opts.includeUnreviewedConnectors);
    const maxGraphSnapM = (isFinite(opts.maxGraphSnapM) && opts.maxGraphSnapM > 0) ? opts.maxGraphSnapM : 45;
    const entThreshM = (isFinite(opts.outdoorEntranceThresholdM) && opts.outdoorEntranceThresholdM > 0) ? opts.outdoorEntranceThresholdM : 25;
    const spots = Array.isArray(directorySpots) ? directorySpots : [];

    function normBldg(s) {
      return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
    }
    function decodeStopInput(inp, fallbackLabel) {
      if (!inp) return null;
      if (typeof inp === "string") {
        try {
          const d = decode(inp);
          return { dec: d, code: d.code, lat: d.lat, lon: d.lon, floor: d.floor || "", spot: d.spot || "", label: d.spot || fallbackLabel || d.code, building: "", category: "" };
        } catch (e) { return null; }
      }
      if (typeof inp === "object") {
        let d = null;
        if (inp.code) {
          try { d = decode(inp.code); } catch (e) { return null; }
          // Honor explicit caller floor override (e.g. floor: "" clearing a stale indoor floor suffix on an outdoor pin!)
          if (d && inp.floor !== undefined) {
            const wantFl = String(inp.floor || "").trim();
            const curFl = String(d.floor || "").trim();
            if (wantFl !== curFl) {
              try {
                const reEnc = encode(d.lat, d.lon, { floor: wantFl, spot: inp.spot !== undefined ? String(inp.spot || "") : (d.spot || "") });
                d = decode(reEnc.code);
              } catch (_) {}
            }
          }
        } else if (isFinite(inp.lat) && isFinite(inp.lon)) {
          try {
            const enc = encode(inp.lat, inp.lon, { floor: inp.floor || "", spot: inp.spot || "" });
            d = decode(enc.code);
          } catch (e) { return null; }
        }
        if (!d) return null;
        return {
          dec: d, code: d.code, lat: d.lat, lon: d.lon,
          floor: d.floor || "", spot: d.spot || "",
          label: inp.label || d.spot || fallbackLabel || d.code,
          building: inp.building || "", category: inp.category || ""
        };
      }
      return null;
    }

    const fromObj = decodeStopInput(fromInput, "Current Location");
    const targetObj = decodeStopInput(targetInput, "Destination");
    if (!fromObj || !targetObj) {
      return { ok: false, error: "Invalid origin or target IndoorStep for area routing." };
    }

    // Enrich origin & target metadata from directory spots when present
    const rcArea = (opts._routeCache && typeof opts._routeCache === "object") ? opts._routeCache : null;
    let decodedDir;
    let dirByCode = null;
    if (rcArea && rcArea.spotsRef === spots && Array.isArray(rcArea.decodedDir) && rcArea.dirByCode) {
      decodedDir = rcArea.decodedDir;
      dirByCode = rcArea.dirByCode;
      const tHit = dirByCode[targetObj.code];
      if (tHit) {
        if (!targetObj.building && tHit.building) targetObj.building = tHit.building;
        if (!targetObj.category && tHit.category) targetObj.category = tHit.category;
        if ((targetObj.label === targetObj.code || targetObj.label === targetObj.spot) && tHit.label) targetObj.label = tHit.label;
      }
      const fHit = dirByCode[fromObj.code];
      if (fHit) {
        if (!fromObj.building && fHit.building) fromObj.building = fHit.building;
        if (!fromObj.category && fHit.category) fromObj.category = fHit.category;
        if ((fromObj.label === fromObj.code || fromObj.label === fromObj.spot) && fHit.label) fromObj.label = fHit.label;
      }
    } else {
      decodedDir = [];
      dirByCode = rcArea ? Object.create(null) : null;
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        if (!sp || !sp.code) continue;
        let d;
        try { d = decode(sp.code); } catch (e) { continue; }
        const item = {
          id: sp.id || ("sp_" + i),
          code: d.code,
          origCode: sp.origCode || "",
          dec: d,
          lat: d.lat,
          lon: d.lon,
          floor: d.floor || "",
          spot: d.spot || "",
          label: sp.label || d.spot || d.code,
          building: sp.building || "",
          bldgNorm: normBldg(sp.building),
          category: String(sp.category || "other").toLowerCase(),
          accessibility: sp.accessibility,
          blocked: Boolean(sp.blocked),
          note: sp.note || "",
          portalDirection: sp.portalDirection ? String(sp.portalDirection).toLowerCase() : "",
          status: String(sp.status || "official").toLowerCase(),
          isOfficial: String(sp.status || "official").toLowerCase() === "official"
        };
        if (dirByCode && !dirByCode[item.code]) dirByCode[item.code] = item;
        if (item.code === targetObj.code) {
          if (!targetObj.building && item.building) targetObj.building = item.building;
          if (!targetObj.category && item.category) targetObj.category = item.category;
          if ((targetObj.label === targetObj.code || targetObj.label === targetObj.spot) && item.label) targetObj.label = item.label;
        }
        if (item.code === fromObj.code) {
          if (!fromObj.building && item.building) fromObj.building = item.building;
          if (!fromObj.category && item.category) fromObj.category = item.category;
          if ((fromObj.label === fromObj.code || fromObj.label === fromObj.spot) && item.label) fromObj.label = item.label;
        }
        decodedDir.push(item);
      }
      if (rcArea) {
        rcArea.spotsRef = spots;
        rcArea.decodedDir = decodedDir;
        rcArea.dirByCode = dirByCode;
      }
    }

    const directNav = navigate3D(fromObj.dec, targetObj.dec, { units: units });
    if (fromObj.code === targetObj.code) {
      return {
        ok: true, tier: 3, tierName: "arrived", methodLabel: "Already at Destination",
        stepFree: stepFree, totalMeters: 0, totalSteps: 0,
        stops: [{ code: targetObj.code, label: targetObj.label, floor: targetObj.floor, lat: targetObj.lat, lon: targetObj.lon, category: targetObj.category, role: "target" }],
        steps: [], viaConnectors: [], directNav: directNav,
        routeCode: targetObj.code, shareUrl: buildShareUrl(targetObj.dec),
        summary: "Arrived at " + targetObj.label
      };
    }

    function finalizeRoute(tier, tierName, methodLabel, rawStops, rawSteps, extra) {
      // Collapse consecutive duplicate stops AND drop matching zero-length steps so step[i] stays 1:1 aligned with stops[i] -> stops[i+1]!
      const stops = [];
      const stepsOut = [];
      const srcSteps = Array.isArray(rawSteps) ? rawSteps : [];
      for (let i = 0; i < rawStops.length; i++) {
        const st = rawStops[i];
        if (!st || !st.code) continue;
        if (stops.length && stops[stops.length - 1].code === st.code) {
          if (st.role === "target") stops[stops.length - 1] = Object.assign({}, stops[stops.length - 1], st);
          continue;
        }
        if (stops.length > 0 && (i - 1) >= 0 && (i - 1) < srcSteps.length) {
          stepsOut.push(srcSteps[i - 1]);
        }
        stops.push(st);
      }
      const alignedSteps = (stops.length >= 2 && stepsOut.length === stops.length - 1) ? stepsOut : srcSteps;
      let totalMeters = 0;
      for (let i = 0; i < alignedSteps.length; i++) totalMeters += (isFinite(alignedSteps[i].meters) ? alignedSteps[i].meters : 0);
      totalMeters = Math.round(totalMeters);
      const totalSteps = totalMeters > 0 ? Math.max(1, Math.round(totalMeters / 0.72)) : 0;
      const viaConnectors = stops.slice(1, -1).map(function (s) { return s.label || s.code; });
      const codes = stops.map(function (s) { return s.code; });
      let routeCode = codes.join(" -> ");
      let shareUrl = "";
      if (codes.length >= 2) {
        // Keep encoded route URL strictly within MAX_ROUTE_STOPS (50) for long multi-floor mega-mall/airport walks
        // while preserving all full-resolution stops/steps in the returned route object!
        let urlCodes = codes;
        if (urlCodes.length > MAX_ROUTE_STOPS) {
          const keyIdx = [0];
          for (let ci = 1; ci < stops.length - 1; ci++) {
            const r = stops[ci].role;
            const prevFl = stops[ci - 1].floor || "";
            const nextFl = stops[ci + 1].floor || "";
            if (r === "connector" || r === "entrance" || stops[ci].floor !== prevFl || stops[ci].floor !== nextFl) {
              keyIdx.push(ci);
            }
          }
          keyIdx.push(stops.length - 1);
          if (keyIdx.length <= MAX_ROUTE_STOPS) {
            urlCodes = keyIdx.map(function (idx) { return stops[idx].code; });
          } else {
            urlCodes = [codes[0], codes[codes.length - 1]];
          }
        }
        try {
          const built = buildRouteUrl(urlCodes, null, { units: units, note: targetObj.label });
          if (built && built.ok) { routeCode = built.routeCode; shareUrl = built.shareUrl; }
        } catch (e) {
          try {
            const fb = buildRouteUrl([codes[0], codes[codes.length - 1]], null, { units: units, note: targetObj.label });
            if (fb && fb.ok) { routeCode = fb.routeCode; shareUrl = fb.shareUrl; }
          } catch (e2) {}
        }
      } else {
        shareUrl = buildShareUrl(targetObj.dec);
      }
      const summary = viaConnectors.length
        ? (methodLabel + " (" + formatDist(totalMeters, units) + " · via " + viaConnectors.join(" → ") + ")")
        : (methodLabel + " (" + formatDist(totalMeters, units) + ")");
      return Object.assign({
        ok: true,
        tier: tier,
        tierName: tierName,
        methodLabel: methodLabel,
        stepFree: stepFree,
        totalMeters: totalMeters,
        totalSteps: totalSteps,
        stops: stops,
        steps: alignedSteps,
        viaConnectors: viaConnectors,
        directNav: directNav,
        routeCode: routeCode,
        shareUrl: shareUrl,
        summary: summary,
        warning: ""
      }, extra || {});
    }

    // --- TIER 1: Explicit Campus / Venue Corridor A* Graph (Direct OR Two-Phase Mega-Campus Macro+Micro!) ---
    const avoidNodes = Array.isArray(opts.avoidNodes) ? opts.avoidNodes.map(String) : [];
    const avoidCodes = Array.isArray(opts.avoidCodes) ? opts.avoidCodes.map(String) : [];
    const emergencyMode = String(opts.emergencyMode || "none").toLowerCase();
    const disableAllLifts = Boolean(opts.disableAllLifts || emergencyMode === "fire_evacuation");
    const skipLifts = Boolean(disableAllLifts || opts.avoidLiftsPreference);
    const avoidSet = Object.create(null);
    const addAvoidOpt = function (x) {
      const s = String(x || "").trim();
      if (!s) return;
      avoidSet[s] = true;
      avoidSet[s.toLowerCase()] = true;
    };
    avoidNodes.forEach(addAvoidOpt);
    avoidCodes.forEach(addAvoidOpt);
    const isItemInAvoidSet = function (obj) {
      if (!obj) return false;
      const ks = [obj.id, obj.code, obj.origCode, obj.label];
      for (let ki = 0; ki < ks.length; ki++) {
        const s = String(ks[ki] || "").trim();
        if (s && (avoidSet[s] || avoidSet[s.toLowerCase()])) return true;
      }
      return false;
    };

    const graphs = [];
    if (opts.venueGraph && Array.isArray(opts.venueGraph.nodes)) graphs.push(opts.venueGraph);
    if (Array.isArray(opts.venueGraphs)) {
      for (let i = 0; i < opts.venueGraphs.length; i++) {
        if (opts.venueGraphs[i] && Array.isArray(opts.venueGraphs[i].nodes)) graphs.push(opts.venueGraphs[i]);
      }
    }

    function expandGraphResult(g, res, prependOrigin, twoPhaseMeta) {
      const gStops = [];
      const gSteps = [];
      const firstNode = res.nodes[0];
      const lastNode = res.nodes[res.nodes.length - 1];
      const isTwoPhaseEntry = Boolean(twoPhaseMeta && twoPhaseMeta.direction !== "exit");
      const isTwoPhaseExit = Boolean(twoPhaseMeta && twoPhaseMeta.direction === "exit");
      if ((prependOrigin && isTwoPhaseEntry) || (!isTwoPhaseExit && fromObj.code !== firstNode.code && res.startSnapMeters > 6)) {
        gStops.push({ code: fromObj.code, label: fromObj.label, floor: isTwoPhaseEntry ? "" : fromObj.floor, lat: fromObj.lat, lon: fromObj.lon, category: fromObj.category, role: "origin" });
        const navIn = navigate3D(fromObj.dec, decode(firstNode.code), { units: units });
        gSteps.push({
          index: 1, fromCode: fromObj.code, toCode: firstNode.code,
          fromLabel: fromObj.label, toLabel: firstNode.label || firstNode.id,
          fromFloor: isTwoPhaseEntry ? "U0" : (fromObj.floor || "U0"), toFloor: firstNode.floor || "U0",
          edgeType: isTwoPhaseEntry ? "outdoor-approach" : "approach",
          edgeEnv: isTwoPhaseEntry ? "outdoor" : "",
          meters: Math.round(navIn.horizontalMeters), bearing: Math.round(navIn.bearing),
          icon: isTwoPhaseEntry ? "🗺️" : "🚶",
          instruction: (isTwoPhaseEntry ? "Outdoor Approach: Walk " : "Walk ") + formatDist(navIn.horizontalMeters, units) + " " + navIn.compassDirection + " to " + (firstNode.label || firstNode.id)
        });
      }
      const isVertType = function (et) { return et === "lift" || et === "elevator" || et === "stairs" || et === "steps" || et === "escalator"; };
      const vertBaseLbl = function (raw) {
        return String(raw || "")
          .replace(/\s*\([^)]*\)\s*/g, " ")
          .replace(/\b(?:floor|fl\.?|level|lvl\.?)\s*[a-z0-9.\-]+\b/gi, " ")
          .replace(/[^a-z0-9]+/gi, " ")
          .trim()
          .toLowerCase();
      };
      const vertFlNum = function (flStr) {
        const vi = parseVerticalInfo(flStr || "U0");
        return (vi && vi.kind === "floor") ? vi.signedValue : 0;
      };
      const keptNodeIdx = [0];
      const mergedSteps = [];
      let si = 0;
      while (si < res.steps.length) {
        const st = res.steps[si];
        if (isVertType(st.edgeType)) {
          let sj = si;
          const baseLbl0 = vertBaseLbl(st.label || st.fromLabel);
          const dir0 = Math.sign(vertFlNum(st.toFloor) - vertFlNum(st.fromFloor));
          const anchorNd0 = res.nodes[si];
          while (sj + 1 < res.steps.length && res.steps[sj + 1].edgeType === st.edgeType) {
            const nxtSt = res.steps[sj + 1];
            const dirN = Math.sign(vertFlNum(nxtSt.toFloor) - vertFlNum(nxtSt.fromFloor));
            if (dir0 !== 0 && dirN !== 0 && dirN !== dir0) break;
            const nxtLbl = vertBaseLbl(nxtSt.label || nxtSt.fromLabel);
            if (baseLbl0 && nxtLbl && baseLbl0 !== nxtLbl) break;
            const nxtFromNd = res.nodes[sj + 1];
            if (anchorNd0 && nxtFromNd && haversineMeters(anchorNd0.lat, anchorNd0.lon, nxtFromNd.lat, nxtFromNd.lon) > 8) break;
            sj++;
          }
          const endSt = res.steps[sj];
          const fromNd = res.nodes[si], toNd = res.nodes[sj + 1];
          const fromDecFl = Object.assign({}, decode(fromNd.code), { floor: fromNd.floor || "U0" });
          const toDecFl = Object.assign({}, decode(toNd.code), { floor: toNd.floor || "U0" });
          const navV = navigate3D(fromDecFl, toDecFl, { units: units });
          const customFlMap = Object.create(null);
          if (Array.isArray(opts.indoorFloors)) {
            for (let fi = 0; fi < opts.indoorFloors.length; fi++) {
              const fo = opts.indoorFloors[fi];
              if (fo && fo.floor && fo.shortLabel && String(fo.shortLabel).trim().length <= 5) {
                customFlMap[String(fo.floor).trim().toUpperCase()] = String(fo.shortLabel).trim().toUpperCase();
              }
            }
          }
          const fmtFl = function (flStr) {
            const s = String(flStr || "U0").trim().toUpperCase();
            if (customFlMap[s]) return customFlMap[s];
            if (s === "U0" || s === "G" || s === "0") return "G";
            if (s === "U0.5") return "M";
            if (s === "D0.5") return "LG";
            if (s.charAt(0) === "U") return s.slice(1);
            if (s.charAt(0) === "D") return "B" + s.slice(1);
            return s;
          };
          const isUnver = Boolean(st.unverifiedConnector || st.edgeKind === "unverified_connector");
          const modeName = isUnver ? "floor access (follow on-site signs)" : (st.edgeType === "lift" ? "Lift" : (st.edgeType === "escalator" ? "Escalator" : "Stairs"));
          const connLbl = isUnver ? modeName : (st.label || modeName);
          const vertAct = (navV.verticalAction === "up" || navV.verticalAction === "down")
            ? String(navV.verticalHeadline || "").toLowerCase().replace(/^go\s+/, "")
            : "";
          mergedSteps.push(Object.assign({}, st, {
            toId: endSt.toId, toCode: endSt.toCode, toLabel: endSt.toLabel, toFloor: endSt.toFloor,
            meters: res.steps.slice(si, sj + 1).reduce(function (a, x) { return a + (x.meters || 0); }, 0),
            icon: navV.verticalAction === "up" ? "▲" : (navV.verticalAction === "down" ? "▼" : "↕"),
            instruction: "Take " + connLbl + (vertAct ? (" " + vertAct) : "") + " (" + fmtFl(fromNd.floor) + " → " + fmtFl(toNd.floor) + ")"
          }));
          keptNodeIdx.push(sj + 1);
          si = sj + 1;
        } else {
          mergedSteps.push(st);
          keptNodeIdx.push(si + 1);
          si++;
        }
      }
      const indoorEntryIdx = gStops.length;
      for (let k = 0; k < keptNodeIdx.length; k++) {
        const idxN = keptNodeIdx[k];
        const nd = res.nodes[idxN];
        const role = (idxN === 0 && !gStops.length) ? "origin"
          : (!isTwoPhaseExit && idxN === res.nodes.length - 1 && nd.code === targetObj.code) ? "target"
          : (nd.kind === "lift" || nd.kind === "elevator" || nd.kind === "stairs" || nd.kind === "steps" || nd.kind === "escalator" || nd.kind === "ramp") ? "connector"
          : (nd.kind === "entrance" || nd.kind === "gate" || nd.kind === "doorway" || nd.kind === "door") ? "entrance" : "waypoint";
        gStops.push({ code: nd.code, label: nd.label || nd.id, floor: nd.floor || "", lat: nd.lat, lon: nd.lon, category: nd.kind || "", role: role, accState: nd.accState || "unknown" });
      }
      for (let i = 0; i < mergedSteps.length; i++) {
        gSteps.push(Object.assign({}, mergedSteps[i], { index: gSteps.length + 1 }));
      }
      if (isTwoPhaseExit || (!res.endWrongFloor && targetObj.code !== lastNode.code && res.endSnapMeters > 6)) {
        const navOut = navigate3D(decode(lastNode.code), targetObj.dec, { units: units });
        gStops.push({ code: targetObj.code, label: targetObj.label, floor: isTwoPhaseExit ? "" : targetObj.floor, lat: targetObj.lat, lon: targetObj.lon, category: targetObj.category, role: "target" });
        gSteps.push({
          index: gSteps.length + 1, fromCode: lastNode.code, toCode: targetObj.code,
          fromLabel: lastNode.label || lastNode.id, toLabel: targetObj.label,
          fromFloor: lastNode.floor || "U0", toFloor: isTwoPhaseExit ? "U0" : (targetObj.floor || "U0"),
          edgeType: isTwoPhaseExit ? "outdoor-exit" : "approach",
          edgeEnv: isTwoPhaseExit ? "outdoor" : "",
          meters: Math.round(navOut.horizontalMeters), bearing: Math.round(navOut.bearing),
          icon: isTwoPhaseExit ? "🗺️" : "🎯",
          instruction: (isTwoPhaseExit ? "Exit & Walk Outdoors: Walk " : "Continue ") + formatDist(navOut.horizontalMeters, units) + " " + navOut.compassDirection + " to " + targetObj.label
        });
      }
      const lbl = twoPhaseMeta
        ? (isTwoPhaseExit
          ? ("Two-Phase: " + (g.name || "Building") + (stepFree ? " Step-Free A*" : " A*") + " → Outdoor GPS")
          : ("Two-Phase: Outdoor GPS → " + (g.name || "Building") + (stepFree ? " Step-Free A*" : " A*")))
        : ((g.name || "Campus Graph") + (stepFree ? " · Step-Free A*" : " · Optimal A*"));
      return finalizeRoute(1, twoPhaseMeta ? "two-phase-graph" : "venue-graph", lbl, gStops, gSteps, Object.assign({
        venueName: g.name || "Campus Venue",
        startSnapMeters: res.startSnapMeters,
        endSnapMeters: res.endSnapMeters,
        unmappedTargetFloor: Boolean(res.endWrongFloor),
        unmappedStartFloor: Boolean(res.startWrongFloor),
        accessibilityStatus: res.accessibilityStatus || (stepFree ? "verified_step_free" : "standard"),
        accessibilityBadge: res.accessibilityBadge || "",
        unconfirmedStops: res.unconfirmedStops || [],
        usedLiftIds: res.usedLiftIds || [],
        usedLiftLabels: res.usedLiftLabels || [],
        usedEscalatorIds: res.usedEscalatorIds || [],
        usedEscalatorLabels: res.usedEscalatorLabels || [],
        usesRamp: Boolean(res.usesRamp),
        usedWallFallback: Boolean(res.usedWallFallback),
        rawNodeIds: Array.isArray(res.rawNodeIds) ? res.rawNodeIds : (res.nodeIds || []),
        costTuple: res.costTuple || null,
        effectiveCost: isFinite(res.effectiveCost) ? res.effectiveCost : res.totalMeters,
        warning: res.warning || "",
        alternatives: []
      }, twoPhaseMeta || { twoPhase: false, outdoorMeters: 0, indoorMeters: res.totalMeters, indoorEntryIdx: 0 }));
    }

    // Detect when origin or destination itself is listed as closed / out-of-service in avoidSet
    const isEndpointAvoided = function (obj) {
      if (!obj) return false;
      if (isItemInAvoidSet(obj)) return true;
      for (let gi = 0; gi < graphs.length; gi++) {
        const gn = graphs[gi].nodes || [];
        for (let ni = 0; ni < gn.length; ni++) {
          const n = gn[ni];
          if (!n) continue;
          if (n.code === obj.code || n.origCode === obj.code || (obj.origCode && (n.code === obj.origCode || n.origCode === obj.origCode))) {
            if (isItemInAvoidSet(n)) return true;
          }
        }
      }
      for (let di = 0; di < decodedDir.length; di++) {
        const sp = decodedDir[di];
        if (sp.code === obj.code || sp.origCode === obj.code) {
          if (isItemInAvoidSet(sp)) return true;
        }
      }
      return false;
    };
    const originClosed = isEndpointAvoided(fromObj);
    const targetClosed = isEndpointAvoided(targetObj);
    const closedWarning = (originClosed && targetClosed)
      ? ("⚠ Both " + fromObj.label + " and " + targetObj.label + " are currently marked closed or out of service.")
      : (targetClosed
        ? ("⚠ Destination (" + targetObj.label + ") is currently marked closed or out of service.")
        : (originClosed ? ("⚠ Starting location (" + fromObj.label + ") is currently marked closed or out of service.") : ""));
    const allowClosedEndpoint = Boolean(originClosed || targetClosed);
    const mergeWarnings = function (a, b) {
      const p = [];
      if (a) p.push(a);
      if (b && b !== a) p.push(b);
      return p.join(" ");
    };
    const minDistToGraphNodes = function (g, obj) {
      if (!g || !Array.isArray(g.nodes) || !obj || !isFinite(obj.lat) || !isFinite(obj.lon)) return Infinity;
      const fl = String(obj.floor || "U0").toUpperCase();
      let bestSame = Infinity, bestAny = Infinity;
      for (let ni = 0; ni < g.nodes.length; ni++) {
        const n = g.nodes[ni];
        if (!n || !n.code) continue;
        if (n.code === obj.code || n.origCode === obj.code) return 0;
        let nd = null;
        try { nd = decode(n.code); } catch (e) { continue; }
        const d = haversineMeters(obj.lat, obj.lon, nd.lat, nd.lon);
        if (d < bestAny) bestAny = d;
        const nFl = String(nd.floor || n.floor || "U0").toUpperCase();
        if (nFl === fl && d < bestSame) bestSame = d;
      }
      return isFinite(bestSame) ? bestSame : bestAny;
    };

    let bestGraphRes = null, bestGraph = null, bestGraphScore = Infinity, bestTwoPhaseMeta = null, graphStepFreeBlocked = false, graphOutageBlocked = false, portalBlockWarning = "";
    const mazeExtraOpts = {
      stepFree: stepFree, units: units, avoidNodes: avoidNodes, avoidCodes: avoidCodes, avoidEdges: opts.avoidEdges,
      edgePenalties: opts.edgePenalties,
      allowClosedEndpoint: allowClosedEndpoint, indoorFloors: opts.indoorFloors, allowedTiers: opts.allowedTiers,
      disableAllLifts: disableAllLifts, avoidLiftsPreference: Boolean(opts.avoidLiftsPreference), emergencyMode: emergencyMode, sameFloorOnly: Boolean(opts.sameFloorOnly),
      _routeCache: opts._routeCache
    };
    const isPortalBlockedBase = function (n) {
      if (!n || n.blocked === true || n.publicAccess === false) return true;
      if (isItemInAvoidSet(n) || isEmergencyExitItem(n)) return true;
      const st = String(n.status || (n.accessibility && n.accessibility.status) || "").toLowerCase();
      if (st === "out_of_service" || st === "closed" || st === "restricted" || st === "unavailable" || st === "broken") return true;
      if (n.accessibility && n.accessibility.publicAccess === false) return true;
      const nt = String(n.accessTier || "public").toLowerCase();
      if (RESTRICTED_TIER_RE.test(nt) && !(Array.isArray(opts.allowedTiers) && opts.allowedTiers.indexOf(nt) >= 0)) return true;
      if (ACC_HARD_RESTRICT_RE.test(String((n.label || "") + " " + (n.spot || "")))) return true;
      return false;
    };
    for (let i = 0; i < graphs.length; i++) {
      const g = graphs[i];
      const res = solveVenueMaze(g, fromObj.code, targetObj.code, mazeExtraOpts);
      const gOfficial = String(g.status || "official").toLowerCase() === "official";
      const primaryDoorNodes = g.nodes.filter(function (n) {
        const k = String(n.kind || "").toLowerCase();
        return (k === "entrance" || k === "gate" || k === "exit") && !isEmergencyExitItem(n);
      });
      const doorwayFallbackNodes = g.nodes.filter(function (n) {
        const k = String(n.kind || "").toLowerCase();
        return (k === "doorway" || k === "door") && n.isExterior !== false && !isEmergencyExitItem(n);
      });
      const rawDoorNodes = primaryDoorNodes.length ? primaryDoorNodes : doorwayFallbackNodes;
      const allEntNodes = rawDoorNodes.filter(function (n) {
        if (isPortalBlockedBase(n)) return false;
        if (stepFree) {
          const c = classifyAccessibility(n, { isOfficial: gOfficial });
          if (c.state === "blocked") return false;
        }
        return true;
      });
      const groundEntNodes = allEntNodes.filter(function (n) {
        try {
          const d = decode(n.code);
          return !d.floor || String(d.floor).toUpperCase() === "U0";
        } catch (e) { return true; }
      });
      const entNodes = groundEntNodes.length ? groundEntNodes : allEntNodes;
      const entryPortalNodes = entNodes.filter(function (n) {
        const k = String(n.kind || "").toLowerCase();
        const pd = String(n.portalDirection || "").toLowerCase();
        if (pd === "exit_only") return false;
        if (k === "exit" && pd !== "both" && pd !== "entry_only") return false;
        return true;
      });
      const exitPortalNodes = entNodes.filter(function (n) {
        const pd = String(n.portalDirection || "").toLowerCase();
        return pd !== "entry_only";
      });
      // When a building has real entrances/gates, tighten outdoor threshold so exterior spots > 45 m MUST enter/exit via a Ground door!
      const effSnapMax = rawDoorNodes.length ? maxGraphSnapM : Math.max(maxGraphSnapM, 120);
      const nearestStartM = res.ok ? res.startSnapMeters : minDistToGraphNodes(g, fromObj);
      const nearestEndM = res.ok ? res.endSnapMeters : minDistToGraphNodes(g, targetObj);
      // If an endpoint matches a real indoor node in the graph within <= 6 m (and is NOT an external car park/station),
      // never let a concave OSM roof shell cutout falsely force it outdoors and abandon Tier-1 A*!
      const isExtCat = function (o) {
        const fl = String((o && o.floor) || "").trim().toUpperCase();
        if (fl && fl !== "U0") return false;
        const s = String((o && (o.category || o.kind || o.label)) || "").toLowerCase();
        return /^(?:parking|transit|bus|train|station)$/.test(s) || /\b(?:car[\s-]?park|parking|bus\s+station|train\s+station)\b/.test(s);
      };
      const startOutside = (Boolean(opts.outsideStart) && !(nearestStartM <= 6 && !isExtCat(fromObj))) || nearestStartM > effSnapMax;
      const endOutside = (Boolean(opts.outsideEnd) && !(nearestEndM <= 6 && !isExtCat(targetObj))) || nearestEndM > effSnapMax;
      // When a venue graph has no explicitly tagged entrance/exit doors (rawDoorNodes.length === 0, e.g. Mapplic malls),
      // pick up to 4 nearest Ground-floor (U0) corridor/hub nodes so genuine outdoor<->indoor routes still use the full Tier-1 vertical shaft graph!
      const pickFallbackGroundNodes = function (refPt) {
        if (rawDoorNodes.length || !refPt || !isFinite(refPt.lat) || !isFinite(refPt.lon)) return [];
        const list = [];
        for (let ni = 0; ni < g.nodes.length; ni++) {
          const n = g.nodes[ni];
          if (!n || !n.code || isPortalBlockedBase(n)) continue;
          const nk = String(n.kind || "").toLowerCase();
          if (nk !== "corridor" && nk !== "hub" && nk !== "lobby") continue;
          if (stepFree && classifyAccessibility(n, { isOfficial: gOfficial }).state === "blocked") continue;
          let nd = null;
          try { nd = decode(n.code); } catch (e) { continue; }
          if (nd.floor && String(nd.floor).toUpperCase() !== "U0") continue;
          list.push({ n: n, d: haversineMeters(refPt.lat, refPt.lon, nd.lat, nd.lon) + (nk === "corridor" || nk === "hub" ? 0 : 12) });
        }
        list.sort(function (a, b) { return a.d - b.d; });
        return list.slice(0, 4).map(function (x) { return x.n; });
      };

      if (res.ok && !startOutside && !endOutside) {
        const score = (isFinite(res.effectiveCost) ? res.effectiveCost : res.totalMeters) + res.startSnapMeters + res.endSnapMeters;
        if (score < bestGraphScore) { bestGraphScore = score; bestGraphRes = res; bestGraph = g; bestTwoPhaseMeta = null; }
        continue;
      }
      // Outdoor-to-Outdoor on a mapped campus footpath network (e.g. Surface Car Park -> Bus Stop along Campus Footpath, offline-capable!)
      if (res.ok && startOutside && endOutside && res.startSnapMeters <= 45 && res.endSnapMeters <= 45 &&
          res.totalMeters <= Math.max(directNav.horizontalMeters * 3.0, directNav.horizontalMeters + 120)) {
        const score = (isFinite(res.effectiveCost) ? res.effectiveCost : res.totalMeters) + res.startSnapMeters + res.endSnapMeters;
        if (score < bestGraphScore) { bestGraphScore = score; bestGraphRes = res; bestGraph = g; bestTwoPhaseMeta = null; }
        continue;
      }
      // Two-Phase Mega-Campus Routing (A): Outdoor Origin -> Ground Entrance -> Indoor Target!
      // Note: Do NOT gate on `res.ok` — if the nearest door to the outdoor origin is exit_only (oneWay) or stairs-only (stepFree),
      // naive `res` fails while a valid entry/step-free door on another facade succeeds!
      if (startOutside && !endOutside && nearestEndM <= effSnapMax) {
        let foundEntry = false;
        const effEntryNodes = entryPortalNodes.length ? entryPortalNodes : pickFallbackGroundNodes(fromObj);
        for (let ei = 0; ei < effEntryNodes.length; ei++) {
          const ent = effEntryNodes[ei];
          const inRes = solveVenueMaze(g, ent.id, targetObj.code, mazeExtraOpts);
          if (!inRes.ok) continue;
          foundEntry = true;
          let entDec;
          try { entDec = decode(ent.code); } catch (err) { continue; }
          const outM = haversineMeters(fromObj.lat, fromObj.lon, entDec.lat, entDec.lon);
          const entAcc = classifyAccessibility(ent, { isOfficial: gOfficial });
          const entPen = stepFree ? (entAcc.trustPenalty + (entAcc.autoDoor === false ? 12 : 0)) : 0;
          const sc = outM + (isFinite(inRes.effectiveCost) ? inRes.effectiveCost : inRes.totalMeters) + entPen;
          if (sc < bestGraphScore) {
            bestGraphScore = sc;
            bestGraphRes = inRes;
            bestGraph = g;
            bestTwoPhaseMeta = {
              twoPhase: true,
              direction: "approach",
              outdoorMeters: Math.round(outM),
              indoorMeters: inRes.totalMeters,
              indoorEntryIdx: 1,
              entryLabel: ent.label || ent.id,
              entryCode: entDec.code
            };
          }
        }
        if (!foundEntry) {
          if (emergencyMode === "lockdown") {
            graphOutageBlocked = true;
            portalBlockWarning = "🚨 Security Lockdown active — building entrances are closed. Shelter in place and follow staff / police instructions.";
          } else if (rawDoorNodes.length && !entryPortalNodes.length) {
            portalBlockWarning = stepFree
              ? "No step-free entrance door is currently available for this building."
              : "All mapped doors on this building are marked Exit-Only; no entry door available.";
          } else {
            const probeDoors = rawDoorNodes.length ? rawDoorNodes : effEntryNodes;
            if (stepFree) {
              for (let ei = 0; ei < probeDoors.length; ei++) {
                const probe = solveVenueMaze(g, probeDoors[ei].id, targetObj.code, Object.assign({}, mazeExtraOpts, { stepFree: false }));
                if (probe.ok) { graphStepFreeBlocked = true; break; }
              }
            }
            if (avoidNodes.length || avoidCodes.length || (Array.isArray(opts.avoidEdges) && opts.avoidEdges.length) || disableAllLifts) {
              for (let ei = 0; ei < probeDoors.length; ei++) {
                const probeClean = solveVenueMaze(g, probeDoors[ei].id, targetObj.code, { stepFree: stepFree, units: units, allowClosedEndpoint: allowClosedEndpoint, allowedTiers: opts.allowedTiers });
                if (probeClean.ok) { graphOutageBlocked = true; break; }
              }
            }
          }
        }
        // Adjacent car-park / forecourt direct-access bypass: if the outdoor spot is ALREADY directly connected
        // to the target in the venue graph (e.g. Canal Bank 1 Car Park Level G -> its own lift 5 m away!) with no wall
        // fallback, never force a massive 2x-70x detour through a distant mall entrance!
        if (res.ok && !res.usedWallFallback && res.startSnapMeters <= 35 && res.endSnapMeters <= 35) {
          const directSc = (isFinite(res.effectiveCost) ? res.effectiveCost : res.totalMeters) + res.startSnapMeters + res.endSnapMeters;
          if (res.totalMeters <= Math.max(85, directNav.horizontalMeters * 1.8 + 20) && directSc < bestGraphScore * 0.55) {
            bestGraphScore = directSc;
            bestGraphRes = res;
            bestGraph = g;
            bestTwoPhaseMeta = null;
          }
        }
      // Two-Phase Mega-Campus Routing (B): Indoor Origin -> Ground Exit Door -> Outdoor Target!
      } else if (!startOutside && endOutside && nearestStartM <= effSnapMax) {
        let foundExit = false;
        const effExitNodes = exitPortalNodes.length ? exitPortalNodes : pickFallbackGroundNodes(targetObj);
        for (let ei = 0; ei < effExitNodes.length; ei++) {
          const ent = effExitNodes[ei];
          const outRes = solveVenueMaze(g, fromObj.code, ent.id, mazeExtraOpts);
          if (!outRes.ok) continue;
          foundExit = true;
          let entDec;
          try { entDec = decode(ent.code); } catch (err) { continue; }
          const outM = haversineMeters(entDec.lat, entDec.lon, targetObj.lat, targetObj.lon);
          const entAcc = classifyAccessibility(ent, { isOfficial: gOfficial });
          const entPen = stepFree ? (entAcc.trustPenalty + (entAcc.autoDoor === false ? 12 : 0)) : 0;
          const sc = (isFinite(outRes.effectiveCost) ? outRes.effectiveCost : outRes.totalMeters) + outM + entPen;
          if (sc < bestGraphScore) {
            bestGraphScore = sc;
            bestGraphRes = outRes;
            bestGraph = g;
            bestTwoPhaseMeta = {
              twoPhase: true,
              direction: "exit",
              outdoorMeters: Math.round(outM),
              indoorMeters: outRes.totalMeters,
              indoorEntryIdx: 0,
              exitLabel: ent.label || ent.id,
              exitCode: entDec.code
            };
          }
        }
        if (!foundExit) {
          if (emergencyMode === "lockdown") {
            graphOutageBlocked = true;
            portalBlockWarning = "🚨 Security Lockdown active — exterior exits are blocked. Shelter in place and follow staff / police instructions.";
          } else if (rawDoorNodes.length && !exitPortalNodes.length) {
            portalBlockWarning = stepFree
              ? "No step-free exit door is currently available for this building."
              : "All mapped doors on this building are marked Entry-Only; no exit door available.";
          } else {
            const probeDoors = rawDoorNodes.length ? rawDoorNodes : effExitNodes;
            if (stepFree) {
              for (let ei = 0; ei < probeDoors.length; ei++) {
                const probe = solveVenueMaze(g, fromObj.code, probeDoors[ei].id, Object.assign({}, mazeExtraOpts, { stepFree: false }));
                if (probe.ok) { graphStepFreeBlocked = true; break; }
              }
            }
            if (avoidNodes.length || avoidCodes.length || (Array.isArray(opts.avoidEdges) && opts.avoidEdges.length) || disableAllLifts) {
              for (let ei = 0; ei < probeDoors.length; ei++) {
                const probeClean = solveVenueMaze(g, fromObj.code, probeDoors[ei].id, { stepFree: stepFree, units: units, allowClosedEndpoint: allowClosedEndpoint, allowedTiers: opts.allowedTiers });
                if (probeClean.ok) { graphOutageBlocked = true; break; }
              }
            }
          }
        }
        if (res.ok && !res.usedWallFallback && res.startSnapMeters <= 35 && res.endSnapMeters <= 35) {
          const directSc = (isFinite(res.effectiveCost) ? res.effectiveCost : res.totalMeters) + res.startSnapMeters + res.endSnapMeters;
          if (res.totalMeters <= Math.max(85, directNav.horizontalMeters * 1.8 + 20) && directSc < bestGraphScore * 0.55) {
            bestGraphScore = directSc;
            bestGraphRes = res;
            bestGraph = g;
            bestTwoPhaseMeta = null;
          }
        }
      } else if (!res.ok) {
        if (stepFree) {
          const probe = solveVenueMaze(g, fromObj.code, targetObj.code, Object.assign({}, mazeExtraOpts, { stepFree: false }));
          if (probe.ok && probe.endSnapMeters <= effSnapMax) graphStepFreeBlocked = true;
        }
        if (avoidNodes.length || avoidCodes.length || (Array.isArray(opts.avoidEdges) && opts.avoidEdges.length) || disableAllLifts || emergencyMode === "lockdown" || res.hasStaticBlock) {
          const probeClean = solveVenueMaze(g, fromObj.code, targetObj.code, { stepFree: stepFree, units: units, allowClosedEndpoint: allowClosedEndpoint, allowedTiers: opts.allowedTiers, ignoreStaticBlocks: Boolean(res.hasStaticBlock) });
          if (probeClean.ok && probeClean.startSnapMeters <= effSnapMax && probeClean.endSnapMeters <= effSnapMax) graphOutageBlocked = true;
        }
      }
    }

    if (bestGraphRes && bestGraph) {
      let primary = expandGraphResult(bestGraph, bestGraphRes, Boolean(bestTwoPhaseMeta), bestTwoPhaseMeta);
      primary.originClosed = originClosed;
      primary.targetClosed = targetClosed;
      if (closedWarning) primary.warning = mergeWarnings(primary.warning, closedWarning);
      const countRouteFloors = function (stList) {
        const fls = new Set();
        (stList || []).forEach(function (s) {
          if (s) fls.add(String(s.floor || "U0").toUpperCase());
        });
        return fls.size;
      };
      const effStartFl = String(fromObj.floor || "U0").toUpperCase();
      const effEndFl = String(targetObj.floor || "U0").toUpperCase();
      const sameStartEndFl = Boolean(effStartFl === effEndFl);
      let primFlCnt = countRouteFloors(primary.stops);
      // Same-Floor Rescue: if start & end share the exact same floor yet Pass 1 detoured onto another floor
      // (e.g. a wall-free lazy upper floor or synthetic stairs), probe a strictly same-floor path and promote it
      // whenever a reasonable same-floor corridor exists! (Disconnected upper wings naturally fail sameFloorOnly and keep multi-floor.)
      if (!opts.sameFloorOnly && sameStartEndFl && primFlCnt > 1) {
        const sfRes = computeOptimalAreaRoute(fromInput, targetInput, directorySpots, Object.assign({}, opts, {
          sameFloorOnly: true, skipAlternatives: true
        }));
        if (sfRes && sfRes.ok && sfRes.tier === 1 && countRouteFloors(sfRes.stops) <= 1) {
          const sfAccOk = !stepFree || sfRes.accessibilityStatus === "verified_step_free" || sfRes.accessibilityStatus === primary.accessibilityStatus;
          const sfMaxM = effStartFl === "U0"
            ? (primary.totalMeters * 2.8 + 180)
            : (primary.totalMeters * 1.45 + 60);
          if (sfAccOk && sfRes.totalMeters <= sfMaxM) {
            primary = sfRes;
            primary.originClosed = originClosed;
            primary.targetClosed = targetClosed;
            if (closedWarning) primary.warning = mergeWarnings(primary.warning, closedWarning);
            primary.alternatives = [];
            primFlCnt = countRouteFloors(primary.stops);
          }
        }
      }
      const cleanVertName = function (raw, fb) {
        const s = String(raw || "").replace(/\s*\((?:G|B\d|U\d|D\d|\d|Fl\s*[A-Z0-9]+|Level\s*[A-Z0-9]+)\)\s*$/i, "").replace(/\s+/g, " ").trim();
        return s || fb;
      };
      const extractRouteProfile = function (rt) {
        const stList = (rt && Array.isArray(rt.steps)) ? rt.steps : [];
        const spList = (rt && Array.isArray(rt.stops)) ? rt.stops : [];
        let usesLift = Boolean(rt && rt.usedLiftLabels && rt.usedLiftLabels.length);
        let usesEsc = Boolean(rt && rt.usedEscalatorLabels && rt.usedEscalatorLabels.length);
        let usesStairs = false;
        let usesRamp = Boolean(rt && rt.usesRamp);
        let usesUnv = false;
        const liftIds = new Set((rt && rt.usedLiftIds) || []);
        const escIds = new Set((rt && rt.usedEscalatorIds) || []);
        const stairIds = new Set();
        const allVertIds = new Set();
        const vertLabels = [];
        for (let si = 0; si < stList.length; si++) {
          const st = stList[si];
          if (!st) continue;
          const et = String(st.edgeType || "").toLowerCase();
          const ek = String(st.edgeKind || "").toLowerCase();
          const isUnv = Boolean(st.unverifiedConnector || ek === "unverified_connector");
          if (isUnv) usesUnv = true;
          const isFlChange = Boolean(st.fromFloor && st.toFloor && String(st.fromFloor).toUpperCase() !== String(st.toFloor).toUpperCase());
          if (et === "ramp" && !isFlChange) {
            usesRamp = true;
            continue;
          }
          const isVert = et === "lift" || et === "escalator" || et === "stairs" || et === "steps" || ek === "steps" || (et === "ramp" && isFlChange) || isFlChange;
          if (!isVert) continue;
          if (st.fromId) allVertIds.add(st.fromId);
          if (st.toId) allVertIds.add(st.toId);
          if (et === "lift") {
            usesLift = true;
            if (st.fromId) liftIds.add(st.fromId);
            if (st.toId) liftIds.add(st.toId);
          } else if (et === "escalator") {
            usesEsc = true;
            if (st.fromId) escIds.add(st.fromId);
            if (st.toId) escIds.add(st.toId);
          } else if (et === "stairs" || et === "steps" || ek === "steps") {
            usesStairs = true;
            if (st.fromId) stairIds.add(st.fromId);
            if (st.toId) stairIds.add(st.toId);
          } else if (et === "ramp") {
            usesRamp = true;
          }
          const lbl = cleanVertName(st.label || st.fromLabel || st.toLabel, "");
          if (lbl && !/^floor\s*access/i.test(lbl) && vertLabels.indexOf(lbl) < 0) vertLabels.push(lbl);
        }
        if (rt && Array.isArray(rt.usedLiftLabels)) {
          rt.usedLiftLabels.forEach(function (l) {
            const c = cleanVertName(l, "");
            if (c && vertLabels.indexOf(c) < 0) vertLabels.push(c);
          });
        }
        if (rt && Array.isArray(rt.usedEscalatorLabels)) {
          rt.usedEscalatorLabels.forEach(function (l) {
            const c = cleanVertName(l, "");
            if (c && vertLabels.indexOf(c) < 0) vertLabels.push(c);
          });
        }
        const isMixedVert = Boolean((usesLift || usesRamp) && (usesStairs || usesEsc));
        const modeKind = isMixedVert
          ? (usesStairs ? "lift_stairs" : "lift_escalator")
          : (usesLift ? "lift" : (usesRamp ? "ramp" : (usesEsc ? "escalator" : (usesStairs ? "stairs" : "corridor"))));
        const primaryConnLabel = vertLabels[0] || (modeKind === "lift" ? "Lift" : (modeKind === "escalator" ? "Escalator" : (modeKind === "stairs" ? "Stairs" : (modeKind === "ramp" ? "Ramp" : (modeKind === "lift_stairs" ? "Lift & Stairs" : (modeKind === "lift_escalator" ? "Lift & Escalator" : ""))))));
        const vertSig = modeKind + "|" + vertLabels.map(function (x) { return x.toLowerCase(); }).sort().join("+");
        // Intermediate landmark/corridor label for same-floor corridor forks
        let viaCorridorLabel = "";
        for (let k = 1; k < spList.length - 1; k++) {
          const nm = cleanVertName(spList[k] && spList[k].label, "");
          if (nm && !/^(?:mall\s+corridor|corridor|walkway|landing|c\d+|n\d+)$/i.test(nm)) {
            viaCorridorLabel = nm;
            break;
          }
        }
        return {
          usesLift: usesLift, usesEsc: usesEsc, usesStairs: usesStairs, usesRamp: usesRamp, usesUnv: usesUnv,
          liftIds: Array.from(liftIds), escIds: Array.from(escIds), stairIds: Array.from(stairIds), allVertIds: Array.from(allVertIds),
          modeKind: modeKind, primaryConnLabel: primaryConnLabel, vertLabels: vertLabels, vertSig: vertSig,
          viaCorridorLabel: viaCorridorLabel, flCnt: countRouteFloors(spList)
        };
      };
      const buildRouteOptionEntry = function (rt, prof, optIdx, primaryMeters, avoidUsed) {
        const isPrim = optIdx === 0;
        const diffM = Math.round((rt.totalMeters || 0) - (primaryMeters || 0));
        const diffTag = diffM === 0 ? "Same" : ((diffM > 0 ? "+" : "-") + formatDist(Math.abs(diffM), units));
        const isStepFreeOpt = Boolean(
          rt.accessibilityStatus === "verified_step_free" ||
          rt.accessibilityStatus === "step_free" ||
          (!prof.usesStairs && !prof.usesEsc && (prof.usesLift || prof.usesRamp || (sameStartEndFl && prof.flCnt <= 1)))
        );
        let title = "";
        let subtitle = "";
        let badge = "";
        if (prof.modeKind === "lift") {
          title = "Via Lift";
          subtitle = prof.primaryConnLabel && !/^lifts?$/i.test(prof.primaryConnLabel) ? prof.primaryConnLabel : "Passenger Lift";
          badge = isPrim ? (isStepFreeOpt ? "Step-Free" : "Fastest") : (isStepFreeOpt ? "Step-Free" : "Alt Lift");
        } else if (prof.modeKind === "lift_stairs") {
          title = "Lift + Stairs";
          subtitle = prof.vertLabels && prof.vertLabels.length >= 2 ? prof.vertLabels.slice(0, 2).join(" + ") : (prof.primaryConnLabel || "Lift & Stairs");
          badge = isPrim ? "Fastest" : "Mixed";
        } else if (prof.modeKind === "lift_escalator") {
          title = "Lift + Escalator";
          subtitle = prof.vertLabels && prof.vertLabels.length >= 2 ? prof.vertLabels.slice(0, 2).join(" + ") : (prof.primaryConnLabel || "Lift & Escalator");
          badge = isPrim ? "Fastest" : "Mixed";
        } else if (prof.modeKind === "ramp") {
          title = "Via Ramp";
          subtitle = prof.primaryConnLabel && !/^ramps?$/i.test(prof.primaryConnLabel) ? prof.primaryConnLabel : "Zero-Wait Ramp";
          badge = isStepFreeOpt ? "Step-Free" : "Ramp";
        } else if (prof.modeKind === "escalator") {
          title = "Via Escalator";
          subtitle = prof.primaryConnLabel && !/^escalators?$/i.test(prof.primaryConnLabel) ? prof.primaryConnLabel : "Escalators";
          badge = isPrim ? "Fastest" : "Escalator";
        } else if (prof.modeKind === "stairs") {
          title = "Via Stairs";
          subtitle = prof.primaryConnLabel && !/^stairs?$/i.test(prof.primaryConnLabel) ? prof.primaryConnLabel : "Stairs";
          badge = isPrim ? "Fastest" : "Stairs";
        } else {
          title = isPrim ? "Direct Path" : (prof.viaCorridorLabel ? ("Via " + prof.viaCorridorLabel) : "Alternate Path");
          subtitle = isPrim ? (prof.viaCorridorLabel ? ("Via " + prof.viaCorridorLabel) : "Shortest corridor") : "Alternate corridor";
          badge = isPrim ? "Fastest" : "Alternate";
        }
        const tradeoffLabel = (subtitle && subtitle !== title ? (title + " · " + subtitle) : title) + (isPrim ? "" : (" (" + diffTag + ")"));
        return {
          id: "opt_" + optIdx,
          optionIdx: optIdx,
          isPrimary: isPrim,
          modeKind: prof.modeKind,
          title: title,
          subtitle: subtitle,
          badge: badge,
          isStepFree: isStepFreeOpt,
          deltaMeters: diffM,
          deltaLabel: diffTag,
          tradeoffLabel: tradeoffLabel,
          methodLabel: rt.methodLabel,
          tier: rt.tier,
          tierName: rt.tierName,
          totalMeters: rt.totalMeters || 0,
          etaMinutes: rt.etaMinutes || Math.max(1, Math.round((rt.totalMeters || 0) / 72)),
          accessibilityStatus: rt.accessibilityStatus || "standard",
          accessibilityBadge: rt.accessibilityBadge || "",
          warning: rt.warning || "",
          unconfirmedStops: rt.unconfirmedStops || [],
          usedLiftIds: rt.usedLiftIds || [],
          usedLiftLabels: rt.usedLiftLabels || [],
          usedEscalatorIds: rt.usedEscalatorIds || [],
          usedEscalatorLabels: rt.usedEscalatorLabels || [],
          usesRamp: Boolean(rt.usesRamp),
          twoPhase: Boolean(rt.twoPhase),
          outdoorMeters: rt.outdoorMeters || 0,
          indoorMeters: rt.indoorMeters || 0,
          indoorEntryIdx: rt.indoorEntryIdx || 0,
          entryLabel: rt.entryLabel || "",
          avoidNodes: Array.isArray(avoidUsed) ? avoidUsed : [],
          stops: rt.stops || [],
          steps: rt.steps || [],
          viaConnectors: rt.viaConnectors || []
        };
      };
      const computeSpatialDivergenceM = function (stopsA, stopsB) {
        if (!Array.isArray(stopsA) || !Array.isArray(stopsB) || stopsA.length < 3 || stopsB.length < 3) return 0;
        let maxMinD = 0;
        for (let ai = 1; ai < stopsA.length - 1; ai++) {
          const pa = stopsA[ai];
          if (!pa || !isFinite(pa.lat) || !isFinite(pa.lon)) continue;
          let minD = Infinity;
          for (let bi = 0; bi < stopsB.length; bi++) {
            const pb = stopsB[bi];
            if (!pb || !isFinite(pb.lat) || !isFinite(pb.lon)) continue;
            const d = haversineMeters(pa.lat, pa.lon, pb.lat, pb.lon);
            if (d < minD) minD = d;
          }
          if (isFinite(minD) && minD > maxMinD) maxMinD = minD;
        }
        return maxMinD;
      };
      const computeSharedStopRatio = function (stopsA, stopsB) {
        if (!Array.isArray(stopsA) || !Array.isArray(stopsB) || stopsA.length < 3 || stopsB.length < 3) return 1;
        const setB = new Set();
        for (let bi = 1; bi < stopsB.length - 1; bi++) {
          if (stopsB[bi] && stopsB[bi].code) setB.add(stopsB[bi].code);
        }
        let shared = 0, total = 0;
        for (let ai = 1; ai < stopsA.length - 1; ai++) {
          if (!stopsA[ai] || !stopsA[ai].code) continue;
          total++;
          if (setB.has(stopsA[ai].code)) shared++;
        }
        return total > 0 ? (shared / total) : 1;
      };

      let primProf = extractRouteProfile(primary);
      const primVertAvoid = (primary.usedLiftIds || []).concat(sameStartEndFl && primFlCnt > 1 ? (primary.usedEscalatorIds || []) : []);
      // Step 1: Preserve existing strictly-better primary promotion check on alternate shafts
      if (!opts.skipAlternatives && primVertAvoid.length) {
        const altAvoid0 = avoidNodes.concat(primVertAvoid);
        const altRes0 = computeOptimalAreaRoute(fromInput, targetInput, directorySpots, Object.assign({}, opts, {
          avoidNodes: altAvoid0, skipAlternatives: true
        }));
        if (altRes0 && altRes0.ok && altRes0.tier === 1) {
          const altFlCnt = countRouteFloors(altRes0.stops);
          const sfOk = !stepFree || altRes0.accessibilityStatus === "verified_step_free" || altRes0.accessibilityStatus === primary.accessibilityStatus;
          const altProf0 = extractRouteProfile(altRes0);
          const unvOk = !altProf0.usesUnv || primProf.usesUnv;
          const effCostOk = !isFinite(primary.effectiveCost) || !isFinite(altRes0.effectiveCost) || (altRes0.effectiveCost <= primary.effectiveCost);
          const isSameFlRescue = Boolean(sameStartEndFl && primFlCnt > 1 && altFlCnt <= 1 && altRes0.totalMeters < primary.totalMeters * 0.90);
          const isStrictlyBetter = Boolean(sfOk && unvOk && effCostOk && altFlCnt <= primFlCnt && altRes0.totalMeters <= primary.totalMeters - 10);
          if (isSameFlRescue || isStrictlyBetter) {
            primary = altRes0;
            primary.originClosed = originClosed;
            primary.targetClosed = targetClosed;
            if (closedWarning) primary.warning = mergeWarnings(primary.warning, closedWarning);
            primFlCnt = countRouteFloors(primary.stops);
            primProf = extractRouteProfile(primary);
          }
        }
      }

      // Step 2: Google-Maps-style Practical Route Options (Max 3 total: Primary + up to 2 practical alternatives)
      // Specifically surfaces practical Lifts vs Escalators vs Stairs, backup lift shafts, and distinct same-floor corridors!
      const rawCandidates = [];
      const seenProbeKeys = new Set();
      const probeAlt = function (tag, extraOpts, avoidUsed) {
        const penSig = extraOpts.edgePenalties ? Object.keys(extraOpts.edgePenalties).sort().map(function (k) { return k + ":" + extraOpts.edgePenalties[k]; }).join(",") : "";
        const key = tag + "|" + JSON.stringify(avoidUsed || []) + "|" + Boolean(extraOpts.stepFree) + "|" + Boolean(extraOpts.disableAllLifts || extraOpts.avoidLiftsPreference) + "|" + penSig;
        if (seenProbeKeys.has(key)) return null;
        seenProbeKeys.add(key);
        const r = computeOptimalAreaRoute(fromInput, targetInput, directorySpots, Object.assign({}, opts, extraOpts, { skipAlternatives: true }));
        if (r && r.ok && r.tier === 1) {
          rawCandidates.push({ res: r, prof: extractRouteProfile(r), avoidUsed: avoidUsed || [] });
          return r;
        }
        return null;
      };

      if (!opts.skipAlternatives) {
        if (!sameStartEndFl || primFlCnt > 1) {
          // Cross-floor: explicitly probe Lift (Step-Free) vs Escalator vs Stairs + Backup Shafts
          if (!stepFree && !disableAllLifts) {
            if (primProf.modeKind !== "lift" && primProf.modeKind !== "ramp") {
              probeAlt("lift_sf", { stepFree: true }, avoidNodes);
              if (primProf.modeKind === "lift_stairs" || primProf.modeKind === "lift_escalator") {
                probeAlt("no_lift", { avoidLiftsPreference: true }, avoidNodes);
              }
            } else {
              const noLiftRes = probeAlt("no_lift", { avoidLiftsPreference: true }, avoidNodes);
              if (noLiftRes) {
                const nlProf = extractRouteProfile(noLiftRes);
                if (nlProf.modeKind === "escalator" && nlProf.escIds.length) {
                  probeAlt("stairs_only", { avoidLiftsPreference: true, avoidNodes: avoidNodes.concat(nlProf.escIds) }, avoidNodes.concat(nlProf.escIds));
                } else if (nlProf.modeKind === "stairs" && nlProf.stairIds.length) {
                  probeAlt("esc_only", { avoidLiftsPreference: true, avoidNodes: avoidNodes.concat(nlProf.stairIds) }, avoidNodes.concat(nlProf.stairIds));
                }
              }
            }
            if (primProf.modeKind === "escalator" && primProf.escIds.length) {
              probeAlt("stairs_no_esc", { avoidLiftsPreference: true, avoidNodes: avoidNodes.concat(primProf.escIds) }, avoidNodes.concat(primProf.escIds));
            } else if (primProf.modeKind === "stairs" && primProf.stairIds.length) {
              probeAlt("esc_no_stairs", { avoidLiftsPreference: true, avoidNodes: avoidNodes.concat(primProf.stairIds) }, avoidNodes.concat(primProf.stairIds));
            }
          }
          // Backup shaft (only when explicitly requested via allowSameModeAlternatives)
          if (opts.allowSameModeAlternatives === true && primProf.allVertIds.length) {
            const av1 = avoidNodes.concat(primProf.allVertIds);
            const bk1 = probeAlt("backup_shaft_1", { avoidNodes: av1 }, av1);
            if (bk1) {
              const bk1Prof = extractRouteProfile(bk1);
              if (bk1Prof.allVertIds.length) {
                const av2 = av1.concat(bk1Prof.allVertIds);
                probeAlt("backup_shaft_2", { avoidNodes: av2 }, av2);
              }
            }
          }
        } else if (!stepFree && primProf.usesStairs) {
          // Same-floor route using outdoor steps: offer a flat step-free walking alternative (distinct type: walking vs steps)!
          probeAlt("same_fl_step_free", { stepFree: true, sameFloorOnly: true }, avoidNodes);
        } else if (opts.allowSameModeAlternatives === true && primary.totalMeters >= ROUTING_CONFIG.altMinWalkM && ((Array.isArray(primary.rawNodeIds) && primary.rawNodeIds.length >= 4) || (Array.isArray(primary.stops) && primary.stops.length >= 4)) && bestGraph && Array.isArray(bestGraph.nodes)) {
          // Same-floor Penalty-Based Loopless K-Shortest Alternate Corridors:
          // Softly penalizes interior corridor edges (never origin/destination doorways!) so parallel corridors
          // emerge cleanly without forcing broken dead-end U-turns around a blocked midpoint node.
          const codeToNodeId = Object.create(null);
          for (let ni = 0; ni < bestGraph.nodes.length; ni++) {
            const gn = bestGraph.nodes[ni];
            if (gn && gn.code && gn.id) codeToNodeId[gn.code] = gn.id;
          }
          const buildInteriorEdgePenalties = function (routeList, mult) {
            const pen = Object.create(null);
            let count = 0;
            for (let ri = 0; ri < routeList.length; ri++) {
              const rt = routeList[ri];
              if (!rt) continue;
              const rawIds = Array.isArray(rt.rawNodeIds) && rt.rawNodeIds.length >= 4
                ? rt.rawNodeIds
                : (Array.isArray(rt.stops) ? rt.stops.map(function (s) { return s && s.code ? codeToNodeId[s.code] : ""; }) : []);
              if (rawIds.length < 4) continue;
              // Interior edges only: indices 1 .. len-3 (protect 0->1 origin doorway and len-2->len-1 destination doorway!)
              for (let k = 1; k < rawIds.length - 2; k++) {
                const uId = rawIds[k], vId = rawIds[k + 1];
                if (!uId || !vId || uId === vId) continue;
                const ek = uId < vId ? (uId + "|" + vId) : (vId + "|" + uId);
                if (!pen[ek] || mult > pen[ek]) { pen[ek] = mult; count++; }
              }
            }
            return count > 0 ? pen : null;
          };
          const minDivProbeM = Math.max(
            ROUTING_CONFIG.altMinDivergenceFloorM,
            Math.min(ROUTING_CONFIG.altMinDivergenceCeilM, (primary.totalMeters || 0) * ROUTING_CONFIG.altMinDivergenceRatio)
          );
          const pen1 = buildInteriorEdgePenalties([primary], ROUTING_CONFIG.altEdgePenaltyMult);
          if (pen1) {
            let corrAlt1 = probeAlt("corridor_k1", { sameFloorOnly: true, edgePenalties: pen1 }, avoidNodes);
            const alt1Distinct = Boolean(
              corrAlt1 &&
              computeSpatialDivergenceM(corrAlt1.stops, primary.stops) >= minDivProbeM &&
              computeSharedStopRatio(corrAlt1.stops, primary.stops) < ROUTING_CONFIG.altMaxSharedRatio
            );
            if (!alt1Distinct) {
              const pen1Esc = buildInteriorEdgePenalties([primary], ROUTING_CONFIG.altEdgePenaltyEscMult);
              const corrAlt1Esc = pen1Esc ? probeAlt("corridor_k1_esc", { sameFloorOnly: true, edgePenalties: pen1Esc }, avoidNodes) : null;
              if (corrAlt1Esc) corrAlt1 = corrAlt1Esc;
            }
            if (corrAlt1 && ((Array.isArray(corrAlt1.rawNodeIds) && corrAlt1.rawNodeIds.length >= 4) || (Array.isArray(corrAlt1.stops) && corrAlt1.stops.length >= 4))) {
              const pen2 = buildInteriorEdgePenalties([primary, corrAlt1], ROUTING_CONFIG.altEdgePenaltyEscMult);
              if (pen2) probeAlt("corridor_k2", { sameFloorOnly: true, edgePenalties: pen2 }, avoidNodes);
            }
          }
        }
      }

      // Helper: detect same-floor self-crossing loops (pretzels) and severe >=145° U-turn hairpins
      const analyzeSameFloorPathQuality = function (stArr) {
        let selfCross = 0, severeHairpins = 0;
        if (!Array.isArray(stArr) || stArr.length < 3) return { selfCross: 0, severeHairpins: 0 };
        const ccwQ = function (ax, ay, bx, by, cx, cy) {
          return (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
        };
        const segCrossQ = function (a, b, c, d) {
          return (ccwQ(a.lon, a.lat, c.lon, c.lat, d.lon, d.lat) !== ccwQ(b.lon, b.lat, c.lon, c.lat, d.lon, d.lat)) &&
                 (ccwQ(a.lon, a.lat, b.lon, b.lat, c.lon, c.lat) !== ccwQ(a.lon, a.lat, b.lon, b.lat, d.lon, d.lat));
        };
        for (let i = 1; i < stArr.length - 1; i++) {
          const a = stArr[i - 1], b = stArr[i], c = stArr[i + 1];
          if (!a || !b || !c) continue;
          const fa = String(a.floor || "U0").toUpperCase();
          if (fa !== String(b.floor || "U0").toUpperCase() || fa !== String(c.floor || "U0").toUpperCase()) continue;
          const d1 = haversineMeters(a.lat, a.lon, b.lat, b.lon);
          const d2 = haversineMeters(b.lat, b.lon, c.lat, c.lon);
          if (d1 >= 7 && d2 >= 7) {
            const b1 = bearingDeg(a.lat, a.lon, b.lat, b.lon);
            const b2 = bearingDeg(b.lat, b.lon, c.lat, c.lon);
            const turnAbs = Math.abs(((b2 - b1 + 540) % 360) - 180);
            if (turnAbs >= 145) severeHairpins++;
          }
        }
        for (let i = 0; i < stArr.length - 3; i++) {
          const a = stArr[i], b = stArr[i + 1];
          if (!a || !b) continue;
          const fa = String(a.floor || "U0").toUpperCase();
          if (fa !== String(b.floor || "U0").toUpperCase()) continue;
          for (let j = i + 2; j < stArr.length - 1; j++) {
            const c = stArr[j], d = stArr[j + 1];
            if (!c || !d) continue;
            if (String(c.floor || "U0").toUpperCase() !== fa || String(d.floor || "U0").toUpperCase() !== fa) continue;
            if (haversineMeters(b.lat, b.lon, c.lat, c.lon) < 0.8 || haversineMeters(a.lat, a.lon, d.lat, d.lon) < 0.8) continue;
            if (segCrossQ(a, b, c, d)) selfCross++;
          }
        }
        return { selfCross: selfCross, severeHairpins: severeHairpins };
      };

      // Step 2b: Promote a strictly better candidate to primary (OPT 0) when:
      //   (a) primary used Unmapped Floor Access (usesUnv) and a practical real Lift/Escalator/Stairs candidate exists, OR
      //   (b) same-floor string-pulled corridor fork is strictly shorter (>= 5 m) and clean with no self-crossing!
      let primQual = analyzeSameFloorPathQuality(primary.stops);
      if (rawCandidates.length) {
        let bestPromoIdx = -1;
        for (let ci = 0; ci < rawCandidates.length; ci++) {
          const cand = rawCandidates[ci];
          const r = cand.res, p = cand.prof;
          if (!r || !r.ok || r.tier !== 1 || !Array.isArray(r.stops) || r.stops.length < 2) continue;
          if (stepFree && (r.accessibilityStatus === "unavailable" || p.usesStairs || p.usesEsc)) continue;
          if (!primary.twoPhase && r.twoPhase) continue;
          if (sameStartEndFl && p.flCnt > 1) continue;
          if (!sameStartEndFl) {
            const cFls = new Set(r.stops.map(function (s) { return String((s && s.floor) || "U0").toUpperCase(); }));
            if (!cFls.has(effStartFl) || !cFls.has(effEndFl)) continue;
          }
          const candQual = analyzeSameFloorPathQuality(r.stops);
          const promoRealOverUnv = Boolean(primProf.usesUnv && !p.usesUnv && (r.totalMeters || 0) <= (primary.totalMeters || 0) * 1.35 + 120);
          const promoShorterSameFl = Boolean(
            sameStartEndFl && primFlCnt <= 1 && !p.usesUnv && (!r.usedWallFallback || primary.usedWallFallback) &&
            candQual.selfCross <= primQual.selfCross &&
            candQual.severeHairpins <= primQual.severeHairpins &&
            (r.totalMeters || 0) <= (primary.totalMeters || 0) - 1
          );
          const candHard = Array.isArray(r.costTuple) ? r.costTuple[0] : 0;
          const primHard = Array.isArray(primary.costTuple) ? primary.costTuple[0] : 0;
          const candUnv = Array.isArray(r.costTuple) ? r.costTuple[1] : 0;
          const primUnv = Array.isArray(primary.costTuple) ? primary.costTuple[1] : 0;
          const candOffB = Array.isArray(r.costTuple) ? r.costTuple[2] : 0;
          const primOffB = Array.isArray(primary.costTuple) ? primary.costTuple[2] : 0;
          const candUnconf = Array.isArray(r.unconfirmedStops) ? r.unconfirmedStops.length : 0;
          const primUnconf = Array.isArray(primary.unconfirmedStops) ? primary.unconfirmedStops.length : 0;
          const sfAccOk = !stepFree || (
            (r.accessibilityStatus === "verified_step_free" || r.accessibilityStatus === primary.accessibilityStatus) &&
            candUnconf <= primUnconf
          );
          const sfGainBonus = Boolean((p.modeKind === "lift" || p.modeKind === "ramp") && (primProf.modeKind === "stairs" || primProf.modeKind === "escalator"));
          const promoShorterCrossFl = Boolean(
            !sameStartEndFl && !p.usesUnv && (!r.usedWallFallback || primary.usedWallFallback) &&
            sfAccOk && candHard <= primHard && candUnv <= primUnv && candOffB <= primOffB && p.flCnt <= primFlCnt &&
            candQual.selfCross <= primQual.selfCross &&
            ((r.totalMeters || 0) <= (primary.totalMeters || 0) - (sfGainBonus ? 10 : 18) ||
              (!stepFree && (r.totalMeters || 0) <= (primary.totalMeters || 0) * 0.6 && ((primary.totalMeters || 0) - (r.totalMeters || 0)) >= 8))
          );
          if (promoRealOverUnv || promoShorterSameFl || promoShorterCrossFl) {
            if (bestPromoIdx < 0 || (r.totalMeters || 0) < (rawCandidates[bestPromoIdx].res.totalMeters || 0)) {
              bestPromoIdx = ci;
            }
          }
        }
        if (bestPromoIdx >= 0) {
          const oldPrim = { res: primary, prof: primProf, avoidUsed: avoidNodes };
          const promoted = rawCandidates.splice(bestPromoIdx, 1)[0];
          primary = promoted.res;
          primary.originClosed = originClosed;
          primary.targetClosed = targetClosed;
          if (closedWarning) primary.warning = mergeWarnings(primary.warning, closedWarning);
          primFlCnt = countRouteFloors(primary.stops);
          primProf = promoted.prof;
          primQual = analyzeSameFloorPathQuality(primary.stops);
          rawCandidates.push(oldPrim);
        }
      }

      // Strict Practicality & Distinctness Filter -> Max 3 Total Route Options (Primary + up to 2 practical alternatives)
      const accepted = [{ res: primary, prof: primProf, avoidUsed: avoidNodes }];
      const practicalPool = [];
      for (let ci = 0; ci < rawCandidates.length; ci++) {
        const cand = rawCandidates[ci];
        const r = cand.res;
        const p = cand.prof;
        if (!r || !r.ok || r.tier !== 1 || !Array.isArray(r.stops) || r.stops.length < 2) continue;
        // 1. Respect user's Step-Free & Fire Evacuation requirements strictly
        if (stepFree && (r.accessibilityStatus === "unavailable" || p.usesStairs || p.usesEsc)) continue;
        if (disableAllLifts && p.usesLift) continue;
        // 2. Reject degraded wall-fallback or synthetic Floor Access when primary is clean
        if (!primary.usedWallFallback && r.usedWallFallback) continue;
        if (!primProf.usesUnv && p.usesUnv) continue;
        // 3. Reject same-floor vertical bounces or cross-floor floor-flattening
        if (sameStartEndFl && p.flCnt > 1) continue;
        if (!sameStartEndFl) {
          const cFls = new Set(r.stops.map(function (s) { return String((s && s.floor) || "U0").toUpperCase(); }));
          if (!cFls.has(effStartFl) || !cFls.has(effEndFl)) continue;
        }
        if (!primary.twoPhase && r.twoPhase) continue;
        // 3b. Reject pretzel/self-crossing alternates on BOTH same-floor AND cross-floor routes,
        // and reject severe U-turn hairpins, inverted shorter same-floor alternates, or opposite-wall back-door exits on single-frontage retail shops!
        const candQual = analyzeSameFloorPathQuality(r.stops);
        if (primQual.selfCross === 0 && candQual.selfCross > 0) continue;
        if (sameStartEndFl && primFlCnt <= 1) {
          if (primQual.severeHairpins === 0 && candQual.severeHairpins > 0) continue;
          if ((r.totalMeters || 0) < (primary.totalMeters || 0)) continue;
          if (Array.isArray(primary.stops) && primary.stops.length >= 3 && r.stops.length >= 3) {
            const RETAIL_ALT_CATS = { shop: 1, dining: 1, cafe: 1, restaurant: 1, pharmacy: 1, bank: 1, office: 1, health: 1, services: 1, kiosk: 1 };
            const angD = function (b1, b2) { return Math.abs(((b2 - b1 + 540) % 360) - 180); };
            const fromCatA = String((fromObj && fromObj.category) || "").toLowerCase();
            const toCatA = String((targetObj && targetObj.category) || "").toLowerCase();
            if (RETAIL_ALT_CATS[fromCatA]) {
              const p0 = primary.stops[0], p1 = primary.stops[1], c0 = r.stops[0], c1 = r.stops[1];
              if (haversineMeters(p0.lat, p0.lon, p1.lat, p1.lon) >= 2 && haversineMeters(c0.lat, c0.lon, c1.lat, c1.lon) >= 2) {
                if (angD(bearingDeg(p0.lat, p0.lon, p1.lat, p1.lon), bearingDeg(c0.lat, c0.lon, c1.lat, c1.lon)) >= 125) continue;
              }
            }
            if (RETAIL_ALT_CATS[toCatA]) {
              const pn = primary.stops[primary.stops.length - 1], pm = primary.stops[primary.stops.length - 2];
              const cn = r.stops[r.stops.length - 1], cm = r.stops[r.stops.length - 2];
              if (haversineMeters(pn.lat, pn.lon, pm.lat, pm.lon) >= 2 && haversineMeters(cn.lat, cn.lon, cm.lat, cm.lon) >= 2) {
                if (angD(bearingDeg(pn.lat, pn.lon, pm.lat, pm.lon), bearingDeg(cn.lat, cn.lon, cm.lat, cm.lon)) >= 125) continue;
              }
            }
          }
        } else if (primQual.severeHairpins === 0 && candQual.severeHairpins > 1) {
          continue;
        }
        // 4. Strict Practical Detour Ceiling (no absurd detours!)
        const isDistinctVertMode = (!sameStartEndFl || primFlCnt > 1) && p.modeKind !== primProf.modeKind;
        const maxPracticalM = isDistinctVertMode
          ? Math.max(primary.totalMeters + 15, Math.min(primary.totalMeters * ROUTING_CONFIG.altMaxVertDetourRatio + 90, primary.totalMeters + ROUTING_CONFIG.altMaxVertDetourAbsM))
          : Math.max(primary.totalMeters + 12, Math.min(primary.totalMeters * ROUTING_CONFIG.altMaxDetourRatio + 45, primary.totalMeters + ROUTING_CONFIG.altMaxDetourAbsM));
        if ((r.totalMeters || 0) > maxPracticalM) continue;
        // 5. Reject routes that take > 4 extra minutes on short indoor trips
        if (((r.totalMeters || 0) - (primary.totalMeters || 0)) > 240) continue;
        practicalPool.push({ res: r, prof: p, avoidUsed: cand.avoidUsed, isDistinctVertMode: isDistinctVertMode });
      }
      // Prioritize distinct vertical modes (e.g. Lift vs Escalator vs Stairs), then shortest practical distance
      practicalPool.sort(function (a, b) {
        const modeRank = function (item) {
          if (item.isDistinctVertMode && (item.prof.modeKind === "lift" || item.prof.modeKind === "ramp")) return 0;
          if (item.isDistinctVertMode) return 1;
          return 2;
        };
        const ra = modeRank(a), rb = modeRank(b);
        if (ra !== rb) return ra - rb;
        return (a.res.totalMeters || 0) - (b.res.totalMeters || 0);
      });

      // Strict Distinct-Type Filter: show extra routes ONLY when they are completely different types
      // (walking, steps/escalator, lift) — never clutter with duplicate same-mode corridor loops or duplicate lift shafts!
      const canonicalRouteBucket = function (prof) {
        const mk = String((prof && prof.modeKind) || "corridor").toLowerCase();
        if (mk === "lift") return "lift";
        if (mk === "stairs" || mk === "escalator" || mk === "lift_stairs" || mk === "lift_escalator") return "steps_escalator";
        return "walking"; // corridor, ramp, flat walking
      };
      for (let pi = 0; pi < practicalPool.length && accepted.length < 3; pi++) {
        const cand = practicalPool[pi];
        let isDup = false;
        const candBucket = canonicalRouteBucket(cand.prof);
        for (let ai = 0; ai < accepted.length; ai++) {
          const ex = accepted[ai];
          if (opts.allowSameModeAlternatives !== true) {
            if (candBucket === canonicalRouteBucket(ex.prof)) { isDup = true; break; }
          } else if (!sameStartEndFl || primFlCnt > 1) {
            // Cross-floor (opt-in same-mode): must differ in vertical mode OR use a physically distinct vertical connector shaft!
            const exVertSet = new Set(ex.prof.allVertIds || []);
            const sharesVertNode = (cand.prof.allVertIds || []).some(function (id) { return exVertSet.has(id); });
            const divMVert = computeSpatialDivergenceM(cand.res.stops, ex.res.stops);
            const samePhysicalShaft = sharesVertNode || divMVert < 18;
            if (cand.prof.vertSig === ex.prof.vertSig && samePhysicalShaft) { isDup = true; break; }
            if (cand.prof.modeKind === ex.prof.modeKind && cand.prof.primaryConnLabel.toLowerCase() === ex.prof.primaryConnLabel.toLowerCase() && samePhysicalShaft) {
              isDup = true; break;
            }
          } else {
            // Same-floor (opt-in same-mode): must genuinely diverge spatially and share < 65% of intermediate stops
            const minDivSameFlM = Math.max(
              ROUTING_CONFIG.altMinDivergenceFloorM,
              Math.min(ROUTING_CONFIG.altMinDivergenceCeilM, (primary.totalMeters || 0) * ROUTING_CONFIG.altMinDivergenceRatio)
            );
            const divM = computeSpatialDivergenceM(cand.res.stops, ex.res.stops);
            const sharedRatio = computeSharedStopRatio(cand.res.stops, ex.res.stops);
            if (divM < minDivSameFlM || sharedRatio >= ROUTING_CONFIG.altMaxSharedRatio) { isDup = true; break; }
          }
        }
        if (!isDup) accepted.push(cand);
      }

      const routeOptions = accepted.map(function (item, idx) {
        return buildRouteOptionEntry(item.res, item.prof, idx, primary.totalMeters, item.avoidUsed);
      });
      // Disambiguate identically labeled distinct shafts (e.g., two separate "Passenger Lift" banks)
      const seenLabelPairs = Object.create(null);
      for (let ri = 0; ri < routeOptions.length; ri++) {
        const ro = routeOptions[ri];
        const lk = String(ro.title || "").toLowerCase() + "|" + String(ro.subtitle || "").toLowerCase();
        if (seenLabelPairs[lk]) {
          const altNum = ++seenLabelPairs[lk];
          const baseSub = ro.subtitle || ro.title || "Alternate";
          ro.subtitle = baseSub + " (Alt" + (altNum > 2 ? (" " + (altNum - 1)) : "") + ")";
          ro.tradeoffLabel = (ro.title + " · " + ro.subtitle) + (ro.isPrimary ? "" : (" (" + ro.deltaLabel + ")"));
        } else {
          seenLabelPairs[lk] = 1;
        }
      }
      primary.routeOptions = routeOptions;
      primary.selectedRouteIdx = 0;
      primary.alternatives = routeOptions.slice(1);
      return primary;
    }

    // --- TIER 2: Zero-Graph Smart Connector Routing (Structured Accessibility + Multilingual Fallback) ---
    // If Tier-1 graph explicitly covers this venue and proved NO path exists due to outages / fire evacuation / missing step-free lifts,
    // NEVER bypass the blockage with a straight-line Tier-2 route claiming "Verified Step-Free"!
    const skipTier2DueToBlock = Boolean(graphOutageBlocked || graphStepFreeBlocked || opts.skipTier2Connectors);
    const targetBldg = normBldg(targetObj.building);
    const fromBldg = normBldg(fromObj.building);
    const packHasUnofficialGraph = graphs.some(function (g) { return g && String(g.status || "").toLowerCase() === "unofficial"; });
    const normT2VertBase = function (raw) {
      const s = String(raw || "")
        .replace(/\s*\([^)]*\)\s*/g, " ")
        .replace(/\b(?:floor|fl\.?|level|lvl\.?)\s*[a-z0-9.\-]+\b/gi, " ")
        .replace(/\b(?:ground|basement|mezzanine|upper|lower)\b/gi, " ")
        .replace(/\b(?:u\d+(?:\.\d+)?|d\d+(?:\.\d+)?|b\d+|l\d+)\b/gi, " ")
        .replace(/[^a-z0-9]+/gi, " ")
        .trim()
        .toLowerCase();
      if (!s || /^(?:(?:passenger|public|main)\s+)?(?:lifts?|elevators?|escalators?|stairs?|staircases?|stairwells?|stairways?|ramps?)$/.test(s)) return "";
      return s;
    };
    const t2VertKindOf = function (sp) {
      const cat = String((sp && sp.category) || "").toLowerCase();
      const lbl = String(((sp && sp.label) || "") + " " + ((sp && sp.spot) || "")).toLowerCase();
      if (cat === "lift" || cat === "elevator" || ACC_LIFT_ALLOW_RE.test(lbl)) return "lift";
      if (cat === "escalator" || /\bescalators?\b/.test(lbl)) return "escalator";
      if (cat === "stairs" || /\b(?:stairs?|stairwell|stairway|staircase)\b/.test(lbl)) return "stairs";
      if (cat === "ramp" || /\bramp\b/.test(lbl)) return "ramp";
      return "";
    };
    // Propagate lift/vertical closures across EVERY floor listing of the same shaft (fixes closing U0 pin still allowing U1 pin)
    const t2BlockedVertCoords = [];
    const t2BlockedVertNames = Object.create(null);
    for (let i = 0; i < decodedDir.length; i++) {
      const sp = decodedDir[i];
      const vk = t2VertKindOf(sp);
      if (!vk) continue;
      const rawItem = spots.find(function (x) { return x && (x.code === sp.code || (sp.origCode && x.code === sp.origCode) || (x.origCode && x.origCode === sp.code)); }) || sp;
      const isClosed = isItemInAvoidSet(sp) || isItemInAvoidSet(rawItem) || rawItem.blocked === true || rawItem.publicAccess === false ||
        /^(?:out_of_service|closed|restricted|unavailable|broken)$/i.test(String(rawItem.status || "")) ||
        (rawItem.accessibility && (rawItem.accessibility.publicAccess === false || /^(?:out_of_service|closed|restricted|unavailable|broken)$/i.test(String(rawItem.accessibility.status || ""))));
      if (!isClosed) continue;
      const bn = normT2VertBase(sp.label);
      if (bn) t2BlockedVertNames[vk + "|" + bn] = true;
      t2BlockedVertCoords.push({ kind: vk, lat: sp.lat, lon: sp.lon, base: bn });
    }
    const isT2ShaftBlocked = function (sp) {
      const vk = t2VertKindOf(sp);
      if (!vk) return false;
      const bn = normT2VertBase(sp.label);
      if (bn && t2BlockedVertNames[vk + "|" + bn]) return true;
      for (let bi = 0; bi < t2BlockedVertCoords.length; bi++) {
        const b = t2BlockedVertCoords[bi];
        if (b.kind !== vk) continue;
        if (bn && b.base && bn !== b.base) continue;
        if (haversineMeters(sp.lat, sp.lon, b.lat, b.lon) <= 5) return true;
      }
      return false;
    };
    // Build served floor sets per vertical shaft across directory spots so a lift listed only for U0 & U1 is never assumed to reach U3
    const t2ShaftFloorsByKey = Object.create(null);
    const t2ShaftExplicitByKey = Object.create(null);
    const t2ShaftKeyOf = function (sp, vk) {
      const bn = normT2VertBase(sp.label);
      if (bn) return vk + "|n:" + bn + "|" + (sp.bldgNorm || "");
      return vk + "|g:" + Math.round(sp.lat * 20000) + "," + Math.round(sp.lon * 20000);
    };
    for (let i = 0; i < decodedDir.length; i++) {
      const sp = decodedDir[i];
      const vk = t2VertKindOf(sp);
      if (!vk) continue;
      const rawItem = spots.find(function (x) { return x && (x.code === sp.code || (sp.origCode && x.code === sp.origCode) || (x.origCode && x.origCode === sp.code)); }) || sp;
      const sk = t2ShaftKeyOf(sp, vk);
      if (!t2ShaftFloorsByKey[sk]) t2ShaftFloorsByKey[sk] = Object.create(null);
      if (sp.floor) t2ShaftFloorsByKey[sk][String(sp.floor).toUpperCase()] = true;
      const explicitFls = Array.isArray(rawItem.servedFloors) ? rawItem.servedFloors : (Array.isArray(rawItem.floors) ? rawItem.floors : null);
      if (explicitFls && explicitFls.length) {
        t2ShaftExplicitByKey[sk] = true;
        for (let fi = 0; fi < explicitFls.length; fi++) {
          const fk = String(explicitFls[fi] || "").trim().toUpperCase();
          if (fk) t2ShaftFloorsByKey[sk][fk] = true;
        }
      }
    }
    const NON_ENTRANCE_CATS = { shop: 1, dining: 1, cafe: 1, restaurant: 1, restroom: 1, toilet: 1, accessible_toilet: 1, parking: 1, car_park: 1, office: 1, cinema: 1, bank: 1, pharmacy: 1, health: 1, services: 1, entertainment: 1, anchor: 1, supermarket: 1, department_store: 1, kiosk: 1, room: 1, aed: 1, hotel: 1, bar: 1, bakery: 1, lecture: 1 };
    const candidates = [];
    for (let i = 0; !skipTier2DueToBlock && i < decodedDir.length; i++) {
      const sp = decodedDir[i];
      if (sp.code === fromObj.code || sp.code === targetObj.code) continue;
      if (isItemInAvoidSet(sp) || isT2ShaftBlocked(sp) || isEmergencyExitItem(sp)) continue;
      if (!sp.isOfficial && !includeUnreviewed) continue;
      const rawDirItem = spots.find(function (x) { return x && (x.code === sp.code || (sp.origCode && x.code === sp.origCode) || (x.origCode && x.origCode === sp.code)); }) || sp;
      if (isEmergencyExitItem(rawDirItem)) continue;
      const rawTier = String(rawDirItem.accessTier || sp.accessTier || "public").toLowerCase();
      if (RESTRICTED_TIER_RE.test(rawTier) && !(Array.isArray(opts.allowedTiers) && opts.allowedTiers.indexOf(rawTier) >= 0)) continue;
      if (rawDirItem.blocked === true || rawDirItem.publicAccess === false || /^(?:out_of_service|closed|restricted|unavailable|broken)$/i.test(String(rawDirItem.status || "")) || (rawDirItem.accessibility && (rawDirItem.accessibility.publicAccess === false || /^(?:out_of_service|closed|restricted|unavailable|broken)$/i.test(String(rawDirItem.accessibility.status || ""))))) continue;
      const effOfficial = sp.isOfficial && !packHasUnofficialGraph;
      const acc = classifyAccessibility(rawDirItem, { isOfficial: effOfficial });
      const lblLow = (sp.label + " " + sp.spot).toLowerCase();
      const isRamp = sp.category === "ramp" || acc.kind === "ramp";
      const isEscExplicit = sp.category === "escalator" || acc.kind === "escalator" || acc.reason === "escalator";
      const isStairExplicit = sp.category === "stairs" || acc.kind === "stairs" || acc.reason === "stairs";
      const isLiftCandidate = !isRamp && !isEscExplicit && !isStairExplicit && (sp.category === "lift" || sp.category === "elevator" || acc.kind === "passenger_lift" || acc.kind === "platform_lift" || (acc.state !== "blocked" && ACC_LIFT_ALLOW_RE.test(sp.label + " " + sp.spot)));
      if (skipLifts && isLiftCandidate) continue;
      const isLift = !skipLifts && isLiftCandidate;
      const isEscalator = !isLift && !isRamp && (isEscExplicit || /\bescalators?\b/.test(lblLow));
      const isStairs = !isLift && !isRamp && !isEscalator && (isStairExplicit || /\b(stairs?|stairwell|stairway|staircase)\b/.test(lblLow));
      const canMatchEntLabel = !NON_ENTRANCE_CATS[sp.category];
      const isEntrance = emergencyMode !== "lockdown" && !isLift && !isLiftCandidate && !isRamp && !isEscalator && !isStairs && (sp.category === "entrance" || (canMatchEntLabel && /\b(entrance|gate|door|lobby|reception)\b/.test(lblLow) && !ACC_HARD_RESTRICT_RE.test(sp.label + " " + sp.spot) && !ACC_CONNECTOR_RESTRICT_RE.test(sp.label + " " + sp.spot) && !EMERGENCY_EXIT_RE.test(sp.label + " " + sp.spot)));
      if (!isLift && !isRamp && !isEscalator && !isStairs && !isEntrance) continue;
      const vkC = t2VertKindOf(sp);
      const skC = vkC ? t2ShaftKeyOf(sp, vkC) : "";
      candidates.push(Object.assign({}, sp, {
        acc: acc,
        servedFloors: skC ? t2ShaftFloorsByKey[skC] : null,
        hasExplicitFloors: Boolean(skC && t2ShaftExplicitByKey[skC]),
        isLift: isLift, isRamp: isRamp, isEscalator: isEscalator, isStairs: isStairs, isEntrance: isEntrance,
        sameTargetBldg: Boolean(targetBldg && sp.bldgNorm === targetBldg),
        sameFromBldg: Boolean(fromBldg && sp.bldgNorm === fromBldg)
      }));
    }

    function buildConnectorSteps(stopChain) {
      const outSteps = [];
      let prevBrg = null;
      for (let i = 0; i < stopChain.length - 1; i++) {
        const a = stopChain[i], b = stopChain[i + 1];
        const aDec = Object.assign({}, decode(a.code), { floor: a.floor || decode(a.code).floor || "U0" });
        const bDec = Object.assign({}, decode(b.code), { floor: b.floor || decode(b.code).floor || "U0" });
        const legNav = navigate3D(aDec, bDec, { units: units });
        const distM = Math.round(legNav.horizontalMeters);
        const turn = (prevBrg !== null && distM >= 5) ? computeRelativeTurn(prevBrg, legNav.bearing) : null;
        let instruction = "";
        let icon = "🚶";
        let edgeType = "walk";
        if (a.role === "connector" && (legNav.verticalAction === "up" || legNav.verticalAction === "down")) {
          icon = legNav.verticalAction === "up" ? "▲" : "▼";
          const aLblLow = String((a.label || "") + " " + (a.spot || "")).toLowerCase();
          const aIsEsc = a.category === "escalator" || a.isEscalator || /\bescalators?\b/.test(aLblLow);
          const aIsRamp = !aIsEsc && (a.category === "ramp" || a.isRamp || /\bramp\b/.test(aLblLow));
          const aIsStair = !aIsEsc && !aIsRamp && (a.category === "stairs" || a.isStairs || /\b(stairs?|stairwell|stairway|staircase)\b/.test(aLblLow));
          const aIsLift = !aIsEsc && !aIsRamp && !aIsStair && (a.category === "lift" || a.category === "elevator" || a.isLift || /\b(lift|elevator)\b/.test(aLblLow));
          edgeType = aIsEsc ? "escalator" : (aIsRamp ? "ramp" : (aIsLift ? "lift" : "stairs"));
          const cleanVert = String(legNav.verticalHeadline || "").toLowerCase().replace(/^go\s+/, "");
          const sameShaftLbl = distM < 4 && String(a.label || "").trim().toLowerCase() === String(b.label || "").trim().toLowerCase();
          instruction = "Take " + a.label + (cleanVert ? (" " + cleanVert) : "") +
            (distM >= 4 ? (", then walk " + formatDist(distM, units) + " " + legNav.compassDirection + " to " + b.label) : (sameShaftLbl ? "" : (" to " + b.label)));
          prevBrg = distM >= 5 ? legNav.bearing : null;
        } else {
          const turnPrefix = turn && turn.action !== "straight" ? (turn.headline + " and walk ") : "Walk ";
          const bLblLow = String((b.label || "") + " " + (b.spot || "")).toLowerCase();
          const bIsEsc = b.category === "escalator" || b.isEscalator || /\bescalators?\b/.test(bLblLow);
          const bIsRamp = !bIsEsc && (b.category === "ramp" || b.isRamp || /\bramp\b/.test(bLblLow));
          const bIsStair = !bIsEsc && !bIsRamp && (b.category === "stairs" || b.isStairs || /\b(stairs?|stairwell|stairway|staircase)\b/.test(bLblLow));
          const bIsLift = !bIsEsc && !bIsRamp && !bIsStair && (b.category === "lift" || b.category === "elevator" || b.isLift || /\b(lift|elevator)\b/.test(bLblLow));
          icon = b.role === "entrance" ? "🚪" : (b.role === "connector" ? (bIsEsc ? "↕️" : (bIsRamp ? "♿" : (bIsLift ? "🛗" : "🪜"))) : (turn ? turn.arrow : "🚶"));
          instruction = turnPrefix + formatDist(distM, units) + " " + legNav.compassDirection + " to " + b.label;
          if (b.role === "target" && (legNav.verticalAction === "up" || legNav.verticalAction === "down")) {
            instruction += " (" + String(legNav.verticalHeadline || "").toLowerCase().replace(/^go\s+/, "") + ")";
          }
          prevBrg = distM >= 5 ? legNav.bearing : prevBrg;
        }
        outSteps.push({
          index: i + 1, fromCode: a.code, toCode: b.code,
          fromLabel: a.label, toLabel: b.label,
          fromFloor: a.floor || "U0", toFloor: b.floor || "U0",
          edgeType: edgeType, meters: distM, bearing: Math.round(legNav.bearing),
          icon: icon, instruction: instruction
        });
      }
      return outSteps;
    }

    const directFlNav = navigate3D(
      Object.assign({}, fromObj.dec, { floor: fromObj.floor || fromObj.dec.floor || "U0" }),
      Object.assign({}, targetObj.dec, { floor: targetObj.floor || targetObj.dec.floor || "U0" }),
      { units: units }
    );
    const needVertical = directFlNav.verticalAction === "up" || directFlNav.verticalAction === "down";
    const emergencyBannerMsg = emergencyMode === "fire_evacuation"
      ? "🚨 Fire evacuation active — all lifts disabled. Do NOT use lifts; follow illuminated physical exit signs & venue staff."
      : (emergencyMode === "lockdown"
        ? "🚨 SECURITY LOCKDOWN ACTIVE — Shelter in place and follow venue staff or police instructions immediately."
        : (emergencyMode === "hazard"
          ? "⚠ ACTIVE VENUE HAZARD ALERT — Follow on-site safety signs and venue staff instructions."
          : (disableAllLifts ? "⚠ All lifts are currently disabled venue-wide." : "")));
    const outageBlockMsg = emergencyBannerMsg || (graphOutageBlocked ? "⚠ Route blocked by active lift/corridor closure — follow on-site signage or ask venue staff." : "");
    const effPortalWarn = (emergencyMode === "lockdown" || emergencyMode === "fire_evacuation") ? "" : portalBlockWarning;
    let stepFreeWarning = mergeWarnings(
      mergeWarnings(
        outageBlockMsg || (graphStepFreeBlocked ? "No step-free lift path available for this venue — check lift availability." : effPortalWarn),
        (graphOutageBlocked && emergencyBannerMsg && emergencyMode !== "fire_evacuation" && emergencyMode !== "lockdown")
          ? "⚠ Route blocked by active closure — follow on-site signage."
          : (graphStepFreeBlocked && emergencyBannerMsg ? "No step-free path available — verify with staff." : (!outageBlockMsg ? effPortalWarn : ""))
      ),
      closedWarning
    );

    if (needVertical) {
      const allVerts = candidates.filter(function (c) { return c.isLift || c.isRamp || c.isEscalator || c.isStairs; });
      const bldgVerts = allVerts.filter(function (c) { return c.sameTargetBldg || c.sameFromBldg; });
      const pool = bldgVerts.length ? bldgVerts : allVerts.filter(function (c) {
        return haversineMeters(c.lat, c.lon, targetObj.lat, targetObj.lon) <= Math.max(150, directNav.horizontalMeters * 1.5);
      });
      const fFlReq = String(fromObj.floor || "U0").toUpperCase();
      const tFlReq = String(targetObj.floor || "U0").toUpperCase();
      const allowedVerts = pool.filter(function (c) {
        if (stepFree && !((c.isLift || c.isRamp) && !c.isEscalator && !c.isStairs && c.acc.state !== "blocked")) return false;
        if (!stepFree && !(c.isLift || c.isRamp || c.isEscalator || c.isStairs)) return false;
        // If this lift/shaft has explicit servedFloors or >= 2 floor listings in the directory, only use it if it actually serves BOTH floors!
        if (c.servedFloors) {
          const flKeys = Object.keys(c.servedFloors);
          if ((c.hasExplicitFloors || flKeys.length >= 2) && (!c.servedFloors[fFlReq] || !c.servedFloors[tFlReq])) {
            return false;
          }
        }
        return true;
      });
      let bestV = null, bestVScore = Infinity;
      const maxDetourM = Math.max(160, directNav.horizontalMeters * 2.6 + 80);
      for (let i = 0; i < allowedVerts.length; i++) {
        const v = allowedVerts[i];
        const d1 = haversineMeters(fromObj.lat, fromObj.lon, v.lat, v.lon);
        const d2 = haversineMeters(v.lat, v.lon, targetObj.lat, targetObj.lon);
        if (d1 + d2 > maxDetourM) continue;
        // Prefer connectors on the origin or destination floor — never bounce via an off-band floor (e.g., U0->U2->U1 or U0->D1->U1)
        const vFl = String(v.floor || "").toUpperCase();
        const fFl = String(fromObj.floor || "U0").toUpperCase();
        const tFl = String(targetObj.floor || "U0").toUpperCase();
        const flPen = (vFl === fFl) ? 0 : (vFl === tFl ? 4 : 70);
        const pen = stepFree ? v.acc.penalty : ((v.isLift ? 10 : (v.isRamp ? 8 : (v.isEscalator ? 10 : 14))) + (v.isOfficial ? 0 : 25));
        const sc = d1 + d2 + pen + flPen;
        if (sc < bestVScore) { bestVScore = sc; bestV = v; }
      }
      if (bestV) {
        const chain = [{ code: fromObj.code, label: fromObj.label, floor: fromObj.floor, lat: fromObj.lat, lon: fromObj.lon, category: fromObj.category, role: "origin" }];
        const unconf = [];
        const isOutsideTarget = (!fromObj.floor || fromObj.floor === "U0") && (!fromBldg || fromBldg !== targetBldg);
        const dToLift = haversineMeters(fromObj.lat, fromObj.lon, bestV.lat, bestV.lon);
        let pickedEnt = null;
        if (isOutsideTarget && targetBldg && dToLift > entThreshM) {
          const bldgEnts = candidates.filter(function (c) {
            if (!c.isEntrance || !c.sameTargetBldg) return false;
            if (c.portalDirection === "exit_only") return false;
            if (stepFree && c.acc.state === "blocked") return false;
            return true;
          });
          let bestE = null, bestEScore = Infinity;
          for (let i = 0; i < bldgEnts.length; i++) {
            const e = bldgEnts[i];
            const de1 = haversineMeters(fromObj.lat, fromObj.lon, e.lat, e.lon);
            const de2 = haversineMeters(e.lat, e.lon, bestV.lat, bestV.lon);
            if (de1 <= 8 || de2 <= 8 || (de1 + de2 > dToLift * 1.55 + 45)) continue;
            const sc = de1 + de2 + (stepFree ? e.acc.penalty : (e.isOfficial ? 0 : 25));
            if (sc < bestEScore) { bestEScore = sc; bestE = e; }
          }
          if (bestE) {
            pickedEnt = bestE;
            chain.push({ code: bestE.code, label: bestE.label, floor: bestE.floor, lat: bestE.lat, lon: bestE.lon, category: "entrance", role: "entrance", accState: bestE.acc.state });
            if (stepFree && bestE.acc.state !== "verified_step_free") unconf.push(bestE.label);
          }
        }
        const vCat = bestV.isRamp ? "ramp" : (bestV.isLift ? "lift" : (bestV.isEscalator ? "escalator" : "stairs"));
        const vFromFl = String((pickedEnt && pickedEnt.floor) || fromObj.floor || "U0").toUpperCase();
        const vToFl = String(targetObj.floor || "U0").toUpperCase();
        let bestVSpot = "LIFT";
        try { bestVSpot = (decode(bestV.code).spot || "LIFT").slice(0, 7); } catch (e) {}
        const vFromCode = (vFromFl === String(bestV.floor || "").toUpperCase())
          ? bestV.code
          : encode(bestV.lat, bestV.lon, { floor: vFromFl, spot: bestVSpot }).code;
        chain.push({ code: vFromCode, label: bestV.label, floor: vFromFl, lat: bestV.lat, lon: bestV.lon, category: vCat, role: "connector", accState: bestV.acc.state });
        // Always emit the paired upper/lower vertical shaft exit stop at the exact same (lat, lon) so lifts/stairs
        // rise STRAIGHT VERTICALLY between floors and NEVER fly diagonally across floor slabs!
        if (vToFl && vToFl !== vFromFl) {
          const vToCode = (vToFl === String(bestV.floor || "").toUpperCase())
            ? bestV.code
            : encode(bestV.lat, bestV.lon, { floor: vToFl, spot: bestVSpot }).code;
          chain.push({ code: vToCode, label: bestV.label, floor: vToFl, lat: bestV.lat, lon: bestV.lon, category: vCat, role: "connector", accState: bestV.acc.state });
        }
        if (stepFree && bestV.acc.state !== "verified_step_free") unconf.push(bestV.label);
        chain.push({ code: targetObj.code, label: targetObj.label, floor: targetObj.floor, lat: targetObj.lat, lon: targetObj.lon, category: targetObj.category, role: "target" });
        const viaLblParts = [];
        chain.slice(1, -1).forEach(function (s) {
          if (s.label && viaLblParts[viaLblParts.length - 1] !== s.label) viaLblParts.push(s.label);
        });
        // Tier-2 spot-list fallback has NO connected indoor corridor graph: check endpoint accessibility and NEVER award "verified_step_free"!
        const fromDirSp = spots.find(function (x) { return x && (x.code === fromObj.code || x.origCode === fromObj.code); });
        const targetDirSp = spots.find(function (x) { return x && (x.code === targetObj.code || x.origCode === targetObj.code); });
        let t2EndpointWarn = "";
        if (stepFree) {
          if (fromDirSp && classifyAccessibility(fromDirSp, { isOfficial: !packHasUnofficialGraph }).state === "blocked") {
            unconf.push(fromObj.label);
            t2EndpointWarn = mergeWarnings(t2EndpointWarn, "⚠ Starting point (" + fromObj.label + ") is marked not step-free.");
          }
          if (targetDirSp && classifyAccessibility(targetDirSp, { isOfficial: !packHasUnofficialGraph }).state === "blocked") {
            unconf.push(targetObj.label);
            t2EndpointWarn = mergeWarnings(t2EndpointWarn, "⚠ Destination (" + targetObj.label + ") is marked not step-free.");
          }
          if (!unconf.length) unconf.push(bestV.label || "Unmapped indoor corridor");
        }
        const viaLbl = viaLblParts.join(" → ");
        const accStatus = !stepFree ? "standard" : "partial_unconfirmed";
        const accBadge = !stepFree ? "" : ("⚠ Step-Free Unconfirmed (no mapped indoor corridor path) — verify at " + (unconf[0] || bestV.label));
        const outdoorM = pickedEnt ? Math.round(haversineMeters(fromObj.lat, fromObj.lon, pickedEnt.lat, pickedEnt.lon)) : 0;
        const primaryT2 = finalizeRoute(2, "smart-connector", "Smart Area Route · via " + viaLbl, chain, buildConnectorSteps(chain), {
          warning: mergeWarnings(stepFreeWarning, t2EndpointWarn),
          originClosed: originClosed,
          targetClosed: targetClosed,
          accessibilityStatus: accStatus,
          accessibilityBadge: accBadge,
          unconfirmedStops: unconf,
          usedLiftIds: bestV.isLift ? [bestV.code] : [],
          usedLiftLabels: bestV.isLift ? [bestV.label] : [],
          usedEscalatorIds: bestV.isEscalator ? [bestV.code] : [],
          usedEscalatorLabels: bestV.isEscalator ? [bestV.label] : [],
          usesRamp: Boolean(bestV.isRamp),
          twoPhase: Boolean(pickedEnt && outdoorM > 220),
          outdoorMeters: outdoorM,
          indoorEntryIdx: pickedEnt ? 1 : 0,
          alternatives: []
        });
        if (stepFree && !opts.skipAlternatives && bestV.isLift && allowedVerts.length >= 2) {
          const altRes = computeOptimalAreaRoute(fromInput, targetInput, directorySpots, Object.assign({}, opts, {
            avoidCodes: avoidCodes.concat([bestV.code]), skipAlternatives: true
          }));
          if (altRes && altRes.ok && altRes.tier === 2 && altRes.totalMeters <= primaryT2.totalMeters * 2.2 + 140) {
            const diffM = altRes.totalMeters - primaryT2.totalMeters;
            const diffStr = (diffM >= 0 ? "+" : "-") + formatDist(Math.abs(diffM), units);
            primaryT2.alternatives = [{
              tradeoffLabel: (altRes.usesRamp ? "Zero-Wait Ramp" : ("Backup Lift: " + (altRes.viaConnectors[altRes.viaConnectors.length - 1] || "Alt"))) + " (" + diffStr + ")",
              methodLabel: altRes.methodLabel,
              totalMeters: altRes.totalMeters,
              accessibilityStatus: altRes.accessibilityStatus,
              accessibilityBadge: altRes.accessibilityBadge,
              avoidCodes: avoidCodes.concat([bestV.code]),
              stops: altRes.stops,
              viaConnectors: altRes.viaConnectors
            }];
          }
        }
        return primaryT2;
      } else if (stepFree && (pool.length > 0 || avoidCodes.length > 0)) {
        stepFreeWarning = avoidCodes.length
          ? "Avoided lift unavailable — no other step-free lift/ramp registered for this building."
          : "No verified public step-free lift/ramp registered for this building — showing direct 3D bearing.";
      }
    } else if (directNav.horizontalMeters > entThreshM) {
      // Never route a same-floor upper/basement journey (e.g. U2 -> U2) through a Ground (U0) entrance without a lift!
      const sameFlNorm = String(fromObj.floor || "U0").toUpperCase();
      const bldgEnts = candidates.filter(function (c) {
        const cFlNorm = String(c.floor || "U0").toUpperCase();
        return c.isEntrance && c.portalDirection !== "exit_only" && cFlNorm === sameFlNorm && (!stepFree || c.acc.state !== "blocked") &&
          (targetBldg ? c.sameTargetBldg : (haversineMeters(c.lat, c.lon, targetObj.lat, targetObj.lon) <= 120));
      });
      if (bldgEnts.length && (!fromBldg || fromBldg !== targetBldg || directNav.horizontalMeters > 45)) {
        let bestE = null, bestEScore = Infinity;
        for (let i = 0; i < bldgEnts.length; i++) {
          const e = bldgEnts[i];
          const de1 = haversineMeters(fromObj.lat, fromObj.lon, e.lat, e.lon);
          const de2 = haversineMeters(e.lat, e.lon, targetObj.lat, targetObj.lon);
          if (de1 <= 8 || de2 <= 8) continue;
          if (de1 + de2 > directNav.horizontalMeters * 1.85 + 30) continue;
          const sc = de1 + de2 + (stepFree ? e.acc.penalty : (e.isOfficial ? 0 : 25));
          if (sc < bestEScore) { bestEScore = sc; bestE = e; }
        }
        if (bestE) {
          const chain = [
            { code: fromObj.code, label: fromObj.label, floor: fromObj.floor, lat: fromObj.lat, lon: fromObj.lon, category: fromObj.category, role: "origin" },
            { code: bestE.code, label: bestE.label, floor: bestE.floor, lat: bestE.lat, lon: bestE.lon, category: "entrance", role: "entrance", accState: bestE.acc.state },
            { code: targetObj.code, label: targetObj.label, floor: targetObj.floor, lat: targetObj.lat, lon: targetObj.lon, category: targetObj.category, role: "target" }
          ];
          const unconf = stepFree ? [bestE.label || "Unmapped indoor corridor"] : [];
          let t2SameWarn = "";
          if (stepFree) {
            const fromDirSp2 = spots.find(function (x) { return x && (x.code === fromObj.code || x.origCode === fromObj.code); });
            const targetDirSp2 = spots.find(function (x) { return x && (x.code === targetObj.code || x.origCode === targetObj.code); });
            if (fromDirSp2 && classifyAccessibility(fromDirSp2, { isOfficial: !packHasUnofficialGraph }).state === "blocked") {
              t2SameWarn = mergeWarnings(t2SameWarn, "⚠ Starting point (" + fromObj.label + ") is marked not step-free.");
            }
            if (targetDirSp2 && classifyAccessibility(targetDirSp2, { isOfficial: !packHasUnofficialGraph }).state === "blocked") {
              t2SameWarn = mergeWarnings(t2SameWarn, "⚠ Destination (" + targetObj.label + ") is marked not step-free.");
            }
          }
          const outM = Math.round(haversineMeters(fromObj.lat, fromObj.lon, bestE.lat, bestE.lon));
          return finalizeRoute(2, "smart-connector", "Smart Area Route · via " + bestE.label, chain, buildConnectorSteps(chain), {
            warning: mergeWarnings(stepFreeWarning, t2SameWarn),
            originClosed: originClosed,
            targetClosed: targetClosed,
            accessibilityStatus: !stepFree ? "standard" : "partial_unconfirmed",
            accessibilityBadge: !stepFree ? "" : ("⚠ Step-Free Unconfirmed (no mapped indoor corridor path) — verify at " + bestE.label),
            unconfirmedStops: unconf,
            usedLiftIds: [], usedLiftLabels: [], usedEscalatorIds: [], usedEscalatorLabels: [], usesRamp: false,
            twoPhase: outM > 220, outdoorMeters: outM, indoorEntryIdx: 1, alternatives: []
          });
        }
      }
    }

    // --- TIER 3: Direct 3D Vector Fallback ---
    if (stepFree && needVertical && !stepFreeWarning) {
      stepFreeWarning = disableAllLifts
        ? "🚨 Fire Evacuation active — lifts are disabled. Do NOT use lifts; follow on-site refuge signs & staff."
        : "No step-free passenger lift or ramp mapped for this floor change — verify accessible lift on arrival.";
    }
    const directChain = [
      { code: fromObj.code, label: fromObj.label, floor: needVertical ? (fromObj.floor || "U0") : fromObj.floor, lat: fromObj.lat, lon: fromObj.lon, category: fromObj.category, role: "origin" },
      { code: targetObj.code, label: targetObj.label, floor: needVertical ? (targetObj.floor || "U0") : targetObj.floor, lat: targetObj.lat, lon: targetObj.lon, category: targetObj.category, role: "target" }
    ];
    return finalizeRoute(3, "direct-3d", graphOutageBlocked ? "Route Blocked (Active Outage)" : "Direct 3D Bearing", directChain, buildConnectorSteps(directChain), {
      warning: stepFreeWarning,
      blockedByOutage: Boolean(graphOutageBlocked || emergencyMode === "lockdown"),
      emergencyMode: emergencyMode,
      originClosed: originClosed,
      targetClosed: targetClosed,
      accessibilityStatus: (stepFree || graphOutageBlocked || emergencyMode === "lockdown") ? ((stepFreeWarning || graphOutageBlocked || emergencyMode === "lockdown") ? "unavailable" : "partial_unconfirmed") : "standard",
      accessibilityBadge: emergencyMode === "lockdown"
        ? "🚨 Security Lockdown — Shelter in Place"
        : (graphOutageBlocked
          ? (disableAllLifts ? "🚨 Fire Evacuation — Lifts Disabled" : "⚠ Path Blocked by Active Closure")
          : (stepFree ? (stepFreeWarning ? "⚠ No Step-Free Path Available" : "⚠ Step-Free Unconfirmed — Direct Bearing") : "")),
      unconfirmedStops: [], usedLiftIds: [], usedLiftLabels: [], usedEscalatorIds: [], usedEscalatorLabels: [], usesRamp: false,
      twoPhase: false, outdoorMeters: 0, indoorEntryIdx: 0, alternatives: []
    });
  }

  const OCR_PAIRS = { "0O": 1, "O0": 1, "1I": 1, "I1": 1, "1L": 1, "L1": 1, "8B": 1, "B8": 1, "5S": 1, "S5": 1, "2Z": 1, "Z2": 1, "6G": 1, "G6": 1 };

  // 100% Offline O(1) GF(32) Typo, Swap, Local-Code, Checked-3D Floor, Insertion (len 14) & Deletion (len 16) Recovery (< 0.3 ms!)
  function suggestCorrections(brokenCode, refLat, refLon, limit, refAnchorId) {
    const max = limit || 12;
    if (String(brokenCode || "").length > 2048) return [];
    const fromUrl = extractIndoorStepFromUrl(brokenCode);
    let raw = String(fromUrl || brokenCode || "").trim().toUpperCase();
    if (!raw) return [];
    const tail = splitVerticalTail(raw);
    const floor = tail.floor, spot = tail.spot, floorChk = tail.floorCheck;
    raw = tail.main;

    const seen = Object.create(null);
    const cands = [];

    // Helper: add a validated 15-char candidate with intelligent human-error ranking
    function tryAdd(cand15, kind, pos, explanation, origCh, newCh, origAnchorValid, overrideFloor, overrideSpot) {
      const v = validate(cand15, null, null, null, true);
      if (!v.valid) return;
      const useFloor = overrideFloor !== undefined ? overrideFloor : floor;
      const useSpot = overrideSpot !== undefined ? overrideSpot : spot;
      const effChk = floorChk ? calcFloorCheckChar(cand15.slice(0, 14), useFloor, useSpot) : "";
      const effSuf = formatVerticalSuffix(useFloor, useSpot, effChk, Boolean(floorChk));
      const dec = decode(cand15 + effSuf, null, null, null, true);
      if (seen[dec.code]) return;
      seen[dec.code] = 1;
      const dist = (isFinite(refLat) && isFinite(refLon)) ? haversineMeters(refLat, refLon, dec.lat, dec.lon) : null;
      const anchorRank = dec.anchor.type === "metro" ? 0 : (dec.anchor.type === "city" ? 1 : 2);
      const isOcr = origCh && newCh && OCR_PAIRS[origCh + newCh] === 1;
      let kindRank = 2;
      if (kind === "zero-pad" || kind === "adjacent-swap" || kind === "extra-char" || kind === "missing-char" || kind === "floor-typo" || kind === "spot-typo") kindRank = 0;
      else if (kind === "anchor-typo" && (!origAnchorValid || isOcr)) kindRank = 0;
      else if (kind === "digit-typo") kindRank = 1;
      else if (kind === "hemisphere-typo" || kind === "anchor-typo") kindRank = 2;
      else if (kind === "check-char" || kind === "floor-check") kindRank = 3;
      const bothDigits = Boolean(origCh && newCh && /\d/.test(origCh) && /\d/.test(newCh));
      const bothLetters = Boolean(origCh && newCh && /[A-Z]/.test(origCh) && /[A-Z]/.test(newCh));
      const crossClassPenalty = (kind === "spot-typo" && origCh && newCh && !bothDigits && !bothLetters && !isOcr) ? 5 : 0;
      const numericDelta = ((kind === "digit-typo" || kind === "floor-typo" || kind === "spot-typo") && bothDigits)
        ? Math.abs(origCh.charCodeAt(0) - newCh.charCodeAt(0))
        : (bothLetters && kind === "spot-typo" ? Math.min(8, Math.abs(origCh.charCodeAt(0) - newCh.charCodeAt(0))) : (isOcr ? 0 : 9));
      const baseScore = kindRank * 100 + anchorRank * 10 + Math.min(9, numericDelta) + crossClassPenalty - (isOcr ? 6 : 0);
      const gpsScore = dist !== null ? (kindRank * 100 + anchorRank * 10 + Math.floor(dist / 25) + crossClassPenalty - (isOcr ? 6 : 0)) : baseScore;
      cands.push({
        code: dec.code,
        display: dec.code.slice(0, 5) + " · " + dec.code.slice(6, 10) + " · " + dec.code.slice(11, 15) + " · " + dec.code[16] + "·" + dec.code[17] + (effSuf ? " " + effSuf : ""),
        kind: kind,
        pos: pos,
        explanation: explanation,
        lat: dec.lat,
        lon: dec.lon,
        distanceM: dist,
        anchor: { id: dec.anchor.id, name: dec.anchor.name, country: dec.anchor.country, type: dec.anchor.type },
        _score: baseScore,
        _gpsScore: gpsScore
      });
    }

    // Checked 3D vertical & :SPOT typo solver (-U3::Q -> -U8::Q, -D2.5:C43::W -> -D2.5:C42::W, -2580M::M -> -2680M::M!)
    const SPOT_SOLVE_ALPH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-";
    function solveFloor(s15, fl, flChk) {
      const core14 = s15.slice(0, 14);
      const mFl = fl.match(/^([UD]?)(\d{1,4})(\.5)?(M)?$/);
      if (mFl) {
        const dir = mFl[1] || "", digs = mFl[2], half = mFl[3] || "", unit = mFl[4] || "";
        if (dir) {
          const flipDir = dir === "U" ? "D" : "U";
          const flipCand = flipDir + digs + half + unit;
          if (calcFloorCheckChar(core14, flipCand, spot) === flChk) {
            tryAdd(s15, "floor-typo", 15, "Direction typo '-" + fl + "' → '-" + flipCand + "'", dir, flipDir, true, flipCand, spot);
          }
        }
        for (let idx = 0; idx < digs.length; idx++) {
          for (let d = 0; d <= 9; d++) {
            const ds = String(d);
            if (ds === digs[idx]) continue;
            const candFl = normalizeVertical(dir + digs.slice(0, idx) + ds + digs.slice(idx + 1) + half + unit);
            if (candFl && calcFloorCheckChar(core14, candFl, spot) === flChk) {
              tryAdd(s15, "floor-typo", 15, "Level typo '-" + fl + "' → '-" + candFl + "'", digs[idx], ds, true, candFl, spot);
            }
          }
        }
      }
      if (spot) {
        for (let idx = 0; idx < spot.length - 1; idx++) {
          if (spot[idx] === spot[idx + 1]) continue;
          const swSp = spot.slice(0, idx) + spot[idx + 1] + spot[idx] + spot.slice(idx + 2);
          if (normalizeSpot(swSp) === swSp && calcFloorCheckChar(core14, fl, swSp) === flChk) {
            tryAdd(s15, "spot-typo", 16 + idx, "Swapped sign ':" + spot + "' → ':" + swSp + "'", spot[idx], spot[idx + 1], true, fl, swSp);
          }
        }
        for (let idx = 0; idx < spot.length; idx++) {
          for (let k = 0; k < SPOT_SOLVE_ALPH.length; k++) {
            const ch = SPOT_SOLVE_ALPH[k];
            if (ch === spot[idx]) continue;
            const candSp = spot.slice(0, idx) + ch + spot.slice(idx + 1);
            if (normalizeSpot(candSp) === candSp && calcFloorCheckChar(core14, fl, candSp) === flChk) {
              tryAdd(s15, "spot-typo", 16 + idx, "Sign typo ':" + spot + "' → ':" + candSp + "'", spot[idx], ch, true, fl, candSp);
            }
          }
        }
      }
      const expFl = calcFloorCheckChar(core14, fl, spot);
      if (expFl && expFl !== flChk) {
        tryAdd(s15, "floor-check", 28, "3D check '" + flChk + "' → '" + expFl + "'", flChk, expFl, true, fl, spot);
      }
    }

    // Core 15-char GF(32) solver (swaps + O(1) inverse single-char + check-char)
    function solve15(s15) {
      const core14 = s15.slice(0, 14);
      const givenChk = s15[14];
      const givenVal = B32.indexOf(givenChk);
      if (givenVal < 0) return;
      const origAnchorValid = !!getAnchor(core14.slice(0, 5));

      // 1. Adjacent swaps
      for (let i = 0; i < 14; i++) {
        if (s15[i] === s15[i + 1]) continue;
        const sw = s15.slice(0, i) + s15[i + 1] + s15[i] + s15.slice(i + 2);
        tryAdd(sw, "adjacent-swap", i, "Swapped '" + s15[i] + s15[i + 1] + "' → '" + s15[i + 1] + s15[i] + "'", s15[i], s15[i + 1], origAnchorValid);
      }

      // 2. Direct O(1) GF(32) single-character inversion
      const modes = (core14[0] === "0" || core14[0] === "1") ? [false, true] : [true, false];
      for (let mIdx = 0; mIdx < modes.length; mIdx++) {
        const isCityMode = modes[mIdx];
        for (let i = 0; i < 14; i++) {
          if (mIdx === 1 && i !== 0) continue;
          let otherAcc = 0, ok = true;
          for (let j = 0; j < 14; j++) {
            if (j === i) continue;
            const v = (j < 5 && isCityMode) ? CITY_SAFE.indexOf(core14[j]) : B32.indexOf(core14[j]);
            if (v < 0) { ok = false; break; }
            otherAcc ^= gf32Mul(v, GF32_WEIGHTS[j]);
          }
          if (!ok) continue;
          const neededVal = gf32Mul(givenVal ^ otherAcc, GF32_INV[GF32_WEIGHTS[i]]);
          const chNew = (i < 5 && isCityMode) ? CITY_SAFE[neededVal] : B32[neededVal];
          if (!chNew || chNew === core14[i]) continue;
          const candCore = core14.slice(0, i) + chNew + core14.slice(i + 1);
          const kind = i < 5 ? "anchor-typo" : ((i === 5 || i === 9) ? "hemisphere-typo" : "digit-typo");
          tryAdd(candCore + givenChk, kind, i, "Pos " + (i + 1) + ": '" + core14[i] + "' → '" + chNew + "'", core14[i], chNew, origAnchorValid);
        }
      }

      // 3. Check-char typo
      const expChk = calcCheckChar(core14);
      if (expChk && expChk !== givenChk) {
        tryAdd(core14 + expChk, "check-char", 14, "Check char '" + givenChk + "' → '" + expChk + "'", givenChk, expChk, origAnchorValid);
      }
    }

    // Handle 10-char local code when refAnchorId is supplied!
    const p = parseParts(raw, refAnchorId);
    if (p && p.isLocal && refAnchorId) {
      const refA = getAnchor(refAnchorId);
      if (refA && p.check) {
        const full15 = buildCore14(refA.id, p) + p.check;
        if (validate(full15, null, null, null, true).valid) {
          if ((floor || spot) && floorChk) solveFloor(full15, floor, floorChk);
        } else {
          solve15(full15);
        }
      }
    } else if (p && !p.isLocal && p.anchorId && p.check) {
      const s15 = buildCore14(p.anchorId, p) + p.check;
      if (validate(s15, null, null, null, true).valid) {
        // 2D code is valid — solve checked 3D floor/spot typo or check-char mismatch!
        if ((floor || spot) && floorChk) solveFloor(s15, floor, floorChk);
      } else {
        solve15(s15);
      }
    } else {
      const cleaned = raw.replace(/[^0-9A-Z]/g, "");
      if (cleaned.length === 15) {
        const s15 = cleaned.slice(0, 14) + normalizeCheckChar(cleaned[14]);
        if (!validate(s15, null, null, null, true).valid) solve15(s15);
      } else if (cleaned.length === 16) {
        // Length-16 single extra character deletion recovery!
        for (let i = 0; i < 16; i++) {
          const cut = cleaned.slice(0, i) + cleaned.slice(i + 1);
          const cand15 = cut.slice(0, 14) + normalizeCheckChar(cut[14]);
          tryAdd(cand15, "extra-char", i, "Removed extra '" + cleaned[i] + "' at pos " + (i + 1), cleaned[i], "", true);
        }
      } else if (cleaned.length >= 6 && cleaned.length <= 14) {
        // Compact / unspaced zero-stripped shorthand recovery (e.g. gboxfN12E21q, gboxfN12E0021q, N12E21q)
        const cmFull = cleaned.match(/^([0-9A-Z]{5})([NS])([0-9OIL]{1,3})([EW])([0-9OIL]{1,3})([0-9OIL])([0-9A-Z])$/);
        const cmLoc = (!cmFull && refAnchorId) ? cleaned.match(/^([NS])([0-9OIL]{1,3})([EW])([0-9OIL]{1,3})([0-9OIL])([0-9A-Z])$/) : null;
        if (cmFull || cmLoc) {
          const ancRaw = cmFull ? cmFull[1] : String(refAnchorId).toUpperCase();
          const ancObj = getAnchor(ancRaw);
          const ancUse = ancObj ? ancObj.id : ancRaw;
          const nsCh = cmFull ? cmFull[2] : cmLoc[1];
          const nsRaw = cmFull ? cmFull[3] : cmLoc[2];
          const ewCh = cmFull ? cmFull[4] : cmLoc[3];
          const ewRaw = cmFull ? cmFull[5] : cmLoc[4];
          const kpCh = normalizeDigits(cmFull ? cmFull[6] : cmLoc[5]);
          const chkCh = normalizeCheckChar(cmFull ? cmFull[7] : cmLoc[6]);
          const nsVars = zeroPadVariants(nsRaw);
          const ewVars = zeroPadVariants(ewRaw);
          for (let ni = 0; ni < nsVars.length; ni++) {
            for (let ei = 0; ei < ewVars.length; ei++) {
              const cand15 = ancUse + nsCh + nsVars[ni] + ewCh + ewVars[ei] + kpCh + chkCh;
              const notes = [];
              if (nsRaw.length < 3) notes.push(nsCh + nsRaw + "→" + nsCh + nsVars[ni]);
              if (ewRaw.length < 3) notes.push(ewCh + ewRaw + "→" + ewCh + ewVars[ei]);
              const isStdLeft = (ni === 0 && ei === 0);
              tryAdd(cand15, isStdLeft ? "zero-pad" : "digit-typo", isStdLeft ? 0 : 1,
                "Zero-padded " + (notes.length ? notes.join(", ") : "shorthand"), nsRaw, nsVars[ni], Boolean(ancObj));
            }
          }
          // Also run full GF(32) single-char/swap recovery on the standard left-padded 15-char form!
          const left15 = ancUse + nsCh + nsVars[0] + ewCh + ewVars[0] + kpCh + chkCh;
          if (!validate(left15, null, null, null, true).valid) solve15(left15);
        }
        // Length-14 single missing character O(1) GF(32) insertion recovery!
        if (cleaned.length === 14) {
          const givenChk = normalizeCheckChar(cleaned[13]);
          const givenVal = B32.indexOf(givenChk);
          if (givenVal >= 0) {
            const body13 = cleaned.slice(0, 13);
            const isCityMode = !(body13[0] === "0" || body13[0] === "1");
            for (let gap = 0; gap <= 13; gap++) {
              const temp14 = body13.slice(0, gap) + "?" + body13.slice(gap);
              let otherAcc = 0, ok = true;
              for (let j = 0; j < 14; j++) {
                if (j === gap) continue;
                const v = (j < 5 && isCityMode) ? CITY_SAFE.indexOf(temp14[j]) : B32.indexOf(temp14[j]);
                if (v < 0) { ok = false; break; }
                otherAcc ^= gf32Mul(v, GF32_WEIGHTS[j]);
              }
              if (!ok) continue;
              const neededVal = gf32Mul(givenVal ^ otherAcc, GF32_INV[GF32_WEIGHTS[gap]]);
              const chIns = (gap < 5 && isCityMode) ? CITY_SAFE[neededVal] : B32[neededVal];
              if (!chIns) continue;
              const cand15 = body13.slice(0, gap) + chIns + body13.slice(gap) + givenChk;
              tryAdd(cand15, "missing-char", gap, "Inserted missing '" + chIns + "' at pos " + (gap + 1), "", chIns, true);
            }
          }
        }
      }
    }

    cands.sort(function (a, b) {
      if (a._gpsScore !== b._gpsScore) return a._gpsScore - b._gpsScore;
      if (a._score !== b._score) return a._score - b._score;
      if (a.distanceM !== null && b.distanceM !== null && a.distanceM !== b.distanceM) return a.distanceM - b.distanceM;
      return a.pos - b.pos;
    });

    return cands.slice(0, max).map(function (c) {
      delete c._score;
      delete c._gpsScore;
      return c;
    });
  }

  // =========================================================================
  // 5. EXACT LATITUDE-COUPLED ENCODE / DECODE + UNIVERSAL FIXED-POINT GUARD
  // Guarantees 0.0 m corner skew AND 100.000% encode(decode(code)) == code!
  // =========================================================================
  function encodeWithAnchor(cLat, cLon, anchor, opts, clampMetro) {
    // Step 1: Quantize N/S first to get exact decoded latCell!
    const mLat0 = mPerDegLat(anchor.lat);
    let dN = (cLat - anchor.lat) * mLat0;
    if (clampMetro) dN = Math.max(-9979.99, Math.min(9979.99, dN));
    const ns = dN >= 0 ? "N" : "S";
    const absN = Math.abs(dN);
    const n10 = Math.min(clampMetro ? 997 : 999, Math.floor(absN / 10.0));
    const remN = Math.max(0, absN - n10 * 10.0);
    const row = dN >= 0
      ? (2 - Math.min(2, Math.floor(remN / CELL_M)))
      : Math.min(2, Math.floor(remN / CELL_M));

    // Exact center latitude of the 3.33 m latitude strip
    const cellCenterDN = dN >= 0
      ? (n10 * 10.0 + (2 - row + 0.5) * CELL_M)
      : (-(n10 * 10.0 + (row + 0.5) * CELL_M));
    const latCell = Math.max(-89.995, Math.min(89.995, anchor.lat + cellCenterDN / mLat0));

    // Step 2: Evaluate E/W using EXACT mPerDegLon(latCell) -> 0.0 m corner skew at all latitudes!
    const mLonCell = mPerDegLon(latCell);
    let dE = wrapDeltaLon(cLon - anchor.lon) * mLonCell;
    if (clampMetro) dE = Math.max(-9979.99, Math.min(9979.99, dE));
    const ew = dE >= 0 ? "E" : "W";
    const absE = Math.abs(dE);
    const e10 = Math.min(clampMetro ? 997 : 999, Math.floor(absE / 10.0));
    const remE = Math.max(0, absE - e10 * 10.0);
    const col = dE >= 0
      ? Math.min(2, Math.floor(remE / CELL_M))
      : (2 - Math.min(2, Math.floor(remE / CELL_M)));
    const keypad = row * 3 + col + 1;

    const nsStr = ns + String(n10).padStart(3, "0");
    const ewStr = ew + String(e10).padStart(3, "0");
    const core14 = anchor.id + nsStr + ewStr + String(keypad);
    const check = calcCheckChar(core14);
    const floor = normalizeVertical(opts.floor);
    const spot = normalizeSpot(opts.spot);
    const floorCheck = (floor || spot) ? calcFloorCheckChar(core14, floor, spot) : "";
    const useCheckedFloor = Boolean((floor || spot) && opts.checkedFloor);
    const vTail = formatVerticalSuffix(floor, spot, "", false);
    const vSuf = formatVerticalSuffix(floor, spot, floorCheck, useCheckedFloor);
    const vUrlSuf = vSuf;

    // Universal fixed 15-char codes for ALL THREE precision tiers (all GF(32) checksummed!)
    const coreCode = anchor.id + "-" + nsStr + "-" + ewStr + "-" + keypad + check;
    const compact = core14 + check + vSuf;
    const formatted = coreCode + vSuf;
    const urlCode = coreCode + vUrlSuf;
    const checkedFloorCode = (floor || spot) ? (coreCode + formatVerticalSuffix(floor, spot, floorCheck, true)) : formatted;
    const display = anchor.id + " · " + nsStr + " · " + ewStr + " · " + keypad + "·" + check + (vSuf ? (" " + vSuf) : "");
    const local = nsStr + "-" + ewStr + "-" + keypad + check + vSuf;

    // 10 m Building Block (fixed 15 chars, keypad=0, full GF(32) check!)
    const b10Core = anchor.id + nsStr + ewStr + "0";
    const b10Chk = calcCheckChar(b10Core);
    const building10m = anchor.id + "-" + nsStr + "-" + ewStr + "-0" + b10Chk;

    // 100 m Privacy Block (fixed 15 chars, X in 3rd digit + keypad=0, full GF(32) check!)
    const pNs = ns + String(Math.floor(n10 / 10)).padStart(2, "0") + "X";
    const pEw = ew + String(Math.floor(e10 / 10)).padStart(2, "0") + "X";
    const p100Core = anchor.id + pNs + pEw + "0";
    const p100Chk = calcCheckChar(p100Core);
    const privacy100m = anchor.id + "-" + pNs + "-" + pEw + "-0" + p100Chk;

    // Zero-DB raw grid equivalent
    const gridEnc = opts.forceGrid ? null : encodeRawGridOnly(cLat, cLon, floor, spot);
    const decoded = decode(formatted, null, null, null, true);

    return {
      code: formatted,
      coreCode: coreCode,
      tail: vSuf,
      urlCode: urlCode,
      checkedFloorCode: checkedFloorCode,
      compact: compact,
      display: display,
      gridCode: gridEnc ? gridEnc.code : formatted,
      local: local,
      building10m: building10m,
      privacy100m: privacy100m,
      floor: floor,
      spot: spot,
      floorInfo: parseVerticalInfo(floor),
      floorCheck: floorCheck,
      floorChecked: useCheckedFloor,
      floorUncheckedWarning: Boolean((floor || spot) && !useCheckedFloor),
      isCanonical: !opts.forceGrid && (!opts.anchorId || anchorForLatLon(decoded.lat, decoded.lon, false).id === anchor.id),
      anchor: anchor,
      parts: { anchorId: anchor.id, ns: ns, n10: n10, ew: ew, e10: e10, keypad: keypad, check: check },
      offsets: { dN: dN, dE: dE, dist: Math.hypot(dN, dE) },
      cell: decoded.cell,
      block10m: decoded.block10m,
      center: { lat: decoded.lat, lon: decoded.lon },
      summary: describe(decoded, opts),
      spoken: spokenForm(anchor.id, nsStr, ewStr, keypad, check, floor, useCheckedFloor ? floorCheck : "", spot),
      natoSpoken: toNato(formatted)
    };
  }

  function encode(lat, lon, options) {
    const opts = options || {};
    if (lat === null || lat === undefined || lat === "" || typeof lat === "boolean" || typeof lat === "object" ||
        lon === null || lon === undefined || lon === "" || typeof lon === "boolean" || typeof lon === "object") {
      throw new RangeError("Invalid coordinates: latitude and longitude must be finite numbers.");
    }
    const rawLat = Number(lat), rawLon = Number(lon);
    if (!isFinite(rawLat) || !isFinite(rawLon)) throw new RangeError("Invalid coordinates: latitude and longitude must be finite numbers.");
    if (rawLat < -90 || rawLat > 90) throw new RangeError("Invalid latitude: must be within [-90, 90].");
    if (opts.floor !== undefined && opts.floor !== null && String(opts.floor).trim() !== "") {
      const nf = normalizeVertical(opts.floor);
      if (!nf || !isValidVertical(nf)) throw new RangeError("Invalid 3D floor format (expected e.g. U3, D2, U0, D2.5, U38M, 2580M).");
    }
    if (opts.spot !== undefined && opts.spot !== null && String(opts.spot).trim() !== "") {
      if (!normalizeSpot(opts.spot)) throw new RangeError("Invalid 3D door/bay sign (expected 1-12 chars A-Z, 0-9, or -).");
    }
    const cLat = Math.max(-89.995, Math.min(89.995, rawLat));
    const cLon = wrapDeltaLon(rawLon);

    const forceGrid = !!opts.forceGrid;
    const anchor = opts.anchorId ? getAnchor(opts.anchorId) : anchorForLatLon(cLat, cLon, forceGrid);
    if (!anchor) throw new Error("Unknown anchor: " + opts.anchorId);

    const res = encodeWithAnchor(cLat, cLon, anchor, opts, !opts.anchorId && anchor.type === "metro");
    if (opts.anchorId) return res;

    // Universal Fixed-Point Boundary Guard:
    // On the tiny <1.67 m skin of Layer-1 ±9,980 m borders or Layer-2 tile seams,
    // verify the decoded cell center stays in the same anchor; if not, pick the
    // nearest guaranteed fixed-point cell across the boundary => 0 idempotency flips!
    const reAnchor = anchorForLatLon(res.center.lat, res.center.lon, forceGrid);
    if (reAnchor.id === anchor.id) return res;

    const candidates = [];
    // Candidate A: encode under the anchor that owns res.center (e.g. clamped Layer-1 Metro or adjacent tile)
    const candA = encodeWithAnchor(cLat, cLon, reAnchor, opts, reAnchor.type === "metro");
    if (anchorForLatLon(candA.center.lat, candA.center.lon, forceGrid).id === reAnchor.id) {
      candidates.push(candA);
    } else {
      // Nudge slightly into reAnchor to guarantee a fixed-point cell inside reAnchor
      const sN = reAnchor.lat >= cLat ? 1 : -1;
      const sE = wrapDeltaLon(reAnchor.lon - cLon) >= 0 ? 1 : -1;
      const nudges = [[sN * 2.0, 0], [0, sE * 2.0], [sN * 2.0, sE * 2.0], [sN * CELL_M, 0], [0, sE * CELL_M], [sN * CELL_M, sE * CELL_M]];
      for (let i = 0; i < nudges.length; i++) {
        const nLat = Math.max(-89.995, Math.min(89.995, cLat + nudges[i][0] / mPerDegLat(cLat)));
        const nLon = wrapDeltaLon(cLon + nudges[i][1] / mPerDegLon(nLat));
        const ca = encodeWithAnchor(nLat, nLon, reAnchor, opts, reAnchor.type === "metro");
        if (anchorForLatLon(ca.center.lat, ca.center.lon, forceGrid).id === reAnchor.id) {
          candidates.push(ca);
          break;
        }
      }
    }

    // Candidate B: stay in original anchor by testing adjacent outward/inward cell nudges
    const bN = reAnchor.type === "metro"
      ? (cLat >= reAnchor.lat ? 1 : -1)
      : (anchor.lat >= cLat ? 1 : -1);
    const bE = reAnchor.type === "metro"
      ? (wrapDeltaLon(cLon - reAnchor.lon) >= 0 ? 1 : -1)
      : (wrapDeltaLon(anchor.lon - cLon) >= 0 ? 1 : -1);
    const bNudges = [[bN * CELL_M, 0], [0, bE * CELL_M], [bN * CELL_M, bE * CELL_M], [bN * 2.0, 0], [0, bE * 2.0]];
    for (let i = 0; i < bNudges.length; i++) {
      const nLat = Math.max(-89.995, Math.min(89.995, cLat + bNudges[i][0] / mPerDegLat(cLat)));
      const nLon = wrapDeltaLon(cLon + bNudges[i][1] / mPerDegLon(nLat));
      const cb = encodeWithAnchor(nLat, nLon, anchor, opts, anchor.type === "metro");
      if (anchorForLatLon(cb.center.lat, cb.center.lon, forceGrid).id === anchor.id) {
        candidates.push(cb);
      }
    }

    if (candidates.length > 0) {
      let best = candidates[0];
      let bestDist = haversineMeters(cLat, cLon, best.center.lat, best.center.lon);
      for (let i = 1; i < candidates.length; i++) {
        const d = haversineMeters(cLat, cLon, candidates[i].center.lat, candidates[i].center.lon);
        if (d < bestDist) { best = candidates[i]; bestDist = d; }
      }
      return best;
    }
    return res;
  }

  function encodeRawGridOnly(cLat, cLon, floor, spot) {
    const tid = encodeTileId(tileIdxForLatLon(cLat, cLon));
    const anchor = getAnchor(tid);
    const mLat0 = mPerDegLat(anchor.lat);
    const dN = (cLat - anchor.lat) * mLat0;
    const ns = dN >= 0 ? "N" : "S";
    const absN = Math.abs(dN);
    const n10 = Math.min(999, Math.floor(absN / 10.0));
    const remN = Math.max(0, absN - n10 * 10.0);
    const row = dN >= 0 ? (2 - Math.min(2, Math.floor(remN / CELL_M))) : Math.min(2, Math.floor(remN / CELL_M));
    const latCell = Math.max(-89.995, Math.min(89.995, anchor.lat + (dN >= 0 ? (n10 * 10 + (2 - row + 0.5) * CELL_M) : -(n10 * 10 + (row + 0.5) * CELL_M)) / mLat0));
    const dE = wrapDeltaLon(cLon - anchor.lon) * mPerDegLon(latCell);
    const ew = dE >= 0 ? "E" : "W";
    const absE = Math.abs(dE);
    const e10 = Math.min(999, Math.floor(absE / 10.0));
    const remE = Math.max(0, absE - e10 * 10.0);
    const col = dE >= 0 ? Math.min(2, Math.floor(remE / CELL_M)) : (2 - Math.min(2, Math.floor(remE / CELL_M)));
    const kp = row * 3 + col + 1;
    const nsStr = ns + String(n10).padStart(3, "0"), ewStr = ew + String(e10).padStart(3, "0");
    const chk = calcCheckChar(tid + nsStr + ewStr + kp);
    return { code: tid + "-" + nsStr + "-" + ewStr + "-" + kp + chk + formatVerticalSuffix(floor, spot, "", false) };
  }

  function normalizeDigits(s) { return s.replace(/O/g, "0").replace(/[IL]/g, "1"); }
  function normalizeCheckChar(ch) {
    if (ch === "O") return "0";
    if (ch === "I" || ch === "L") return "1";
    if (ch === "U") return "V";
    return ch;
  }
  function zeroPadVariants(digs) {
    const d = normalizeDigits(String(digs || ""));
    if (d.length === 3) return [d];
    const out = [];
    const add = function (s) { if (s.length === 3 && out.indexOf(s) < 0) out.push(s); };
    if (d.length === 2) {
      add("0" + d);
      add(d[0] + "0" + d[1]);
      add(d + "0");
    } else if (d.length === 1) {
      add("00" + d);
      add("0" + d + "0");
      add(d + "00");
    }
    return out;
  }

  function parseParts(input, referenceAnchorId) {
    if (String(input || "").length > 2048) return null;
    const fromUrl = extractIndoorStepFromUrl(input);
    let s = String(fromUrl || input || "").trim().replace(/[?#].*$/, "").trim().toUpperCase();
    if (!s) return null;
    const tail = splitVerticalTail(s);
    if (!tail.validTail) return null;
    const floor = tail.floor, spot = tail.spot, floorCheck = tail.floorCheck;
    const swappedFloorSpot = Boolean(tail.swappedFloorSpot), healedSpot = Boolean(tail.healedSpot);
    s = tail.main;
    const attachMeta = function (obj) {
      if (swappedFloorSpot) obj.swappedFloorSpot = true;
      if (healedSpot) obj.healedSpot = true;
      return obj;
    };

    // 1. Checksummed 15-char 100m Privacy Block: AAAAA-NDDX-EDDX-0C
    const cleanAll = s.replace(/[^0-9A-Z]/g, "");
    const p15 = cleanAll.match(/^([0-9A-Z]{5})([NS])([0-9OIL]{2})X([EW])([0-9OIL]{2})X([0O])([0-9A-Z])$/);
    if (p15) {
      return attachMeta({
        precision: "100m", isLocal: false,
        anchorId: p15[1], ns: p15[2], n10: parseInt(normalizeDigits(p15[3]), 10) * 10,
        ew: p15[4], e10: parseInt(normalizeDigits(p15[5]), 10) * 10,
        keypad: 0, check: normalizeCheckChar(p15[7]), floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl)
      });
    }

    // 2. Forgiving separated full 15-char (supports 3.33m keypad 1-9 AND 10m building keypad 0, auto-pads N17->N017, handles 7·K!)
    const sepFull = s.match(/^([0-9A-Z]{5})[\s\-·–—_]+([NS])([0-9OIL]{1,3})[\s\-·–—_]+([EW])([0-9OIL]{1,3})[\s\-·–—_]+([0-9OIL])[\s\-·–—_]*([0-9A-Z])$/);
    if (sepFull) {
      const kp = parseInt(normalizeDigits(sepFull[6]), 10);
      return attachMeta({
        precision: kp === 0 ? "10m" : "3m", isLocal: false,
        anchorId: sepFull[1], ns: sepFull[2], n10: parseInt(normalizeDigits(sepFull[3]), 10),
        ew: sepFull[4], e10: parseInt(normalizeDigits(sepFull[5]), 10),
        keypad: kp, check: normalizeCheckChar(sepFull[7]), floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl),
        autoPadded: sepFull[3].length < 3 || sepFull[5].length < 3
      });
    }

    // 3. Forgiving separated 10-char local
    const sepLoc = s.match(/^([NS])([0-9OIL]{1,3})[\s\-·–—_]+([EW])([0-9OIL]{1,3})[\s\-·–—_]+([0-9OIL])[\s\-·–—_]*([0-9A-Z])$/);
    if (sepLoc) {
      const kp = parseInt(normalizeDigits(sepLoc[5]), 10);
      return attachMeta({
        precision: kp === 0 ? "10m" : "3m", isLocal: true,
        anchorId: null, ns: sepLoc[1], n10: parseInt(normalizeDigits(sepLoc[2]), 10),
        ew: sepLoc[3], e10: parseInt(normalizeDigits(sepLoc[4]), 10),
        keypad: kp, check: normalizeCheckChar(sepLoc[6]), floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl),
        autoPadded: sepLoc[2].length < 3 || sepLoc[4].length < 3
      });
    }

    // 4. Strict unseparated 15-char or 10-char
    if (cleanAll.length === 15) {
      const m = cleanAll.match(/^([0-9A-Z]{5})([NS])([0-9OIL]{3})([EW])([0-9OIL]{3})([0-9OIL])([0-9A-Z])$/);
      if (m) {
        const kp = parseInt(normalizeDigits(m[6]), 10);
        return attachMeta({
          precision: kp === 0 ? "10m" : "3m", isLocal: false,
          anchorId: m[1], ns: m[2], n10: parseInt(normalizeDigits(m[3]), 10),
          ew: m[4], e10: parseInt(normalizeDigits(m[5]), 10),
          keypad: kp, check: normalizeCheckChar(m[7]), floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl)
        });
      }
    }
    if (cleanAll.length === 10) {
      const m = cleanAll.match(/^([NS])([0-9OIL]{3})([EW])([0-9OIL]{3})([0-9OIL])([0-9A-Z])$/);
      if (m) {
        const kp = parseInt(normalizeDigits(m[5]), 10);
        return attachMeta({
          precision: kp === 0 ? "10m" : "3m", isLocal: true,
          anchorId: null, ns: m[1], n10: parseInt(normalizeDigits(m[2]), 10),
          ew: m[3], e10: parseInt(normalizeDigits(m[4]), 10),
          keypad: kp, check: normalizeCheckChar(m[6]), floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl)
        });
      }
    }

    // 5. Forgiving unseparated / mixed-separator zero-stripped shorthand (e.g. gboxfN12E21q, gboxfN12E0021q, N12E21q)
    // Auto-accepts ONLY when left-zero-padding uniquely passes GF(32) among all zero-insertions;
    // any ambiguity or typo falls through cleanly to suggestCorrections() for 1-click user confirmation!
    if (cleanAll.length >= 11 && cleanAll.length <= 14) {
      const cf = cleanAll.match(/^([0-9A-Z]{5})([NS])([0-9OIL]{1,3})([EW])([0-9OIL]{1,3})([0-9OIL])([0-9A-Z])$/);
      if (cf && (cf[3].length < 3 || cf[5].length < 3)) {
        const anc = getAnchor(cf[1]);
        if (anc) {
          const nsVars = zeroPadVariants(cf[3]);
          const ewVars = zeroPadVariants(cf[5]);
          const kpDig = normalizeDigits(cf[6]);
          const chk = normalizeCheckChar(cf[7]);
          const leftCore = anc.id + cf[2] + nsVars[0] + cf[4] + ewVars[0] + kpDig;
          if (calcCheckChar(leftCore) === chk) {
            let matchCount = 0;
            for (let ni = 0; ni < nsVars.length; ni++) {
              for (let ei = 0; ei < ewVars.length; ei++) {
                if (calcCheckChar(anc.id + cf[2] + nsVars[ni] + cf[4] + ewVars[ei] + kpDig) === chk) matchCount++;
              }
            }
            if (matchCount === 1) {
              const kp = parseInt(kpDig, 10);
              return attachMeta({
                precision: kp === 0 ? "10m" : "3m", isLocal: false,
                anchorId: cf[1], ns: cf[2], n10: parseInt(nsVars[0], 10),
                ew: cf[4], e10: parseInt(ewVars[0], 10),
                keypad: kp, check: chk, floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl),
                autoPadded: true
              });
            }
          }
        }
      }
    }
    if (cleanAll.length >= 6 && cleanAll.length <= 9 && referenceAnchorId) {
      const cl = cleanAll.match(/^([NS])([0-9OIL]{1,3})([EW])([0-9OIL]{1,3})([0-9OIL])([0-9A-Z])$/);
      if (cl && (cl[2].length < 3 || cl[4].length < 3)) {
        const anc = getAnchor(String(referenceAnchorId).toUpperCase());
        if (anc) {
          const nsVars = zeroPadVariants(cl[2]);
          const ewVars = zeroPadVariants(cl[4]);
          const kpDig = normalizeDigits(cl[5]);
          const chk = normalizeCheckChar(cl[6]);
          const leftCore = anc.id + cl[1] + nsVars[0] + cl[3] + ewVars[0] + kpDig;
          if (calcCheckChar(leftCore) === chk) {
            let matchCount = 0;
            for (let ni = 0; ni < nsVars.length; ni++) {
              for (let ei = 0; ei < ewVars.length; ei++) {
                if (calcCheckChar(anc.id + cl[1] + nsVars[ni] + cl[3] + ewVars[ei] + kpDig) === chk) matchCount++;
              }
            }
            if (matchCount === 1) {
              const kp = parseInt(kpDig, 10);
              return attachMeta({
                precision: kp === 0 ? "10m" : "3m", isLocal: true,
                anchorId: null, ns: cl[1], n10: parseInt(nsVars[0], 10),
                ew: cl[3], e10: parseInt(ewVars[0], 10),
                keypad: kp, check: chk, floor: floor, spot: spot, floorCheck: floorCheck, fromUrl: Boolean(fromUrl),
                autoPadded: true
              });
            }
          }
        }
      }
    }
    return null;
  }

  function buildCore14(anchorId, p) {
    if (p.precision === "100m") {
      return anchorId + p.ns + String(Math.floor(p.n10 / 10)).padStart(2, "0") + "X" +
        p.ew + String(Math.floor(p.e10 / 10)).padStart(2, "0") + "X0";
    }
    return anchorId + p.ns + String(p.n10).padStart(3, "0") +
      p.ew + String(p.e10).padStart(3, "0") + String(p.keypad);
  }

  function findMatchingAnchorsForLocal(localParts, refLat, refLon, limit) {
    const max = limit || 5;
    const hits = [];
    // Scan Layer-1 Metros first (fast & most likely!)
    for (let i = 0; i < METROS.length; i++) {
      const a = METROS[i];
      if (calcCheckChar(buildCore14(a.id, localParts)) === localParts.check) {
        const dist = (isFinite(refLat) && isFinite(refLon)) ? haversineMeters(refLat, refLon, a.lat, a.lon) : 0;
        if (!isFinite(refLat) || dist <= 250000) hits.push({ anchor: a, dist: dist });
      }
    }
    // Also check nearby L2 tiles within ~80 km if GPS provided
    if (isFinite(refLat) && isFinite(refLon)) {
      const latStep = TILE_LAT_DEG;
      for (let dr = -4; dr <= 4; dr++) {
        const latProbe = Math.max(-89.9, Math.min(89.9, refLat + dr * latStep));
        const lonStep = 360.0 / colsForAbsLat(Math.abs(latProbe));
        for (let dc = -4; dc <= 4; dc++) {
          const tIdx = tileIdxForLatLon(latProbe, refLon + dc * lonStep);
          const l2 = findL2ByTileIdx(tIdx);
          if (l2 >= 0) {
            const a = materializeL2(l2);
            if (calcCheckChar(buildCore14(a.id, localParts)) === localParts.check) {
              hits.push({ anchor: a, dist: haversineMeters(refLat, refLon, a.lat, a.lon) });
            }
          }
        }
      }
      hits.sort(function (x, y) { return x.dist - y.dist; });
    }
    return hits.slice(0, max);
  }

  // Auto-heals 0<->O and 1<->I/L visual lookalikes in the 5-char anchor ONLY when a unique
  // registered city (pure A-Z) or Crockford Base-32 grid ID (00000..1HKQZ, no I/L/O/U) passes exact GF(32) check!
  function resolveConfusableAnchor(reqAnchorId, p) {
    if (!reqAnchorId || reqAnchorId.length !== 5 || p.isLocal || !p.check) return null;
    const seen = Object.create(null);
    seen[reqAnchorId] = true;
    const matches = [];
    const testCand = function (cand) {
      if (!cand || seen[cand]) return;
      seen[cand] = true;
      const a = getAnchor(cand);
      if (a && calcCheckChar(buildCore14(a.id, p)) === p.check) matches.push(a);
    };
    // 1. Grid direction: O->0, I/L->1 (Zero-DB Power-of-2 grids never contain I, L, O, or U)
    const asGrid = reqAnchorId.replace(/O/g, "0").replace(/[IL]/g, "1");
    if (asGrid !== reqAnchorId && /^[01][0-9A-HJKMNP-TV-Z]{4}$/.test(asGrid)) {
      testCand(asGrid);
    }
    // 2. City direction: 0->O, 1->I|L (all 39,671 canonical city anchors are strictly 5 letters A-Z, zero digits)
    if (/[01]/.test(reqAnchorId) && !/[2-9]/.test(reqAnchorId)) {
      let cands = [""];
      for (let i = 0; i < 5; i++) {
        const ch = reqAnchorId[i];
        if (ch === "0") {
          for (let j = 0; j < cands.length; j++) cands[j] += "O";
        } else if (ch === "1") {
          const next = [];
          for (let j = 0; j < cands.length; j++) { next.push(cands[j] + "I"); next.push(cands[j] + "L"); }
          cands = next;
          if (cands.length > 32) break;
        } else {
          for (let j = 0; j < cands.length; j++) cands[j] += ch;
        }
      }
      for (let k = 0; k < cands.length; k++) {
        if (cands[k].length === 5) testCand(cands[k]);
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function validate(input, referenceAnchorId, refLat, refLon, _noSuggest) {
    if (String(input || "").length > 2048) {
      return { valid: false, reason: "Input exceeds maximum length (2048 chars).", corrections: [] };
    }
    const vf = detectFormatVersion(input);
    if (vf && vf.version > FORMAT_VERSION) {
      return {
        valid: false,
        unsupportedVersion: vf.version,
        reason: "This link uses IndoorStep Format v" + vf.version + ". Please update your app to open it.",
        corrections: []
      };
    }
    const p = parseParts(input, referenceAnchorId);
    if (!p) {
      const fromUrlDiag = extractIndoorStepFromUrl(input);
      const rawUp = String(fromUrlDiag || input || "").trim().replace(/[?#].*$/, "").trim().toUpperCase();
      const tailDiag = rawUp ? splitVerticalTail(rawUp) : null;
      if (tailDiag && tailDiag.invalidSpot) {
        const coreV = validate(tailDiag.main + (tailDiag.floor ? ("-" + tailDiag.floor) : ""), referenceAnchorId, refLat, refLon, true);
        if (coreV && coreV.valid) {
          const coreDec = decode(tailDiag.main + (tailDiag.floor ? ("-" + tailDiag.floor) : ""), referenceAnchorId, refLat, refLon, true);
          const spotFixes = [];
          if (tailDiag.suggestedSpot) {
            const fixedCode = coreDec.code + ":" + tailDiag.suggestedSpot;
            spotFixes.push({
              code: fixedCode, display: fixedCode, kind: "spot-format", pos: 16,
              explanation: "Shorten/clean sign to ':" + tailDiag.suggestedSpot + "' (max 12 chars)",
              lat: coreDec.lat, lon: coreDec.lon, distanceM: null,
              anchor: { id: coreDec.anchor.id, name: coreDec.anchor.name, country: coreDec.anchor.country, type: coreDec.anchor.type }
            });
          }
          const safeNoteTxt = sanitizeNote(tailDiag.invalidSpot);
          if (safeNoteTxt) {
            const noteCode = coreDec.code + "?n=" + encodeURIComponent(safeNoteTxt).replace(/%20/g, "+");
            spotFixes.push({
              code: noteCode, display: noteCode, kind: "spot-to-note", pos: 16,
              explanation: "Move long description to ?n= note instead of :SIGN",
              lat: coreDec.lat, lon: coreDec.lon, distanceM: null,
              anchor: { id: coreDec.anchor.id, name: coreDec.anchor.name, country: coreDec.anchor.country, type: coreDec.anchor.type }
            });
          }
          return {
            valid: false, invalidSpot: tailDiag.invalidSpot,
            reason: tailDiag.invalidSpotReason, corrections: spotFixes
          };
        }
      }
      const corrections = _noSuggest ? [] : suggestCorrections(input, refLat, refLon, 12, referenceAnchorId);
      return {
        valid: false,
        reason: "Invalid format. Expected fixed 15-char AAAAA-NDDD-EDDD-P·C (3.33m, 10m with P=0, or 100m with X+0).",
        corrections: corrections
      };
    }
    const reqAnchorId = p.isLocal ? (referenceAnchorId ? String(referenceAnchorId).toUpperCase() : null) : p.anchorId;
    if (!reqAnchorId) return { valid: false, reason: "10-character local code needs a reference city anchor.", corrections: [] };
    let anchor = getAnchor(reqAnchorId);
    let confusableHealed = false;
    if (!anchor) {
      const healed = resolveConfusableAnchor(reqAnchorId, p);
      if (healed) {
        anchor = healed;
        confusableHealed = true;
      } else {
        const corrections = (!p.isLocal && !_noSuggest) ? suggestCorrections(input, refLat, refLon, 12, referenceAnchorId) : [];
        return { valid: false, reason: "Unknown anchor '" + reqAnchorId + "'.", corrections: corrections };
      }
    }
    let core14 = buildCore14(anchor.id, p);
    let expected = calcCheckChar(core14);
    if (p.check !== expected && !confusableHealed) {
      const healed = resolveConfusableAnchor(reqAnchorId, p);
      if (healed) {
        anchor = healed;
        core14 = buildCore14(anchor.id, p);
        expected = calcCheckChar(core14);
        confusableHealed = true;
      }
    }
    if (p.check !== expected) {
      const suggestions = p.isLocal ? findMatchingAnchorsForLocal(p, refLat, refLon, 3) : [];
      const corrections = !_noSuggest ? suggestCorrections(input, refLat, refLon, 12, anchor.id) : [];
      return {
        valid: false,
        reason: "GF(32) Checksum mismatch! Given '" + p.check + "', expected '" + expected + "' (typo, swapped digits, or wrong city blocked offline).",
        expectedCheck: expected, givenCheck: p.check, suggestions: suggestions, corrections: corrections
      };
    }
    // Optional checked 3D vertical + spot verification (-U3::K, -U4:WARD3B::Q)
    if ((p.floor || p.spot) && p.floorCheck) {
      const expFl = calcFloorCheckChar(core14, p.floor, p.spot);
      if (p.floorCheck !== expFl) {
        const corrections = !_noSuggest ? suggestCorrections(input, refLat, refLon, 12, anchor.id) : [];
        const tailStr = formatVerticalSuffix(p.floor, p.spot, "", false);
        return {
          valid: false,
          reason: "3D GF(32) Checksum mismatch! Given '" + tailStr + "::" + p.floorCheck + "', expected '" + tailStr + "::" + expFl + "' (3D floor/sign typo blocked offline).",
          expectedFloorCheck: expFl, givenFloorCheck: p.floorCheck, corrections: corrections
        };
      }
    }
    const possibleDroppedCheckColon = Boolean(
      p.floor && p.spot && p.spot.length === 1 && !p.floorCheck &&
      calcFloorCheckChar(core14, p.floor, "") === p.spot
    );
    const checkedHint = possibleDroppedCheckColon
      ? (anchor.id + "-" + core14.slice(5, 9) + "-" + core14.slice(9, 13) + "-" + core14[13] + expected + "-" + p.floor + "::" + p.spot)
      : "";
    return {
      valid: true, anchor: anchor, parts: p, core14: core14, expectedCheck: expected,
      precision: p.precision, canonicalAnchorId: anchor.id, floorChecked: Boolean((p.floor || p.spot) && p.floorCheck),
      confusableHealed: confusableHealed,
      swappedFloorSpot: Boolean(p.swappedFloorSpot),
      healedSpot: Boolean(p.healedSpot),
      possibleDroppedCheckColon: possibleDroppedCheckColon,
      checkedHint: checkedHint
    };
  }

  function decode(input, referenceAnchorId, refLat, refLon, _skipCanonical) {
    const v = validate(input, referenceAnchorId, refLat, refLon, true);
    if (!v.valid) throw new Error(v.reason);
    const p = v.parts;
    const anchor = v.anchor;

    let blockMinN, blockMaxN, cellMinN, cellMaxN;
    let blockMinE, blockMaxE, cellMinE, cellMaxE;

    if (p.precision === "100m") {
      blockMinN = p.ns === "N" ? p.n10 * 10.0 : -(p.n10 + 10) * 10.0;
      blockMaxN = blockMinN + 100.0;
      blockMinE = p.ew === "E" ? p.e10 * 10.0 : -(p.e10 + 10) * 10.0;
      blockMaxE = blockMinE + 100.0;
      cellMinN = blockMinN; cellMaxN = blockMaxN;
      cellMinE = blockMinE; cellMaxE = blockMaxE;
    } else if (p.precision === "10m") {
      blockMinN = p.ns === "N" ? p.n10 * 10.0 : -(p.n10 + 1) * 10.0;
      blockMaxN = blockMinN + 10.0;
      blockMinE = p.ew === "E" ? p.e10 * 10.0 : -(p.e10 + 1) * 10.0;
      blockMaxE = blockMinE + 10.0;
      cellMinN = blockMinN; cellMaxN = blockMaxN;
      cellMinE = blockMinE; cellMaxE = blockMaxE;
    } else {
      const row = Math.floor((p.keypad - 1) / 3);
      const col = (p.keypad - 1) % 3;
      if (p.ns === "N") {
        blockMinN = p.n10 * 10.0; blockMaxN = blockMinN + 10.0;
        cellMinN = blockMinN + (2 - row) * CELL_M; cellMaxN = cellMinN + CELL_M;
      } else {
        blockMaxN = -p.n10 * 10.0; blockMinN = blockMaxN - 10.0;
        cellMaxN = blockMaxN - row * CELL_M; cellMinN = cellMaxN - CELL_M;
      }
      if (p.ew === "E") {
        blockMinE = p.e10 * 10.0; blockMaxE = blockMinE + 10.0;
        cellMinE = blockMinE + col * CELL_M; cellMaxE = cellMinE + CELL_M;
      } else {
        blockMaxE = -p.e10 * 10.0; blockMinE = blockMaxE - 10.0;
        cellMaxE = blockMaxE - (2 - col) * CELL_M; cellMinE = cellMaxE - CELL_M;
      }
    }

    // Step 1: Decode exact latCell first!
    const mLat0 = mPerDegLat(anchor.lat);
    const toLat = function (dN) { return Math.max(-89.995, Math.min(89.995, anchor.lat + dN / mLat0)); };
    const centerDN = (cellMinN + cellMaxN) / 2.0;
    const latCell = toLat(centerDN);

    // Step 2: Decode longitude using exact mPerDegLon(latCell) => 0.0 m corner skew!
    const mLonCell = mPerDegLon(latCell);
    const toLon = function (dE) { return wrapDeltaLon(anchor.lon + dE / mLonCell); };
    const centerDE = (cellMinE + cellMaxE) / 2.0;

    const core14 = buildCore14(anchor.id, p);
    const chk = calcCheckChar(core14);
    const flChecked = Boolean((p.floor || p.spot) && p.floorCheck);
    const vSuf = formatVerticalSuffix(p.floor, p.spot, p.floorCheck, flChecked);
    const coreCode = core14.slice(0, 5) + "-" + core14.slice(5, 9) + "-" + core14.slice(9, 13) + "-" + core14[13] + chk;
    const formatted = coreCode + vSuf;
    const urlCode = formatted;
    const lonCell = toLon(centerDE);

    // O(1) Canonical Uniqueness check: detects non-canonical raw-grid or own-tile aliases overlapping a Layer-1 Metro!
    let isCanonical = true;
    let canonicalCode = formatted;
    if (!_skipCanonical && p.precision === "3m") {
      const canonAnchor = anchorForLatLon(latCell, lonCell, false);
      if (canonAnchor.id !== anchor.id) {
        isCanonical = false;
        canonicalCode = encode(latCell, lonCell, { floor: p.floor, spot: p.spot, checkedFloor: flChecked }).code;
      }
    }

    const out = {
      code: formatted,
      coreCode: coreCode,
      tail: vSuf,
      urlCode: urlCode,
      canonicalCode: canonicalCode,
      isCanonical: isCanonical,
      precision: p.precision,
      lat: latCell,
      lon: lonCell,
      floor: p.floor,
      spot: p.spot || "",
      via: p.via || "",
      floorInfo: parseVerticalInfo(p.floor),
      floorCheck: p.floorCheck || "",
      floorChecked: flChecked,
      floorUncheckedWarning: Boolean((p.floor || p.spot) && !flChecked),
      anchor: anchor,
      parts: { anchorId: anchor.id, ns: p.ns, n10: p.n10, ew: p.ew, e10: p.e10, keypad: p.keypad, check: chk },
      offsets: { dN: centerDN, dE: centerDE, dist: Math.hypot(centerDN, centerDE) },
      cell: { minLat: toLat(cellMinN), maxLat: toLat(cellMaxN), minLon: toLon(cellMinE), maxLon: toLon(cellMaxE) },
      block10m: { minLat: toLat(blockMinN), maxLat: toLat(blockMaxN), minLon: toLon(blockMinE), maxLon: toLon(blockMaxE) }
    };
    out.summary = describe(out);
    return out;
  }

  // Returns the single canonical IndoorStep for any valid code, raw-grid ID, outer-tile alias, or share URL!
  function canonicalize(input, referenceAnchorId) {
    const dec = decode(input, referenceAnchorId);
    return {
      input: String(input || "").trim(),
      code: dec.code,
      canonicalCode: dec.canonicalCode,
      isCanonical: dec.isCanonical,
      lat: dec.lat,
      lon: dec.lon,
      anchor: dec.anchor
    };
  }

  function formatDist(meters, units) {
    if (units === "imperial") {
      const ft = meters * 3.28084;
      return ft < 1000 ? Math.round(ft) + " ft" : (meters / 1609.344).toFixed(2) + " mi";
    }
    return meters < 1000 ? Math.round(meters) + " m" : (meters / 1000).toFixed(2) + " km";
  }

  function describe(dec, options) {
    const opts = options || {};
    const normLang = normalizeLang(opts.lang);
    const lang = LANG_DIRS[normLang === "en-US" ? "en" : normLang] || LANG_DIRS.en;
    const units = opts.units || (normLang === "en-US" ? "imperial" : "metric");
    const p = dec.parts;
    const arrowNS = p.ns === "N" ? "↑" : "↓";
    const arrowEW = p.ew === "E" ? "→" : "←";
    const flInfo = dec.floor ? parseVerticalInfo(dec.floor) : null;
    const flLbl = flInfo ? formatFloorLabel(flInfo, opts.lang) : "";
    const signWord = lang.sign || "Sign";
    const flText = (flLbl ? (" · " + flLbl) : "") + (dec.spot ? (" · " + signWord + " " + dec.spot) : "");
    const precNote = dec.precision === "100m" ? " [100 m privacy block]"
      : (dec.precision === "10m" ? " [10 m building block]" : " · " + lang.spot + " " + p.keypad);
    return dec.anchor.name + " (" + dec.anchor.id + ") " +
      arrowNS + " " + formatDist(p.n10 * 10, units) + " " + lang[p.ns] + ", " +
      arrowEW + " " + formatDist(p.e10 * 10, units) + " " + lang[p.ew] + precNote + flText;
  }

  const DIGIT_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  const NATO_ALPHABET = {
    A: "Alfa", B: "Bravo", C: "Charlie", D: "Delta", E: "Echo", F: "Foxtrot",
    G: "Golf", H: "Hotel", I: "India", J: "Juliett", K: "Kilo", L: "Lima",
    M: "Mike", N: "November", O: "Oscar", P: "Papa", Q: "Quebec", R: "Romeo",
    S: "Sierra", T: "Tango", U: "Uniform", V: "Victor", W: "Whiskey",
    X: "X-ray", Y: "Yankee", Z: "Zulu",
    "0": "Zero", "1": "One", "2": "Two", "3": "Three", "4": "Four",
    "5": "Five", "6": "Six", "7": "Seven", "8": "Eight", "9": "Nine",
    "+": "Plus", "-": "Minus"
  };

  function natoSpell(str) {
    return String(str || "").toUpperCase().split("").map(function (ch) {
      return NATO_ALPHABET[ch] || ch;
    }).join(" ");
  }

  // ICAO / NATO phonetic pronunciation for voice radio, 999/911 calls & noisy venues
  // Works on 15-char Global, 10-char Local, 100 m Privacy, 3D floors (-U4, -D2.5, -U4::H), labels (:FLAT402), AND multi-stop/via routes!
  function toNato(code, options) {
    const opts = options || {};
    const sep = opts.speech ? ", " : " · ";
    const rawStr = String(code || "").trim();
    if (!rawStr) return "";
    if (!opts._singlePin && isRouteInput(rawStr)) {
      const rt = parseRoute(rawStr);
      if (rt && rt.ok) {
        return rt.stops.map(function (st) { return toNato(st.code, { speech: opts.speech, _singlePin: true }); }).join(sep + "To" + sep);
      }
    }
    const raw = rawStr.toUpperCase();
    const tail = splitVerticalTail(raw);
    const mainPart = tail.main.replace(/\s+/g, "");

    const groups = [];
    const segs = mainPart.split("-").filter(Boolean);
    if (segs.length >= 3) {
      for (let i = 0; i < segs.length; i++) {
        const cleanSeg = segs[i].replace(/·/g, "");
        groups.push(natoSpell(cleanSeg));
      }
    } else {
      const compact = mainPart.replace(/[^0-9A-Z]/g, "");
      if (compact.length === 15) {
        groups.push(natoSpell(compact.slice(0, 5)), natoSpell(compact.slice(5, 9)), natoSpell(compact.slice(9, 13)), natoSpell(compact.slice(13, 15)));
      } else if (compact.length === 10) {
        groups.push(natoSpell(compact.slice(0, 4)), natoSpell(compact.slice(4, 8)), natoSpell(compact.slice(8, 10)));
      } else {
        groups.push(natoSpell(compact));
      }
    }

    const spellToken = function (tok) {
      return tok.split("").map(function (ch) {
        if (ch === ".") return "Point";
        if (ch === "-") return "Dash";
        return NATO_ALPHABET[ch] || ch;
      }).join(" ");
    };
    if (tail.floor) groups.push(spellToken(tail.floor));
    if (tail.spot) groups.push("Label " + spellToken(tail.spot));
    if (tail.floorCheck) groups.push("Check " + natoSpell(tail.floorCheck));
    return groups.join(sep);
  }

  function spokenFloor(floor, floorCheck, spot) {
    if (!floor && !spot) return "";
    const chkTxt = floorCheck ? (", Check " + floorCheck) : "";
    const spTxt = spot ? (", Sign " + spot.split("").join(" ")) : "";
    if (!floor) return spTxt + chkTxt;
    const info = parseVerticalInfo(floor);
    if (info) {
      if (info.kind === "height") return ", " + info.label + spTxt + chkTxt;
      if (info.kind === "altitude") return ", Altitude " + info.value + " meters" + spTxt + chkTxt;
      if (info.value === 0) return ", Ground level U Zero" + spTxt + chkTxt;
      const dirWord = info.direction === "D" ? "Down" : "Up";
      return ", " + dirWord + " " + info.value + (info.value === 1 ? " floor" : " floors") + spTxt + chkTxt;
    }
    return ", Level " + floor.split("").join(" ") + spTxt + chkTxt;
  }

  function spokenForm(anchorId, nsStr, ewStr, keypad, check, floor, floorCheck, spot) {
    const spell = function (s) { return s.split("").join(" "); };
    const head = anchorId ? (spell(anchorId) + ", ") : "";
    const spotPart = (nsStr.indexOf("X") >= 0 || ewStr.indexOf("X") >= 0)
      ? "100 meter block"
      : (String(keypad) === "0" ? "10 meter block" : ("Spot " + keypad));
    return head + (nsStr[0] === "N" ? "North" : "South") + " " + spell(nsStr.slice(1)) + ", " +
      (ewStr[0] === "E" ? "East" : "West") + " " + spell(ewStr.slice(1)) + ", " + spotPart + ", Check " + check +
      spokenFloor(floor, floorCheck, spot);
  }

  function toSpoken(code) {
    const raw = String(code || "").trim().toUpperCase();
    if (!raw) return "";
    const tail = splitVerticalTail(raw);
    const main = tail.main.replace(/\s+/g, "");
    const segs = main.split("-").filter(Boolean);
    if (segs.length === 4) {
      const kpChk = segs[3].replace(/·/g, "");
      return spokenForm(segs[0], segs[1], segs[2], kpChk[0] || "0", kpChk[1] || "", tail.floor, tail.floorCheck, tail.spot);
    }
    if (segs.length === 3) {
      const kpChk = segs[2].replace(/·/g, "");
      return spokenForm("", segs[0], segs[1], kpChk[0] || "0", kpChk[1] || "", tail.floor, tail.floorCheck, tail.spot);
    }
    return main.split("").join(" ") + spokenFloor(tail.floor, tail.floorCheck, tail.spot);
  }

  // Exact WGS84 Vincenty ellipsoidal distance (< 0.5 mm accuracy)
  function haversineMeters(lat1, lon1, lat2, lon2) {
    if (Math.abs(lat1 - lat2) < 1e-12 && Math.abs(wrapDeltaLon(lon2 - lon1)) < 1e-12) return 0;
    const a = 6378137.0, f = 1 / 298.257223563, b = a * (1 - f);
    const phi1 = lat1 * Math.PI / 180, phi2 = lat2 * Math.PI / 180;
    const L = wrapDeltaLon(lon2 - lon1) * Math.PI / 180;
    const U1 = Math.atan((1 - f) * Math.tan(phi1)), U2 = Math.atan((1 - f) * Math.tan(phi2));
    const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
    let lam = L, lamP, iter = 0, sinSig, cosSig, sig, sinAlp, cos2Alp, cos2SigM;
    do {
      const sinLam = Math.sin(lam), cosLam = Math.cos(lam);
      sinSig = Math.sqrt((cosU2 * sinLam) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLam) ** 2);
      cosSig = sinU1 * sinU2 + cosU1 * cosU2 * cosLam;
      if (sinSig === 0) {
        if (cosSig >= 0) return 0;
        iter = 50;
        break;
      }
      sig = Math.atan2(sinSig, cosSig);
      sinAlp = cosU1 * cosU2 * sinLam / sinSig;
      cos2Alp = 1 - sinAlp * sinAlp;
      cos2SigM = cos2Alp !== 0 ? (cosSig - 2 * sinU1 * sinU2 / cos2Alp) : 0;
      const C = (f / 16) * cos2Alp * (4 + f * (4 - 3 * cos2Alp));
      lamP = lam;
      lam = L + (1 - C) * f * sinAlp * (sig + C * sinSig * (cos2SigM + C * cosSig * (-1 + 2 * cos2SigM * cos2SigM)));
    } while (Math.abs(lam - lamP) > 1e-11 && ++iter < 50);
    if (iter >= 50) {
      const R = 6371008.8, dp = phi2 - phi1;
      const h = Math.min(1, Math.max(0, Math.sin(dp / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(L / 2) ** 2));
      return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }
    const u2 = cos2Alp * (a * a - b * b) / (b * b);
    const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
    const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
    const dSig = B * sinSig * (cos2SigM + (B / 4) * (cosSig * (-1 + 2 * cos2SigM * cos2SigM) - (B / 6) * cos2SigM * (-3 + 4 * sinSig * sinSig) * (-3 + 4 * cos2SigM * cos2SigM)));
    return b * A * (sig - dSig);
  }

  function bearingDeg(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * Math.PI / 180, p2 = lat2 * Math.PI / 180;
    const dl = wrapDeltaLon(lon2 - lon1) * Math.PI / 180;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
  }

  function distanceBetween(codeA, codeB) {
    const a = decode(codeA), b = decode(codeB);
    const meters = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    const brg = bearingDeg(a.lat, a.lon, b.lat, b.lon);
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const sameAnchor = a.anchor.id === b.anchor.id || (a.anchor.tileIdx >= 0 && a.anchor.tileIdx === b.anchor.tileIdx);
    return {
      meters: meters, bearing: brg, compassDirection: dirs[Math.round(brg / 45) % 8],
      sameAnchor: sameAnchor,
      deltaN: sameAnchor ? (b.offsets.dN - a.offsets.dN) : null,
      deltaE: sameAnchor ? (b.offsets.dE - a.offsets.dE) : null,
      from: a, to: b
    };
  }

  // 100% Offline 3D Wayfinding between ANY two IndoorSteps (e.g. Last Scanned Pillar QR -> Saved Target!)
  function navigate3D(fromCode, toCode, options) {
    const opts = options || {};
    const normLang = normalizeLang(opts.lang);
    const L = getLangPack(normLang);
    const effUnits = opts.units || (normLang === "en-US" ? "imperial" : "metric");
    const a = typeof fromCode === "string" ? decode(fromCode, opts.refAnchorId) : fromCode;
    const b = typeof toCode === "string" ? decode(toCode, opts.refAnchorId || (a && a.anchor && a.anchor.id)) : toCode;
    const meters = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    const brg = bearingDeg(a.lat, a.lon, b.lat, b.lon);
    const dirs = L.dirs8;
    const dirNames = L.dirNames8;
    const dIdx = Math.round(brg / 45) % 8;
    const dN = (b.lat - a.lat) * mPerDegLat((a.lat + b.lat) / 2);
    const dE = wrapDeltaLon(b.lon - a.lon) * mPerDegLon((a.lat + b.lat) / 2);
    const steps = Math.max(0, Math.round(meters / 0.72));

    const hasFromFloor = Boolean(a.floor);
    const hasToFloor = Boolean(b.floor);
    const fFrom = parseVerticalInfo(a.floor || "U0");
    const fTo = parseVerticalInfo(b.floor || "U0");
    const fFromLbl = fFrom ? formatFloorLabel(fFrom, opts.lang) : "";
    const fToLbl = fTo ? formatFloorLabel(fTo, opts.lang) : "";
    let verticalAction = "same", verticalDelta = 0, verticalUnit = "floors";
    let verticalHeadline = L.flat2d;
    let verticalDetail = L.flat2dDetail;

    if (!hasFromFloor && !hasToFloor) {
      verticalAction = "same";
      verticalDelta = 0;
      verticalUnit = "2d";
      verticalHeadline = L.flat2d;
      verticalDetail = L.flat2dDetail;
    } else if (hasFromFloor && !hasToFloor && fFrom) {
      const fromDispOnly = fFrom.raw + " (" + fFromLbl + ")";
      if (fFrom.kind === "floor" && fFrom.signedValue === 0) {
        verticalAction = "same";
        verticalDelta = 0;
        verticalUnit = "2d";
        verticalHeadline = L.ground2d;
        verticalDetail = tplStr(L.fromTo, { from: fromDispOnly, to: "2D (" + L.ground + ")" });
      } else {
        verticalAction = "info";
        verticalDelta = 0;
        verticalUnit = "2d";
        verticalHeadline = L.targetUnspec;
        verticalDetail = tplStr(L.fromTo, { from: fromDispOnly, to: "2D" });
      }
    } else if (fFrom && fTo) {
      const fromDisp = hasFromFloor ? (fFrom.raw + " (" + fFromLbl + ")") : (normLang === "en" || normLang === "en-US" ? "2D (Street / Unspecified)" : ("2D (" + L.ground + ")"));
      const toDisp = hasToFloor ? (fTo.raw + " (" + fToLbl + ")") : (normLang === "en" || normLang === "en-US" ? "2D (Ground / Street)" : ("2D (" + L.ground + ")"));
      if (fFrom.kind === "floor" && fTo.kind === "floor") {
        verticalDelta = Number((fTo.signedValue - fFrom.signedValue).toFixed(1));
        verticalUnit = "floors";
        if (verticalDelta === 0) {
          verticalAction = "same";
          verticalHeadline = (hasFromFloor && hasToFloor)
            ? tplStr(L.sameFloor, { raw: fTo.raw })
            : (hasToFloor ? tplStr(L.groundLevel, { raw: fTo.raw }) : L.ground2d);
          verticalDetail = (hasFromFloor && hasToFloor)
            ? tplStr(L.alreadyOn, { label: fToLbl })
            : tplStr(L.fromTo, { from: fromDisp, to: toDisp });
        } else if (verticalDelta > 0) {
          verticalAction = "up";
          verticalHeadline = tplStr(verticalDelta === 1 ? L.goUpFloor : L.goUpFloors, { n: verticalDelta });
          verticalDetail = tplStr(L.fromTo, { from: fromDisp, to: toDisp });
        } else {
          verticalAction = "down";
          const absD = Math.abs(verticalDelta);
          verticalHeadline = tplStr(absD === 1 ? L.goDownFloor : L.goDownFloors, { n: absD });
          verticalDetail = tplStr(L.fromTo, { from: fromDisp, to: toDisp });
        }
      } else if (fFrom.kind === fTo.kind && (fFrom.kind === "height" || fFrom.kind === "altitude")) {
        verticalDelta = fTo.signedValue - fFrom.signedValue;
        verticalUnit = "meters";
        if (Math.abs(verticalDelta) < 1) {
          verticalAction = "same";
          verticalHeadline = tplStr(L.sameHeight, { raw: fTo.raw });
          verticalDetail = L.sameHeightDetail;
        } else if (verticalDelta > 0) {
          verticalAction = "up";
          verticalHeadline = tplStr(L.goUpMeters, { n: verticalDelta });
          verticalDetail = tplStr(L.fromTo, { from: fFrom.raw, to: fTo.raw });
        } else {
          verticalAction = "down";
          verticalHeadline = tplStr(L.goDownMeters, { n: Math.abs(verticalDelta) });
          verticalDetail = tplStr(L.fromTo, { from: fFrom.raw, to: fTo.raw });
        }
      } else {
        verticalAction = "info";
        verticalUnit = fTo.kind === "floor" ? "floors" : "meters";
        verticalHeadline = tplStr(L.targetPrefix, { label: fToLbl.toUpperCase() });
        verticalDetail = tplStr(L.fromTo, { from: fromDisp, to: toDisp });
      }
    }

    const arrived = meters <= 5 && verticalAction === "same";
    const horizDistStr = formatDist(meters, effUnits);
    const nsPart = Math.abs(dN) >= 2 ? (formatDist(Math.abs(dN), effUnits) + " " + (dN >= 0 ? L.N : L.S)) : "";
    const ewPart = Math.abs(dE) >= 2 ? (formatDist(Math.abs(dE), effUnits) + " " + (dE >= 0 ? L.E : L.W)) : "";
    const axisStr = [nsPart, ewPart].filter(Boolean).join(", ");
    const targetName = b.spot ? (L.sign + " " + b.spot) : b.code;
    const horizontalHeadline = arrived
      ? tplStr(L.arrivedAt, { target: targetName })
      : (horizDistStr + " " + dirs[dIdx] + (meters < 1000 ? (" (" + tplStr(L.steps, { n: steps }) + ")") : ""));
    const horizontalDetail = arrived
      ? L.withinSq
      : ((axisStr ? (axisStr + " · ") : "") + tplStr(L.bearing, { deg: Math.round(brg), dir: dirNames[dIdx] }));

    const spokenTarget = b.spot ? (L.sign + " " + b.spot) : L.yourTarget;
    const floorPart = (hasToFloor && fTo) ? tplStr(L.onFloor, { label: fToLbl }) : "";
    const signPart = b.spot ? tplStr(L.lookSign, { sign: b.spot }) : "";
    const vLead = verticalAction === "info"
      ? L.checkFloor
      : (verticalAction !== "same"
          ? ((normLang === "en" || normLang === "en-US" || normLang === "es" || normLang === "fr" || normLang === "pt" || normLang === "it" || normLang === "tr" ? verticalHeadline.toLocaleLowerCase(L.bcp47 || "en") : verticalHeadline) + L.thenJoin)
          : ((hasFromFloor && hasToFloor) ? L.stayFloor : ""));
    const spokenSummary = arrived
      ? tplStr(L.arrivedSpoken, { target: spokenTarget, floorPart: floorPart })
      : (vLead + tplStr(L.walkSpoken, { dist: horizDistStr, dir: dirNames[dIdx], signPart: signPart }));

    return {
      from: a,
      to: b,
      lang: normLang,
      units: effUnits,
      bcp47: L.bcp47 || "en-GB",
      horizontalMeters: meters,
      bearing: brg,
      compassDirection: dirs[dIdx],
      compassName: dirNames[dIdx],
      cardinal: dirs[dIdx],
      cardinalName: dirNames[dIdx],
      deltaN: dN,
      deltaE: dE,
      stepsEstimate: steps,
      verticalAction: verticalAction,
      verticalDelta: verticalDelta,
      verticalUnit: verticalUnit,
      verticalHeadline: verticalHeadline,
      verticalDetail: verticalDetail,
      horizontalHeadline: horizontalHeadline,
      horizontalDetail: horizontalDetail,
      targetSign: b.spot || "",
      fromSign: a.spot || "",
      arrived: arrived,
      spokenSummary: spokenSummary
    };
  }

  // =========================================================================
  // 6. BATCH CSV ENCODER (FOR COUNCILS, MALLS & LOGISTICS)
  // =========================================================================
  function parseCsvRow(line) {
    const out = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === ",") { out.push(cur.trim()); cur = ""; }
        else cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function batchEncodeCSV(csvText) {
    const clean = String(csvText || "").replace(/^\uFEFF/, "").trim();
    const lines = clean.split(/\r?\n/).filter(Boolean);
    const results = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = parseCsvRow(lines[i]);
      if (cols.length < 2) continue;
      // Skip header line
      if (i === 0 && isNaN(parseFloat(cols[0])) && isNaN(parseFloat(cols[1]))) continue;
      let label = "", lat, lon, floor = "";
      if (!isNaN(parseFloat(cols[0])) && !isNaN(parseFloat(cols[1]))) {
        lat = parseFloat(cols[0]); lon = parseFloat(cols[1]); floor = cols[2] || ""; label = "Spot " + (results.length + 1);
      } else if (cols.length >= 3 && !isNaN(parseFloat(cols[1])) && !isNaN(parseFloat(cols[2]))) {
        label = cols[0]; lat = parseFloat(cols[1]); lon = parseFloat(cols[2]); floor = cols[3] || "";
      } else { continue; }
      if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90) continue;
      const enc = encode(lat, lon, { floor: floor });
      results.push({ label: label, lat: lat, lon: lon, floor: enc.floor, code: enc.code, privacy100m: enc.privacy100m, anchor: enc.anchor.name, summary: enc.summary });
    }
    return results;
  }

  // =========================================================================
  // 7. OFFLINE UNIVERSAL FORMAT CONVERTERS
  // =========================================================================
  function toDMS(lat, lon) {
    function fmt(val, pos, neg) {
      const hemi = val >= 0 ? pos : neg, a = Math.abs(val);
      let d = Math.floor(a), mF = (a - d) * 60, m = Math.floor(mF), s = (mF - m) * 60;
      if (s >= 59.95) { s = 0; m++; } if (m >= 60) { m = 0; d++; }
      return d + "°" + String(m).padStart(2, "0") + "'" + s.toFixed(1).padStart(4, "0") + '"' + hemi;
    }
    return fmt(lat, "N", "S") + " " + fmt(lon, "E", "W");
  }

  function fromDMS(str) {
    const m = String(str).trim().match(/(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['′m]\s*(\d{1,2}(?:\.\d+)?)\s*["″s]?\s*([NS])[,\s]+(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['′m]\s*(\d{1,2}(?:\.\d+)?)\s*["″s]?\s*([EW])/i);
    if (!m) return null;
    let lat = parseFloat(m[1]) + parseFloat(m[2]) / 60 + parseFloat(m[3]) / 3600;
    let lon = parseFloat(m[5]) + parseFloat(m[6]) / 60 + parseFloat(m[7]) / 3600;
    if (m[4].toUpperCase() === "S") lat = -lat;
    if (m[8].toUpperCase() === "W") lon = -lon;
    return (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) ? { lat: lat, lon: lon } : null;
  }

  const OLC_ALPHA = "23456789CFGHJMPQRVWX";
  function toPlusCode(lat, lon, codeLength) {
    const len = codeLength || 11;
    let la = Math.min(Math.max(lat + 90.0, 0.0), 179.9999999);
    let lo = (((lon + 180.0) % 360.0) + 360.0) % 360.0;
    let code = "", res = 20.0;
    for (let i = 0; i < 5; i++) {
      const rLat = Math.min(19, Math.floor(la / res)); la -= rLat * res;
      const rLon = Math.min(19, Math.floor(lo / res)); lo -= rLon * res;
      code += OLC_ALPHA[rLat] + OLC_ALPHA[rLon];
      if (i === 3) code += "+";
      res /= 20.0;
    }
    if (len >= 11) {
      let latStep = 0.000125 / 5.0, lonStep = 0.000125 / 4.0;
      for (let k = 10; k < len; k++) {
        const gLat = Math.min(4, Math.floor(la / latStep)); la -= gLat * latStep;
        const gLon = Math.min(3, Math.floor(lo / lonStep)); lo -= gLon * lonStep;
        code += OLC_ALPHA[gLat * 4 + gLon];
        latStep /= 5.0; lonStep /= 4.0;
      }
    }
    return code;
  }

  function fromPlusCode(code) {
    const s = String(code || "").trim().toUpperCase();
    if (!/^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2,5}$/.test(s)) return null;
    const clean = s.replace("+", "");
    let lat = 0.0, lon = 0.0, latRes = 20.0, lonRes = 20.0;
    const pairChars = Math.min(10, clean.length);
    for (let i = 0; i < pairChars; i += 2) {
      lat += OLC_ALPHA.indexOf(clean[i]) * latRes; lon += OLC_ALPHA.indexOf(clean[i + 1]) * lonRes;
      if (i + 2 < pairChars) { latRes /= 20.0; lonRes /= 20.0; }
    }
    for (let i = 10; i < clean.length; i++) {
      latRes /= 5.0; lonRes /= 4.0;
      const idx = OLC_ALPHA.indexOf(clean[i]);
      lat += Math.floor(idx / 4) * latRes; lon += (idx % 4) * lonRes;
    }
    return { lat: lat + latRes / 2.0 - 90.0, lon: lon + lonRes / 2.0 - 180.0 };
  }

  const GH_ALPHA = "0123456789bcdefghjkmnpqrstuvwxyz";
  function toGeohash(lat, lon, precision) {
    const prec = precision || 9;
    let latMin = -90.0, latMax = 90.0, lonMin = -180.0, lonMax = 180.0, isLon = true, bit = 0, ch = 0, hash = "";
    while (hash.length < prec) {
      if (isLon) { const mid = (lonMin + lonMax) / 2.0; if (lon >= mid) { ch = (ch << 1) | 1; lonMin = mid; } else { ch = ch << 1; lonMax = mid; } }
      else { const mid = (latMin + latMax) / 2.0; if (lat >= mid) { ch = (ch << 1) | 1; latMin = mid; } else { ch = ch << 1; latMax = mid; } }
      isLon = !isLon;
      if (++bit === 5) { hash += GH_ALPHA[ch]; bit = 0; ch = 0; }
    }
    return hash;
  }

  function fromGeohash(hash) {
    const s = String(hash || "").trim().toLowerCase();
    if (!/^[0-9bcdefghjkmnpqrstuvwxyz]{4,12}$/.test(s)) return null;
    let latMin = -90.0, latMax = 90.0, lonMin = -180.0, lonMax = 180.0, isLon = true;
    for (let i = 0; i < s.length; i++) {
      const v = GH_ALPHA.indexOf(s[i]); if (v < 0) return null;
      for (let mask = 16; mask > 0; mask >>= 1) {
        if (isLon) { const mid = (lonMin + lonMax) / 2.0; if (v & mask) lonMin = mid; else lonMax = mid; }
        else { const mid = (latMin + latMax) / 2.0; if (v & mask) latMin = mid; else latMax = mid; }
        isLon = !isLon;
      }
    }
    return { lat: (latMin + latMax) / 2.0, lon: (lonMin + lonMax) / 2.0 };
  }

  const UTM_BANDS = "CDEFGHJKLMNPQRSTUVWX";
  function toUTM(lat, lon) {
    if (lat < -80 || lat > 84) return null;
    const a = 6378137.0, f = 1 / 298.257223563, e2 = f * (2 - f), ep2 = e2 / (1 - e2), k0 = 0.9996;
    const nLon = wrapDeltaLon(lon);
    let zone = Math.min(60, Math.max(1, Math.floor((nLon + 180) / 6) + 1));
    if (lat >= 56 && lat < 64 && nLon >= 3 && nLon < 12) zone = 32;
    if (lat >= 72 && lat < 84) {
      if (nLon >= 0 && nLon < 9) zone = 31; else if (nLon >= 9 && nLon < 21) zone = 33;
      else if (nLon >= 21 && nLon < 33) zone = 35; else if (nLon >= 33 && nLon < 42) zone = 37;
    }
    const band = UTM_BANDS[Math.min(19, Math.floor((lat + 80) / 8))];
    const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;
    const phi = lat * Math.PI / 180, lam = nLon * Math.PI / 180;
    const sinP = Math.sin(phi), cosP = Math.cos(phi), tanP = Math.tan(phi);
    const N = a / Math.sqrt(1 - e2 * sinP * sinP), T = tanP * tanP, C = ep2 * cosP * cosP, A = cosP * (lam - lon0);
    const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi
      - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
      + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
    const easting = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000.0;
    let northing = k0 * (M + N * tanP * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    if (lat < 0) northing += 10000000.0;
    return { zone: zone, band: band, easting: easting, northing: northing, text: zone + band + " " + Math.round(easting) + "E " + Math.round(northing) + "N" };
  }

  function fromUTM(str) {
    const m = String(str || "").trim().toUpperCase().match(/^(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{5,7}(?:\.\d+)?)E?\s+(\d{1,8}(?:\.\d+)?)N?$/);
    if (!m) return null;
    const zone = parseInt(m[1], 10), band = m[2], easting = parseFloat(m[3]);
    let northing = parseFloat(m[4]);
    if (zone < 1 || zone > 60 || easting < 100000 || easting > 999999 || northing < 0 || northing > 10000000) return null;
    if (band < "N") northing -= 10000000.0;
    const a = 6378137.0, f = 1 / 298.257223563, e2 = f * (2 - f), ep2 = e2 / (1 - e2), k0 = 0.9996;
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2)), x = easting - 500000.0, M = northing / k0;
    const mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
    const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const sinP = Math.sin(phi1), cosP = Math.cos(phi1), tanP = Math.tan(phi1);
    const N1 = a / Math.sqrt(1 - e2 * sinP * sinP), T1 = tanP * tanP, C1 = ep2 * cosP * cosP;
    const R1 = a * (1 - e2) / Math.pow(1 - e2 * sinP * sinP, 1.5), D = x / (N1 * k0);
    const lat = (phi1 - (N1 * tanP / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720)) * 180 / Math.PI;
    const lon = ((zone - 1) * 6 - 180 + 3) + ((D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / cosP) * 180 / Math.PI;
    return { lat: lat, lon: wrapDeltaLon(lon) };
  }

  const MGRS_COLS = ["ABCDEFGH", "JKLMNPQR", "STUVWXYZ"];
  const MGRS_ROWS = ["ABCDEFGHJKLMNPQRSTUV", "FGHJKLMNPQRSTUVABCDE"];
  function toMGRS(lat, lon) {
    const u = toUTM(lat, lon); if (!u) return null;
    const set = (u.zone - 1) % 6, colIdx = Math.floor(u.easting / 100000) - 1, rowIdx = Math.floor(u.northing / 100000) % 20;
    if (colIdx < 0 || colIdx > 7) return null;
    return u.zone + u.band + " " + MGRS_COLS[set % 3][colIdx] + MGRS_ROWS[set % 2][rowIdx] + " " +
      String(Math.floor(u.easting % 100000)).padStart(5, "0") + " " + String(Math.floor(u.northing % 100000)).padStart(5, "0");
  }

  function fromMGRS(str) {
    const m = String(str || "").trim().toUpperCase().replace(/\s+/g, "").match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d{2,10})$/);
    if (!m || m[5].length % 2 !== 0) return null;
    const zone = parseInt(m[1], 10), band = m[2], half = m[5].length / 2, scale = Math.pow(10, 5 - half), set = (zone - 1) % 6;
    const colIdx = MGRS_COLS[set % 3].indexOf(m[3]), rowIdx = MGRS_ROWS[set % 2].indexOf(m[4]);
    if (colIdx < 0 || rowIdx < 0) return null;
    const easting = (colIdx + 1) * 100000 + parseInt(m[5].slice(0, half), 10) * scale + scale / 2;
    const bandLatMin = (UTM_BANDS.indexOf(band) - 10) * 8;
    const refLon = (zone - 1) * 6 - 180 + 3;
    const refUtm = toUTM(bandLatMin, refLon);
    const bandMinN = refUtm ? refUtm.northing : ((bandLatMin >= 0 ? bandLatMin : bandLatMin + 90) * 111000);
    let northing = rowIdx * 100000 + parseInt(m[5].slice(half), 10) * scale + scale / 2;
    while (northing < bandMinN - 100000) northing += 2000000;
    return fromUTM(zone + band + " " + easting + " " + northing);
  }

  function toMaidenhead(lat, lon) {
    let lo = wrapDeltaLon(lon) + 180.0, la = Math.max(-89.995, Math.min(89.995, lat)) + 90.0;
    const f1 = String.fromCharCode(65 + Math.floor(lo / 20)); lo %= 20;
    const f2 = String.fromCharCode(65 + Math.floor(la / 10)); la %= 10;
    const s1 = Math.floor(lo / 2); lo %= 2;
    const s2 = Math.floor(la / 1); la %= 1;
    const sub1 = String.fromCharCode(97 + Math.min(23, Math.floor(lo * 12))); lo = (lo * 12) % 1;
    const sub2 = String.fromCharCode(97 + Math.min(23, Math.floor(la * 24))); la = (la * 24) % 1;
    return f1 + f2 + s1 + s2 + sub1 + sub2 + Math.min(9, Math.floor(lo * 10)) + Math.min(9, Math.floor(la * 10));
  }

  function fromMaidenhead(str) {
    const m = String(str || "").trim().match(/^([A-R])([A-R])(\d)(\d)(?:([A-Xa-x])([A-Xa-x])(?:(\d)(\d))?)?$/);
    if (!m) return null;
    let lon = (m[1].charCodeAt(0) - 65) * 20 - 180 + parseInt(m[3], 10) * 2;
    let lat = (m[2].charCodeAt(0) - 65) * 10 - 90 + parseInt(m[4], 10);
    let wLon = 2, wLat = 1;
    if (m[5]) {
      lon += (m[5].toLowerCase().charCodeAt(0) - 97) / 12; lat += (m[6].toLowerCase().charCodeAt(0) - 97) / 24;
      wLon = 1 / 12; wLat = 1 / 24;
      if (m[7]) { lon += parseInt(m[7], 10) / 120; lat += parseInt(m[8], 10) / 240; wLon = 1 / 120; wLat = 1 / 240; }
    }
    return { lat: lat + wLat / 2, lon: lon + wLon / 2 };
  }

  const DIGIPIN_GRID = [["F", "C", "9", "8"], ["J", "3", "2", "7"], ["K", "4", "5", "6"], ["L", "M", "P", "T"]];
  function toDigipin(lat, lon) {
    if (lat < 2.5 || lat > 38.5 || lon < 63.5 || lon > 99.5) return null;
    let minLat = 2.5, maxLat = 38.5, minLon = 63.5, maxLon = 99.5, code = "";
    for (let lvl = 1; lvl <= 10; lvl++) {
      const latDiv = (maxLat - minLat) / 4.0, lonDiv = (maxLon - minLon) / 4.0;
      const row = Math.max(0, Math.min(3, 3 - Math.floor((lat - minLat) / latDiv)));
      const col = Math.max(0, Math.min(3, Math.floor((lon - minLon) / lonDiv)));
      code += DIGIPIN_GRID[row][col]; if (lvl === 3 || lvl === 6) code += "-";
      maxLat = minLat + (4 - row) * latDiv; minLat = maxLat - latDiv;
      minLon = minLon + col * lonDiv; maxLon = minLon + lonDiv;
    }
    return code;
  }

  function fromDigipin(str) {
    const clean = String(str || "").trim().toUpperCase().replace(/-/g, "");
    if (!/^[23456789CFJKLMPT]{10}$/.test(clean)) return null;
    let minLat = 2.5, maxLat = 38.5, minLon = 63.5, maxLon = 99.5;
    for (let i = 0; i < 10; i++) {
      let fr = -1, fc = -1;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (DIGIPIN_GRID[r][c] === clean[i]) { fr = r; fc = c; }
      if (fr < 0) return null;
      const latDiv = (maxLat - minLat) / 4.0, lonDiv = (maxLon - minLon) / 4.0;
      maxLat = minLat + (4 - fr) * latDiv; minLat = maxLat - latDiv;
      minLon = minLon + fc * lonDiv; maxLon = minLon + lonDiv;
    }
    return { lat: (minLat + maxLat) / 2.0, lon: (minLon + maxLon) / 2.0 };
  }

  function fromMapUrl(str) {
    const s = String(str || "").trim();
    let m = s.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
    if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]), source: "geo URI" };
    m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) || s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]), source: "Google Maps URL" };
    m = s.match(/[?&#](?:q|ll|sll|daddr|query|center|coordinate|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
    if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]), source: /maps\.apple\.com/i.test(s) ? "Apple Maps URL" : "Map URL" };
    m = s.match(/[?&#]cp=(-?\d+(?:\.\d+)?)(?:~|%7E)(-?\d+(?:\.\d+)?)/i);
    if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]), source: "Bing Maps URL" };
    m = s.match(/#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/) || s.match(/mlat=(-?\d+(?:\.\d+)?)&mlon=(-?\d+(?:\.\d+)?)/);
    if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]), source: "OpenStreetMap URL" };
    return null;
  }

  function allFormats(lat, lon, options) {
    const cp = encode(lat, lon, options);
    const utm = toUTM(lat, lon), mgrs = toMGRS(lat, lon), digipin = toDigipin(lat, lon);
    return {
      indoorstep: cp,
      decimal: lat.toFixed(6) + ", " + lon.toFixed(6),
      dms: toDMS(lat, lon),
      plusCode: toPlusCode(lat, lon, 11),
      geohash: toGeohash(lat, lon, 9),
      utm: utm ? utm.text : "Outside UTM band (80°S–84°N)",
      mgrs: mgrs || "Outside MGRS band",
      maidenhead: toMaidenhead(lat, lon),
      digipin: digipin || "Outside India (2.5°–38.5°N, 63.5°–99.5°E)",
      geoUri: "geo:" + lat.toFixed(6) + "," + lon.toFixed(6),
      googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=" + lat.toFixed(6) + "," + lon.toFixed(6),
      appleMapsUrl: "https://maps.apple.com/?q=" + lat.toFixed(6) + "," + lon.toFixed(6) + "&ll=" + lat.toFixed(6) + "," + lon.toFixed(6),
      osmUrl: "https://www.openstreetmap.org/?mlat=" + lat.toFixed(6) + "&mlon=" + lon.toFixed(6) + "#map=18/" + lat.toFixed(6) + "/" + lon.toFixed(6)
    };
  }

  function stripSurroundingPunct(str) {
    let t = String(str || "").trim();
    if (!t) return t;
    // Strip matching outer brackets/quotes: (PIN), [PIN], <PIN>, "PIN", 'PIN'
    while (t.length > 2) {
      const a = t[0], b = t[t.length - 1];
      if ((a === "(" && b === ")") || (a === "[" && b === "]") || (a === "<" && b === ">") ||
          (a === "\"" && b === "\"") || (a === "'" && b === "'")) {
        t = t.slice(1, -1).trim();
      } else break;
    }
    // Strip harmless trailing sentence punctuation pasted from emails/chats (. , ; ! ?)
    // without damaging decimal GPS, .5 half-floors, file extensions, or ?n= free-text notes
    if (!/[?&]n=/.test(t) && !/^-?\d+\.\d+/.test(t) && !/\.\d$/.test(t) && !/\.(?:html?|json|js|css|svg|png|jpg|pmtiles)$/i.test(t)) {
      t = t.replace(/[.,;!?]+$/, "").trim();
    }
    return t;
  }

  function parseAny(input, options) {
    const opts = options || {};
    const rawIn = String(input || "").trim();
    if (!rawIn) return { ok: false, error: "Enter any IndoorStep Code, city name, GPS, Plus Code, Geohash, DMS, UTM, MGRS, Maidenhead, or Map URL." };
    if (rawIn.length > MAX_ROUTE_INPUT_LEN) return { ok: false, error: "Input exceeds maximum length (" + MAX_ROUTE_INPUT_LEN + " chars)." };
    const s = stripSurroundingPunct(normalizeMultilineInput(rawIn));

    // Reject unsupported future format versions (/v2/..., indoorstep.org/v2/...) with a clear upgrade message
    const verInfo = detectFormatVersion(s);
    if (verInfo && verInfo.version > FORMAT_VERSION) {
      return {
        ok: false,
        unsupportedVersion: verInfo.version,
        detected: "IndoorStep Format v" + verInfo.version + " (Update Required)",
        error: "This link uses IndoorStep Format v" + verInfo.version + ". Please update your app to open it.",
        corrections: []
      };
    }

    // Detect Hub / Multi-Target Directory QRs (indoorstep.org/HERE?hub=TARGET1,TARGET2,...)
    if (isHubInput(s)) {
      const hub = parseHub(s, opts);
      if (!hub.ok) {
        return {
          ok: false, isHub: true,
          detected: "IndoorStep Hub Directory (Invalid code)",
          error: hub.error,
          corrections: hub.corrections || []
        };
      }
      const hPin = hub.here;
      return {
        ok: true,
        isHub: true,
        detected: "IndoorStep Hub Directory (" + hub.count + " targets from " + (hPin.spot || hPin.code) + ")",
        hub: hub,
        lat: hPin.lat, lon: hPin.lon,
        floor: hPin.floor, spot: hPin.spot, floorChecked: hPin.floorChecked,
        note: hub.note, facing: hub.facing,
        isCanonical: hPin.isCanonical, canonicalCode: hPin.canonicalCode,
        precision: hPin.precision, anchorId: hPin.anchor.id,
        formats: allFormats(hPin.lat, hPin.lon, { floor: hPin.floor, spot: hPin.spot, checkedFloor: hPin.floorChecked, forceGrid: hPin.anchor.type === "grid", anchorId: hPin.anchor.id, lang: opts.lang, units: opts.units })
      };
    }

    // Detect chronological Multi-Stop Routes (indoorstep.org/X1/X2/X3, X1 -> X2 -> X3, from X1 to X2 to X3)
    if (isRouteInput(s)) {
      const rt = parseRoute(s, opts);
      if (!rt.ok) {
        return {
          ok: false, isRoute: true,
          ambiguousAnchor: !!rt.ambiguousAnchor,
          detected: "IndoorStep Fingerpost Route (Invalid " + (rt.failedLeg || "code") + ")",
          error: rt.error,
          validation: rt.validation,
          corrections: rt.corrections || (rt.validation && rt.validation.corrections) || []
        };
      }
      const stopLbls = (rt.stops || []).map(function (st) { return st.spot || st.code; });
      const focusPin = rt.to;
      return {
        ok: true,
        isRoute: true,
        routeKind: "chain",
        originMode: rt.originMode || "gps",
        detected: "IndoorStep " + rt.stops.length + "-Step Route (" + stopLbls.join(" → ") + ")",
        route: rt,
        lat: focusPin.lat, lon: focusPin.lon,
        floor: focusPin.floor, spot: focusPin.spot, floorChecked: focusPin.floorChecked,
        note: rt.note,
        isCanonical: focusPin.isCanonical, canonicalCode: focusPin.canonicalCode,
        precision: focusPin.precision, anchorId: focusPin.anchor.id,
        formats: allFormats(focusPin.lat, focusPin.lon, { floor: focusPin.floor, spot: focusPin.spot, checkedFloor: focusPin.floorChecked, forceGrid: focusPin.anchor.type === "grid", anchorId: focusPin.anchor.id, lang: opts.lang, units: opts.units })
      };
    }

    const cpParts = parseParts(s, opts.referenceAnchorId);
    if (cpParts) {
      const v = validate(s, opts.referenceAnchorId, opts.refLat, opts.refLon);
      if (!v.valid) {
        return {
          ok: false, detected: "IndoorStep Code (Invalid Checksum)", error: v.reason,
          validation: v, suggestions: v.suggestions || [], corrections: v.corrections || []
        };
      }
      const dec = decode(s, opts.referenceAnchorId, opts.refLat, opts.refLon);
      const notes = [];
      if (cpParts.fromUrl) notes.push("extracted from IndoorStep URL");
      if (v.anchor.aliasedFrom) notes.push("alias " + v.anchor.aliasedFrom + " → " + v.anchor.id);
      if (cpParts.autoPadded) notes.push("auto-padded zeros → " + dec.code);
      if (cpParts.swappedFloorSpot) notes.push("reordered :SIGN-FLOOR → " + dec.code);
      if (cpParts.healedSpot) notes.push("normalized sign :" + dec.spot);
      if (v.possibleDroppedCheckColon && v.checkedHint) notes.push("':" + dec.spot + "' matches 3D check — did you mean " + v.checkedHint + "?");
      if (!dec.isCanonical) notes.push("canonical: " + dec.canonicalCode);
      const note = extractNoteFromUrl(s);
      const facing = extractFacingFromUrl(s);
      const plaque = Boolean(facing || extractFixedPlaqueFromUrl(s));
      if (note) notes.push("plaque note");
      if (facing) notes.push("faces " + facing.code);
      else if (plaque) notes.push("fixed plaque");
      const label = cpParts.precision === "100m" ? "IndoorStep Code (100 m Privacy · 15-ch)"
        : (cpParts.precision === "10m" ? "IndoorStep Code (10 m Building · 15-ch)"
        : (cpParts.isLocal ? "IndoorStep Code (10-ch Local)" : "IndoorStep Code (15-ch Global)"));
      return {
        ok: true, detected: label + (notes.length ? " · " + notes.join(", ") : ""),
        autoPadded: Boolean(cpParts.autoPadded),
        swappedFloorSpot: Boolean(cpParts.swappedFloorSpot),
        healedSpot: Boolean(cpParts.healedSpot),
        possibleDroppedCheckColon: Boolean(v.possibleDroppedCheckColon), checkedHint: v.checkedHint || "",
        lat: dec.lat, lon: dec.lon, floor: dec.floor, spot: dec.spot, via: dec.via, floorChecked: dec.floorChecked,
        note: note, facing: facing, plaque: plaque,
        isCanonical: dec.isCanonical, canonicalCode: dec.canonicalCode,
        precision: dec.precision, anchorId: dec.anchor.id,
        formats: allFormats(dec.lat, dec.lon, { floor: dec.floor, spot: dec.spot, checkedFloor: dec.floorChecked, forceGrid: dec.anchor.type === "grid", anchorId: dec.anchor.id, lang: opts.lang, units: opts.units })
      };
    }

    // Surface clear, actionable error + 1-click fixes if a valid pin had an invalid :SPOT (e.g. >12 chars or illegal chars)
    if (s.indexOf(":") >= 0) {
      const vSpot = validate(s, opts.referenceAnchorId, opts.refLat, opts.refLon);
      if (!vSpot.valid && vSpot.invalidSpot) {
        return {
          ok: false, detected: "IndoorStep Code (Invalid Sign Label)", error: vSpot.reason,
          validation: vSpot, suggestions: [], corrections: vSpot.corrections || []
        };
      }
    }

    // Catch broken 11..16-char global (or 6..9-char local) IndoorSteps (dropped zeros, extra/missing char, or typoed slot) and offer GF(32) recovery!
    const fromOwnUrl = extractIndoorStepFromUrl(s);
    const probeStr = fromOwnUrl || s;
    const cleanLen = splitVerticalTail(probeStr.toUpperCase()).main.replace(/[^0-9A-Za-z]/g, "");
    const looksGlobalPin = cleanLen.length >= 11 && cleanLen.length <= 16 && /^[A-Z01]/i.test(cleanLen) && /[NS]/i.test(cleanLen) && /[EW]/i.test(cleanLen);
    const looksLocalPin = Boolean(opts.referenceAnchorId) && cleanLen.length >= 6 && cleanLen.length <= 9 && /^[NS][0-9OIL]{1,3}[EW][0-9OIL]{2,4}[0-9A-Z]$/i.test(cleanLen);
    if (looksGlobalPin || looksLocalPin) {
      const corrections = suggestCorrections(probeStr, opts.refLat, opts.refLon, 12, opts.referenceAnchorId);
      if (corrections.length > 0) {
        const isZeroPad = corrections[0].kind === "zero-pad";
        return {
          ok: false, detected: isZeroPad ? "IndoorStep Code (Shorthand Confirmation)" : "IndoorStep Code (Typo Detected)",
          error: isZeroPad
            ? "Ambiguous zero-stripped IndoorStep Code — confirm which full code you meant:"
            : ("Invalid IndoorStep Code syntax/checksum. Offline GF(32) solver found " + corrections.length + " likely fix(es)."),
          corrections: corrections
        };
      }
    }

    const u = fromMapUrl(s);
    if (u) return { ok: true, detected: u.source, lat: u.lat, lon: u.lon, formats: allFormats(u.lat, u.lon, opts) };
    if (s.includes("+")) {
      const pc = fromPlusCode(s);
      if (pc) return { ok: true, detected: "Google Plus Code (OLC)", lat: pc.lat, lon: pc.lon, formats: allFormats(pc.lat, pc.lon, opts) };
    }
    const dms = fromDMS(s);
    if (dms) return { ok: true, detected: "DMS (Degrees Minutes Seconds)", lat: dms.lat, lon: dms.lon, formats: allFormats(dms.lat, dms.lon, opts) };

    const decM = s.match(/^(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i);
    if (decM) {
      let lat = parseFloat(decM[1]), lon = parseFloat(decM[3]);
      if (decM[2] && decM[2].toUpperCase() === "S") lat = -Math.abs(lat);
      if (decM[4] && decM[4].toUpperCase() === "W") lon = -Math.abs(lon);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return { ok: true, detected: "Decimal GPS (WGS84)", lat: lat, lon: lon, formats: allFormats(lat, lon, opts) };
      }
    }

    if (/^[23456789CFJKLMPT]{3}-[23456789CFJKLMPT]{3}-[23456789CFJKLMPT]{4}$/i.test(s) ||
        (opts.hint === "digipin" && /^[23456789CFJKLMPT]{10}$/i.test(s))) {
      const dp = fromDigipin(s);
      if (dp) return { ok: true, detected: "India DIGIPIN", lat: dp.lat, lon: dp.lon, formats: allFormats(dp.lat, dp.lon, opts) };
    }

    const utm = fromUTM(s);
    if (utm) return { ok: true, detected: "UTM (WGS84)", lat: utm.lat, lon: utm.lon, formats: allFormats(utm.lat, utm.lon, opts) };
    const mgrs = fromMGRS(s);
    if (mgrs) return { ok: true, detected: "MGRS (Military Grid)", lat: mgrs.lat, lon: mgrs.lon, formats: allFormats(mgrs.lat, mgrs.lon, opts) };

    if (/^[A-R]{2}\d{2}(?:[a-xA-X]{2}(?:\d{2})?)?$/.test(s)) {
      const mh = fromMaidenhead(s);
      if (mh) return { ok: true, detected: "Maidenhead Locator", lat: mh.lat, lon: mh.lon, formats: allFormats(mh.lat, mh.lon, opts) };
    }

    if (/^(?:\/\/\/)?[a-z]+\.[a-z]+\.[a-z]+$/i.test(s)) {
      return {
        ok: false, detected: "what3words (Proprietary)",
        error: "what3words is closed-source and cannot be converted offline without a paid API key. Copy its GPS coordinates or Google Maps URL and paste here to convert into open IndoorStep."
      };
    }

    // Check Geohash vs Offline City Search (including native-script names like 東京, القاهرة, 서울 + State/Admin1 disambiguation!)
    if (NATIVE_PACK_RAW && /[^\x00-\x7F]/.test(s)) ensureNativeAliasesLoaded();
    const qClean = stripDiacritics(s).toLowerCase();
    const cityHits = searchCities(s, 10);
    const exactMatches = cityHits.filter(function (c) {
      const nm = c.name.toLowerCase();
      return nm === qClean || nm.split(",")[0].trim() === qClean || c.id.toLowerCase() === qClean ||
        NATIVE_CITY_ALIASES[s] === c.id || NATIVE_CITY_ALIASES[s.toLowerCase()] === c.id;
    });
    if (exactMatches.length > 0) {
      if (isFinite(opts.refLat) && isFinite(opts.refLon) && exactMatches.length > 1) {
        exactMatches.sort(function (a, b) {
          return haversineMeters(opts.refLat, opts.refLon, a.lat, a.lon) - haversineMeters(opts.refLat, opts.refLon, b.lat, b.lon);
        });
      }
      const best = exactMatches[0];
      return {
        ok: true,
        detected: "Offline City Search (" + best.name + ", " + best.country + (exactMatches.length > 1 ? " · " + exactMatches.length + " cities share this name" : "") + ")",
        lat: best.lat, lon: best.lon,
        disambiguations: exactMatches.length > 1 ? exactMatches.slice(0, 8) : [],
        formats: allFormats(best.lat, best.lon, opts)
      };
    }

    if (/^[0-9bcdefghjkmnpqrstuvwxyz]{5,12}$/.test(s)) {
      const gh = fromGeohash(s);
      if (gh) return { ok: true, detected: "Geohash", lat: gh.lat, lon: gh.lon, formats: allFormats(gh.lat, gh.lon, opts) };
    }

    // Fallback: partial offline city name search (supports BOTH Latin & non-ASCII native scripts!)
    // Require >=4 Latin chars matching city name (never hijack 3-letter acronyms like "AED" -> "AEDXB" Dubai!)
    if ((s.length >= 2 && /[^\x00-\x7F]/.test(s)) || (s.length >= 4 && /[a-zA-Z]{4}/.test(s))) {
      const nameMatchedHits = cityHits.filter(function (c) {
        if (/[^\x00-\x7F]/.test(s)) return true;
        return stripDiacritics(c.name || "").toLowerCase().indexOf(qClean) >= 0;
      });
      if (nameMatchedHits.length > 0) {
        const best = nameMatchedHits[0];
        return {
          ok: true, detected: "Offline City Match (" + best.name + ", " + best.country + ")",
          lat: best.lat, lon: best.lon,
          disambiguations: nameMatchedHits.length > 1 ? nameMatchedHits.slice(0, 8) : [],
          formats: allFormats(best.lat, best.lon, opts)
        };
      }
    }

    return { ok: false, error: "Could not recognize format or city. Try a city name (e.g. Zurich, 東京, القاهرة, Sydney), IndoorStep, GPS, Plus Code, Geohash, DMS, UTM, MGRS, Maidenhead, or Map URL." };
  }

  return {
    VERSION: VERSION,
    B32: B32,
    CITY_SAFE: CITY_SAFE,
    METROS: METROS,
    NATIVE_CITY_ALIASES: NATIVE_CITY_ALIASES,
    TOTAL_GRID_TILES: TOTAL_GRID_TILES,
    KEYPAD_LABELS: KEYPAD_LABELS,
    LANG_DIRS: LANG_DIRS,
    normalizeLang: normalizeLang,
    formatFloorLabel: formatFloorLabel,
    NATO_ALPHABET: NATO_ALPHABET,
    toNato: toNato,
    toSpoken: toSpoken,
    normalizeVertical: normalizeVertical,
    normalizeSpot: normalizeSpot,
    parseVerticalInfo: parseVerticalInfo,
    navigate3D: navigate3D,
    loadCityPack: loadCityPack,
    loadSearchPack: loadSearchPack,
    getCityCount: getCityCount,
    getSearchPlaceCount: getSearchPlaceCount,
    nearestPlace: nearestPlace,
    searchCities: searchCities,
    registerAnchor: registerTileAlias,
    getAnchor: getAnchor,
    anchorForLatLon: anchorForLatLon,
    tileIdxForLatLon: tileIdxForLatLon,
    mPerDegLat: mPerDegLat,
    mPerDegLon: mPerDegLon,
    wrapDeltaLon: wrapDeltaLon,
    calcCheckChar: calcCheckChar,
    calcFloorCheckChar: calcFloorCheckChar,
    FORMAT_VERSION: FORMAT_VERSION,
    detectFormatVersion: detectFormatVersion,
    formatVerticalSuffix: formatVerticalSuffix,
    splitVerticalTail: splitVerticalTail,
    extractIndoorStepFromUrl: extractIndoorStepFromUrl,
    MAX_NOTE_LEN: MAX_NOTE_LEN,
    validateNote: validateNote,
    sanitizeNote: sanitizeNote,
    extractNoteFromUrl: extractNoteFromUrl,
    extractFromNoteFromUrl: extractFromNoteFromUrl,
    normalizeFacing: normalizeFacing,
    extractFacingFromUrl: extractFacingFromUrl,
    extractFixedPlaqueFromUrl: extractFixedPlaqueFromUrl,
    extractAccessibleFromUrl: extractAccessibleFromUrl,
    extractMovableFromUrl: extractMovableFromUrl,
    buildShareUrl: buildShareUrl,
    buildRouteUrl: buildRouteUrl,
    parseRoute: parseRoute,
    isRouteInput: isRouteInput,
    buildHubUrl: buildHubUrl,
    parseHub: parseHub,
    isHubInput: isHubInput,
    classifyRouteOrigin: classifyRouteOrigin,
    optimizeMultiDropOrder: optimizeMultiDropOrder,
    normalizeMultilineInput: normalizeMultilineInput,
    computeRelativeTurn: computeRelativeTurn,
    evaluateWalkStep: evaluateWalkStep,
    reverseBreadcrumbRoute: reverseBreadcrumbRoute,
    classifyAccessibility: classifyAccessibility,
    ROUTING_CONFIG: ROUTING_CONFIG,
    solveVenueMaze: solveVenueMaze,
    computeOptimalAreaRoute: computeOptimalAreaRoute,
    suggestCorrections: suggestCorrections,
    canonicalize: canonicalize,
    encode: encode,
    decode: decode,
    validate: validate,
    describe: describe,
    findMatchingAnchorsForLocal: findMatchingAnchorsForLocal,
    distanceBetween: distanceBetween,
    haversineMeters: haversineMeters,
    batchEncodeCSV: batchEncodeCSV,
    allFormats: allFormats,
    parseAny: parseAny,
    converters: {
      toDMS: toDMS, fromDMS: fromDMS,
      toPlusCode: toPlusCode, fromPlusCode: fromPlusCode,
      toGeohash: toGeohash, fromGeohash: fromGeohash,
      toUTM: toUTM, fromUTM: fromUTM,
      toMGRS: toMGRS, fromMGRS: fromMGRS,
      toMaidenhead: toMaidenhead, fromMaidenhead: fromMaidenhead,
      toDigipin: toDigipin, fromDigipin: fromDigipin,
      fromMapUrl: fromMapUrl
    }
  };
}));
