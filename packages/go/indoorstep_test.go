package indoorstep

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type testVector struct {
	Name       string  `json:"name"`
	Lat        float64 `json:"lat"`
	Lon        float64 `json:"lon"`
	Code3m     string  `json:"code_3m"`
	Code10m    string  `json:"code_10m"`
	Code100m   string  `json:"code_100m"`
	GridCode   string  `json:"grid_code"`
	DecodedLat float64 `json:"decoded_lat"`
	DecodedLon float64 `json:"decoded_lon"`
}

type vectorDoc struct {
	Vectors []testVector `json:"vectors"`
}

func loadFullEngine(t *testing.T) *Engine {
	t.Helper()
	e := NewEngine()
	packPath := filepath.Join("..", "js", "indoorstep-cities.js")
	if _, err := e.LoadCityPackFile(packPath); err != nil {
		t.Fatalf("LoadCityPackFile failed: %v", err)
	}
	return e
}

func TestOfficialVectorsBitForBit(t *testing.T) {
	e := loadFullEngine(t)
	if e.CityCount() < 23000 {
		t.Fatalf("expected >= 23,000 cities, got %d", e.CityCount())
	}
	raw, err := os.ReadFile(filepath.Join("..", "..", "spec", "test-vectors.json"))
	if err != nil {
		t.Fatalf("read test-vectors.json: %v", err)
	}
	var doc vectorDoc
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("parse test-vectors.json: %v", err)
	}
	for _, v := range doc.Vectors {
		forceGrid := v.Code3m[0] == '0' || v.Code3m[0] == '1'
		res, err := e.Encode(v.Lat, v.Lon, EncodeOptions{ForceGrid: forceGrid})
		if err != nil {
			t.Fatalf("%s: encode error: %v", v.Name, err)
		}
		if res.Code != v.Code3m {
			t.Errorf("%s: 3m mismatch go=%s vs spec=%s", v.Name, res.Code, v.Code3m)
		}
		if res.Building10m != v.Code10m {
			t.Errorf("%s: 10m mismatch go=%s vs spec=%s", v.Name, res.Building10m, v.Code10m)
		}
		if res.Privacy100m != v.Code100m {
			t.Errorf("%s: 100m mismatch go=%s vs spec=%s", v.Name, res.Privacy100m, v.Code100m)
		}
		if res.GridCode != v.GridCode {
			t.Errorf("%s: grid mismatch go=%s vs spec=%s", v.Name, res.GridCode, v.GridCode)
		}
		if math.Abs(res.Lat-v.DecodedLat) > 1e-6 || math.Abs(res.Lon-v.DecodedLon) > 1e-6 {
			t.Errorf("%s: coords mismatch (%f,%f) vs (%f,%f)", v.Name, res.Lat, res.Lon, v.DecodedLat, v.DecodedLon)
		}
		re, _ := e.Encode(res.Lat, res.Lon, EncodeOptions{ForceGrid: forceGrid})
		if re.Code != res.Code {
			t.Errorf("%s: idempotency mismatch %s -> %s", v.Name, res.Code, re.Code)
		}
	}
}

func TestZeroLayer1BorderFlips(t *testing.T) {
	e := loadFullEngine(t)
	var seed uint32 = 42
	randF := func() float64 {
		seed = seed*1664525 + 1013904223
		return float64(seed) / 4294967296.0
	}
	flips := 0
	for i := 0; i < 1000; i++ {
		m := e.Metros[i%100]
		side := i % 4
		jitter := (randF() - 0.5) * 20.0
		along := (randF() - 0.5) * 19960.0
		var dN, dE float64
		switch side {
		case 0:
			dN, dE = 9980+jitter, along
		case 1:
			dN, dE = -9980+jitter, along
		case 2:
			dN, dE = along, 9980+jitter
		default:
			dN, dE = along, -9980+jitter
		}
		la := m.Lat + dN/MPerDegLat(m.Lat)
		lo := WrapDeltaLon(m.Lon + dE/MPerDegLon(la))
		e1, _ := e.Encode(la, lo, EncodeOptions{})
		d1, _ := e.Decode(e1.Code, "")
		e2, _ := e.Encode(d1.Lat, d1.Lon, EncodeOptions{})
		if e2.Code != e1.Code {
			flips++
		}
	}
	if flips != 0 {
		t.Fatalf("expected 0 border flips, got %d", flips)
	}
}

