// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
// Package indoorstep implements the IndoorStep v1.0 (Engine v2.4.1) open, offline,
// fixed-length (15-char) human-readable location standard with zero third-party dependencies.
//
// Bit-for-bit conformant with indoorstep.js and indoorstep Python SDK:
//   - Embedded 173-metro Tier-0 world core + loader for 39,671 canonical & 171,018 rural search packs
//   - Exact latitude-coupled WGS84 ellipsoid math & Vincenty distance (<0.5 mm)
//   - Power-of-2 Constant Meridian Global Grid (1,626,048 tiles; 0 m E-W cliff 60.5°S..60.5°N)
//   - Universal Fixed-Point Border Guard (0 idempotency flips across Layer-1 borders & tile seams)
//   - GF(32) Crockford Base-32 checksum across 3.33m, 10m, 100m privacy & optional checked 3D /F3·K
//   - O(1) Offline GF(32) typo, adjacent-swap, local-code, length-14 & length-16 recovery
package indoorstep

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const (
	Version        = "2.4.2"
	SpecVersion    = "1.0.0"
	CellM          = 10.0 / 3.0
	TileLatDeg     = 0.178
	GridRows       = 1012 // ceil(180 / 0.178)
	MetroHalfM     = 9980.0
	B32            = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	CitySafe       = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
	TotalGridTiles = 1626048
)

var (
	gf32Weights = [14]int{1, 2, 4, 8, 16, 5, 10, 20, 13, 26, 17, 7, 14, 28}
	gf32Inv     [32]int
	rowCols     [GridRows]int
	rowCum      [GridRows + 1]int

	countryAliases = map[string]string{"UK": "GB", "EN": "GB", "EL": "GR"}
	ocrPairs       = map[string]bool{
		"0O": true, "O0": true, "1I": true, "I1": true, "1L": true, "L1": true,
		"8B": true, "B8": true, "5S": true, "S5": true, "2Z": true, "Z2": true, "6G": true, "G6": true,
	}

	reTileID        = regexp.MustCompile(`^[01][0-9A-HJKMNP-TV-Z]{4}$`)
	reFormatVer     = regexp.MustCompile(`(?i)^(?:(?:https?://)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app))?/?v([1-9]\d*)/(.+)$`)
	reSelfHostVer   = regexp.MustCompile(`(?i)^https?://[^/\s]+/v([1-9]\d*)/(.+)$`)
	reSelfHostURL   = regexp.MustCompile(`(?i)^https?://[^/\s]+/(?:(?:v1|pin|p|spot|place)/)?([^\s?#]+)(?:\?[^#]*)?(?:#.*)?$`)
	rePinLead       = regexp.MustCompile(`(?i)^(?:(?:from|via)/)?(?:[0-9A-Z]{5}[-\s·.]?)?[NS][0-9OIL]{1,3}[0-9OILX]?[-\s·.]?[EW][0-9OIL]{1,3}`)
	reApiVer        = regexp.MustCompile(`(?i)^(?:encode|decode|validate|route|geocode|config|health|cities|convert|batch|canonicalize|suggest|distance|navigate|nearest)(?:[/?#]|$)`)
	reOwnURL        = regexp.MustCompile(`(?i)^(?:https?://)?(?:(?:www|go|app|map)\.)?indoorstep\.(?:org|com|app)/(?:(?:v1|pin|p|spot|place)/)?([^\s?#]+)(?:\?[^#]*)?(?:#.*)?$`)
	reQueryPin      = regexp.MustCompile(`(?i)[?&#]pin=([^&#\s]+)`)
	reQueryNote     = regexp.MustCompile(`(?i)[?&#](?:n|note|label)=([^&#]+)`)
	reQueryFacing   = regexp.MustCompile(`(?i)[?&#](?:d|dir|face|facing)=([^&#\s]+)`)
	reSpotInvalid      = regexp.MustCompile(`[^A-Z0-9\-]`)
	reSpotHealAllowed  = regexp.MustCompile(`^[A-Z0-9\s_\-]+$`)
	reSpotSepRun       = regexp.MustCompile(`[\s_\-]+`)
	reSpotCleanBad     = regexp.MustCompile(`[^A-Z0-9\-]+`)
	reSwappedSpotFloor = regexp.MustCompile(`^(.+?)-([UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$`)
	reFlatLbl          = regexp.MustCompile(`(?i)(?:^|\s+)(Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin|Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To|Map|Driver\s+1-tap\s+Sat-Nav|Note)\s*:\s*`)
	reMLUrl            = regexp.MustCompile(`(?i)https?://[^\s]+`)
	reMLNote           = regexp.MustCompile(`(?i)^Note\s*:\s*(.+)$`)
	reMLStep           = regexp.MustCompile(`(?i)^(?:Step\s+\d+|Start|From|Stop\s+\d+|Final|End|To)\s*:\s*(.+)$`)
	reMLPin            = regexp.MustCompile(`(?i)^(?:Exact\s+Delivery\s+Pin|Delivery\s+Pin|IndoorStep|Pin)\s*:\s*(.+)$`)
	reMLDashCut        = regexp.MustCompile(`\s+[—–-]\s+`)
	reMLPinDashCut     = regexp.MustCompile(`\s+[—–]\s+`)
	reMLParenNote      = regexp.MustCompile(`^(.+?)\s*\(([^()]{1,40})\)$`)
	reQueryHasNote     = regexp.MustCompile(`(?i)[?&](?:n|note|label)=`)
	reValidVert     = regexp.MustCompile(`^(?:[UD](?:\d{1,3}(?:\.5)?|\d{1,4}M)|\d{1,4}M)$`)
	reVertUD        = regexp.MustCompile(`^([UD])([0-9OIL]{1,3})(\.5)?$`)
	reVertUDM       = regexp.MustCompile(`^([UD])([0-9OIL]{1,4})M$`)
	reVertAltM      = regexp.MustCompile(`^([0-9OIL]{1,4})M$`)
	reVertSignM     = regexp.MustCompile(`^([+-])([0-9OIL]{1,4})M$`)
	reVertHM        = regexp.MustCompile(`^H([+-]?)([0-9OIL]{1,4})M?$`)
	reVertAM        = regexp.MustCompile(`^A\+?([0-9OIL]{1,4})M?$`)
	reVertSignFl    = regexp.MustCompile(`^([+-])([0-9OIL]{1,3})(\.5)?$`)
	reVertFL        = regexp.MustCompile(`^([FL])([0-9OIL]{1,3})(\.5)?$`)
	reVertB         = regexp.MustCompile(`^B([0-9OIL]{1,2})(\.5)?$`)
	reVertBare      = regexp.MustCompile(`^([0-9OIL]{1,2})(\.5)?$`)
	reExplicitChk   = regexp.MustCompile(`::([0-9A-Z])$`)
	reBeforeDotVert = regexp.MustCompile(`[-·\s](?:[UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$`)
	reHyTail        = regexp.MustCompile(`^(.+?)[-·\s]+([A-Z0-9.+]+)$`)
	reHyUD          = regexp.MustCompile(`^[UD](?:[0-9OIL]{1,3}(?:\.5)?|[0-9OIL]{1,4}M)$`)
	reHyAlias       = regexp.MustCompile(`^(?:G|G0|GO|GROUND|LG|UG|MEZZ|M1|ML|MI|[FL][0-9OIL]{1,3}(?:\.5)?|B[0-9OIL]{1,2}(?:\.5)?|H[+-]?[0-9OIL]{1,4}M?|A\+?[0-9OIL]{1,4}M?|[+-][0-9OIL]{1,4}M?)$`)
	reHyBadUD       = regexp.MustCompile(`^[UD]\d{3,}$`)
	reHySepSplit    = regexp.MustCompile(`[-·\s]+`)
	reLocalFirstSeg = regexp.MustCompile(`^[NS][0-9OIL]{1,3}$`)
	reCompactCore   = regexp.MustCompile(`^(?:[0-9A-Z]{5})?[NS][0-9OIL]{1,3}[EW][0-9OIL]{1,3}[0-9OIL][0-9A-Z]$`)
	reCompactVert   = regexp.MustCompile(`^([0-9A-Z]{5}[NS][0-9OIL]{2}[0-9OILX][EW][0-9OIL]{2}[0-9OILX][0-9OIL][0-9A-Z]|[NS][0-9OIL]{2}[0-9OILX][EW][0-9OIL]{2}[0-9OILX][0-9OIL][0-9A-Z])([UD][0-9OIL]{1,3}(?:\.5)?|[UD][0-9OIL]{1,4}M|[0-9OIL]{1,4}M)$`)
	reRoutePinStart = regexp.MustCompile(`(?i)^(?:[A-Z0-9]{5}[-\s·.]?[NS][0-9OIL]{1,3}[0-9OILX]?|[NS][0-9OIL]{1,3}[0-9OILX]?[-\s·.]?[EW][0-9OIL]{1,3})`)
	reNoteCtrl      = regexp.MustCompile(`[\x00-\x1F\x7F<>"'` + "`" + `]`)
	reSpaces        = regexp.MustCompile(`\s+`)
	reNoteURL       = regexp.MustCompile(`(?i)(?:https?://|ftp://|javascript:|www\.)`)
	reNoteDomain    = regexp.MustCompile(`(?i)(?:[a-z0-9\-]+\.(?:com|org|net|app|io|co|uk|in|de|fr|jp|gov|edu|xyz|ly|me|gg|to|info|biz|site|shop|pay|ai|dev|ru|cn|tk|cc|click|link|top|vip|pro|au|ca|eu|ch|sg|nz|br|mx|za|page|live|online|store|cloud|win|bid|zip)|\b(?:\d{1,3}\.){3}\d{1,3})\b`)
	reNotePhone     = regexp.MustCompile(`(?:\d[\s\-().]?){6,}`)
	reRouteLegStart = regexp.MustCompile(`(?i)^(?:[A-Z0-9]{5}[-\s·.]?[NS][0-9OIL]|[NS][0-9OIL])`)
	reP15           = regexp.MustCompile(`^([0-9A-Z]{5})([NS])([0-9OIL]{2})X([EW])([0-9OIL]{2})X([0O])([0-9A-Z])$`)
	reSepFull       = regexp.MustCompile(`^([0-9A-Z]{5})[\s\-·–—_]+([NS])([0-9OIL]{1,3})[\s\-·–—_]+([EW])([0-9OIL]{1,3})[\s\-·–—_]+([0-9OIL])[\s\-·–—_]*([0-9A-Z])$`)
	reSepLoc        = regexp.MustCompile(`^([NS])([0-9OIL]{1,3})[\s\-·–—_]+([EW])([0-9OIL]{1,3})[\s\-·–—_]+([0-9OIL])[\s\-·–—_]*([0-9A-Z])$`)
	reClean15       = regexp.MustCompile(`^([0-9A-Z]{5})([NS])([0-9OIL]{3})([EW])([0-9OIL]{3})([0-9OIL])([0-9A-Z])$`)
	reClean10       = regexp.MustCompile(`^([NS])([0-9OIL]{3})([EW])([0-9OIL]{3})([0-9OIL])([0-9A-Z])$`)
	reNonAlnum      = regexp.MustCompile(`[^0-9A-Z]`)
	rePackReturn    = regexp.MustCompile(`(?s)return\s*(\{.*?\});\s*\}\)\);\s*$`)
	reSolveFloor    = regexp.MustCompile(`^([UD]?)(\d{1,4})(\.5)?(M)?$`)
)

func init() {
	for a := 1; a < 32; a++ {
		for b := 1; b < 32; b++ {
			if gf32Mul(a, b) == 1 {
				gf32Inv[a] = b
				break
			}
		}
	}
	acc := 0
	for r := 0; r < GridRows; r++ {
		lat0 := math.Min(89.95, -90.0+(float64(r)+0.5)*TileLatDeg)
		cols := colsForAbsLat(math.Abs(lat0))
		rowCols[r] = cols
		rowCum[r] = acc
		acc += cols
	}
	rowCum[GridRows] = acc
}

// =========================================================================
// 1. EXACT WGS84 ELLIPSOID MATH & POWER-OF-2 GRID
// =========================================================================

func MPerDegLat(latDeg float64) float64 {
	phi := latDeg * math.Pi / 180.0
	return 111132.954 - 559.822*math.Cos(2.0*phi) + 1.175*math.Cos(4.0*phi)
}

func MPerDegLon(latDeg float64) float64 {
	phi := latDeg * math.Pi / 180.0
	v := 111412.84*math.Cos(phi) - 93.5*math.Cos(3.0*phi)
	if v < 0.001 {
		return 0.001
	}
	return v
}

func WrapDeltaLon(dLon float64) float64 {
	if math.IsNaN(dLon) || math.IsInf(dLon, 0) {
		return math.NaN()
	}
	if dLon >= -180.0 && dLon <= 180.0 {
		if dLon == 0 {
			return 0
		}
		return dLon
	}
	d := math.Mod(math.Mod(dLon+180.0, 360.0)+360.0, 360.0) - 180.0
	if d == -180.0 && dLon > 0 {
		return 180.0
	}
	if d == 0 {
		return 0
	}
	return d
}

// VincentyMeters computes exact WGS84 ellipsoidal distance (<0.5 mm).
func VincentyMeters(lat1, lon1, lat2, lon2 float64) float64 {
	if math.Abs(lat1-lat2) < 1e-12 && math.Abs(WrapDeltaLon(lon2-lon1)) < 1e-12 {
		return 0
	}
	const a = 6378137.0
	const f = 1.0 / 298.257223563
	const b = a * (1.0 - f)
	phi1, phi2 := lat1*math.Pi/180.0, lat2*math.Pi/180.0
	L := WrapDeltaLon(lon2-lon1) * math.Pi / 180.0
	U1 := math.Atan((1.0 - f) * math.Tan(phi1))
	U2 := math.Atan((1.0 - f) * math.Tan(phi2))
	sinU1, cosU1 := math.Sin(U1), math.Cos(U1)
	sinU2, cosU2 := math.Sin(U2), math.Cos(U2)
	lam := L
	for iter := 0; iter < 50; iter++ {
		sinLam, cosLam := math.Sin(lam), math.Cos(lam)
		sinSig := math.Hypot(cosU2*sinLam, cosU1*sinU2-sinU1*cosU2*cosLam)
		cosSig := sinU1*sinU2 + cosU1*cosU2*cosLam
		if sinSig == 0 {
			if cosSig >= 0 {
				return 0
			}
			break
		}
		sig := math.Atan2(sinSig, cosSig)
		sinAlp := cosU1 * cosU2 * sinLam / sinSig
		cos2Alp := 1.0 - sinAlp*sinAlp
		cos2SigM := 0.0
		if cos2Alp != 0 {
			cos2SigM = cosSig - 2.0*sinU1*sinU2/cos2Alp
		}
		C := (f / 16.0) * cos2Alp * (4.0 + f*(4.0-3.0*cos2Alp))
		lamP := lam
		lam = L + (1.0-C)*f*sinAlp*(sig+C*sinSig*(cos2SigM+C*cosSig*(-1.0+2.0*cos2SigM*cos2SigM)))
		if math.Abs(lam-lamP) <= 1e-11 {
			u2 := cos2Alp * (a*a - b*b) / (b * b)
			A := 1.0 + (u2/16384.0)*(4096.0+u2*(-768.0+u2*(320.0-175.0*u2)))
			B := (u2 / 1024.0) * (256.0 + u2*(-128.0+u2*(74.0-47.0*u2)))
			dSig := B * sinSig * (cos2SigM + (B/4.0)*(cosSig*(-1.0+2.0*cos2SigM*cos2SigM)-(B/6.0)*cos2SigM*(-3.0+4.0*sinSig*sinSig)*(-3.0+4.0*cos2SigM*cos2SigM)))
			return b * A * (sig - dSig)
		}
	}
	const R = 6371008.8
	dp := phi2 - phi1
	h := math.Sin(dp/2)*math.Sin(dp/2) + math.Cos(phi1)*math.Cos(phi2)*math.Sin(L/2)*math.Sin(L/2)
	if h < 0 {
		h = 0
	} else if h > 1 {
		h = 1
	}
	return 2.0 * R * math.Atan2(math.Sqrt(h), math.Sqrt(1.0-h))
}

func colsForAbsLat(absLat float64) int {
	switch {
	case absLat < 60.5:
		return 2048
	case absLat < 76.0:
		return 1024
	case absLat < 83.2:
		return 512
	case absLat < 86.7:
		return 256
	case absLat < 88.5:
		return 128
	default:
		return 64
	}
}

func EncodeTileID(tileIdx int) string {
	hi := tileIdx / 1048576
	rem := tileIdx % 1048576
	buf := [5]byte{byte('0' + hi)}
	for i := 4; i >= 1; i-- {
		buf[i] = B32[rem%32]
		rem /= 32
	}
	return string(buf[:])
}

func DecodeTileIDToIdx(tid string) int {
	if !reTileID.MatchString(tid) {
		return -1
	}
	hi := int(tid[0] - '0')
	rem := 0
	for i := 1; i < 5; i++ {
		v := strings.IndexByte(B32, tid[i])
		if v < 0 {
			return -1
		}
		rem = rem*32 + v
	}
	idx := hi*1048576 + rem
	if idx >= TotalGridTiles {
		return -1
	}
	return idx
}

func TileIdxForLatLon(lat, lon float64) int {
	cLat := math.Max(-89.995, math.Min(89.995, lat))
	nLon := math.Mod(math.Mod(lon+180.0, 360.0)+360.0, 360.0)
	r := int(math.Floor((cLat + 90.0) / TileLatDeg))
	if r < 0 {
		r = 0
	} else if r >= GridRows {
		r = GridRows - 1
	}
	cols := rowCols[r]
	c := int(math.Floor((nLon / 360.0) * float64(cols)))
	if c < 0 {
		c = 0
	} else if c >= cols {
		c = cols - 1
	}
	return rowCum[r] + c
}

func tileIdxToLatLon(tileIdx int) (float64, float64) {
	lo, hi := 0, GridRows-1
	for lo <= hi {
		mid := (lo + hi) >> 1
		if tileIdx < rowCum[mid] {
			hi = mid - 1
		} else if tileIdx >= rowCum[mid+1] {
			lo = mid + 1
		} else {
			lo = mid
			break
		}
	}
	r := lo
	c := tileIdx - rowCum[r]
	lat0 := math.Min(89.95, -90.0+(float64(r)+0.5)*TileLatDeg)
	lon0 := -180.0 + (float64(c)+0.5)*(360.0/float64(rowCols[r]))
	return lat0, lon0
}

// =========================================================================
// 2. GF(32) CROCKFORD BASE-32 CHECKSUMS
// =========================================================================

func gf32Mul(a, b int) int {
	p, x, y := 0, a, b
	for i := 0; i < 5; i++ {
		if (y & 1) != 0 {
			p ^= x
		}
		hi := x & 16
		x = (x << 1) & 31
		if hi != 0 {
			x ^= 5
		}
		y >>= 1
	}
	return p
}

func CalcCheckChar(core14 string) (byte, bool) {
	s := strings.ToUpper(core14)
	if len(s) != 14 {
		return 0, false
	}
	isCity := s[0] >= 'A' && s[0] <= 'Z'
	isGrid := s[0] == '0' || s[0] == '1'
	if !isCity && !isGrid {
		return 0, false
	}
	acc := 0
	for i := 0; i < 14; i++ {
		var v int
		if i < 5 && isCity {
			v = strings.IndexByte(CitySafe, s[i])
		} else {
			v = strings.IndexByte(B32, s[i])
		}
		if v < 0 {
			return 0, false
		}
		acc ^= gf32Mul(v, gf32Weights[i])
	}
	return B32[acc], true
}

const (
	FormatVersion = 1
	MaxRouteStops = 50
)

func DetectFormatVersion(input string) (int, string, bool) {
	raw := strings.TrimSpace(input)
	if raw == "" || len(raw) > 65536 {
		return 0, "", false
	}
	if m := reFormatVer.FindStringSubmatch(raw); m != nil {
		if reApiVer.MatchString(m[2]) {
			return 0, "", false
		}
		v, err := strconv.Atoi(m[1])
		if err != nil {
			return 0, "", false
		}
		return v, m[2], true
	}
	if m := reSelfHostVer.FindStringSubmatch(raw); m != nil && rePinLead.MatchString(m[2]) {
		v, err := strconv.Atoi(m[1])
		if err != nil {
			return 0, "", false
		}
		return v, m[2], true
	}
	return 0, "", false
}

func FormatVerticalSuffix(floor, spot, floorCheck string, useChecked bool) string {
	var sb strings.Builder
	if floor != "" {
		sb.WriteByte('-')
		sb.WriteString(floor)
	}
	if spot != "" {
		sb.WriteByte(':')
		sb.WriteString(spot)
	}
	if useChecked && floorCheck != "" && (floor != "" || spot != "") {
		sb.WriteString("::")
		sb.WriteString(floorCheck)
	}
	return sb.String()
}

func CalcFloorSpotCheckChar(core14, floor, spot string) (byte, bool) {
	baseChk, ok := CalcCheckChar(core14)
	fl := NormalizeVertical(floor)
	sp := NormalizeSpot(spot)
	if !ok || (fl == "" && sp == "") {
		return 0, false
	}
	payload := fl
	if sp != "" {
		payload += ":" + sp
	}
	acc := strings.IndexByte(B32, baseChk)
	for i := 0; i < len(payload); i++ {
		ch := payload[i]
		v := strings.IndexByte(B32, ch)
		if v < 0 {
			switch ch {
			case '+':
				v = 29
			case '-':
				v = 30
			case '.':
				v = 27
			case '/', ':':
				v = 28
			default:
				v = int(ch) & 31
			}
		}
		acc ^= gf32Mul(v, gf32Weights[(i+5)%14])
	}
	return B32[acc], true
}

func CalcFloorCheckChar(core14, floor string) (byte, bool) {
	return CalcFloorSpotCheckChar(core14, floor, "")
}

func NormalizeSpot(s string) string {
	raw := strings.ToUpper(strings.TrimSpace(s))
	if raw == "" || len(raw) > 12 || reSpotInvalid.MatchString(raw) {
		return ""
	}
	return strings.Trim(raw, "-")
}

func NormalizeVertical(v string) string {
	raw := strings.TrimPrefix(strings.ToUpper(strings.TrimSpace(v)), "/")
	if raw == "" {
		return ""
	}
	switch raw {
	case "G", "G0", "GO", "GROUND", "0", "O":
		return "U0"
	case "LG":
		return "D0.5"
	case "UG", "M1", "ML", "MI", "MEZZ":
		return "U0.5"
	}
	if m := reVertUD.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		if m[1] == "D" && n == 0 && m[3] == "" {
			return "U0"
		}
		if (m[1] == "U" && n <= 199) || (m[1] == "D" && n <= 99) {
			return fmt.Sprintf("%s%d%s", m[1], n, m[3])
		}
	}
	if m := reVertUDM.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		return fmt.Sprintf("%s%dM", m[1], n)
	}
	if m := reVertAltM.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[1]))
		return fmt.Sprintf("%dM", n)
	}
	if m := reVertSignM.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		dir := "U"
		if m[1] == "-" {
			dir = "D"
		}
		return fmt.Sprintf("%s%dM", dir, n)
	}
	if m := reVertHM.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		dir := "U"
		if m[1] == "-" {
			dir = "D"
		}
		return fmt.Sprintf("%s%dM", dir, n)
	}
	if m := reVertAM.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[1]))
		return fmt.Sprintf("%dM", n)
	}
	if m := reVertSignFl.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		if n == 0 && m[3] == "" {
			return "U0"
		}
		dir := "U"
		if m[1] == "-" {
			dir = "D"
		}
		return fmt.Sprintf("%s%d%s", dir, n, m[3])
	}
	if m := reVertFL.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		return fmt.Sprintf("U%d%s", n, m[3])
	}
	if m := reVertB.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[1]))
		return fmt.Sprintf("D%d%s", n, m[2])
	}
	if m := reVertBare.FindStringSubmatch(raw); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[1]))
		return fmt.Sprintf("U%d%s", n, m[2])
	}
	return ""
}

func IsValidVertical(v string) bool {
	return reValidVert.MatchString(v)
}

type VerticalInfo struct {
	Raw         string
	Kind        string // "floor", "height", "altitude"
	Direction   string // "U", "D", "A"
	Value       float64
	SignedValue float64
	Label       string
}

