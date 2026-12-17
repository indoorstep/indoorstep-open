import json
import os
import sys
import unittest

PKG_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPO_ROOT = os.path.abspath(os.path.join(PKG_ROOT, "..", ".."))
if PKG_ROOT not in sys.path:
    sys.path.insert(0, PKG_ROOT)

import indoorstep as cp


class IndoorStepConformanceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        pack_path = os.path.join(REPO_ROOT, "packages", "js", "indoorstep-cities.js")
        cls.engine = cp.IndoorStepEngine(load_default_pack=False)
        cls.engine.load_city_pack_file(pack_path)
        with open(os.path.join(REPO_ROOT, "spec", "test-vectors.json"), "r", encoding="utf-8") as f:
            cls.vectors = json.load(f)["vectors"]

    def test_official_vectors(self) -> None:
        for v in self.vectors:
            force_grid = v["code_3m"][0] in ("0", "1")
            e = self.engine.encode(v["lat"], v["lon"], force_grid=force_grid)
            self.assertEqual(e["code"], v["code_3m"], v["name"])
            self.assertEqual(e["building10m"], v["code_10m"], v["name"])
            self.assertEqual(e["privacy100m"], v["code_100m"], v["name"])
            self.assertEqual(e["gridCode"], v["grid_code"], v["name"])
            self.assertAlmostEqual(e["center"]["lat"], v["decoded_lat"], places=6)
            self.assertAlmostEqual(e["center"]["lon"], v["decoded_lon"], places=6)
            self.assertEqual(self.engine.encode(e["center"]["lat"], e["center"]["lon"], force_grid=force_grid)["code"], e["code"])

    def test_zero_border_flips(self) -> None:
        seed = 777
        flips = 0
        for i in range(1000):
            seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
            r1 = seed / 4294967296.0
            seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
            r2 = seed / 4294967296.0
            m = self.engine.metros[i % 100]
            side = i % 4
            jitter = (r1 - 0.5) * 20.0
            along = (r2 - 0.5) * 19960.0
            dn, de = [(9980 + jitter, along), (-9980 + jitter, along), (along, 9980 + jitter), (along, -9980 + jitter)][side]
            la = m["lat"] + dn / cp.m_per_deg_lat(m["lat"])
            lo = cp.wrap_delta_lon(m["lon"] + de / cp.m_per_deg_lon(la))
            e1 = self.engine.encode(la, lo)
            d1 = self.engine.decode(e1["code"])
            if self.engine.encode(d1["lat"], d1["lon"])["code"] != e1["code"]:
                flips += 1
        self.assertEqual(flips, 0)

    def test_v23_features(self) -> None:
        eiffel = self.engine.encode(48.85837, 2.29448)["code"]
        self.assertEqual(self.engine.decode(f"https://indoorstep.org/{eiffel}")["code"], eiffel)
        self.assertEqual(self.engine.decode(f"https://indoorstep.org/{eiffel}-F3")["floor"], "U3")
        self.assertEqual(self.engine.decode(f"https://indoorstep.org/{eiffel}-U3")["floor"], "U3")
        self.assertFalse(self.engine.validate(f"https://indoorstep.org/{eiffel}/U3")["valid"])
        self.assertEqual(self.engine.decode(f"https://indoorstep.org/{eiffel}")["code"], eiffel)
        self.assertEqual(self.engine.decode(f"indoorstep.org/{eiffel}")["code"], eiffel)
        fl = self.engine.encode(51.54321, -0.00612, floor="U3", checked_floor=True)["code"]
        self.assertTrue(self.engine.validate(fl)["valid"])
        bad_fl_v = self.engine.validate(fl.replace("-U3", "-U8"))
        self.assertFalse(bad_fl_v["valid"])
        self.assertEqual(bad_fl_v["corrections"][0]["code"], fl)
        self.assertEqual(bad_fl_v["corrections"][0]["kind"], "floor-typo")
        # Clean v1.0 syntax: -U4 floor, :SPOT label (no fake U0!), ::CHK, X1/X2/X3, from x1 to x2 to x3, /v1/ & /v2/
        sp3 = self.engine.encode(51.54321, -0.00612, floor="D2.5", spot="C42", checked_floor=True)
        self.assertEqual(sp3["floor"], "D2.5")
        self.assertEqual(sp3["spot"], "C42")
        self.assertIn("-D2.5:C42::", sp3["urlCode"])
        self.assertEqual(sp3["code"], sp3["urlCode"])
        self.assertTrue(self.engine.validate(sp3["urlCode"])["valid"])
        self.assertFalse(self.engine.validate(sp3["urlCode"].replace("::", "*"))["valid"])
        self.assertEqual(self.engine.decode(sp3["urlCode"])["spot"], "C42")
        bad_sp3 = self.engine.validate(sp3["urlCode"].replace("-D2.5:", "-D7.5:"))
        self.assertFalse(bad_sp3["valid"])
        self.assertTrue(any(c["code"] == sp3["code"] and c["kind"] == "floor-typo" for c in bad_sp3["corrections"]))
        gate_only = self.engine.encode(51.54321, -0.00612, spot="GATE2")
        self.assertEqual(gate_only["floor"], "")
        self.assertEqual(gate_only["spot"], "GATE2")
        self.assertTrue(gate_only["code"].endswith(":GATE2"))
        self.assertEqual(self.engine.decode(f"https://indoorstep.org/v1/{sp3['code']}")["code"], sp3["code"])
        v2 = self.engine.validate(f"https://indoorstep.org/v2/{sp3['code']}")
        self.assertFalse(v2["valid"])
        self.assertEqual(v2["unsupportedVersion"], 2)
        # Floor confusable healing (-UO -> U0, -Ul -> U1)
        self.assertEqual(self.engine.decode(f"{eiffel}-UO")["floor"], "U0")
        self.assertEqual(self.engine.decode(f"{eiffel}-Ul")["floor"], "U1")
        # NATO phonetic, anti-phishing notes, navigate_3d & clean route URLs
        self.assertIn("Foxtrot Romeo Papa Alfa Romeo", cp.to_nato(eiffel))
        self.assertTrue(cp.validate_note("Flat 4 Rear Gate")["ok"])
        self.assertFalse(cp.validate_note("Pay at evil.com")["ok"])
        self.assertFalse(cp.validate_note("Call 555-123-4567")["ok"])
        c_from = self.engine.encode(51.54321, -0.00612, floor="U0")["code"]
        c_mid = self.engine.encode(51.54335, -0.00595, spot="LIFTB")["code"]
        c_to = self.engine.encode(51.54350, -0.00580, floor="U2", spot="WARD2B")["code"]
        nav = self.engine.navigate_3d(c_from, c_to)
        self.assertEqual(nav["verticalAction"], "up")
        self.assertEqual(nav["verticalDelta"], 2.0)
        self.assertEqual(nav["targetSign"], "WARD2B")
        rt = self.engine.build_route_url([c_from, c_mid, c_to], note="Ward 2B")
        self.assertIn(" -> ", rt["routeCode"])
        self.assertNotIn("/VIA/", rt["shareUrl"])
        pr = self.engine.parse_route(rt["shareUrl"])
        self.assertTrue(pr["ok"])
        self.assertEqual(len(pr["stops"]), 3)
        self.assertEqual(pr["note"], "Ward 2B")
        self.assertEqual(pr["to"]["spot"], "WARD2B")
        pr_eng = self.engine.parse_route(f"from {c_from} to {c_mid} to {c_to}")
        self.assertTrue(pr_eng["ok"] and len(pr_eng["stops"]) == 3 and pr_eng["via"]["spot"] == "LIFTB")
        pair_rt = self.engine.build_route_url([c_from, c_to])
        self.assertEqual(pair_rt["routeKind"], "chain")
        self.assertEqual(pair_rt["originMode"], "gps")
        self.assertNotIn("?via=", pair_rt["shareUrl"])
        self.assertIn(" -> ", pair_rt["routeCode"])
        self.assertEqual(len(pair_rt["waypoints"]), 1)
        self.assertEqual(pair_rt["waypoints"][0]["code"], c_from)
        pair_pr = self.engine.parse_route(pair_rt["shareUrl"])
        self.assertTrue(pair_pr["ok"] and pair_pr["routeKind"] == "chain" and pair_pr["originMode"] == "gps")
        self.assertEqual(pair_pr["from"]["code"], c_from)
        self.assertEqual(pair_pr["to"]["code"], c_to)
        # Wall plaque with ?d=S automatically locks originMode='step1'
        plaque_rt = self.engine.parse_route(f"{pair_rt['shareUrl']}?d=S")
        self.assertTrue(plaque_rt["ok"] and plaque_rt["originMode"] == "step1" and plaque_rt["facing"] == "S")
        # Legacy /VIA/ & ?via= rejected cleanly; pure altitude typo recovery & bare ?n= deep-link
        self.assertFalse(self.engine.validate("GBOXF-N016-E026-7Q/U1/VIA/GARBAGE")["valid"])
        self.assertFalse(self.engine.parse_route(f"{c_to}?via={c_from}")["ok"])
        alt_ok = self.engine.encode(46.0207, 7.7491, floor="2580M", checked_floor=True)["code"]
        alt_bad = self.engine.validate(alt_ok.replace("2580M", "2680M"))
        self.assertFalse(alt_bad["valid"])
        self.assertEqual(alt_bad["corrections"][0]["code"], alt_ok)
        self.assertEqual(self.engine.decode("GBOXF-N016-E026-7Q-U1?n=Flat+4")["code"], "GBOXF-N016-E026-7Q-U1")
        self.assertTrue(any(c["id"] == "JPTYO" for c in self.engine.search_cities("東京", 5)))
        self.assertTrue(any(c["id"] == "RUMOS" for c in self.engine.search_cities("Москва", 5)))
        # DoS & polar regression guards (v2.3.2)
        with self.assertRaises(ValueError):
            self.engine.encode(0.0, float("inf"))
        with self.assertRaises(ValueError):
            self.engine.encode(float("nan"), 0.0)
        for polar_lat in (90.0, -90.0, 89.999999, -89.999999):
            ep = self.engine.encode(polar_lat, 0.0)
            dp = self.engine.decode(ep["code"])
            self.assertEqual(self.engine.encode(dp["lat"], dp["lon"])["code"], ep["code"])
        # v2.4.0 Strategy #1 (pop>=5k iconic hub CHZER) + Strategy #2 (171k offline search pack & nearest_place)
        self.assertTrue(self.engine.encode(46.0207, 7.7491)["code"].startswith("CHZER-"))
        sp_path = os.path.join(REPO_ROOT, "packages", "js", "indoorstep-search-pack.js")
        n_sp = self.engine.load_search_pack_file(sp_path)
        self.assertGreater(n_sp, 150000)
        np_zer = self.engine.nearest_place(46.025, 7.752)
        self.assertIsNotNone(np_zer)
        self.assertIn("Zermatt", np_zer["summary"])
        self.assertLess(np_zer["distanceM"], 700)
        zer_hits = [c for c in self.engine.search_cities("Zermatt", 10) if c["id"] == "CHZER"]
        self.assertEqual(len(zer_hits), 1)
        np_fiji = self.engine.nearest_place(-16.78, -179.99, 100.0)
        self.assertIsNotNone(np_fiji)
        self.assertEqual(np_fiji["name"], "Savusavu")
        self.assertLess(np_fiji["distanceM"], 75000)
        # v2.4.2 Round 8 Red-Team Guards
        with self.assertRaises(ValueError):
            self.engine.encode(90.0001, 0.0)
        with self.assertRaises(ValueError):
            self.engine.encode(None, None)  # type: ignore
        with self.assertRaises(ValueError):
            self.engine.encode(48.85837, 2.29448, floor="evil<script>")
        np_wrap = self.engine.nearest_place(-16.78, 180.05, 100.0)
        self.assertIsNotNone(np_wrap)
        self.assertEqual(np_wrap["name"], "Savusavu")
        self.assertEqual(self.engine.search_cities("Soho", 5)[0]["id"], "GBLON")
        self.assertEqual(self.engine.search_cities("Manhattan", 5)[0]["id"], "USNYC")
        self.assertEqual(self.engine.search_cities("JFK", 5)[0]["country"], "US")
        self.assertEqual(self.engine.search_cities("Indiranagar", 5)[0]["id"], "INBLR")
        blm = self.engine.encode(12.9756, 77.5993, anchor_id="INBLM")["code"]
        self.assertFalse(self.engine.canonicalize(blm)["isCanonical"])
        self.assertTrue(self.engine.canonicalize(blm)["canonicalCode"].startswith("INBLR-"))
        self.assertEqual(self.engine.suggest_corrections("FRPAR-N065-W398-82", 48.85, 2.30)[0]["code"], eiffel)
        self.assertEqual(self.engine.suggest_corrections("FRPAR-N0055-W398-82")[0]["code"], eiffel)
        self.assertEqual(self.engine.suggest_corrections("FRPA-N055-W398-82")[0]["code"], eiffel)
        self.assertEqual(self.engine.suggest_corrections("N065-W398-82", 48.85, 2.30, 5, "FRPAR")[0]["code"], eiffel)
        self.assertTrue(any("Springfield, IL" in c["name"] for c in self.engine.search_cities("Springfield", 10)))
        # Confusable 0/O & 1/I/l lookalike auto-healing (City & Zero-DB Grid anchors)
        self.assertEqual(self.engine.decode("GBL0N-N398-E843-30")["code"], "GBLON-N398-E843-30")
        self.assertEqual(self.engine.decode("GB1ON-N398-E843-30")["code"], "GBLON-N398-E843-30")
        self.assertEqual(self.engine.decode("GB10N-N398-E843-3O")["code"], "GBLON-N398-E843-30")
        g0 = self.engine.encode(17.2, 75.5, force_grid=True)["code"]
        self.assertEqual(self.engine.decode("O" + g0[1:])["code"], g0)
        self.assertFalse(self.engine.validate("GBL0N-N398-E843-39")["valid"])

    def test_standalone_tier0(self) -> None:
        solo = cp.IndoorStepEngine(load_default_pack=False)
        self.assertEqual(solo.get_city_count(), 173)
        self.assertEqual(solo.encode(48.85837, 2.29448)["code"], self.engine.encode(48.85837, 2.29448)["code"])

    def test_corner_case_hardening(self) -> None:
        # 1. All-same-anchor compression + collision-safe multi-anchor decode
        lon1 = self.engine.encode(51.5421, -0.0079)
        lon2 = self.engine.encode(51.5432, -0.0061)
        lhr1 = self.engine.encode(51.47002, -0.45429)
        lhr2 = self.engine.encode(51.47120, -0.45310)
        cross3 = self.engine.build_route_url([lon1["code"], lhr1["code"], lhr2["code"]])
        self.assertFalse(cross3["allSameAnchor"])
        self.assertEqual(cross3["routePath"], f"{lon1['code']}/{lhr1['code']}/{lhr2['code']}")
        wrong_anc = self.engine.parse_route(f"{lon1['code']}/{lhr1['code']}/{lon2['local']}")
        self.assertFalse(wrong_anc["ok"])
        self.assertTrue(wrong_anc.get("ambiguousAnchor"))
        self.assertTrue(any(lon2["code"] in c["code"] for c in wrong_anc.get("corrections", [])))
        col_anc = next(m for m in self.engine.metros if m["id"] != "GBLON" and self.engine.validate(lon2["local"], m["id"], _no_suggest=True)["valid"])
        col1 = self.engine.encode(col_anc["lat"], col_anc["lon"])
        ambig = self.engine.parse_route(f"{lon1['code']}/{col1['code']}/{lon2['local']}")
        self.assertFalse(ambig["ok"])
        self.assertTrue(ambig.get("ambiguousAnchor"))
        self.assertGreaterEqual(len(ambig.get("corrections", [])), 2)

        # 2. Checked-3D :: delimiter (spot-only & route zero '*')
        spot_chk = self.engine.encode(51.54321, -0.00612, spot="GATE2", checked_floor=True)
        self.assertIn(":GATE2::", spot_chk["code"])
        self.assertTrue(self.engine.validate(spot_chk["code"])["floorChecked"])
        self.assertEqual(cp.build_share_url(spot_chk["code"]), "https://indoorstep.org/" + spot_chk["code"])
        self.assertEqual(cp.build_share_url(spot_chk["code"], short_domain=True), "https://indoorstep.org/" + spot_chk["code"])

        # 3. Swapped 8D<->D8 and extra-digit before 8M core-prefix guard
        tested_d = 0
        for i in range(2000):
            p = self.engine.encode(51.50 + i * 0.00021, -0.10 + (i % 13) * 0.00019)
            if p["parts"]["check"] == "D":
                swapped = p["code"][:-2] + "D" + str(p["parts"]["keypad"])
                v_sw = self.engine.validate(swapped)
                self.assertFalse(v_sw["valid"])
                self.assertTrue(any(c["code"] == p["code"] for c in v_sw["corrections"]), f"Failed swap {swapped} -> {p['code']}")
                tested_d += 1
                if tested_d >= 5:
                    break
        self.assertGreaterEqual(tested_d, 5)

        # 4 & 5. Chronological 3-stop route & 100m privacy route
        f1 = self.engine.encode(51.5421, -0.0079, floor="U0", spot="JUNC")["code"]
        f2 = self.engine.encode(51.5426, -0.0071, floor="U0", spot="LIFT")["code"]
        f3 = self.engine.encode(51.5432, -0.0061, floor="U4", spot="WARD4")["code"]
        eng_3 = self.engine.parse_route(f"from {f1} to {f2} to {f3}")
        self.assertTrue(eng_3["ok"] and eng_3["from"]["code"] == f1 and eng_3["via"]["code"] == f2 and eng_3["to"]["code"] == f3)
        pr100 = self.engine.parse_route(f"{lon1['privacy100m']} -> {lon2['privacy100m']}")
        self.assertTrue(pr100["ok"] and pr100["from"]["precision"] == "100m" and pr100["to"]["precision"] == "100m")

        # 6. Honest navigate_3d for 2D pins
        nav2d = self.engine.navigate_3d(lon1["code"], lon2["code"])
        self.assertEqual(nav2d["verticalUnit"], "2d")
        self.assertEqual(nav2d["verticalHeadline"], "2D (GROUND / OUTDOOR)")
        nav_mix = self.engine.navigate_3d(lon1["code"], f3)
        self.assertIn("2D (Street / Unspecified)", nav_mix["verticalDetail"])

        # 7. MAX_ROUTE_STOPS=50, self-hosted URLs, to_nato on routes
        fifty_one = [self.engine.encode(51.540 + i * 0.0001, -0.008)["code"] for i in range(51)]
        with self.assertRaises(ValueError):
            self.engine.build_route_url(fifty_one)
        self.assertFalse(self.engine.parse_route("/".join(fifty_one))["ok"])
        self.assertEqual(self.engine.decode(f"https://pin.myhospital.org/v1/{f3}")["code"], f3)
        self.assertEqual(self.engine.decode(f"https://pin.myhospital.org/{f3}")["code"], f3)
        self.assertEqual(cp.detect_format_version(f"https://pin.myhospital.org/v2/{f3}")["version"], 2)
        self.assertIsNone(cp.detect_format_version("https://example.com/v2/users"))
        self.assertIn("To", cp.to_nato(f"{f1} -> {f3}"))

        # 8. Unified chronological chain (legacy VIA forms rejected)
        uni = self.engine.parse_route("https://indoorstep.org/GBOXF-N026-E021-13:PARKING/GBOXF-N020-E024-54:ENTRANCE/GBOXF-N016-E026-7Q-U1:FLAT2")
        self.assertTrue(uni["ok"] and uni["routeKind"] == "chain" and len(uni["stops"]) == 3 and uni["to"]["code"] == "GBOXF-N016-E026-7Q-U1:FLAT2")
        self.assertFalse(self.engine.parse_route("via GBOXF-N026-E021-13:PARK to N016-E026-7Q")["ok"])
        self.assertFalse(self.engine.parse_route("GBOXF-N016-E026-7Q?via=N026-E021-13:PARK")["ok"])

        # 9. Real-world UX fixes (multiline/flattened paste, swapped :SIGN-FLOOR,
        #    :SPOT space healing & clear >12 error + fixes, Checked-3D :SPOT typo solver,
        #    duplicate stop collapsing, dropped-colon hint, honest U4->2D vs U0->2D navigate_3d)
        ml_rt = self.engine.parse_route("Step 1: GBOXF-N026-E021-13:PARKING\nStep 2: GBOXF-N020-E024-54:ENTRANCE\nFinal: GBOXF-N016-E026-7Q-U1:FLAT2\nNote: Ring bell 4")
        self.assertTrue(ml_rt["ok"] and len(ml_rt["stops"]) == 3 and ml_rt["note"] == "Ring bell 4")
        ml_flat = self.engine.parse_route("Step 1: GBOXF-N026-E021-13:PARKING Step 2: GBOXF-N020-E024-54:ENTRANCE Final: GBOXF-N016-E026-7Q-U1:FLAT2 Note: Ring bell 4")
        self.assertTrue(ml_flat["ok"] and len(ml_flat["stops"]) == 3 and ml_flat["note"] == "Ring bell 4")
        ml_bare = self.engine.parse_route("GBOXF-N026-E021-13:PARK\nN016-E026-7Q-U1")
        self.assertTrue(ml_bare["ok"] and len(ml_bare["stops"]) == 2)

        sw_v = self.engine.validate("GBOXF-N016-E026-7Q:FLAT402-U4")
        self.assertTrue(sw_v["valid"] and sw_v["swappedFloorSpot"])
        self.assertEqual(self.engine.decode("GBOXF-N016-E026-7Q:FLAT402-U4")["code"], "GBOXF-N016-E026-7Q-U4:FLAT402")

        hs = self.engine.validate("GBOXF-N016-E026-7Q:FLAT 402")
        self.assertTrue(hs["valid"] and hs["healedSpot"])
        self.assertEqual(self.engine.decode("GBOXF-N016-E026-7Q:FLAT 402")["code"], "GBOXF-N016-E026-7Q:FLAT-402")
        self.assertEqual(self.engine.decode("GBOXF-N016-E026-7Q:GATE_2")["code"], "GBOXF-N016-E026-7Q:GATE-2")
        long_sp = self.engine.validate("GBOXF-N016-E026-7Q:VISITORPARKING")
        self.assertFalse(long_sp["valid"])
        self.assertTrue(long_sp.get("invalidSpot"))
        self.assertIn("12 chars", long_sp["reason"])
        self.assertTrue(any(c["kind"] == "spot-format" for c in long_sp["corrections"]))
        self.assertTrue(any(c["kind"] == "spot-to-note" for c in long_sp["corrections"]))

        c3d = self.engine.encode(51.5421, -0.0079, floor="D2.5", spot="C42", checked_floor=True)
        c3d_bad = self.engine.validate(c3d["code"].replace(":C42::", ":C43::"))
        self.assertFalse(c3d_bad["valid"])
        self.assertEqual(c3d_bad["corrections"][0]["code"], c3d["code"])
        self.assertEqual(c3d_bad["corrections"][0]["kind"], "spot-typo")

        dup = self.engine.parse_route("GBOXF-N026-E021-13:PARK -> N016-E026-7Q -> N016-E026-7Q")
        self.assertTrue(dup["ok"] and len(dup["stops"]) == 2)
        self_rt = self.engine.parse_route("GBOXF-N026-E021-13:PARK -> GBOXF-N026-E021-13:PARK")
        self.assertFalse(self_rt["ok"])
        self.assertIn("identical", self_rt["error"])

        u4_chk = self.engine.encode(51.5421, -0.0079, floor="U4", checked_floor=True)["code"]
        drop_v = self.engine.validate(u4_chk.replace("::", ":"))
        self.assertTrue(drop_v["valid"] and drop_v["possibleDroppedCheckColon"] and drop_v["checkedHint"] == u4_chk)

        nav_u4_2d = self.engine.navigate_3d("GBOXF-N026-E021-13-U4", "GBOXF-N016-E026-7Q")
        self.assertEqual(nav_u4_2d["verticalAction"], "info")
        self.assertEqual(nav_u4_2d["verticalUnit"], "2d")
        self.assertEqual(nav_u4_2d["verticalHeadline"], "TARGET FLOOR UNSPECIFIED (2D)")
        nav_u0_2d = self.engine.navigate_3d("GBOXF-N026-E021-13-U0", "GBOXF-N016-E026-7Q")
        self.assertEqual(nav_u0_2d["verticalAction"], "same")
        self.assertEqual(nav_u0_2d["verticalHeadline"], "GROUND / 2D LEVEL")

    def test_hub_origin_guard_and_breadcrumbs(self) -> None:
        here = self.engine.encode(51.54210, -0.00790, floor="U0", spot="LOBBY")["code"]
        t1 = self.engine.encode(51.54305, -0.00630, floor="U4", spot="WARD4B")["code"]
        t2 = self.engine.encode(51.54175, -0.00725, floor="U1", spot="CAFE")["code"]
        t3 = self.engine.encode(51.54150, -0.00825, floor="U0", spot="EXIT-S")["code"]
        built = self.engine.build_hub_url(here, [t1, t2, t3], facing="N", note="Main Lobby Hub")
        self.assertTrue(built["ok"] and built["allSameAnchor"] and built["count"] == 3)
        self.assertTrue(cp.is_hub_input(built["shareUrl"]))
        self.assertNotIn("GBLON-", built["shareUrl"].split("?hub=", 1)[1])
        parsed = self.engine.parse_hub(built["shareUrl"])
        self.assertTrue(parsed["ok"] and parsed["count"] == 3 and parsed["here"]["code"] == here)
        self.assertEqual(parsed["targets"][0]["code"], t1)
        self.assertEqual(parsed["targets"][0]["nav"]["verticalAction"], "up")
        self.assertEqual(parsed["facing"], "N")
        self.assertEqual(parsed["note"], "Main Lobby Hub")
        # Loop-collapsing breadcrumb trail
        rev = self.engine.reverse_breadcrumb_route([here, t2, t3, t2, t1])
        self.assertTrue(rev["ok"] and len(rev["stops"]) == 3)
        self.assertEqual([s["code"] for s in rev["stops"]], [t1, t2, here])
        rev_keep = self.engine.reverse_breadcrumb_route([here, t2, t3, t2, t1], keep_loops=True)
        self.assertTrue(rev_keep["ok"] and len(rev_keep["stops"]) == 5)
        # Fixed wall signpost vs movable parcel origin classification
        park_rt = self.engine.parse_route(self.engine.encode(51.5421, -0.0079, spot="PARK")["code"] + " -> " + t1)
        wall_rt = self.engine.parse_route(self.engine.build_route_url(here, t1, facing="E")["shareUrl"])
        self.assertEqual(self.engine.classify_route_origin(wall_rt, user_lat=48.85, user_lon=2.29, from_qr_scan=True)["reason"], "wall-facing")
        self.assertTrue(self.engine.classify_route_origin(wall_rt, user_lat=48.85, user_lon=2.29, from_qr_scan=True)["stampStep1Visited"])
        self.assertEqual(self.engine.classify_route_origin(park_rt, user_lat=48.85, user_lon=2.29, from_qr_scan=True)["reason"], "remote-gps")
        self.assertFalse(self.engine.classify_route_origin(park_rt, user_lat=48.85, user_lon=2.29, from_qr_scan=True)["stampStep1Visited"])
        self.assertEqual(self.engine.classify_route_origin(park_rt, from_qr_scan=True)["reason"], "vehicle-stop")
        self.assertTrue(self.engine.classify_route_origin(park_rt, from_qr_scan=True)["isMovableParcel"])
        indoor_rt = self.engine.parse_route(here + " -> " + t1)
        self.assertEqual(self.engine.classify_route_origin(indoor_rt, from_qr_scan=True)["reason"], "indoor-signpost")
        self.assertTrue(self.engine.classify_route_origin(indoor_rt, from_qr_scan=True)["stampStep1Visited"])
        # Explicit ?m=1 movable flag + forwarded wall plaque guard + courier drop optimizer
        mov_built = self.engine.build_route_url(here, t1, movable=True, note="Box 99")
        self.assertTrue(mov_built["movable"] and "m=1" in mov_built["shareUrl"])
        mov_parsed = self.engine.parse_route(mov_built["shareUrl"])
        self.assertTrue(mov_parsed["ok"] and mov_parsed["movable"])
        self.assertEqual(self.engine.classify_route_origin(mov_parsed, from_qr_scan=True)["reason"], "movable-flag")
        self.assertFalse(self.engine.classify_route_origin(mov_parsed, from_qr_scan=True)["stampStep1Visited"])
        self.assertEqual(self.engine.classify_route_origin(wall_rt, user_lat=48.85, user_lon=2.29, from_qr_scan=False)["reason"], "remote-forwarded-plaque")
        # Direction-free Fixed Wall Plaque (?p=1) — zero compass facing required
        self.assertTrue(cp.extract_fixed_plaque_from_url(f"https://indoorstep.org/{here}?p=1"))
        self.assertTrue(cp.extract_fixed_plaque_from_url(f"https://indoorstep.org/{here}?P=1"))
        self.assertFalse(cp.extract_fixed_plaque_from_url(f"https://indoorstep.org/{here}?m=1"))
        hub_nodir = self.engine.build_hub_url(here, [t1, t2], note="Zero-Dir Hub")
        self.assertTrue(hub_nodir["ok"] and hub_nodir["plaque"] and "p=1" in hub_nodir["shareUrl"] and "d=" not in hub_nodir["shareUrl"])
        hub_nodir_parsed = self.engine.parse_hub(hub_nodir["shareUrl"])
        self.assertTrue(hub_nodir_parsed["ok"] and hub_nodir_parsed["plaque"] and not hub_nodir_parsed["facing"])
        plq_built = self.engine.build_route_url(here, t1, plaque=True)
        self.assertTrue(plq_built["plaque"] and plq_built["originMode"] == "step1" and "p=1" in plq_built["shareUrl"] and "d=" not in plq_built["shareUrl"])
        plq_parsed = self.engine.parse_route(plq_built["shareUrl"])
        self.assertTrue(plq_parsed["ok"] and plq_parsed["plaque"] and plq_parsed["originMode"] == "step1")
        self.assertEqual(self.engine.classify_route_origin(plq_parsed, user_lat=48.85, user_lon=2.29, from_qr_scan=True)["reason"], "fixed-plaque")
        self.assertTrue(self.engine.classify_route_origin(plq_parsed, user_lat=48.85, user_lon=2.29, from_qr_scan=True)["stampStep1Visited"])
        self.assertEqual(self.engine.classify_route_origin(plq_parsed, user_lat=48.85, user_lon=2.29, from_qr_scan=False)["reason"], "remote-forwarded-plaque")
        opt = self.engine.optimize_multi_drop_order(here, [t1, t3, t2])
        self.assertTrue(opt["ok"] and len(opt["orderedCodes"]) == 3 and opt["orderedCodes"][0] == t3)
        # Dynamic 3-Tier Optimal Area / Campus Router (Tier 1 Graph A* + Step-Free, Tier 2 Smart Connectors, Tier 3 Direct 3D)
        ox_n = self.engine.encode(51.75985, -1.25570, floor="U0", spot="GATE-N")["code"]
        ox_s = self.engine.encode(51.75805, -1.25535, floor="U0", spot="GATE-S")["code"]
        ox_sn = self.engine.encode(51.75935, -1.25565, floor="U0", spot="SCI-N")["code"]
        ox_sl = self.engine.encode(51.75852, -1.25540, floor="U0", spot="SCI-LOB")["code"]
        ox_l0 = self.engine.encode(51.75890, -1.25535, floor="U0", spot="LIFT-C")["code"]
        ox_l2 = self.engine.encode(51.75890, -1.25535, floor="U2", spot="LIFT-C")["code"]
        ox_st0 = self.engine.encode(51.75912, -1.25575, floor="U0", spot="STAIR-W")["code"]
        ox_st2 = self.engine.encode(51.75912, -1.25575, floor="U2", spot="STAIR-W")["code"]
        ox_lh = self.engine.encode(51.75916, -1.25558, floor="U2", spot="LH204")["code"]
        ox_graph = {
            "id": "ox_sci", "name": "Oxford Science Campus",
            "nodes": [
                {"id": "gn", "code": ox_n, "label": "North Gate", "kind": "gate"},
                {"id": "gs", "code": ox_s, "label": "South Gate", "kind": "gate"},
                {"id": "sn", "code": ox_sn, "label": "Science North Door", "kind": "entrance"},
                {"id": "sl", "code": ox_sl, "label": "Science Lobby", "kind": "entrance"},
                {"id": "l0", "code": ox_l0, "label": "Central Lift (U0)", "kind": "lift"},
                {"id": "l2", "code": ox_l2, "label": "Central Lift (U2)", "kind": "lift"},
                {"id": "s0", "code": ox_st0, "label": "West Stairs (U0)", "kind": "stairs"},
                {"id": "s2", "code": ox_st2, "label": "West Stairs (U2)", "kind": "stairs"},
                {"id": "r2", "code": ox_lh, "label": "Lecture Hall 204", "kind": "lecture"},
            ],
            "edges": [
                {"from": "gn", "to": "sn", "type": "corridor"},
                {"from": "gs", "to": "sl", "type": "corridor"},
                {"from": "sn", "to": "s0", "type": "corridor"},
                {"from": "sn", "to": "l0", "type": "ramp"},
                {"from": "sl", "to": "l0", "type": "corridor"},
                {"from": "s0", "to": "s2", "type": "stairs"},
                {"from": "l0", "to": "l2", "type": "lift"},
                {"from": "s2", "to": "r2", "type": "corridor"},
                {"from": "l2", "to": "r2", "type": "corridor"},
            ],
        }
        r1 = self.engine.compute_optimal_area_route(ox_n, ox_lh, venue_graphs=[ox_graph], step_free=False)
        self.assertTrue(r1["ok"] and r1["tier"] == 1 and any("West Stairs" in v for v in r1["viaConnectors"]))
        r1_sf = self.engine.compute_optimal_area_route(ox_n, ox_lh, venue_graphs=[ox_graph], step_free=True)
        self.assertTrue(r1_sf["ok"] and r1_sf["tier"] == 1 and any("Central Lift" in v for v in r1_sf["viaConnectors"]) and not any("Stairs" in v for v in r1_sf["viaConnectors"]))
        r1_s = self.engine.compute_optimal_area_route(ox_s, ox_lh, venue_graphs=[ox_graph], step_free=False)
        self.assertTrue(r1_s["ok"] and r1_s["tier"] == 1 and any("Science Lobby" in v for v in r1_s["viaConnectors"]))
        dir_spots = [
            {"code": ox_l0, "label": "Central Lift", "building": "Science Block", "category": "lift", "status": "official"},
            {"code": ox_st0, "label": "West Stairs", "building": "Science Block", "category": "stairs", "status": "official"},
            {"code": ox_lh, "label": "Lecture Hall 204", "building": "Science Block", "category": "lecture", "status": "official"},
        ]
        r2 = self.engine.compute_optimal_area_route(ox_n, ox_lh, directory_spots=dir_spots, step_free=True)
        self.assertTrue(r2["ok"] and r2["tier"] == 2 and "Central Lift" in r2["viaConnectors"])
        r3 = self.engine.compute_optimal_area_route(here, t1)
        self.assertTrue(r3["ok"] and r3["tier"] == 3 and len(r3["stops"]) == 2)
        # Accessibility Classifier (?a=1, deny-list-first, 3-state certainty) & Two-Phase Mega-Campus Routing
        self.assertTrue(cp.extract_accessible_from_url(f"https://indoorstep.org/{here}?p=1&a=1"))
        self.assertFalse(cp.extract_accessible_from_url(f"https://indoorstep.org/{here}?p=1"))
        self.assertEqual(cp.classify_accessibility({"label": "STAFF-LIFT", "category": "lift"})["state"], "blocked")
        self.assertEqual(cp.classify_accessibility({"label": "DOCK-RAMP", "category": "ramp"})["state"], "blocked")
        self.assertEqual(cp.classify_accessibility({"label": "Ascenseur Est", "status": "official"})["state"], "inferred_step_free")
        self.assertEqual(cp.classify_accessibility({"label": "Central Lift", "category": "lift", "status": "official", "accessibility": {"stepFree": True, "publicAccess": True, "status": "operational"}})["state"], "verified_step_free")
        ox_park_w = self.engine.encode(51.75910, -1.26880, floor="U0", spot="PARK-W")["code"]
        tp_res = self.engine.compute_optimal_area_route(ox_park_w, ox_lh, venue_graphs=[ox_graph], step_free=True)
        self.assertTrue(tp_res["ok"] and tp_res["tier"] == 1 and tp_res["twoPhase"] and tp_res["outdoorMeters"] > 800)


if __name__ == "__main__":
    unittest.main()
