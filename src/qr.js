// Minimal QR Code encoder (byte mode, error correction level L, versions 1-10).
// Written from the ISO/IEC 18004 tables so the dashboard can render an enrolment
// QR code inline without any third-party script or CDN dependency.

const EC_LEVEL_L = 1; // format-info bits for level L are 0b01

// index = version - 1
// [totalCodewords, ecCodewordsPerBlock, [[blocksInGroup, dataCodewordsPerBlock], ...], alignmentCenters]
const VERSION_TABLE = [
  [26, 7, [[1, 19]], []],
  [44, 10, [[1, 34]], [6, 18]],
  [70, 15, [[1, 55]], [6, 22]],
  [100, 20, [[1, 80]], [6, 26]],
  [134, 26, [[1, 108]], [6, 30]],
  [172, 18, [[2, 68]], [6, 34]],
  [196, 20, [[2, 78]], [6, 22, 38]],
  [242, 24, [[2, 97]], [6, 24, 42]],
  [292, 30, [[2, 116]], [6, 26, 46]],
  [346, 18, [[2, 68], [2, 69]], [6, 28, 50]]
];

const MODE_BYTE = 0b0100;

// GF(256) tables, primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function generatorPoly(degree) {
  let poly = [1]; // ascending degree
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j + 1] ^= poly[j]; // x * poly
      next[j] ^= gfMul(poly[j], GF_EXP[i]); // a^i * poly
    }
    poly = next;
  }
  // descending order, leading coefficient (always 1) dropped
  return poly.slice(0, degree).reverse();
}

function rsRemainder(data, ecLength) {
  const gen = generatorPoly(ecLength);
  const res = new Uint8Array(ecLength);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecLength - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLength; j++) res[j] ^= gfMul(gen[j], factor);
    }
  }
  return res;
}

function utf8Bytes(text) {
  return new TextEncoder().encode(String(text));
}

function pickVersion(byteLength) {
  for (let v = 1; v <= VERSION_TABLE.length; v++) {
    const [, , groups] = VERSION_TABLE[v - 1];
    const dataCodewords = groups.reduce((sum, [blocks, perBlock]) => sum + blocks * perBlock, 0);
    const lengthBits = v <= 9 ? 8 : 16;
    const needed = 4 + lengthBits + byteLength * 8;
    if (needed <= dataCodewords * 8) return v;
  }
  throw new Error("内容过长，无法生成二维码");
}

function buildCodewords(bytes, version) {
  const [, ecPerBlock, groups] = VERSION_TABLE[version - 1];
  const dataCodewords = groups.reduce((sum, [blocks, perBlock]) => sum + blocks * perBlock, 0);
  const capacityBits = dataCodewords * 8;
  const lengthBits = version <= 9 ? 8 : 16;

  // --- bit stream: mode + length + payload + terminator + byte padding
  const bits = [];
  const pushBits = (value, count) => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  pushBits(MODE_BYTE, 4);
  pushBits(bytes.length, lengthBits);
  for (const b of bytes) pushBits(b, 8);

  const remaining = capacityBits - bits.length;
  pushBits(0, Math.min(4, remaining));
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(dataCodewords);
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
    data[i / 8] = byte;
  }
  const PAD = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCodewords; i++, p++) data[i] = PAD[p % 2];

  // --- split into blocks, add error correction, interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, perBlock] of groups) {
    for (let i = 0; i < count; i++) {
      const chunk = data.subarray(offset, offset + perBlock);
      offset += perBlock;
      dataBlocks.push(chunk);
      ecBlocks.push(rsRemainder(chunk, ecPerBlock));
    }
  }
  const maxData = Math.max(...dataBlocks.map((b) => b.length));
  const out = [];
  for (let i = 0; i < maxData; i++) {
    for (const block of dataBlocks) if (i < block.length) out.push(block[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const block of ecBlocks) out.push(block[i]);
  }
  return new Uint8Array(out);
}

function bchFormat(bits) {
  let value = bits << 10;
  for (let i = 14; i >= 10; i--) {
    if ((value >>> i) & 1) value ^= 0x537 << (i - 10);
  }
  return ((bits << 10) | value) ^ 0x5412;
}

function bchVersion(version) {
  let value = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((value >>> i) & 1) value ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | value;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r * c) % 3) + ((r + c) % 2)) % 2 === 0
];

function createMatrix(size) {
  const modules = new Int8Array(size * size).fill(-1);
  return {
    size,
    get: (r, c) => modules[r * size + c],
    set: (r, c, v) => {
      modules[r * size + c] = v ? 1 : 0;
    },
    raw: modules
  };
}

function drawFunctionPatterns(m, version) {
  const size = m.size;
  // finder patterns + separators
  const finder = (row, col) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = row + r;
        const cc = col + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const inRing = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inRing && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        m.set(rr, cc, dark);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  // alignment patterns (drawn before the timing patterns: a couple of them overlap
  // the timing rows and must win, the standard lets the timing pattern skip them)
  const centers = VERSION_TABLE[version - 1][3];
  for (const row of centers) {
    for (const col of centers) {
      if (m.get(row, col) !== -1) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          m.set(row + r, col + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }
  }

  // timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (m.get(6, i) === -1) m.set(6, i, i % 2 === 0);
    if (m.get(i, 6) === -1) m.set(i, 6, i % 2 === 0);
  }

  // reserve format-info areas + dark module
  for (let i = 0; i < 9; i++) {
    if (m.get(8, i) === -1) m.set(8, i, 0);
    if (m.get(i, 8) === -1) m.set(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    if (m.get(8, size - 1 - i) === -1) m.set(8, size - 1 - i, 0);
    if (m.get(size - 1 - i, 8) === -1) m.set(size - 1 - i, 8, 0);
  }
  m.set(size - 8, 8, 1);

  // reserve version-info areas
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const r = Math.floor(i / 3);
      const c = (i % 3) + size - 11;
      if (m.get(r, c) === -1) m.set(r, c, 0);
      if (m.get(c, r) === -1) m.set(c, r, 0);
    }
  }
}