func ParseVerticalInfo(v string) (VerticalInfo, bool) {
	norm := NormalizeVertical(v)
	if norm == "" {
		return VerticalInfo{}, false
	}
	if m := reVertUDM.FindStringSubmatch(norm); m != nil {
		n, _ := strconv.Atoi(m[2])
		signed := float64(n)
		dirLbl := "Up "
		if m[1] == "D" {
			signed = -signed
			dirLbl = "Down "
		}
		return VerticalInfo{Raw: norm, Kind: "height", Direction: m[1], Value: float64(n), SignedValue: signed, Label: fmt.Sprintf("%s%d m", dirLbl, n)}, true
	}
	if m := reVertAltM.FindStringSubmatch(norm); m != nil {
		n, _ := strconv.Atoi(m[1])
		return VerticalInfo{Raw: norm, Kind: "altitude", Direction: "A", Value: float64(n), SignedValue: float64(n), Label: fmt.Sprintf("%d m elevation", n)}, true
	}
	if m := reVertUD.FindStringSubmatch(norm); m != nil {
		val, _ := strconv.ParseFloat(m[2]+m[3], 64)
		if val == 0 {
			return VerticalInfo{Raw: "U0", Kind: "floor", Direction: "U", Value: 0, SignedValue: 0, Label: "Ground (U0)"}, true
		}
		signed := val
		dirLbl := "Up "
		if m[1] == "D" {
			signed = -val
			dirLbl = "Down "
		}
		unit := "floors"
		if val == 1 {
			unit = "floor"
		}
		vStr := strconv.FormatFloat(val, 'f', -1, 64)
		return VerticalInfo{Raw: norm, Kind: "floor", Direction: m[1], Value: val, SignedValue: signed, Label: fmt.Sprintf("%s%s %s", dirLbl, vStr, unit)}, true
	}
	return VerticalInfo{}, false
}

type verticalTail struct {
	main             string
	floor            string
	spot             string
	floorCheck       byte
	validTail        bool
	invalidSpot      bool
	rawSpot          string
	swappedFloorSpot bool
	healedSpot       bool
}

func splitVerticalTail(rawUpper string) verticalTail {
	main := strings.TrimSpace(rawUpper)
	if strings.IndexByte(main, '/') >= 0 {
		return verticalTail{main: main, validTail: false}
	}

	// Canonical v1 slash-free form: PIN[-VERT][:SPOT][::CHK]
	var flChk byte
	spot := ""
	floor := ""
	swappedFloorSpot := false
	healedSpot := false

	if loc := reExplicitChk.FindStringSubmatchIndex(main); loc != nil {
		flChk = normalizeCheckChar(main[loc[2]])
		main = strings.TrimSpace(main[:loc[0]])
	}

	if colonIdx := strings.IndexByte(main, ':'); colonIdx >= 0 {
		spRaw := strings.TrimSpace(main[colonIdx+1:])
		main = strings.TrimSpace(main[:colonIdx])

		// Forgiving: swapped :SIGN-FLOOR (e.g. :FLAT402-U4 -> -U4:FLAT402) when main has no floor yet
		if sw := reSwappedSpotFloor.FindStringSubmatch(spRaw); sw != nil && !reBeforeDotVert.MatchString(main) {
			if candFl := NormalizeVertical(sw[2]); candFl != "" && IsValidVertical(candFl) {
				floor = candFl
				spRaw = strings.TrimSpace(sw[1])
				swappedFloorSpot = true
			}
		}

		spot = NormalizeSpot(spRaw)
		if spot == "" {
			if spRaw != "" && reSpotHealAllowed.MatchString(spRaw) {
				if hTry := NormalizeSpot(strings.Trim(reSpotSepRun.ReplaceAllString(spRaw, "-"), "-")); hTry != "" {
					spot = hTry
					healedSpot = true
				}
			}
			if spot == "" {
				return verticalTail{main: main, floor: floor, validTail: false, invalidSpot: true, rawSpot: spRaw}
			}
		}
	}

	if floor == "" {
		if m := reHyTail.FindStringSubmatch(main); m != nil {
			prefix := strings.TrimSpace(m[1])
			lastTok := strings.TrimSpace(m[2])
			prefLen := len(reNonAlnum.ReplaceAllString(prefix, ""))
			rawSegs := reHySepSplit.Split(prefix, -1)
			var prefSegs []string
			for _, sg := range rawSegs {
				if sg != "" {
					prefSegs = append(prefSegs, sg)
				}
			}
			prefHasCompleteCore := len(prefSegs) >= 4 ||
				(len(prefSegs) == 3 && reLocalFirstSeg.MatchString(prefSegs[0])) ||
				(len(prefSegs) == 1 && reCompactCore.MatchString(prefSegs[0]))
			isUD := prefHasCompleteCore && reHyUD.MatchString(lastTok)
			isAltM := prefHasCompleteCore && reVertAltM.MatchString(lastTok) && (prefLen >= 14 || prefLen == 10 || (prefLen >= 12 && len(lastTok) >= 3))
			isAlias := prefHasCompleteCore && (prefLen == 15 || prefLen == 10) && reHyAlias.MatchString(lastTok)
			if isUD || isAltM || isAlias {
				nf := NormalizeVertical(lastTok)
				if nf == "" || !IsValidVertical(nf) {
					return verticalTail{main: prefix, spot: spot, validTail: false}
				}
				floor = nf
				main = prefix
			} else if prefHasCompleteCore && reHyBadUD.MatchString(lastTok) && (prefLen == 15 || prefLen == 10) {
				return verticalTail{main: prefix, spot: spot, validTail: false}
			}
		} else if m := reCompactVert.FindStringSubmatch(main); m != nil {
			nf := NormalizeVertical(m[2])
			if nf == "" || !IsValidVertical(nf) {
				return verticalTail{main: m[1], spot: spot, validTail: false}
			}
			floor = nf
			main = m[1]
		}
	}

	if flChk != 0 && floor == "" && spot == "" {
		return verticalTail{main: main, validTail: false}
	}
	return verticalTail{
		main: main, floor: floor, spot: spot, floorCheck: flChk, validTail: true,
		swappedFloorSpot: swappedFloorSpot, healedSpot: healedSpot,
	}
}

// NormalizeMultilineInput forgivingly parses pasted multi-line or single-line flattened WhatsApp/Delivery blocks
// ("Step 1: ...\nFinal: ...\nNote: ...", "Exact Delivery Pin: ...\nVia: ...", bare multi-line pins).
func NormalizeMultilineInput(input string) string {
	raw := strings.TrimSpace(input)
	if raw == "" || len(raw) > 65536 {
		return raw
	}
	hasNL := strings.ContainsAny(raw, "\r\n")
	matches := reFlatLbl.FindAllStringSubmatchIndex(raw, -1)
	if !hasNL && len(matches) == 0 {
		return raw
	}

	var splitPts []int
	for _, m := range matches {
		if m[0] == 0 {
			continue
		}
		lbl := strings.ToLower(strings.TrimSpace(raw[m[2]:m[3]]))
		after := strings.TrimSpace(raw[m[1]:])
		if lbl == "note" {
			splitPts = append(splitPts, m[0])
		} else if lbl == "map" || strings.HasPrefix(lbl, "driver") {
			al := strings.ToLower(after)
			if strings.HasPrefix(al, "http://") || strings.HasPrefix(al, "https://") {
				splitPts = append(splitPts, m[0])
			}
		} else if reRoutePinStart.MatchString(after) {
			splitPts = append(splitPts, m[0])
		}
	}
	expanded := raw
	if len(splitPts) > 0 {
		var sb strings.Builder
		prev := 0
		for _, pt := range splitPts {
			sb.WriteString(raw[prev:pt])
			sb.WriteByte('\n')
			prev = pt
		}
		sb.WriteString(raw[prev:])
		expanded = sb.String()
	}

	rawLines := strings.Split(strings.ReplaceAll(expanded, "\r\n", "\n"), "\n")
	urlFound := ""
	noteVal := ""
	var orderedStops []string
	singlePin := ""
	var barePins []string

	for _, rln := range rawLines {
		ln := strings.TrimSpace(rln)
		if ln == "" {
			continue
		}
		if um := reMLUrl.FindString(ln); um != "" && ExtractFromURL(um) != "" {
			urlFound = strings.TrimRight(um, ".,;!?)")
			continue
		}
		if nm := reMLNote.FindStringSubmatch(ln); nm != nil && nm[1] != "" {
			nv := strings.Trim(strings.TrimSpace(nm[1]), "\"'")
			noteVal = SanitizeNote(nv)
			continue
		}
		if sm := reMLStep.FindStringSubmatch(ln); sm != nil && sm[1] != "" {
			val := strings.TrimSpace(sm[1])
			if loc := reMLDashCut.FindStringIndex(val); loc != nil {
				val = strings.TrimSpace(val[:loc[0]])
			}
			if reRoutePinStart.MatchString(val) {
				orderedStops = append(orderedStops, val)
				continue
			}
		}
		if pm := reMLPin.FindStringSubmatch(ln); pm != nil && pm[1] != "" {
			pv := strings.TrimSpace(pm[1])
			if loc := reMLPinDashCut.FindStringIndex(pv); loc != nil {
				pv = strings.TrimSpace(pv[:loc[0]])
			}
			if pn := reMLParenNote.FindStringSubmatch(pv); pn != nil && reRoutePinStart.MatchString(strings.TrimSpace(pn[1])) {
				pv = strings.TrimSpace(pn[1])
				if noteVal == "" {
					noteVal = SanitizeNote(pn[2])
				}
			}
			if reRoutePinStart.MatchString(pv) {
				singlePin = pv
				continue
			}
		}
		if reRoutePinStart.MatchString(ln) {
			barePins = append(barePins, ln)
		}
	}

	withNote := func(s string) string {
		if noteVal == "" || reQueryHasNote.MatchString(s) {
			return s
		}
		sep := "?"
		if strings.Contains(s, "?") {
			sep = "&"
		}
		return s + sep + "n=" + url.QueryEscape(noteVal)
	}

	if urlFound != "" {
		return withNote(urlFound)
	}
	if len(orderedStops) >= 2 {
		return withNote(strings.Join(orderedStops, " -> "))
	}
	if len(barePins) >= 2 {
		return withNote(strings.Join(barePins, " -> "))
	}
	if singlePin != "" {
		return withNote(singlePin)
	}
	if len(orderedStops) == 1 {
		return withNote(orderedStops[0])
	}
	return raw
}

type NoteValidation struct {
	OK     bool
	Text   string
	Reason string
}

func ValidateNote(raw string) NoteValidation {
	for _, r := range raw {
		if r == '\u200E' || r == '\u200F' || (r >= '\u202A' && r <= '\u202E') || (r >= '\u2066' && r <= '\u2069') {
			return NoteValidation{OK: false, Reason: "Bidirectional override characters are blocked in plaque notes for anti-spoofing safety."}
		}
	}
	noZW := strings.Map(func(r rune) rune {
		if r == '\u200B' || r == '\u200C' || r == '\u200D' || r == '\uFEFF' {
			return -1
		}
		return r
	}, raw)
	s := strings.TrimSpace(reSpaces.ReplaceAllString(reNoteCtrl.ReplaceAllString(noZW, " "), " "))
	if s == "" {
		return NoteValidation{OK: true}
	}
	probe := strings.Map(func(r rune) rune {
		switch r {
		case '\uFF0E', '\u3002', '\uFF61', '\uFE52':
			return '.'
		case '\uFF0F':
			return '/'
		}
		return r
	}, s)
	if reNoteURL.MatchString(probe) {
		return NoteValidation{OK: false, Reason: "Links/URLs are blocked in plaque notes for anti-phishing safety."}
	}
	if reNoteDomain.MatchString(probe) {
		return NoteValidation{OK: false, Reason: "Web domains are blocked in plaque notes for anti-phishing safety."}
	}
	if strings.ContainsRune(probe, '@') {
		return NoteValidation{OK: false, Reason: "Email addresses & handles (@) are blocked in plaque notes."}
	}
	if reNotePhone.MatchString(probe) {
		return NoteValidation{OK: false, Reason: "Phone numbers (6+ digits) are blocked in plaque notes for anti-scam safety."}
	}
	runes := []rune(s)
	if len(runes) > 40 {
		s = strings.TrimSpace(string(runes[:40]))
	}
	return NoteValidation{OK: true, Text: s}
}

func SanitizeNote(raw string) string {
	r := ValidateNote(raw)
	if !r.OK {
		return ""
	}
	return r.Text
}

func ExtractNoteFromURL(input string) string {
	raw := strings.TrimSpace(input)
	if raw == "" || len(raw) > 65536 {
		return ""
	}
	m := reQueryNote.FindStringSubmatch(raw)
	if m == nil || m[1] == "" {
		return ""
	}
	if dec, err := url.QueryUnescape(m[1]); err == nil {
		return SanitizeNote(dec)
	}
	return SanitizeNote(strings.ReplaceAll(m[1], "+", " "))
}

func ExtractFacingFromURL(input string) string {
	raw := strings.TrimSpace(input)
	if raw == "" || len(raw) > 65536 {
		return ""
	}
	m := reQueryFacing.FindStringSubmatch(raw)
	if m == nil || m[1] == "" {
		return ""
	}
	fc := strings.ToUpper(strings.TrimSpace(m[1]))
	if dec, err := url.QueryUnescape(m[1]); err == nil {
		fc = strings.ToUpper(strings.TrimSpace(dec))
	}
	switch fc {
	case "N", "NE", "E", "SE", "S", "SW", "W", "NW":
		return fc
	}
	return ""
}

var natoAlphabet = map[byte]string{
	'A': "Alfa", 'B': "Bravo", 'C': "Charlie", 'D': "Delta", 'E': "Echo", 'F': "Foxtrot",
	'G': "Golf", 'H': "Hotel", 'I': "India", 'J': "Juliett", 'K': "Kilo", 'L': "Lima",
	'M': "Mike", 'N': "November", 'O': "Oscar", 'P': "Papa", 'Q': "Quebec", 'R': "Romeo",
	'S': "Sierra", 'T': "Tango", 'U': "Uniform", 'V': "Victor", 'W': "Whiskey",
	'X': "X-ray", 'Y': "Yankee", 'Z': "Zulu",
	'0': "Zero", '1': "One", '2': "Two", '3': "Three", '4': "Four",
	'5': "Five", '6': "Six", '7': "Seven", '8': "Eight", '9': "Nine",
	'+': "Plus", '-': "Minus",
}

func natoSpell(s string) string {
	up := strings.ToUpper(s)
	parts := make([]string, 0, len(up))
	for i := 0; i < len(up); i++ {
		if w, ok := natoAlphabet[up[i]]; ok {
			parts = append(parts, w)
		} else {
			parts = append(parts, string(up[i]))
		}
	}
	return strings.Join(parts, " ")
}

func ToNato(code string, speech bool) string {
	sep := " · "
	if speech {
		sep = ", "
	}
	raw := strings.ToUpper(strings.TrimSpace(code))
	if raw == "" {
		return ""
	}
	normArrow := strings.ReplaceAll(raw, "→", "->")
	if strings.Contains(normArrow, "->") {
		rawParts := strings.Split(normArrow, "->")
		var out []string
		for _, p := range rawParts {
			if tp := strings.TrimSpace(p); tp != "" {
				out = append(out, ToNato(tp, speech))
			}
		}
		return strings.Join(out, sep+"To"+sep)
	}
	tail := splitVerticalTail(raw)
	mainPart := reSpaces.ReplaceAllString(tail.main, "")
	var groups []string
	var segs []string
	for _, sg := range strings.Split(mainPart, "-") {
		if sg != "" {
			segs = append(segs, sg)
		}
	}
	if len(segs) >= 3 {
		for _, sg := range segs {
			groups = append(groups, natoSpell(strings.ReplaceAll(sg, "·", "")))
		}
	} else {
		compact := reNonAlnum.ReplaceAllString(mainPart, "")
		if len(compact) == 15 {
			groups = append(groups, natoSpell(compact[:5]), natoSpell(compact[5:9]), natoSpell(compact[9:13]), natoSpell(compact[13:15]))
		} else if len(compact) == 10 {
			groups = append(groups, natoSpell(compact[:4]), natoSpell(compact[4:8]), natoSpell(compact[8:10]))
		} else {
			groups = append(groups, natoSpell(compact))
		}
	}
	spellTok := func(sg string) string {
		words := make([]string, 0, len(sg))
		for i := 0; i < len(sg); i++ {
			switch sg[i] {
			case '.':
				words = append(words, "Point")
			case '-':
				words = append(words, "Dash")
			default:
				if w, ok := natoAlphabet[sg[i]]; ok {
					words = append(words, w)
				} else {
					words = append(words, string(sg[i]))
				}
			}
		}
		return strings.Join(words, " ")
	}
	if tail.floor != "" {
		groups = append(groups, spellTok(tail.floor))
	}
	if tail.spot != "" {
		groups = append(groups, "Label "+spellTok(tail.spot))
	}
	if tail.floorCheck != 0 {
		groups = append(groups, "Check "+natoSpell(string(tail.floorCheck)))
	}
	return strings.Join(groups, sep)
}

func BuildShareURL(code string, fullDomain bool, note, facing string) string {
	cleanCode := strings.TrimSpace(code)
	base := "https://indoorstep.org/" + cleanCode
	if fullDomain {
		base = "https://indoorstep.org/" + cleanCode
	}
	var params []string
	if sn := SanitizeNote(note); sn != "" {
		params = append(params, "n="+url.QueryEscape(sn))
	}
	fc := strings.ToUpper(strings.TrimSpace(facing))
	switch fc {
	case "N", "NE", "E", "SE", "S", "SW", "W", "NW":
		params = append(params, "d="+fc)
	}
	if len(params) > 0 {
		return base + "?" + strings.Join(params, "&")
	}
	return base
}

func ExtractFromURL(input string) string {
	raw := strings.TrimSpace(input)
	if raw == "" || len(raw) > 65536 {
		return ""
	}
	if ver, rest, ok := DetectFormatVersion(raw); ok {
		if ver > FormatVersion {
			return ""
		}
		if !reOwnURL.MatchString(raw) {
			p := strings.SplitN(strings.SplitN(rest, "?", 2)[0], "#", 2)[0]
			if dec, err := url.PathUnescape(p); err == nil {
				return strings.TrimRight(dec, "/")
			}
			return strings.TrimRight(p, "/")
		}
	}
	if m := reOwnURL.FindStringSubmatch(raw); m != nil && m[1] != "" {
		if dec, err := url.PathUnescape(m[1]); err == nil {
			return strings.TrimRight(dec, "/")
		}
		return strings.TrimRight(m[1], "/")
	}
	if m := reSelfHostURL.FindStringSubmatch(raw); m != nil && m[1] != "" {
		cand := m[1]
		if dec, err := url.PathUnescape(m[1]); err == nil {
			cand = dec
		}
		cand = strings.TrimRight(cand, "/")
		if rePinLead.MatchString(cand) {
			return cand
		}
	}
	if m := reQueryPin.FindStringSubmatch(raw); m != nil && m[1] != "" {
		if dec, err := url.QueryUnescape(m[1]); err == nil {
			return dec
		}
		return m[1]
	}
	return ""
}

func normalizeDigits(s string) string {
	r := strings.NewReplacer("O", "0", "I", "1", "L", "1")
	return r.Replace(s)
}

func normalizeCheckChar(ch byte) byte {
	switch ch {
	case 'O':
		return '0'
	case 'I', 'L':
		return '1'
	case 'U':
		return 'V'
	default:
		return ch
	}
}

// =========================================================================
// 3. DATA TYPES & ENGINE
// =========================================================================

type Anchor struct {
	ID      string
	TileID  string
	TileIdx int
	Name    string
	Country string
	Lat     float64
	Lon     float64
	Type    string // "metro", "city", "grid"
}

type EncodeOptions struct {
	Floor        string
	Spot         string
	CheckedFloor bool
	ForceGrid    bool
	AnchorID     string
}

type EncodeResult struct {
	Code             string
	URLCode          string
	CheckedFloorCode string
	Compact          string
	GridCode         string
	Building10m      string
	Privacy100m      string
	Floor            string
	Spot             string
	FloorInfo        *VerticalInfo
	FloorCheck       string
	FloorChecked     bool
	NatoSpoken       string
	ShareURL         string
	FullShareURL     string
	GoogleMapsURL    string
	AppleMapsURL     string
	IsCanonical      bool
	Anchor           Anchor
	Lat              float64
	Lon              float64
}

type DecodeResult struct {
	Code          string
	URLCode       string
	CanonicalCode string
	IsCanonical   bool
	Precision     string
	Lat           float64
	Lon           float64
	Floor         string
	Spot          string
	FloorInfo     *VerticalInfo
	FloorCheck    string
	FloorChecked  bool
	Anchor        Anchor
}

type Navigate3DResult struct {
	From               DecodeResult
	To                 DecodeResult
	Arrived            bool
	HorizontalMeters   float64
	Bearing            float64
	Cardinal           string
	CardinalName       string
	DeltaN             float64
	DeltaE             float64
	StepsEstimate      int
	VerticalAction     string // "same", "up", "down", "info"
	VerticalDelta      float64
	VerticalUnit       string // "floors", "meters"
	VerticalHeadline   string
	VerticalDetail     string
	HorizontalHeadline string
	TargetSign         string
}

type RouteResult struct {
	OK            bool
	RouteKind     string // Unified chronological "chain"
	OriginMode    string // "gps" (default live GPS) or "step1" (wall plaque ?p=1 or ?d=)
	Movable       bool   // true when ?m=1 explicit movable shipping label flag is set
	Plaque        bool   // true when ?p=1 fixed plaque or ?d= wall facing is set
	AllSameAnchor bool
	RouteCode     string
	RoutePath     string
	RouteLines    []string
	ShareURL      string
	FullShareURL  string
	HasVia        bool
	Note          string
	Facing        string
	From          DecodeResult
	Via           *DecodeResult
	Vias          []DecodeResult
	Waypoints     []DecodeResult
	To            DecodeResult
	Stops         []DecodeResult
	Nav           *Navigate3DResult
	Legs          []Navigate3DResult
	TotalMeters   float64
	TotalSteps    int
}

type ValidationResult struct {
	Valid                     bool
	UnsupportedVersion        int
	Reason                    string
	Anchor                    *Anchor
	Precision                 string
	FloorChecked              bool
	InvalidSpot               bool
	SwappedFloorSpot          bool
	HealedSpot                bool
	PossibleDroppedCheckColon bool
	CheckedHint               string
	ExpectedCheck             string
	GivenCheck                string
	Corrections               []Correction
}

type Correction struct {
	Code        string
	Kind        string
	Pos         int
	Explanation string
	Lat         float64
	Lon         float64
	DistanceM   float64
	HasDist     bool
	Anchor      Anchor
	score       int
	gpsScore    int
}

type CityPack struct {
	V int    `json:"v"`
	M string `json:"m"`
	D string `json:"d"`
	T string `json:"t"`
	N string `json:"n"`
}

type SearchPack struct {
	V int    `json:"v"`
	P string `json:"p"`
	N string `json:"n"`
}

type searchPlace struct {
	cc, name, admin1, low string
	lat, lon              float64
}

type NearestPlaceResult struct {
	Name             string
	Admin1           string
	Country          string
	Lat              float64
	Lon              float64
	DistanceM        float64
	Bearing          float64
	CompassDirection string
	Source           string
	Summary          string
}

type bucketKey struct{ lat, lon int }

type Engine struct {
	Metros        []Anchor
	metroByID     map[string]Anchor
	metroBuckets  map[bucketKey][]Anchor
	l2Lines       []string
	l2AliasToIdx  map[string]int
	l2TileToIdx   map[int]int
	nativeAliases map[string]string
	spPlaces      []searchPlace
	spByCh        map[byte][]int
	spBuckets     map[bucketKey][]int
	spNative      map[string]int
}

var coreNativeAliases = map[string]string{
	"東京": "JPTYO", "大阪": "JPOSA", "京都": "JPKYO", "横浜": "JPYOK",
	"दिल्ली": "INDEL", "बेंगलुरु": "INBLR", "ಬೆಂಗಳೂರು": "INBLR", "मुंबई": "INBOM",
	"चेन्नई": "INMAA", "சென்னை": "INMAA", "हैदराबाद": "INHYD", "హైదరాబాద్": "INHYD",
	"कोलकाता": "INCCU", "কলকাতা": "INCCU", "कोच्चि": "INCOK", "കൊച്ചി": "INCOK",
	"القاهرة": "EGCAI", "دبي": "AEDXB", "الرياض": "SARUH", "القدس": "ILJER",
	"서울": "KRSEL", "부산": "KRPUS", "北京": "CNBJS", "上海": "CNSHA", "香港": "HKHKG",
	"Москва": "RUMOS", "москва": "RUMOS", "Київ": "UAKYI", "київ": "UAKYI",
	"Αθήνα": "GRATH", "αθήνα": "GRATH", "กรุงเทพมหานคร": "THBKK", "תל אביב": "ILTEL",
	"münchen": "DEMUC", "köln": "DECGN", "zürich": "CHZRH", "são paulo": "BRSAO",
}

func NewEngine() *Engine {
	na := make(map[string]string, len(coreNativeAliases))
	for k, v := range coreNativeAliases {
		na[k] = v
	}
	e := &Engine{
		metroByID:     make(map[string]Anchor),
		metroBuckets:  make(map[bucketKey][]Anchor),
		l2AliasToIdx:  make(map[string]int),
		l2TileToIdx:   make(map[int]int),
		nativeAliases: na,
	}
	e.LoadCityPack(CityPack{M: tier0MetroPack})
	return e
}

