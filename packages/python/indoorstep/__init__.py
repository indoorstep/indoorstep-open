#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
"""
IndoorStep v2.2 (Frozen Public Standard 1.0) — Zero-Dependency Python 3 Reference Port
Domain: https://indoorstep.org  |  API: https://api.indoorstep.org
License: Apache-2.0 / CC0-1.0  |  City data: GeoNames (CC-BY 4.0, geonames.org)

Bit-for-bit conformant with indoorstep.js v2.2.0:
  - Embedded 167-metro Tier-0 Core (~5.7 KB) for zero-external-file operation
  - Optional automatic loading of indoorstep-cities.js / indoorstep-cities-lite.js
  - Exact latitude-coupled WGS84 ellipsoid math + <0.5 mm Vincenty distance
  - Power-of-2 Constant Meridian Global Grid (1,626,048 tiles; 0 m E-W jump 60.5°S..60.5°N)
  - Universal Fixed-Point Border Guard (0 idempotency flips across Layer-1 borders & tile seams)
  - Universal fixed 15-char GF(32) Crockford Base-32 checksum across 3.33m, 10m, and 100m privacy tiers
  - O(1) Offline GF(32) typo & adjacent-swap recovery: suggest_corrections()
  - Native-script offline city search (東京, बेंगलुरु, القاهرة, etc.)

CLI usage:
  python3 -m indoorstep --test
  python3 -m indoorstep encode 48.85837 2.29448 [--floor F2] [--grid]
  python3 -m indoorstep decode FRPAR-N055-W398-82
  python3 -m indoorstep validate FRPAR-N055-W398-82
  python3 -m indoorstep suggest FRPAR-N065-W398-82 [48.85 2.30]
  python3 -m indoorstep distance <pinA> <pinB>
"""
from __future__ import annotations

import functools
import json
import math
import os
import re
import sys
import unicodedata
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

VERSION = "2.4.2"
CELL_M = 10.0 / 3.0
TILE_LAT_DEG = 0.178
GRID_ROWS = int(math.ceil(180.0 / TILE_LAT_DEG))  # 1012
METRO_HALF_M = 9980.0

B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
CITY_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
GF32_WEIGHTS = [1, 2, 4, 8, 16, 5, 10, 20, 13, 26, 17, 7, 14, 28]
COUNTRY_ALIASES = {"UK": "GB", "EN": "GB", "EL": "GR"}
DIGIT_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]

NATIVE_CITY_ALIASES = {
    "東京": "JPTYO", "とうきょう": "JPTYO", "大阪": "JPOSA", "おおさか": "JPOSA", "京都": "JPKYO",
    "横浜": "JPYOK", "名古屋": "JPNAG", "札幌": "JPSAP", "福岡": "JPFKK",
    "दिल्ली": "INDEL", "नई दिल्ली": "INDEL", "बेंगलुरु": "INBLR", "बंगलौर": "INBLR", "ಬೆಂಗಳೂರು": "INBLR",
    "मुंबई": "INBOM", "मुम्बई": "INBOM", "चेन्नई": "INMAA", "சென்னை": "INMAA",
    "कोयंबटूर": "INCJB", "கோயம்புத்தூர்": "INCJB", "कोच्चि": "INCOK", "കൊച്ചി": "INCOK",
    "हैदराबाद": "INHYD", "హైదరాబాద్": "INHYD", "कोलकाता": "INCCU", "কলকাতা": "INCCU",
    "पुणे": "INPNQ", "जयपुर": "INJAI", "अहमदाबाद": "INAMD", "मैसूर": "INMYS", "ಮೈಸೂರು": "INMYS",
    "मदुरै": "INMAD", "மதுரை": "INMAD", "वाराणसी": "INVAR", "आगरा": "INAGR", "लखनऊ": "INLKO",
    "القاهرة": "EGCAI", "الإسكندرية": "EGALE", "دبي": "AEDXB", "أبوظبي": "AEAUH", "الرياض": "SARUH",
    "جدة": "SAJED", "الدوحة": "QADOH", "مسقط": "OMMUS", "مكة": "SAMAK", "باريس": "FRPAR",
    "لندن": "GBLON", "نيويورك": "USNYC",
    "서울": "KRSEL", "부산": "KRBUS",
    "北京": "CNBJS", "上海": "CNSHA", "深圳": "CNSZX", "广州": "CNGUA", "成都": "CNCHE",
    "杭州": "CNHAN", "武汉": "CNWUH", "西安": "CNXAN", "香港": "HKHKG", "台北": "TWTPE", "臺北": "TWTPE", "新加坡": "SGSIN",
    "москва": "RUMOS", "санкт-петербург": "RUSAI", "київ": "UAKYI", "киев": "UAKYI",
    "αθήνα": "GRATH", "กรุงเทพ": "THBKK", "กรุงเทพมหานคร": "THBKK", "תל אביב": "ILTEL", "ירושלים": "ILJER",
    "munchen": "DEMUC", "koln": "DEKOE", "zurich": "CHZRH", "wien": "ATVIE", "praha": "CZPRG",
    "warszawa": "PLWAW", "kobenhavn": "DKCPH", "roma": "ITROM", "milano": "ITMIL", "napoli": "ITNAP",
    "londres": "GBLON", "nueva york": "USNYC", "bangalore": "INBLR", "bombay": "INBOM",
    "madras": "INMAA", "calcutta": "INCCU", "cochin": "INCOK", "peking": "CNBJS",
    "인천": "KRINC", "대구": "KRDAE", "重庆": "CNCHO", "天津": "CNTIA", "南京": "CNNAN", "苏州": "CNSUZ",
    "الدار البيضاء": "MACAS", "بغداد": "IQBAG", "عمان": "JOAMM", "казань": "RUKAZ", "екатеринбург": "RUYEK",
    "reykjavík": "ISREK", "göteborg": "SEGOT", "são paulo": "BRSAO", "bogotá": "COBOG", "méxico": "MXMEX",
    "hà nội": "VNHAN", "hồ chí minh": "VNSGN",
}

TIER0_METRO_PACK = "\n".join([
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
    "NZAKL|-36.848460|174.763332|Auckland",
])


# =========================================================================
# 1. EXACT WGS84 ELLIPSOID MATH
# =========================================================================
def m_per_deg_lat(lat_deg: float) -> float:
    phi = lat_deg * math.pi / 180.0
    return 111132.954 - 559.822 * math.cos(2.0 * phi) + 1.175 * math.cos(4.0 * phi)


def m_per_deg_lon(lat_deg: float) -> float:
    phi = lat_deg * math.pi / 180.0
    return max(0.001, 111412.84 * math.cos(phi) - 93.5 * math.cos(3.0 * phi))


def wrap_delta_lon(d_lon: float) -> float:
    d = float(d_lon)
    if not math.isfinite(d):
        return float("nan")
    if -180.0 <= d <= 180.0:
        return 0.0 if d == 0.0 else d
    d = ((d + 180.0) % 360.0) - 180.0
    if d == -180.0 and d_lon > 0.0:
        return 180.0
    return 0.0 if d == 0.0 else d


