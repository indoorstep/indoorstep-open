# Security & Privacy Policy

## Supported Versions

IndoorStep Spec `1.0.0` (Engine `v2.4.x`) is actively maintained.

## Offline & Privacy Guarantees

- All core SDKs (`packages/js`, `packages/python`, `packages/go`) perform **zero network requests** and **zero telemetry**.
- For residential / personal sharing, use the **100 m Privacy Block** (`privacy100m`, e.g., `FRPAR-N05X-W39X-0G`), which preserves the fixed 15-char GF(32) checksum while blurring exact doorstep coordinates to a 100 m × 100 m neighborhood block.
- For backend deduplication and anti-spoofing (preventing duplicate records via raw-grid IDs or overlapping aliases), always normalize incoming codes via `canonicalize(code)` before indexing.

## Reporting a Vulnerability

If you discover a checksum collision, parser ReDoS, or security issue in any SDK or the REST service, please open a private security advisory on GitHub or email `security@indoorstep.org`.
