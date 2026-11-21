/**
 * OPEN STREAM SUITE v5 — Generador QR SVG 100% Offline (Byte Mode, EC Level M, v1-v6)
 */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGenerator(ecCount);
  const res = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ res.shift();
    res.push(0);
    for (let j = 0; j < ecCount; j++) res[j] ^= gfMul(gen[j + 1], factor);
  }
  return res;
}

// [version, dataCodewords(M), ecPerBlock(M), numBlocks(M), alignCoords]
const SPECS = [
  [1, 16, 10, 1, []],
  [2, 28, 16, 1, [6, 18]],
  [3, 44, 26, 1, [6, 22]],
  [4, 64, 18, 2, [6, 26]],
  [5, 86, 24, 2, [6, 30]],
  [6, 108, 16, 4, [6, 34]],
];

function encodeMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || 'https://twitch.tv'));
  let spec = SPECS.find((s) => bytes.length + 2 <= s[1]);
  if (!spec) spec = SPECS[SPECS.length - 1];
  const [ver, dataCap, ecPerBlock, numBlocks, align] = spec;
  const maxBytes = dataCap - 2;
  const payload = bytes.slice(0, maxBytes);

  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  const remTerm = Math.min(4, dataCap * 8 - bits.length);
  pushBits(0, remTerm);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
    codewords.push(b);
  }
  const pads = [0xec, 0x11];
  for (let i = 0; codewords.length < dataCap; i++) codewords.push(pads[i % 2]);

  const blockSize = Math.floor(dataCap / numBlocks);
  const dataBlocks = [];
  const ecBlocks = [];
  for (let i = 0; i < numBlocks; i++) {
    const blk = codewords.slice(i * blockSize, (i + 1) * blockSize);
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecPerBlock));
  }
  const interleaved = [];
  for (let i = 0; i < blockSize; i++) for (const blk of dataBlocks) interleaved.push(blk[i]);
  for (let i = 0; i < ecPerBlock; i++) for (const ec of ecBlocks) interleaved.push(ec[i]);

  const size = ver * 4 + 17;
  const mat = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setFixed = (r, c, v) => {
    if (r >= 0 && c >= 0 && r < size && c < size) {
      mat[r][c] = v ? 1 : 0;
      reserved[r][c] = 1;
    }
  };
  const drawFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inBox && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFixed(r0 + r, c0 + c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let r = 0; r < align.length; r++) {
    for (let c = 0; c < align.length; c++) {
      const ar = align[r];
      const ac = align[c];
      if ((ar < 10 && ac < 10) || (ar < 10 && ac > size - 10) || (ar > size - 10 && ac < 10)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFixed(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }
  setFixed(4 * ver + 9, 8, 1);

  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
    if (i < 8) {
      reserved[8][size - 1 - i] = 1;
      if (i < 7) reserved[size - 1 - i][8] = 1;
    }
  }

  let bitIdx = 0;
  const totalBits = interleaved.length * 8;
  let up = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = right + dc;
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (interleaved[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        // Mask pattern 0: (r + c) % 2 === 0
        mat[r][c] = bit ^ (((r + c) % 2 === 0) ? 1 : 0);
      }
    }
    up = !up;
  }

  // Format info: EC level M (00), Mask 0 (000) -> BCH = 0, XOR 0x5412 = 0x5412
  const fmt = 0x5412;
  for (let i = 0; i < 6; i++) setFixed(i, 8, (fmt >> (14 - i)) & 1);
  setFixed(7, 8, (fmt >> 8) & 1);
  setFixed(8, 8, (fmt >> 7) & 1);
  setFixed(8, 7, (fmt >> 6) & 1);
  for (let i = 9; i < 15; i++) setFixed(8, 14 - i, (fmt >> (14 - i)) & 1);

  for (let i = 0; i < 7; i++) setFixed(size - 1 - i, 8, (fmt >> (14 - i)) & 1);
  for (let i = 7; i < 15; i++) setFixed(8, size - 15 + i, (fmt >> (14 - i)) & 1);

  return mat;
}

export function renderQrSvg(text, { size = 112 } = {}) {
  const mat = encodeMatrix(text);
  const n = mat.length;
  const pad = 2;
  const vb = n + pad * 2;
  let paths = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) {
        paths += `M${c + pad},${r + pad}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${vb} ${vb}" shape-rendering="crispEdges" role="img" aria-label="QR">
    <rect width="${vb}" height="${vb}" rx="2" fill="#ffffff"/>
    <path d="${paths}" fill="#0b0f14"/>
  </svg>`;
}