func (e *Engine) CityCount() int {
	return len(e.Metros) + len(e.l2Lines)
}

func (e *Engine) SearchPlaceCount() int {
	return e.CityCount() + len(e.spPlaces)
}

func (e *Engine) LoadSearchPack(pack SearchPack) int {
	if pack.P == "" {
		return 0
	}
	lines := strings.Split(pack.P, "\n")
	e.spPlaces = make([]searchPlace, 0, len(lines))
	e.spByCh = make(map[byte][]int)
	e.spBuckets = make(map[bucketKey][]int)
	e.spNative = make(map[string]int)
	prevCC, prevQlat := "", 0
	for _, ln := range lines {
		if ln == "" {
			continue
		}
		parts := strings.Split(ln, "|")
		if len(parts) < 4 {
			continue
		}
		dLat, err1 := strconv.ParseInt(parts[1], 36, 64)
		qLon, err2 := strconv.ParseInt(parts[2], 36, 64)
		if err1 != nil || err2 != nil {
			continue
		}
		var qLat int
		if parts[0] != "" {
			prevCC = parts[0]
			qLat = int(dLat)
		} else {
			qLat = prevQlat + int(dLat)
		}
		prevQlat = qLat
		a1 := ""
		if len(parts) > 4 {
			a1 = parts[4]
		}
		lat := float64(qLat)/1000.0 - 90.0
		lon := float64(qLon)/1000.0 - 180.0
		low := strings.ToLower(parts[3])
		idx := len(e.spPlaces)
		e.spPlaces = append(e.spPlaces, searchPlace{cc: prevCC, name: parts[3], admin1: a1, low: low, lat: lat, lon: lon})
		ch := byte('_')
		if len(low) > 0 {
			ch = low[0]
		}
		e.spByCh[ch] = append(e.spByCh[ch], idx)
		bk := bucketKey{int(math.Floor(lat * 2.0)), int(math.Floor(lon * 2.0))}
		e.spBuckets[bk] = append(e.spBuckets[bk], idx)
	}
	if pack.N != "" {
		nTot := len(e.spPlaces)
		for _, ln := range strings.Split(pack.N, "\n") {
			sep := strings.IndexByte(ln, '|')
			if sep < 2 {
				continue
			}
			idx64, err := strconv.ParseInt(ln[sep+1:], 36, 64)
			if err != nil {
				continue
			}
			idx := int(idx64)
			if idx >= 0 && idx < nTot {
				k := ln[:sep]
				e.spNative[k] = idx
				kl := strings.ToLower(k)
				if kl != k {
					e.spNative[kl] = idx
				}
			}
		}
	}
	return len(e.spPlaces)
}

func (e *Engine) LoadSearchPackFile(filepath string) (int, error) {
	b, err := os.ReadFile(filepath)
	if err != nil {
		return 0, err
	}
	payload := b
	if m := rePackReturn.FindSubmatch(b); m != nil {
		payload = m[1]
	}
	var pack SearchPack
	if err := json.Unmarshal(payload, &pack); err != nil {
		return 0, err
	}
	return e.LoadSearchPack(pack), nil
}

func (e *Engine) materializeSearchPlace(idx int) Anchor {
	sp := e.spPlaces[idx]
	anc := e.AnchorForLatLon(sp.lat, sp.lon, false)
	nm := sp.name
	if sp.admin1 != "" {
		nm = sp.name + ", " + sp.admin1
	}
	return Anchor{ID: anc.ID, TileID: anc.TileID, TileIdx: anc.TileIdx, Name: nm, Country: sp.cc, Lat: sp.lat, Lon: sp.lon, Type: "place"}
}

func bearingDeg(lat1, lon1, lat2, lon2 float64) float64 {
	p1, p2 := lat1*math.Pi/180.0, lat2*math.Pi/180.0
	dl := WrapDeltaLon(lon2-lon1) * math.Pi / 180.0
	y := math.Sin(dl) * math.Cos(p2)
	x := math.Cos(p1)*math.Sin(p2) - math.Sin(p1)*math.Cos(p2)*math.Cos(dl)
	return math.Mod(math.Atan2(y, x)*180.0/math.Pi+360.0, 360.0)
}

func (e *Engine) NearestPlace(lat, lon, maxDistKm float64) (NearestPlaceResult, bool) {
	if math.IsNaN(lat) || math.IsInf(lat, 0) || math.IsNaN(lon) || math.IsInf(lon, 0) || lat < -90.0 || lat > 90.0 {
		return NearestPlaceResult{}, false
	}
	lon = WrapDeltaLon(lon)
	if maxDistKm <= 0 {
		maxDistKm = 50.0
	}
	bestD := maxDistKm * 1000.0
	found := false
	var best NearestPlaceResult
	consider := func(name, a1, cc string, pLat, pLon float64, src string) {
		d := VincentyMeters(lat, lon, pLat, pLon)
		if d < bestD {
			bestD = d
			found = true
			best = NearestPlaceResult{Name: name, Admin1: a1, Country: cc, Lat: pLat, Lon: pLon, DistanceM: d, Source: src}
		}
	}
	bLat, bLon := int(math.Floor(lat*2.0)), int(math.Floor(lon*2.0))
	for _, m := range e.metroBuckets[bucketKey{bLat, bLon}] {
		consider(m.Name, "", m.Country, m.Lat, m.Lon, "metro")
	}
	if len(e.spPlaces) > 0 {
		latRad := int(math.Ceil(bestD / 55500.0))
		if latRad < 1 {
			latRad = 1
		} else if latRad > 4 {
			latRad = 4
		}
		lonScale := math.Max(6000.0, 55500.0*math.Cos(lat*math.Pi/180.0))
		lonRad := int(math.Ceil(bestD / lonScale))
		if lonRad < 1 {
			lonRad = 1
		} else if lonRad > 8 {
			lonRad = 8
		}
		for dl := -latRad; dl <= latRad; dl++ {
			for dox := -lonRad; dox <= lonRad; dox++ {
				nLon := bLon + dox
				if nLon >= 360 {
					nLon -= 720
				} else if nLon < -360 {
					nLon += 720
				}
				for _, idx := range e.spBuckets[bucketKey{bLat + dl, nLon}] {
					sp := e.spPlaces[idx]
					consider(sp.name, sp.admin1, sp.cc, sp.lat, sp.lon, "village")
				}
			}
		}
	}
	if len(e.spPlaces) == 0 || !found {
		lonStep := 360.0 / float64(colsForAbsLat(math.Abs(lat)))
		for dr := -1; dr <= 1; dr++ {
			pLat := math.Max(-89.9, math.Min(89.9, lat+float64(dr)*TileLatDeg))
			for dc := -1; dc <= 1; dc++ {
				tIdx := TileIdxForLatLon(pLat, lon+float64(dc)*lonStep)
				if l2, ok := e.l2TileToIdx[tIdx]; ok {
					a := e.materializeL2(l2)
					consider(a.Name, "", a.Country, a.Lat, a.Lon, "city")
				}
			}
		}
	}
	if !found {
		return NearestPlaceResult{}, false
	}
	brg := bearingDeg(best.Lat, best.Lon, lat, lon)
	dirs := [8]string{"N", "NE", "E", "SE", "S", "SW", "W", "NW"}
	dStr := dirs[int(math.Round(brg/45.0))%8]
	lbl := fmt.Sprintf("%s (%s)", best.Name, best.Country)
	if best.Admin1 != "" {
		lbl = fmt.Sprintf("%s, %s (%s)", best.Name, best.Admin1, best.Country)
	}
	switch {
	case best.DistanceM < 150:
		best.Summary = "In " + lbl
	case best.DistanceM < 1000:
		best.Summary = fmt.Sprintf("%.0f m %s of %s", math.Round(best.DistanceM), dStr, lbl)
	default:
		best.Summary = fmt.Sprintf("%.1f km %s of %s", best.DistanceM/1000.0, dStr, lbl)
	}
	best.Bearing = brg
	best.CompassDirection = dStr
	return best, true
}

func (e *Engine) LoadCityPack(pack CityPack) int {
	count := 0
	if pack.M != "" {
		for _, ln := range strings.Split(pack.M, "\n") {
			if ln == "" {
				continue
			}
			p := strings.Split(ln, "|")
			if len(p) < 4 {
				continue
			}
			if _, exists := e.metroByID[p[0]]; exists {
				continue
			}
			lat, err1 := strconv.ParseFloat(p[1], 64)
			lon, err2 := strconv.ParseFloat(p[2], 64)
			if err1 != nil || err2 != nil {
				continue
			}
			m := Anchor{
				ID: p[0], TileID: EncodeTileID(TileIdxForLatLon(lat, lon)), TileIdx: -1,
				Name: p[3], Country: p[0][:2], Lat: lat, Lon: lon, Type: "metro",
			}
			e.Metros = append(e.Metros, m)
			e.metroByID[m.ID] = m
			bLat, bLon := int(math.Floor(lat*2.0)), int(math.Floor(lon*2.0))
			for dl := -1; dl <= 1; dl++ {
				for dox := -1; dox <= 1; dox++ {
					k := bucketKey{bLat + dl, bLon + dox}
					e.metroBuckets[k] = append(e.metroBuckets[k], m)
				}
			}
			count++
		}
	}
	if pack.D != "" {
		e.l2Lines = nil
		e.l2AliasToIdx = make(map[string]int)
		e.l2TileToIdx = make(map[int]int)
		prevIdx, prevCC := 0, ""
		for _, ln := range strings.Split(pack.D, "\n") {
			p1 := strings.IndexByte(ln, '|')
			if p1 < 1 {
				continue
			}
			p2 := strings.IndexByte(ln[p1+1:], '|')
			if p2 < 0 {
				continue
			}
			p2 += p1 + 1
			delta, err := strconv.ParseInt(ln[:p1], 36, 64)
			if err != nil {
				continue
			}
			codePart, name := ln[p1+1:p2], ln[p2+1:]
			tIdx := prevIdx + int(delta)
			prevIdx = tIdx
			alias := codePart
			if len(codePart) == 3 {
				alias = prevCC + codePart
			}
			prevCC = alias[:2]
			if tIdx >= 0 && tIdx < TotalGridTiles {
				if _, isM := e.metroByID[alias]; !isM {
					if _, exists := e.l2AliasToIdx[alias]; !exists {
						pos := len(e.l2Lines)
						e.l2Lines = append(e.l2Lines, alias+EncodeTileID(tIdx)+name)
						e.l2AliasToIdx[alias] = pos
						e.l2TileToIdx[tIdx] = pos
						count++
					}
				}
			}
		}
	} else if pack.T != "" {
		e.l2Lines = strings.Split(pack.T, "\n")
		e.l2AliasToIdx = make(map[string]int)
		e.l2TileToIdx = make(map[int]int)
		for i, ln := range e.l2Lines {
			if len(ln) < 11 {
				continue
			}
			alias, tid := ln[:5], ln[5:10]
			tIdx := DecodeTileIDToIdx(tid)
			if tIdx >= 0 {
				if _, isM := e.metroByID[alias]; !isM {
					if _, exists := e.l2AliasToIdx[alias]; !exists {
						e.l2AliasToIdx[alias] = i
						e.l2TileToIdx[tIdx] = i
						count++
					}
				}
			}
		}
	}
	if pack.N != "" {
		for _, ln := range strings.Split(pack.N, "\n") {
			sep := strings.IndexByte(ln, '|')
			if sep < 2 {
				continue
			}
			nKey, nCode := ln[:sep], ln[sep+1:]
			if len(nCode) == 5 {
				if _, exists := e.nativeAliases[nKey]; !exists {
					e.nativeAliases[nKey] = nCode
				}
				low := strings.ToLower(nKey)
				if low != nKey {
					if _, exists := e.nativeAliases[low]; !exists {
						e.nativeAliases[low] = nCode
					}
				}
			}
		}
	}
	return count
}

type curatedHub struct {
	key, name, cc string
	lat, lon      float64
}

var curatedPlaces = []curatedHub{
	{"jfk", "JFK Airport (New York)", "US", 40.64131, -73.77814},
	{"lhr", "London Heathrow Airport", "GB", 51.47002, -0.45429},
	{"cdg", "Paris Charles de Gaulle Airport", "FR", 49.00969, 2.54792},
	{"dxb", "Dubai International Airport", "AE", 25.25317, 55.36567},
	{"sin", "Singapore Changi Airport", "SG", 1.36442, 103.99153},
	{"hnd", "Tokyo Haneda Airport", "JP", 35.54939, 139.77984},
	{"nrt", "Tokyo Narita Airport", "JP", 35.77199, 140.39285},
	{"lax", "Los Angeles International Airport", "US", 33.94159, -118.40853},
	{"sfo", "San Francisco International Airport", "US", 37.62131, -122.37896},
	{"ord", "Chicago O'Hare Airport", "US", 41.97416, -87.90732},
	{"fra", "Frankfurt Airport", "DE", 50.03793, 8.56215},
	{"ams", "Amsterdam Schiphol Airport", "NL", 52.31054, 4.76827},
	{"syd", "Sydney Airport", "AU", -33.93992, 151.17528},
	{"blr", "Bengaluru Kempegowda Airport", "IN", 13.19863, 77.70659},
	{"del", "Delhi Indira Gandhi Airport", "IN", 28.55616, 77.09996},
	{"bom", "Mumbai Chhatrapati Shivaji Airport", "IN", 19.08956, 72.86561},
	{"indiranagar", "Indiranagar, Bengaluru", "IN", 12.97837, 77.64083},
	{"koramangala", "Koramangala, Bengaluru", "IN", 12.93519, 77.62448},
	{"hsr layout", "HSR Layout, Bengaluru", "IN", 12.91162, 77.63886},
	{"electronic city", "Electronic City, Bengaluru", "IN", 12.84521, 77.66017},
	{"bandra", "Bandra, Mumbai", "IN", 19.05956, 72.82953},
	{"connaught place", "Connaught Place, New Delhi", "IN", 28.63145, 77.21667},
	{"hauz khas", "Hauz Khas, New Delhi", "IN", 28.54945, 77.20014},
	{"soho", "Soho, London", "GB", 51.51361, -0.13655},
	{"shoreditch", "Shoreditch, London", "GB", 51.52456, -0.07807},
	{"canary wharf", "Canary Wharf, London", "GB", 51.50543, -0.02353},
	{"manhattan", "Manhattan, New York", "US", 40.78306, -73.97125},
	{"brooklyn", "Brooklyn, New York", "US", 40.67818, -73.94416},
	{"times square", "Times Square, New York", "US", 40.75800, -73.98554},
	{"central park", "Central Park, New York", "US", 40.78286, -73.96536},
	{"shibuya", "Shibuya, Tokyo", "JP", 35.65948, 139.70055},
	{"shinjuku", "Shinjuku, Tokyo", "JP", 35.68961, 139.70057},
	{"ginza", "Ginza, Tokyo", "JP", 35.67174, 139.76494},
	{"montmartre", "Montmartre, Paris", "FR", 48.88670, 2.34310},
	{"la defense", "La Defense, Paris", "FR", 48.89198, 2.23803},
	{"marina bay", "Marina Bay, Singapore", "SG", 1.28340, 103.86070},
}

// SearchCities performs offline multilingual search across curated hubs, native aliases,
// Layer-1 Metros, Layer-2 Grid Tile towns, and optional 171k search pack.
func (e *Engine) SearchCities(query string, limit int) []Anchor {
	if limit <= 0 {
		limit = 50
	}
	raw := strings.TrimSpace(query)
	if len(raw) > 128 {
		return nil
	}
	qRaw := strings.ToLower(raw)
	var out []Anchor
	seen := make(map[string]bool)
	seenNK := make(map[string]int)

	pushItem := func(item Anchor) bool {
		bn := strings.TrimSpace(strings.ToLower(strings.Split(strings.Split(item.Name, ",")[0], "(")[0]))
		dk := item.ID + "|" + bn
		if prevPos, exists := seenNK[dk]; exists {
			if out[prevPos].Type == "city" && item.Type == "place" {
				out[prevPos].Lat, out[prevPos].Lon = item.Lat, item.Lon
			}
			return false
		}
		seenNK[dk] = len(out)
		if item.Type != "place" {
			seen[item.ID] = true
		}
		out = append(out, item)
		return len(out) >= limit
	}
	matCurated := func(c curatedHub) Anchor {
		anc := e.AnchorForLatLon(c.lat, c.lon, false)
		return Anchor{ID: anc.ID, TileID: anc.TileID, TileIdx: anc.TileIdx, Name: c.name, Country: c.cc, Lat: c.lat, Lon: c.lon, Type: "place"}
	}

	var partialCurated []curatedHub
	if qRaw != "" {
		for _, c := range curatedPlaces {
			cn := strings.ToLower(c.name)
			if c.key == qRaw || cn == qRaw {
				if pushItem(matCurated(c)) {
					return out
				}
			} else if strings.HasPrefix(c.key, qRaw) || strings.Contains(cn, qRaw) {
				partialCurated = append(partialCurated, c)
			}
		}
	}

	exactNative := false
	if qRaw != "" {
		if aid, ok := e.nativeAliases[raw]; ok {
			if hit, found := e.GetAnchor(aid); found && !seen[hit.ID] {
				exactNative = true
				if pushItem(hit) {
					return out
				}
			}
		}
		if aid, ok := e.nativeAliases[qRaw]; ok {
			if hit, found := e.GetAnchor(aid); found && !seen[hit.ID] {
				exactNative = true
				if pushItem(hit) {
					return out
				}
			}
		}
		hasNonASCII := false
		for _, r := range raw {
			if r > 127 {
				hasNonASCII = true
				break
			}
		}
		if !exactNative && len(raw) <= 64 && hasNonASCII {
			qRunes := len([]rune(qRaw))
			for k, aid := range e.nativeAliases {
				if (qRunes >= 2 && strings.Contains(k, qRaw)) || (len([]rune(k)) >= 2 && qRunes >= 3 && strings.Contains(qRaw, k)) {
					if hit, found := e.GetAnchor(aid); found && !seen[hit.ID] && pushItem(hit) {
						return out
					}
				}
			}
		}
	}

	var startMetros, subMetros, idMetros []Anchor
	for _, m := range e.Metros {
		if seen[m.ID] {
			continue
		}
		mn, mi := strings.ToLower(m.Name), strings.ToLower(m.ID)
		if qRaw == "" || mn == qRaw || mi == qRaw {
			if pushItem(m) {
				return out
			}
		} else if strings.HasPrefix(mn, qRaw) || strings.ToLower(m.Country) == qRaw {
			startMetros = append(startMetros, m)
		} else if strings.Contains(mn, qRaw) {
			subMetros = append(subMetros, m)
		} else if strings.Contains(mi, qRaw) {
			idMetros = append(idMetros, m)
		}
	}

	var startL2, subL2, idL2 []int
	for i, ln := range e.l2Lines {
		if len(ln) < 11 {
			continue
		}
		alias := ln[:5]
		if seen[alias] {
			continue
		}
		lname := strings.ToLower(ln[10:])
		lbase := strings.TrimSpace(strings.Split(lname, ",")[0])
		if qRaw == "" || lname == qRaw || lbase == qRaw || strings.ToLower(alias) == qRaw {
			if pushItem(e.materializeL2(i)) {
				return out
			}
		} else if strings.HasPrefix(lbase, qRaw) {
			startL2 = append(startL2, i)
		} else if strings.Contains(lname, qRaw) {
			subL2 = append(subL2, i)
		} else if strings.Contains(strings.ToLower(alias), qRaw) {
			idL2 = append(idL2, i)
		}
	}

	seenSP := make(map[int]bool)
	var spPart []int
	if len(e.spPlaces) > 0 && qRaw != "" && len(out) < limit {
		spNatHit := false
		if idx, ok := e.spNative[raw]; ok {
			spNatHit = true
			seenSP[idx] = true
			if pushItem(e.materializeSearchPlace(idx)) {
				return out
			}
		} else if idx, ok := e.spNative[qRaw]; ok {
			spNatHit = true
			seenSP[idx] = true
			if pushItem(e.materializeSearchPlace(idx)) {
				return out
			}
		}
		hasNonASCII := false
		for _, r := range raw {
			if r > 127 {
				hasNonASCII = true
				break
			}
		}
		if !exactNative && !spNatHit && hasNonASCII && len(raw) <= 64 && len([]rune(qRaw)) >= 2 {
			for k, idx := range e.spNative {
				if strings.Contains(k, qRaw) && !seenSP[idx] {
					seenSP[idx] = true
					if pushItem(e.materializeSearchPlace(idx)) {
						return out
					}
				}
			}
		}
		if len(qRaw) > 0 {
			if bkt, ok := e.spByCh[qRaw[0]]; ok {
				for _, idx := range bkt {
					if seenSP[idx] {
						continue
					}
					nm := e.spPlaces[idx].low
					if nm == qRaw {
						seenSP[idx] = true
						if pushItem(e.materializeSearchPlace(idx)) {
							return out
						}
					} else if strings.HasPrefix(nm, qRaw) {
						spPart = append(spPart, idx)
					}
				}
			}
		}
	}

	for _, m := range startMetros {
		if len(out) >= limit { break }
		pushItem(m)
	}
	for _, c := range partialCurated {
		if len(out) >= limit { break }
		pushItem(matCurated(c))
	}
	for _, m := range subMetros {
		if len(out) >= limit { break }
		pushItem(m)
	}
	for _, idx := range startL2 {
		if len(out) >= limit { break }
		pushItem(e.materializeL2(idx))
	}
	for _, idx := range spPart {
		if len(out) >= limit { break }
		if !seenSP[idx] {
			seenSP[idx] = true
			pushItem(e.materializeSearchPlace(idx))
		}
	}
	for _, idx := range subL2 {
		if len(out) >= limit { break }
		pushItem(e.materializeL2(idx))
	}
	for _, m := range idMetros {
		if len(out) >= limit { break }
		pushItem(m)
	}
	for _, idx := range idL2 {
		if len(out) >= limit { break }
		pushItem(e.materializeL2(idx))
	}
	return out
}

func (e *Engine) LoadCityPackFile(filepath string) (int, error) {
	b, err := os.ReadFile(filepath)
	if err != nil {
		return 0, err
	}
	payload := b
	if m := rePackReturn.FindSubmatch(b); m != nil {
		payload = m[1]
	}
	var pack CityPack
	if err := json.Unmarshal(payload, &pack); err != nil {
		return 0, err
	}
	return e.LoadCityPack(pack), nil
}

func (e *Engine) materializeL2(idx int) Anchor {
	ln := e.l2Lines[idx]
	alias, tid, name := ln[:5], ln[5:10], ln[10:]
	tIdx := DecodeTileIDToIdx(tid)
	lat, lon := tileIdxToLatLon(tIdx)
	return Anchor{ID: alias, TileID: tid, TileIdx: tIdx, Name: name, Country: alias[:2], Lat: lat, Lon: lon, Type: "city"}
}

func (e *Engine) FindLayer1Metro(lat, lon float64) (Anchor, bool) {
	k := bucketKey{int(math.Floor(lat * 2.0)), int(math.Floor(lon * 2.0))}
	list := e.metroBuckets[k]
	for _, m := range list {
		mLat0 := MPerDegLat(m.Lat)
		dN := (lat - m.Lat) * mLat0
		if math.Abs(dN) >= MetroHalfM {
			continue
		}
		absN := math.Abs(dN)
		n10 := int(math.Floor(absN / 10.0))
		remN := math.Max(0, absN-float64(n10)*10.0)
		var row int
		var cellDN float64
		if dN >= 0 {
			r := int(math.Floor(remN / CellM))
			if r > 2 {
				r = 2
			}
			row = 2 - r
			cellDN = float64(n10)*10.0 + (float64(2-row)+0.5)*CellM
		} else {
			row = int(math.Floor(remN / CellM))
			if row > 2 {
				row = 2
			}
			cellDN = -(float64(n10)*10.0 + (float64(row)+0.5)*CellM)
		}
		latCell := math.Max(-89.995, math.Min(89.995, m.Lat+cellDN/mLat0))
		dE := WrapDeltaLon(lon-m.Lon) * MPerDegLon(latCell)
		if math.Abs(dE) < MetroHalfM {
			return m, true
		}
	}
	return Anchor{}, false
}