func TestV23FeaturesAndStandaloneTier0(t *testing.T) {
	solo := NewEngine()
	if solo.CityCount() != 173 {
		t.Fatalf("expected 173 embedded Tier-0 metros, got %d", solo.CityCount())
	}
	e := loadFullEngine(t)
	eiffel, _ := e.Encode(48.85837, 2.29448, EncodeOptions{})

	// Own share URLs (indoorstep.org & indoorstep.org shortener, incl. uppercase QR alphanumeric, /v1/ alias & forgiving F3->U3)
	dURL, err := e.Decode("https://indoorstep.org/"+eiffel.Code+"-F3", "")
	if err != nil || dURL.Floor != "U3" {
		t.Fatalf("own URL decode failed: %v got=%+v", err, dURL)
	}
	for _, shortURL := range []string{
		"https://indoorstep.org/" + eiffel.Code + "-F3",
		"https://indoorstep.org/" + eiffel.Code + "-U3",
		"indoorstep.org/" + eiffel.Code + "-U3",
		"https://indoorstep.org/v1/" + eiffel.Code + "-U3",
	} {
		ds, err := e.Decode(shortURL, "")
		if err != nil || ds.Code != eiffel.Code+"-U3" || ds.Floor != "U3" {
			t.Fatalf("short URL decode failed for %s: err=%v got=%+v", shortURL, err, ds)
		}
	}
	if e.Validate("https://indoorstep.org/"+eiffel.Code+"/U3", "").Valid {
		t.Fatalf("legacy slash floor /U3 must fail Validate")
	}
	if v2 := e.Validate("https://indoorstep.org/v2/"+eiffel.Code, ""); v2.Valid || v2.UnsupportedVersion != 2 {
		t.Fatalf("expected /v2/ graceful unsupportedVersion=2, got: %+v", v2)
	}

	// Clean v1 3D (-U3*K, -D2.5:C42*K, outdoor :GATE2 without fake U0) + floor-typo auto-recovery
	fl, _ := e.Encode(51.54321, -0.00612, EncodeOptions{Floor: "U3", CheckedFloor: true})
	if v := e.Validate(fl.Code, ""); !v.Valid || !v.FloorChecked {
		t.Fatalf("checked 3D floor should validate: %+v", v)
	}
	if v := e.Validate(strings.Replace(fl.Code, "-U3", "-U8", 1), ""); v.Valid || len(v.Corrections) == 0 || v.Corrections[0].Code != fl.Code || v.Corrections[0].Kind != "floor-typo" {
		t.Fatalf("tampered 3D floor -U8 should fail & auto-recover %s at #1: %+v", fl.Code, v)
	}
	sp3, err := e.Encode(51.54321, -0.00612, EncodeOptions{Floor: "D2.5", Spot: "C42", CheckedFloor: true})
	if err != nil || sp3.Floor != "D2.5" || sp3.Spot != "C42" || !strings.Contains(sp3.URLCode, "-D2.5:C42::") || sp3.Code != sp3.URLCode {
		t.Fatalf("3D :SPOT checked encode failed: err=%v got=%+v", err, sp3)
	}
	if v := e.Validate(sp3.URLCode, ""); !v.Valid || !v.FloorChecked {
		t.Fatalf("checked -D2.5:C42:: should validate: %+v", v)
	}
	if v := e.Validate(strings.Replace(sp3.URLCode, "::", "*", 1), ""); v.Valid {
		t.Fatalf("legacy * checked delimiter must fail Validate: %+v", v)
	}
	vSp3Bad := e.Validate(strings.Replace(sp3.URLCode, "-D2.5:", "-D7.5:", 1), "")
	foundSp3Fix := false
	for _, c := range vSp3Bad.Corrections {
		if c.Code == sp3.Code && c.Kind == "floor-typo" {
			foundSp3Fix = true
			break
		}
	}
	if vSp3Bad.Valid || !foundSp3Fix {
		t.Fatalf("tampered -D7.5:C42 should auto-recover %s: %+v", sp3.Code, vSp3Bad)
	}
	gateOnly, err := e.Encode(51.54321, -0.00612, EncodeOptions{Spot: "GATE2"})
	if err != nil || gateOnly.Floor != "" || gateOnly.Spot != "GATE2" || !strings.HasSuffix(gateOnly.Code, ":GATE2") {
		t.Fatalf("2D outdoor :GATE2 encode failed: err=%v got=%+v", err, gateOnly)
	}
	// Confusable 0/O & 1/I/l lookalike auto-healing (anchors + floors)
	for _, look := range []string{"GBL0N-N398-E843-30", "GB1ON-N398-E843-30", "GB10N-N398-E843-3O"} {
		dl, err := e.Decode(look, "")
		if err != nil || dl.Code != "GBLON-N398-E843-30" {
			t.Fatalf("confusable decode failed for %s: err=%v got=%+v", look, err, dl)
		}
	}
	if df, err := e.Decode(eiffel.Code+"-UO", ""); err != nil || df.Floor != "U0" {
		t.Fatalf("floor -UO lookalike healing failed: err=%v got=%+v", err, df)
	}
	if df, err := e.Decode(eiffel.Code+"-Ul", ""); err != nil || df.Floor != "U1" {
		t.Fatalf("floor -Ul lookalike healing failed: err=%v got=%+v", err, df)
	}
	// NATO phonetic, anti-phishing notes, Navigate3D, BuildRouteURL & ParseRoute (X1/X2/X3, from x1 to x2 to x3, ?via=)
	if !strings.Contains(ToNato(eiffel.Code, false), "Foxtrot Romeo Papa Alfa Romeo") {
		t.Fatalf("ToNato mismatch: %s", ToNato(eiffel.Code, false))
	}
	if !ValidateNote("Flat 4 Rear Gate").OK || ValidateNote("Pay evil.com").OK || ValidateNote("Call 555-123-4567").OK {
		t.Fatalf("ValidateNote anti-phishing guard failed")
	}
	cFrom, _ := e.Encode(51.54321, -0.00612, EncodeOptions{Floor: "U0"})
	cMid, _ := e.Encode(51.54335, -0.00595, EncodeOptions{Spot: "LIFTB"})
	cTo, _ := e.Encode(51.54350, -0.00580, EncodeOptions{Floor: "U2", Spot: "WARD2B"})
	nav, err := e.Navigate3D(cFrom.Code, cTo.Code, "metric", "")
	if err != nil || nav.VerticalAction != "up" || nav.VerticalDelta != 2 || nav.TargetSign != "WARD2B" {
		t.Fatalf("Navigate3D failed: err=%v got=%+v", err, nav)
	}
	rt, err := e.BuildRouteURL(cFrom.Code, cTo.Code, []string{cMid.Code}, "Ward 2B", "", true)
	if err != nil || !rt.OK || !strings.Contains(rt.RouteCode, " -> ") || strings.Contains(rt.ShareURL, "/VIA/") {
		t.Fatalf("BuildRouteURL journey failed: err=%v got=%+v", err, rt)
	}
	pr, err := e.ParseRoute(rt.ShareURL, "metric", "")
	if err != nil || !pr.OK || pr.Note != "Ward 2B" || pr.To.Spot != "WARD2B" || len(pr.Vias) != 1 || pr.Vias[0].Spot != "LIFTB" {
		t.Fatalf("ParseRoute X1/X2/X3 failed: err=%v got=%+v", err, pr)
	}
	if prEng, err := e.ParseRoute("from "+cFrom.Code+" to "+cMid.Code+" to "+cTo.Code, "metric", ""); err != nil || !prEng.OK || len(prEng.Vias) != 1 || prEng.To.Spot != "WARD2B" {
		t.Fatalf("ParseRoute 'from x1 to x2 to x3' failed: err=%v got=%+v", err, prEng)
	}
	pairRt, err := e.BuildRouteURL(cFrom.Code, cTo.Code, nil, "", "", true)
	if err != nil || pairRt.RouteKind != "chain" || pairRt.OriginMode != "gps" || strings.Contains(pairRt.ShareURL, "?via=") || !strings.Contains(pairRt.RouteCode, " -> ") || len(pairRt.Waypoints) != 1 {
		t.Fatalf("BuildRouteURL chronological pair failed: err=%v got=%+v", err, pairRt)
	}
	pairPr, err := e.ParseRoute(pairRt.ShareURL, "metric", "")
	if err != nil || !pairPr.OK || pairPr.RouteKind != "chain" || pairPr.OriginMode != "gps" || pairPr.From.Code != cFrom.Code || pairPr.To.Code != cTo.Code {
		t.Fatalf("ParseRoute unified chain failed: err=%v got=%+v", err, pairPr)
	}
	plaquePr, err := e.ParseRoute(pairRt.ShareURL+"?d=S", "metric", "")
	if err != nil || !plaquePr.OK || plaquePr.OriginMode != "step1" || plaquePr.Facing != "S" {
		t.Fatalf("ParseRoute ?d=S wall plaque originMode failed: err=%v got=%+v", err, plaquePr)
	}
	// Legacy /VIA/ & ?via= rejected cleanly; pure altitude typo recovery, checked 3D route round-trip & bare ?n= deep-link
	if e.Validate("GBOXF-N016-E026-7Q/U1/VIA/GARBAGE", "").Valid {
		t.Fatalf("legacy /VIA/ must fail Validate")
	}
	if _, err := e.BuildRouteURL("", cTo.Code, []string{cFrom.Code}, "", "", true); err == nil {
		t.Fatalf("legacy empty-from BuildRouteURL must fail")
	}
	altOK, _ := e.Encode(46.0207, 7.7491, EncodeOptions{Floor: "2580M", CheckedFloor: true})
	if altBad := e.Validate(strings.Replace(altOK.Code, "2580M", "2680M", 1), ""); altBad.Valid || len(altBad.Corrections) == 0 || altBad.Corrections[0].Code != altOK.Code {
		t.Fatalf("altitude -2680M typo should auto-recover %s at #1: %+v", altOK.Code, altBad)
	}
	chkA, _ := e.Encode(51.54321, -0.00612, EncodeOptions{Floor: "U0", Spot: "GATE1", CheckedFloor: true})
	chkB, _ := e.Encode(51.54350, -0.00580, EncodeOptions{Floor: "D2.5", Spot: "C42", CheckedFloor: true})
	chkRt, err := e.BuildRouteURL(chkA.URLCode, chkB.URLCode, nil, "Blue Lift", "", true)
	if err != nil || !strings.Contains(chkRt.ShareURL, "-U0:GATE1::") || !strings.Contains(chkRt.ShareURL, "-D2.5:C42::") || strings.Contains(chkRt.ShareURL, "*") {
		t.Fatalf("checked 3D route must use :: check delimiter: err=%v url=%s", err, chkRt.ShareURL)
	}
	if dqs, err := e.Decode("GBOXF-N016-E026-7Q-U1?n=Flat+4", ""); err != nil || dqs.Code != "GBOXF-N016-E026-7Q-U1" {
		t.Fatalf("bare ?n= deep-link decode failed: err=%v got=%+v", err, dqs)
	}

	// Offline multilingual SearchCities (native scripts + pack.n + state disambiguation)
	if hits := e.SearchCities("東京", 5); len(hits) == 0 || hits[0].ID != "JPTYO" {
		t.Fatalf("native Japanese search failed: %+v", hits)
	}
	if hits := e.SearchCities("Москва", 5); len(hits) == 0 || hits[0].ID != "RUMOS" {
		t.Fatalf("native Cyrillic search failed: %+v", hits)
	}
	if hits := e.SearchCities("Springfield", 10); len(hits) < 6 {
		t.Fatalf("state-disambiguated Springfield search failed: %+v", hits)
	}
	// DoS / Polar regression guards (v2.3.2)
	if _, err := e.Encode(0, math.Inf(1), EncodeOptions{}); err == nil {
		t.Fatalf("Encode(0, +Inf) must return error, not hang!")
	}
	if _, err := e.Encode(math.NaN(), 0, EncodeOptions{}); err == nil {
		t.Fatalf("Encode(NaN, 0) must return error!")
	}
	for _, polarLat := range []float64{90.0, -90.0, 89.999999, -89.999999} {
		ep, err := e.Encode(polarLat, 0, EncodeOptions{})
		if err != nil {
			t.Fatalf("polar encode failed: %v", err)
		}
		dp, _ := e.Decode(ep.Code, "")
		ep2, _ := e.Encode(dp.Lat, dp.Lon, EncodeOptions{})
		if ep2.Code != ep.Code {
			t.Fatalf("polar idempotency flip at %f: %s -> %s", polarLat, ep.Code, ep2.Code)
		}
	}
	// v2.4.0 Strategy #1 (pop>=5k iconic hub CHZER) + Strategy #2 (171k offline search pack & NearestPlace)
	zer, err := e.Encode(46.0207, 7.7491, EncodeOptions{})
	if err != nil || !strings.HasPrefix(zer.Code, "CHZER-") {
		t.Fatalf("expected Zermatt CHZER prefix, got %+v err=%v", zer, err)
	}
	spPath := filepath.Join("..", "js", "indoorstep-search-pack.js")
	if nSP, err := e.LoadSearchPackFile(spPath); err != nil || nSP < 150000 {
		t.Fatalf("LoadSearchPackFile failed: n=%d err=%v", nSP, err)
	}
	if np, ok := e.NearestPlace(46.025, 7.752, 50); !ok || !strings.Contains(np.Summary, "Zermatt") || np.DistanceM >= 700 {
		t.Fatalf("NearestPlace Zermatt exact village (<700m) failed: ok=%v %+v", ok, np)
	}
	zerCount := 0
	for _, h := range e.SearchCities("Zermatt", 10) {
		if h.ID == "CHZER" {
			zerCount++
		}
	}
	if zerCount != 1 {
		t.Fatalf("expected 1 deduplicated CHZER Zermatt search hit, got %d", zerCount)
	}
	if npFiji, ok := e.NearestPlace(-16.78, -179.99, 100); !ok || npFiji.Name != "Savusavu" || npFiji.DistanceM >= 75000 {
		t.Fatalf("Antimeridian NearestPlace near Fiji failed: ok=%v %+v", ok, npFiji)
	}
	// v2.4.2 Round 8 Red-Team Guards
	if _, err := e.Encode(90.0001, 0, EncodeOptions{}); err == nil {
		t.Fatalf("Encode(90.0001, 0) must return error")
	}
	if _, err := e.Encode(48.85837, 2.29448, EncodeOptions{Floor: "evil<script>"}); err == nil {
		t.Fatalf("Encode with invalid floor must return error")
	}
	if npWrap, ok := e.NearestPlace(-16.78, 180.05, 100); !ok || npWrap.Name != "Savusavu" {
		t.Fatalf("NearestPlace(lon=180.05) wrap failed: ok=%v %+v", ok, npWrap)
	}
	if h := e.SearchCities("Soho", 5); len(h) == 0 || h[0].ID != "GBLON" {
		t.Fatalf("Soho must rank London #1: %+v", h)
	}
	if h := e.SearchCities("Manhattan", 5); len(h) == 0 || h[0].ID != "USNYC" {
		t.Fatalf("Manhattan must rank NYC #1: %+v", h)
	}
	if h := e.SearchCities("Indiranagar", 5); len(h) == 0 || h[0].ID != "INBLR" {
		t.Fatalf("Indiranagar must resolve inside INBLR: %+v", h)
	}
	if np, ok := e.NearestPlace(51.54321, -0.00612, 50); !ok || !strings.Contains(np.Summary, "Stratford") {
		t.Fatalf("NearestPlace Stratford failed: ok=%v %+v", ok, np)
	}

	// Canonicalize overlapping Layer-2 own-tile alias
	blm, _ := e.Encode(12.9756, 77.5993, EncodeOptions{AnchorID: "INBLM"})
	can, err := e.Canonicalize(blm.Code, "")
	if err != nil || can.IsCanonical || !strings.HasPrefix(can.CanonicalCode, "INBLR-") {
		t.Fatalf("canonicalize failed: %+v err=%v", can, err)
	}

	// Offline GF(32) Typo Recovery (digit, anchor, len-16 extra, len-14 missing, 10-ch local!)
	if s := e.SuggestCorrections("FRPAR-N065-W398-82", 48.85, 2.30, 5, ""); len(s) == 0 || s[0].Code != eiffel.Code {
		t.Fatalf("digit typo recovery failed: %+v", s)
	}
	if s := e.SuggestCorrections("FRPAZ-N055-W398-82", math.NaN(), math.NaN(), 5, ""); len(s) == 0 || s[0].Code != eiffel.Code {
		t.Fatalf("anchor typo recovery failed: %+v", s)
	}
	if s := e.SuggestCorrections("FRPAR-N0055-W398-82", math.NaN(), math.NaN(), 5, ""); len(s) == 0 || s[0].Code != eiffel.Code {
		t.Fatalf("len-16 extra char recovery failed: %+v", s)
	}
	if s := e.SuggestCorrections("FRPA-N055-W398-82", math.NaN(), math.NaN(), 5, ""); len(s) == 0 || s[0].Code != eiffel.Code {
		t.Fatalf("len-14 missing char recovery failed: %+v", s)
	}
	if s := e.SuggestCorrections("N065-W398-82", 48.85, 2.30, 5, "FRPAR"); len(s) == 0 || s[0].Code != eiffel.Code {
		t.Fatalf("10-char local recovery failed: %+v", s)
	}
}

