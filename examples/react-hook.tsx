/**
 * Drop-in React + TypeScript hook & input component with instant 100% offline
 * GF(32) validation, canonicalization, and 1-click typo recovery pills.
 */
import React, { useMemo, useState } from "react";
import CP, { type CorrectionSuggestion, type DecodeResult } from "indoorstep";

export interface UseIndoorStepState {
  value: string;
  setValue: (next: string) => void;
  valid: boolean;
  decoded: DecodeResult | null;
  error: string | null;
  corrections: CorrectionSuggestion[];
  applyCorrection: (code: string) => void;
}

export function useIndoorStep(
  initialValue = "",
  opts?: { refAnchorId?: string; refLat?: number; refLon?: number }
): UseIndoorStepState {
  const [value, setValue] = useState(initialValue);

  const parsed = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) return { valid: false, decoded: null, error: null, corrections: [] as CorrectionSuggestion[] };
    const v = CP.validate(trimmed, opts?.refAnchorId, opts?.refLat, opts?.refLon);
    if (!v.valid) {
      return { valid: false, decoded: null, error: v.reason || "Invalid IndoorStep", corrections: v.corrections || [] };
    }
    return { valid: true, decoded: CP.decode(trimmed, opts?.refAnchorId), error: null, corrections: [] as CorrectionSuggestion[] };
  }, [value, opts?.refAnchorId, opts?.refLat, opts?.refLon]);

  return {
    value,
    setValue,
    valid: parsed.valid,
    decoded: parsed.decoded,
    error: parsed.error,
    corrections: parsed.corrections,
    applyCorrection: (code: string) => setValue(code),
  };
}

export function IndoorStepInput({
  onSelect,
  refLat,
  refLon,
}: {
  onSelect?: (decoded: DecodeResult) => void;
  refLat?: number;
  refLon?: number;
}) {
  const cp = useIndoorStep("", { refLat, refLon });

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 460 }}>
      <label style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>
        IndoorStep (15-char or indoorstep.org URL)
      </label>
      <input
        value={cp.value}
        onChange={(e) => cp.setValue(e.target.value)}
        placeholder="FRPAR-N055-W398-82-U2"
        style={{ width: "100%", padding: "10px 12px", fontFamily: "monospace", fontSize: 15, borderRadius: 8, border: "1.5px solid #cbd5e1" }}
      />
      {cp.valid && cp.decoded && (
        <div style={{ marginTop: 8, padding: 10, borderRadius: 8, background: "#E3F3E9", color: "#14502D", fontSize: 13 }}>
          <strong>✓ {cp.decoded.summary}</strong>
          {!cp.decoded.isCanonical && (
            <div>Canonical key: <code>{cp.decoded.canonicalCode}</code></div>
          )}
          {onSelect && (
            <button type="button" onClick={() => onSelect(cp.decoded!)} style={{ marginTop: 6 }}>
              Use This Location
            </button>
          )}
        </div>
      )}
      {cp.error && (
        <div style={{ marginTop: 8, padding: 10, borderRadius: 8, background: "#FBE7E8", color: "#8C181F", fontSize: 13 }}>
          <div>✗ {cp.error}</div>
          {cp.corrections.length > 0 && (
            <div style={{ marginTop: 6 }}>
              Did you mean:{" "}
              {cp.corrections.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => cp.applyCorrection(c.code)}
                  style={{ marginRight: 6, marginTop: 4, padding: "3px 8px", borderRadius: 6, cursor: "pointer" }}
                >
                  {c.code} ({c.anchor.name})
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