def vincenty_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Exact WGS84 Vincenty ellipsoidal distance (<0.5 mm accuracy)."""
    if abs(lat1 - lat2) < 1e-12 and abs(wrap_delta_lon(lon2 - lon1)) < 1e-12:
        return 0.0
    a = 6378137.0
    f = 1.0 / 298.257223563
    b = a * (1.0 - f)
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    L = math.radians(wrap_delta_lon(lon2 - lon1))
    U1 = math.atan((1.0 - f) * math.tan(phi1))
    U2 = math.atan((1.0 - f) * math.tan(phi2))
    sinU1, cosU1 = math.sin(U1), math.cos(U1)
    sinU2, cosU2 = math.sin(U2), math.cos(U2)
    lam = L
    for _ in range(50):
        sinLam, cosLam = math.sin(lam), math.cos(lam)
        sinSig = math.hypot(cosU2 * sinLam, cosU1 * sinU2 - sinU1 * cosU2 * cosLam)
        cosSig = sinU1 * sinU2 + cosU1 * cosU2 * cosLam
        if sinSig == 0.0:
            if cosSig >= 0.0:
                return 0.0
            break
        sig = math.atan2(sinSig, cosSig)
        sinAlp = cosU1 * cosU2 * sinLam / sinSig
        cos2Alp = 1.0 - sinAlp * sinAlp
        cos2SigM = (cosSig - 2.0 * sinU1 * sinU2 / cos2Alp) if cos2Alp != 0.0 else 0.0
        C = (f / 16.0) * cos2Alp * (4.0 + f * (4.0 - 3.0 * cos2Alp))
        lamP = lam
        lam = L + (1.0 - C) * f * sinAlp * (
            sig + C * sinSig * (cos2SigM + C * cosSig * (-1.0 + 2.0 * cos2SigM * cos2SigM))
        )
        if abs(lam - lamP) <= 1e-11:
            u2 = cos2Alp * (a * a - b * b) / (b * b)
            A = 1.0 + (u2 / 16384.0) * (4096.0 + u2 * (-768.0 + u2 * (320.0 - 175.0 * u2)))
            B = (u2 / 1024.0) * (256.0 + u2 * (-128.0 + u2 * (74.0 - 47.0 * u2)))
            dSig = B * sinSig * (
                cos2SigM
                + (B / 4.0)
                * (
                    cosSig * (-1.0 + 2.0 * cos2SigM * cos2SigM)
                    - (B / 6.0) * cos2SigM * (-3.0 + 4.0 * sinSig * sinSig) * (-3.0 + 4.0 * cos2SigM * cos2SigM)
                )
            )
            return b * A * (sig - dSig)
    # Antipodal fallback
    R = 6371008.8
    dp = phi2 - phi1
    h = min(1.0, max(0.0, math.sin(dp / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(L / 2.0) ** 2))
    return 2.0 * R * math.atan2(math.sqrt(h), math.sqrt(1.0 - h))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(wrap_delta_lon(lon2 - lon1))
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


# =========================================================================
# 2. POWER-OF-2 CONSTANT MERIDIAN GLOBAL GRID
# =========================================================================
def cols_for_abs_lat(abs_lat: float) -> int:
    if abs_lat < 60.5:
        return 2048
    if abs_lat < 76.0:
        return 1024
    if abs_lat < 83.2:
        return 512
    if abs_lat < 86.7:
        return 256
    if abs_lat < 88.5:
        return 128
    return 64


ROW_COLS: List[int] = []
ROW_CUM: List[int] = [0]
_acc = 0
for _r in range(GRID_ROWS):
    _lat0 = min(89.95, -90.0 + (_r + 0.5) * TILE_LAT_DEG)
    _cols = cols_for_abs_lat(abs(_lat0))
    ROW_COLS.append(_cols)
    _acc += _cols
    ROW_CUM.append(_acc)
TOTAL_GRID_TILES = ROW_CUM[GRID_ROWS]


def encode_tile_id(tile_idx: int) -> str:
    hi = tile_idx // 1048576
    rem = tile_idx % 1048576
    s = ""
    for _ in range(4):
        s = B32[rem % 32] + s
        rem //= 32
    return str(hi) + s


def decode_tile_id_to_idx(tid: str) -> int:
    if not re.match(r"^[01][0-9A-HJKMNP-TV-Z]{4}$", tid):
        return -1
    hi = ord(tid[0]) - 48
    rem = 0
    for i in range(1, 5):
        v = B32.find(tid[i])
        if v < 0:
            return -1
        rem = rem * 32 + v
    idx = hi * 1048576 + rem
    return idx if idx < TOTAL_GRID_TILES else -1


def tile_idx_to_info(tile_idx: int) -> Dict[str, Any]:
    lo, hi = 0, GRID_ROWS - 1
    while lo <= hi:
        mid = (lo + hi) >> 1
        if tile_idx < ROW_CUM[mid]:
            hi = mid - 1
        elif tile_idx >= ROW_CUM[mid + 1]:
            lo = mid + 1
        else:
            lo = mid
            break
    r = lo
    c = tile_idx - ROW_CUM[r]
    lat0 = min(89.95, -90.0 + (r + 0.5) * TILE_LAT_DEG)
    tile_lon = 360.0 / ROW_COLS[r]
    lon0 = -180.0 + (c + 0.5) * tile_lon
    return {"tileIdx": tile_idx, "tileId": encode_tile_id(tile_idx), "row": r, "col": c, "lat": lat0, "lon": lon0}


def tile_idx_for_lat_lon(lat: float, lon: float) -> int:
    c_lat = max(-89.995, min(89.995, lat))
    n_lon = (((lon + 180.0) % 360.0) + 360.0) % 360.0
    r = min(GRID_ROWS - 1, max(0, int(math.floor((c_lat + 90.0) / TILE_LAT_DEG))))
    cols = ROW_COLS[r]
    c = min(cols - 1, max(0, int(math.floor((n_lon / 360.0) * cols))))
    return ROW_CUM[r] + c


# =========================================================================
# 3. GF(32) CROCKFORD BASE-32 CHECKSUM & INVERSE TABLE
# =========================================================================
def gf32_mul(a: int, b: int) -> int:
    p, x, y = 0, a, b
    for _ in range(5):
        if y & 1:
            p ^= x
        hi = x & 16
        x = (x << 1) & 31
        if hi:
            x ^= 5
        y >>= 1
    return p


GF32_INV = [0] * 32
for _a in range(1, 32):
    for _b in range(1, 32):
        if gf32_mul(_a, _b) == 1:
            GF32_INV[_a] = _b
            break


def calc_check_char(core14: str) -> Optional[str]:
    s = str(core14 or "").upper()
    if len(s) != 14:
        return None
    is_city = "A" <= s[0] <= "Z"
    is_grid = s[0] in ("0", "1")
    if not is_city and not is_grid:
        return None
    acc = 0
    for i in range(14):
        ch = s[i]
        v = CITY_SAFE.find(ch) if (i < 5 and is_city) else B32.find(ch)
        if v < 0:
            return None
        acc ^= gf32_mul(v, GF32_WEIGHTS[i])
    return B32[acc]


FORMAT_VERSION = 1
MAX_ROUTE_STOPS = 50
_PIN_LEAD_RE = re.compile(r"^(?:(?:from|via)/)?(?:[0-9A-Z]{5}[-\s·.]?)?[NS][0-9OIL]{1,3}[0-9OILX]?[-\s·.]?[EW][0-9OIL]{1,3}", re.I)


def detect_format_version(inp: Optional[str]) -> Optional[Dict[str, Any]]:
    raw = str(inp or "").strip()
    if not raw or len(raw) > 65536:
        return None
    m_off = re.match(
        r"^(?:(?:https?://)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app))?/?v([1-9]\d*)/(.+)$",
        raw,
        re.I,
    )
    if m_off:
        ver = int(m_off.group(1))
        rest = m_off.group(2)
        if re.match(r"^(?:encode|decode|validate|route|geocode|config|health|cities|convert|batch|canonicalize|suggest|distance|navigate|nearest)(?:[/?#]|$)", rest, re.I):
            return None
        return {"version": ver, "rest": rest}
    m_self = re.match(r"^https?://[^/\s]+/v([1-9]\d*)/(.+)$", raw, re.I)
    if m_self:
        ver = int(m_self.group(1))
        rest = m_self.group(2)
        if _PIN_LEAD_RE.match(rest):
            return {"version": ver, "rest": rest}
    return None


def format_vertical_suffix(floor: str = "", spot: str = "", floor_check: str = "", use_checked: bool = False) -> str:
    f = f"-{floor}" if floor else ""
    s = f":{spot}" if spot else ""
    c = f"::{floor_check}" if (use_checked and floor_check and (floor or spot)) else ""
    return f + s + c


def calc_floor_check_char(core14: str, floor: str, spot: str = "") -> Optional[str]:
    """Optional GF(32) check char for mission-critical 3D vertical + spot (-U3::K, -U4:WARD3B::Q, :GATE2::M)."""
    base_chk = calc_check_char(core14)
    fl = normalize_vertical(floor)
    sp = normalize_spot(spot)
    if not base_chk or (not fl and not sp):
        return None
    payload = f"{fl}:{sp}" if sp else fl
    acc = B32.find(base_chk)
    for i, ch in enumerate(payload):
        v = B32.find(ch)
        if v < 0:
            if ch == "+":
                v = 29
            elif ch == "-":
                v = 30
            elif ch == ".":
                v = 27
            elif ch in ("/", ":"):
                v = 28
            else:
                v = ord(ch) & 31
        acc ^= gf32_mul(v, GF32_WEIGHTS[(i + 5) % 14])
    return B32[acc]


def normalize_spot(s: Optional[str]) -> str:
    if not s:
        return ""
    raw = str(s).upper().strip()
    if not raw or re.search(r"[^A-Z0-9\-]", raw) or len(raw) > 12:
        return ""
    return raw.strip("-")


def extract_indoorstep_from_url(inp: str) -> Optional[str]:
    raw = str(inp or "").strip()
    if not raw or len(raw) > 65536:
        return None
    vf = detect_format_version(raw)
    if vf and vf["version"] > FORMAT_VERSION:
        return None
    m = re.match(
        r"^(?:https?://)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app)/(?:(?:v1|pin|p|spot|place)/)?([^\s?#]+)(?:\?[^#]*)?(?:#.*)?$",
        raw,
        re.I,
    )
    if m and m.group(1):
        return urllib.parse.unquote(m.group(1)).rstrip("/")
    if vf and vf["version"] == FORMAT_VERSION:
        return urllib.parse.unquote(re.split(r"[?#]", vf["rest"], maxsplit=1)[0]).rstrip("/")
    m_self = re.match(r"^https?://[^/\s]+/(?:(?:v1|pin|p|spot|place)/)?([^\s?#]+)(?:\?[^#]*)?(?:#.*)?$", raw, re.I)
    if m_self and m_self.group(1):
        cand = urllib.parse.unquote(m_self.group(1)).rstrip("/")
        if _PIN_LEAD_RE.match(cand):
            return cand
    qm = re.search(r"[?&#]pin=([^&#\s]+)", raw, re.I)
    if qm and qm.group(1):
        return urllib.parse.unquote(qm.group(1))
    return None


OCR_PAIRS = {"0O", "O0", "1I", "I1", "1L", "L1", "8B", "B8", "5S", "S5", "2Z", "Z2", "6G", "G6"}

NATO_ALPHABET: Dict[str, str] = {
    "A": "Alfa", "B": "Bravo", "C": "Charlie", "D": "Delta", "E": "Echo", "F": "Foxtrot",
    "G": "Golf", "H": "Hotel", "I": "India", "J": "Juliett", "K": "Kilo", "L": "Lima",
    "M": "Mike", "N": "November", "O": "Oscar", "P": "Papa", "Q": "Quebec", "R": "Romeo",
    "S": "Sierra", "T": "Tango", "U": "Uniform", "V": "Victor", "W": "Whiskey",
    "X": "X-ray", "Y": "Yankee", "Z": "Zulu",
    "0": "Zero", "1": "One", "2": "Two", "3": "Three", "4": "Four",
    "5": "Five", "6": "Six", "7": "Seven", "8": "Eight", "9": "Nine",
}

MAX_NOTE_LEN = 40
_NOTE_LINK_RE = re.compile(r"(?:https?://|ftp://|javascript:|www\.)", re.I)
_NOTE_DOM_RE = re.compile(r"[a-z0-9\-]+\.(?:com|org|net|app|io|co|uk|in|de|fr|jp|gov|edu|xyz|ly|me|gg|to|info|biz|site|shop|pay|ai|dev|ru|cn|tk|cc|click|link|top|vip|pro|au|ca|eu|ch|sg|nz|br|mx|za|page|live|online|store|cloud|win|bid|zip)\b", re.I)
_NOTE_PHONE_RE = re.compile(r"(?:\d[\s\-().]?){6,}")


def validate_note(raw: Optional[str]) -> Dict[str, Any]:
    if raw is None:
        return {"ok": True, "text": "", "reason": ""}
    raw_s = str(raw)
    if re.search(r"[\u200E\u200F\u202A-\u202E\u2066-\u2069]", raw_s):
        return {"ok": False, "text": "", "reason": "Bidirectional override characters are blocked in plaque notes for anti-spoofing safety."}
    s = re.sub(r"\s+", " ", re.sub(r"[\x00-\x1F\x7F<>\"'`]", " ", re.sub(r"[\u200B-\u200D\uFEFF]", "", raw_s))).strip()
    if not s:
        return {"ok": True, "text": "", "reason": ""}
    probe = re.sub(r"[\uFF0E\u3002\uFF61\uFE52]", ".", s).replace("\uFF0F", "/")
    if _NOTE_LINK_RE.search(probe):
        return {"ok": False, "text": "", "reason": "Links/URLs are blocked in plaque notes for anti-phishing safety."}
    if _NOTE_DOM_RE.search(probe) or re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", probe):
        return {"ok": False, "text": "", "reason": "Web domains are blocked in plaque notes for anti-phishing safety."}
    if "@" in probe:
        return {"ok": False, "text": "", "reason": "Email addresses & handles (@) are blocked in plaque notes."}
    if _NOTE_PHONE_RE.search(probe):
        return {"ok": False, "text": "", "reason": "Phone numbers (6+ digits) are blocked in plaque notes for anti-scam safety."}
    if len(s) > MAX_NOTE_LEN:
        s = s[:MAX_NOTE_LEN].strip()
    return {"ok": True, "text": s, "reason": ""}


def sanitize_note(raw: Optional[str]) -> str:
    r = validate_note(raw)
    return r["text"] if r["ok"] else ""


def extract_note_from_url(inp: Optional[str]) -> str:
    raw = str(inp or "").strip()
    if not raw or len(raw) > 65536:
        return ""
    qm = re.search(r"[?&#](?:n|note|label)=([^&#]+)", raw, re.I)
    if not qm or not qm.group(1):
        return ""
    return sanitize_note(urllib.parse.unquote(qm.group(1).replace("+", " ")))


def extract_facing_from_url(inp: Optional[str]) -> str:
    raw = str(inp or "").strip()
    if not raw or len(raw) > 65536:
        return ""
    qm = re.search(r"[?&#](?:d|dir|face|facing)=([^&#\s]+)", raw, re.I)
    if not qm or not qm.group(1):
        return ""
    fc = urllib.parse.unquote(qm.group(1)).strip().upper()
    return fc if fc in ("N", "NE", "E", "SE", "S", "SW", "W", "NW") else ""


def normalize_vertical(v: Optional[str]) -> str:
    """Clean-slate 6-way compass 3D level normalizer (U=Up, D=Down, M=Meters) with 0/O & 1/I/l healing."""
    if v is None:
        return ""
    raw = str(v).upper().strip().lstrip("/")
    if not raw:
        return ""
    if raw in ("G", "G0", "GO", "GROUND", "0", "O"):
        return "U0"
    if raw == "LG":
        return "D0.5"
    if raw in ("UG", "M1", "ML", "MI", "MEZZ"):
        return "U0.5"

    def fix_num(s: str) -> str:
        return s.replace("O", "0").replace("I", "1").replace("L", "1")

    m = re.match(r"^([UD])([0-9OIL]{1,3})(\.5)?$", raw)
    if m:
        n = int(fix_num(m.group(2)))
        half = m.group(3) or ""
        if m.group(1) == "D" and n == 0 and not half:
            return "U0"
        if (m.group(1) == "U" and n <= 199) or (m.group(1) == "D" and n <= 99):
            return f"{m.group(1)}{n}{half}"
    m = re.match(r"^([UD])([0-9OIL]{1,4})M$", raw)
    if m:
        return f"{m.group(1)}{int(fix_num(m.group(2)))}M"
    m = re.match(r"^([0-9OIL]{1,4})M$", raw)
    if m:
        return f"{int(fix_num(m.group(1)))}M"
    m = re.match(r"^([+-])([0-9OIL]{1,4})M$", raw)
    if m:
        return f"{'D' if m.group(1) == '-' else 'U'}{int(fix_num(m.group(2)))}M"
    m = re.match(r"^H([+-]?)([0-9OIL]{1,4})M?$", raw)
    if m:
        return f"{'D' if m.group(1) == '-' else 'U'}{int(fix_num(m.group(2)))}M"
    m = re.match(r"^A\+?([0-9OIL]{1,4})M?$", raw)
    if m:
        return f"{int(fix_num(m.group(1)))}M"
    m = re.match(r"^([+-])([0-9OIL]{1,3})(\.5)?$", raw)
    if m:
        n = int(fix_num(m.group(2)))
        half = m.group(3) or ""
        if n == 0 and not half:
            return "U0"
        return f"{'D' if m.group(1) == '-' else 'U'}{n}{half}"
    m = re.match(r"^([FL])([0-9OIL]{1,3})(\.5)?$", raw)
    if m:
        return f"U{int(fix_num(m.group(2)))}{m.group(3) or ''}"
    m = re.match(r"^B([0-9OIL]{1,2})(\.5)?$", raw)
    if m:
        return f"D{int(fix_num(m.group(1)))}{m.group(2) or ''}"
    m = re.match(r"^([0-9OIL]{1,2})(\.5)?$", raw)
    if m:
        return f"U{int(fix_num(m.group(1)))}{m.group(2) or ''}"
    return ""


def is_valid_vertical(v: Optional[str]) -> bool:
    return bool(re.match(r"^(?:[UD](?:\d{1,3}(?:\.5)?|\d{1,4}M)|\d{1,4}M)$", str(v or "")))


def parse_vertical_info(v: Optional[str]) -> Optional[Dict[str, Any]]:
    norm = normalize_vertical(v)
    if not norm:
        return None
    m = re.match(r"^([UD])(\d{1,4})M$", norm)
    if m:
        n = int(m.group(2))
        signed = -n if m.group(1) == "D" else n
        return {"raw": norm, "kind": "height", "direction": m.group(1), "value": n, "signedValue": signed, "label": f"{'Down' if m.group(1) == 'D' else 'Up'} {n} m"}
    m = re.match(r"^(\d{1,4})M$", norm)
    if m:
        n = int(m.group(1))
        return {"raw": norm, "kind": "altitude", "direction": "A", "value": n, "signedValue": n, "label": f"{n:,} m elevation"}
    m = re.match(r"^([UD])(\d{1,3}(?:\.5)?)$", norm)
    if m:
        n = float(m.group(2))
        if n == 0:
            return {"raw": "U0", "kind": "floor", "direction": "U", "value": 0, "signedValue": 0, "label": "Ground (U0)"}
        val: Any = int(n) if n.is_integer() else n
        signed_v: Any = -val if m.group(1) == "D" else val
        unit = "floor" if n == 1 else "floors"
        return {"raw": norm, "kind": "floor", "direction": m.group(1), "value": val, "signedValue": signed_v, "label": f"{'Down' if m.group(1) == 'D' else 'Up'} {val} {unit}"}
    return None


def _split_vertical_tail(raw_upper: str) -> Dict[str, Any]:
    main = str(raw_upper or "").strip()
    if "/" in main:
        return {"main": main, "floor": "", "spot": "", "floorCheck": "", "validTail": False}

    # Canonical v1 slash-free form: PIN[-VERT][:SPOT][::CHK]
    fl_chk = ""
    spot = ""
    floor = ""
    swapped_floor_spot = False
    healed_spot = False

    cm = re.search(r"::([0-9A-Z])$", main)
    if cm:
        fl_chk = _normalize_check_char(cm.group(1))
        main = main[: cm.start()].strip()

    colon_idx = main.find(":")
    if colon_idx >= 0:
        sp_raw = main[colon_idx + 1 :].strip()
        main = main[:colon_idx].strip()

        # Forgiving: swapped :SIGN-FLOOR (e.g. :FLAT402-U4 -> -U4:FLAT402) when main has no floor yet
        sw_m = re.match(r"^(.+?)-([UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$", sp_raw)
        if sw_m and not re.search(r"[-·\s](?:[UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$", main):
            cand_fl = normalize_vertical(sw_m.group(2))
            if cand_fl and is_valid_vertical(cand_fl):
                floor = cand_fl
                sp_raw = sw_m.group(1).strip()
                swapped_floor_spot = True

        spot = normalize_spot(sp_raw)
        if not spot:
            if sp_raw and not re.search(r"[^A-Z0-9\s_\-]", sp_raw):
                h_try = normalize_spot(re.sub(r"-{2,}", "-", re.sub(r"[\s_]+", "-", sp_raw)).strip("-"))
                if h_try:
                    spot = h_try
                    healed_spot = True
            if not spot:
                return {"main": main, "floor": floor, "spot": "", "floorCheck": "", "validTail": False, "invalidSpot": True, "rawSpot": sp_raw}

    hy_m = re.match(r"^(.+?)[-·\s]+([A-Z0-9.+]+)$", main) if not floor else None
    if hy_m:
        prefix = hy_m.group(1).strip()
        last_tok = hy_m.group(2).strip()
        pref_len = len(re.sub(r"[^0-9A-Z]", "", prefix))
        pref_segs = [x for x in re.split(r"[-·\s]+", prefix) if x]
        pref_has_complete_core = (
            len(pref_segs) >= 4
            or (len(pref_segs) == 3 and bool(re.match(r"^[NS][0-9OIL]{1,3}$", pref_segs[0])))
            or (len(pref_segs) == 1 and bool(re.match(r"^(?:[0-9A-Z]{5})?[NS][0-9OIL]{1,3}[EW][0-9OIL]{1,3}[0-9OIL][0-9A-Z]$", pref_segs[0])))
        )
        is_ud = pref_has_complete_core and bool(re.match(r"^[UD](?:[0-9OIL]{1,3}(?:\.5)?|[0-9OIL]{1,4}M)$", last_tok))
        is_alt_m = pref_has_complete_core and bool(re.match(r"^[0-9OIL]{1,4}M$", last_tok)) and (pref_len >= 14 or pref_len == 10 or (pref_len >= 12 and len(last_tok) >= 3))
        is_alias = pref_has_complete_core and (pref_len in (15, 10)) and bool(re.match(r"^(?:G|G0|GO|GROUND|LG|UG|MEZZ|M1|ML|MI|[FL][0-9OIL]{1,3}(?:\.5)?|B[0-9OIL]{1,2}(?:\.5)?|H[+-]?[0-9OIL]{1,4}M?|A\+?[0-9OIL]{1,4}M?|[+-][0-9OIL]{1,4}M?)$", last_tok))
        if is_ud or is_alt_m or is_alias:
            nf = normalize_vertical(last_tok)
            if not nf or not is_valid_vertical(nf):
                return {"main": prefix, "floor": "", "spot": spot, "floorCheck": "", "validTail": False}
            floor = nf
            main = prefix
        elif pref_has_complete_core and re.match(r"^[UD]\d{3,}$", last_tok) and pref_len in (15, 10):
            return {"main": prefix, "floor": "", "spot": spot, "floorCheck": "", "validTail": False}
    elif not floor:
        comp_m = re.match(
            r"^([0-9A-Z]{5}[NS][0-9OIL]{2}[0-9OILX][EW][0-9OIL]{2}[0-9OILX][0-9OIL][0-9A-Z]|[NS][0-9OIL]{2}[0-9OILX][EW][0-9OIL]{2}[0-9OILX][0-9OIL][0-9A-Z])([UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$",
            main,
        )
        if comp_m:
            nf = normalize_vertical(comp_m.group(2))
            if not nf or not is_valid_vertical(nf):
                return {"main": comp_m.group(1), "floor": "", "spot": spot, "floorCheck": "", "validTail": False}
            floor = nf
            main = comp_m.group(1)

    if fl_chk and not floor and not spot:
        return {"main": main, "floor": "", "spot": "", "floorCheck": "", "validTail": False}
    return {
        "main": main, "floor": floor, "spot": spot, "floorCheck": fl_chk, "validTail": True,
        "swappedFloorSpot": swapped_floor_spot, "healedSpot": healed_spot,
    }


_PIN_LOOKAHEAD_STR = r"(?:[A-Z0-9]{5}[-\s·.]?[NS][0-9OIL]{1,3}[0-9OILX]?[-\s·.]?[EW][0-9OIL]{1,3}|[NS][0-9OIL]{1,3}[0-9OILX]?[-\s·.]?[EW][0-9OIL]{1,3})"
_PIN_LEAD_ONLY_RE = re.compile(rf"^{_PIN_LOOKAHEAD_STR}", re.I)
_FLAT_LBL_SPLIT_RE = re.compile(
    rf"\s+(?=(?:Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin|Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To)\s*:\s*{_PIN_LOOKAHEAD_STR}|(?:Map|Driver\s+1-tap\s+Sat-Nav)\s*:\s*https?://|Note\s*:)",
    re.I,
)


def normalize_multiline_input(inp: Optional[str]) -> str:
    raw = str(inp or "").strip()
    if not raw or len(raw) > 65536:
        return raw
    has_nl = ("\n" in raw) or ("\r" in raw)
    has_lead_lbl = bool(
        re.match(
            r"^(?:Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin|Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To|Map|Driver\s+1-tap\s+Sat-Nav)\s*:\s*",
            raw,
            re.I,
        )
    )
    if not has_nl and not has_lead_lbl and not _FLAT_LBL_SPLIT_RE.search(raw):
        return raw

    expanded = _FLAT_LBL_SPLIT_RE.sub("\n", raw)
    lines = [ln.strip() for ln in re.split(r"\r?\n", expanded) if ln.strip()]
    url_found = ""
    note_val = ""
    ordered_stops: List[str] = []
    single_pin = ""
    bare_pins: List[str] = []

    for ln in lines:
        um = re.search(r"https?://[^\s]+", ln, re.I)
        if um and extract_indoorstep_from_url(um.group(0)):
            url_found = re.sub(r"[.,;!?)]+$", "", um.group(0))
            continue
        nm = re.match(r"^Note\s*:\s*(.+)$", ln, re.I)
        if nm and nm.group(1):
            note_val = sanitize_note(re.sub(r"^[\"']|[\"']$", "", nm.group(1).strip()))
            continue
        sm = re.match(r"^(?:Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To)\s*:\s*(.+)$", ln, re.I)
        if sm and sm.group(1):
            val = re.split(r"\s+[—–-]\s+", sm.group(1).strip(), maxsplit=1)[0].strip()
            if _PIN_LEAD_ONLY_RE.match(val):
                ordered_stops.append(val)
                continue
        pm = re.match(r"^(?:Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin)\s*:\s*(.+)$", ln, re.I)
        if pm and pm.group(1):
            pv = re.split(r"\s+[—–]\s+", pm.group(1).strip(), maxsplit=1)[0].strip()
            pn = re.match(r"^(.+?)\s*\(([^()]{1,40})\)$", pv)
            if pn and _PIN_LEAD_ONLY_RE.match(pn.group(1).strip()):
                pv = pn.group(1).strip()
                if not note_val:
                    note_val = sanitize_note(pn.group(2))
            if _PIN_LEAD_ONLY_RE.match(pv):
                single_pin = pv
                continue
        if _PIN_LEAD_ONLY_RE.match(ln):
            bare_pins.append(ln)

    def with_note(s: str) -> str:
        if not note_val or re.search(r"[?&](?:n|note|label)=", s, re.I):
            return s
        sep = "&" if "?" in s else "?"
        return f"{s}{sep}n={urllib.parse.quote(note_val, safe='').replace('%20', '+')}"

    if url_found:
        return with_note(url_found)
    if len(ordered_stops) >= 2:
        return with_note(" -> ".join(ordered_stops))
    if len(bare_pins) >= 2:
        return with_note(" -> ".join(bare_pins))
    if single_pin:
        return with_note(single_pin)
    if len(ordered_stops) == 1:
        return with_note(ordered_stops[0])
    return raw


def to_nato(code: Optional[str], speech: bool = False) -> str:
    sep = ", " if speech else " · "
    raw = str(code or "").strip().upper()
    if not raw:
        return ""
    if re.search(r"\s*(?:->|→)\s*", raw):
        parts = [p.strip() for p in re.split(r"\s*(?:->|→)\s*", raw) if p.strip()]
        return f"{sep}To{sep}".join(to_nato(p, speech=speech) for p in parts)
    tail = _split_vertical_tail(raw)
    main_part = re.sub(r"\s+", "", tail["main"])

    def spell(s: str) -> str:
        return " ".join(NATO_ALPHABET.get(ch, ch) for ch in s)

    def spell_tok(tok: str) -> str:
        return " ".join("Point" if ch == "." else ("Dash" if ch == "-" else NATO_ALPHABET.get(ch, ch)) for ch in tok)

    groups: List[str] = []
    segs = [x for x in main_part.split("-") if x]
    if len(segs) >= 3:
        for seg in segs:
            groups.append(spell(seg.replace("·", "")))
    else:
        compact = re.sub(r"[^0-9A-Z]", "", main_part)
        if len(compact) == 15:
            groups.extend([spell(compact[:5]), spell(compact[5:9]), spell(compact[9:13]), spell(compact[13:15])])
        elif len(compact) == 10:
            groups.extend([spell(compact[:4]), spell(compact[4:8]), spell(compact[8:10])])
        else:
            groups.append(spell(compact))
    if tail["floor"]:
        groups.append(spell_tok(tail["floor"]))
    if tail["spot"]:
        groups.append("Label " + spell_tok(tail["spot"]))
    if tail["floorCheck"]:
        groups.append("Check " + spell(tail["floorCheck"]))
    return sep.join(groups)


def build_share_url(code_or_enc: Any, note: str = "", facing: str = "", full_domain: bool = False, short_domain: bool = False) -> str:
    if isinstance(code_or_enc, dict):
        code_str = str(code_or_enc.get("urlCode") or code_or_enc.get("code") or "")
    else:
        code_str = str(code_or_enc or "")
    clean = code_str.strip()
    base = ("https://indoorstep.org/" if short_domain else ("https://indoorstep.org/" if full_domain else "https://indoorstep.org/")) + clean
    params: List[str] = []
    sn = sanitize_note(note)
    if sn:
        params.append("n=" + urllib.parse.quote(sn, safe="").replace("%20", "+"))
    f = str(facing or "").strip().upper()
    if f in ("N", "NE", "E", "SE", "S", "SW", "W", "NW"):
        params.append("d=" + f)
    return (base + "?" + "&".join(params)) if params else base


def _normalize_digits(s: str) -> str:
    return s.replace("O", "0").replace("I", "1").replace("L", "1")


def _normalize_check_char(ch: str) -> str:
    if ch == "O":
        return "0"
    if ch in ("I", "L"):
        return "1"
    if ch == "U":
        return "V"
    return ch


def _strip_diacritics(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", str(s or "")) if unicodedata.category(c) != "Mn")


# =========================================================================
# 4. INDOORSTEP ENGINE CLASS (SUPPORTS MULTIPLE ISOLATED REGISTRIES)
# =========================================================================
class IndoorStepEngine:
    def __init__(self, load_default_pack: bool = True):
        self.metros: List[Dict[str, Any]] = []
        self.metro_by_id: Dict[str, Dict[str, Any]] = {}
        self.metro_buckets: Dict[Tuple[int, int], List[Dict[str, Any]]] = {}
        self.l2_lines: List[str] = []
        self.l2_alias_to_idx: Dict[str, int] = {}
        self.l2_tile_to_idx: Dict[int, int] = {}
        self.custom_aliases: Dict[str, Dict[str, Any]] = {}
        self.native_aliases: Dict[str, str] = dict(NATIVE_CITY_ALIASES)
        self.sp_places: List[Tuple[str, float, float, str, str, str]] = []  # (cc, lat, lon, name, a1, low)
        self.sp_by_ch: Dict[str, List[int]] = {}
        self.sp_buckets: Dict[Tuple[int, int], List[int]] = {}
        self.sp_native: Dict[str, int] = {}

        # Always seed embedded 167-metro Tier-0 core immediately!
        self.load_city_pack({"m": TIER0_METRO_PACK})

        if load_default_pack:
            base = os.path.dirname(os.path.abspath(__file__))
            search_dirs = (base, os.path.normpath(os.path.join(base, "..", "..", "js")))
            loaded = False
            for d in search_dirs:
                for fname in ("indoorstep-cities.js", "indoorstep-cities-lite.js"):
                    fpath = os.path.join(d, fname)
                    if os.path.exists(fpath):
                        self.load_city_pack_file(fpath)
                        loaded = True
                        break
                if loaded:
                    break

    def _index_metro_spatial(self, m: Dict[str, Any]) -> None:
        b_lat = int(math.floor(m["lat"] * 2.0))
        b_lon = int(math.floor(m["lon"] * 2.0))
        for dl in (-1, 0, 1):
            for dox in (-1, 0, 1):
                self.metro_buckets.setdefault((b_lat + dl, b_lon + dox), []).append(m)

    def load_city_pack(self, pack: Dict[str, str]) -> int:
        count = 0
        if "m" in pack and pack["m"]:
            for ln in pack["m"].split("\n"):
                if not ln:
                    continue
                p = ln.split("|")
                if len(p) < 4 or p[0] in self.metro_by_id:
                    continue
                lat, lon = float(p[1]), float(p[2])
                m = {
                    "id": p[0], "alias": p[0], "tileId": encode_tile_id(tile_idx_for_lat_lon(lat, lon)),
                    "tileIdx": -1, "name": p[3], "country": p[0][:2],
                    "lat": lat, "lon": lon, "landmark": "Frozen Downtown Metro Center", "type": "metro",
                }
                self.metros.append(m)
                self.metro_by_id[m["id"]] = m
                self._index_metro_spatial(m)
                count += 1
        if "d" in pack and pack["d"]:
            self.l2_lines = []
            self.l2_alias_to_idx.clear()
            self.l2_tile_to_idx.clear()
            prev_idx = 0
            prev_cc = ""
            for ln in pack["d"].split("\n"):
                if not ln:
                    continue
                p1 = ln.find("|")
                if p1 < 1:
                    continue
                p2 = ln.find("|", p1 + 1)
                if p2 < 0:
                    continue
                delta = int(ln[:p1], 36)
                code_part = ln[p1 + 1 : p2]
                name = ln[p2 + 1 :]
                t_idx = prev_idx + delta
                prev_idx = t_idx
                alias = (prev_cc + code_part) if len(code_part) == 3 else code_part
                prev_cc = alias[:2]
                tid = encode_tile_id(t_idx)
                if 0 <= t_idx < TOTAL_GRID_TILES and alias not in self.metro_by_id and alias not in self.l2_alias_to_idx:
                    idx_pos = len(self.l2_lines)
                    self.l2_lines.append(f"{alias}{tid}{name}")
                    self.l2_alias_to_idx[alias] = idx_pos
                    self.l2_tile_to_idx[t_idx] = idx_pos
                    count += 1
        elif "t" in pack and pack["t"]:
            self.l2_lines = pack["t"].split("\n")
            self.l2_alias_to_idx.clear()
            self.l2_tile_to_idx.clear()
            for i, ln in enumerate(self.l2_lines):
                if len(ln) < 11:
                    continue
                alias = ln[:5]
                tid = ln[5:10]
                t_idx = decode_tile_id_to_idx(tid)
                if t_idx >= 0 and alias not in self.metro_by_id and alias not in self.l2_alias_to_idx:
                    self.l2_alias_to_idx[alias] = i
                    self.l2_tile_to_idx[t_idx] = i
                    count += 1
        if "n" in pack and pack["n"]:
            for ln in pack["n"].split("\n"):
                sep = ln.find("|")
                if sep < 2:
                    continue
                n_key, n_code = ln[:sep], ln[sep + 1 :]
                if len(n_code) == 5 and n_key not in self.native_aliases:
                    self.native_aliases[n_key] = n_code
                    low = n_key.lower()
                    if low != n_key and low not in self.native_aliases:
                        self.native_aliases[low] = n_code
        return count

    def load_city_pack_file(self, filepath: str) -> int:
        with open(filepath, "r", encoding="utf-8") as f:
            txt = f.read()
        m = re.search(r"return\s*(\{.*?\});\s*\}\)\);\s*$", txt, re.S)
        if m:
            return self.load_city_pack(json.loads(m.group(1)))
        return self.load_city_pack(json.loads(txt))

    def get_city_count(self) -> int:
        return len(self.metros) + len(self.l2_lines) + len(self.custom_aliases)

    def get_search_place_count(self) -> int:
        return self.get_city_count() + len(self.sp_places)

    def load_search_pack(self, pack: Dict[str, Any]) -> int:
        if not pack or not pack.get("p"):
            return 0
        self.sp_places = []
        self.sp_by_ch = {}
        self.sp_buckets = {}
        self.sp_native = {}
        prev_cc, prev_qlat = "", 0
        for ln in pack["p"].split("\n"):
            if not ln:
                continue
            parts = ln.split("|")
            if len(parts) < 4:
                continue
            cc_tok = parts[0]
            d_lat = int(parts[1], 36)
            q_lon = int(parts[2], 36)
            name = parts[3]
            a1 = parts[4] if len(parts) > 4 else ""
            if cc_tok:
                prev_cc = cc_tok
                q_lat = d_lat
            else:
                q_lat = prev_qlat + d_lat
            prev_qlat = q_lat
            lat = q_lat / 1000.0 - 90.0
            lon = q_lon / 1000.0 - 180.0
            low = name.lower()
            idx = len(self.sp_places)
            self.sp_places.append((prev_cc, lat, lon, name, a1, low))
            self.sp_by_ch.setdefault(low[0] if low else "_", []).append(idx)
            self.sp_buckets.setdefault((int(math.floor(lat * 2.0)), int(math.floor(lon * 2.0))), []).append(idx)
        if pack.get("n"):
            n_tot = len(self.sp_places)
            for ln in pack["n"].split("\n"):
                sep = ln.find("|")
                if sep < 2:
                    continue
                k = ln[:sep]
                idx = int(ln[sep + 1 :], 36)
                if 0 <= idx < n_tot:
                    self.sp_native[k] = idx
                    kl = k.lower()
                    if kl != k:
                        self.sp_native[kl] = idx
        return len(self.sp_places)

    def load_search_pack_file(self, filepath: str) -> int:
        with open(filepath, "r", encoding="utf-8") as f:
            txt = f.read()
        m = re.search(r"return\s*(\{.*?\});\s*\}\)\);\s*$", txt, re.S)
        return self.load_search_pack(json.loads(m.group(1) if m else txt))

    def _materialize_search_place(self, idx: int) -> Dict[str, Any]:
        cc, lat, lon, name, a1, _ = self.sp_places[idx]
        anc = self.anchor_for_lat_lon(lat, lon, False)
        lbl = f"{name}, {a1}" if a1 else name
        return {
            "id": anc["id"], "alias": anc["id"], "tileId": anc["tileId"], "tileIdx": anc["tileIdx"],
            "name": lbl, "country": cc, "lat": lat, "lon": lon,
            "landmark": f"Offline Search Place ({anc['id']})", "type": "place",
        }

    def nearest_place(self, lat: float, lon: float, max_dist_km: float = 50.0) -> Optional[Dict[str, Any]]:
        if lat is None or lon is None or isinstance(lat, bool) or isinstance(lon, bool):
            return None
        la, raw_lo = float(lat), float(lon)
        if not (math.isfinite(la) and math.isfinite(raw_lo)) or la < -90.0 or la > 90.0:
            return None
        lo = wrap_delta_lon(raw_lo)
        best_d = (max_dist_km if max_dist_km > 0 else 50.0) * 1000.0
        best: Optional[Dict[str, Any]] = None

        def consider(name: str, a1: str, cc: str, p_lat: float, p_lon: float, src: str) -> None:
            nonlocal best_d, best
            d = vincenty_meters(la, lo, p_lat, p_lon)
            if d < best_d:
                best_d = d
                best = {"name": name, "admin1": a1, "country": cc, "lat": p_lat, "lon": p_lon, "distanceM": d, "source": src}

        b_lat, b_lon = int(math.floor(la * 2.0)), int(math.floor(lo * 2.0))
        for m in self.metro_buckets.get((b_lat, b_lon), ()):
            consider(m["name"], "", m["country"], m["lat"], m["lon"], "metro")
        if self.sp_places:
            lat_rad = min(4, max(1, int(math.ceil(best_d / 55500.0))))
            lon_rad = min(8, max(1, int(math.ceil(best_d / max(6000.0, 55500.0 * math.cos(math.radians(la)))))))
            for dl in range(-lat_rad, lat_rad + 1):
                for dox in range(-lon_rad, lon_rad + 1):
                    n_lon = b_lon + dox
                    if n_lon >= 360:
                        n_lon -= 720
                    elif n_lon < -360:
                        n_lon += 720
                    for idx in self.sp_buckets.get((b_lat + dl, n_lon), ()):
                        cc, p_la, p_lo, nm, a1, _ = self.sp_places[idx]
                        consider(nm, a1, cc, p_la, p_lo, "village")
        if not self.sp_places or best is None:
            lat_step = TILE_LAT_DEG
            lon_step = 360.0 / cols_for_abs_lat(abs(la))
            for dr in (-1, 0, 1):
                p_lat = max(-89.9, min(89.9, la + dr * lat_step))
                for dc in (-1, 0, 1):
                    t_idx = tile_idx_for_lat_lon(p_lat, lo + dc * lon_step)
                    l2 = self.l2_tile_to_idx.get(t_idx)
                    if l2 is not None:
                        a = self._materialize_l2(l2)
                        consider(a["name"], "", a["country"], a["lat"], a["lon"], "city")
        if not best:
            return None
        brg = bearing_deg(best["lat"], best["lon"], la, lo)
        dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
        d_str = dirs[int(round(brg / 45.0)) % 8]
        lbl = f"{best['name']}, {best['admin1']} ({best['country']})" if best["admin1"] else f"{best['name']} ({best['country']})"
        if best["distanceM"] < 150:
            summary = f"In {lbl}"
        elif best["distanceM"] < 1000:
            summary = f"{int(round(best['distanceM']))} m {d_str} of {lbl}"
        else:
            summary = f"{best['distanceM'] / 1000.0:.1f} km {d_str} of {lbl}"
        best["bearing"] = brg
        best["compassDirection"] = d_str
        best["summary"] = summary
        return best

    def _materialize_l2(self, line_idx: int) -> Dict[str, Any]:
        ln = self.l2_lines[line_idx]
        alias, tid, name = ln[:5], ln[5:10], ln[10:]
        t_idx = decode_tile_id_to_idx(tid)
        info = tile_idx_to_info(t_idx)
        return {
            "id": alias, "alias": alias, "tileId": tid, "tileIdx": t_idx,
            "name": name, "country": alias[:2], "lat": info["lat"], "lon": info["lon"],
            "landmark": f"Power-of-2 Grid Tile ({tid})", "type": "city",
        }

    def find_layer1_metro(self, lat: float, lon: float) -> Optional[Dict[str, Any]]:
        k = (int(math.floor(lat * 2.0)), int(math.floor(lon * 2.0)))
        lst = self.metro_buckets.get(k)
        if not lst:
            return None
        for m in lst:
            m_lat0 = m_per_deg_lat(m["lat"])
            d_n = (lat - m["lat"]) * m_lat0
            if abs(d_n) >= METRO_HALF_M:
                continue
            abs_n = abs(d_n)
            n10 = int(math.floor(abs_n / 10.0))
            rem_n = max(0.0, abs_n - n10 * 10.0)
            row = (2 - min(2, int(math.floor(rem_n / CELL_M)))) if d_n >= 0 else min(2, int(math.floor(rem_n / CELL_M)))
            cell_center_dn = (
                (n10 * 10.0 + (2 - row + 0.5) * CELL_M) if d_n >= 0 else -(n10 * 10.0 + (row + 0.5) * CELL_M)
            )
            lat_cell = max(-89.995, min(89.995, m["lat"] + cell_center_dn / m_lat0))
            d_e = wrap_delta_lon(lon - m["lon"]) * m_per_deg_lon(lat_cell)
            if abs(d_e) < METRO_HALF_M:
                return m
        return None

    def get_anchor(self, anchor_id: str) -> Optional[Dict[str, Any]]:
        raw = str(anchor_id or "").upper().strip()
        if raw in self.custom_aliases:
            return self.custom_aliases[raw]
        if raw in self.metro_by_id:
            return self.metro_by_id[raw]
        if raw in self.l2_alias_to_idx:
            return self._materialize_l2(self.l2_alias_to_idx[raw])
        cc_fix = COUNTRY_ALIASES.get(raw[:2])
        if cc_fix:
            mapped = cc_fix + raw[2:]
            hit = (
                self.custom_aliases.get(mapped)
                or self.metro_by_id.get(mapped)
                or (self._materialize_l2(self.l2_alias_to_idx[mapped]) if mapped in self.l2_alias_to_idx else None)
            )
            if hit:
                cp = dict(hit)
                cp["aliasedFrom"] = raw
                return cp
        idx = decode_tile_id_to_idx(raw)
        if idx >= 0:
            info = tile_idx_to_info(idx)
            l2_idx = self.l2_tile_to_idx.get(idx)
            l2_name = self.l2_lines[l2_idx][10:] if l2_idx is not None else None
            lat_s = f"{info['lat']:.1f}°N" if info["lat"] >= 0 else f"{-info['lat']:.1f}°S"
            lon_s = f"{info['lon']:.1f}°E" if info["lon"] >= 0 else f"{-info['lon']:.1f}°W"
            return {
                "id": info["tileId"],
                "alias": self.l2_lines[l2_idx][:5] if l2_idx is not None else None,
                "tileId": info["tileId"], "tileIdx": idx,
                "name": f"{l2_name} (Grid {info['tileId']})" if l2_name else f"Grid {lat_s}, {lon_s}",
                "country": self.l2_lines[l2_idx][:2] if l2_idx is not None else "Global Open Grid",
                "lat": info["lat"], "lon": info["lon"],
                "landmark": "Immutable 20 km Power-of-2 Tile", "type": "grid",
            }
        return None

    def anchor_for_lat_lon(self, lat: float, lon: float, force_grid: bool = False) -> Dict[str, Any]:
        if not force_grid:
            m = self.find_layer1_metro(lat, lon)
            if m:
                return m
        t_idx = tile_idx_for_lat_lon(lat, lon)
        if not force_grid and t_idx in self.l2_tile_to_idx:
            return self._materialize_l2(self.l2_tile_to_idx[t_idx])
        return self.get_anchor(encode_tile_id(t_idx))  # type: ignore

    _CURATED_PLACES = (
        ("jfk", "JFK Airport (New York)", "US", 40.64131, -73.77814),
        ("lhr", "London Heathrow Airport", "GB", 51.47002, -0.45429),
        ("cdg", "Paris Charles de Gaulle Airport", "FR", 49.00969, 2.54792),
        ("dxb", "Dubai International Airport", "AE", 25.25317, 55.36567),
        ("sin", "Singapore Changi Airport", "SG", 1.36442, 103.99153),
        ("hnd", "Tokyo Haneda Airport", "JP", 35.54939, 139.77984),
        ("nrt", "Tokyo Narita Airport", "JP", 35.77199, 140.39285),
        ("lax", "Los Angeles International Airport", "US", 33.94159, -118.40853),
        ("sfo", "San Francisco International Airport", "US", 37.62131, -122.37896),
        ("ord", "Chicago O'Hare Airport", "US", 41.97416, -87.90732),
        ("fra", "Frankfurt Airport", "DE", 50.03793, 8.56215),
        ("ams", "Amsterdam Schiphol Airport", "NL", 52.31054, 4.76827),
        ("syd", "Sydney Airport", "AU", -33.93992, 151.17528),
        ("blr", "Bengaluru Kempegowda Airport", "IN", 13.19863, 77.70659),
        ("del", "Delhi Indira Gandhi Airport", "IN", 28.55616, 77.09996),
        ("bom", "Mumbai Chhatrapati Shivaji Airport", "IN", 19.08956, 72.86561),
        ("indiranagar", "Indiranagar, Bengaluru", "IN", 12.97837, 77.64083),
        ("koramangala", "Koramangala, Bengaluru", "IN", 12.93519, 77.62448),
        ("hsr layout", "HSR Layout, Bengaluru", "IN", 12.91162, 77.63886),
        ("electronic city", "Electronic City, Bengaluru", "IN", 12.84521, 77.66017),
        ("bandra", "Bandra, Mumbai", "IN", 19.05956, 72.82953),
        ("connaught place", "Connaught Place, New Delhi", "IN", 28.63145, 77.21667),
        ("hauz khas", "Hauz Khas, New Delhi", "IN", 28.54945, 77.20014),
        ("soho", "Soho, London", "GB", 51.51361, -0.13655),
        ("shoreditch", "Shoreditch, London", "GB", 51.52456, -0.07807),
        ("canary wharf", "Canary Wharf, London", "GB", 51.50543, -0.02353),
        ("manhattan", "Manhattan, New York", "US", 40.78306, -73.97125),
        ("brooklyn", "Brooklyn, New York", "US", 40.67818, -73.94416),
        ("times square", "Times Square, New York", "US", 40.75800, -73.98554),
        ("central park", "Central Park, New York", "US", 40.78286, -73.96536),
        ("shibuya", "Shibuya, Tokyo", "JP", 35.65948, 139.70055),
        ("shinjuku", "Shinjuku, Tokyo", "JP", 35.68961, 139.70057),
        ("ginza", "Ginza, Tokyo", "JP", 35.67174, 139.76494),
        ("montmartre", "Montmartre, Paris", "FR", 48.88670, 2.34310),
        ("la defense", "La Defense, Paris", "FR", 48.89198, 2.23803),
        ("marina bay", "Marina Bay, Singapore", "SG", 1.28340, 103.86070),
    )

    def search_cities(self, query: str, limit: int = 50) -> List[Dict[str, Any]]:
        raw = str(query or "").strip()
        if len(raw) > 128:
            return []
        q_raw = raw.lower()
        q = _strip_diacritics(raw).lower()
        out: List[Dict[str, Any]] = []
        seen = set()
        seen_nk: Dict[Tuple[str, str], int] = {}

        def push_item(item: Optional[Dict[str, Any]]) -> bool:
            if not item:
                return False
            bn = item["name"].split(",")[0].split("(")[0].strip().lower()
            dk = (item["id"], bn)
            if dk in seen_nk:
                prev = out[seen_nk[dk]]
                if prev.get("type") == "city" and item.get("type") == "place":
                    prev["lat"], prev["lon"] = item["lat"], item["lon"]
                return False
            seen_nk[dk] = len(out)
            if item.get("type") != "place":
                seen.add(item["id"])
            out.append(item)
            return len(out) >= limit

        def mat_curated(cp_row: Tuple[str, str, str, float, float]) -> Dict[str, Any]:
            anc = self.anchor_for_lat_lon(cp_row[3], cp_row[4], False)
            return {
                "id": anc["id"], "alias": anc["id"], "tileId": anc["tileId"], "tileIdx": anc["tileIdx"],
                "name": cp_row[1], "country": cp_row[2], "lat": cp_row[3], "lon": cp_row[4],
                "landmark": f"Curated Hub ({anc['id']})", "type": "place",
            }

        partial_curated = []
        if q:
            for cp_row in self._CURATED_PLACES:
                cn = cp_row[1].lower()
                if cp_row[0] == q or cn == q:
                    if push_item(mat_curated(cp_row)):
                        return out
                elif cp_row[0].startswith(q) or q in cn:
                    partial_curated.append(cp_row)

        exact_native = False
        if q_raw:
            direct_id = self.native_aliases.get(raw) or self.native_aliases.get(q_raw) or self.native_aliases.get(q)
            if direct_id:
                hit = self.get_anchor(direct_id)
                if hit and hit["id"] not in seen:
                    exact_native = True
                    if push_item(hit):
                        return out
            if (not exact_native) and len(raw) <= 64 and any(ord(ch) > 127 for ch in raw):
                for k, aid in self.native_aliases.items():
                    if (len(q_raw) >= 2 and q_raw in k) or (len(k) >= 2 and len(q_raw) >= 3 and k in q_raw):
                        hit = self.get_anchor(aid)
                        if hit and hit["id"] not in seen and push_item(hit):
                            return out

        start_metros, sub_metros, id_metros = [], [], []
        for m in self.metros:
            if m["id"] in seen:
                continue
            mn, mi = m["name"].lower(), m["id"].lower()
            if not q or mn == q or mi == q:
                if push_item(m):
                    return out
            elif mn.startswith(q) or m["country"].lower() == q:
                start_metros.append(m)
            elif q in mn:
                sub_metros.append(m)
            elif q in mi:
                id_metros.append(m)

        start_l2, sub_l2, id_l2 = [], [], []
        for i, ln in enumerate(self.l2_lines):
            if len(ln) < 11:
                continue
            alias = ln[:5]
            if alias in seen:
                continue
            lname = ln[10:].lower()
            lbase = lname.split(",")[0].strip()
            if not q or lname == q or lbase == q or alias.lower() == q:
                if push_item(self._materialize_l2(i)):
                    return out
            elif lbase.startswith(q):
                start_l2.append(i)
            elif q in lname:
                sub_l2.append(i)
            elif q in alias.lower():
                id_l2.append(i)

        seen_sp = set()
        sp_part: List[int] = []
        if self.sp_places and q and len(out) < limit:
            sp_idx = self.sp_native.get(raw)
            if sp_idx is None:
                sp_idx = self.sp_native.get(q_raw)
            if sp_idx is not None:
                seen_sp.add(sp_idx)
                if push_item(self._materialize_search_place(sp_idx)):
                    return out
            if (not exact_native) and sp_idx is None and any(ord(ch) > 127 for ch in raw) and len(raw) <= 64:
                for k, idx in self.sp_native.items():
                    if len(q_raw) >= 2 and q_raw in k and idx not in seen_sp:
                        seen_sp.add(idx)
                        if push_item(self._materialize_search_place(idx)):
                            return out
            bkt = self.sp_by_ch.get(q[0])
            if bkt:
                for idx in bkt:
                    if idx in seen_sp:
                        continue
                    nm = self.sp_places[idx][5]
                    if nm == q:
                        seen_sp.add(idx)
                        if push_item(self._materialize_search_place(idx)):
                            return out
                    elif nm.startswith(q):
                        sp_part.append(idx)

        for m in start_metros:
            if len(out) >= limit: break
            push_item(m)
        for cp_row in partial_curated:
            if len(out) >= limit: break
            push_item(mat_curated(cp_row))
        for m in sub_metros:
            if len(out) >= limit: break
            push_item(m)
        for i in start_l2:
            if len(out) >= limit: break
            push_item(self._materialize_l2(i))
        for idx in sp_part:
            if len(out) >= limit: break
            if idx not in seen_sp:
                seen_sp.add(idx)
                push_item(self._materialize_search_place(idx))
        for i in sub_l2:
            if len(out) >= limit: break
            push_item(self._materialize_l2(i))
        for m in id_metros:
            if len(out) >= limit: break
            push_item(m)
        for i in id_l2:
            if len(out) >= limit: break
            push_item(self._materialize_l2(i))
        return out

    def _encode_raw_grid_only(self, c_lat: float, c_lon: float, floor: str, spot: str = "") -> str:
        tid = encode_tile_id(tile_idx_for_lat_lon(c_lat, c_lon))
        anchor = self.get_anchor(tid)
        assert anchor is not None
        m_lat0 = m_per_deg_lat(anchor["lat"])
        d_n = (c_lat - anchor["lat"]) * m_lat0
        ns = "N" if d_n >= 0 else "S"
        abs_n = abs(d_n)
        n10 = min(999, int(math.floor(abs_n / 10.0)))
        rem_n = max(0.0, abs_n - n10 * 10.0)
        row = (2 - min(2, int(math.floor(rem_n / CELL_M)))) if d_n >= 0 else min(2, int(math.floor(rem_n / CELL_M)))
        cell_dn = (n10 * 10.0 + (2 - row + 0.5) * CELL_M) if d_n >= 0 else -(n10 * 10.0 + (row + 0.5) * CELL_M)
        lat_cell = max(-89.995, min(89.995, anchor["lat"] + cell_dn / m_lat0))
        d_e = wrap_delta_lon(c_lon - anchor["lon"]) * m_per_deg_lon(lat_cell)
        ew = "E" if d_e >= 0 else "W"
        abs_e = abs(d_e)
        e10 = min(999, int(math.floor(abs_e / 10.0)))
        rem_e = max(0.0, abs_e - e10 * 10.0)
        col = min(2, int(math.floor(rem_e / CELL_M))) if d_e >= 0 else (2 - min(2, int(math.floor(rem_e / CELL_M))))
        kp = row * 3 + col + 1
        ns_s = f"{ns}{n10:03d}"
        ew_s = f"{ew}{e10:03d}"
        chk = calc_check_char(f"{tid}{ns_s}{ew_s}{kp}")
        return f"{tid}-{ns_s}-{ew_s}-{kp}{chk}" + format_vertical_suffix(floor, spot)

    def _encode_with_anchor(
        self,
        c_lat: float,
        c_lon: float,
        anchor: Dict[str, Any],
        floor_in: str,
        force_grid: bool,
        clamp_metro: bool,
        checked_floor: bool = False,
        explicit_anchor: bool = False,
        spot_in: str = "",
    ) -> Dict[str, Any]:
        m_lat0 = m_per_deg_lat(anchor["lat"])
        d_n = (c_lat - anchor["lat"]) * m_lat0
        if clamp_metro:
            d_n = max(-9979.99, min(9979.99, d_n))
        ns = "N" if d_n >= 0 else "S"
        abs_n = abs(d_n)
        n10 = min(997 if clamp_metro else 999, int(math.floor(abs_n / 10.0)))
        rem_n = max(0.0, abs_n - n10 * 10.0)
        row = (2 - min(2, int(math.floor(rem_n / CELL_M)))) if d_n >= 0 else min(2, int(math.floor(rem_n / CELL_M)))
        cell_dn = (n10 * 10.0 + (2 - row + 0.5) * CELL_M) if d_n >= 0 else -(n10 * 10.0 + (row + 0.5) * CELL_M)
        lat_cell = max(-89.995, min(89.995, anchor["lat"] + cell_dn / m_lat0))

        m_lon_cell = m_per_deg_lon(lat_cell)
        d_e = wrap_delta_lon(c_lon - anchor["lon"]) * m_lon_cell
        if clamp_metro:
            d_e = max(-9979.99, min(9979.99, d_e))
        ew = "E" if d_e >= 0 else "W"
        abs_e = abs(d_e)
        e10 = min(997 if clamp_metro else 999, int(math.floor(abs_e / 10.0)))
        rem_e = max(0.0, abs_e - e10 * 10.0)
        col = min(2, int(math.floor(rem_e / CELL_M))) if d_e >= 0 else (2 - min(2, int(math.floor(rem_e / CELL_M))))
        kp = row * 3 + col + 1

        ns_s = f"{ns}{n10:03d}"
        ew_s = f"{ew}{e10:03d}"
        core14 = f"{anchor['id']}{ns_s}{ew_s}{kp}"
        chk = calc_check_char(core14)
        assert chk is not None
        spot = normalize_spot(spot_in)
        floor = normalize_vertical(floor_in)
        fl_chk = (calc_floor_check_char(core14, floor, spot) or "") if (floor or spot) else ""
        use_fl_chk = bool((floor or spot) and checked_floor)
        v_suf = format_vertical_suffix(floor, spot, fl_chk, use_fl_chk)
        core_code = f"{anchor['id']}-{ns_s}-{ew_s}-{kp}{chk}"
        compact = core14 + chk + v_suf
        formatted = core_code + v_suf
        url_code = formatted
        checked_floor_code = (core_code + format_vertical_suffix(floor, spot, fl_chk, True)) if (floor or spot) else formatted
        display = f"{anchor['id']} · {ns_s} · {ew_s} · {kp}·{chk}" + (f" {v_suf}" if v_suf else "")
        local = f"{ns_s}-{ew_s}-{kp}{chk}{v_suf}"

        b10_chk = calc_check_char(f"{anchor['id']}{ns_s}{ew_s}0")
        building10m = f"{anchor['id']}-{ns_s}-{ew_s}-0{b10_chk}"

        p_ns = f"{ns}{n10 // 10:02d}X"
        p_ew = f"{ew}{e10 // 10:02d}X"
        p100_chk = calc_check_char(f"{anchor['id']}{p_ns}{p_ew}0")
        privacy100m = f"{anchor['id']}-{p_ns}-{p_ew}-0{p100_chk}"

        grid_code = formatted if force_grid else self._encode_raw_grid_only(c_lat, c_lon, floor, spot)
        dec = self.decode(formatted, _skip_canonical=True)

        return {
            "code": formatted,
            "coreCode": core_code,
            "tail": v_suf,
            "urlCode": url_code,
            "checkedFloorCode": checked_floor_code,
            "compact": compact,
            "display": display,
            "gridCode": grid_code,
            "local": local,
            "building10m": building10m,
            "privacy100m": privacy100m,
            "floor": floor,
            "spot": spot,
            "floorInfo": parse_vertical_info(floor),
            "floorCheck": fl_chk,
            "floorChecked": use_fl_chk,
            "floorUncheckedWarning": bool((floor or spot) and not use_fl_chk),
            "isCanonical": (not force_grid) and (not explicit_anchor),
            "anchor": anchor,
            "parts": {"anchorId": anchor["id"], "ns": ns, "n10": n10, "ew": ew, "e10": e10, "keypad": kp, "check": chk},
            "offsets": {"dN": d_n, "dE": d_e, "dist": math.hypot(d_n, d_e)},
            "center": {"lat": dec["lat"], "lon": dec["lon"]},
            "spoken": spoken_form(anchor["id"], ns_s, ew_s, kp, chk, floor),
            "natoSpoken": to_nato(formatted),
            "shareUrl": build_share_url(url_code),
            "fullShareUrl": build_share_url(url_code, full_domain=True),
            "googleMapsUrl": f"https://www.google.com/maps/search/?api=1&query={dec['lat']:.6f},{dec['lon']:.6f}",
            "appleMapsUrl": f"https://maps.apple.com/?q={dec['lat']:.6f},{dec['lon']:.6f}&ll={dec['lat']:.6f},{dec['lon']:.6f}",
        }

    def encode(
        self,
        lat: float,
        lon: float,
        floor: str = "",
        force_grid: bool = False,
        anchor_id: Optional[str] = None,
        checked_floor: bool = False,
        spot: str = "",
    ) -> Dict[str, Any]:
        if lat is None or lon is None or isinstance(lat, bool) or isinstance(lon, bool):
            raise ValueError("Invalid coordinates: latitude and longitude must be finite numbers.")
        raw_lat, raw_lon = float(lat), float(lon)
        if not (math.isfinite(raw_lat) and math.isfinite(raw_lon)):
            raise ValueError("Invalid coordinates: latitude and longitude must be finite numbers.")
        if raw_lat < -90.0 or raw_lat > 90.0:
            raise ValueError("Invalid latitude: must be within [-90, 90].")
        if floor is not None and str(floor).strip() != "":
            nf = normalize_vertical(floor)
            if not nf or not is_valid_vertical(nf):
                raise ValueError("Invalid 3D floor format (expected e.g. U0, U3, D2.5, U38M, D18M, 2580M).")
        if spot is not None and str(spot).strip() != "":
            if not normalize_spot(spot):
                raise ValueError("Invalid painted spot sign (expected 1-12 chars A-Z, 0-9, hyphen).")
        c_lat = max(-89.995, min(89.995, raw_lat))
        c_lon = wrap_delta_lon(raw_lon)
        anchor = self.get_anchor(anchor_id) if anchor_id else self.anchor_for_lat_lon(c_lat, c_lon, force_grid)
        if not anchor:
            raise ValueError(f"Unknown anchor: {anchor_id}")

        res = self._encode_with_anchor(
            c_lat, c_lon, anchor, floor, force_grid, (not anchor_id) and anchor["type"] == "metro", checked_floor, bool(anchor_id), spot
        )
        if anchor_id:
            return res

        # Universal Fixed-Point Boundary Guard (matches indoorstep.js bit-for-bit!)
        re_anchor = self.anchor_for_lat_lon(res["center"]["lat"], res["center"]["lon"], force_grid)
        if re_anchor["id"] == anchor["id"]:
            return res

        candidates: List[Dict[str, Any]] = []
        cand_a = self._encode_with_anchor(c_lat, c_lon, re_anchor, floor, force_grid, re_anchor["type"] == "metro", checked_floor, False, spot)
        if self.anchor_for_lat_lon(cand_a["center"]["lat"], cand_a["center"]["lon"], force_grid)["id"] == re_anchor["id"]:
            candidates.append(cand_a)
        else:
            s_n = 1.0 if re_anchor["lat"] >= c_lat else -1.0
            s_e = 1.0 if wrap_delta_lon(re_anchor["lon"] - c_lon) >= 0.0 else -1.0
            for dn, de in [(s_n * 2.0, 0.0), (0.0, s_e * 2.0), (s_n * 2.0, s_e * 2.0), (s_n * CELL_M, 0.0), (0.0, s_e * CELL_M), (s_n * CELL_M, s_e * CELL_M)]:
                n_lat = max(-89.995, min(89.995, c_lat + dn / m_per_deg_lat(c_lat)))
                n_lon = wrap_delta_lon(c_lon + de / m_per_deg_lon(n_lat))
                ca = self._encode_with_anchor(n_lat, n_lon, re_anchor, floor, force_grid, re_anchor["type"] == "metro", checked_floor, False, spot)
                if self.anchor_for_lat_lon(ca["center"]["lat"], ca["center"]["lon"], force_grid)["id"] == re_anchor["id"]:
                    candidates.append(ca)
                    break

        b_n = (1.0 if c_lat >= re_anchor["lat"] else -1.0) if re_anchor["type"] == "metro" else (1.0 if anchor["lat"] >= c_lat else -1.0)
        b_e = (
            (1.0 if wrap_delta_lon(c_lon - re_anchor["lon"]) >= 0.0 else -1.0)
            if re_anchor["type"] == "metro"
            else (1.0 if wrap_delta_lon(anchor["lon"] - c_lon) >= 0.0 else -1.0)
        )
        for dn, de in [(b_n * CELL_M, 0.0), (0.0, b_e * CELL_M), (b_n * CELL_M, b_e * CELL_M), (b_n * 2.0, 0.0), (0.0, b_e * 2.0)]:
            n_lat = max(-89.995, min(89.995, c_lat + dn / m_per_deg_lat(c_lat)))
            n_lon = wrap_delta_lon(c_lon + de / m_per_deg_lon(n_lat))
            cb = self._encode_with_anchor(n_lat, n_lon, anchor, floor, force_grid, anchor["type"] == "metro", checked_floor, False, spot)
            if self.anchor_for_lat_lon(cb["center"]["lat"], cb["center"]["lon"], force_grid)["id"] == anchor["id"]:
                candidates.append(cb)

        if candidates:
            return min(candidates, key=lambda c: vincenty_meters(c_lat, c_lon, c["center"]["lat"], c["center"]["lon"]))
        return res

    @staticmethod
    def parse_parts(inp: str) -> Optional[Dict[str, Any]]:
        if len(str(inp or "")) > 2048:
            return None
        norm_in = normalize_multiline_input(inp)
        from_url = extract_indoorstep_from_url(norm_in)
        s = re.sub(r"[?#].*$", "", str(from_url or norm_in or "").strip()).strip().upper()
        if not s:
            return None
        tail = _split_vertical_tail(s)
        if not tail["validTail"]:
            return None
        s = tail["main"]
        floor, spot, floor_chk = tail["floor"], tail["spot"], tail["floorCheck"]
        swapped_fs = bool(tail.get("swappedFloorSpot"))
        healed_sp = bool(tail.get("healedSpot"))

        def attach(d: Dict[str, Any]) -> Dict[str, Any]:
            if swapped_fs:
                d["swappedFloorSpot"] = True
            if healed_sp:
                d["healedSpot"] = True
            return d

        clean = re.sub(r"[^0-9A-Z]", "", s)
        m = re.match(r"^([0-9A-Z]{5})([NS])([0-9OIL]{2})X([EW])([0-9OIL]{2})X([0O])([0-9A-Z])$", clean)
        if m:
            return attach({
                "precision": "100m", "isLocal": False, "anchorId": m.group(1),
                "ns": m.group(2), "n10": int(_normalize_digits(m.group(3))) * 10,
                "ew": m.group(4), "e10": int(_normalize_digits(m.group(5))) * 10,
                "keypad": 0, "check": _normalize_check_char(m.group(7)),
                "floor": floor, "spot": spot, "floorCheck": floor_chk, "fromUrl": bool(from_url),
            })
        m = re.match(r"^([0-9A-Z]{5})[\s\-·–—_]+([NS])([0-9OIL]{1,3})[\s\-·–—_]+([EW])([0-9OIL]{1,3})[\s\-·–—_]+([0-9OIL])[\s\-·–—_]*([0-9A-Z])$", s)
        if m:
            kp = int(_normalize_digits(m.group(6)))
            return attach({
                "precision": "10m" if kp == 0 else "3m", "isLocal": False, "anchorId": m.group(1),
                "ns": m.group(2), "n10": int(_normalize_digits(m.group(3))),
                "ew": m.group(4), "e10": int(_normalize_digits(m.group(5))),
                "keypad": kp, "check": _normalize_check_char(m.group(7)),
                "floor": floor, "spot": spot, "floorCheck": floor_chk, "fromUrl": bool(from_url),
            })
        m = re.match(r"^([NS])([0-9OIL]{1,3})[\s\-·–—_]+([EW])([0-9OIL]{1,3})[\s\-·–—_]+([0-9OIL])[\s\-·–—_]*([0-9A-Z])$", s)
        if m:
            kp = int(_normalize_digits(m.group(5)))
            return attach({
                "precision": "10m" if kp == 0 else "3m", "isLocal": True, "anchorId": None,
                "ns": m.group(1), "n10": int(_normalize_digits(m.group(2))),
                "ew": m.group(3), "e10": int(_normalize_digits(m.group(4))),
                "keypad": kp, "check": _normalize_check_char(m.group(6)),
                "floor": floor, "spot": spot, "floorCheck": floor_chk, "fromUrl": bool(from_url),
            })
        if len(clean) == 15:
            m = re.match(r"^([0-9A-Z]{5})([NS])([0-9OIL]{3})([EW])([0-9OIL]{3})([0-9OIL])([0-9A-Z])$", clean)
            if m:
                kp = int(_normalize_digits(m.group(6)))
                return attach({
                    "precision": "10m" if kp == 0 else "3m", "isLocal": False, "anchorId": m.group(1),
                    "ns": m.group(2), "n10": int(_normalize_digits(m.group(3))),
                    "ew": m.group(4), "e10": int(_normalize_digits(m.group(5))),
                    "keypad": kp, "check": _normalize_check_char(m.group(7)),
                    "floor": floor, "spot": spot, "floorCheck": floor_chk, "fromUrl": bool(from_url),
                })
        if len(clean) == 10:
            m = re.match(r"^([NS])([0-9OIL]{3})([EW])([0-9OIL]{3})([0-9OIL])([0-9A-Z])$", clean)
            if m:
                kp = int(_normalize_digits(m.group(5)))
                return attach({
                    "precision": "10m" if kp == 0 else "3m", "isLocal": True, "anchorId": None,
                    "ns": m.group(1), "n10": int(_normalize_digits(m.group(2))),
                    "ew": m.group(3), "e10": int(_normalize_digits(m.group(4))),
                    "keypad": kp, "check": _normalize_check_char(m.group(6)),
                    "floor": floor, "spot": spot, "floorCheck": floor_chk, "fromUrl": bool(from_url),
                })
        return None

    @staticmethod
    def _build_core14(anchor_id: str, p: Dict[str, Any]) -> str:
        if p["precision"] == "100m":
            return f"{anchor_id}{p['ns']}{p['n10'] // 10:02d}X{p['ew']}{p['e10'] // 10:02d}X0"
        return f"{anchor_id}{p['ns']}{p['n10']:03d}{p['ew']}{p['e10']:03d}{p['keypad']}"

    def _resolve_confusable_anchor(self, req_id: str, p: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if not req_id or len(req_id) != 5 or p.get("isLocal") or not p.get("check"):
            return None
        seen = {req_id}
        matches: List[Dict[str, Any]] = []

        def test_cand(cand: str) -> None:
            if not cand or cand in seen:
                return
            seen.add(cand)
            a = self.get_anchor(cand)
            if a and calc_check_char(self._build_core14(a["id"], p)) == p["check"]:
                matches.append(a)

        as_grid = req_id.replace("O", "0").replace("I", "1").replace("L", "1")
        if as_grid != req_id and re.match(r"^[01][0-9A-HJKMNP-TV-Z]{4}$", as_grid):
            test_cand(as_grid)

        if any(c in "01" for c in req_id) and not any(c in "23456789" for c in req_id):
            cands = [""]
            for ch in req_id:
                if ch == "0":
                    cands = [x + "O" for x in cands]
                elif ch == "1":
                    cands = [x + alt for x in cands for alt in ("I", "L")]
                    if len(cands) > 32:
                        break
                else:
                    cands = [x + ch for x in cands]
            for cand in cands:
                if len(cand) == 5:
                    test_cand(cand)

        return matches[0] if len(matches) == 1 else None

    def validate(
        self,
        inp: str,
        reference_anchor_id: Optional[str] = None,
        ref_lat: Optional[float] = None,
        ref_lon: Optional[float] = None,
        _no_suggest: bool = False,
    ) -> Dict[str, Any]:
        vf = detect_format_version(inp)
        if vf and vf["version"] > FORMAT_VERSION:
            return {
                "valid": False,
                "unsupportedVersion": vf["version"],
                "reason": f"This link uses IndoorStep Format v{vf['version']}. Please update your app to open it.",
                "corrections": [],
            }
        p = self.parse_parts(inp)
        if not p:
            norm_in = normalize_multiline_input(inp)
            from_u = extract_indoorstep_from_url(norm_in)
            raw_up = re.sub(r"[?#].*$", "", str(from_u or norm_in or "").strip()).strip().upper()
            tail_chk = _split_vertical_tail(raw_up) if raw_up else None
            if tail_chk and tail_chk.get("invalidSpot"):
                base_str = tail_chk["main"] + (f"-{tail_chk['floor']}" if tail_chk["floor"] else "")
                v_base = self.validate(base_str, reference_anchor_id, ref_lat, ref_lon, _no_suggest=True)
                if v_base["valid"]:
                    raw_sp = tail_chk.get("rawSpot", "")
                    too_long = len(raw_sp) > 12
                    has_bad = bool(re.search(r"[^A-Z0-9\s_\-]", raw_sp))
                    reason = (
                        f"Sign label ':{raw_sp}' exceeds 12 chars ({len(raw_sp)} chars). Max 12 chars (A-Z, 0-9, -) — use ?n= for longer notes."
                        if too_long
                        else (
                            f"Sign label ':{raw_sp}' has unsupported characters. Use 1-12 chars (A-Z, 0-9, -) or move longer text into ?n=."
                            if has_bad
                            else "Empty or invalid ':' sign label (expected 1-12 chars A-Z, 0-9, -)."
                        )
                    )
                    spot_fixes: List[Dict[str, Any]] = []
                    if not _no_suggest:
                        dec_b = self.decode(base_str, reference_anchor_id, _skip_canonical=True)
                        anc_meta = {k: dec_b["anchor"][k] for k in ("id", "name", "country", "type")}
                        cleaned_sp = re.sub(r"-{2,}", "-", re.sub(r"[^A-Z0-9\-]+", "-", re.sub(r"[\s_]+", "-", raw_sp))).strip("-")
                        short_sp = cleaned_sp[:12].strip("-")
                        if short_sp and normalize_spot(short_sp):
                            spot_fixes.append({
                                "code": f"{dec_b['code']}:{short_sp}",
                                "kind": "spot-format", "pos": 15,
                                "explanation": f"Shorten sign to 12 chars (:{short_sp})",
                                "lat": dec_b["lat"], "lon": dec_b["lon"], "distanceM": None, "anchor": anc_meta,
                            })
                        note_s = sanitize_note(raw_sp)
                        if note_s:
                            spot_fixes.append({
                                "code": f"{dec_b['code']}?n={urllib.parse.quote(note_s, safe='').replace('%20', '+')}",
                                "kind": "spot-to-note", "pos": 15,
                                "explanation": f"Move '{note_s}' into plaque note (?n=)",
                                "lat": dec_b["lat"], "lon": dec_b["lon"], "distanceM": None, "anchor": anc_meta,
                            })
                    return {"valid": False, "invalidSpot": True, "reason": reason, "corrections": spot_fixes}
            corrs = [] if _no_suggest else self.suggest_corrections(inp, ref_lat, ref_lon, 12, reference_anchor_id)
            return {"valid": False, "reason": "Invalid format. Expected fixed 15-char AAAAA-NDDD-EDDD-P·C.", "corrections": corrs}
        req_id = reference_anchor_id.upper() if (p["isLocal"] and reference_anchor_id) else p["anchorId"]
        if not req_id:
            return {"valid": False, "reason": "10-character local code needs a reference city anchor.", "corrections": []}
        anchor = self.get_anchor(req_id)
        confusable_healed = False
        if not anchor:
            healed = self._resolve_confusable_anchor(req_id, p)
            if healed:
                anchor = healed
                confusable_healed = True
            else:
                corrs = [] if (p["isLocal"] or _no_suggest) else self.suggest_corrections(inp, ref_lat, ref_lon, 12, reference_anchor_id)
                return {"valid": False, "reason": f"Unknown anchor '{req_id}'.", "corrections": corrs}
        core14 = self._build_core14(anchor["id"], p)
        expected = calc_check_char(core14)
        if p["check"] != expected and not confusable_healed:
            healed = self._resolve_confusable_anchor(req_id, p)
            if healed:
                anchor = healed
                core14 = self._build_core14(anchor["id"], p)
                expected = calc_check_char(core14)
                confusable_healed = True
        if p["check"] != expected:
            corrs = [] if _no_suggest else self.suggest_corrections(inp, ref_lat, ref_lon, 12, anchor["id"])
            return {
                "valid": False,
                "reason": f"GF(32) Checksum mismatch! Given '{p['check']}', expected '{expected}'.",
                "expectedCheck": expected, "givenCheck": p["check"], "corrections": corrs,
            }
        if (p["floor"] or p.get("spot")) and p.get("floorCheck"):
            exp_fl = calc_floor_check_char(core14, p["floor"], p.get("spot", ""))
            if p["floorCheck"] != exp_fl:
                corrs = [] if _no_suggest else self.suggest_corrections(inp, ref_lat, ref_lon, 12, anchor["id"])
                tail_s = format_vertical_suffix(p["floor"], p.get("spot", ""))
                return {
                    "valid": False,
                    "reason": f"3D Floor GF(32) Checksum mismatch! Given '{tail_s}::{p['floorCheck']}', expected '{tail_s}::{exp_fl}'.",
                    "expectedFloorCheck": exp_fl, "givenFloorCheck": p["floorCheck"], "corrections": corrs,
                }
        possible_dropped_colon = False
        checked_hint = ""
        if p["floor"] and p.get("spot") and not p.get("floorCheck") and len(p["spot"]) == 1:
            cand_chk = calc_floor_check_char(core14, p["floor"], "")
            if cand_chk and _normalize_check_char(p["spot"]) == cand_chk:
                possible_dropped_colon = True
                core_fmt = f"{core14[:5]}-{core14[5:9]}-{core14[9:13]}-{core14[13]}{expected}"
                checked_hint = f"{core_fmt}-{p['floor']}::{cand_chk}"
        return {
            "valid": True, "anchor": anchor, "parts": p, "core14": core14,
            "expectedCheck": expected, "precision": p["precision"], "canonicalAnchorId": anchor["id"],
            "floorChecked": bool((p["floor"] or p.get("spot")) and p.get("floorCheck")),
            "confusableHealed": confusable_healed,
            "swappedFloorSpot": bool(p.get("swappedFloorSpot")),
            "healedSpot": bool(p.get("healedSpot")),
            "possibleDroppedCheckColon": possible_dropped_colon,
            "checkedHint": checked_hint,
        }

    def decode(self, inp: str, reference_anchor_id: Optional[str] = None, _skip_canonical: bool = False) -> Dict[str, Any]:
        v = self.validate(inp, reference_anchor_id, _no_suggest=True)
        if not v["valid"]:
            raise ValueError(v["reason"])
        p = v["parts"]
        anchor = v["anchor"]

        if p["precision"] == "100m":
            block_min_n = p["n10"] * 10.0 if p["ns"] == "N" else -(p["n10"] + 10) * 10.0
            block_max_n = block_min_n + 100.0
            block_min_e = p["e10"] * 10.0 if p["ew"] == "E" else -(p["e10"] + 10) * 10.0
            block_max_e = block_min_e + 100.0
            cell_min_n, cell_max_n, cell_min_e, cell_max_e = block_min_n, block_max_n, block_min_e, block_max_e
        elif p["precision"] == "10m":
            block_min_n = p["n10"] * 10.0 if p["ns"] == "N" else -(p["n10"] + 1) * 10.0
            block_max_n = block_min_n + 10.0
            block_min_e = p["e10"] * 10.0 if p["ew"] == "E" else -(p["e10"] + 1) * 10.0
            block_max_e = block_min_e + 10.0
            cell_min_n, cell_max_n, cell_min_e, cell_max_e = block_min_n, block_max_n, block_min_e, block_max_e
        else:
            row = (p["keypad"] - 1) // 3
            col = (p["keypad"] - 1) % 3
            if p["ns"] == "N":
                block_min_n = p["n10"] * 10.0
                block_max_n = block_min_n + 10.0
                cell_min_n = block_min_n + (2 - row) * CELL_M
                cell_max_n = cell_min_n + CELL_M
            else:
                block_max_n = -p["n10"] * 10.0
                block_min_n = block_max_n - 10.0
                cell_max_n = block_max_n - row * CELL_M
                cell_min_n = cell_max_n - CELL_M
            if p["ew"] == "E":
                block_min_e = p["e10"] * 10.0
                block_max_e = block_min_e + 10.0
                cell_min_e = block_min_e + col * CELL_M
                cell_max_e = cell_min_e + CELL_M
            else:
                block_max_e = -p["e10"] * 10.0
                block_min_e = block_max_e - 10.0
                cell_max_e = block_max_e - (2 - col) * CELL_M
                cell_min_e = cell_max_e - CELL_M

        m_lat0 = m_per_deg_lat(anchor["lat"])
        to_lat = lambda dn: max(-89.995, min(89.995, anchor["lat"] + dn / m_lat0))
        center_dn = (cell_min_n + cell_max_n) / 2.0
        lat_cell = to_lat(center_dn)

        m_lon_cell = m_per_deg_lon(lat_cell)
        to_lon = lambda de: wrap_delta_lon(anchor["lon"] + de / m_lon_cell)
        center_de = (cell_min_e + cell_max_e) / 2.0
        lon_cell = to_lon(center_de)

        core14 = self._build_core14(anchor["id"], p)
        chk = calc_check_char(core14)
        spot = p.get("spot", "")
        fl_checked = bool((p["floor"] or spot) and p.get("floorCheck"))
        v_suf = format_vertical_suffix(p["floor"], spot, p.get("floorCheck", ""), fl_checked)
        core_code = f"{core14[:5]}-{core14[5:9]}-{core14[9:13]}-{core14[13]}{chk}"
        formatted = core_code + v_suf
        url_code = formatted

        is_canon = True
        canon_code = formatted
        if not _skip_canonical and p["precision"] == "3m":
            if self.anchor_for_lat_lon(lat_cell, lon_cell, False)["id"] != anchor["id"]:
                is_canon = False
                canon_code = self.encode(lat_cell, lon_cell, floor=p["floor"], spot=spot, checked_floor=fl_checked)["code"]

        return {
            "code": formatted,
            "coreCode": core_code,
            "tail": v_suf,
            "urlCode": url_code,
            "canonicalCode": canon_code,
            "isCanonical": is_canon,
            "precision": p["precision"],
            "lat": lat_cell,
            "lon": lon_cell,
            "floor": p["floor"],
            "spot": spot,
            "floorInfo": parse_vertical_info(p["floor"]),
            "floorCheck": p.get("floorCheck", ""),
            "floorChecked": fl_checked,
            "floorUncheckedWarning": bool((p["floor"] or spot) and not fl_checked),
            "anchor": anchor,
            "parts": {
                "anchorId": anchor["id"], "ns": p["ns"], "n10": p["n10"],
                "ew": p["ew"], "e10": p["e10"], "keypad": p["keypad"], "check": chk,
            },
            "offsets": {"dN": center_dn, "dE": center_de, "dist": math.hypot(center_dn, center_de)},
        }

    def canonicalize(self, inp: str, reference_anchor_id: Optional[str] = None) -> Dict[str, Any]:
        dec = self.decode(inp, reference_anchor_id)
        return {
            "input": str(inp or "").strip(),
            "code": dec["code"],
            "canonicalCode": dec["canonicalCode"],
            "isCanonical": dec["isCanonical"],
            "lat": dec["lat"],
            "lon": dec["lon"],
            "anchor": dec["anchor"],
        }

    def suggest_corrections(
        self,
        broken_code: str,
        ref_lat: Optional[float] = None,
        ref_lon: Optional[float] = None,
        limit: int = 12,
        ref_anchor_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        if len(str(broken_code or "")) > 2048:
            return []
        from_url = extract_indoorstep_from_url(broken_code)
        raw = str(from_url or broken_code or "").strip().upper()
        if not raw:
            return []
        tail = _split_vertical_tail(raw)
        floor, spot, floor_chk = tail["floor"], tail["spot"], tail["floorCheck"]
        if tail["validTail"] and (tail["floor"] or tail["spot"]):
            raw = tail["main"]

        seen = set()
        cands: List[Dict[str, Any]] = []

        def try_add(
            cand15: str,
            kind: str,
            pos: int,
            explanation: str,
            orig_ch: str,
            new_ch: str,
            orig_anchor_valid: bool,
            override_floor: Optional[str] = None,
            override_spot: Optional[str] = None,
        ) -> None:
            v = self.validate(cand15, _no_suggest=True)
            if not v["valid"]:
                return
            use_fl = floor if override_floor is None else override_floor
            use_sp = spot if override_spot is None else override_spot
            eff_chk = (calc_floor_check_char(cand15[:14], use_fl, use_sp) or "") if floor_chk else ""
            eff_suf = format_vertical_suffix(use_fl, use_sp, eff_chk, bool(floor_chk))
            dec = self.decode(cand15 + eff_suf, _skip_canonical=True)
            if dec["code"] in seen:
                return
            seen.add(dec["code"])
            dist = (
                vincenty_meters(ref_lat, ref_lon, dec["lat"], dec["lon"])
                if (ref_lat is not None and ref_lon is not None)
                else None
            )
            anchor_rank = 0 if dec["anchor"]["type"] == "metro" else (1 if dec["anchor"]["type"] == "city" else 2)
            is_ocr = bool(orig_ch and new_ch and (orig_ch + new_ch) in OCR_PAIRS)
            kind_rank = 2
            if kind in ("adjacent-swap", "extra-char", "missing-char", "floor-typo", "spot-typo"):
                kind_rank = 0
            elif kind == "anchor-typo" and (not orig_anchor_valid or is_ocr):
                kind_rank = 0
            elif kind == "digit-typo":
                kind_rank = 1
            elif kind in ("check-char", "floor-check"):
                kind_rank = 3
            same_class = bool(
                orig_ch and new_ch and ((orig_ch.isdigit() and new_ch.isdigit()) or (orig_ch.isalpha() and new_ch.isalpha()))
            )
            cross_pen = 5 if (kind == "spot-typo" and orig_ch and new_ch and not same_class and not is_ocr) else 0
            num_delta = (
                abs(ord(orig_ch) - ord(new_ch))
                if (kind in ("digit-typo", "floor-typo", "spot-typo") and same_class)
                else (0 if is_ocr else 9)
            )
            base_score = kind_rank * 100 + anchor_rank * 10 + cross_pen + min(9, num_delta) - (6 if is_ocr else 0)
            gps_score = (kind_rank * 100 + anchor_rank * 10 + cross_pen + int(dist // 25.0) - (6 if is_ocr else 0)) if dist is not None else base_score
            cands.append({
                "code": dec["code"], "kind": kind, "pos": pos, "explanation": explanation,
                "lat": dec["lat"], "lon": dec["lon"], "distanceM": dist,
                "anchor": {k: dec["anchor"][k] for k in ("id", "name", "country", "type")},
                "_score": base_score,
                "_gpsScore": gps_score,
            })

        def solve_floor(s15: str, fl: str, fl_chk: str, sp: str = "") -> None:
            core14 = s15[:14]
            if fl:
                m_fl = re.match(r"^([UD]?)(\d{1,4})(\.5)?(M)?$", fl)
                if m_fl:
                    pfx, num_s, half, unit = m_fl.group(1) or "", m_fl.group(2), m_fl.group(3) or "", m_fl.group(4) or ""
                    if pfx:
                        flip = ("D" if pfx == "U" else "U") + num_s + half + unit
                        if calc_floor_check_char(core14, flip, sp) == fl_chk:
                            try_add(s15, "floor-typo", 15, f"Floor direction '-{fl}' → '-{flip}'", pfx, flip[0], True, flip, sp)
                    for idx in range(len(num_s)):
                        for d in "0123456789":
                            if d == num_s[idx]:
                                continue
                            cand_fl = normalize_vertical(pfx + num_s[:idx] + d + num_s[idx + 1 :] + half + unit)
                            if cand_fl and calc_floor_check_char(core14, cand_fl, sp) == fl_chk:
                                try_add(s15, "floor-typo", 15, f"Floor typo '-{fl}' → '-{cand_fl}'", num_s[idx], d, True, cand_fl, sp)
            if sp:
                # Adjacent swaps inside :SPOT
                for si in range(len(sp) - 1):
                    if sp[si] == sp[si + 1]:
                        continue
                    sw_sp = normalize_spot(sp[:si] + sp[si + 1] + sp[si] + sp[si + 2 :])
                    if sw_sp and calc_floor_check_char(core14, fl, sw_sp) == fl_chk:
                        try_add(s15, "spot-typo", 16 + si, f"Sign swap ':{sp}' → ':{sw_sp}'", sp[si], sp[si + 1], True, fl, sw_sp)
                # Single-char substitutions inside :SPOT
                for si in range(len(sp)):
                    for ch_c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-":
                        if ch_c == sp[si]:
                            continue
                        cand_sp = normalize_spot(sp[:si] + ch_c + sp[si + 1 :])
                        if cand_sp and cand_sp != sp and calc_floor_check_char(core14, fl, cand_sp) == fl_chk:
                            try_add(s15, "spot-typo", 16 + si, f"Sign typo ':{sp}' → ':{cand_sp}'", sp[si], ch_c, True, fl, cand_sp)
            exp_fl = calc_floor_check_char(core14, fl, sp)
            if exp_fl and exp_fl != fl_chk:
                try_add(s15, "floor-check", 16, f"3D check '{fl_chk}' → '{exp_fl}'", fl_chk, exp_fl, True, fl, sp)

        def solve15(s15: str) -> None:
            core14, given_chk = s15[:14], s15[14]
            given_val = B32.find(given_chk)
            if given_val < 0:
                return
            orig_anchor_valid = self.get_anchor(core14[:5]) is not None
            for i in range(14):
                if s15[i] == s15[i + 1]:
                    continue
                sw = s15[:i] + s15[i + 1] + s15[i] + s15[i + 2 :]
                try_add(sw, "adjacent-swap", i, f"Swapped '{s15[i]}{s15[i+1]}' → '{s15[i+1]}{s15[i]}'", s15[i], s15[i + 1], orig_anchor_valid)

            modes = [False, True] if core14[0] in ("0", "1") else [True, False]
            for m_idx, is_city_mode in enumerate(modes):
                for i in range(14):
                    if m_idx == 1 and i != 0:
                        continue
                    other_acc = 0
                    ok = True
                    for j in range(14):
                        if j == i:
                            continue
                        v = CITY_SAFE.find(core14[j]) if (j < 5 and is_city_mode) else B32.find(core14[j])
                        if v < 0:
                            ok = False
                            break
                        other_acc ^= gf32_mul(v, GF32_WEIGHTS[j])
                    if not ok:
                        continue
                    needed_val = gf32_mul(given_val ^ other_acc, GF32_INV[GF32_WEIGHTS[i]])
                    ch_new = CITY_SAFE[needed_val] if (i < 5 and is_city_mode) else B32[needed_val]
                    if ch_new == core14[i]:
                        continue
                    cand_core = core14[:i] + ch_new + core14[i + 1 :]
                    kind = "anchor-typo" if i < 5 else ("hemisphere-typo" if i in (5, 9) else "digit-typo")
                    try_add(cand_core + given_chk, kind, i, f"Pos {i + 1}: '{core14[i]}' → '{ch_new}'", core14[i], ch_new, orig_anchor_valid)

            exp_chk = calc_check_char(core14)
            if exp_chk and exp_chk != given_chk:
                try_add(core14 + exp_chk, "check-char", 14, f"Check char '{given_chk}' → '{exp_chk}'", given_chk, exp_chk, orig_anchor_valid)

        p = self.parse_parts(raw)
        if p and p["isLocal"] and ref_anchor_id:
            ref_a = self.get_anchor(ref_anchor_id)
            if ref_a and p["check"]:
                full15 = self._build_core14(ref_a["id"], p) + p["check"]
                if self.validate(full15, _no_suggest=True)["valid"]:
                    if (floor or spot) and floor_chk:
                        solve_floor(full15, floor, floor_chk, spot)
                else:
                    solve15(full15)
        elif p and not p["isLocal"] and p["anchorId"] and p["check"]:
            s15 = self._build_core14(p["anchorId"], p) + p["check"]
            if self.validate(s15, _no_suggest=True)["valid"]:
                if (floor or spot) and floor_chk:
                    solve_floor(s15, floor, floor_chk, spot)
            else:
                solve15(s15)
        else:
            cleaned = re.sub(r"[^0-9A-Z]", "", raw)
            if len(cleaned) == 15:
                s15 = cleaned[:14] + _normalize_check_char(cleaned[14])
                if not self.validate(s15, _no_suggest=True)["valid"]:
                    solve15(s15)
            elif len(cleaned) == 16:
                for i in range(16):
                    cut = cleaned[:i] + cleaned[i + 1 :]
                    cand15 = cut[:14] + _normalize_check_char(cut[14])
                    try_add(cand15, "extra-char", i, f"Removed extra '{cleaned[i]}' at pos {i + 1}", cleaned[i], "", True)
            elif len(cleaned) == 14:
                given_chk = _normalize_check_char(cleaned[13])
                given_val = B32.find(given_chk)
                if given_val >= 0:
                    body13 = cleaned[:13]
                    is_city_mode = body13[0] not in ("0", "1")
                    for gap in range(14):
                        temp14 = body13[:gap] + "?" + body13[gap:]
                        other_acc = 0
                        ok = True
                        for j in range(14):
                            if j == gap:
                                continue
                            v = CITY_SAFE.find(temp14[j]) if (j < 5 and is_city_mode) else B32.find(temp14[j])
                            if v < 0:
                                ok = False
                                break
                            other_acc ^= gf32_mul(v, GF32_WEIGHTS[j])
                        if not ok:
                            continue
                        needed_val = gf32_mul(given_val ^ other_acc, GF32_INV[GF32_WEIGHTS[gap]])
                        ch_ins = CITY_SAFE[needed_val] if (gap < 5 and is_city_mode) else B32[needed_val]
                        cand15 = body13[:gap] + ch_ins + body13[gap:] + given_chk
                        try_add(cand15, "missing-char", gap, f"Inserted missing '{ch_ins}' at pos {gap + 1}", "", ch_ins, True)

        cands.sort(key=lambda c: (c["_gpsScore"], c["_score"], c["distanceM"] if c["distanceM"] is not None else 0.0, c["pos"]))
        out = []
        for c in cands[:limit]:
            c = dict(c)
            c.pop("_score", None)
            c.pop("_gpsScore", None)
            out.append(c)
        return out

    def distance_between(self, code_a: str, code_b: str) -> Dict[str, Any]:
        a, b = self.decode(code_a), self.decode(code_b)
        meters = vincenty_meters(a["lat"], a["lon"], b["lat"], b["lon"])
        brg = bearing_deg(a["lat"], a["lon"], b["lat"], b["lon"])
        dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
        same = a["anchor"]["id"] == b["anchor"]["id"] or (
            a["anchor"]["tileIdx"] >= 0 and a["anchor"]["tileIdx"] == b["anchor"]["tileIdx"]
        )
        return {
            "meters": meters, "bearing": brg, "compassDirection": dirs[int(round(brg / 45.0)) % 8],
            "sameAnchor": same,
            "deltaN": (b["offsets"]["dN"] - a["offsets"]["dN"]) if same else None,
            "deltaE": (b["offsets"]["dE"] - a["offsets"]["dE"]) if same else None,
            "from": a, "to": b,
        }

    def navigate_3d(self, from_code: Any, to_code: Any, units: str = "metric", ref_anchor_id: Optional[str] = None) -> Dict[str, Any]:
        a = self.decode(from_code, ref_anchor_id) if isinstance(from_code, str) else from_code
        b = self.decode(to_code, ref_anchor_id or a["anchor"]["id"]) if isinstance(to_code, str) else to_code
        meters = vincenty_meters(a["lat"], a["lon"], b["lat"], b["lon"])
        brg = bearing_deg(a["lat"], a["lon"], b["lat"], b["lon"])
        dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
        dir_names = ["North", "North-East", "East", "South-East", "South", "South-West", "West", "North-West"]
        d_idx = int(round(brg / 45.0)) % 8
        mid_lat = (a["lat"] + b["lat"]) / 2.0
        d_n = (b["lat"] - a["lat"]) * m_per_deg_lat(mid_lat)
        d_e = wrap_delta_lon(b["lon"] - a["lon"]) * m_per_deg_lon(mid_lat)
        steps = max(0, int(round(meters / 0.72)))

        has_from_fl = bool(a.get("floor"))
        has_to_fl = bool(b.get("floor"))
        if not has_from_fl and not has_to_fl:
            v_action, v_delta, v_unit = "same", 0.0, "2d"
            v_head = "2D (GROUND / OUTDOOR)"
            v_det = "No floor specified — horizontal navigation only"
        elif has_from_fl and not has_to_fl:
            f_from_only = parse_vertical_info(a["floor"])
            from_lbl = f"{f_from_only['raw']} ({f_from_only['label']})" if f_from_only else a["floor"]
            if f_from_only and f_from_only["kind"] == "floor" and f_from_only["signedValue"] == 0:
                v_action, v_delta, v_unit = "same", 0.0, "2d"
                v_head = "GROUND / 2D LEVEL"
                v_det = f"From {from_lbl} → 2D (Street / Unspecified)"
            else:
                v_action, v_delta, v_unit = "info", 0.0, "2d"
                v_head = "TARGET FLOOR UNSPECIFIED (2D)"
                v_det = f"Current: {from_lbl} → Target has no floor tag (2D)"
        else:
            f_from = parse_vertical_info(a.get("floor") or "U0")
            f_to = parse_vertical_info(b.get("floor") or "U0")
            from_lbl = f"{f_from['raw']} ({f_from['label']})" if (has_from_fl and f_from) else "2D (Street / Unspecified)"
            to_lbl = f"{f_to['raw']} ({f_to['label']})" if (has_to_fl and f_to) else "2D (Street / Unspecified)"
            v_action, v_delta, v_unit = "same", 0.0, "floors"
            v_head = f"SAME FLOOR ({b.get('floor') or 'U0'})"
            v_det = "Stay on this level — no stairs or lift needed"
            if f_from and f_to:
                if f_from["kind"] == "floor" and f_to["kind"] == "floor":
                    v_delta = round(float(f_to["signedValue"]) - float(f_from["signedValue"]), 1)
                    if v_delta == 0:
                        v_action, v_head = "same", f"SAME FLOOR ({f_to['raw']})"
                        v_det = f"Already on target level {f_to['label']}" if (has_from_fl and has_to_fl) else f"From {from_lbl} → {to_lbl}"
                    elif v_delta > 0:
                        v_action = "up"
                        vd = int(v_delta) if v_delta.is_integer() else v_delta
                        v_head = f"GO UP {vd} {'FLOOR' if vd == 1 else 'FLOORS'}"
                        v_det = f"From {from_lbl} → {to_lbl}"
                    else:
                        v_action = "down"
                        av = abs(v_delta)
                        vd = int(av) if av.is_integer() else av
                        v_head = f"GO DOWN {vd} {'FLOOR' if vd == 1 else 'FLOORS'}"
                        v_det = f"From {from_lbl} → {to_lbl}"
                elif f_from["kind"] == f_to["kind"] and f_from["kind"] in ("height", "altitude"):
                    v_delta = float(f_to["signedValue"] - f_from["signedValue"])
                    v_unit = "meters"
                    if abs(v_delta) < 1:
                        v_action, v_head = "same", f"SAME HEIGHT ({f_to['raw']})"
                    elif v_delta > 0:
                        v_action, v_head = "up", f"GO UP {int(v_delta)} METERS"
                    else:
                        v_action, v_head = "down", f"GO DOWN {int(abs(v_delta))} METERS"
                    v_det = f"From {f_from['raw']} → {f_to['raw']}"
                else:
                    v_action, v_head = "info", f"TARGET: {f_to['label'].upper()}"
                    v_det = f"Current: {from_lbl} → Target: {to_lbl}"

        arrived = meters <= 5.0 and v_action == "same"
        fmt_d = (lambda m: (f"{round(m * 3.28084)} ft" if m < 305 else f"{m / 1609.344:.2f} mi")) if units == "imperial" else (lambda m: (f"{round(m)} m" if m < 1000 else f"{m / 1000.0:.2f} km"))
        h_dist = fmt_d(meters)
        t_spot = b.get("spot", "")
        h_head = f"Arrived at {'Sign ' + t_spot if t_spot else b['code']}" if arrived else f"{h_dist} {dirs[d_idx]}" + (f" (~{steps} steps)" if meters < 1000 else "")
        return {
            "from": a, "to": b,
            "arrived": arrived,
            "horizontalMeters": meters,
            "bearing": brg,
            "cardinal": dirs[d_idx],
            "cardinalName": dir_names[d_idx],
            "compassDirection": dirs[d_idx],
            "compassName": dir_names[d_idx],
            "deltaN": d_n, "deltaE": d_e,
            "stepsEstimate": steps,
            "verticalAction": v_action,
            "verticalDelta": v_delta,
            "verticalUnit": v_unit,
            "verticalHeadline": v_head,
            "verticalDetail": v_det,
            "horizontalHeadline": h_head,
            "targetSign": t_spot,
        }

    @staticmethod
    def _format_route_leg(dec: Dict[str, Any], ref_anchor_id: Optional[str], compact: bool) -> str:
        core15 = dec.get("coreCode") or _split_vertical_tail(dec["code"])["main"]
        local10 = core15[6:] if len(core15) > 6 and core15[5] == "-" else core15
        base = local10 if (compact and ref_anchor_id and dec["anchor"]["id"] == ref_anchor_id) else core15
        return base + format_vertical_suffix(dec.get("floor", ""), dec.get("spot", ""), dec.get("floorCheck", ""), bool(dec.get("floorChecked")))

    def build_route_url(
        self,
        from_code: Optional[Any],
        to_code: Optional[Any] = None,
        vias: Optional[List[Any]] = None,
        via: Optional[Any] = None,
        note: str = "",
        facing: str = "",
        compact: bool = True,
        movable: bool = False,
        plaque: bool = False,
    ) -> Dict[str, Any]:
        raw_vias: List[str] = []
        if isinstance(from_code, list):
            clean_stops = [
                (it.get("urlCode") or it.get("code") or "") if isinstance(it, dict) else str(it or "").strip()
                for it in from_code
            ]
            clean_stops = [s for s in clean_stops if s]
            f_str = clean_stops[0] if len(clean_stops) >= 2 else ""
            t_str = clean_stops[-1] if len(clean_stops) >= 2 else ""
            raw_vias = clean_stops[1:-1] if len(clean_stops) > 2 else []
        else:
            f_str = (from_code.get("urlCode") or from_code.get("code") or "") if isinstance(from_code, dict) else str(from_code or "").strip()
            t_str = (to_code.get("urlCode") or to_code.get("code") or "") if isinstance(to_code, dict) else str(to_code or "").strip()
            src_vias = vias if vias is not None else ([via] if via else [])
            for it in src_vias:
                s = (it.get("urlCode") or it.get("code") or "") if isinstance(it, dict) else str(it or "").strip()
                if s:
                    raw_vias.append(s)

        extra_params: List[str] = []
        sn = sanitize_note(note)
        if sn:
            extra_params.append("n=" + urllib.parse.quote(sn, safe="").replace("%20", "+"))
        is_movable = bool(movable)
        fc = "" if is_movable else str(facing or "").strip().upper()
        is_plaque = bool((not is_movable) and (fc in ("N", "NE", "E", "SE", "S", "SW", "W", "NW") or plaque))
        if fc in ("N", "NE", "E", "SE", "S", "SW", "W", "NW"):
            extra_params.append("d=" + fc)
        else:
            fc = ""
            if is_plaque:
                extra_params.append("p=1")
        if is_movable:
            extra_params.append("m=1")

        total_stops = 2 + len(raw_vias)
        if not f_str or not t_str:
            raise ValueError("Route requires at least 2 IndoorStep stops (e.g. STEP1 -> FINAL).")
        if total_stops > MAX_ROUTE_STOPS:
            raise ValueError(f"Route exceeds maximum of {MAX_ROUTE_STOPS} stops.")

        from_dec = self.decode(f_str)
        cur_anc = from_dec["anchor"]["id"]
        mid_decs = []
        for vs in raw_vias:
            vd = self.decode(vs, cur_anc)
            mid_decs.append(vd)
            cur_anc = vd["anchor"]["id"]
        to_dec = self.decode(t_str, cur_anc)
        all_stops = [from_dec] + mid_decs + [to_dec]

        dedup_stops: List[Dict[str, Any]] = []
        for st in all_stops:
            if not dedup_stops or dedup_stops[-1]["code"] != st["code"]:
                dedup_stops.append(st)
        if len(dedup_stops) < 2:
            raise ValueError("Route stops are identical — enter at least 2 distinct IndoorStep locations.")
        all_stops = dedup_stops

        first_stop = all_stops[0]
        last_stop = all_stops[-1]
        mid_stops = all_stops[1:-1]
        waypoints = all_stops[:-1]
        # Compress local 10-char legs ONLY when every stop shares the exact same anchor!
        all_same_anchor = all(st["anchor"]["id"] == first_stop["anchor"]["id"] for st in all_stops)
        use_compact = bool(compact and all_same_anchor)
        stop_segs = [
            self._format_route_leg(st, None if idx == 0 else first_stop["anchor"]["id"], idx > 0 and use_compact)
            for idx, st in enumerate(all_stops)
        ]
        route_code = " -> ".join(stop_segs)
        route_path = "/".join(stop_segs)
        route_lines = [
            (f"Final: {seg}" if idx == len(stop_segs) - 1 else f"Step {idx + 1}: {seg}")
            for idx, seg in enumerate(stop_segs)
        ]
        qs = ("?" + "&".join(extra_params)) if extra_params else ""
        share_url = f"https://indoorstep.org/{route_path}{qs}"
        return {
            "ok": True,
            "routeKind": "chain",
            "originMode": "step1" if (not is_movable and is_plaque) else "gps",
            "movable": is_movable,
            "plaque": is_plaque,
            "routeCode": route_code,
            "routePath": route_path,
            "routeLines": route_lines,
            "shareUrl": share_url,
            "fullShareUrl": f"https://indoorstep.org/{route_path}{qs}",
            "compactTo": use_compact,
            "allSameAnchor": all_same_anchor,
            "hasVia": bool(mid_stops),
            "note": sn,
            "facing": fc if (fc in ("N", "NE", "E", "SE", "S", "SW", "W", "NW")) else "",
            "from": first_stop,
            "via": mid_stops[0] if mid_stops else None,
            "vias": mid_stops,
            "waypoints": waypoints,
            "to": last_stop,
            "stops": all_stops,
        }

    def _validate_route_stop(self, leg_raw: str, cur_anc: str, seen_anchors: List[str]) -> Dict[str, Any]:
        p = self.parse_parts(leg_raw)
        if p and p["isLocal"] and len(seen_anchors) > 1:
            matched = []
            for cand_anc in seen_anchors:
                vc = self.validate(leg_raw, cand_anc, _no_suggest=True)
                if vc["valid"]:
                    matched.append((cand_anc, self.decode(leg_raw, cand_anc, _skip_canonical=True)))
            if len(matched) >= 2:
                names = " and ".join(m[0] for m in matched)
                return {
                    "valid": False,
                    "ambiguousAnchor": True,
                    "reason": f"Ambiguous 10-char local stop '{leg_raw}' in a multi-city route (matches both {names}). Include the 5-char city prefix!",
                    "corrections": [
                        {"code": m[1]["code"], "kind": "anchor-disambiguation", "pos": 0, "explanation": f"Explicit {m[0]} city prefix", "lat": m[1]["lat"], "lon": m[1]["lon"], "distanceM": None, "anchor": {k: m[1]["anchor"][k] for k in ("id", "name", "country", "type")}}
                        for m in matched
                    ],
                }
            if len(matched) == 1 and matched[0][0] != cur_anc:
                m0_anc, m0_dec = matched[0]
                return {
                    "valid": False,
                    "ambiguousAnchor": True,
                    "reason": f"Local stop '{leg_raw}' does not match previous stop's city ({cur_anc}) — it matches {m0_anc}. Include the 5-char prefix ({m0_dec['code']}) when switching cities!",
                    "corrections": [
                        {"code": m0_dec["code"], "kind": "anchor-disambiguation", "pos": 0, "explanation": f"Add explicit {m0_anc} prefix", "lat": m0_dec["lat"], "lon": m0_dec["lon"], "distanceM": None, "anchor": {k: m0_dec["anchor"][k] for k in ("id", "name", "country", "type")}}
                    ],
                }
        return self.validate(leg_raw, cur_anc)

    def parse_route(self, inp: str, units: str = "metric", ref_anchor_id: Optional[str] = None) -> Dict[str, Any]:
        raw = normalize_multiline_input(inp)
        if not raw or len(raw) > 65536:
            return {"ok": False, "isRoute": False, "error": "Empty or overlong route input."}
        vf = detect_format_version(raw)
        if vf and vf["version"] > FORMAT_VERSION:
            return {"ok": False, "isRoute": False, "unsupportedVersion": vf["version"], "error": f"This link uses IndoorStep Format v{vf['version']}. Please update your app to open it."}
        note = extract_note_from_url(raw)
        movable = extract_movable_from_url(raw)
        facing = "" if movable else extract_facing_from_url(raw)
        plaque = bool((not movable) and (facing or extract_fixed_plaque_from_url(raw)))
        from_url = extract_indoorstep_from_url(raw)
        path_s = (from_url or re.split(r"[?#]", raw, maxsplit=1)[0]).strip().strip("/")
        path_s = re.sub(r"^FROM\s+(?=[A-Z0-9]{5}[-\s·.]?[NS][0-9OIL]|[NS][0-9OIL])", "", path_s, flags=re.I)

        pin_la = r"(?:[A-Z0-9]{5}[-\s·.]?[NS][0-9OIL]{1,3}[0-9OILX]?|[NS][0-9OIL]{1,3}[0-9OILX]?[-\s·.]?[EW][0-9OIL]{1,3})"
        arrow_re = re.compile(rf"\s*(?:->|→)\s*(?={pin_la})", re.I)
        eng_to_re = re.compile(rf"\s+TO\s+(?={pin_la})", re.I)
        bare_slash_re = re.compile(rf"\s*/\s*(?={pin_la})", re.I)

        parts: Optional[List[str]] = None
        if arrow_re.search(path_s):
            parts = [x.strip() for x in arrow_re.split(path_s) if x.strip()]
        elif eng_to_re.search(path_s):
            parts = [x.strip() for x in eng_to_re.split(path_s) if x.strip()]
        elif bare_slash_re.search(path_s):
            parts = [x.strip() for x in bare_slash_re.split(path_s) if x.strip()]
        else:
            return {"ok": False, "isRoute": False, "error": "Not a Route URL or code."}

        if not parts or len(parts) < 2:
            return {"ok": False, "isRoute": True, "error": "Route requires at least 2 IndoorStep stops."}
        if len(parts) > MAX_ROUTE_STOPS:
            return {"ok": False, "isRoute": True, "failedLeg": "route", "error": f"Route exceeds maximum of {MAX_ROUTE_STOPS} stops ({len(parts)} provided)."}

        from_raw, to_raw, via_raws = parts[0], parts[-1], parts[1:-1]

        def wrap_fixes(corrs: Optional[List[Dict[str, Any]]], fn: Any) -> List[Dict[str, Any]]:
            out = []
            for c in (corrs or [])[:6]:
                rebuilt = fn(c["code"])
                item = dict(c)
                item["legCode"] = c["code"]
                item["code"] = rebuilt
                out.append(item)
            return out

        def try_route_code(f_item: str, t_item: str, v_items: List[str]) -> str:
            try:
                b = self.build_route_url(f_item, t_item, vias=v_items, note=note, compact=True)
                if b and b.get("ok"):
                    return b["routeCode"]
            except Exception:
                pass
            return " -> ".join([f_item] + list(v_items) + [t_item])

        v_from = self.validate(from_raw, ref_anchor_id)
        if not v_from["valid"]:
            w = wrap_fixes(v_from.get("corrections"), lambda fx: try_route_code(fx, to_raw, via_raws))
            return {"ok": False, "isRoute": True, "failedLeg": "from", "ambiguousAnchor": bool(v_from.get("ambiguousAnchor")), "error": v_from["reason"], "corrections": w}
        from_dec = self.decode(from_raw, ref_anchor_id)
        cur_anc = from_dec["anchor"]["id"]
        seen_ancs = [cur_anc]
        via_decs = []
        for idx_v, vp in enumerate(via_raws):
            v_vp = self._validate_route_stop(vp, cur_anc, seen_ancs)
            if not v_vp["valid"]:
                def _mk_fv(fx: str, iv: int = idx_v) -> str:
                    cp = list(via_raws)
                    cp[iv] = fx
                    return try_route_code(from_dec["code"], to_raw, cp)
                w = wrap_fixes(v_vp.get("corrections"), _mk_fv)
                return {"ok": False, "isRoute": True, "failedLeg": "via", "ambiguousAnchor": bool(v_vp.get("ambiguousAnchor")), "error": v_vp["reason"], "corrections": w}
            vd = self.decode(vp, cur_anc)
            via_decs.append(vd)
            cur_anc = vd["anchor"]["id"]
            if cur_anc not in seen_ancs:
                seen_ancs.append(cur_anc)
        v_to = self._validate_route_stop(to_raw, cur_anc, seen_ancs)
        if not v_to["valid"]:
            w = wrap_fixes(v_to.get("corrections"), lambda fx: try_route_code(from_dec["code"], fx, [v["code"] for v in via_decs]))
            return {"ok": False, "isRoute": True, "failedLeg": "to", "ambiguousAnchor": bool(v_to.get("ambiguousAnchor")), "error": v_to["reason"], "corrections": w}
        to_dec = self.decode(to_raw, cur_anc)
        raw_chain = [from_dec] + via_decs + [to_dec]
        chain = []
        for st in raw_chain:
            if not chain or chain[-1]["code"] != st["code"]:
                chain.append(st)
        if len(chain) < 2:
            return {"ok": False, "isRoute": True, "failedLeg": "route", "error": "Route stops are identical — enter at least 2 distinct IndoorStep locations."}
        start_dec, final_dec = chain[0], chain[-1]
        mid_decs = chain[1:-1]
        legs = [self.navigate_3d(chain[i], chain[i + 1], units=units) for i in range(len(chain) - 1)]
        built = self.build_route_url(chain, note=note, facing=facing, plaque=(plaque and not facing), movable=movable)
        return {
            "ok": True,
            "isRoute": True,
            "routeKind": "chain",
            "originMode": "step1" if (not movable and plaque) else "gps",
            "movable": movable,
            "plaque": plaque,
            "allSameAnchor": built["allSameAnchor"],
            "from": start_dec,
            "via": mid_decs[0] if mid_decs else None,
            "vias": mid_decs,
            "waypoints": chain[:-1],
            "to": final_dec,
            "stops": chain,
            "legs": legs,
            "nav": self.navigate_3d(start_dec, final_dec, units=units),
            "note": note,
            "facing": facing,
            "routeCode": built["routeCode"],
            "routePath": built["routePath"],
            "routeLines": built["routeLines"],
            "shareUrl": built["shareUrl"],
        }

    def reverse_breadcrumb_route(
        self,
        trail: List[Any],
        note: str = "",
        keep_loops: bool = False,
        units: str = "metric",
    ) -> Dict[str, Any]:
        if not isinstance(trail, list) or len(trail) < 2:
            return {"ok": False, "error": "Need at least 2 breadcrumbs to build a return trail."}
        clean: List[str] = []
        for item in trail:
            c = item if isinstance(item, str) else (item.get("code") if isinstance(item, dict) else None)
            if not c:
                continue
            if clean and clean[-1] == c:
                continue
            if not keep_loops and c in clean:
                idx = clean.index(c)
                del clean[idx + 1:]
                continue
            clean.append(c)
        if len(clean) < 2:
            return {"ok": False, "error": "Need at least 2 distinct breadcrumb locations."}
        rev = list(reversed(clean))
        built = self.build_route_url(rev[0], rev[-1], vias=rev[1:-1], note=note)
        parsed = self.parse_route(built["shareUrl"], units=units)
        parsed["isBreadcrumbReturn"] = True
        parsed["breadcrumbCount"] = len(rev)
        return parsed

    def build_hub_url(
        self,
        here_code: str,
        target_codes: List[str],
        facing: str = "",
        note: str = "",
        full_domain: bool = False,
    ) -> Dict[str, Any]:
        hv = self.validate(here_code)
        if not hv["valid"]:
            return {"ok": False, "error": f"Invalid Hub origin IndoorStep: {here_code}"}
        here_dec = self.decode(here_code)
        items = target_codes if isinstance(target_codes, list) else [target_codes]
        if not items:
            return {"ok": False, "error": "Hub QR requires at least 1 target IndoorStep."}
        if len(items) > 25:
            return {"ok": False, "error": "Hub QR supports at most 25 targets."}
        seen = {here_dec["code"]}
        targets: List[Dict[str, Any]] = []
        for i, raw in enumerate(items):
            tok = str(raw or "").strip()
            if not tok:
                continue
            tv = self.validate(tok, here_dec["anchor"]["id"])
            if not tv["valid"]:
                return {"ok": False, "error": f"Invalid Hub target #{i + 1}: {tok}"}
            td = self.decode(tok, here_dec["anchor"]["id"])
            if td["code"] in seen:
                continue
            seen.add(td["code"])
            targets.append(td)
        if not targets:
            return {"ok": False, "error": "Hub QR requires at least 1 distinct target different from origin."}
        all_same_anchor = all(t["anchor"]["id"] == here_dec["anchor"]["id"] for t in targets)
        pref = here_dec["anchor"]["id"] + "-"
        segs = []
        for t in targets:
            c = t.get("urlCode") or t["code"]
            segs.append(c[len(pref):] if (all_same_anchor and c.startswith(pref)) else c)
        base = "https://indoorstep.org/" if full_domain else "https://indoorstep.org/"
        qs = ["hub=" + ",".join(segs)]
        fc = str(facing or "").strip().upper()
        if fc in ("N", "NE", "E", "SE", "S", "SW", "W", "NW"):
            qs.append("d=" + fc)
        else:
            fc = ""
            qs.append("p=1")
        sn = sanitize_note(note) if note else ""
        if sn:
            qs.append("n=" + urllib.parse.quote(sn, safe=""))
        share_url = base + (here_dec.get("urlCode") or here_dec["code"]) + "?" + "&".join(qs)
        return {
            "ok": True,
            "isHub": True,
            "here": here_dec,
            "targets": targets,
            "allSameAnchor": all_same_anchor,
            "facing": fc,
            "plaque": True,
            "note": sn,
            "count": len(targets),
            "shareUrl": share_url,
            "qrPayload": share_url,
        }

    def parse_hub(self, inp: str, units: str = "metric", ref_anchor_id: Optional[str] = None) -> Dict[str, Any]:
        s = str(inp or "").strip()
        if not is_hub_input(s):
            return {"ok": False, "error": "Not an IndoorStep Hub (?hub=) URL."}
        m = re.search(r"[?&]hub=([^&#]+)", s, flags=re.I)
        if not m or not m.group(1):
            return {"ok": False, "error": "Missing ?hub= targets."}
        base_part = s.split("?", 1)[0]
        here_pin_str = extract_indoorstep_from_url(base_part) or base_part
        hv = self.validate(here_pin_str, ref_anchor_id)
        if not hv["valid"]:
            return {"ok": False, "isHub": True, "error": f"Invalid Hub location code: {hv['reason']}", "corrections": hv.get("corrections", [])}
        here_dec = self.decode(here_pin_str, ref_anchor_id)
        raw_hub = urllib.parse.unquote(m.group(1))
        raw_targets = [x.strip() for x in re.split(r"[|,;]+", raw_hub) if x.strip()]
        if not raw_targets:
            return {"ok": False, "isHub": True, "error": "No targets found in ?hub=."}
        if len(raw_targets) > 25:
            return {"ok": False, "isHub": True, "error": "Too many Hub targets (max 25)."}
        targets: List[Dict[str, Any]] = []
        seen = {here_dec["code"]}
        for i, tok in enumerate(raw_targets):
            tv = self.validate(tok, here_dec["anchor"]["id"])
            if not tv["valid"]:
                return {"ok": False, "isHub": True, "failedTarget": i + 1, "error": f"Invalid Hub target #{i + 1} ('{tok}'): {tv['reason']}", "corrections": tv.get("corrections", [])}
            td = self.decode(tok, here_dec["anchor"]["id"])
            if td["code"] in seen:
                continue
            seen.add(td["code"])
            item = dict(td)
            item["nav"] = self.navigate_3d(here_dec, td, units=units)
            targets.append(item)
        if not targets:
            return {"ok": False, "isHub": True, "error": "Hub ?hub= has no distinct destinations."}
        facing = extract_facing_from_url(s)
        plaque = extract_fixed_plaque_from_url(s) or bool(facing)
        note = extract_note_from_url(s)
        built = self.build_hub_url(here_dec["code"], [t["code"] for t in targets], facing=facing, note=note)
        return {
            "ok": True,
            "isHub": True,
            "here": here_dec,
            "targets": targets,
            "allSameAnchor": built["allSameAnchor"],
            "facing": facing,
            "plaque": plaque,
            "note": note,
            "count": len(targets),
            "shareUrl": built["shareUrl"],
            "qrPayload": built["qrPayload"],
        }

    @staticmethod
    def classify_route_origin(
        route: Dict[str, Any],
        user_lat: Optional[float] = None,
        user_lon: Optional[float] = None,
        from_qr_scan: bool = False,
        max_local_meters: float = 150.0,
        gps_accuracy_m: float = 0.0,
    ) -> Dict[str, Any]:
        stops = route.get("stops") if isinstance(route, dict) else None
        st1 = (stops[0] if stops else route.get("from")) if isinstance(route, dict) else None
        if not st1:
            return {"originMode": "gps", "reason": "no-step1", "stampStep1Visited": False, "isMovableParcel": False, "distanceToStep1M": None}
        if route.get("movable"):
            return {"originMode": "gps", "reason": "movable-flag", "stampStep1Visited": False, "isMovableParcel": True, "distanceToStep1M": None}
        acc_m = float(gps_accuracy_m) if (gps_accuracy_m and math.isfinite(gps_accuracy_m) and gps_accuracy_m > 0) else 0.0
        local_thresh = max(max_local_meters, acc_m * 2.5)
        dist_m: Optional[float] = None
        if user_lat is not None and user_lon is not None and math.isfinite(user_lat) and math.isfinite(user_lon):
            dist_m = vincenty_meters(user_lat, user_lon, st1["lat"], st1["lon"])
        if route.get("facing") or route.get("plaque"):
            if (not from_qr_scan) and dist_m is not None and dist_m > max(500.0, acc_m * 4.0):
                return {"originMode": "gps", "reason": "remote-forwarded-plaque", "stampStep1Visited": False, "isMovableParcel": False, "distanceToStep1M": round(dist_m)}
            return {"originMode": "step1", "reason": "wall-facing" if route.get("facing") else "fixed-plaque", "stampStep1Visited": True, "isMovableParcel": False, "distanceToStep1M": round(dist_m) if dist_m is not None else None}
        if dist_m is not None and dist_m > local_thresh:
            return {"originMode": "gps", "reason": "remote-gps", "stampStep1Visited": False, "isMovableParcel": True, "distanceToStep1M": round(dist_m)}
        if from_qr_scan:
            spot = str(st1.get("spot") or "").strip()
            has_floor = bool(st1.get("floor"))
            if spot and re.match(r"^(PARK|PARKING|GATE[A-Z0-9-]*|DOCK[A-Z0-9-]*|DROP[A-Z0-9-]*|VAN[A-Z0-9-]*|CURB[A-Z0-9-]*)$", spot, flags=re.I) and not has_floor:
                return {"originMode": "gps", "reason": "vehicle-stop", "stampStep1Visited": False, "isMovableParcel": True, "distanceToStep1M": round(dist_m) if dist_m is not None else None}
            return {"originMode": "step1", "reason": "indoor-signpost", "stampStep1Visited": True, "isMovableParcel": False, "distanceToStep1M": round(dist_m) if dist_m is not None else None}
        return {"originMode": "step1" if route.get("originMode") == "step1" else "gps", "reason": "shared-link", "stampStep1Visited": False, "isMovableParcel": False, "distanceToStep1M": round(dist_m) if dist_m is not None else None}

    def optimize_multi_drop_order(
        self,
        start_input: Optional[Any],
        drop_inputs: List[Any],
        ref_anchor_id: Optional[str] = None,
        floor_penalty_m: float = 18.0,
        floor_penalty_per_level_m: float = 14.0,
    ) -> Dict[str, Any]:
        if not isinstance(drop_inputs, list) or len(drop_inputs) < 2:
            return {"ok": False, "error": "Need at least 2 drops to optimize order."}

        def resolve_stop(x: Any, r_anc: Optional[str]) -> Optional[Dict[str, Any]]:
            if not x:
                return None
            c = x if isinstance(x, str) else (x.get("code") or x.get("urlCode") or "")
            if not c:
                return None
            v = self.validate(c, r_anc)
            if not v["valid"]:
                return None
            d = self.decode(c, r_anc)
            return {"raw": x, "dec": d, "code": d["code"], "lat": d["lat"], "lon": d["lon"], "floorInfo": parse_vertical_info(d.get("floor", ""))}

        start_obj = resolve_stop(start_input, ref_anchor_id) if start_input else None
        r_anc = start_obj["dec"]["anchor"]["id"] if start_obj else ref_anchor_id
        seen = set()
        items: List[Dict[str, Any]] = []
        for x in drop_inputs:
            r = resolve_stop(x, r_anc)
            if not r or r["code"] in seen:
                continue
            seen.add(r["code"])
            items.append(r)
        if len(items) < 2:
            return {"ok": False, "error": "Need at least 2 valid distinct drops to optimize."}

        def fl_val(it: Dict[str, Any]) -> float:
            fi = it.get("floorInfo")
            return float(fi["signedValue"]) if (fi and fi.get("kind") == "floor") else 0.0

        def path_meters(orig: Optional[Dict[str, Any]], arr: List[Dict[str, Any]]) -> float:
            total = 0.0
            prev = orig or arr[0]
            start_i = 0 if orig else 1
            for it in arr[start_i:]:
                total += vincenty_meters(prev["lat"], prev["lon"], it["lat"], it["lon"])
                prev = it
            return total

        before_m = path_meters(start_obj, items)
        rem = list(items)
        ordered: List[Dict[str, Any]] = []
        cur = start_obj if start_obj else rem.pop(0)
        if not start_obj:
            ordered.append(cur)
        fl_changes = 0
        while rem:
            best_i = 0
            best_cost = float("inf")
            cur_fl = fl_val(cur)
            cur_has_fl = bool(cur["dec"].get("floor"))
            for i, cand in enumerate(rem):
                horiz = vincenty_meters(cur["lat"], cur["lon"], cand["lat"], cand["lon"])
                f_diff = abs(fl_val(cand) - cur_fl)
                fl_changed = (cur_has_fl or bool(cand["dec"].get("floor"))) and (cur["dec"].get("floor") or "U0") != (cand["dec"].get("floor") or "U0")
                cost = horiz + ((floor_penalty_m + f_diff * floor_penalty_per_level_m) if fl_changed else 0.0)
                if cost < best_cost:
                    best_cost = cost
                    best_i = i
            pick = rem.pop(best_i)
            if (cur["dec"].get("floor") or "") != (pick["dec"].get("floor") or ""):
                fl_changes += 1
            ordered.append(pick)
            cur = pick
        after_m = path_meters(start_obj, ordered)
        return {
            "ok": True,
            "start": start_obj["dec"] if start_obj else None,
            "stops": [o["raw"] for o in ordered],
            "decodedStops": [o["dec"] for o in ordered],
            "orderedCodes": [o["code"] for o in ordered],
            "beforeMeters": round(before_m),
            "totalMeters": round(after_m),
            "savedMeters": max(0, round(before_m - after_m)),
            "floorChanges": fl_changes,
        }

    def compute_optimal_area_route(
        self,
        from_input: Any,
        target_input: Any,
        directory_spots: Optional[List[Dict[str, Any]]] = None,
        venue_graph: Optional[Dict[str, Any]] = None,
        venue_graphs: Optional[List[Dict[str, Any]]] = None,
        step_free: bool = False,
        include_unreviewed_connectors: bool = False,
        units: str = "metric",
        max_graph_snap_m: float = 120.0,
        outdoor_entrance_threshold_m: float = 25.0,
        avoid_nodes: Optional[List[str]] = None,
        avoid_codes: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Dynamic 3-Tier Optimal Area / Campus Router (Tier 1 Graph A* -> Tier 2 Smart Connectors -> Tier 3 Direct 3D)."""
        def norm_bldg(s: Any) -> str:
            return re.sub(r"\s+", " ", str(s or "").strip().lower())

        def decode_stop(inp: Any, fb: str) -> Optional[Dict[str, Any]]:
            if isinstance(inp, str):
                try:
                    d = self.decode(inp)
                    return {"dec": d, "code": d["code"], "lat": d["lat"], "lon": d["lon"], "floor": d.get("floor") or "", "spot": d.get("spot") or "", "label": d.get("spot") or fb or d["code"], "building": "", "category": ""}
                except Exception:
                    return None
            if isinstance(inp, dict):
                d = None
                if inp.get("code"):
                    try:
                        d = self.decode(inp["code"])
                    except Exception:
                        return None
                elif inp.get("lat") is not None and inp.get("lon") is not None:
                    try:
                        enc = self.encode(float(inp["lat"]), float(inp["lon"]), floor=inp.get("floor") or "", spot=inp.get("spot") or "")
                        d = self.decode(enc["code"])
                    except Exception:
                        return None
                if not d:
                    return None
                return {
                    "dec": d, "code": d["code"], "lat": d["lat"], "lon": d["lon"],
                    "floor": d.get("floor") or "", "spot": d.get("spot") or "",
                    "label": inp.get("label") or d.get("spot") or fb or d["code"],
                    "building": inp.get("building") or "", "category": str(inp.get("category") or "").lower(),
                }
            return None

        from_obj = decode_stop(from_input, "Current Location")
        target_obj = decode_stop(target_input, "Destination")
        if not from_obj or not target_obj:
            return {"ok": False, "error": "Invalid origin or target IndoorStep for area routing."}

        spots = list(directory_spots or [])
        decoded_dir: List[Dict[str, Any]] = []
        for idx, sp in enumerate(spots):
            if not isinstance(sp, dict) or not sp.get("code"):
                continue
            try:
                d = self.decode(sp["code"])
            except Exception:
                continue
            st_low = str(sp.get("status") or "official").lower()
            it = {
                "id": sp.get("id") or f"sp_{idx}", "code": d["code"], "dec": d,
                "lat": d["lat"], "lon": d["lon"], "floor": d.get("floor") or "", "spot": d.get("spot") or "",
                "label": sp.get("label") or d.get("spot") or d["code"],
                "building": sp.get("building") or "", "bldgNorm": norm_bldg(sp.get("building")),
                "category": str(sp.get("category") or "other").lower(),
                "status": st_low, "isOfficial": st_low == "official",
            }
            if it["code"] == target_obj["code"]:
                if not target_obj["building"] and it["building"]:
                    target_obj["building"] = it["building"]
                if not target_obj["category"] and it["category"]:
                    target_obj["category"] = it["category"]
                if target_obj["label"] in (target_obj["code"], target_obj["spot"]) and it["label"]:
                    target_obj["label"] = it["label"]
            if it["code"] == from_obj["code"]:
                if not from_obj["building"] and it["building"]:
                    from_obj["building"] = it["building"]
                if not from_obj["category"] and it["category"]:
                    from_obj["category"] = it["category"]
                if from_obj["label"] in (from_obj["code"], from_obj["spot"]) and it["label"]:
                    from_obj["label"] = it["label"]
            decoded_dir.append(it)

        direct_nav = self.navigate_3d(from_obj["dec"], target_obj["dec"], units=units)
        if from_obj["code"] == target_obj["code"]:
            return {
                "ok": True, "tier": 3, "tierName": "arrived", "methodLabel": "Already at Destination",
                "stepFree": step_free, "totalMeters": 0, "totalSteps": 0,
                "stops": [{"code": target_obj["code"], "label": target_obj["label"], "floor": target_obj["floor"], "lat": target_obj["lat"], "lon": target_obj["lon"], "category": target_obj["category"], "role": "target"}],
                "viaConnectors": [], "directNav": direct_nav, "routeCode": target_obj["code"], "warning": "",
            }

        def finalize(tier: int, tier_name: str, method_label: str, raw_stops: List[Dict[str, Any]], warning: str = "") -> Dict[str, Any]:
            stops: List[Dict[str, Any]] = []
            for st in raw_stops:
                if stops and stops[-1]["code"] == st["code"]:
                    if st.get("role") == "target":
                        stops[-1] = dict(stops[-1], **st)
                    continue
                stops.append(st)
            total_m = 0.0
            for i in range(len(stops) - 1):
                total_m += vincenty_meters(stops[i]["lat"], stops[i]["lon"], stops[i + 1]["lat"], stops[i + 1]["lon"])
            tm = round(total_m)
            codes = [s["code"] for s in stops]
            built = self.build_route_url(codes[0], codes[-1], vias=codes[1:-1], note=target_obj["label"]) if len(codes) >= 2 else None
            return {
                "ok": True, "tier": tier, "tierName": tier_name, "methodLabel": method_label,
                "stepFree": step_free, "totalMeters": tm, "totalSteps": max(1, round(tm / 0.72)) if tm > 0 else 0,
                "stops": stops, "viaConnectors": [s["label"] for s in stops[1:-1]],
                "directNav": direct_nav, "routeCode": built["routeCode"] if built and built.get("ok") else " -> ".join(codes),
                "shareUrl": built["shareUrl"] if built and built.get("ok") else "", "warning": warning,
            }

        # Tier 1: Campus / Venue Corridor Graph (Dijkstra)
        graphs: List[Dict[str, Any]] = []
        if isinstance(venue_graph, dict) and isinstance(venue_graph.get("nodes"), list):
            graphs.append(venue_graph)
        for g in (venue_graphs or []):
            if isinstance(g, dict) and isinstance(g.get("nodes"), list):
                graphs.append(g)

        avoid_set = set(str(x) for x in (avoid_nodes or [])) | set(str(x) for x in (avoid_codes or []))

        def solve_graph(g: Dict[str, Any], sf: bool, start_override: Optional[str] = None) -> Optional[Dict[str, Any]]:
            g_off = str(g.get("status") or "official").lower() == "official"
            nmap: Dict[str, Dict[str, Any]] = {}
            dnodes: List[Dict[str, Any]] = []
            for n in g.get("nodes") or []:
                if not n.get("id") or not n.get("code"):
                    continue
                try:
                    d = self.decode(n["code"])
                except Exception:
                    continue
                en = dict(n, dec=d, lat=d["lat"], lon=d["lon"], floor=d.get("floor") or "U0", _acc=classify_accessibility(n, is_official=g_off))
                nmap[n["id"]] = en
                dnodes.append(en)
            if not dnodes:
                return None

            def snap(obj: Dict[str, Any]) -> Optional[Tuple[Dict[str, Any], float]]:
                fl = obj["floor"] or "U0"
                best, bd = None, float("inf")
                for nd in dnodes:
                    if nd["floor"] != fl:
                        continue
                    dm = vincenty_meters(obj["lat"], obj["lon"], nd["lat"], nd["lon"])
                    if dm < bd:
                        bd, best = dm, nd
                if best is None:
                    for nd in dnodes:
                        dm = vincenty_meters(obj["lat"], obj["lon"], nd["lat"], nd["lon"])
                        if dm < bd:
                            bd, best = dm, nd
                return (best, bd) if best is not None else None

            if start_override and start_override in nmap:
                s_snap = (nmap[start_override], 0.0)
            else:
                s_snap = snap(from_obj)
            e_snap = snap(target_obj)
            if not s_snap or not e_snap or e_snap[1] > max_graph_snap_m:
                return None
            if not start_override and s_snap[1] > max_graph_snap_m:
                return {"needsTwoPhase": True, "nmap": nmap, "dnodes": dnodes, "e_snap": e_snap, "g_off": g_off}

            def node_blocked(nd: Dict[str, Any]) -> bool:
                if nd["id"] in avoid_set or nd["code"] in avoid_set:
                    return True
                if nd["id"] in (s_snap[0]["id"], e_snap[0]["id"]):
                    return False
                if sf and nd["_acc"]["state"] == "blocked":
                    r = nd["_acc"]["reason"]
                    is_st = nd.get("kind") in ("stairs", "escalator")
                    if r in ("stairs", "escalator") or (is_st and r in ("not-step-free", "label-blocked")):
                        return False
                    return True
                return False

            adj: Dict[str, List[Tuple[str, float]]] = {nd["id"]: [] for nd in dnodes}
            for ed in g.get("edges") or []:
                if ed.get("blocked"):
                    continue
                a, b = nmap.get(ed.get("from", "")), nmap.get(ed.get("to", ""))
                if not a or not b or node_blocked(a) or node_blocked(b):
                    continue
                et = str(ed.get("type") or "corridor").lower()
                e_acc = classify_accessibility(ed, is_official=g_off, is_graph_edge=True)
                if sf and (et in ("stairs", "escalator") or e_acc["state"] == "blocked"):
                    continue
                dm = float(ed["meters"]) if ed.get("meters") is not None else max(4.0, round(vincenty_meters(a["lat"], a["lon"], b["lat"], b["lon"])))
                if sf:
                    n_pen = (b["_acc"]["trustPenalty"] + (12.0 if b["_acc"].get("autoDoor") is False else 0.0)) if b.get("kind") in ("entrance", "gate", "lift", "ramp") else 0.0
                    cost = dm + (e_acc["penalty"] if math.isfinite(e_acc["penalty"]) else 0.0) + n_pen
                else:
                    cost = dm + (18.0 if et == "lift" else (14.0 if et == "stairs" else (10.0 if et == "escalator" else 0.0)))
                adj[a["id"]].append((b["id"], cost))
                if not ed.get("oneWay"):
                    adj[b["id"]].append((a["id"], cost))
            dist_m: Dict[str, float] = {nd["id"]: float("inf") for nd in dnodes}
            prev_id: Dict[str, str] = {}
            vis: set = set()
            dist_m[s_snap[0]["id"]] = 0.0
            while True:
                u, best_d = None, float("inf")
                for nd in dnodes:
                    nid = nd["id"]
                    if nid not in vis and dist_m[nid] < best_d:
                        best_d, u = dist_m[nid], nid
                if u is None or u == e_snap[0]["id"]:
                    break
                vis.add(u)
                for nb, cost in adj[u]:
                    if dist_m[u] + cost < dist_m[nb]:
                        dist_m[nb] = dist_m[u] + cost
                        prev_id[nb] = u
            if not math.isfinite(dist_m[e_snap[0]["id"]]):
                return None
            path_ids: List[str] = []
            cur = e_snap[0]["id"]
            while cur in prev_id or cur == s_snap[0]["id"]:
                path_ids.append(cur)
                if cur == s_snap[0]["id"]:
                    break
                cur = prev_id[cur]
            path_ids.reverse()
            return {"graph": g, "nodes": [nmap[i] for i in path_ids], "score": dist_m[e_snap[0]["id"]] + s_snap[1] + e_snap[1], "startSnap": s_snap[1], "endSnap": e_snap[1], "twoPhase": False}

        best_g = None
        graph_sf_blocked = False
        for g in graphs:
            res = solve_graph(g, step_free)
            if res and res.get("needsTwoPhase"):
                for nd in res["dnodes"]:
                    if str(nd.get("kind") or "").lower() not in ("entrance", "gate"):
                        continue
                    if nd["id"] in avoid_set or nd["code"] in avoid_set:
                        continue
                    if step_free and nd["_acc"]["state"] == "blocked":
                        continue
                    in_res = solve_graph(g, step_free, start_override=nd["id"])
                    if not in_res:
                        continue
                    out_m = vincenty_meters(from_obj["lat"], from_obj["lon"], nd["lat"], nd["lon"])
                    ent_pen = (nd["_acc"]["trustPenalty"] + (12.0 if nd["_acc"].get("autoDoor") is False else 0.0)) if step_free else 0.0
                    cand = dict(in_res, score=out_m + in_res["score"] + ent_pen, twoPhase=True, outdoorMeters=round(out_m), startSnap=out_m)
                    if best_g is None or cand["score"] < best_g["score"]:
                        best_g = cand
            elif res and (best_g is None or res["score"] < best_g["score"]):
                best_g = res
            elif res is None and step_free and solve_graph(g, False) is not None:
                graph_sf_blocked = True
        if best_g:
            g_stops: List[Dict[str, Any]] = []
            if best_g.get("twoPhase") or (from_obj["code"] != best_g["nodes"][0]["code"] and best_g["startSnap"] > 6):
                g_stops.append({"code": from_obj["code"], "label": from_obj["label"], "floor": from_obj["floor"], "lat": from_obj["lat"], "lon": from_obj["lon"], "category": from_obj["category"], "role": "origin"})
            for idx, nd in enumerate(best_g["nodes"]):
                role = "origin" if (idx == 0 and not g_stops) else ("target" if (idx == len(best_g["nodes"]) - 1 and nd["code"] == target_obj["code"]) else ("connector" if nd.get("kind") in ("lift", "stairs", "ramp") else ("entrance" if nd.get("kind") in ("entrance", "gate") else "waypoint")))
                g_stops.append({"code": nd["code"], "label": nd.get("label") or nd["id"], "floor": nd["floor"], "lat": nd["lat"], "lon": nd["lon"], "category": nd.get("kind") or "", "role": role})
            if target_obj["code"] != best_g["nodes"][-1]["code"] and best_g["endSnap"] > 6:
                g_stops.append({"code": target_obj["code"], "label": target_obj["label"], "floor": target_obj["floor"], "lat": target_obj["lat"], "lon": target_obj["lon"], "category": target_obj["category"], "role": "target"})
            gname = best_g["graph"].get("name") or "Campus Graph"
            lbl = f"Two-Phase: Outdoor GPS → {gname} {'Step-Free A*' if step_free else 'A*'}" if best_g.get("twoPhase") else f"{gname} · {'Step-Free A*' if step_free else 'Optimal A*'}"
            out = finalize(1, "two-phase-graph" if best_g.get("twoPhase") else "venue-graph", lbl, g_stops)
            out["twoPhase"] = bool(best_g.get("twoPhase"))
            out["outdoorMeters"] = int(best_g.get("outdoorMeters") or 0)
            return out

        # Tier 2: Zero-Graph Smart Connector Routing
        target_bldg = norm_bldg(target_obj["building"])
        from_bldg = norm_bldg(from_obj["building"])
        cands: List[Dict[str, Any]] = []
        for sp in decoded_dir:
            if sp["code"] in (from_obj["code"], target_obj["code"]):
                continue
            if not sp["isOfficial"] and not include_unreviewed_connectors:
                continue
            lbl_low = f"{sp['label']} {sp['spot']}".lower()
            is_lift = sp["category"] == "lift" or bool(re.search(r"\b(lift|elevator)\b", lbl_low))
            is_stairs = (not is_lift) and (sp["category"] == "stairs" or bool(re.search(r"\b(stair|stairs|escalator)\b", lbl_low)))
            is_ent = (not is_lift) and (not is_stairs) and (sp["category"] == "entrance" or (bool(re.search(r"\b(entrance|gate|door|lobby|reception)\b", lbl_low)) and not bool(re.search(r"\b(delivery|dock|service|cargo)\b", lbl_low))))
            if not (is_lift or is_stairs or is_ent):
                continue
            cands.append(dict(sp, isLift=is_lift, isStairs=is_stairs, isEntrance=is_ent, sameTargetBldg=bool(target_bldg and sp["bldgNorm"] == target_bldg), sameFromBldg=bool(from_bldg and sp["bldgNorm"] == from_bldg)))

        need_vert = direct_nav["verticalAction"] in ("up", "down")
        sf_warn = "No step-free path available in campus graph — check lift availability." if graph_sf_blocked else ""
        if need_vert:
            all_v = [c for c in cands if c["isLift"] or c["isStairs"]]
            b_v = [c for c in all_v if c["sameTargetBldg"] or c["sameFromBldg"]]
            pool = b_v if b_v else [c for c in all_v if vincenty_meters(c["lat"], c["lon"], target_obj["lat"], target_obj["lon"]) <= max(150.0, direct_nav["horizontalMeters"] * 1.5)]
            allowed = [c for c in pool if c["isLift"] or (not step_free and c["isStairs"])]
            best_v, best_vs = None, float("inf")
            max_det = max(140.0, direct_nav["horizontalMeters"] * 2.6 + 60.0)
            for v in allowed:
                d1 = vincenty_meters(from_obj["lat"], from_obj["lon"], v["lat"], v["lon"])
                d2 = vincenty_meters(v["lat"], v["lon"], target_obj["lat"], target_obj["lon"])
                if d1 + d2 > max_det:
                    continue
                sc = d1 + d2 + ((0.0 if step_free else 10.0) if v["isLift"] else 14.0) + (0.0 if v["isOfficial"] else 25.0)
                if sc < best_vs:
                    best_vs, best_v = sc, v
            if best_v:
                chain = [{"code": from_obj["code"], "label": from_obj["label"], "floor": from_obj["floor"], "lat": from_obj["lat"], "lon": from_obj["lon"], "category": from_obj["category"], "role": "origin"}]
                is_out = (not from_obj["floor"] or from_obj["floor"] == "U0") and (not from_bldg or from_bldg != target_bldg)
                d_to_v = vincenty_meters(from_obj["lat"], from_obj["lon"], best_v["lat"], best_v["lon"])
                if is_out and target_bldg and d_to_v > outdoor_entrance_threshold_m:
                    best_e, best_es = None, float("inf")
                    for e in [c for c in cands if c["isEntrance"] and c["sameTargetBldg"]]:
                        de1 = vincenty_meters(from_obj["lat"], from_obj["lon"], e["lat"], e["lon"])
                        de2 = vincenty_meters(e["lat"], e["lon"], best_v["lat"], best_v["lon"])
                        if de1 <= 8 or de2 <= 8 or de1 + de2 > d_to_v * 1.5 + 35:
                            continue
                        sc = de1 + de2 + (0.0 if e["isOfficial"] else 25.0)
                        if sc < best_es:
                            best_es, best_e = sc, e
                    if best_e:
                        chain.append({"code": best_e["code"], "label": best_e["label"], "floor": best_e["floor"], "lat": best_e["lat"], "lon": best_e["lon"], "category": "entrance", "role": "entrance"})
                chain.append({"code": best_v["code"], "label": best_v["label"], "floor": best_v["floor"] or from_obj["floor"] or "U0", "lat": best_v["lat"], "lon": best_v["lon"], "category": "lift" if best_v["isLift"] else "stairs", "role": "connector"})
                chain.append({"code": target_obj["code"], "label": target_obj["label"], "floor": target_obj["floor"], "lat": target_obj["lat"], "lon": target_obj["lon"], "category": target_obj["category"], "role": "target"})
                via_lbl = " → ".join(s["label"] for s in chain[1:-1])
                return finalize(2, "smart-connector", f"Smart Area Route · via {via_lbl}", chain, warning=sf_warn)
            elif step_free and pool:
                sf_warn = "No step-free lift registered for this building — showing direct 3D bearing."
        elif direct_nav["horizontalMeters"] > outdoor_entrance_threshold_m:
            b_ents = [c for c in cands if c["isEntrance"] and (c["sameTargetBldg"] if target_bldg else vincenty_meters(c["lat"], c["lon"], target_obj["lat"], target_obj["lon"]) <= 120.0)]
            if b_ents and (not from_bldg or from_bldg != target_bldg or direct_nav["horizontalMeters"] > 45.0):
                best_e, best_es = None, float("inf")
                for e in b_ents:
                    de1 = vincenty_meters(from_obj["lat"], from_obj["lon"], e["lat"], e["lon"])
                    de2 = vincenty_meters(e["lat"], e["lon"], target_obj["lat"], target_obj["lon"])
                    if de1 <= 8 or de2 <= 8 or de1 + de2 > direct_nav["horizontalMeters"] * 1.85 + 30.0:
                        continue
                    sc = de1 + de2 + (0.0 if e["isOfficial"] else 25.0)
                    if sc < best_es:
                        best_es, best_e = sc, e
                if best_e:
                    chain = [
                        {"code": from_obj["code"], "label": from_obj["label"], "floor": from_obj["floor"], "lat": from_obj["lat"], "lon": from_obj["lon"], "category": from_obj["category"], "role": "origin"},
                        {"code": best_e["code"], "label": best_e["label"], "floor": best_e["floor"], "lat": best_e["lat"], "lon": best_e["lon"], "category": "entrance", "role": "entrance"},
                        {"code": target_obj["code"], "label": target_obj["label"], "floor": target_obj["floor"], "lat": target_obj["lat"], "lon": target_obj["lon"], "category": target_obj["category"], "role": "target"},
                    ]
                    return finalize(2, "smart-connector", f"Smart Area Route · via {best_e['label']}", chain, warning=sf_warn)

        # Tier 3: Direct 3D Vector Fallback
        return finalize(3, "direct-3d", "Direct 3D Bearing", [
            {"code": from_obj["code"], "label": from_obj["label"], "floor": from_obj["floor"], "lat": from_obj["lat"], "lon": from_obj["lon"], "category": from_obj["category"], "role": "origin"},
            {"code": target_obj["code"], "label": target_obj["label"], "floor": target_obj["floor"], "lat": target_obj["lat"], "lon": target_obj["lon"], "category": target_obj["category"], "role": "target"},
        ], warning=sf_warn)