function placeData(m, codewords, mask) {
  const size = m.size;
  let byteIndex = 0;
  let bitIndex = 7;
  let row = size - 1;
  let direction = -1;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let c = 0; c < 2; c++) {
        const cc = col - c;
        if (m.get(row, cc) !== -1) continue;
        let dark = 0;
        if (byteIndex < codewords.length) dark = (codewords[byteIndex] >>> bitIndex) & 1;
        if (MASKS[mask](row, cc)) dark ^= 1;
        m.set(row, cc, dark);
        bitIndex--;
        if (bitIndex < 0) {
          byteIndex++;
          bitIndex = 7;
        }
      }
      row += direction;
      if (row < 0 || row >= size) {
        row -= direction;
        direction = -direction;
        break;
      }
    }
  }
}

function drawFormatInfo(m, mask) {
  const size = m.size;
  const bits = bchFormat((EC_LEVEL_L << 3) | mask);
  for (let i = 0; i < 15; i++) {
    const bit = (bits >>> i) & 1;
    // vertical strip next to the top-left finder
    if (i < 6) m.set(i, 8, bit);
    else if (i < 8) m.set(i + 1, 8, bit);
    else m.set(size - 15 + i, 8, bit);
    // horizontal strip
    if (i < 8) m.set(8, size - 1 - i, bit);
    else if (i === 8) m.set(8, 7, bit);
    else m.set(8, 14 - i, bit);
  }
  m.set(size - 8, 8, 1); // dark module
}

function drawVersionInfo(m, version) {
  if (version < 7) return;
  const size = m.size;
  const bits = bchVersion(version);
  for (let i = 0; i < 18; i++) {
    const bit = (bits >>> i) & 1;
    const r = Math.floor(i / 3);
    const c = (i % 3) + size - 11;
    m.set(r, c, bit);
    m.set(c, r, bit);
  }
}

function penalty(m) {
  const size = m.size;
  let score = 0;

  // rule 1: runs of five or more identical modules
  for (let i = 0; i < size; i++) {
    for (const horizontal of [true, false]) {
      let run = 1;
      let prev = -1;
      for (let j = 0; j < size; j++) {
        const v = horizontal ? m.get(i, j) : m.get(j, i);
        if (v === prev) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          prev = v;
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
  }

  // rule 2: 2x2 blocks of the same colour
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m.get(r, c);
      if (v === m.get(r, c + 1) && v === m.get(r + 1, c) && v === m.get(r + 1, c + 1)) score += 3;
    }
  }

  // rule 3: finder-like 1:1:3:1:1 patterns with a light border
  const PATTERNS = [
    [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0],
    [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
  ];
  for (let i = 0; i < size; i++) {
    for (let j = 0; j <= size - 11; j++) {
      for (const pattern of PATTERNS) {
        let horizontalMatch = true;
        let verticalMatch = true;
        for (let k = 0; k < 11; k++) {
          if (m.get(i, j + k) !== pattern[k]) horizontalMatch = false;
          if (m.get(j + k, i) !== pattern[k]) verticalMatch = false;
        }
        if (horizontalMatch) score += 40;
        if (verticalMatch) score += 40;
      }
    }
  }

  // rule 4: dark/light balance
  let dark = 0;
  for (let i = 0; i < size * size; i++) if (m.raw[i] === 1) dark++;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

/**
 * Encodes text into a QR matrix.
 * @param {string} text
 * @param {{ mask?: number }} [options] pin the mask pattern (used by the test suite)
 * @returns {{ size: number, modules: Uint8Array, mask: number }}
 */
export function encodeQr(text, { mask: forcedMask } = {}) {
  const bytes = utf8Bytes(text);
  const version = pickVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const size = 17 + version * 4;

  const render = (mask) => {
    const m = createMatrix(size);
    drawFunctionPatterns(m, version);
    placeData(m, codewords, mask);
    drawFormatInfo(m, mask);
    drawVersionInfo(m, version);
    return m;
  };

  if (Number.isInteger(forcedMask) && forcedMask >= 0 && forcedMask < 8) {
    const m = render(forcedMask);
    return { size, modules: Uint8Array.from(m.raw), mask: forcedMask };
  }

  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const m = render(mask);
    const score = penalty(m);
    if (!best || score < best.score) best = { score, mask, modules: Uint8Array.from(m.raw) };
  }
  return { size, modules: best.modules, mask: best.mask };
}

/** Renders the QR matrix as an inline SVG string (no external assets). */
export function qrToSvg(text, { scale = 6, margin = 2, dark = "#0f172a", light = "#ffffff" } = {}) {
  const { size, modules } = encodeQr(text);
  const dim = (size + margin * 2) * scale;
  let path = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c] !== 1) continue;
      path += `M${(c + margin) * scale} ${(r + margin) * scale}h${scale}v${scale}h-${scale}z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="TOTP 绑定二维码">` +
    `<rect width="${dim}" height="${dim}" fill="${light}"/>` +
    `<path d="${path}" fill="${dark}"/></svg>`
  );
}