func (e *Engine) GetAnchor(id string) (Anchor, bool) {
	raw := strings.ToUpper(strings.TrimSpace(id))
	if m, ok := e.metroByID[raw]; ok {
		return m, true
	}
	if idx, ok := e.l2AliasToIdx[raw]; ok {
		return e.materializeL2(idx), true
	}
	if len(raw) == 5 {
		if fix, ok := countryAliases[raw[:2]]; ok {
			mapped := fix + raw[2:]
			if m, ok := e.metroByID[mapped]; ok {
				return m, true
			}
			if idx, ok := e.l2AliasToIdx[mapped]; ok {
				return e.materializeL2(idx), true
			}
		}
	}
	if idx := DecodeTileIDToIdx(raw); idx >= 0 {
		lat, lon := tileIdxToLatLon(idx)
		tid := EncodeTileID(idx)
		name := fmt.Sprintf("Grid %.1f, %.1f", lat, lon)
		cc := "Global Open Grid"
		if l2i, ok := e.l2TileToIdx[idx]; ok {
			name = e.l2Lines[l2i][10:] + " (Grid " + tid + ")"
			cc = e.l2Lines[l2i][:2]
		}
		return Anchor{ID: tid, TileID: tid, TileIdx: idx, Name: name, Country: cc, Lat: lat, Lon: lon, Type: "grid"}, true
	}
	return Anchor{}, false
}

func (e *Engine) AnchorForLatLon(lat, lon float64, forceGrid bool) Anchor {
	if !forceGrid {
		if m, ok := e.FindLayer1Metro(lat, lon); ok {
			return m
		}
	}
	tIdx := TileIdxForLatLon(lat, lon)
	if !forceGrid {
		if l2i, ok := e.l2TileToIdx[tIdx]; ok {
			return e.materializeL2(l2i)
		}
	}
	a, _ := e.GetAnchor(EncodeTileID(tIdx))
	return a
}

// =========================================================================
// 4. ENCODE / DECODE / VALIDATE / CANONICALIZE
// =========================================================================

func (e *Engine) encodeRawGridOnly(cLat, cLon float64, floor string) string {
	tid := EncodeTileID(TileIdxForLatLon(cLat, cLon))
	anchor, _ := e.GetAnchor(tid)
	mLat0 := MPerDegLat(anchor.Lat)
	dN := (cLat - anchor.Lat) * mLat0
	ns := "N"
	if dN < 0 {
		ns = "S"
	}
	absN := math.Abs(dN)
	n10 := int(math.Floor(absN / 10.0))
	if n10 > 999 {
		n10 = 999
	}
	remN := math.Max(0, absN-float64(n10)*10.0)
	var row int
	var cellDN float64
	if dN >= 0 {
		r := int(math.Floor(remN / CellM))
		if r > 2 {
			r = 2
		}
		row = 2 - r
		cellDN = float64(n10)*10.0 + (float64(2-row)+0.5)*CellM
	} else {
		row = int(math.Floor(remN / CellM))
		if row > 2 {
			row = 2
		}
		cellDN = -(float64(n10)*10.0 + (float64(row)+0.5)*CellM)
	}
	latCell := math.Max(-89.995, math.Min(89.995, anchor.Lat+cellDN/mLat0))
	dE := WrapDeltaLon(cLon-anchor.Lon) * MPerDegLon(latCell)
	ew := "E"
	if dE < 0 {
		ew = "W"
	}
	absE := math.Abs(dE)
	e10 := int(math.Floor(absE / 10.0))
	if e10 > 999 {
		e10 = 999
	}
	remE := math.Max(0, absE-float64(e10)*10.0)
	var col int
	if dE >= 0 {
		col = int(math.Floor(remE / CellM))
		if col > 2 {
			col = 2
		}
	} else {
		c := int(math.Floor(remE / CellM))
		if c > 2 {
			c = 2
		}
		col = 2 - c
	}
	kp := row*3 + col + 1
	nsS, ewS := fmt.Sprintf("%s%03d", ns, n10), fmt.Sprintf("%s%03d", ew, e10)
	chk, _ := CalcCheckChar(fmt.Sprintf("%s%s%s%d", tid, nsS, ewS, kp))
	suf := FormatVerticalSuffix(floor, "", "", false)
	return fmt.Sprintf("%s-%s-%s-%d%c%s", tid, nsS, ewS, kp, chk, suf)
}

func (e *Engine) encodeWithAnchor(cLat, cLon float64, anchor Anchor, opts EncodeOptions, clampMetro bool) EncodeResult {
	mLat0 := MPerDegLat(anchor.Lat)
	dN := (cLat - anchor.Lat) * mLat0
	if clampMetro {
		dN = math.Max(-9979.99, math.Min(9979.99, dN))
	}
	ns := "N"
	if dN < 0 {
		ns = "S"
	}
	absN := math.Abs(dN)
	max10 := 999
	if clampMetro {
		max10 = 997
	}
	n10 := int(math.Floor(absN / 10.0))
	if n10 > max10 {
		n10 = max10
	}
	remN := math.Max(0, absN-float64(n10)*10.0)
	var row int
	var cellDN float64
	if dN >= 0 {
		r := int(math.Floor(remN / CellM))
		if r > 2 {
			r = 2
		}
		row = 2 - r
		cellDN = float64(n10)*10.0 + (float64(2-row)+0.5)*CellM
	} else {
		row = int(math.Floor(remN / CellM))
		if row > 2 {
			row = 2
		}
		cellDN = -(float64(n10)*10.0 + (float64(row)+0.5)*CellM)
	}
	latCell := math.Max(-89.995, math.Min(89.995, anchor.Lat+cellDN/mLat0))

	dE := WrapDeltaLon(cLon-anchor.Lon) * MPerDegLon(latCell)
	if clampMetro {
		dE = math.Max(-9979.99, math.Min(9979.99, dE))
	}
	ew := "E"
	if dE < 0 {
		ew = "W"
	}
	absE := math.Abs(dE)
	e10 := int(math.Floor(absE / 10.0))
	if e10 > max10 {
		e10 = max10
	}
	remE := math.Max(0, absE-float64(e10)*10.0)
	var col int
	if dE >= 0 {
		col = int(math.Floor(remE / CellM))
		if col > 2 {
			col = 2
		}
	} else {
		c := int(math.Floor(remE / CellM))
		if c > 2 {
			c = 2
		}
		col = 2 - c
	}
	kp := row*3 + col + 1

	nsS, ewS := fmt.Sprintf("%s%03d", ns, n10), fmt.Sprintf("%s%03d", ew, e10)
	core14 := fmt.Sprintf("%s%s%s%d", anchor.ID, nsS, ewS, kp)
	chk, _ := CalcCheckChar(core14)

	floor := NormalizeVertical(opts.Floor)
	spot := NormalizeSpot(opts.Spot)
	flChk := ""
	if floor != "" || spot != "" {
		if c, ok := CalcFloorSpotCheckChar(core14, floor, spot); ok {
			flChk = string(c)
		}
	}
	useFlChk := (floor != "" || spot != "") && opts.CheckedFloor
	vSuf := FormatVerticalSuffix(floor, spot, flChk, useFlChk)
	coreCode := fmt.Sprintf("%s-%s-%s-%d%c", anchor.ID, nsS, ewS, kp, chk)
	formatted := coreCode + vSuf
	urlCode := formatted
	chkFlCode := formatted
	if (floor != "" || spot != "") && flChk != "" {
		chkFlCode = coreCode + FormatVerticalSuffix(floor, spot, flChk, true)
	}
	b10Chk, _ := CalcCheckChar(fmt.Sprintf("%s%s%s0", anchor.ID, nsS, ewS))
	b10 := fmt.Sprintf("%s-%s-%s-0%c", anchor.ID, nsS, ewS, b10Chk)
	pNs, pEw := fmt.Sprintf("%s%02dX", ns, n10/10), fmt.Sprintf("%s%02dX", ew, e10/10)
	p100Chk, _ := CalcCheckChar(fmt.Sprintf("%s%s%s0", anchor.ID, pNs, pEw))
	p100 := fmt.Sprintf("%s-%s-%s-0%c", anchor.ID, pNs, pEw, p100Chk)
	gridCode := formatted
	if !opts.ForceGrid {
		gridCode = e.encodeRawGridOnly(cLat, cLon, floor)
	}
	dec, _ := e.decodeInternal(formatted, "", true)
	var fInfo *VerticalInfo
	if vi, ok := ParseVerticalInfo(floor); ok {
		fInfo = &vi
	}
	return EncodeResult{
		Code: formatted, URLCode: urlCode, CheckedFloorCode: chkFlCode, Compact: core14 + string(chk) + vSuf,
		GridCode: gridCode, Building10m: b10, Privacy100m: p100,
		Floor: floor, Spot: spot, FloorInfo: fInfo, FloorCheck: flChk, FloorChecked: useFlChk,
		NatoSpoken:    ToNato(formatted, false),
		ShareURL:      "https://indoorstep.org/" + urlCode,
		FullShareURL:  "https://indoorstep.org/" + urlCode,
		GoogleMapsURL: fmt.Sprintf("https://www.google.com/maps/search/?api=1&query=%.6f,%.6f", dec.Lat, dec.Lon),
		AppleMapsURL:  fmt.Sprintf("https://maps.apple.com/?q=%.6f,%.6f&ll=%.6f,%.6f", dec.Lat, dec.Lon, dec.Lat, dec.Lon),
		IsCanonical:   !opts.ForceGrid && opts.AnchorID == "",
		Anchor:        anchor, Lat: dec.Lat, Lon: dec.Lon,
	}
}

func (e *Engine) Encode(lat, lon float64, opts EncodeOptions) (EncodeResult, error) {
	if math.IsNaN(lat) || math.IsInf(lat, 0) || math.IsNaN(lon) || math.IsInf(lon, 0) {
		return EncodeResult{}, errors.New("invalid coordinates: latitude and longitude must be finite numbers")
	}
	if lat < -90.0 || lat > 90.0 {
		return EncodeResult{}, errors.New("invalid latitude: must be within [-90, 90]")
	}
	if strings.TrimSpace(opts.Floor) != "" {
		nf := NormalizeVertical(opts.Floor)
		if nf == "" || !IsValidVertical(nf) {
			return EncodeResult{}, errors.New("invalid 3D floor format (expected e.g. U0, U3, D2.5, U38M, 2580M)")
		}
	}
	if strings.TrimSpace(opts.Spot) != "" && NormalizeSpot(opts.Spot) == "" {
		return EncodeResult{}, errors.New("invalid 3D spot label (max 12 chars, A-Z, 0-9, hyphen only)")
	}
	cLat := math.Max(-89.995, math.Min(89.995, lat))
	cLon := WrapDeltaLon(lon)
	var anchor Anchor
	if opts.AnchorID != "" {
		a, ok := e.GetAnchor(opts.AnchorID)
		if !ok {
			return EncodeResult{}, fmt.Errorf("unknown anchor: %s", opts.AnchorID)
		}
		anchor = a
	} else {
		anchor = e.AnchorForLatLon(cLat, cLon, opts.ForceGrid)
	}

	res := e.encodeWithAnchor(cLat, cLon, anchor, opts, opts.AnchorID == "" && anchor.Type == "metro")
	if opts.AnchorID != "" {
		return res, nil
	}
	reAnchor := e.AnchorForLatLon(res.Lat, res.Lon, opts.ForceGrid)
	if reAnchor.ID == anchor.ID {
		return res, nil
	}

	var candidates []EncodeResult
	candA := e.encodeWithAnchor(cLat, cLon, reAnchor, opts, reAnchor.Type == "metro")
	if e.AnchorForLatLon(candA.Lat, candA.Lon, opts.ForceGrid).ID == reAnchor.ID {
		candidates = append(candidates, candA)
	} else {
		sN, sE := -1.0, -1.0
		if reAnchor.Lat >= cLat {
			sN = 1.0
		}
		if WrapDeltaLon(reAnchor.Lon-cLon) >= 0 {
			sE = 1.0
		}
		nudges := [][2]float64{{sN * 2, 0}, {0, sE * 2}, {sN * 2, sE * 2}, {sN * CellM, 0}, {0, sE * CellM}, {sN * CellM, sE * CellM}}
		for _, nd := range nudges {
			nLat := math.Max(-89.995, math.Min(89.995, cLat+nd[0]/MPerDegLat(cLat)))
			nLon := WrapDeltaLon(cLon + nd[1]/MPerDegLon(nLat))
			ca := e.encodeWithAnchor(nLat, nLon, reAnchor, opts, reAnchor.Type == "metro")
			if e.AnchorForLatLon(ca.Lat, ca.Lon, opts.ForceGrid).ID == reAnchor.ID {
				candidates = append(candidates, ca)
				break
			}
		}
	}

	bN, bE := -1.0, -1.0
	if reAnchor.Type == "metro" {
		if cLat >= reAnchor.Lat {
			bN = 1.0
		}
		if WrapDeltaLon(cLon-reAnchor.Lon) >= 0 {
			bE = 1.0
		}
	} else {
		if anchor.Lat >= cLat {
			bN = 1.0
		}
		if WrapDeltaLon(anchor.Lon-cLon) >= 0 {
			bE = 1.0
		}
	}
	bNudges := [][2]float64{{bN * CellM, 0}, {0, bE * CellM}, {bN * CellM, bE * CellM}, {bN * 2, 0}, {0, bE * 2}}
	for _, nd := range bNudges {
		nLat := math.Max(-89.995, math.Min(89.995, cLat+nd[0]/MPerDegLat(cLat)))
		nLon := WrapDeltaLon(cLon + nd[1]/MPerDegLon(nLat))
		cb := e.encodeWithAnchor(nLat, nLon, anchor, opts, anchor.Type == "metro")
		if e.AnchorForLatLon(cb.Lat, cb.Lon, opts.ForceGrid).ID == anchor.ID {
			candidates = append(candidates, cb)
		}
	}

	if len(candidates) > 0 {
		best := candidates[0]
		bestD := VincentyMeters(cLat, cLon, best.Lat, best.Lon)
		for _, c := range candidates[1:] {
			if d := VincentyMeters(cLat, cLon, c.Lat, c.Lon); d < bestD {
				best, bestD = c, d
			}
		}
		return best, nil
	}
	return res, nil
}

type parsedParts struct {
	precision        string
	isLocal          bool
	anchorID         string
	ns               string
	n10              int
	ew               string
	e10              int
	keypad           int
	check            byte
	floor            string
	spot             string
	floorCheck       byte
	swappedFloorSpot bool
	healedSpot       bool
}

func parseParts(input string) *parsedParts {
	if len(input) > 2048 {
		return nil
	}
	normIn := NormalizeMultilineInput(input)
	s := ExtractFromURL(normIn)
	if s == "" {
		s = normIn
	}
	if idx := strings.IndexAny(s, "?#"); idx >= 0 {
		s = s[:idx]
	}
	s = strings.ToUpper(strings.TrimSpace(s))
	if s == "" {
		return nil
	}
	tail := splitVerticalTail(s)
	if !tail.validTail {
		return nil
	}
	floor, spot, flChk := tail.floor, tail.spot, tail.floorCheck
	swFS, hSp := tail.swappedFloorSpot, tail.healedSpot
	s = tail.main
	clean := reNonAlnum.ReplaceAllString(s, "")
	if m := reP15.FindStringSubmatch(clean); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[3]))
		ev, _ := strconv.Atoi(normalizeDigits(m[5]))
		return &parsedParts{precision: "100m", anchorID: m[1], ns: m[2], n10: n * 10, ew: m[4], e10: ev * 10, keypad: 0, check: normalizeCheckChar(m[7][0]), floor: floor, spot: spot, floorCheck: flChk, swappedFloorSpot: swFS, healedSpot: hSp}
	}
	if m := reSepFull.FindStringSubmatch(s); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[3]))
		ev, _ := strconv.Atoi(normalizeDigits(m[5]))
		kp, _ := strconv.Atoi(normalizeDigits(m[6]))
		prec := "3m"
		if kp == 0 {
			prec = "10m"
		}
		return &parsedParts{precision: prec, anchorID: m[1], ns: m[2], n10: n, ew: m[4], e10: ev, keypad: kp, check: normalizeCheckChar(m[7][0]), floor: floor, spot: spot, floorCheck: flChk, swappedFloorSpot: swFS, healedSpot: hSp}
	}
	if m := reSepLoc.FindStringSubmatch(s); m != nil {
		n, _ := strconv.Atoi(normalizeDigits(m[2]))
		ev, _ := strconv.Atoi(normalizeDigits(m[4]))
		kp, _ := strconv.Atoi(normalizeDigits(m[5]))
		prec := "3m"
		if kp == 0 {
			prec = "10m"
		}
		return &parsedParts{precision: prec, isLocal: true, ns: m[1], n10: n, ew: m[3], e10: ev, keypad: kp, check: normalizeCheckChar(m[6][0]), floor: floor, spot: spot, floorCheck: flChk, swappedFloorSpot: swFS, healedSpot: hSp}
	}
	if len(clean) == 15 {
		if m := reClean15.FindStringSubmatch(clean); m != nil {
			n, _ := strconv.Atoi(normalizeDigits(m[3]))
			ev, _ := strconv.Atoi(normalizeDigits(m[5]))
			kp, _ := strconv.Atoi(normalizeDigits(m[6]))
			prec := "3m"
			if kp == 0 {
				prec = "10m"
			}
			return &parsedParts{precision: prec, anchorID: m[1], ns: m[2], n10: n, ew: m[4], e10: ev, keypad: kp, check: normalizeCheckChar(m[7][0]), floor: floor, spot: spot, floorCheck: flChk, swappedFloorSpot: swFS, healedSpot: hSp}
		}
	}
	if len(clean) == 10 {
		if m := reClean10.FindStringSubmatch(clean); m != nil {
			n, _ := strconv.Atoi(normalizeDigits(m[2]))
			ev, _ := strconv.Atoi(normalizeDigits(m[4]))
			kp, _ := strconv.Atoi(normalizeDigits(m[5]))
			prec := "3m"
			if kp == 0 {
				prec = "10m"
			}
			return &parsedParts{precision: prec, isLocal: true, ns: m[1], n10: n, ew: m[3], e10: ev, keypad: kp, check: normalizeCheckChar(m[6][0]), floor: floor, spot: spot, floorCheck: flChk, swappedFloorSpot: swFS, healedSpot: hSp}
		}
	}
	return nil
}

func buildCore14(anchorID string, p *parsedParts) string {
	if p.precision == "100m" {
		return fmt.Sprintf("%s%s%02dX%s%02dX0", anchorID, p.ns, p.n10/10, p.ew, p.e10/10)
	}
	return fmt.Sprintf("%s%s%03d%s%03d%d", anchorID, p.ns, p.n10, p.ew, p.e10, p.keypad)
}

func (e *Engine) resolveConfusableAnchor(reqID string, p *parsedParts) (Anchor, bool) {
	if len(reqID) != 5 || p == nil || p.isLocal || p.check == 0 {
		return Anchor{}, false
	}
	seen := map[string]bool{reqID: true}
	var matches []Anchor
	testCand := func(cand string) {
		if len(cand) != 5 || seen[cand] {
			return
		}
		seen[cand] = true
		if a, ok := e.GetAnchor(cand); ok {
			if exp, ok2 := CalcCheckChar(buildCore14(a.ID, p)); ok2 && exp == p.check {
				matches = append(matches, a)
			}
		}
	}
	asGrid := normalizeDigits(reqID)
	if asGrid != reqID && (asGrid[0] == '0' || asGrid[0] == '1') {
		testCand(asGrid)
	}
	has01, has29 := false, false
	for i := 0; i < 5; i++ {
		if reqID[i] == '0' || reqID[i] == '1' {
			has01 = true
		} else if reqID[i] >= '2' && reqID[i] <= '9' {
			has29 = true
		}
	}
	if has01 && !has29 {
		cands := []string{""}
		for i := 0; i < 5; i++ {
			ch := reqID[i]
			if ch == '0' {
				for j := range cands {
					cands[j] += "O"
				}
			} else if ch == '1' {
				next := make([]string, 0, len(cands)*2)
				for _, c := range cands {
					next = append(next, c+"I", c+"L")
				}
				cands = next
				if len(cands) > 32 {
					break
				}
			} else {
				for j := range cands {
					cands[j] += string(ch)
				}
			}
		}
		for _, c := range cands {
			testCand(c)
		}
	}
	if len(matches) == 1 {
		return matches[0], true
	}
	return Anchor{}, false
}

func (e *Engine) validateInternal(input, refAnchorID string, noSuggest bool) ValidationResult {
	if ver, _, ok := DetectFormatVersion(input); ok && ver > FormatVersion {
		return ValidationResult{
			Valid:              false,
			UnsupportedVersion: ver,
			Reason:             fmt.Sprintf("This link uses IndoorStep Format v%d. Please update your app to open it.", ver),
		}
	}
	p := parseParts(input)
	if p == nil {
		normIn := NormalizeMultilineInput(input)
		rawS := ExtractFromURL(normIn)
		if rawS == "" {
			rawS = normIn
		}
		if idx := strings.IndexAny(rawS, "?#"); idx >= 0 {
			rawS = rawS[:idx]
		}
		rawUp := strings.ToUpper(strings.TrimSpace(rawS))
		if rawUp != "" {
			tailChk := splitVerticalTail(rawUp)
			if tailChk.invalidSpot {
				baseStr := tailChk.main
				if tailChk.floor != "" {
					baseStr += "-" + tailChk.floor
				}
				if e.validateInternal(baseStr, refAnchorID, true).Valid {
					rawSp := tailChk.rawSpot
					reason := "Empty or invalid ':' sign label (expected 1-12 chars A-Z, 0-9, -)."
					if len(rawSp) > 12 {
						reason = fmt.Sprintf("Sign label ':%s' exceeds 12 chars (%d chars). Max 12 chars (A-Z, 0-9, -) — use ?n= for longer notes.", rawSp, len(rawSp))
					} else if rawSp != "" && !reSpotHealAllowed.MatchString(rawSp) {
						reason = fmt.Sprintf("Sign label ':%s' has unsupported characters. Use 1-12 chars (A-Z, 0-9, -) or move longer text into ?n=.", rawSp)
					}
					var spotFixes []Correction
					if !noSuggest {
						if decB, err := e.decodeInternal(baseStr, refAnchorID, true); err == nil {
							cleaned := strings.Trim(reSpotSepRun.ReplaceAllString(reSpotCleanBad.ReplaceAllString(rawSp, "-"), "-"), "-")
							shortSp := cleaned
							if len(shortSp) > 12 {
								shortSp = strings.Trim(shortSp[:12], "-")
							}
							if shortSp != "" && NormalizeSpot(shortSp) != "" {
								spotFixes = append(spotFixes, Correction{
									Code: decB.Code + ":" + shortSp, Kind: "spot-format", Pos: 15,
									Explanation: fmt.Sprintf("Shorten sign to 12 chars (:%s)", shortSp),
									Lat: decB.Lat, Lon: decB.Lon, Anchor: decB.Anchor,
								})
							}
							if noteS := SanitizeNote(rawSp); noteS != "" {
								spotFixes = append(spotFixes, Correction{
									Code: decB.Code + "?n=" + url.QueryEscape(noteS), Kind: "spot-to-note", Pos: 15,
									Explanation: fmt.Sprintf("Move '%s' into plaque note (?n=)", noteS),
									Lat: decB.Lat, Lon: decB.Lon, Anchor: decB.Anchor,
								})
							}
						}
					}
					return ValidationResult{Valid: false, InvalidSpot: true, Reason: reason, Corrections: spotFixes}
				}
			}
		}
		var corrs []Correction
		if !noSuggest {
			corrs = e.SuggestCorrections(input, math.NaN(), math.NaN(), 12, refAnchorID)
		}
		return ValidationResult{Valid: false, Reason: "Invalid format. Expected fixed 15-char AAAAA-NDDD-EDDD-P·C.", Corrections: corrs}
	}
	reqID := p.anchorID
	if p.isLocal {
		reqID = strings.ToUpper(strings.TrimSpace(refAnchorID))
	}
	if reqID == "" {
		return ValidationResult{Valid: false, Reason: "10-character local code needs a reference city anchor."}
	}
	anchor, ok := e.GetAnchor(reqID)
	confusableHealed := false
	if !ok {
		if healed, hOk := e.resolveConfusableAnchor(reqID, p); hOk {
			anchor = healed
			ok = true
			confusableHealed = true
		}
	}
	if !ok {
		var corrs []Correction
		if !noSuggest && !p.isLocal {
			corrs = e.SuggestCorrections(input, math.NaN(), math.NaN(), 12, refAnchorID)
		}
		return ValidationResult{Valid: false, Reason: fmt.Sprintf("Unknown anchor '%s'.", reqID), Corrections: corrs}
	}
	core14 := buildCore14(anchor.ID, p)
	exp, _ := CalcCheckChar(core14)
	if p.check != exp && !confusableHealed {
		if healed, hOk := e.resolveConfusableAnchor(reqID, p); hOk {
			anchor = healed
			core14 = buildCore14(anchor.ID, p)
			exp, _ = CalcCheckChar(core14)
			confusableHealed = true
		}
	}
	if p.check != exp {
		var corrs []Correction
		if !noSuggest {
			corrs = e.SuggestCorrections(input, math.NaN(), math.NaN(), 12, anchor.ID)
		}
		return ValidationResult{
			Valid: false, Reason: fmt.Sprintf("GF(32) Checksum mismatch! Given '%c', expected '%c'.", p.check, exp),
			ExpectedCheck: string(exp), GivenCheck: string(p.check), Corrections: corrs,
		}
	}
	if (p.floor != "" || p.spot != "") && p.floorCheck != 0 {
		expFl, _ := CalcFloorSpotCheckChar(core14, p.floor, p.spot)
		if p.floorCheck != expFl {
			var corrs []Correction
			if !noSuggest {
				corrs = e.SuggestCorrections(input, math.NaN(), math.NaN(), 12, anchor.ID)
			}
			vTail := FormatVerticalSuffix(p.floor, p.spot, "", false)
			return ValidationResult{
				Valid: false, Reason: fmt.Sprintf("3D Floor GF(32) Checksum mismatch! Given '%s::%c', expected '%s::%c'.", vTail, p.floorCheck, vTail, expFl),
				Corrections: corrs,
			}
		}
	}
	possibleDroppedColon := false
	checkedHint := ""
	if p.floor != "" && p.spot != "" && p.floorCheck == 0 && len(p.spot) == 1 {
		if candChk, okC := CalcFloorSpotCheckChar(core14, p.floor, ""); okC && normalizeCheckChar(p.spot[0]) == candChk {
			possibleDroppedColon = true
			checkedHint = fmt.Sprintf("%s-%s-%s-%c%c-%s::%c", core14[:5], core14[5:9], core14[9:13], core14[13], exp, p.floor, candChk)
		}
	}
	return ValidationResult{
		Valid: true, Anchor: &anchor, Precision: p.precision,
		FloorChecked:              (p.floor != "" || p.spot != "") && p.floorCheck != 0,
		SwappedFloorSpot:          p.swappedFloorSpot,
		HealedSpot:                p.healedSpot,
		PossibleDroppedCheckColon: possibleDroppedColon,
		CheckedHint:               checkedHint,
		ExpectedCheck:             string(exp),
	}
}