def is_hub_input(raw: str) -> bool:
    return bool(re.search(r"[?&]hub=[^&#\s]+", str(raw or ""), flags=re.I))


def extract_fixed_plaque_from_url(raw: str) -> bool:
    return bool(re.search(r"[?&](?:p|plaque|fixed)=(?:1|true|yes)(?:[&#]|$)", str(raw or ""), flags=re.I))


def extract_accessible_from_url(raw: str) -> bool:
    return bool(re.search(r"[?&](?:a|acc|accessible|sf|stepfree)=(?:1|true|yes)(?:[&#]|$)", str(raw or ""), flags=re.I))


_ACC_DENY_RE = re.compile(
    r"(?:^|[\s\-_:/])(NO[\s\-_]?LIFT|LIFT[\s\-_]?OUT|OUT[\s\-_]?OF[\s\-_]?SERVICE|UNAVAILABLE|BROKEN|CLOSED|STAFF(?:[\s\-_]?ONLY|[\s\-_]?LIFT)?|FREIGHT|GOODS|DOCK|CARGO|LOADING|SERVICE[\s\-_]?LIFT|STAIR|STAIRS|STAIRWELL|STEPS|ESCALATOR|LADDER|TURNSTILE)(?:$|[\s\-_:/])",
    re.I,
)
_ACC_LIFT_ALLOW_RE = re.compile(r"(?:^|[\s\-_:/])(LIFT|ELEV|ELEVATOR|ASCENSEUR|AUFZUG|ASCENSOR|ASCENSORE)(?:$|[\s\-_:/])|エレベーター|लिफ्ट", re.I)
_ACC_RAMP_ALLOW_RE = re.compile(r"(?:^|[\s\-_:/])(RAMP|RAMPE|RAMPA|STEP[\s\-_]?FREE|WHEELCHAIR|PMR|ACCESSIBLE)(?:$|[\s\-_:/])", re.I)


