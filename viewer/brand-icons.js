// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Shared Brand Emblems & ISO 18004 ECC-Q (V2-V15) Branded QR Renderer
 * Supports 3 crisp vector icon options (opt1, opt2, opt3) sized safely inside
 * the 25% ECC-Q damage-recovery envelope (~3.8% module area -> >20% physical scratch margin).
 */
(function (root) {
  "use strict";

  const BRAND_KEY = "indoorstep_brand_icon";

  // 3 Clean Geometric Vector Symbols (viewBox 0 0 64 64)
  const ICONS = {
    opt1: {
      id: "opt1",
      name: "Option 1: The Footstep Pin",
      tagline: "Instant 'Walking + Pin' recognition — Royal Violet teardrop with clean staggered white footsteps for indoor & pedestrian wayfinding.",
      badgeShape: "rounded",
      // Raw inner SVG paths inside a 0..64 coordinate box
      inner:
        '<path d="M32 4C19.8 4 10 13.8 10 26C10 41 32 60 32 60C32 60 54 41 54 26C54 13.8 44.2 4 32 4Z" fill="#7C3AED"/>' +
        '<path d="M23.4 20.1C20.0 20.4 18.7 23.6 19.6 27.8C20.3 30.9 21.3 33.1 22.1 34.0C22.5 34.4 23.0 34.6 23.6 34.5L26.8 34.2C27.5 34.1 27.9 33.7 28.1 33.1C28.2 31.9 28.1 30.4 28.4 28.0C28.8 24.5 26.9 19.7 23.4 20.1ZM23.0 36.4L27.6 36.0C28.2 35.9 28.7 36.4 28.6 37.0L28.6 38.5C28.5 40.5 27.3 41.8 25.7 42.0C24.2 42.1 22.8 41.0 22.4 39.1L22.2 37.6C22.1 37.0 22.4 36.5 23.0 36.4ZM40.6 13.5C44.0 13.8 45.3 17.0 44.4 21.2C43.7 24.3 42.7 26.5 41.9 27.4C41.5 27.8 41.0 28.0 40.4 27.9L37.2 27.6C36.5 27.5 36.1 27.1 35.9 26.5C35.8 25.3 35.9 23.8 35.6 21.4C35.2 17.9 37.1 13.1 40.6 13.5ZM41.0 29.8L36.4 29.4C35.8 29.3 35.3 29.8 35.4 30.4L35.4 31.9C35.5 33.9 36.7 35.2 38.3 35.4C39.8 35.5 41.2 34.4 41.6 32.5L41.8 31.0C41.9 30.4 41.6 29.9 41.0 29.8Z" fill="#FFFFFF"/>'
    },
    opt2: {
      id: "opt2",
      name: "Option 2: The 3D Grid Needle",
      tagline: "Distinctive geometric identity — Navy 3.33 m diamond tile split by Blue (North/Up) & Orange (South/Down) needle.",
      badgeShape: "rounded",
      inner:
        '<rect x="14.5" y="14.5" width="35" height="35" rx="6.5" transform="rotate(45 32 32)" fill="#FFFFFF" stroke="#181A17" stroke-width="5.5"/>' +
        '<polygon points="32,5 39.2,32 24.8,32" fill="#14533C"/>' +
        '<polygon points="32,59 39.2,32 24.8,32" fill="#C93B2B"/>' +
        '<circle cx="32" cy="32" r="4.4" fill="#FFFFFF"/>'
    },
    opt3: {
      id: "opt3",
      name: "Option 3: The Precision Sightline",
      tagline: "Authoritative open-standard instrument — Navy compass reticle, Orange 3.33 m center cell & Blue North wedge.",
      badgeShape: "circle",
      inner:
        '<circle cx="32" cy="34" r="20" fill="none" stroke="#181A17" stroke-width="5"/>' +
        '<rect x="29.5" y="48.5" width="5" height="10.5" rx="1.5" fill="#181A17"/>' +
        '<rect x="6" y="31.5" width="11" height="5" rx="1.5" fill="#181A17"/>' +
        '<rect x="47" y="31.5" width="11" height="5" rx="1.5" fill="#181A17"/>' +
        '<polygon points="32,4 40.5,22 32,18.2 23.5,22" fill="#14533C"/>' +
        '<rect x="25.5" y="27.5" width="13" height="13" rx="2" fill="#C93B2B"/>'
    }
  };

  function getActiveIconId() {
    try {
      const v = localStorage.getItem(BRAND_KEY);
      if (v && ICONS[v]) return v;
    } catch (e) {}
    return "opt1";
  }

  function setActiveIconId(id) {
    if (!ICONS[id]) return;
    try { localStorage.setItem(BRAND_KEY, id); } catch (e) {}
  }

  function iconSvg(id, sizePx, opts) {
    const ic = ICONS[id] || ICONS[getActiveIconId()] || ICONS.opt1;
    const sz = sizePx || 32;
    let body = ic.inner;
    if (opts && opts.onDark) {
      if (id === "opt3") {
        body = body.replace(/#181A17/g, "#F1EFE9");
      } else if (id === "opt2") {
        body = body.replace('fill="#FFFFFF" stroke="#181A17"', 'fill="#191C19" stroke="#F1EFE9"');
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="' + sz + '" height="' + sz + '">' + body + "</svg>";
  }

  function appTileSvg(id, sizePx) {
    const ic = ICONS[id] || ICONS[getActiveIconId()] || ICONS.opt1;
    const sz = sizePx || 48;
    const bg = id === "opt3" ? "#F7F9FC" : "#FFFFFF";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="' + sz + '" height="' + sz + '">' +
      '<rect x="1.5" y="1.5" width="61" height="61" rx="14" fill="' + bg + '" stroke="#D5DFE9" stroke-width="2"/>' +
      '<g transform="translate(6.4 6.4) scale(0.8)">' + ic.inner + "</g></svg>";
  }

  // =========================================================================
  // PURE-JS OFFLINE ISO 18004 ECC-Q QR GENERATOR (VERSIONS 2–15 · 25% RECOVERY)
  // Auto-selects compact Alphanumeric (V2-Q..V15-Q up to 426 ch, ~18 labeled stops)
  // or UTF-8 Byte (up to 292 bytes for ?d=/?n=) with full 8-mask penalty scoring
  // and safe center IndoorStep emblem overlay!
  // =========================================================================
  const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256);
  let gx = 1;
  for (let i = 0; i < 255; i++) { GF_EXP[i] = gx; GF_LOG[gx] = i; gx <<= 1; if (gx & 0x100) gx ^= 0x11D; }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];

  function rsEncode(data, ecLen) {
    let gen = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(gen.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < gen.length; j++) { next[j] ^= gen[j]; next[j + 1] ^= gfMul(gen[j], factor); }
      gen = next;
    }
    const msg = new Uint8Array(data.length + ecLen); msg.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = msg[i];
      if (coef !== 0) for (let j = 0; j < gen.length; j++) msg[i + j] ^= gfMul(gen[j], coef);
    }
    return msg.slice(data.length);
  }

  function formatBitsQ(maskId) {
    const d = (3 << 3) | maskId;
    let rem = d << 10;
    for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= (0x537 << (i - 10));
    return ((d << 10) | rem) ^ 0x5412;
  }

  function versionBits(ver) {
    let rem = ver << 12;
    for (let i = 17; i >= 12; i--) if ((rem >> i) & 1) rem ^= (0x1F25 << (i - 12));
    return (ver << 12) | rem;
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r, c) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ];

  function penaltyScore(mat, N) {
    let score = 0, dark = 0;
    for (let r = 0; r < N; r++) {
      let runR = 1, runC = 1;
      for (let c = 0; c < N; c++) {
        if (mat[r][c]) dark++;
        if (c > 0) {
          if (mat[r][c] === mat[r][c - 1]) runR++; else { if (runR >= 5) score += 3 + (runR - 5); runR = 1; }
          if (mat[c][r] === mat[c - 1][r]) runC++; else { if (runC >= 5) score += 3 + (runC - 5); runC = 1; }
        }
        if (r < N - 1 && c < N - 1) {
          const v = mat[r][c];
          if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
        }
      }
      if (runR >= 5) score += 3 + (runR - 5);
      if (runC >= 5) score += 3 + (runC - 5);
    }
    const pct = (dark * 100) / (N * N);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
  // Exact ISO 18004-2015 ECC-Q Tables (Versions 2..15)
  const SPECS = [
    { ver: 2,  N: 25, align: [6, 18],         dataLen: 22,  blockSizes: [22],                                                           ecLen: 22, maxByte: 20,  maxAlnum: 29  },
    { ver: 3,  N: 29, align: [6, 22],         dataLen: 34,  blockSizes: [17, 17],                                                       ecLen: 18, maxByte: 32,  maxAlnum: 47  },
    { ver: 4,  N: 33, align: [6, 26],         dataLen: 48,  blockSizes: [24, 24],                                                       ecLen: 26, maxByte: 46,  maxAlnum: 67  },
    { ver: 5,  N: 37, align: [6, 30],         dataLen: 62,  blockSizes: [15, 15, 16, 16],                                               ecLen: 18, maxByte: 60,  maxAlnum: 87  },
    { ver: 6,  N: 41, align: [6, 34],         dataLen: 76,  blockSizes: [19, 19, 19, 19],                                               ecLen: 24, maxByte: 74,  maxAlnum: 108 },
    { ver: 7,  N: 45, align: [6, 22, 38],     dataLen: 88,  blockSizes: [14, 14, 15, 15, 15, 15],                                       ecLen: 18, maxByte: 86,  maxAlnum: 125 },
    { ver: 8,  N: 49, align: [6, 24, 42],     dataLen: 110, blockSizes: [18, 18, 18, 18, 19, 19],                                       ecLen: 22, maxByte: 108, maxAlnum: 157 },
    { ver: 9,  N: 53, align: [6, 26, 46],     dataLen: 132, blockSizes: [16, 16, 16, 16, 17, 17, 17, 17],                               ecLen: 20, maxByte: 130, maxAlnum: 189 },
    { ver: 10, N: 57, align: [6, 28, 50],     dataLen: 154, blockSizes: [19, 19, 19, 19, 19, 19, 20, 20],                               ecLen: 24, maxByte: 151, maxAlnum: 221 },
    { ver: 11, N: 61, align: [6, 30, 54],     dataLen: 180, blockSizes: [22, 22, 22, 22, 23, 23, 23, 23],                               ecLen: 28, maxByte: 177, maxAlnum: 259 },
    { ver: 12, N: 65, align: [6, 32, 58],     dataLen: 206, blockSizes: [20, 20, 20, 20, 21, 21, 21, 21, 21, 21],                       ecLen: 26, maxByte: 203, maxAlnum: 296 },
    { ver: 13, N: 69, align: [6, 34, 62],     dataLen: 244, blockSizes: [20, 20, 20, 20, 20, 20, 20, 20, 21, 21, 21, 21],               ecLen: 24, maxByte: 241, maxAlnum: 352 },
    { ver: 14, N: 73, align: [6, 26, 46, 66], dataLen: 261, blockSizes: [16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 17, 17, 17, 17, 17], ecLen: 20, maxByte: 258, maxAlnum: 376 },
    { ver: 15, N: 77, align: [6, 26, 48, 70], dataLen: 295, blockSizes: [24, 24, 24, 24, 24, 25, 25, 25, 25, 25, 25, 25],               ecLen: 30, maxByte: 292, maxAlnum: 426 }
  ];

  function scanHintForVersion(ver) {
    if (ver <= 3) return "Fast 2.5 m scan";
    if (ver === 4) return "Crisp 2.0 m scan";
    if (ver <= 6) return "Good 1.2 m scan";
    if (ver <= 9) return "Corridor 0.8 m scan";
    if (ver <= 12) return "Signpost 0.6 m scan (12–18 cm print)";
    return "Board 0.4 m scan (18–25 cm print)";
  }

  function makeMatrix(text) {
    const str = String(text || "");
    let isAlnum = str.length > 0;
    for (let i = 0; i < str.length; i++) { if (ALNUM.indexOf(str[i]) < 0) { isAlnum = false; break; } }
    const rawBytes = isAlnum ? null : Array.from(new TextEncoder().encode(str));
    let spec = SPECS[SPECS.length - 1];
    for (let i = 0; i < SPECS.length; i++) {
      const cap = isAlnum ? SPECS[i].maxAlnum : SPECS[i].maxByte;
      if ((isAlnum ? str.length : rawBytes.length) <= cap) { spec = SPECS[i]; break; }
    }
    const { ver, N, align, dataLen, blockSizes, ecLen } = spec;

    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    if (isAlnum) {
      const s = str.slice(0, spec.maxAlnum);
      pushBits(0b0010, 4); pushBits(s.length, ver >= 10 ? 11 : 9);
      for (let i = 0; i < s.length; i += 2) {
        if (i + 1 < s.length) pushBits(ALNUM.indexOf(s[i]) * 45 + ALNUM.indexOf(s[i + 1]), 11);
        else pushBits(ALNUM.indexOf(s[i]), 6);
      }
    } else {
      const bytes = rawBytes.slice(0, spec.maxByte);
      pushBits(0b0100, 4); pushBits(bytes.length, ver >= 10 ? 16 : 8);
      for (const b of bytes) pushBits(b, 8);
    }
    pushBits(0, Math.min(4, dataLen * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const data = new Uint8Array(dataLen);
    for (let i = 0; i < bits.length / 8; i++) {
      let v = 0; for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b]; data[i] = v;
    }
    const pad = [0xEC, 0x11];
    for (let i = bits.length / 8, p = 0; i < dataLen; i++, p++) data[i] = pad[p & 1];

    // Interleave blocks per ISO 18004
    const dataBlocks = [], ecBlocks = [];
    let off = 0;
    for (const sz of blockSizes) {
      const blk = data.slice(off, off + sz); off += sz;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }
    const codewords = [];
    const maxData = Math.max.apply(null, blockSizes);
    for (let i = 0; i < maxData; i++) for (const b of dataBlocks) if (i < b.length) codewords.push(b[i]);
    for (let i = 0; i < ecLen; i++) for (const b of ecBlocks) codewords.push(b[i]);

    const base = Array.from({ length: N }, () => new Int8Array(N).fill(-1));
    const func = Array.from({ length: N }, () => new Uint8Array(N));
    const setF = (r, c, v) => { if (r >= 0 && r < N && c >= 0 && c < N) { base[r][c] = v; func[r][c] = 1; } };
    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
        const inB = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        setF(r0 + dr, c0 + dc, (inB && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4))) ? 1 : 0);
      }
    };
    finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
    for (const ar of align) {
      for (const ac of align) {
        if ((ar === 6 && ac === 6) || (ar === 6 && ac === N - 7) || (ar === N - 7 && ac === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
          setF(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1 ? 1 : 0);
        }
      }
    }
    for (let i = 8; i < N - 8; i++) { setF(6, i, i % 2 === 0 ? 1 : 0); setF(i, 6, i % 2 === 0 ? 1 : 0); }
    setF(4 * ver + 9, 8, 1);
    for (let i = 0; i <= 8; i++) { if (!func[8][i]) setF(8, i, 0); if (!func[i][8]) setF(i, 8, 0); }
    for (let i = N - 8; i < N; i++) { if (!func[8][i]) setF(8, i, 0); if (!func[i][8]) setF(i, 8, 0); }
    if (ver >= 7) {
      const vb = versionBits(ver);
      for (let i = 0; i < 18; i++) {
        const b = (vb >> i) & 1;
        const a = Math.floor(i / 3), c = N - 11 + (i % 3);
        setF(a, c, b);
        setF(c, a, b);
      }
    }

    let bestMat = null, bestScore = Infinity, bestMask = 0;
    const totalBits = codewords.length * 8;
    const tR = [8,8,8,8,8,8,8,8,7,5,4,3,2,1,0], tC = [0,1,2,3,4,5,7,8,8,8,8,8,8,8,8];
    for (let mId = 0; mId < 8; mId++) {
      const mat = base.map(row => Int8Array.from(row));
      const mFn = MASKS[mId];
      let bitIdx = 0, upward = true;
      for (let col = N - 1; col >= 1; col -= 2) {
        if (col === 6) col--;
        for (let step = 0; step < N; step++) {
          const r = upward ? (N - 1 - step) : step;
          for (let d = 0; d < 2; d++) {
            const c = col - d;
            if (!func[r][c]) {
              let bit = bitIdx < totalBits ? ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) : 0;
              bitIdx++; if (mFn(r, c)) bit ^= 1; mat[r][c] = bit;
            }
          }
        }
        upward = !upward;
      }
      const FMT = formatBitsQ(mId), fbit = i => (FMT >> i) & 1;
      for (let i = 0; i < 15; i++) mat[tR[i]][tC[i]] = fbit(14 - i);
      for (let i = 0; i < 7; i++) mat[N - 1 - i][8] = fbit(14 - i);
      for (let i = 7; i < 15; i++) mat[8][N - 15 + i] = fbit(14 - i);
      const sc = penaltyScore(mat, N);
      if (sc < bestScore) { bestScore = sc; bestMat = mat; bestMask = mId; }
    }
    const truncated = isAlnum ? (str.length > spec.maxAlnum) : (rawBytes.length > spec.maxByte);
    return { mat: bestMat, ver, N, mask: bestMask, ecc: "Q", mode: isAlnum ? "Alphanumeric" : "Byte", scanHint: scanHintForVersion(ver), truncated: truncated };
  }

  function toSVG(text, opts) {
    const o = typeof opts === "number" ? { size: opts } : (opts || {});
    const sizePx = o.size || 210;
    const withLogo = o.logo !== false;
    const iconId = o.iconId || getActiveIconId();
    const ic = ICONS[iconId] || ICONS.opt1;
    const darkFill = o.color || "#181A17";

    const res = makeMatrix(text);
    const N = res.N, q = 4, dim = N + q * 2;
    // Keep center logo window strictly <= 20% of matrix width (~4% area, well within 25% ECC-Q!)
    const holeHalf = withLogo ? Math.max(2.6, Math.min(4.6, N * 0.102)) : 0;
    const cx = N / 2, cy = N / 2;

    let paths = "";
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!res.mat[r][c]) continue;
        if (withLogo && Math.abs(r + 0.5 - cy) < holeHalf && Math.abs(c + 0.5 - cx) < holeHalf) continue;
        paths += "M" + (c + q) + " " + (r + q) + "h1v1h-1z";
      }
    }

    let logoMarkup = "";
    if (withLogo) {
      const boxW = holeHalf * 2.08;
      const bx = q + cx - boxW / 2;
      const by = q + cy - boxW / 2;
      const pad = boxW * 0.11;
      const iconW = boxW - pad * 2;
      const scale = iconW / 64;
      const bgShape = ic.badgeShape === "circle"
        ? ('<circle cx="' + (q + cx).toFixed(2) + '" cy="' + (q + cy).toFixed(2) + '" r="' + (boxW * 0.52).toFixed(2) + '" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="0.28"/>')
        : ('<rect x="' + bx.toFixed(2) + '" y="' + by.toFixed(2) + '" width="' + boxW.toFixed(2) + '" height="' + boxW.toFixed(2) + '" rx="' + (boxW * 0.22).toFixed(2) + '" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="0.28"/>');
      logoMarkup = bgShape +
        '<g transform="translate(' + (bx + pad).toFixed(2) + "," + (by + pad).toFixed(2) + ") scale(" + scale.toFixed(5) + ')">' +
        ic.inner + "</g>";
    }

    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + dim + " " + dim + '" width="' + sizePx + '" height="' + sizePx + '" shape-rendering="geometricPrecision">' +
      '<rect width="' + dim + '" height="' + dim + '" fill="#FFFFFF"/>' +
      '<path d="' + paths + '" fill="' + darkFill + '" shape-rendering="crispEdges"/>' +
      logoMarkup + "</svg>";

    return Object.assign(res, { svg, iconId: ic.id, iconName: ic.name });
  }

  root.IndoorStepBrand = {
    ICONS: ICONS,
    getActiveIconId: getActiveIconId,
    setActiveIconId: setActiveIconId,
    iconSvg: iconSvg,
    appTileSvg: appTileSvg,
    makeQR: toSVG,
    renderBrandedQrSVG: toSVG
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.IndoorStepBrand;
})(typeof window !== "undefined" ? window : globalThis);