func (e *Engine) Validate(input, refAnchorID string) ValidationResult {
	return e.validateInternal(input, refAnchorID, false)
}

func (e *Engine) decodeInternal(input, refAnchorID string, skipCanonical bool) (DecodeResult, error) {
	v := e.validateInternal(input, refAnchorID, true)
	if !v.Valid {
		return DecodeResult{}, errors.New(v.Reason)
	}
	p := parseParts(input)
	anchor := *v.Anchor
	var cellMinN, cellMaxN, cellMinE, cellMaxE float64
	switch p.precision {
	case "100m":
		if p.ns == "N" {
			cellMinN = float64(p.n10) * 10.0
		} else {
			cellMinN = -float64(p.n10+10) * 10.0
		}
		cellMaxN = cellMinN + 100.0
		if p.ew == "E" {
			cellMinE = float64(p.e10) * 10.0
		} else {
			cellMinE = -float64(p.e10+10) * 10.0
		}
		cellMaxE = cellMinE + 100.0
	case "10m":
		if p.ns == "N" {
			cellMinN = float64(p.n10) * 10.0
		} else {
			cellMinN = -float64(p.n10+1) * 10.0
		}
		cellMaxN = cellMinN + 10.0
		if p.ew == "E" {
			cellMinE = float64(p.e10) * 10.0
		} else {
			cellMinE = -float64(p.e10+1) * 10.0
		}
		cellMaxE = cellMinE + 10.0
	default:
		row := (p.keypad - 1) / 3
		col := (p.keypad - 1) % 3
		if p.ns == "N" {
			cellMinN = float64(p.n10)*10.0 + float64(2-row)*CellM
			cellMaxN = cellMinN + CellM
		} else {
			cellMaxN = -float64(p.n10)*10.0 - float64(row)*CellM
			cellMinN = cellMaxN - CellM
		}
		if p.ew == "E" {
			cellMinE = float64(p.e10)*10.0 + float64(col)*CellM
			cellMaxE = cellMinE + CellM
		} else {
			cellMaxE = -float64(p.e10)*10.0 - float64(2-col)*CellM
			cellMinE = cellMaxE - CellM
		}
	}
	mLat0 := MPerDegLat(anchor.Lat)
	latCell := math.Max(-89.995, math.Min(89.995, anchor.Lat+((cellMinN+cellMaxN)/2.0)/mLat0))
	lonCell := WrapDeltaLon(anchor.Lon + ((cellMinE+cellMaxE)/2.0)/MPerDegLon(latCell))

	core14 := buildCore14(anchor.ID, p)
	chk, _ := CalcCheckChar(core14)
	flChecked := (p.floor != "" || p.spot != "") && p.floorCheck != 0
	flChkStr := ""
	if flChecked {
		flChkStr = string(p.floorCheck)
	}
	vSuf := FormatVerticalSuffix(p.floor, p.spot, flChkStr, flChecked)
	formatted := fmt.Sprintf("%s-%s-%s-%c%c%s", core14[:5], core14[5:9], core14[9:13], core14[13], chk, vSuf)
	urlCode := formatted
	isCanon := true
	canonCode := formatted
	if !skipCanonical && p.precision == "3m" {
		if e.AnchorForLatLon(latCell, lonCell, false).ID != anchor.ID {
			isCanon = false
			if enc, err := e.Encode(latCell, lonCell, EncodeOptions{Floor: p.floor, Spot: p.spot, CheckedFloor: flChecked}); err == nil {
				canonCode = enc.Code
			}
		}
	}
	var fInfo *VerticalInfo
	if vi, ok := ParseVerticalInfo(p.floor); ok {
		fInfo = &vi
	}
	return DecodeResult{
		Code: formatted, URLCode: urlCode, CanonicalCode: canonCode, IsCanonical: isCanon,
		Precision: p.precision, Lat: latCell, Lon: lonCell,
		Floor: p.floor, Spot: p.spot, FloorInfo: fInfo, FloorCheck: flChkStr, FloorChecked: flChecked, Anchor: anchor,
	}, nil
}

func (e *Engine) Decode(input, refAnchorID string) (DecodeResult, error) {
	return e.decodeInternal(input, refAnchorID, false)
}

func (e *Engine) Canonicalize(input, refAnchorID string) (DecodeResult, error) {
	return e.Decode(input, refAnchorID)
}

// =========================================================================
// 5. OFFLINE O(1) GF(32) TYPO, SWAP, LOCAL, LEN-14 & LEN-16 RECOVERY
// =========================================================================

func (e *Engine) SuggestCorrections(brokenCode string, refLat, refLon float64, limit int, refAnchorID string) []Correction {
	if limit <= 0 {
		limit = 12
	}
	if len(brokenCode) > 2048 {
		return nil
	}
	raw := ExtractFromURL(brokenCode)
	if raw == "" {
		raw = brokenCode
	}
	raw = strings.ToUpper(strings.TrimSpace(raw))
	if raw == "" {
		return nil
	}
	tail := splitVerticalTail(raw)
	floor, spot, flChk := tail.floor, tail.spot, tail.floorCheck
	if tail.validTail && (tail.floor != "" || tail.spot != "") {
		raw = tail.main
	}
	hasRef := !math.IsNaN(refLat) && !math.IsNaN(refLon)
	seen := make(map[string]bool)
	var cands []Correction

	tryAdd := func(cand15, kind string, pos int, expl string, origCh, newCh byte, origAnchorValid bool, overrideFloor, overrideSpot string) {
		v := e.validateInternal(cand15, "", true)
		if !v.Valid {
			return
		}
		useFl := floor
		if overrideFloor != "" {
			useFl = overrideFloor
		}
		useSp := spot
		if overrideSpot != "" {
			useSp = overrideSpot
		}
		effChk := ""
		if flChk != 0 {
			if fc, ok := CalcFloorSpotCheckChar(cand15[:14], useFl, useSp); ok {
				effChk = string(fc)
			}
		}
		effSuf := FormatVerticalSuffix(useFl, useSp, effChk, flChk != 0)
		dec, err := e.decodeInternal(cand15+effSuf, "", true)
		if err != nil || seen[dec.Code] {
			return
		}
		seen[dec.Code] = true
		dist := 0.0
		if hasRef {
			dist = VincentyMeters(refLat, refLon, dec.Lat, dec.Lon)
		}
		anchorRank := 2
		if dec.Anchor.Type == "metro" {
			anchorRank = 0
		} else if dec.Anchor.Type == "city" {
			anchorRank = 1
		}
		isOcr := origCh != 0 && newCh != 0 && ocrPairs[string([]byte{origCh, newCh})]
		kindRank := 2
		switch {
		case kind == "adjacent-swap" || kind == "extra-char" || kind == "missing-char" || kind == "floor-typo" || kind == "spot-typo":
			kindRank = 0
		case kind == "anchor-typo" && (!origAnchorValid || isOcr):
			kindRank = 0
		case kind == "digit-typo":
			kindRank = 1
		case kind == "check-char" || kind == "floor-check":
			kindRank = 3
		}
		bothDigits := origCh >= '0' && origCh <= '9' && newCh >= '0' && newCh <= '9'
		bothLetters := origCh >= 'A' && origCh <= 'Z' && newCh >= 'A' && newCh <= 'Z'
		crossPen := 0
		if kind == "spot-typo" && origCh != 0 && newCh != 0 && !bothDigits && !bothLetters && !isOcr {
			crossPen = 5
		}
		numDelta := 9
		if (kind == "digit-typo" || kind == "floor-typo" || kind == "spot-typo") && bothDigits {
			numDelta = int(origCh) - int(newCh)
			if numDelta < 0 {
				numDelta = -numDelta
			}
		} else if kind == "spot-typo" && bothLetters {
			numDelta = int(origCh) - int(newCh)
			if numDelta < 0 {
				numDelta = -numDelta
			}
			if numDelta > 8 {
				numDelta = 8
			}
		} else if isOcr {
			numDelta = 0
		}
		score := kindRank*100 + anchorRank*10 + crossPen + numDelta
		if isOcr {
			score -= 6
		}
		gpsScore := score
		if hasRef {
			gpsScore = kindRank*100 + anchorRank*10 + crossPen + int(math.Floor(dist/25.0))
			if isOcr {
				gpsScore -= 6
			}
		}
		cands = append(cands, Correction{
			Code: dec.Code, Kind: kind, Pos: pos, Explanation: expl,
			Lat: dec.Lat, Lon: dec.Lon, DistanceM: dist, HasDist: hasRef, Anchor: dec.Anchor, score: score, gpsScore: gpsScore,
		})
	}

	solveFloor := func(s15, fl, sp string, givenFlChk byte) {
		core14 := s15[:14]
		if fl != "" {
			if m := reSolveFloor.FindStringSubmatch(fl); m != nil {
				dir, digs, half, unit := m[1], m[2], m[3], m[4]
				if dir != "" {
					flipDir := "D"
					if dir == "D" {
						flipDir = "U"
					}
					flipCand := flipDir + digs + half + unit
					if fc, ok := CalcFloorSpotCheckChar(core14, flipCand, sp); ok && fc == givenFlChk {
						tryAdd(s15, "floor-typo", 15, fmt.Sprintf("Floor direction '-%s' → '-%s'", fl, flipCand), dir[0], flipDir[0], true, flipCand, sp)
					}
				}
				for idx := 0; idx < len(digs); idx++ {
					for d := byte('0'); d <= '9'; d++ {
						if d == digs[idx] {
							continue
						}
						candFl := NormalizeVertical(dir + digs[:idx] + string(d) + digs[idx+1:] + half + unit)
						if candFl != "" {
							if fc, ok := CalcFloorSpotCheckChar(core14, candFl, sp); ok && fc == givenFlChk {
								tryAdd(s15, "floor-typo", 15, fmt.Sprintf("Floor typo '-%s' → '-%s'", fl, candFl), digs[idx], d, true, candFl, sp)
							}
						}
					}
				}
			}
		}
		if sp != "" {
			const spotAlph = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-"
			for si := 0; si < len(sp)-1; si++ {
				if sp[si] == sp[si+1] {
					continue
				}
				swSp := sp[:si] + string(sp[si+1]) + string(sp[si]) + sp[si+2:]
				if NormalizeSpot(swSp) == swSp {
					if fc, ok := CalcFloorSpotCheckChar(core14, fl, swSp); ok && fc == givenFlChk {
						tryAdd(s15, "spot-typo", 16+si, fmt.Sprintf("Sign swap ':%s' → ':%s'", sp, swSp), sp[si], sp[si+1], true, fl, swSp)
					}
				}
			}
			for si := 0; si < len(sp); si++ {
				for k := 0; k < len(spotAlph); k++ {
					ch := spotAlph[k]
					if ch == sp[si] {
						continue
					}
					candSp := sp[:si] + string(ch) + sp[si+1:]
					if NormalizeSpot(candSp) == candSp {
						if fc, ok := CalcFloorSpotCheckChar(core14, fl, candSp); ok && fc == givenFlChk {
							tryAdd(s15, "spot-typo", 16+si, fmt.Sprintf("Sign typo ':%s' → ':%s'", sp, candSp), sp[si], ch, true, fl, candSp)
						}
					}
				}
			}
		}
		if expFl, ok := CalcFloorSpotCheckChar(core14, fl, sp); ok && expFl != givenFlChk {
			tryAdd(s15, "floor-check", 28, fmt.Sprintf("3D check '%c' → '%c'", givenFlChk, expFl), givenFlChk, expFl, true, fl, sp)
		}
	}

	solve15 := func(s15 string) {
		core14, givenChk := s15[:14], s15[14]
		givenVal := strings.IndexByte(B32, givenChk)
		if givenVal < 0 {
			return
		}
		_, origAnchorValid := e.GetAnchor(core14[:5])
		for i := 0; i < 14; i++ {
			if s15[i] == s15[i+1] {
				continue
			}
			b := []byte(s15)
			b[i], b[i+1] = b[i+1], b[i]
			tryAdd(string(b), "adjacent-swap", i, fmt.Sprintf("Swapped '%c%c' → '%c%c'", s15[i], s15[i+1], s15[i+1], s15[i]), s15[i], s15[i+1], origAnchorValid, "", "")
		}
		modes := []bool{true, false}
		if core14[0] == '0' || core14[0] == '1' {
			modes = []bool{false, true}
		}
		for mIdx, isCity := range modes {
			for i := 0; i < 14; i++ {
				if mIdx == 1 && i != 0 {
					continue
				}
				otherAcc, ok := 0, true
				for j := 0; j < 14; j++ {
					if j == i {
						continue
					}
					var v int
					if j < 5 && isCity {
						v = strings.IndexByte(CitySafe, core14[j])
					} else {
						v = strings.IndexByte(B32, core14[j])
					}
					if v < 0 {
						ok = false
						break
					}
					otherAcc ^= gf32Mul(v, gf32Weights[j])
				}
				if !ok {
					continue
				}
				needed := gf32Mul(givenVal^otherAcc, gf32Inv[gf32Weights[i]])
				var chNew byte
				if i < 5 && isCity {
					chNew = CitySafe[needed]
				} else {
					chNew = B32[needed]
				}
				if chNew == core14[i] {
					continue
				}
				candCore := core14[:i] + string(chNew) + core14[i+1:]
				kind := "digit-typo"
				if i < 5 {
					kind = "anchor-typo"
				} else if i == 5 || i == 9 {
					kind = "hemisphere-typo"
				}
				tryAdd(candCore+string(givenChk), kind, i, fmt.Sprintf("Pos %d: '%c' → '%c'", i+1, core14[i], chNew), core14[i], chNew, origAnchorValid, "", "")
			}
		}
		if expChk, ok := CalcCheckChar(core14); ok && expChk != givenChk {
			tryAdd(core14+string(expChk), "check-char", 14, fmt.Sprintf("Check char '%c' → '%c'", givenChk, expChk), givenChk, expChk, origAnchorValid, "", "")
		}
	}

	p := parseParts(raw)
	if p != nil && p.isLocal && refAnchorID != "" {
		if refA, ok := e.GetAnchor(refAnchorID); ok {
			full15 := buildCore14(refA.ID, p) + string(p.check)
			if e.validateInternal(full15, "", true).Valid {
				if (floor != "" || spot != "") && flChk != 0 {
					solveFloor(full15, floor, spot, flChk)
				}
			} else {
				solve15(full15)
			}
		}
	} else if p != nil && !p.isLocal {
		s15 := buildCore14(p.anchorID, p) + string(p.check)
		if e.validateInternal(s15, "", true).Valid {
			if (floor != "" || spot != "") && flChk != 0 {
				solveFloor(s15, floor, spot, flChk)
			}
		} else {
			solve15(s15)
		}
	} else {
		cleaned := reNonAlnum.ReplaceAllString(raw, "")
		switch len(cleaned) {
		case 15:
			s15 := cleaned[:14] + string(normalizeCheckChar(cleaned[14]))
			if !e.validateInternal(s15, "", true).Valid {
				solve15(s15)
			}
		case 16:
			for i := 0; i < 16; i++ {
				cut := cleaned[:i] + cleaned[i+1:]
				cand15 := cut[:14] + string(normalizeCheckChar(cut[14]))
				tryAdd(cand15, "extra-char", i, fmt.Sprintf("Removed extra '%c' at pos %d", cleaned[i], i+1), cleaned[i], 0, true, "", "")
			}
		case 14:
			givenChk := normalizeCheckChar(cleaned[13])
			givenVal := strings.IndexByte(B32, givenChk)
			if givenVal >= 0 {
				body13 := cleaned[:13]
				isCity := body13[0] != '0' && body13[0] != '1'
				for gap := 0; gap < 14; gap++ {
					temp14 := body13[:gap] + "?" + body13[gap:]
					otherAcc, ok := 0, true
					for j := 0; j < 14; j++ {
						if j == gap {
							continue
						}
						var v int
						if j < 5 && isCity {
							v = strings.IndexByte(CitySafe, temp14[j])
						} else {
							v = strings.IndexByte(B32, temp14[j])
						}
						if v < 0 {
							ok = false
							break
						}
						otherAcc ^= gf32Mul(v, gf32Weights[j])
					}
					if !ok {
						continue
					}
					needed := gf32Mul(givenVal^otherAcc, gf32Inv[gf32Weights[gap]])
					var chIns byte
					if gap < 5 && isCity {
						chIns = CitySafe[needed]
					} else {
						chIns = B32[needed]
					}
					cand15 := body13[:gap] + string(chIns) + body13[gap:] + string(givenChk)
					tryAdd(cand15, "missing-char", gap, fmt.Sprintf("Inserted missing '%c' at pos %d", chIns, gap+1), 0, chIns, true, "", "")
				}
			}
		}
	}

	sort.Slice(cands, func(i, j int) bool {
		a, b := cands[i], cands[j]
		if a.gpsScore != b.gpsScore {
			return a.gpsScore < b.gpsScore
		}
		if a.score != b.score {
			return a.score < b.score
		}
		if a.HasDist && b.HasDist && a.DistanceM != b.DistanceM {
			return a.DistanceM < b.DistanceM
		}
		return a.Pos < b.Pos
	})
	if len(cands) > limit {
		return cands[:limit]
	}
	return cands
}

// =========================================================================
// 6. 3D INDOOR NAVIGATION & CHRONOLOGICAL MULTI-STOP ROUTE URLS
// =========================================================================

func (e *Engine) navigate3DDecoded(a, b DecodeResult, units string) Navigate3DResult {
	meters := VincentyMeters(a.Lat, a.Lon, b.Lat, b.Lon)
	brg := bearingDeg(a.Lat, a.Lon, b.Lat, b.Lon)
	dirs := [8]string{"N", "NE", "E", "SE", "S", "SW", "W", "NW"}
	dirNames := [8]string{"North", "North-East", "East", "South-East", "South", "South-West", "West", "North-West"}
	dIdx := int(math.Round(brg/45.0)) % 8
	midLat := (a.Lat + b.Lat) / 2.0
	dN := (b.Lat - a.Lat) * MPerDegLat(midLat)
	dE := WrapDeltaLon(b.Lon-a.Lon) * MPerDegLon(midLat)
	steps := int(math.Round(meters / 0.72))
	if steps < 0 {
		steps = 0
	}

	hasFromFl := a.Floor != ""
	hasToFl := b.Floor != ""
	var vAction, vUnit, vHead, vDet string
	var vDelta float64
	if !hasFromFl && !hasToFl {
		vAction, vDelta, vUnit = "same", 0.0, "2d"
		vHead = "2D (GROUND / OUTDOOR)"
		vDet = "No floor specified — horizontal navigation only"
	} else if hasFromFl && !hasToFl {
		fFromOnly, okF := ParseVerticalInfo(a.Floor)
		fromLbl := a.Floor
		if okF {
			fromLbl = fmt.Sprintf("%s (%s)", fFromOnly.Raw, fFromOnly.Label)
		}
		if okF && fFromOnly.Kind == "floor" && fFromOnly.SignedValue == 0 {
			vAction, vDelta, vUnit = "same", 0.0, "2d"
			vHead = "GROUND / 2D LEVEL"
			vDet = fmt.Sprintf("From %s → 2D (Street / Unspecified)", fromLbl)
		} else {
			vAction, vDelta, vUnit = "info", 0.0, "2d"
			vHead = "TARGET FLOOR UNSPECIFIED (2D)"
			vDet = fmt.Sprintf("Current: %s → Target has no floor tag (2D)", fromLbl)
		}
	} else {
		flA := a.Floor
		if flA == "" {
			flA = "U0"
		}
		flB := b.Floor
		if flB == "" {
			flB = "U0"
		}
		fFrom, okA := ParseVerticalInfo(flA)
		fTo, okB := ParseVerticalInfo(flB)
		fromLbl := "2D (Street / Unspecified)"
		if hasFromFl && okA {
			fromLbl = fmt.Sprintf("%s (%s)", fFrom.Raw, fFrom.Label)
		}
		toLbl := "2D (Street / Unspecified)"
		if hasToFl && okB {
			toLbl = fmt.Sprintf("%s (%s)", fTo.Raw, fTo.Label)
		}
		vAction, vDelta, vUnit = "same", 0.0, "floors"
		vHead = fmt.Sprintf("SAME FLOOR (%s)", flB)
		vDet = "Stay on this level — no stairs or lift needed"
		if okA && okB {
			if fFrom.Kind == "floor" && fTo.Kind == "floor" {
				vDelta = math.Round((fTo.SignedValue-fFrom.SignedValue)*10.0) / 10.0
				if vDelta == 0 {
					vAction = "same"
					vHead = fmt.Sprintf("SAME FLOOR (%s)", fTo.Raw)
					if hasFromFl && hasToFl {
						vDet = fmt.Sprintf("Already on target level %s", fTo.Label)
					} else {
						vDet = fmt.Sprintf("From %s → %s", fromLbl, toLbl)
					}
				} else if vDelta > 0 {
					vAction = "up"
					u := "FLOORS"
					if vDelta == 1 {
						u = "FLOOR"
					}
					vHead = fmt.Sprintf("GO UP %s %s", strconv.FormatFloat(vDelta, 'f', -1, 64), u)
					vDet = fmt.Sprintf("From %s → %s", fromLbl, toLbl)
				} else {
					vAction = "down"
					av := math.Abs(vDelta)
					u := "FLOORS"
					if av == 1 {
						u = "FLOOR"
					}
					vHead = fmt.Sprintf("GO DOWN %s %s", strconv.FormatFloat(av, 'f', -1, 64), u)
					vDet = fmt.Sprintf("From %s → %s", fromLbl, toLbl)
				}
			} else if fFrom.Kind == fTo.Kind && (fFrom.Kind == "height" || fFrom.Kind == "altitude") {
				vDelta = fTo.SignedValue - fFrom.SignedValue
				vUnit = "meters"
				if math.Abs(vDelta) < 1 {
					vAction, vHead = "same", fmt.Sprintf("SAME HEIGHT (%s)", fTo.Raw)
				} else if vDelta > 0 {
					vAction, vHead = "up", fmt.Sprintf("GO UP %.0f METERS", vDelta)
				} else {
					vAction, vHead = "down", fmt.Sprintf("GO DOWN %.0f METERS", math.Abs(vDelta))
				}
				vDet = fmt.Sprintf("From %s → %s", fFrom.Raw, fTo.Raw)
			} else {
				vAction = "info"
				vHead = "TARGET: " + strings.ToUpper(fTo.Label)
				vDet = fmt.Sprintf("Current: %s → Target: %s", fromLbl, toLbl)
			}
		}
	}

	arrived := meters <= 5.0 && vAction == "same"
	var hDist string
	if units == "imperial" {
		if meters < 305 {
			hDist = fmt.Sprintf("%.0f ft", math.Round(meters*3.28084))
		} else {
			hDist = fmt.Sprintf("%.2f mi", meters/1609.344)
		}
	} else {
		if meters < 1000 {
			hDist = fmt.Sprintf("%.0f m", math.Round(meters))
		} else {
			hDist = fmt.Sprintf("%.2f km", meters/1000.0)
		}
	}
	var hHead string
	if arrived {
		if b.Spot != "" {
			hHead = "Arrived at Sign " + b.Spot
		} else {
			hHead = "Arrived at " + b.Code
		}
	} else {
		hHead = fmt.Sprintf("%s %s", hDist, dirs[dIdx])
		if meters < 1000 {
			hHead += fmt.Sprintf(" (~%d steps)", steps)
		}
	}
	return Navigate3DResult{
		From: a, To: b, Arrived: arrived,
		HorizontalMeters: meters, Bearing: brg,
		Cardinal: dirs[dIdx], CardinalName: dirNames[dIdx],
		DeltaN: dN, DeltaE: dE, StepsEstimate: steps,
		VerticalAction: vAction, VerticalDelta: vDelta, VerticalUnit: vUnit,
		VerticalHeadline: vHead, VerticalDetail: vDet, HorizontalHeadline: hHead,
		TargetSign: b.Spot,
	}
}