def classify_accessibility(item: Any, max_slope_pct: float = 8.3, is_official: Optional[bool] = None, is_graph_edge: bool = False) -> Dict[str, Any]:
    obj = item if isinstance(item, dict) else {"label": str(item or "")}
    acc = obj.get("accessibility") if isinstance(obj.get("accessibility"), dict) else None
    cat = str(obj.get("category") or obj.get("type") or obj.get("kind") or "").lower()
    official = (str(obj["status"]).lower() == "official") if "status" in obj else (True if is_official is None else bool(is_official))
    text = f"{obj.get('label') or ''} {obj.get('spot') or ''} {obj.get('note') or ''}".strip()

    if obj.get("blocked") is True:
        return {"state": "blocked", "reason": "blocked", "kind": cat or "blocked", "penalty": float("inf"), "trustPenalty": float("inf"), "badge": "🚫 Blocked"}
    if acc and acc.get("status") in ("out_of_service", "restricted"):
        return {"state": "blocked", "reason": acc["status"], "kind": acc.get("kind") or cat or "lift", "penalty": float("inf"), "trustPenalty": float("inf"), "badge": "🚫 Out of Service"}
    if acc and acc.get("publicAccess") is False:
        return {"state": "blocked", "reason": "staff-only", "kind": acc.get("kind") or cat or "restricted", "penalty": float("inf"), "trustPenalty": float("inf"), "badge": "🚫 Staff / Freight Only"}
    if acc and acc.get("stepFree") is False:
        return {"state": "blocked", "reason": "not-step-free", "kind": acc.get("kind") or cat or "steps", "penalty": float("inf"), "trustPenalty": float("inf"), "badge": "🚫 Steps / Not Step-Free"}
    if acc and acc.get("maxSlopePct") is not None and float(acc["maxSlopePct"]) > max_slope_pct:
        return {"state": "blocked", "reason": "steep-slope", "kind": acc.get("kind") or "ramp", "penalty": float("inf"), "trustPenalty": float("inf"), "badge": f"🚫 Steep Ramp (>{max_slope_pct}%)"}
    if cat in ("stairs", "escalator", "dock"):
        return {"state": "blocked", "reason": cat, "kind": cat, "penalty": float("inf"), "trustPenalty": float("inf"), "badge": "🚫 Stairs / Dock"}
    if text and _ACC_DENY_RE.search(text) and not (acc and acc.get("stepFree") is True and acc.get("publicAccess") is True and acc.get("status") != "out_of_service"):
        return {"state": "blocked", "reason": "label-blocked", "kind": "blocked", "penalty": float("inf"), "trustPenalty": float("inf"), "badge": "🚫 Not Public Step-Free"}

    def k_pen(kn: str) -> float:
        kl = str(kn or "").lower()
        return 8.0 if kl == "ramp" else (45.0 if kl == "platform_lift" else (18.0 if kl in ("passenger_lift", "lift") else 0.0))

    slope_p = 10.0 if (acc and acc.get("maxSlopePct") is not None and float(acc["maxSlopePct"]) > 5.0) else 0.0
    door_p = 12.0 if (acc and acc.get("autoDoor") is False) else 0.0
    if acc and acc.get("stepFree") is True:
        kind = acc.get("kind") or ("ramp" if cat == "ramp" else ("passenger_lift" if cat == "lift" else "level_door"))
        bp = k_pen(kind) + slope_p + door_p
        if official:
            return {"state": "verified_step_free", "reason": "verified", "kind": kind, "autoDoor": acc.get("autoDoor") is not False, "penalty": bp, "trustPenalty": 0.0, "badge": "✓ Verified Step-Free"}
        return {"state": "inferred_step_free", "reason": "community-unverified", "kind": kind, "autoDoor": acc.get("autoDoor") is not False, "penalty": bp + 60.0, "trustPenalty": 60.0, "badge": "⚠ Unverified Community"}
    if is_graph_edge and official and not (acc and acc.get("stepFree") == "unknown") and cat in ("ramp", "lift", "corridor"):
        kind = (acc.get("kind") if acc else None) or ("ramp" if cat == "ramp" else ("passenger_lift" if cat == "lift" else "corridor"))
        return {"state": "verified_step_free", "reason": "official-graph", "kind": kind, "autoDoor": not (acc and acc.get("autoDoor") is False), "penalty": k_pen(kind) + slope_p + door_p, "trustPenalty": 0.0, "badge": "✓ Verified Step-Free"}
    is_lh = cat == "lift" or (bool(text) and bool(_ACC_LIFT_ALLOW_RE.search(text)))
    is_rh = cat == "ramp" or (bool(text) and bool(_ACC_RAMP_ALLOW_RE.search(text)))
    if is_lh or is_rh:
        kind = "ramp" if (is_rh and not is_lh) else "passenger_lift"
        tp = 40.0 if official else 60.0
        return {"state": "inferred_step_free", "reason": "label-inferred", "kind": kind, "autoDoor": True, "penalty": k_pen(kind) + slope_p + door_p + tp, "trustPenalty": tp, "badge": "⚠ Inferred (Unconfirmed)"}
    tp = 45.0 if official else 65.0
    return {"state": "unknown", "reason": "unconfirmed", "kind": cat or "other", "autoDoor": True, "penalty": door_p + tp, "trustPenalty": tp, "badge": "⚠ Step-Free Unconfirmed"}