func TestCornerCaseHardening(t *testing.T) {
	e := loadFullEngine(t)

	// 1. All-same-anchor compression + collision-safe multi-anchor decode
	lon1, _ := e.Encode(51.5421, -0.0079, EncodeOptions{})
	lon2, _ := e.Encode(51.5432, -0.0061, EncodeOptions{})
	lhr1, _ := e.Encode(51.47002, -0.45429, EncodeOptions{})
	lhr2, _ := e.Encode(51.47120, -0.45310, EncodeOptions{})
	cross3, err := e.BuildRouteURL(lon1.Code, lhr2.Code, []string{lhr1.Code}, "", "", true)
	if err != nil || cross3.AllSameAnchor || cross3.RoutePath != lon1.Code+"/"+lhr1.Code+"/"+lhr2.Code {
		t.Fatalf("cross-city route must emit full 15-char on every stop: err=%v got=%+v", err, cross3)
	}
	lon2Local := lon2.Code[6:]
	if _, err := e.ParseRoute(lon1.Code+"/"+lhr1.Code+"/"+lon2Local, "metric", ""); err == nil {
		t.Fatalf("bare local matching earlier anchor after switch must reject!")
	}
	var colAnc *Anchor
	for i := range e.Metros {
		m := e.Metros[i]
		if m.ID != "GBLON" && e.validateInternal(lon2Local, m.ID, true).Valid {
			colAnc = &m
			break
		}
	}
	if colAnc == nil {
		t.Fatalf("expected a metro colliding with GBLON GF(32) prefix")
	}
	col1, _ := e.Encode(colAnc.Lat, colAnc.Lon, EncodeOptions{})
	if _, err := e.ParseRoute(lon1.Code+"/"+col1.Code+"/"+lon2Local, "metric", ""); err == nil || !strings.Contains(err.Error(), "ambiguous") {
		t.Fatalf("colliding multi-anchor local must reject as ambiguous, got err=%v", err)
	}

	// 2. Checked-3D :: delimiter
	spotChk, _ := e.Encode(51.54321, -0.00612, EncodeOptions{Spot: "GATE2", CheckedFloor: true})
	if !strings.Contains(spotChk.Code, ":GATE2::") || !e.Validate(spotChk.Code, "").FloorChecked {
		t.Fatalf("spot-only checked-3D :: failed: %+v", spotChk)
	}
	if got := BuildShareURL(spotChk.Code, false, "", ""); got != "https://indoorstep.org/"+spotChk.Code {
		t.Fatalf("BuildShareURL :: check failed: %s", got)
	}

	// 3. Swapped 8D<->D8 core-prefix guard
	testedD := 0
	for i := 0; i < 2000 && testedD < 5; i++ {
		p, _ := e.Encode(51.50+float64(i)*0.00021, -0.10+float64(i%13)*0.00019, EncodeOptions{})
		if strings.HasSuffix(p.Code, "D") {
			swapped := p.Code[:len(p.Code)-2] + "D" + p.Code[len(p.Code)-2:len(p.Code)-1]
			vSw := e.Validate(swapped, "")
			found := false
			for _, c := range vSw.Corrections {
				if c.Code == p.Code {
					found = true
					break
				}
			}
			if vSw.Valid || !found {
				t.Fatalf("swapped %s must recover %s, got %+v", swapped, p.Code, vSw)
			}
			testedD++
		}
	}
	if testedD < 5 {
		t.Fatalf("expected >=5 D-ending pins tested")
	}

	// 4 & 5. Chronological 3-stop route & 100m privacy route
	f1, _ := e.Encode(51.5421, -0.0079, EncodeOptions{Floor: "U0", Spot: "JUNC"})
	f2, _ := e.Encode(51.5426, -0.0071, EncodeOptions{Floor: "U0", Spot: "LIFT"})
	f3, _ := e.Encode(51.5432, -0.0061, EncodeOptions{Floor: "U4", Spot: "WARD4"})
	prEng3, err := e.ParseRoute("from "+f1.Code+" to "+f2.Code+" to "+f3.Code, "metric", "")
	if err != nil || prEng3.From.Code != f1.Code || prEng3.Via == nil || prEng3.Via.Code != f2.Code || prEng3.To.Code != f3.Code {
		t.Fatalf("English 'from X1 to X2 to X3' failed: err=%v got=%+v", err, prEng3)
	}
	pr100, err := e.ParseRoute(lon1.Privacy100m+" -> "+lon2.Privacy100m, "metric", "")
	if err != nil || pr100.From.Precision != "100m" || pr100.To.Precision != "100m" {
		t.Fatalf("100m privacy route failed: err=%v got=%+v", err, pr100)
	}

	// 6. Honest Navigate3D for 2D pins
	nav2d, err := e.Navigate3D(lon1.Code, lon2.Code, "metric", "")
	if err != nil || nav2d.VerticalUnit != "2d" || nav2d.VerticalHeadline != "2D (GROUND / OUTDOOR)" {
		t.Fatalf("2D Navigate3D failed: err=%v got=%+v", err, nav2d)
	}
	navMix, err := e.Navigate3D(lon1.Code, f3.Code, "metric", "")
	if err != nil || !strings.Contains(navMix.VerticalDetail, "2D (Street / Unspecified)") {
		t.Fatalf("2D->U4 Navigate3D detail failed: err=%v got=%+v", err, navMix)
	}

	// 7. MaxRouteStops = 50, self-hosted URLs, ToNato on routes
	vias50 := make([]string, 49)
	all51 := make([]string, 51)
	for i := 0; i < 51; i++ {
		p, _ := e.Encode(51.540+float64(i)*0.0001, -0.008, EncodeOptions{})
		all51[i] = p.Code
		if i > 0 && i < 50 {
			vias50[i-1] = p.Code
		}
	}
	if _, err := e.BuildRouteURL(all51[0], all51[50], vias50, "", "", true); err == nil {
		t.Fatalf("51-stop BuildRouteURL must fail")
	}
	if _, err := e.ParseRoute(strings.Join(all51, "/"), "metric", ""); err == nil {
		t.Fatalf("51-stop ParseRoute must fail")
	}
	if d, err := e.Decode("https://pin.myhospital.org/v1/"+f3.Code, ""); err != nil || d.Code != f3.Code {
		t.Fatalf("self-hosted /v1/ URL failed: err=%v got=%+v", err, d)
	}
	if d, err := e.Decode("https://pin.myhospital.org/"+f3.Code, ""); err != nil || d.Code != f3.Code {
		t.Fatalf("self-hosted unprefixed URL failed: err=%v got=%+v", err, d)
	}
	if v, _, ok := DetectFormatVersion("https://pin.myhospital.org/v2/" + f3.Code); !ok || v != 2 {
		t.Fatalf("self-hosted /v2/ detection failed")
	}
	if _, _, ok := DetectFormatVersion("https://example.com/v2/users"); ok {
		t.Fatalf("non-IndoorStep /v2/users must NOT trigger format version detection")
	}
	if !strings.Contains(ToNato(f1.Code+" -> "+f3.Code, false), "To") {
		t.Fatalf("ToNato on routes failed")
	}

	// 8. Unified chronological chain (legacy VIA forms cleanly rejected)
	if uni, err := e.ParseRoute("https://indoorstep.org/GBOXF-N026-E021-13:PARKING/GBOXF-N020-E024-54:ENTRANCE/GBOXF-N016-E026-7Q-U1:FLAT2", "metric", ""); err != nil || uni.RouteKind != "chain" || len(uni.Stops) != 3 || uni.To.Code != "GBOXF-N016-E026-7Q-U1:FLAT2" {
		t.Fatalf("multi-stop chain parse failed: err=%v got=%+v", err, uni)
	}
	for _, legacyIn := range []string{
		"via GBOXF-N026-E021-13:PARK to N016-E026-7Q",
		"https://indoorstep.org/via/GBOXF-N026-E021-13:PARK/N016-E026-7Q",
		"GBOXF-N016-E026-7Q?via=N026-E021-13:PARK",
	} {
		if _, err := e.ParseRoute(legacyIn, "metric", ""); err == nil {
			t.Fatalf("legacy VIA route must fail ParseRoute: %s", legacyIn)
		}
	}

	// 9. Real-world UX fixes (multiline/flattened paste, swapped :SIGN-FLOOR,
	//    :SPOT space healing & clear >12 error + fixes, Checked-3D :SPOT typo solver,
	//    duplicate stop collapsing, dropped-colon hint, honest U4->2D vs U0->2D Navigate3D)
	if ml, err := e.ParseRoute("Step 1: GBOXF-N026-E021-13:PARKING\nStep 2: GBOXF-N020-E024-54:ENTRANCE\nFinal: GBOXF-N016-E026-7Q-U1:FLAT2\nNote: Ring bell 4", "metric", ""); err != nil || len(ml.Stops) != 3 || ml.Note != "Ring bell 4" {
		t.Fatalf("multiline Step 1/2/Final parse failed: err=%v got=%+v", err, ml)
	}
	if mlFlat, err := e.ParseRoute("Step 1: GBOXF-N026-E021-13:PARKING Step 2: GBOXF-N020-E024-54:ENTRANCE Final: GBOXF-N016-E026-7Q-U1:FLAT2 Note: Ring bell 4", "metric", ""); err != nil || len(mlFlat.Stops) != 3 || mlFlat.Note != "Ring bell 4" {
		t.Fatalf("single-line flattened Step 1/Final parse failed: err=%v got=%+v", err, mlFlat)
	}
	if swV := e.Validate("GBOXF-N016-E026-7Q:FLAT402-U4", ""); !swV.Valid || !swV.SwappedFloorSpot {
		t.Fatalf("swapped :FLAT402-U4 validate failed: %+v", swV)
	}
	if swD, err := e.Decode("GBOXF-N016-E026-7Q:FLAT402-U4", ""); err != nil || swD.Code != "GBOXF-N016-E026-7Q-U4:FLAT402" {
		t.Fatalf("swapped :FLAT402-U4 decode failed: err=%v got=%+v", err, swD)
	}
	if hs := e.Validate("GBOXF-N016-E026-7Q:FLAT 402", ""); !hs.Valid || !hs.HealedSpot {
		t.Fatalf(":FLAT 402 space healing failed: %+v", hs)
	}
	if hd, err := e.Decode("GBOXF-N016-E026-7Q:GATE_2", ""); err != nil || hd.Code != "GBOXF-N016-E026-7Q:GATE-2" {
		t.Fatalf(":GATE_2 underscore healing failed: err=%v got=%+v", err, hd)
	}
	if lsp := e.Validate("GBOXF-N016-E026-7Q:VISITORPARKING", ""); lsp.Valid || !lsp.InvalidSpot || !strings.Contains(lsp.Reason, "12 chars") || len(lsp.Corrections) < 2 {
		t.Fatalf(">12 char :SPOT actionable error + fixes failed: %+v", lsp)
	}
	c3d, _ := e.Encode(51.5421, -0.0079, EncodeOptions{Floor: "D2.5", Spot: "C42", CheckedFloor: true})
	if c3dBad := e.Validate(strings.Replace(c3d.Code, ":C42::", ":C43::", 1), ""); c3dBad.Valid || len(c3dBad.Corrections) == 0 || c3dBad.Corrections[0].Code != c3d.Code || c3dBad.Corrections[0].Kind != "spot-typo" {
		t.Fatalf("Checked-3D :SPOT typo recovery must rank %s #1: %+v", c3d.Code, c3dBad)
	}
	if dup, err := e.ParseRoute("GBOXF-N026-E021-13:PARK -> N016-E026-7Q -> N016-E026-7Q", "metric", ""); err != nil || len(dup.Stops) != 2 {
		t.Fatalf("consecutive duplicate stop collapse failed: err=%v got=%+v", err, dup)
	}
	if _, err := e.ParseRoute("GBOXF-N026-E021-13:PARK -> GBOXF-N026-E021-13:PARK", "metric", ""); err == nil || !strings.Contains(err.Error(), "identical") {
		t.Fatalf("identical self-route must be rejected, got err=%v", err)
	}
	u4Chk, _ := e.Encode(51.5421, -0.0079, EncodeOptions{Floor: "U4", CheckedFloor: true})
	if dropV := e.Validate(strings.Replace(u4Chk.Code, "::", ":", 1), ""); !dropV.Valid || !dropV.PossibleDroppedCheckColon || dropV.CheckedHint != u4Chk.Code {
		t.Fatalf("dropped-colon hint failed: %+v", dropV)
	}
	if navU4, err := e.Navigate3D("GBOXF-N026-E021-13-U4", "GBOXF-N016-E026-7Q", "metric", ""); err != nil || navU4.VerticalAction != "info" || navU4.VerticalUnit != "2d" || navU4.VerticalHeadline != "TARGET FLOOR UNSPECIFIED (2D)" {
		t.Fatalf("U4->2D Navigate3D failed: err=%v got=%+v", err, navU4)
	}
	if navU0, err := e.Navigate3D("GBOXF-N026-E021-13-U0", "GBOXF-N016-E026-7Q", "metric", ""); err != nil || navU0.VerticalAction != "same" || navU0.VerticalHeadline != "GROUND / 2D LEVEL" {
		t.Fatalf("U0->2D Navigate3D failed: err=%v got=%+v", err, navU0)
	}
}