func (e *Engine) Navigate3D(fromCode, toCode, units, refAnchorID string) (Navigate3DResult, error) {
	a, err := e.Decode(fromCode, refAnchorID)
	if err != nil {
		return Navigate3DResult{}, err
	}
	refB := refAnchorID
	if refB == "" {
		refB = a.Anchor.ID
	}
	b, err := e.Decode(toCode, refB)
	if err != nil {
		return Navigate3DResult{}, err
	}
	return e.navigate3DDecoded(a, b, units), nil
}

func formatRouteLeg(dec DecodeResult, refAnchorID string, compact bool) string {
	core15 := splitVerticalTail(dec.Code).main
	local10 := core15
	if len(core15) > 6 && core15[5] == '-' {
		local10 = core15[6:]
	}
	base := core15
	if compact && refAnchorID != "" && dec.Anchor.ID == refAnchorID {
		base = local10
	}
	return base + FormatVerticalSuffix(dec.Floor, dec.Spot, dec.FloorCheck, dec.FloorChecked)
}

func (e *Engine) BuildRouteURL(fromCode, toCode string, vias []string, note, facing string, compact bool) (RouteResult, error) {
	fStr := strings.TrimSpace(fromCode)
	tStr := strings.TrimSpace(toCode)
	var cleanVias []string
	for _, v := range vias {
		if sv := strings.TrimSpace(v); sv != "" {
			cleanVias = append(cleanVias, sv)
		}
	}
	var extraParams []string
	sn := SanitizeNote(note)
	if sn != "" {
		extraParams = append(extraParams, "n="+url.QueryEscape(sn))
	}
	fc := strings.ToUpper(strings.TrimSpace(facing))
	validFacing := ""
	switch fc {
	case "N", "NE", "E", "SE", "S", "SW", "W", "NW":
		validFacing = fc
		extraParams = append(extraParams, "d="+fc)
	}

	totalStops := 2 + len(cleanVias)
	if fStr == "" || tStr == "" {
		return RouteResult{}, errors.New("route requires at least 2 IndoorStep stops")
	}
	if totalStops > MaxRouteStops {
		return RouteResult{}, fmt.Errorf("route exceeds maximum of %d stops", MaxRouteStops)
	}

	fromDec, err := e.Decode(fStr, "")
	if err != nil {
		return RouteResult{}, err
	}
	curAnc := fromDec.Anchor.ID
	midDecs := make([]DecodeResult, 0, len(cleanVias))
	for _, vs := range cleanVias {
		vd, err := e.Decode(vs, curAnc)
		if err != nil {
			return RouteResult{}, err
		}
		midDecs = append(midDecs, vd)
		curAnc = vd.Anchor.ID
	}
	toDec, err := e.Decode(tStr, curAnc)
	if err != nil {
		return RouteResult{}, err
	}
	allStops := make([]DecodeResult, 0, len(midDecs)+2)
	allStops = append(allStops, fromDec)
	allStops = append(allStops, midDecs...)
	allStops = append(allStops, toDec)

	dedupStops := make([]DecodeResult, 0, len(allStops))
	for _, st := range allStops {
		if len(dedupStops) == 0 || dedupStops[len(dedupStops)-1].Code != st.Code {
			dedupStops = append(dedupStops, st)
		}
	}
	if len(dedupStops) < 2 {
		return RouteResult{}, errors.New("route stops are identical — enter at least 2 distinct IndoorStep locations")
	}
	allStops = dedupStops

	firstStop := allStops[0]
	lastStop := allStops[len(allStops)-1]
	var midStops []DecodeResult
	if len(allStops) > 2 {
		midStops = append([]DecodeResult(nil), allStops[1:len(allStops)-1]...)
	}
	waypoints := append([]DecodeResult(nil), allStops[:len(allStops)-1]...)

	allSameAnchor := true
	for _, st := range allStops {
		if st.Anchor.ID != firstStop.Anchor.ID {
			allSameAnchor = false
			break
		}
	}
	useCompact := compact && allSameAnchor
	stopSegs := make([]string, len(allStops))
	routeLines := make([]string, len(allStops))
	for i, st := range allStops {
		if i == 0 {
			stopSegs[i] = formatRouteLeg(st, "", false)
		} else {
			stopSegs[i] = formatRouteLeg(st, firstStop.Anchor.ID, useCompact)
		}
		if i == len(allStops)-1 {
			routeLines[i] = "Final: " + stopSegs[i]
		} else {
			routeLines[i] = fmt.Sprintf("Step %d: %s", i+1, stopSegs[i])
		}
	}
	rc := strings.Join(stopSegs, " -> ")
	rp := strings.Join(stopSegs, "/")
	qs := ""
	if len(extraParams) > 0 {
		qs = "?" + strings.Join(extraParams, "&")
	}
	var viaPtr *DecodeResult
	if len(midStops) > 0 {
		v0 := midStops[0]
		viaPtr = &v0
	}
	originMode := "gps"
	if validFacing != "" {
		originMode = "step1"
	}
	return RouteResult{
		OK: true, RouteKind: "chain", OriginMode: originMode, AllSameAnchor: allSameAnchor,
		RouteCode: rc, RoutePath: rp, RouteLines: routeLines,
		ShareURL: "https://indoorstep.org/" + rp + qs, FullShareURL: "https://indoorstep.org/" + rp + qs,
		HasVia: len(midStops) > 0, Note: sn, Facing: validFacing,
		From: firstStop, Via: viaPtr, Vias: midStops, Waypoints: waypoints, To: lastStop, Stops: allStops,
	}, nil
}

func (e *Engine) decodeRouteStopSafe(legRaw, curAnc string, seenAnchors []string) (DecodeResult, error) {
	p := parseParts(legRaw)
	if p != nil && p.isLocal && len(seenAnchors) > 1 {
		type candHit struct {
			anc string
			dec DecodeResult
		}
		var matched []candHit
		for _, candAnc := range seenAnchors {
			if e.validateInternal(legRaw, candAnc, true).Valid {
				if d, err := e.decodeInternal(legRaw, candAnc, true); err == nil {
					matched = append(matched, candHit{anc: candAnc, dec: d})
				}
			}
		}
		if len(matched) >= 2 {
			names := make([]string, len(matched))
			for i, m := range matched {
				names[i] = m.anc
			}
			return DecodeResult{}, fmt.Errorf("ambiguous 10-char local stop '%s' in a multi-city route (matches %s); include the 5-char city prefix", legRaw, strings.Join(names, " and "))
		}
		if len(matched) == 1 && matched[0].anc != curAnc {
			return DecodeResult{}, fmt.Errorf("local stop '%s' matches %s rather than previous stop's city (%s); include the 5-char prefix (%s)", legRaw, matched[0].anc, curAnc, matched[0].dec.Code)
		}
	}
	return e.Decode(legRaw, curAnc)
}

// splitRouteTokens splits a chronological v1.0 route on arrows (->/→), English "to", or canonical bare / hops.
func splitRouteTokens(pathStr string) (parts []string, ok bool) {
	// 1. Arrow chains: X1 -> X2 -> X3 (or Unicode →)
	normArrow := strings.ReplaceAll(pathStr, "→", "->")
	if strings.Contains(normArrow, "->") {
		rawParts := strings.Split(normArrow, "->")
		var out []string
		for _, p := range rawParts {
			if tp := strings.TrimSpace(p); tp != "" {
				out = append(out, tp)
			}
		}
		if len(out) >= 2 && reRoutePinStart.MatchString(out[1]) {
			return out, true
		}
	}

	// 2. Natural chronological English: from X1 to X2 [to X3]
	{
		var out []string
		hasEngTo := false
		start := 0
		i := 0
		for i < len(pathStr) {
			if i > 0 && pathStr[i] == ' ' {
				rem := strings.TrimLeft(pathStr[i:], " \t")
				remUp := strings.ToUpper(rem)
				if strings.HasPrefix(remUp, "TO ") && reRoutePinStart.MatchString(strings.TrimSpace(rem[3:])) {
					out = append(out, strings.TrimSpace(pathStr[start:i]))
					hasEngTo = true
					adv := len(pathStr[i:]) - len(rem) + 3
					i += adv
					start = i
					continue
				}
			}
			i++
		}
		if hasEngTo {
			out = append(out, strings.TrimSpace(pathStr[start:]))
			var clean []string
			for _, s := range out {
				if s != "" {
					clean = append(clean, s)
				}
			}
			if len(clean) >= 2 {
				return clean, true
			}
		}
	}

	// 3. Canonical bare-slash journey chain: X1/X2[/X3/...] (also tolerates spaces around /)
	{
		var out []string
		start := 0
		for i := 0; i < len(pathStr); i++ {
			if pathStr[i] == '/' && i+1 < len(pathStr) && reRoutePinStart.MatchString(strings.TrimSpace(pathStr[i+1:])) {
				if seg := strings.TrimSpace(pathStr[start:i]); seg != "" {
					out = append(out, seg)
				}
				start = i + 1
			}
		}
		if start > 0 {
			if seg := strings.TrimSpace(pathStr[start:]); seg != "" {
				out = append(out, seg)
			}
			if len(out) >= 2 {
				return out, true
			}
		}
	}

	return nil, false
}

func (e *Engine) ParseRoute(input, units, refAnchorID string) (RouteResult, error) {
	raw := NormalizeMultilineInput(input)
	if raw == "" || len(raw) > 65536 {
		return RouteResult{}, errors.New("empty or overlong route input")
	}
	if ver, _, ok := DetectFormatVersion(raw); ok && ver > FormatVersion {
		return RouteResult{}, fmt.Errorf("this link uses IndoorStep Format v%d; please update your app to open it", ver)
	}
	note := ExtractNoteFromURL(raw)
	movable := ExtractMovableFromURL(raw)
	facing := ""
	if !movable {
		facing = ExtractFacingFromURL(raw)
	}
	plaque := !movable && (facing != "" || ExtractFixedPlaqueFromURL(raw))
	pathStr := ExtractFromURL(raw)
	if pathStr == "" {
		pathStr = strings.SplitN(strings.SplitN(raw, "?", 2)[0], "#", 2)[0]
	}
	pathStr = strings.Trim(strings.TrimSpace(pathStr), "/")
	if strings.HasPrefix(strings.ToUpper(pathStr), "FROM ") && reRouteLegStart.MatchString(strings.TrimSpace(pathStr[5:])) {
		pathStr = strings.TrimSpace(pathStr[5:])
	}

	parts, ok := splitRouteTokens(pathStr)
	if !ok || len(parts) < 2 {
		return RouteResult{}, errors.New("not a route URL or code")
	}
	if len(parts) > MaxRouteStops {
		return RouteResult{}, fmt.Errorf("route exceeds maximum of %d stops (%d provided)", MaxRouteStops, len(parts))
	}
	fromRaw := parts[0]
	toRaw := parts[len(parts)-1]
	var viaRaws []string
	if len(parts) > 2 {
		viaRaws = parts[1 : len(parts)-1]
	}

	addSeenAnc := func(seen []string, anc string) []string {
		for _, a := range seen {
			if a == anc {
				return seen
			}
		}
		return append(seen, anc)
	}

	fromDec, err := e.Decode(fromRaw, refAnchorID)
	if err != nil {
		return RouteResult{}, fmt.Errorf("invalid origin IndoorStep: %w", err)
	}
	curAnc := fromDec.Anchor.ID
	seenAncs := []string{curAnc}
	viaDecs := make([]DecodeResult, 0, len(viaRaws))
	for i, vr := range viaRaws {
		vd, err := e.decodeRouteStopSafe(vr, curAnc, seenAncs)
		if err != nil {
			return RouteResult{}, fmt.Errorf("invalid VIA waypoint #%d: %w", i+1, err)
		}
		viaDecs = append(viaDecs, vd)
		curAnc = vd.Anchor.ID
		seenAncs = addSeenAnc(seenAncs, curAnc)
	}
	toDec, err := e.decodeRouteStopSafe(toRaw, curAnc, seenAncs)
	if err != nil {
		return RouteResult{}, fmt.Errorf("invalid destination IndoorStep: %w", err)
	}
	rawChain := make([]DecodeResult, 0, len(viaDecs)+2)
	rawChain = append(rawChain, fromDec)
	rawChain = append(rawChain, viaDecs...)
	rawChain = append(rawChain, toDec)
	chain := make([]DecodeResult, 0, len(rawChain))
	for _, st := range rawChain {
		if len(chain) == 0 || chain[len(chain)-1].Code != st.Code {
			chain = append(chain, st)
		}
	}
	if len(chain) < 2 {
		return RouteResult{}, errors.New("route stops are identical — enter at least 2 distinct IndoorStep locations")
	}
	startDec := chain[0]
	finalDec := chain[len(chain)-1]
	var midDecs []DecodeResult
	if len(chain) > 2 {
		midDecs = append([]DecodeResult(nil), chain[1:len(chain)-1]...)
	}
	nav := e.navigate3DDecoded(startDec, finalDec, units)
	legs := make([]Navigate3DResult, 0, len(chain)-1)
	totM, totS := 0.0, 0
	for i := 0; i < len(chain)-1; i++ {
		lg := e.navigate3DDecoded(chain[i], chain[i+1], units)
		legs = append(legs, lg)
		totM += lg.HorizontalMeters
		totS += lg.StepsEstimate
	}
	viaCodes := make([]string, len(midDecs))
	for i, vd := range midDecs {
		viaCodes[i] = vd.URLCode
	}
	built, _ := e.BuildRouteURL(startDec.URLCode, finalDec.URLCode, viaCodes, note, facing, true)
	if movable {
		sep := "?"
		if strings.Contains(built.ShareURL, "?") {
			sep = "&"
		}
		built.ShareURL += sep + "m=1"
		built.FullShareURL += sep + "m=1"
		built.Movable = true
	} else if plaque && facing == "" {
		sep := "?"
		if strings.Contains(built.ShareURL, "?") {
			sep = "&"
		}
		built.ShareURL += sep + "p=1"
		built.FullShareURL += sep + "p=1"
		built.Plaque = true
	}
	var viaPtr *DecodeResult
	if len(midDecs) > 0 {
		v0 := midDecs[0]
		viaPtr = &v0
	}
	originMode := "gps"
	if !movable && plaque {
		originMode = "step1"
	}
	return RouteResult{
		OK: true, RouteKind: "chain", OriginMode: originMode, Movable: movable, Plaque: plaque, AllSameAnchor: built.AllSameAnchor,
		RouteCode: built.RouteCode, RoutePath: built.RoutePath, RouteLines: built.RouteLines,
		ShareURL: built.ShareURL, FullShareURL: built.FullShareURL,
		HasVia: len(midDecs) > 0, Note: note, Facing: facing,
		From: startDec, Via: viaPtr, Vias: midDecs, Waypoints: chain[:len(chain)-1], To: finalDec, Stops: chain,
		Nav: &nav, Legs: legs, TotalMeters: math.Round(totM*10.0) / 10.0, TotalSteps: totS,
	}, nil
}

// HubTarget represents one decoded destination inside a ?hub= multi-target directory QR.
type HubTarget struct {
	DecodeResult
	Nav *Navigate3DResult
}

// HubResult represents a built or parsed multi-target Hub Directory QR (?hub=T1,T2,...).
type HubResult struct {
	OK            bool
	IsHub         bool
	Here          DecodeResult
	Targets       []HubTarget
	AllSameAnchor bool
	Facing        string
	Plaque        bool
	Note          string
	Count         int
	ShareURL      string
	QRPayload     string
}

// RouteOriginClassification holds the fixed-signpost vs. movable-parcel origin decision.
type RouteOriginClassification struct {
	OriginMode        string
	Reason            string
	StampStep1Visited bool
	IsMovableParcel   bool
	HasDistance       bool
	DistanceToStep1M  int
}

var (
	reHubQuery    = regexp.MustCompile(`(?i)[?&]hub=([^&#\s]+)`)
	reHubSplit    = regexp.MustCompile(`[|,;]+`)
	rePlaqueFlag  = regexp.MustCompile(`(?i)[?&](?:p|plaque|fixed)=(?:1|true|yes)(?:[&#]|$)`)
	reMovableFlag = regexp.MustCompile(`(?i)[?&](?:m|movable|parcel)=(?:1|true|yes)(?:[&#]|$)`)
	reVehicleSpot = regexp.MustCompile(`(?i)^(PARK|PARKING|GATE[A-Z0-9-]*|DOCK[A-Z0-9-]*|DROP[A-Z0-9-]*|VAN[A-Z0-9-]*|CURB[A-Z0-9-]*)$`)
)

// ExtractFixedPlaqueFromURL returns true when an explicit ?p=1 fixed wall-plaque flag is present.
func ExtractFixedPlaqueFromURL(raw string) bool {
	return rePlaqueFlag.MatchString(strings.TrimSpace(raw))
}

// BuildPlaqueRouteURL builds a direction-free fixed wall-plaque route URL stamped with ?p=1 (zero compass setup).
func (e *Engine) BuildPlaqueRouteURL(fromCode, toCode string, vias []string, note string, compact bool) (RouteResult, error) {
	rt, err := e.BuildRouteURL(fromCode, toCode, vias, note, "", compact)
	if err != nil {
		return RouteResult{}, err
	}
	sep := "?"
	if strings.Contains(rt.ShareURL, "?") {
		sep = "&"
	}
	rt.ShareURL += sep + "p=1"
	rt.FullShareURL += sep + "p=1"
	rt.Plaque = true
	rt.OriginMode = "step1"
	return rt, nil
}

// ExtractMovableFromURL returns true when an explicit ?m=1 movable shipping-label flag is present.
func ExtractMovableFromURL(raw string) bool {
	return reMovableFlag.MatchString(strings.TrimSpace(raw))
}

// BuildMovableRouteURL builds a courier/parcel route URL stamped with ?m=1 so scanners never anchor Step 1 as visited.
func (e *Engine) BuildMovableRouteURL(fromCode, toCode string, vias []string, note string, compact bool) (RouteResult, error) {
	rt, err := e.BuildRouteURL(fromCode, toCode, vias, note, "", compact)
	if err != nil {
		return RouteResult{}, err
	}
	sep := "?"
	if strings.Contains(rt.ShareURL, "?") {
		sep = "&"
	}
	rt.ShareURL += sep + "m=1"
	rt.FullShareURL += sep + "m=1"
	rt.Movable = true
	rt.OriginMode = "gps"
	return rt, nil
}

// IsHubInput returns true when raw contains a non-empty ?hub= multi-target query parameter.
func IsHubInput(raw string) bool {
	return reHubQuery.MatchString(strings.TrimSpace(raw))
}

// ReverseBreadcrumbRoute reverses a chronological visited trail into an Ariadne's Thread return route,
// collapsing detours/loops (A -> B -> C -> B -> D => A -> B -> D) unless keepLoops is true.
func (e *Engine) ReverseBreadcrumbRoute(trail []string, note string, keepLoops bool, units string) (RouteResult, error) {
	if len(trail) < 2 {
		return RouteResult{}, errors.New("need at least 2 breadcrumbs to build a return trail")
	}
	clean := make([]string, 0, len(trail))
	for _, c := range trail {
		c = strings.TrimSpace(c)
		if c == "" {
			continue
		}
		if len(clean) > 0 && clean[len(clean)-1] == c {
			continue
		}
		if !keepLoops {
			found := -1
			for i, prev := range clean {
				if prev == c {
					found = i
					break
				}
			}
			if found >= 0 {
				clean = clean[:found+1]
				continue
			}
		}
		clean = append(clean, c)
	}
	if len(clean) < 2 {
		return RouteResult{}, errors.New("need at least 2 distinct breadcrumb locations")
	}
	rev := make([]string, len(clean))
	for i := range clean {
		rev[i] = clean[len(clean)-1-i]
	}
	var vias []string
	if len(rev) > 2 {
		vias = rev[1 : len(rev)-1]
	}
	built, err := e.BuildRouteURL(rev[0], rev[len(rev)-1], vias, note, "", true)
	if err != nil {
		return RouteResult{}, err
	}
	return e.ParseRoute(built.ShareURL, units, "")
}

// BuildHubURL builds a compact 1-QR Multi-Target Hub Directory URL (same-anchor 10-ch local compression).
func (e *Engine) BuildHubURL(hereCode string, targetCodes []string, facing, note string, fullDomain bool) (HubResult, error) {
	hereDec, err := e.Decode(hereCode, "")
	if err != nil {
		return HubResult{}, fmt.Errorf("invalid Hub origin IndoorStep: %w", err)
	}
	if len(targetCodes) == 0 {
		return HubResult{}, errors.New("hub QR requires at least 1 target IndoorStep")
	}
	if len(targetCodes) > 25 {
		return HubResult{}, errors.New("hub QR supports at most 25 targets")
	}
	seen := map[string]bool{hereDec.Code: true}
	targets := make([]HubTarget, 0, len(targetCodes))
	allSame := true
	for i, raw := range targetCodes {
		tok := strings.TrimSpace(raw)
		if tok == "" {
			continue
		}
		td, err := e.Decode(tok, hereDec.Anchor.ID)
		if err != nil {
			return HubResult{}, fmt.Errorf("invalid Hub target #%d: %w", i+1, err)
		}
		if seen[td.Code] {
			continue
		}
		seen[td.Code] = true
		if td.Anchor.ID != hereDec.Anchor.ID {
			allSame = false
		}
		targets = append(targets, HubTarget{DecodeResult: td})
	}
	if len(targets) == 0 {
		return HubResult{}, errors.New("hub QR requires at least 1 distinct target different from origin")
	}
	pref := hereDec.Anchor.ID + "-"
	segs := make([]string, len(targets))
	for i, t := range targets {
		c := t.URLCode
		if c == "" {
			c = t.Code
		}
		if allSame && strings.HasPrefix(c, pref) {
			segs[i] = c[len(pref):]
		} else {
			segs[i] = c
		}
	}
	base := "https://indoorstep.org/"
	if fullDomain {
		base = "https://indoorstep.org/"
	}
	qs := []string{"hub=" + strings.Join(segs, ",")}
	fcRaw := strings.ToUpper(strings.TrimSpace(facing))
	fc := ""
	switch fcRaw {
	case "N", "NE", "E", "SE", "S", "SW", "W", "NW":
		fc = fcRaw
		qs = append(qs, "d="+fc)
	default:
		qs = append(qs, "p=1")
	}
	sn := SanitizeNote(note)
	if sn != "" {
		qs = append(qs, "n="+url.QueryEscape(sn))
	}
	hereSeg := hereDec.URLCode
	if hereSeg == "" {
		hereSeg = hereDec.Code
	}
	shareURL := base + hereSeg + "?" + strings.Join(qs, "&")
	return HubResult{
		OK: true, IsHub: true, Here: hereDec, Targets: targets,
		AllSameAnchor: allSame, Facing: fc, Plaque: true, Note: sn, Count: len(targets),
		ShareURL: shareURL, QRPayload: shareURL,
	}, nil
}