def extract_movable_from_url(raw: str) -> bool:
    return bool(re.search(r"[?&](?:m|movable|parcel)=(?:1|true|yes)(?:[&#]|$)", str(raw or ""), flags=re.I))


def spoken_form(anchor_id: str, ns_s: str, ew_s: str, keypad: int, check: str, floor: str = "") -> str:
    spell = lambda s: " ".join(list(s))
    base = (
        f"{spell(anchor_id)}, {'North' if ns_s[0] == 'N' else 'South'} {spell(ns_s[1:])}, "
        f"{'East' if ew_s[0] == 'E' else 'West'} {spell(ew_s[1:])}, Spot {keypad}, Check {check}"
    )
    if not floor:
        return base
    info = parse_vertical_info(floor)
    if info:
        if info["kind"] == "height":
            return f"{base}, {info['label']}"
        if info["kind"] == "altitude":
            return f"{base}, Altitude {info['value']} meters"
        if info["value"] == 0:
            return f"{base}, Ground level U Zero"
        dir_word = "Down" if info["direction"] == "D" else "Up"
        u_word = "floor" if info["value"] == 1 else "floors"
        return f"{base}, {dir_word} {info['value']} {u_word}"
    return f"{base}, Level {spell(floor)} (confirm level)"


# Module-level default instance for convenient `import indoorstep; indoorstep.encode(...)`
_DEFAULT = IndoorStepEngine(load_default_pack=True)
encode = _DEFAULT.encode
decode = _DEFAULT.decode
validate = _DEFAULT.validate
canonicalize = _DEFAULT.canonicalize
suggest_corrections = _DEFAULT.suggest_corrections
distance_between = _DEFAULT.distance_between
navigate_3d = _DEFAULT.navigate_3d
build_route_url = _DEFAULT.build_route_url
parse_route = _DEFAULT.parse_route
reverse_breadcrumb_route = _DEFAULT.reverse_breadcrumb_route
build_hub_url = _DEFAULT.build_hub_url
parse_hub = _DEFAULT.parse_hub
classify_route_origin = _DEFAULT.classify_route_origin
optimize_multi_drop_order = _DEFAULT.optimize_multi_drop_order
compute_optimal_area_route = _DEFAULT.compute_optimal_area_route
search_cities = _DEFAULT.search_cities
nearest_place = _DEFAULT.nearest_place
load_search_pack = _DEFAULT.load_search_pack
load_search_pack_file = _DEFAULT.load_search_pack_file
get_anchor = _DEFAULT.get_anchor
get_city_count = _DEFAULT.get_city_count
get_search_place_count = _DEFAULT.get_search_place_count