func TestHubOriginGuardAndBreadcrumbs(t *testing.T) {
	e := loadFullEngine(t)
	here, _ := e.Encode(51.54210, -0.00790, EncodeOptions{Floor: "U0", Spot: "LOBBY"})
	t1, _ := e.Encode(51.54305, -0.00630, EncodeOptions{Floor: "U4", Spot: "WARD4B"})
	t2, _ := e.Encode(51.54175, -0.00725, EncodeOptions{Floor: "U1", Spot: "CAFE"})
	t3, _ := e.Encode(51.54150, -0.00825, EncodeOptions{Floor: "U0", Spot: "EXIT-S"})

	built, err := e.BuildHubURL(here.Code, []string{t1.Code, t2.Code, t3.Code}, "N", "Main Lobby Hub", false)
	if err != nil || !built.OK || !built.AllSameAnchor || built.Count != 3 || !IsHubInput(built.ShareURL) {
		t.Fatalf("BuildHubURL failed: err=%v got=%+v", err, built)
	}
	if strings.Contains(strings.SplitN(built.ShareURL, "?hub=", 2)[1], "GBLON-") {
		t.Fatalf("same-anchor Hub targets should compress to 10-ch local mode: %s", built.ShareURL)
	}
	parsed, err := e.ParseHub(built.ShareURL, "metric", "")
	if err != nil || !parsed.OK || parsed.Count != 3 || parsed.Here.Code != here.Code || parsed.Targets[0].Code != t1.Code || parsed.Targets[0].Nav.VerticalAction != "up" || parsed.Facing != "N" || parsed.Note != "Main Lobby Hub" {
		t.Fatalf("ParseHub failed: err=%v got=%+v", err, parsed)
	}

	// Loop-collapsing breadcrumb trail: A -> B -> C -> B -> D => D -> B -> A
	rev, err := e.ReverseBreadcrumbRoute([]string{here.Code, t2.Code, t3.Code, t2.Code, t1.Code}, "Return", false, "metric")
	if err != nil || len(rev.Stops) != 3 || rev.Stops[0].Code != t1.Code || rev.Stops[1].Code != t2.Code || rev.Stops[2].Code != here.Code {
		t.Fatalf("loop-collapsing ReverseBreadcrumbRoute failed: err=%v stops=%d", err, len(rev.Stops))
	}
	revKeep, err := e.ReverseBreadcrumbRoute([]string{here.Code, t2.Code, t3.Code, t2.Code, t1.Code}, "Return", true, "metric")
	if err != nil || len(revKeep.Stops) != 5 {
		t.Fatalf("keepLoops=true ReverseBreadcrumbRoute failed: err=%v stops=%d", err, len(revKeep.Stops))
	}

	// Fixed wall signpost vs movable parcel origin guard
	parkPin, _ := e.Encode(51.5421, -0.0079, EncodeOptions{Spot: "PARK"})
	parkRt, _ := e.ParseRoute(parkPin.Code+" -> "+t1.Code, "metric", "")
	wallBuilt, _ := e.BuildRouteURL(here.Code, t1.Code, nil, "", "E", true)
	wallRt, _ := e.ParseRoute(wallBuilt.ShareURL, "metric", "")
	indoorRt, _ := e.ParseRoute(here.Code+" -> "+t1.Code, "metric", "")

	cWall := ClassifyRouteOrigin(wallRt, true, 48.85, 2.29, true, 150)
	if cWall.Reason != "wall-facing" || !cWall.StampStep1Visited {
		t.Fatalf("wall-facing guard failed: %+v", cWall)
	}
	cRemote := ClassifyRouteOrigin(parkRt, true, 48.85, 2.29, true, 150)
	if cRemote.Reason != "remote-gps" || cRemote.StampStep1Visited || !cRemote.IsMovableParcel {
		t.Fatalf("remote-gps guard failed: %+v", cRemote)
	}
	cVeh := ClassifyRouteOrigin(parkRt, false, 0, 0, true, 150)
	if cVeh.Reason != "vehicle-stop" || !cVeh.IsMovableParcel {
		t.Fatalf("vehicle-stop guard failed: %+v", cVeh)
	}
	cInd := ClassifyRouteOrigin(indoorRt, false, 0, 0, true, 150)
	if cInd.Reason != "indoor-signpost" || !cInd.StampStep1Visited {
		t.Fatalf("indoor-signpost guard failed: %+v", cInd)
	}
	movBuilt, err := e.BuildMovableRouteURL(here.Code, t1.Code, nil, "Box 99", true)
	if err != nil || !movBuilt.Movable || !strings.Contains(movBuilt.ShareURL, "m=1") {
		t.Fatalf("BuildMovableRouteURL failed: err=%v got=%+v", err, movBuilt)
	}
	movParsed, err := e.ParseRoute(movBuilt.ShareURL, "metric", "")
	if err != nil || !movParsed.Movable {
		t.Fatalf("ParseRoute ?m=1 failed: err=%v got=%+v", err, movParsed)
	}
	if cMov := ClassifyRouteOrigin(movParsed, false, 0, 0, true, 150); cMov.Reason != "movable-flag" || cMov.StampStep1Visited {
		t.Fatalf("movable-flag guard failed: %+v", cMov)
	}
	if cFwd := ClassifyRouteOrigin(wallRt, true, 48.85, 2.29, false, 150); cFwd.Reason != "remote-forwarded-plaque" || cFwd.StampStep1Visited {
		t.Fatalf("remote-forwarded-plaque guard failed: %+v", cFwd)
	}
	// Direction-free Fixed Wall Plaque (?p=1) — zero compass facing required
	if !ExtractFixedPlaqueFromURL("https://indoorstep.org/"+here.Code+"?p=1") || !ExtractFixedPlaqueFromURL("https://indoorstep.org/"+here.Code+"?P=1") || ExtractFixedPlaqueFromURL("https://indoorstep.org/"+here.Code+"?m=1") {
		t.Fatalf("ExtractFixedPlaqueFromURL failed")
	}
	hubNoDir, err := e.BuildHubURL(here.Code, []string{t1.Code, t2.Code}, "", "Zero-Dir Hub", false)
	if err != nil || !hubNoDir.OK || !strings.Contains(hubNoDir.ShareURL, "p=1") || strings.Contains(hubNoDir.ShareURL, "d=") {
		t.Fatalf("direction-free BuildHubURL should auto-stamp p=1: err=%v got=%+v", err, hubNoDir)
	}
	plqBuilt, err := e.BuildPlaqueRouteURL(here.Code, t1.Code, nil, "", true)
	if err != nil || !plqBuilt.Plaque || plqBuilt.OriginMode != "step1" || !strings.Contains(plqBuilt.ShareURL, "p=1") || strings.Contains(plqBuilt.ShareURL, "d=") {
		t.Fatalf("BuildPlaqueRouteURL failed: err=%v got=%+v", err, plqBuilt)
	}
	plqParsed, err := e.ParseRoute(plqBuilt.ShareURL, "metric", "")
	if err != nil || !plqParsed.Plaque || plqParsed.OriginMode != "step1" {
		t.Fatalf("ParseRoute ?p=1 failed: err=%v got=%+v", err, plqParsed)
	}
	if cPlq := ClassifyRouteOrigin(plqParsed, true, 48.85, 2.29, true, 150); cPlq.Reason != "fixed-plaque" || !cPlq.StampStep1Visited {
		t.Fatalf("fixed-plaque guard failed: %+v", cPlq)
	}
	if cPlqFwd := ClassifyRouteOrigin(plqParsed, true, 48.85, 2.29, false, 150); cPlqFwd.Reason != "remote-forwarded-plaque" || cPlqFwd.StampStep1Visited {
		t.Fatalf("remote-forwarded-plaque (?p=1) guard failed: %+v", cPlqFwd)
	}
	opt, err := e.OptimizeMultiDropOrder(here.Code, []string{t1.Code, t3.Code, t2.Code}, "")
	if err != nil || !opt.OK || len(opt.OrderedCodes) != 3 || opt.OrderedCodes[0] != t3.Code {
		t.Fatalf("OptimizeMultiDropOrder failed: err=%v got=%+v", err, opt)
	}
	// Dynamic 3-Tier Optimal Area / Campus Router (Tier 1 Graph A* + Step-Free, Tier 2 Smart Connectors, Tier 3 Direct 3D)
	oxN, _ := e.Encode(51.75985, -1.25570, EncodeOptions{Floor: "U0", Spot: "GATE-N"})
	oxS, _ := e.Encode(51.75805, -1.25535, EncodeOptions{Floor: "U0", Spot: "GATE-S"})
	oxSN, _ := e.Encode(51.75935, -1.25565, EncodeOptions{Floor: "U0", Spot: "SCI-N"})
	oxSL, _ := e.Encode(51.75852, -1.25540, EncodeOptions{Floor: "U0", Spot: "SCI-LOB"})
	oxL0, _ := e.Encode(51.75890, -1.25535, EncodeOptions{Floor: "U0", Spot: "LIFT-C"})
	oxL2, _ := e.Encode(51.75890, -1.25535, EncodeOptions{Floor: "U2", Spot: "LIFT-C"})
	oxSt0, _ := e.Encode(51.75912, -1.25575, EncodeOptions{Floor: "U0", Spot: "STAIR-W"})
	oxSt2, _ := e.Encode(51.75912, -1.25575, EncodeOptions{Floor: "U2", Spot: "STAIR-W"})
	oxLH, _ := e.Encode(51.75916, -1.25558, EncodeOptions{Floor: "U2", Spot: "LH204"})
	oxGraph := VenueGraph{
		ID: "ox_sci", Name: "Oxford Science Campus",
		Nodes: []VenueGraphNode{
			{ID: "gn", Code: oxN.Code, Label: "North Gate", Kind: "gate"},
			{ID: "gs", Code: oxS.Code, Label: "South Gate", Kind: "gate"},
			{ID: "sn", Code: oxSN.Code, Label: "Science North Door", Kind: "entrance"},
			{ID: "sl", Code: oxSL.Code, Label: "Science Lobby", Kind: "entrance"},
			{ID: "l0", Code: oxL0.Code, Label: "Central Lift (U0)", Kind: "lift"},
			{ID: "l2", Code: oxL2.Code, Label: "Central Lift (U2)", Kind: "lift"},
			{ID: "s0", Code: oxSt0.Code, Label: "West Stairs (U0)", Kind: "stairs"},
			{ID: "s2", Code: oxSt2.Code, Label: "West Stairs (U2)", Kind: "stairs"},
			{ID: "r2", Code: oxLH.Code, Label: "Lecture Hall 204", Kind: "lecture"},
		},
		Edges: []VenueGraphEdge{
			{From: "gn", To: "sn", Type: "corridor"},
			{From: "gs", To: "sl", Type: "corridor"},
			{From: "sn", To: "s0", Type: "corridor"},
			{From: "sn", To: "l0", Type: "ramp"},
			{From: "sl", To: "l0", Type: "corridor"},
			{From: "s0", To: "s2", Type: "stairs"},
			{From: "l0", To: "l2", Type: "lift"},
			{From: "s2", To: "r2", Type: "corridor"},
			{From: "l2", To: "r2", Type: "corridor"},
		},
	}
	r1, err := e.ComputeOptimalAreaRoute(oxN.Code, oxLH.Code, nil, []VenueGraph{oxGraph}, false, false)
	if err != nil || !r1.OK || r1.Tier != 1 || !strings.Contains(strings.Join(r1.ViaConnectors, ","), "West Stairs") {
		t.Fatalf("Tier 1 North Gate normal route failed: err=%v got=%+v", err, r1)
	}
	r1SF, err := e.ComputeOptimalAreaRoute(oxN.Code, oxLH.Code, nil, []VenueGraph{oxGraph}, true, false)
	if err != nil || !r1SF.OK || r1SF.Tier != 1 || !strings.Contains(strings.Join(r1SF.ViaConnectors, ","), "Central Lift") || strings.Contains(strings.Join(r1SF.ViaConnectors, ","), "Stairs") {
		t.Fatalf("Tier 1 Step-Free lift route failed: err=%v got=%+v", err, r1SF)
	}
	r1S, err := e.ComputeOptimalAreaRoute(oxS.Code, oxLH.Code, nil, []VenueGraph{oxGraph}, false, false)
	if err != nil || !r1S.OK || r1S.Tier != 1 || !strings.Contains(strings.Join(r1S.ViaConnectors, ","), "Science Lobby") {
		t.Fatalf("Tier 1 South Gate route failed: err=%v got=%+v", err, r1S)
	}
	dirSpots := []DirectorySpot{
		{Code: oxL0.Code, Label: "Central Lift", Building: "Science Block", Category: "lift", Status: "official"},
		{Code: oxSt0.Code, Label: "West Stairs", Building: "Science Block", Category: "stairs", Status: "official"},
		{Code: oxLH.Code, Label: "Lecture Hall 204", Building: "Science Block", Category: "lecture", Status: "official"},
	}
	r2, err := e.ComputeOptimalAreaRoute(oxN.Code, oxLH.Code, dirSpots, nil, true, false)
	if err != nil || !r2.OK || r2.Tier != 2 || !strings.Contains(strings.Join(r2.ViaConnectors, ","), "Central Lift") {
		t.Fatalf("Tier 2 Smart Connector Step-Free route failed: err=%v got=%+v", err, r2)
	}
	r3, err := e.ComputeOptimalAreaRoute(here.Code, t1.Code, nil, nil, false, false)
	if err != nil || !r3.OK || r3.Tier != 3 || len(r3.Stops) != 2 {
		t.Fatalf("Tier 3 Direct 3D fallback failed: err=%v got=%+v", err, r3)
	}
	// Accessibility Classifier (?a=1, deny-list-first, 3-state certainty) & Two-Phase Mega-Campus Routing
	if !ExtractAccessibleFromURL("https://indoorstep.org/"+here.Code+"?p=1&a=1") || ExtractAccessibleFromURL("https://indoorstep.org/"+here.Code+"?p=1") {
		t.Fatalf("ExtractAccessibleFromURL failed")
	}
	if ClassifyAccessibility("lift", "STAFF-LIFT", "", "official", nil, false, false).State != "blocked" {
		t.Fatalf("STAFF-LIFT must classify as blocked")
	}
	if ClassifyAccessibility("ramp", "DOCK-RAMP", "", "official", nil, false, false).State != "blocked" {
		t.Fatalf("DOCK-RAMP must classify as blocked")
	}
	if ClassifyAccessibility("other", "Ascenseur Est", "", "official", nil, false, false).State != "inferred_step_free" {
		t.Fatalf("Ascenseur Est must classify as inferred_step_free")
	}
	pubTrue := true
	if ClassifyAccessibility("lift", "Central Lift", "", "official", &AccessibilityMeta{StepFree: "true", PublicAccess: &pubTrue, Status: "operational"}, false, false).State != "verified_step_free" {
		t.Fatalf("Central Lift must classify as verified_step_free")
	}
	oxParkW, _ := e.Encode(51.75910, -1.26880, EncodeOptions{Floor: "U0", Spot: "PARK-W"})
	tpGo, err := e.ComputeOptimalAreaRoute(oxParkW.Code, oxLH.Code, nil, []VenueGraph{oxGraph}, true, false)
	if err != nil || !tpGo.OK || tpGo.Tier != 1 || !tpGo.TwoPhase || tpGo.OutdoorMeters <= 800 {
		t.Fatalf("Two-Phase Mega-Campus Go route failed: err=%v got=%+v", err, tpGo)
	}
}