// ParseHub parses an IndoorStep Multi-Target Hub Directory URL (?hub=T1,T2,...).
func (e *Engine) ParseHub(input, units, refAnchorID string) (HubResult, error) {
	s := strings.TrimSpace(input)
	m := reHubQuery.FindStringSubmatch(s)
	if m == nil || m[1] == "" {
		return HubResult{}, errors.New("not an IndoorStep Hub (?hub=) URL")
	}
	basePart := strings.SplitN(s, "?", 2)[0]
	hereStr := ExtractFromURL(basePart)
	if hereStr == "" {
		hereStr = basePart
	}
	hereDec, err := e.Decode(hereStr, refAnchorID)
	if err != nil {
		return HubResult{}, fmt.Errorf("invalid Hub location code: %w", err)
	}
	rawHub := m[1]
	if dec, err := url.QueryUnescape(rawHub); err == nil {
		rawHub = dec
	}
	rawTokens := reHubSplit.Split(rawHub, -1)
	if len(rawTokens) > 25 {
		return HubResult{}, errors.New("too many Hub targets (max 25)")
	}
	seen := map[string]bool{hereDec.Code: true}
	targets := make([]HubTarget, 0, len(rawTokens))
	codes := make([]string, 0, len(rawTokens))
	for i, tok := range rawTokens {
		tok = strings.TrimSpace(tok)
		if tok == "" {
			continue
		}
		td, err := e.Decode(tok, hereDec.Anchor.ID)
		if err != nil {
			return HubResult{}, fmt.Errorf("invalid Hub target #%d ('%s'): %w", i+1, tok, err)
		}
		if seen[td.Code] {
			continue
		}
		seen[td.Code] = true
		nav := e.navigate3DDecoded(hereDec, td, units)
		targets = append(targets, HubTarget{DecodeResult: td, Nav: &nav})
		codes = append(codes, td.Code)
	}
	if len(targets) == 0 {
		return HubResult{}, errors.New("hub ?hub= has no distinct destinations")
	}
	facing := ExtractFacingFromURL(s)
	plaque := ExtractFixedPlaqueFromURL(s) || facing != ""
	note := ExtractNoteFromURL(s)
	built, err := e.BuildHubURL(hereDec.Code, codes, facing, note, false)
	if err != nil {
		return HubResult{}, err
	}
	return HubResult{
		OK: true, IsHub: true, Here: hereDec, Targets: targets,
		AllSameAnchor: built.AllSameAnchor, Facing: facing, Plaque: plaque, Note: note, Count: len(targets),
		ShareURL: built.ShareURL, QRPayload: built.QRPayload,
	}, nil
}

// ClassifyRouteOrigin distinguishes fixed wall signposts from movable parcel shipping labels.
func ClassifyRouteOrigin(route RouteResult, hasUserGPS bool, userLat, userLon float64, fromQRScan bool, maxLocalMeters float64) RouteOriginClassification {
	if maxLocalMeters <= 0 {
		maxLocalMeters = 150.0
	}
	st1 := route.From
	if len(route.Stops) > 0 {
		st1 = route.Stops[0]
	}
	if st1.Code == "" {
		return RouteOriginClassification{OriginMode: "gps", Reason: "no-step1"}
	}
	if route.Movable {
		return RouteOriginClassification{OriginMode: "gps", Reason: "movable-flag", StampStep1Visited: false, IsMovableParcel: true}
	}
	hasDist := false
	distM := 0.0
	if hasUserGPS && !math.IsNaN(userLat) && !math.IsNaN(userLon) {
		distM = VincentyMeters(userLat, userLon, st1.Lat, st1.Lon)
		hasDist = true
	}
	if route.Facing != "" || route.Plaque {
		if !fromQRScan && hasDist && distM > 500.0 {
			return RouteOriginClassification{
				OriginMode: "gps", Reason: "remote-forwarded-plaque", StampStep1Visited: false,
				IsMovableParcel: false, HasDistance: true, DistanceToStep1M: int(math.Round(distM)),
			}
		}
		reason := "fixed-plaque"
		if route.Facing != "" {
			reason = "wall-facing"
		}
		return RouteOriginClassification{
			OriginMode: "step1", Reason: reason, StampStep1Visited: true,
			HasDistance: hasDist, DistanceToStep1M: int(math.Round(distM)),
		}
	}
	if hasDist && distM > maxLocalMeters {
		return RouteOriginClassification{
			OriginMode: "gps", Reason: "remote-gps", StampStep1Visited: false,
			IsMovableParcel: true, HasDistance: true, DistanceToStep1M: int(math.Round(distM)),
		}
	}
	if fromQRScan {
		spot := strings.TrimSpace(st1.Spot)
		if spot != "" && reVehicleSpot.MatchString(spot) && st1.Floor == "" {
			return RouteOriginClassification{
				OriginMode: "gps", Reason: "vehicle-stop", StampStep1Visited: false,
				IsMovableParcel: true, HasDistance: hasDist, DistanceToStep1M: int(math.Round(distM)),
			}
		}
		return RouteOriginClassification{
			OriginMode: "step1", Reason: "indoor-signpost", StampStep1Visited: true,
			IsMovableParcel: false, HasDistance: hasDist, DistanceToStep1M: int(math.Round(distM)),
		}
	}
	om := "gps"
	if route.OriginMode == "step1" {
		om = "step1"
	}
	return RouteOriginClassification{
		OriginMode: om, Reason: "shared-link", StampStep1Visited: false,
		IsMovableParcel: false, HasDistance: hasDist, DistanceToStep1M: int(math.Round(distM)),
	}
}

// MultiDropOptimizationResult holds the optimized nearest-neighbor + floor-grouped drop order.
type MultiDropOptimizationResult struct {
	OK           bool
	OrderedCodes []string
	Stops        []DecodeResult
	BeforeMeters int
	TotalMeters  int
	SavedMeters  int
	FloorChanges int
}

// OptimizeMultiDropOrder sorts courier delivery stops by nearest horizontal distance + same-floor grouping.
func (e *Engine) OptimizeMultiDropOrder(startCode string, dropCodes []string, refAnchorID string) (MultiDropOptimizationResult, error) {
	if len(dropCodes) < 2 {
		return MultiDropOptimizationResult{}, errors.New("need at least 2 drops to optimize order")
	}
	var startDec *DecodeResult
	curRef := refAnchorID
	if strings.TrimSpace(startCode) != "" {
		if d, err := e.Decode(startCode, refAnchorID); err == nil {
			startDec = &d
			curRef = d.Anchor.ID
		}
	}
	seen := make(map[string]bool)
	items := make([]DecodeResult, 0, len(dropCodes))
	for _, raw := range dropCodes {
		d, err := e.Decode(raw, curRef)
		if err != nil || seen[d.Code] {
			continue
		}
		seen[d.Code] = true
		items = append(items, d)
	}
	if len(items) < 2 {
		return MultiDropOptimizationResult{}, errors.New("need at least 2 valid distinct drops")
	}
	flVal := func(d DecodeResult) float64 {
		if d.FloorInfo != nil && d.FloorInfo.Kind == "floor" {
			return d.FloorInfo.SignedValue
		}
		return 0
	}
	pathM := func(orig *DecodeResult, arr []DecodeResult) float64 {
		sum := 0.0
		var prev DecodeResult
		startIdx := 0
		if orig != nil {
			prev = *orig
		} else {
			prev = arr[0]
			startIdx = 1
		}
		for i := startIdx; i < len(arr); i++ {
			sum += VincentyMeters(prev.Lat, prev.Lon, arr[i].Lat, arr[i].Lon)
			prev = arr[i]
		}
		return sum
	}
	beforeM := pathM(startDec, items)
	rem := append([]DecodeResult(nil), items...)
	ordered := make([]DecodeResult, 0, len(items))
	var cur DecodeResult
	if startDec != nil {
		cur = *startDec
	} else {
		cur = rem[0]
		rem = rem[1:]
		ordered = append(ordered, cur)
	}
	flChanges := 0
	for len(rem) > 0 {
		bestI := 0
		bestCost := math.MaxFloat64
		curFl := flVal(cur)
		curHasFl := cur.Floor != ""
		curFlKey := cur.Floor
		if curFlKey == "" {
			curFlKey = "U0"
		}
		for i, cand := range rem {
			horiz := VincentyMeters(cur.Lat, cur.Lon, cand.Lat, cand.Lon)
			candFlKey := cand.Floor
			if candFlKey == "" {
				candFlKey = "U0"
			}
			flChg := (curHasFl || cand.Floor != "") && curFlKey != candFlKey
			cost := horiz
			if flChg {
				cost += 18.0 + math.Abs(flVal(cand)-curFl)*14.0
			}
			if cost < bestCost {
				bestCost = cost
				bestI = i
			}
		}
		pick := rem[bestI]
		rem = append(rem[:bestI], rem[bestI+1:]...)
		if cur.Floor != pick.Floor {
			flChanges++
		}
		ordered = append(ordered, pick)
		cur = pick
	}
	afterM := pathM(startDec, ordered)
	codes := make([]string, len(ordered))
	for i, d := range ordered {
		codes[i] = d.Code
	}
	saved := int(math.Round(beforeM - afterM))
	if saved < 0 {
		saved = 0
	}
	return MultiDropOptimizationResult{
		OK: true, OrderedCodes: codes, Stops: ordered,
		BeforeMeters: int(math.Round(beforeM)), TotalMeters: int(math.Round(afterM)),
		SavedMeters: saved, FloorChanges: flChanges,
	}, nil
}

// ExtractAccessibleFromURL returns true when a URL carries an explicit ?a=1 accessible flag.
func ExtractAccessibleFromURL(raw string) bool {
	return reAccessibleParam.MatchString(raw)
}

var (
	reAccessibleParam = regexp.MustCompile(`(?i)[?&](?:a|acc|accessible|sf|stepfree)=(?:1|true|yes)(?:[&#]|$)`)
	reAccDeny         = regexp.MustCompile(`(?i)(?:^|[\s\-_:/])(NO[\s\-_]?LIFT|LIFT[\s\-_]?OUT|OUT[\s\-_]?OF[\s\-_]?SERVICE|UNAVAILABLE|BROKEN|CLOSED|STAFF(?:[\s\-_]?ONLY|[\s\-_]?LIFT)?|FREIGHT|GOODS|DOCK|CARGO|LOADING|SERVICE[\s\-_]?LIFT|STAIR|STAIRS|STAIRWELL|STEPS|ESCALATOR|LADDER|TURNSTILE)(?:$|[\s\-_:/])`)
	reAccLiftAllow    = regexp.MustCompile(`(?i)(?:^|[\s\-_:/])(LIFT|ELEV|ELEVATOR|ASCENSEUR|AUFZUG|ASCENSOR|ASCENSORE)(?:$|[\s\-_:/])`)
	reAccRampAllow    = regexp.MustCompile(`(?i)(?:^|[\s\-_:/])(RAMP|RAMPE|RAMPA|STEP[\s\-_]?FREE|WHEELCHAIR|PMR|ACCESSIBLE)(?:$|[\s\-_:/])`)
)

// AccessibilityMeta holds structured step-free metadata for a DirectorySpot, VenueGraphNode, or VenueGraphEdge.
type AccessibilityMeta struct {
	StepFree     string  // "true", "false", "unknown", or ""
	Kind         string  // "passenger_lift", "ramp", "platform_lift", "level_door", "stairs", "escalator"
	PublicAccess *bool   // nil defaults true; false => staff/freight only
	AutoDoor     *bool   // nil defaults true; false => manual door penalty
	MaxSlopePct  float64 // > 8.3% blocked in strict wheelchair mode
	Status       string  // "operational", "out_of_service", "restricted"
}

// AccessibilityClassification holds the 3-state certainty classification and weighted equivalent-meter penalty.
type AccessibilityClassification struct {
	State        string // "verified_step_free", "inferred_step_free", "unknown", "blocked"
	Reason       string
	Kind         string
	Penalty      float64
	TrustPenalty float64
	Badge        string
}