def _run_conformance_tests() -> None:
    base = os.path.dirname(os.path.abspath(__file__))
    repo_root = os.path.abspath(os.path.join(base, "..", "..", ".."))
    if get_city_count() < 1000:
        js_pack = os.path.join(repo_root, "packages", "js", "indoorstep-cities.js")
        if os.path.exists(js_pack):
            _DEFAULT.load_city_pack_file(js_pack)
    vec_path = os.path.join(base, "test-vectors.json")
    if not os.path.exists(vec_path):
        vec_path = os.path.join(repo_root, "spec", "test-vectors.json")
    print(f"Running IndoorStep Python v{VERSION} conformance suite...")
    print(f"  Loaded {get_city_count():,} named places ({len(_DEFAULT.metros):,} Layer-1 metros)")

    with open(vec_path, "r", encoding="utf-8") as f:
        doc = json.load(f)

    # 1. 100% Bit-for-Bit parity against JavaScript test-vectors.json!
    for v in doc["vectors"]:
        force_grid = v["code_3m"][0] in ("0", "1")
        e = encode(v["lat"], v["lon"], force_grid=force_grid)
        assert e["code"] == v["code_3m"], f"3m mismatch on {v['name']}: py={e['code']} vs js={v['code_3m']}"
        assert e["building10m"] == v["code_10m"], f"10m mismatch on {v['name']}: py={e['building10m']} vs js={v['code_10m']}"
        assert e["privacy100m"] == v["code_100m"], f"100m mismatch on {v['name']}: py={e['privacy100m']} vs js={v['code_100m']}"
        assert e["gridCode"] == v["grid_code"], f"grid mismatch on {v['name']}: py={e['gridCode']} vs js={v['grid_code']}"
        assert abs(e["center"]["lat"] - v["decoded_lat"]) < 1e-6, f"lat mismatch on {v['name']}"
        assert abs(e["center"]["lon"] - v["decoded_lon"]) < 1e-6, f"lon mismatch on {v['name']}"
        # Also verify exact decode round-trip & idempotency
        d = decode(e["code"])
        e2 = encode(d["lat"], d["lon"], force_grid=force_grid)
        assert e2["code"] == e["code"], f"Idempotency mismatch on {v['name']}: {e['code']} -> {e2['code']}"
    print(f"  ✓ 100% bit-for-bit JS parity across all {len(doc['vectors'])} official test-vectors.json entries!")

    # 2. 2,000 Layer-1 border halo stress test (0 flips!)
    seed = 777
    flips = 0
    for i in range(2000):
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        r1 = seed / 4294967296.0
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        r2 = seed / 4294967296.0
        m = _DEFAULT.metros[i % 100]
        side = i % 4
        jitter = (r1 - 0.5) * 20.0
        along = (r2 - 0.5) * 19960.0
        d_n, d_e = [(9980 + jitter, along), (-9980 + jitter, along), (along, 9980 + jitter), (along, -9980 + jitter)][side]
        la = m["lat"] + d_n / m_per_deg_lat(m["lat"])
        lo = wrap_delta_lon(m["lon"] + d_e / m_per_deg_lon(la))
        e1 = encode(la, lo)
        d1 = decode(e1["code"])
        if encode(d1["lat"], d1["lon"])["code"] != e1["code"]:
            flips += 1
    assert flips == 0, f"Border flips detected: {flips}"
    print("  ✓ 2,000 Layer-1 border halo probes: 0 flips!")

    # 3. Zero-external-file standalone Tier-0 mode test
    solo = IndoorStepEngine(load_default_pack=False)
    assert solo.get_city_count() == 173
    assert solo.encode(48.85837, 2.29448)["code"] == encode(48.85837, 2.29448)["code"]
    print("  ✓ Zero-external-file Tier-0 embedded mode verified (173 world metros incl. 6 Nordic/Alaskan)!")

    # 4. v2.3 features: own URL parsing, canonicalize(), checked 3D floor, len-14/16 & local typo solver!
    eiffel = encode(48.85837, 2.29448)["code"]
    assert decode(f"https://indoorstep.org/{eiffel}")["code"] == eiffel
    assert decode(f"https://indoorstep.org/{eiffel}-U3")["floor"] == "U3"
    assert decode(f"https://indoorstep.org/{eiffel}")["code"] == eiffel
    assert decode(f"indoorstep.org/{eiffel}")["code"] == eiffel
    fl_chk = encode(51.54321, -0.00612, floor="U3", checked_floor=True)["code"]
    assert validate(fl_chk)["valid"] and validate(fl_chk)["floorChecked"]
    assert not validate(fl_chk.replace("-U3", "-U8"))["valid"]
    blm_alias = encode(12.9756, 77.5993, anchor_id="INBLM")["code"]
    can = canonicalize(blm_alias)
    assert (not can["isCanonical"]) and can["canonicalCode"].startswith("INBLR-")
    s1 = suggest_corrections("FRPAR-N065-W398-82", 48.85, 2.30)
    assert s1 and s1[0]["code"] == eiffel, f"Expected {eiffel} as #1 fix, got {s1}"
    s2 = suggest_corrections("FRPAZ-N055-W398-82")
    assert s2 and s2[0]["code"] == eiffel
    s3 = suggest_corrections("FRPAR-N0055-W398-82")  # len 16 extra char!
    assert s3 and s3[0]["code"] == eiffel
    s4 = suggest_corrections("FRPA-N055-W398-82")  # len 14 missing anchor char!
    assert s4 and s4[0]["code"] == eiffel
    s4b = suggest_corrections("FRPAR-N05-W398-82")  # dropped digit auto-padded -> solved!
    assert any(x["code"] == eiffel for x in s4b)
    s5 = suggest_corrections("N065-W398-82", 48.85, 2.30, 5, "FRPAR")  # 10-char local typo!
    assert s5 and s5[0]["code"] == eiffel
    assert search_cities("東京", 1)[0]["id"] == "JPTYO"
    assert search_cities("बेंगलुरु", 1)[0]["id"] == "INBLR"
    assert any("Springfield, IL" in c["name"] for c in search_cities("Springfield", 10))
    print("  ✓ v2.3 own-URL, checked 3D /F3·K, canonicalize(), local/len-14/16 typo solver & state labels verified!")
    print("\nALL PYTHON CONFORMANCE TESTS PASSED! ✓")


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help", "help"):
        print(f"IndoorStep Python Reference CLI v{VERSION} ({get_city_count():,} places loaded)")
        print("Usage: indoorstep [--test | encode <lat> <lon> | decode <code> | validate <code> | suggest <broken> [lat lon] | distance <a> <b>]")
        sys.exit(0)
    cmd = args[0].lower()
    if cmd == "--test":
        _run_conformance_tests()
    elif cmd == "encode":
        fl = args[args.index("--floor") + 1] if "--floor" in args else ""
        r = encode(float(args[1]), float(args[2]), floor=fl, force_grid=("--grid" in args))
        print(f"IndoorStep (3.33m): {r['code']}  ({r['display']})")
        print(f"10m Building:       {r['building10m']}")
        print(f"100m Privacy:       {r['privacy100m']}")
        print(f"Raw Grid (Zero-DB): {r['gridCode']}")
        print(f"Spoken:             {r['spoken']}")
    elif cmd == "decode":
        d = decode(args[1], args[2] if len(args) > 2 else None)
        print(f"IndoorStep: {d['code']} ({d['precision']})")
        print(f"GPS Center: {d['lat']:.6f}, {d['lon']:.6f}")
        print(f"Anchor:     {d['anchor']['id']} ({d['anchor']['name']})")
    elif cmd == "validate":
        v = validate(args[1], args[2] if len(args) > 2 else None)
        if v["valid"]:
            print(f"VALID ✓ ({v['canonicalAnchorId']} · {v['precision']} · {v['anchor']['name']})")
        else:
            print(f"INVALID ✗ {v['reason']}", file=sys.stderr)
            for c in v.get("corrections", []):
                print(f"  -> {c['code']}  [{c['kind']}: {c['explanation']} · {c['anchor']['name']}]", file=sys.stderr)
            sys.exit(1)
    elif cmd == "suggest":
        r_lat = float(args[2]) if len(args) > 2 else None
        r_lon = float(args[3]) if len(args) > 3 else None
        for idx, c in enumerate(suggest_corrections(args[1], r_lat, r_lon), 1):
            print(f"{idx}. {c['code']}  [{c['kind']}: {c['explanation']}]  {c['anchor']['name']} ({c['anchor']['country']})")
    elif cmd == "distance":
        d = distance_between(args[1], args[2])
        print(f"WGS84 Dist: {d['meters']:.1f} m | Bearing: {d['bearing']:.1f}° ({d['compassDirection']})")
    else:
        print(f"Unknown command: {cmd}", file=sys.stderr)
        sys.exit(1)
