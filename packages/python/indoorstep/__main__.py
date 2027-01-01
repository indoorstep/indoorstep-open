# SPDX-License-Identifier: Apache-2.0
# Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)
"""Command-line entry point for `python -m indoorstep` or `indoorstep` console script."""
import sys
import indoorstep as cp


def main() -> None:
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help", "help"):
        print(f"IndoorStep Python CLI v{cp.VERSION} ({cp.get_city_count():,} places loaded)")
        print("Usage: indoorstep [encode <lat> <lon> | decode <code> | validate <code> | canonicalize <code> | suggest <broken> [lat lon] | distance <a> <b>]")
        return
    cmd = args[0].lower()
    if cmd == "encode":
        fl = args[args.index("--floor") + 1] if "--floor" in args else ""
        r = cp.encode(float(args[1]), float(args[2]), floor=fl, force_grid=("--grid" in args), checked_floor=("--checked-floor" in args))
        print(f"IndoorStep (3.33m): {r['code']}  ({r['display']})")
        print(f"10m Building:       {r['building10m']}")
        print(f"100m Privacy:       {r['privacy100m']}")
        print(f"Raw Grid (Zero-DB): {r['gridCode']}")
        print(f"Spoken:             {r['spoken']}")
    elif cmd == "decode":
        d = cp.decode(args[1], args[2] if len(args) > 2 else None)
        print(f"IndoorStep: {d['code']} ({d['precision']})")
        print(f"Canonical:  {d['canonicalCode']} ({'canonical' if d['isCanonical'] else 'aliased'})")
        print(f"GPS Center: {d['lat']:.6f}, {d['lon']:.6f}")
        print(f"Anchor:     {d['anchor']['id']} ({d['anchor']['name']})")
    elif cmd == "canonicalize":
        c = cp.canonicalize(args[1], args[2] if len(args) > 2 else None)
        print(f"Input:      {c['code']}")
        print(f"Canonical:  {c['canonicalCode']}")
    elif cmd == "validate":
        v = cp.validate(args[1], args[2] if len(args) > 2 else None)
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
        for idx, c in enumerate(cp.suggest_corrections(args[1], r_lat, r_lon), 1):
            print(f"{idx}. {c['code']}  [{c['kind']}: {c['explanation']}]  {c['anchor']['name']} ({c['anchor']['country']})")
    elif cmd == "distance":
        d = cp.distance_between(args[1], args[2])
        print(f"WGS84 Dist: {d['meters']:.1f} m | Bearing: {d['bearing']:.1f}° ({d['compassDirection']})")
    else:
        print(f"Unknown command: {cmd}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