// ClassifyAccessibility evaluates a spot/node/edge with structured-metadata-first and deny-list-first rules.
func ClassifyAccessibility(category, label, spot, status string, acc *AccessibilityMeta, blocked, isGraphEdge bool) AccessibilityClassification {
	cat := strings.ToLower(strings.TrimSpace(category))
	text := strings.TrimSpace(label + " " + spot)
	official := strings.TrimSpace(status) == "" || strings.EqualFold(status, "official")
	if blocked {
		return AccessibilityClassification{State: "blocked", Reason: "blocked", Kind: cat, Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Blocked"}
	}
	if acc != nil && (acc.Status == "out_of_service" || acc.Status == "restricted") {
		return AccessibilityClassification{State: "blocked", Reason: acc.Status, Kind: acc.Kind, Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Out of Service"}
	}
	if acc != nil && acc.PublicAccess != nil && !*acc.PublicAccess {
		return AccessibilityClassification{State: "blocked", Reason: "staff-only", Kind: acc.Kind, Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Staff / Freight Only"}
	}
	if acc != nil && strings.EqualFold(acc.StepFree, "false") {
		return AccessibilityClassification{State: "blocked", Reason: "not-step-free", Kind: acc.Kind, Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Steps / Not Step-Free"}
	}
	if acc != nil && acc.MaxSlopePct > 8.3 {
		return AccessibilityClassification{State: "blocked", Reason: "steep-slope", Kind: "ramp", Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Steep Ramp"}
	}
	if cat == "stairs" || cat == "escalator" || cat == "dock" {
		return AccessibilityClassification{State: "blocked", Reason: cat, Kind: cat, Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Stairs / Dock"}
	}
	explicitPublicOK := acc != nil && strings.EqualFold(acc.StepFree, "true") && acc.PublicAccess != nil && *acc.PublicAccess && acc.Status != "out_of_service"
	if text != "" && reAccDeny.MatchString(text) && !explicitPublicOK {
		return AccessibilityClassification{State: "blocked", Reason: "label-blocked", Kind: "blocked", Penalty: math.Inf(1), TrustPenalty: math.Inf(1), Badge: "🚫 Not Public Step-Free"}
	}
	kPen := func(kn string) float64 {
		switch strings.ToLower(kn) {
		case "ramp":
			return 8
		case "platform_lift":
			return 45
		case "passenger_lift", "lift":
			return 18
		}
		return 0
	}
	slopeP, doorP := 0.0, 0.0
	if acc != nil && acc.MaxSlopePct > 5.0 {
		slopeP = 10
	}
	if acc != nil && acc.AutoDoor != nil && !*acc.AutoDoor {
		doorP = 12
	}
	if acc != nil && strings.EqualFold(acc.StepFree, "true") {
		kind := acc.Kind
		if kind == "" {
			if cat == "ramp" {
				kind = "ramp"
			} else if cat == "lift" {
				kind = "passenger_lift"
			} else {
				kind = "level_door"
			}
		}
		bp := kPen(kind) + slopeP + doorP
		if official {
			return AccessibilityClassification{State: "verified_step_free", Reason: "verified", Kind: kind, Penalty: bp, TrustPenalty: 0, Badge: "✓ Verified Step-Free"}
		}
		return AccessibilityClassification{State: "inferred_step_free", Reason: "community-unverified", Kind: kind, Penalty: bp + 60, TrustPenalty: 60, Badge: "⚠ Unverified Community"}
	}
	if isGraphEdge && official && (acc == nil || !strings.EqualFold(acc.StepFree, "unknown")) && (cat == "ramp" || cat == "lift" || cat == "corridor") {
		kind := cat
		if cat == "lift" {
			kind = "passenger_lift"
		}
		return AccessibilityClassification{State: "verified_step_free", Reason: "official-graph", Kind: kind, Penalty: kPen(kind) + slopeP + doorP, TrustPenalty: 0, Badge: "✓ Verified Step-Free"}
	}
	isLH := cat == "lift" || (text != "" && reAccLiftAllow.MatchString(text))
	isRH := cat == "ramp" || (text != "" && reAccRampAllow.MatchString(text))
	if isLH || isRH {
		kind := "passenger_lift"
		if isRH && !isLH {
			kind = "ramp"
		}
		tp := 40.0
		if !official {
			tp = 60.0
		}
		return AccessibilityClassification{State: "inferred_step_free", Reason: "label-inferred", Kind: kind, Penalty: kPen(kind) + slopeP + doorP + tp, TrustPenalty: tp, Badge: "⚠ Inferred (Unconfirmed)"}
	}
	tp := 45.0
	if !official {
		tp = 65.0
	}
	return AccessibilityClassification{State: "unknown", Reason: "unconfirmed", Kind: cat, Penalty: doorP + tp, TrustPenalty: tp, Badge: "⚠ Step-Free Unconfirmed"}
}

// DirectorySpot represents an Area / Building QR Directory entry for dynamic campus routing.
type DirectorySpot struct {
	ID       string
	Code     string
	Label    string
	Building string
	Category string
	Status   string
}

// VenueGraphNode represents a node in an optional Campus / Building Corridor Graph.
type VenueGraphNode struct {
	ID            string
	Code          string
	Label         string
	Kind          string
	Accessibility *AccessibilityMeta
}

// VenueGraphEdge represents a walkable corridor, lift, stair, or ramp edge.
type VenueGraphEdge struct {
	From          string
	To            string
	Type          string
	Meters        float64
	OneWay        bool
	Blocked       bool
	Accessibility *AccessibilityMeta
}

// VenueGraph holds an optional lightweight indoor/campus corridor graph.
type VenueGraph struct {
	ID     string
	Name   string
	Status string
	Nodes  []VenueGraphNode
	Edges  []VenueGraphEdge
}

// OptimalAreaRouteStop represents one stop along a dynamically computed optimal area route.
type OptimalAreaRouteStop struct {
	Code     string
	Label    string
	Floor    string
	Lat      float64
	Lon      float64
	Category string
	Role     string
}

// OptimalAreaRouteResult holds the output of the 3-tier dynamic area router.
type OptimalAreaRouteResult struct {
	OK            bool
	Tier          int
	TierName      string
	MethodLabel   string
	StepFree      bool
	TwoPhase      bool
	OutdoorMeters int
	TotalMeters   int
	TotalSteps    int
	Stops         []OptimalAreaRouteStop
	ViaConnectors []string
	RouteCode     string
	ShareURL      string
	Warning       string
}

// ComputeOptimalAreaRoute dynamically computes the optimal route from an arbitrary GPS/plaque origin
// to a directory target (Tier 1 Venue Graph A* -> Tier 2 Smart Connectors -> Tier 3 Direct 3D Vector).
func (e *Engine) ComputeOptimalAreaRoute(fromCode, targetCode string, spots []DirectorySpot, graphs []VenueGraph, stepFree, includeUnreviewed bool) (OptimalAreaRouteResult, error) {
	fromDec, err := e.Decode(fromCode, "")
	if err != nil {
		return OptimalAreaRouteResult{}, fmt.Errorf("invalid origin code: %w", err)
	}
	targetDec, err := e.Decode(targetCode, "")
	if err != nil {
		return OptimalAreaRouteResult{}, fmt.Errorf("invalid target code: %w", err)
	}
	normBldg := func(s string) string {
		return strings.Join(strings.Fields(strings.ToLower(strings.TrimSpace(s))), " ")
	}
	fromLabel := fromDec.Spot
	if fromLabel == "" {
		fromLabel = fromDec.Code
	}
	targetLabel := targetDec.Spot
	if targetLabel == "" {
		targetLabel = targetDec.Code
	}
	fromBldg, targetBldg, fromCat, targetCat := "", "", "", ""
	type decDir struct {
		spot     DirectorySpot
		dec      DecodeResult
		bldgNorm string
		official bool
		isLift   bool
		isStairs bool
		isEnt    bool
	}
	decodedDir := make([]decDir, 0, len(spots))
	for _, sp := range spots {
		d, err := e.Decode(sp.Code, "")
		if err != nil {
			continue
		}
		stLow := strings.ToLower(strings.TrimSpace(sp.Status))
		if stLow == "" {
			stLow = "official"
		}
		cat := strings.ToLower(strings.TrimSpace(sp.Category))
		lbl := sp.Label
		if lbl == "" {
			if d.Spot != "" {
				lbl = d.Spot
			} else {
				lbl = d.Code
			}
		}
		lblLow := strings.ToLower(lbl + " " + d.Spot)
		isLift := cat == "lift" || strings.Contains(lblLow, "lift") || strings.Contains(lblLow, "elevator")
		isStairs := !isLift && (cat == "stairs" || strings.Contains(lblLow, "stair") || strings.Contains(lblLow, "escalator"))
		isEnt := !isLift && !isStairs && (cat == "entrance" || ((strings.Contains(lblLow, "entrance") || strings.Contains(lblLow, "gate") || strings.Contains(lblLow, "door") || strings.Contains(lblLow, "lobby") || strings.Contains(lblLow, "reception")) && !strings.Contains(lblLow, "delivery") && !strings.Contains(lblLow, "dock") && !strings.Contains(lblLow, "service")))
		if d.Code == targetDec.Code {
			if targetBldg == "" {
				targetBldg = sp.Building
			}
			if targetCat == "" {
				targetCat = cat
			}
			if sp.Label != "" {
				targetLabel = sp.Label
			}
		}
		if d.Code == fromDec.Code {
			if fromBldg == "" {
				fromBldg = sp.Building
			}
			if fromCat == "" {
				fromCat = cat
			}
			if sp.Label != "" {
				fromLabel = sp.Label
			}
		}
		decodedDir = append(decodedDir, decDir{
			spot: DirectorySpot{ID: sp.ID, Code: d.Code, Label: lbl, Building: sp.Building, Category: cat, Status: stLow},
			dec: d, bldgNorm: normBldg(sp.Building), official: stLow == "official",
			isLift: isLift, isStairs: isStairs, isEnt: isEnt,
		})
	}
	directNav := e.navigate3DDecoded(fromDec, targetDec, "metric")
	if fromDec.Code == targetDec.Code {
		return OptimalAreaRouteResult{
			OK: true, Tier: 3, TierName: "arrived", MethodLabel: "Already at Destination", StepFree: stepFree,
			Stops: []OptimalAreaRouteStop{{Code: targetDec.Code, Label: targetLabel, Floor: targetDec.Floor, Lat: targetDec.Lat, Lon: targetDec.Lon, Category: targetCat, Role: "target"}},
			RouteCode: targetDec.Code,
		}, nil
	}
	finalize := func(tier int, tierName, method string, raw []OptimalAreaRouteStop, warn string) OptimalAreaRouteResult {
		stops := make([]OptimalAreaRouteStop, 0, len(raw))
		for _, st := range raw {
			if len(stops) > 0 && stops[len(stops)-1].Code == st.Code {
				if st.Role == "target" {
					stops[len(stops)-1] = st
				}
				continue
			}
			stops = append(stops, st)
		}
		tot := 0.0
		for i := 0; i < len(stops)-1; i++ {
			tot += VincentyMeters(stops[i].Lat, stops[i].Lon, stops[i+1].Lat, stops[i+1].Lon)
		}
		tm := int(math.Round(tot))
		tSteps := 0
		if tm > 0 {
			tSteps = int(math.Max(1, math.Round(float64(tm)/0.72)))
		}
		vias := make([]string, 0)
		viaCodes := make([]string, 0)
		for i := 1; i < len(stops)-1; i++ {
			vias = append(vias, stops[i].Label)
			viaCodes = append(viaCodes, stops[i].Code)
		}
		rCode := stops[0].Code + " -> " + stops[len(stops)-1].Code
		sURL := ""
		if len(stops) >= 2 {
			if rt, err := e.BuildRouteURL(stops[0].Code, stops[len(stops)-1].Code, viaCodes, targetLabel, "", true); err == nil && rt.OK {
				rCode = rt.RouteCode
				sURL = rt.ShareURL
			}
		}
		return OptimalAreaRouteResult{
			OK: true, Tier: tier, TierName: tierName, MethodLabel: method, StepFree: stepFree,
			TotalMeters: tm, TotalSteps: tSteps, Stops: stops, ViaConnectors: vias,
			RouteCode: rCode, ShareURL: sURL, Warning: warn,
		}
	}

	// Tier 1: Campus / Venue Corridor Graph (Dijkstra)
	type gNode struct {
		raw   VenueGraphNode
		dec   DecodeResult
		floor string
	}
	solveGraph := func(g VenueGraph, sf bool, startOverride string) ([]gNode, float64, float64, float64, bool, bool) {
		nmap := map[string]gNode{}
		nodes := make([]gNode, 0, len(g.Nodes))
		for _, n := range g.Nodes {
			d, err := e.Decode(n.Code, "")
			if err != nil {
				continue
			}
			fl := d.Floor
			if fl == "" {
				fl = "U0"
			}
			gn := gNode{raw: n, dec: d, floor: fl}
			nmap[n.ID] = gn
			nodes = append(nodes, gn)
		}
		if len(nodes) == 0 {
			return nil, 0, 0, 0, false, false
		}
		snap := func(dec DecodeResult) (gNode, float64, bool) {
			fl := dec.Floor
			if fl == "" {
				fl = "U0"
			}
			found := false
			var best gNode
			bestD := math.MaxFloat64
			for _, nd := range nodes {
				if nd.floor != fl {
					continue
				}
				dm := VincentyMeters(dec.Lat, dec.Lon, nd.dec.Lat, nd.dec.Lon)
				if dm < bestD {
					bestD, best, found = dm, nd, true
				}
			}
			if !found {
				for _, nd := range nodes {
					dm := VincentyMeters(dec.Lat, dec.Lon, nd.dec.Lat, nd.dec.Lon)
					if dm < bestD {
						bestD, best, found = dm, nd, true
					}
				}
			}
			return best, bestD, found
		}
		var sNd gNode
		sSnap, sOK := 0.0, false
		if startOverride != "" {
			if ov, ok := nmap[startOverride]; ok {
				sNd, sSnap, sOK = ov, 0, true
			}
		} else {
			sNd, sSnap, sOK = snap(fromDec)
		}
		eNd, eSnap, eOK := snap(targetDec)
		if !sOK || !eOK || eSnap > 120 {
			return nil, 0, 0, 0, false, false
		}
		if startOverride == "" && sSnap > 120 {
			return nil, 0, sSnap, eSnap, false, true
		}
		nodeBlocked := func(nd gNode) bool {
			if nd.raw.ID == sNd.raw.ID || nd.raw.ID == eNd.raw.ID {
				return false
			}
			if sf {
				c := ClassifyAccessibility(nd.raw.Kind, nd.raw.Label, nd.dec.Spot, g.Status, nd.raw.Accessibility, false, false)
				if c.State == "blocked" {
					isSt := nd.raw.Kind == "stairs" || nd.raw.Kind == "escalator"
					if c.Reason == "stairs" || c.Reason == "escalator" || (isSt && (c.Reason == "not-step-free" || c.Reason == "label-blocked")) {
						return false
					}
					return true
				}
			}
			return false
		}
		type adjE struct {
			to   string
			cost float64
		}
		adj := map[string][]adjE{}
		for _, ed := range g.Edges {
			if ed.Blocked {
				continue
			}
			a, okA := nmap[ed.From]
			b, okB := nmap[ed.To]
			if !okA || !okB || nodeBlocked(a) || nodeBlocked(b) {
				continue
			}
			et := strings.ToLower(strings.TrimSpace(ed.Type))
			eAcc := ClassifyAccessibility(et, "", "", g.Status, ed.Accessibility, ed.Blocked, true)
			if sf && (et == "stairs" || et == "escalator" || eAcc.State == "blocked") {
				continue
			}
			dm := ed.Meters
			if dm <= 0 {
				dm = math.Max(4, math.Round(VincentyMeters(a.dec.Lat, a.dec.Lon, b.dec.Lat, b.dec.Lon)))
			}
			cost := dm
			if sf {
				if !math.IsInf(eAcc.Penalty, 1) {
					cost += eAcc.Penalty
				}
				if b.raw.Kind == "entrance" || b.raw.Kind == "gate" || b.raw.Kind == "lift" || b.raw.Kind == "ramp" {
					bAcc := ClassifyAccessibility(b.raw.Kind, b.raw.Label, b.dec.Spot, g.Status, b.raw.Accessibility, false, false)
					if !math.IsInf(bAcc.TrustPenalty, 1) {
						cost += bAcc.TrustPenalty
					}
					if b.raw.Accessibility != nil && b.raw.Accessibility.AutoDoor != nil && !*b.raw.Accessibility.AutoDoor {
						cost += 12
					}
				}
			} else {
				if et == "lift" {
					cost += 18
				} else if et == "stairs" {
					cost += 14
				} else if et == "escalator" {
					cost += 10
				}
			}
			adj[a.raw.ID] = append(adj[a.raw.ID], adjE{to: b.raw.ID, cost: cost})
			if !ed.OneWay {
				adj[b.raw.ID] = append(adj[b.raw.ID], adjE{to: a.raw.ID, cost: cost})
			}
		}
		distM := map[string]float64{}
		prevID := map[string]string{}
		vis := map[string]bool{}
		for _, nd := range nodes {
			distM[nd.raw.ID] = math.MaxFloat64
		}
		distM[sNd.raw.ID] = 0
		for {
			u := ""
			bestD := math.MaxFloat64
			for _, nd := range nodes {
				if !vis[nd.raw.ID] && distM[nd.raw.ID] < bestD {
					bestD, u = distM[nd.raw.ID], nd.raw.ID
				}
			}
			if u == "" || u == eNd.raw.ID {
				break
			}
			vis[u] = true
			for _, nb := range adj[u] {
				if distM[u]+nb.cost < distM[nb.to] {
					distM[nb.to] = distM[u] + nb.cost
					prevID[nb.to] = u
				}
			}
		}
		if distM[eNd.raw.ID] >= math.MaxFloat64/2 {
			return nil, 0, 0, 0, false, false
		}
		path := []gNode{}
		cur := eNd.raw.ID
		for {
			path = append(path, nmap[cur])
			if cur == sNd.raw.ID {
				break
			}
			p, ok := prevID[cur]
			if !ok {
				return nil, 0, 0, 0, false, false
			}
			cur = p
		}
		for i, j := 0, len(path)-1; i < j; i, j = i+1, j-1 {
			path[i], path[j] = path[j], path[i]
		}
		return path, distM[eNd.raw.ID] + sSnap + eSnap, sSnap, eSnap, true, false
	}

	var bestPath []gNode
	bestGName := ""
	bestGScore := math.MaxFloat64
	bestSSnap, bestESnap := 0.0, 0.0
	bestTwoPhase := false
	bestOutM := 0
	graphSFBlocked := false
	for _, g := range graphs {
		p, sc, ss, es, ok, needsTP := solveGraph(g, stepFree, "")
		if needsTP {
			for _, n := range g.Nodes {
				k := strings.ToLower(strings.TrimSpace(n.Kind))
				if k != "entrance" && k != "gate" {
					continue
				}
				dEnt, err := e.Decode(n.Code, "")
				if err != nil {
					continue
				}
				entAcc := ClassifyAccessibility(k, n.Label, dEnt.Spot, g.Status, n.Accessibility, false, false)
				if stepFree && entAcc.State == "blocked" {
					continue
				}
				p2, sc2, _, es2, ok2, _ := solveGraph(g, stepFree, n.ID)
				if !ok2 {
					continue
				}
				outM := VincentyMeters(fromDec.Lat, fromDec.Lon, dEnt.Lat, dEnt.Lon)
				totSc := outM + sc2
				if stepFree && !math.IsInf(entAcc.TrustPenalty, 1) {
					totSc += entAcc.TrustPenalty
				}
				if totSc < bestGScore {
					bestPath, bestGScore, bestSSnap, bestESnap = p2, totSc, outM, es2
					bestTwoPhase, bestOutM = true, int(math.Round(outM))
					bestGName = g.Name
					if bestGName == "" {
						bestGName = "Campus Graph"
					}
				}
			}
		} else if ok && sc < bestGScore {
			bestPath, bestGScore, bestSSnap, bestESnap = p, sc, ss, es
			bestTwoPhase, bestOutM = false, 0
			bestGName = g.Name
			if bestGName == "" {
				bestGName = "Campus Graph"
			}
		} else if !ok && stepFree {
			if _, _, _, _, ok2, _ := solveGraph(g, false, ""); ok2 {
				graphSFBlocked = true
			}
		}
	}
	if len(bestPath) > 0 {
		gStops := make([]OptimalAreaRouteStop, 0, len(bestPath)+2)
		if bestTwoPhase || (fromDec.Code != bestPath[0].dec.Code && bestSSnap > 6) {
			gStops = append(gStops, OptimalAreaRouteStop{Code: fromDec.Code, Label: fromLabel, Floor: fromDec.Floor, Lat: fromDec.Lat, Lon: fromDec.Lon, Category: fromCat, Role: "origin"})
		}
		for i, nd := range bestPath {
			lbl := nd.raw.Label
			if lbl == "" {
				lbl = nd.raw.ID
			}
			role := "waypoint"
			if i == 0 && len(gStops) == 0 {
				role = "origin"
			} else if i == len(bestPath)-1 && nd.dec.Code == targetDec.Code {
				role = "target"
			} else if nd.raw.Kind == "lift" || nd.raw.Kind == "stairs" || nd.raw.Kind == "ramp" {
				role = "connector"
			} else if nd.raw.Kind == "entrance" || nd.raw.Kind == "gate" {
				role = "entrance"
			}
			gStops = append(gStops, OptimalAreaRouteStop{Code: nd.dec.Code, Label: lbl, Floor: nd.floor, Lat: nd.dec.Lat, Lon: nd.dec.Lon, Category: nd.raw.Kind, Role: role})
		}
		if targetDec.Code != bestPath[len(bestPath)-1].dec.Code && bestESnap > 6 {
			gStops = append(gStops, OptimalAreaRouteStop{Code: targetDec.Code, Label: targetLabel, Floor: targetDec.Floor, Lat: targetDec.Lat, Lon: targetDec.Lon, Category: targetCat, Role: "target"})
		}
		suffix := " · Optimal A*"
		if stepFree {
			suffix = " · Step-Free A*"
		}
		tName := "venue-graph"
		mLbl := bestGName + suffix
		if bestTwoPhase {
			tName = "two-phase-graph"
			mLbl = "Two-Phase: Outdoor GPS → " + bestGName + suffix
		}
		resOut := finalize(1, tName, mLbl, gStops, "")
		resOut.TwoPhase = bestTwoPhase
		resOut.OutdoorMeters = bestOutM
		return resOut, nil
	}

	// Tier 2: Zero-Graph Smart Connector Routing
	tBldg := normBldg(targetBldg)
	fBldg := normBldg(fromBldg)
	cands := make([]decDir, 0)
	for _, sp := range decodedDir {
		if sp.dec.Code == fromDec.Code || sp.dec.Code == targetDec.Code {
			continue
		}
		if !sp.official && !includeUnreviewed {
			continue
		}
		if sp.isLift || sp.isStairs || sp.isEnt {
			cands = append(cands, sp)
		}
	}
	sfWarn := ""
	if graphSFBlocked {
		sfWarn = "No step-free path available in campus graph — check lift availability."
	}
	needVert := directNav.VerticalAction == "up" || directNav.VerticalAction == "down"
	if needVert {
		pool := make([]decDir, 0)
		bVerts := make([]decDir, 0)
		for _, c := range cands {
			if !c.isLift && !c.isStairs {
				continue
			}
			if (tBldg != "" && c.bldgNorm == tBldg) || (fBldg != "" && c.bldgNorm == fBldg) {
				bVerts = append(bVerts, c)
			}
		}
		if len(bVerts) > 0 {
			pool = bVerts
		} else {
			rad := math.Max(150, directNav.HorizontalMeters*1.5)
			for _, c := range cands {
				if (c.isLift || c.isStairs) && VincentyMeters(c.dec.Lat, c.dec.Lon, targetDec.Lat, targetDec.Lon) <= rad {
					pool = append(pool, c)
				}
			}
		}
		var bestV *decDir
		bestVS := math.MaxFloat64
		maxDet := math.Max(140, directNav.HorizontalMeters*2.6+60)
		for i := range pool {
			v := &pool[i]
			if stepFree && !v.isLift {
				continue
			}
			d1 := VincentyMeters(fromDec.Lat, fromDec.Lon, v.dec.Lat, v.dec.Lon)
			d2 := VincentyMeters(v.dec.Lat, v.dec.Lon, targetDec.Lat, targetDec.Lon)
			if d1+d2 > maxDet {
				continue
			}
			pen := 14.0
			if v.isLift {
				if stepFree {
					pen = 0
				} else {
					pen = 10
				}
			}
			if !v.official {
				pen += 25
			}
			if d1+d2+pen < bestVS {
				bestVS, bestV = d1+d2+pen, v
			}
		}
		if bestV != nil {
			chain := []OptimalAreaRouteStop{{Code: fromDec.Code, Label: fromLabel, Floor: fromDec.Floor, Lat: fromDec.Lat, Lon: fromDec.Lon, Category: fromCat, Role: "origin"}}
			isOut := (fromDec.Floor == "" || fromDec.Floor == "U0") && (fBldg == "" || fBldg != tBldg)
			dToV := VincentyMeters(fromDec.Lat, fromDec.Lon, bestV.dec.Lat, bestV.dec.Lon)
			if isOut && tBldg != "" && dToV > 25 {
				var bestE *decDir
				bestES := math.MaxFloat64
				for i := range cands {
					ec := &cands[i]
					if !ec.isEnt || ec.bldgNorm != tBldg {
						continue
					}
					de1 := VincentyMeters(fromDec.Lat, fromDec.Lon, ec.dec.Lat, ec.dec.Lon)
					de2 := VincentyMeters(ec.dec.Lat, ec.dec.Lon, bestV.dec.Lat, bestV.dec.Lon)
					if de1 <= 8 || de2 <= 8 || de1+de2 > dToV*1.5+35 {
						continue
					}
					sc := de1 + de2
					if !ec.official {
						sc += 25
					}
					if sc < bestES {
						bestES, bestE = sc, ec
					}
				}
				if bestE != nil {
					chain = append(chain, OptimalAreaRouteStop{Code: bestE.dec.Code, Label: bestE.spot.Label, Floor: bestE.dec.Floor, Lat: bestE.dec.Lat, Lon: bestE.dec.Lon, Category: "entrance", Role: "entrance"})
				}
			}
			vCat := "stairs"
			if bestV.isLift {
				vCat = "lift"
			}
			chain = append(chain, OptimalAreaRouteStop{Code: bestV.dec.Code, Label: bestV.spot.Label, Floor: bestV.dec.Floor, Lat: bestV.dec.Lat, Lon: bestV.dec.Lon, Category: vCat, Role: "connector"})
			chain = append(chain, OptimalAreaRouteStop{Code: targetDec.Code, Label: targetLabel, Floor: targetDec.Floor, Lat: targetDec.Lat, Lon: targetDec.Lon, Category: targetCat, Role: "target"})
			viaNames := make([]string, 0)
			for i := 1; i < len(chain)-1; i++ {
				viaNames = append(viaNames, chain[i].Label)
			}
			return finalize(2, "smart-connector", "Smart Area Route · via "+strings.Join(viaNames, " → "), chain, sfWarn), nil
		} else if stepFree && len(pool) > 0 {
			sfWarn = "No step-free lift registered for this building — showing direct 3D bearing."
		}
	} else if directNav.HorizontalMeters > 25 {
		if fBldg == "" || fBldg != tBldg || directNav.HorizontalMeters > 45 {
			var bestE *decDir
			bestES := math.MaxFloat64
			for i := range cands {
				ec := &cands[i]
				if !ec.isEnt {
					continue
				}
				if tBldg != "" && ec.bldgNorm != tBldg {
					continue
				}
				if tBldg == "" && VincentyMeters(ec.dec.Lat, ec.dec.Lon, targetDec.Lat, targetDec.Lon) > 120 {
					continue
				}
				de1 := VincentyMeters(fromDec.Lat, fromDec.Lon, ec.dec.Lat, ec.dec.Lon)
				de2 := VincentyMeters(ec.dec.Lat, ec.dec.Lon, targetDec.Lat, targetDec.Lon)
				if de1 <= 8 || de2 <= 8 || de1+de2 > directNav.HorizontalMeters*1.85+30 {
					continue
				}
				sc := de1 + de2
				if !ec.official {
					sc += 25
				}
				if sc < bestES {
					bestES, bestE = sc, ec
				}
			}
			if bestE != nil {
				chain := []OptimalAreaRouteStop{
					{Code: fromDec.Code, Label: fromLabel, Floor: fromDec.Floor, Lat: fromDec.Lat, Lon: fromDec.Lon, Category: fromCat, Role: "origin"},
					{Code: bestE.dec.Code, Label: bestE.spot.Label, Floor: bestE.dec.Floor, Lat: bestE.dec.Lat, Lon: bestE.dec.Lon, Category: "entrance", Role: "entrance"},
					{Code: targetDec.Code, Label: targetLabel, Floor: targetDec.Floor, Lat: targetDec.Lat, Lon: targetDec.Lon, Category: targetCat, Role: "target"},
				}
				return finalize(2, "smart-connector", "Smart Area Route · via "+bestE.spot.Label, chain, sfWarn), nil
			}
		}
	}

	// Tier 3: Direct 3D Vector Fallback
	return finalize(3, "direct-3d", "Direct 3D Bearing", []OptimalAreaRouteStop{
		{Code: fromDec.Code, Label: fromLabel, Floor: fromDec.Floor, Lat: fromDec.Lat, Lon: fromDec.Lon, Category: fromCat, Role: "origin"},
		{Code: targetDec.Code, Label: targetLabel, Floor: targetDec.Floor, Lat: targetDec.Lat, Lon: targetDec.Lon, Category: targetCat, Role: "target"},
	}, sfWarn), nil
}

// Embedded 173 iconic Tier-0 world metros (zero-external-file operation)
const tier0MetroPack = `GBLON|51.507351|-0.127758|London
GBLHR|51.470022|-0.454295|London Heathrow
GBMAN|53.480759|-2.242631|Manchester
GBBHX|52.486243|-1.890401|Birmingham
GBEDI|55.953252|-3.188267|Edinburgh
GBGLW|55.864237|-4.251806|Glasgow
GBBRS|51.454513|-2.587910|Bristol
GBLIV|53.408371|-2.991573|Liverpool
GBLDS|53.800755|-1.549077|Leeds
GBOXF|51.752021|-1.257726|Oxford
GBCAM|52.205337|0.121817|Cambridge
GBCDF|51.481581|-3.179090|Cardiff
GBBEL|54.597285|-5.930120|Belfast
FRPAR|48.853410|2.348800|Paris
FRLYO|45.764043|4.835659|Lyon
FRMAR|43.296950|5.381070|Marseille
DEBER|52.520007|13.404954|Berlin
DEMUC|48.137154|11.576124|Munich
DEFRA|50.110922|8.682127|Frankfurt
DEHAM|53.551085|9.993682|Hamburg
ESMAD|40.416775|-3.703790|Madrid
ESBCN|41.387015|2.170047|Barcelona
ITROM|41.895466|12.482324|Rome
ITMIL|45.464204|9.189982|Milan
ITNAP|40.852160|14.268110|Naples
NLAMS|52.373056|4.892222|Amsterdam
NLROT|51.922500|4.479170|Rotterdam
BEBRU|50.846557|4.351697|Brussels
CHZRH|47.376887|8.541694|Zurich
CHGVA|46.204391|6.143158|Geneva
ATVIE|48.208174|16.373819|Vienna
CZPRG|50.087811|14.420460|Prague
PLWAW|52.229676|21.012229|Warsaw
DKCPH|55.676097|12.568337|Copenhagen
SESTO|59.329323|18.068581|Stockholm
NOOSL|59.913869|10.752245|Oslo
FIHEL|60.169856|24.938379|Helsinki
NOBGO|60.391263|5.322054|Bergen
FITMP|61.497752|23.760954|Tampere
FITKU|60.451813|22.266630|Turku
NOTRD|63.430515|10.395053|Trondheim
ISREK|64.146582|-21.942635|Reykjavik
IEDUB|53.349805|-6.260310|Dublin
PTLIS|38.713909|-9.139400|Lisbon
GRATH|37.975496|23.734827|Athens
TRIST|41.008238|28.978359|Istanbul
TRANK|39.919870|32.854270|Ankara
RUMOS|55.752040|37.617810|Moscow
RUSAI|59.938630|30.314130|Saint Petersburg
UAKYI|50.454660|30.523800|Kyiv
HUBUD|47.498350|19.040450|Budapest
ROBUC|44.432250|26.106260|Bucharest
INDEL|28.631451|77.216667|New Delhi
INBLR|12.975600|77.599300|Bengaluru
INWFD|12.969800|77.795000|Bengaluru Whitefield
INBOM|18.938771|72.835335|Mumbai
INMAA|13.082680|80.270718|Chennai
INHYD|17.385044|78.486671|Hyderabad
INCCU|22.572646|88.363895|Kolkata
INPNQ|18.520430|73.856744|Pune
INCJB|11.016844|76.955832|Coimbatore
INCOK|9.931233|76.267304|Kochi
INAMD|23.022505|72.571362|Ahmedabad
INJAI|26.912434|75.787271|Jaipur
INLKO|26.846694|80.946166|Lucknow
INIXC|30.733315|76.779418|Chandigarh
INAGR|27.176670|78.008075|Agra
INSUR|21.195940|72.830230|Surat
ININD|22.717920|75.833300|Indore
INBHO|23.254690|77.402890|Bhopal
INPAT|25.594080|85.135630|Patna
INVAR|25.316680|83.010410|Varanasi
INMYS|12.297910|76.639250|Mysuru
INMAN|12.917230|74.856030|Mangaluru
INTHI|8.485500|76.949240|Thiruvananthapuram
INMAD|9.919000|78.119530|Madurai
INVIJ|16.507450|80.646600|Vijayawada
INNAG|21.146310|79.084910|Nagpur
INTHA|19.197040|72.963550|Thane
INGHA|28.665350|77.439150|Ghaziabad
INFAR|28.411240|77.313160|Faridabad
PKKHI|24.860734|67.001136|Karachi
PKLHE|31.520370|74.358747|Lahore
PKHYD|25.396890|68.377180|Hyderabad
PKRAW|33.597330|73.047900|Rawalpindi
BDDAC|23.810332|90.412518|Dhaka
LKCMB|6.927079|79.861243|Colombo
NPKTM|27.717245|85.323961|Kathmandu
JPTYO|35.681236|139.767125|Tokyo
JPOSA|34.702485|135.495951|Osaka
JPKYO|34.985849|135.758767|Kyoto
JPYOK|35.433330|139.650000|Yokohama
JPNAG|35.181470|136.906410|Nagoya
JPSAP|43.066670|141.350000|Sapporo
JPFKK|33.600000|130.416670|Fukuoka
KRSEL|37.566535|126.977969|Seoul
KRBUS|35.101680|129.030040|Busan
CNBJS|39.904211|116.407395|Beijing
CNSHA|31.230416|121.473701|Shanghai
CNSZX|22.543099|114.057868|Shenzhen
CNGUA|23.116670|113.250000|Guangzhou
CNCHE|30.666670|104.066670|Chengdu
CNHAN|30.293650|120.161420|Hangzhou
CNWUH|30.583330|114.266670|Wuhan
CNXAN|34.258330|108.928610|Xi'an
CNCHO|29.560260|106.557710|Chongqing
CNTIA|39.142220|117.176670|Tianjin
HKHKG|22.281944|114.158056|Hong Kong
TWTPE|25.047908|121.517315|Taipei
SGSIN|1.286920|103.854570|Singapore
MYKUL|3.149922|101.694462|Kuala Lumpur
THBKK|13.756331|100.501765|Bangkok
IDJKT|-6.175392|106.827153|Jakarta
PHMNL|14.582640|120.978689|Manila
VNSGN|10.776889|106.700806|Ho Chi Minh City
VNHAN|21.024500|105.841170|Hanoi
AEDXB|25.197197|55.274376|Dubai
AEAUH|24.453884|54.377344|Abu Dhabi
SARUH|24.713552|46.675296|Riyadh
SAJED|21.490120|39.186240|Jeddah
QADOH|25.285447|51.531040|Doha
OMMUS|23.584130|58.407780|Muscat
ILTEL|32.080880|34.780570|Tel Aviv
ILJER|31.769040|35.216330|Jerusalem
EGCAI|30.044420|31.235712|Cairo
EGALE|31.201760|29.915820|Alexandria
ZAJNB|-26.204103|28.047305|Johannesburg
ZACPT|-33.924869|18.424055|Cape Town
KENBO|-1.286389|36.817223|Nairobi
NGLOS|6.454066|3.394673|Lagos
NGABU|9.057850|7.495080|Abuja
GHACC|5.556020|-0.196900|Accra
ETADD|9.024970|38.746890|Addis Ababa
MACAS|33.588310|-7.611380|Casablanca
TZDAR|-6.823490|39.269510|Dar es Salaam
USNYC|40.758000|-73.985500|New York
USLAX|34.052234|-118.243685|Los Angeles
USCHI|41.878114|-87.629798|Chicago
USSFO|37.774929|-122.419416|San Francisco
USSJC|37.338208|-121.886329|San Jose
USSEA|47.606209|-122.332071|Seattle
USBOS|42.360082|-71.058880|Boston
USMIA|25.761680|-80.191790|Miami
USWAS|38.897676|-77.036530|Washington DC
USDFW|32.776664|-96.796988|Dallas
USHOU|29.760427|-95.369803|Houston
USATL|33.748995|-84.387982|Atlanta
USPHL|39.952584|-75.165222|Philadelphia
USPHX|33.448377|-112.074037|Phoenix
USDEN|39.739236|-104.990251|Denver
USATX|30.267153|-97.743061|Austin
USLAS|36.174970|-115.137220|Las Vegas
USSDI|32.715710|-117.164720|San Diego
USPOR|45.523450|-122.676210|Portland
USMIN|44.979970|-93.263840|Minneapolis
USANC|61.218056|-149.900278|Anchorage
CATOR|43.653226|-79.383184|Toronto
CAVAN|49.282729|-123.120738|Vancouver
CAMTR|45.501689|-73.567256|Montreal
CAOTT|45.411170|-75.698120|Ottawa
MXMEX|19.432608|-99.133208|Mexico City
BRSAO|-23.550520|-46.633309|Sao Paulo
BRRIO|-22.906847|-43.172896|Rio de Janeiro
BRBRA|-15.779720|-47.929720|Brasilia
ARBUE|-34.603739|-58.381570|Buenos Aires
CLSCL|-33.437778|-70.650278|Santiago
COBOG|4.598056|-74.075833|Bogota
PELIM|-12.043180|-77.028240|Lima
AUSYD|-33.868820|151.209296|Sydney
AUMEL|-37.813628|144.963058|Melbourne
AUBNE|-27.469771|153.025124|Brisbane
AUPER|-31.952240|115.861400|Perth
NZAKL|-36.848460|174.763332|Auckland`
