import { test } from "node:test";
import assert from "node:assert/strict";

import { encodeQr, qrToSvg } from "../src/qr.js";

const EC_LEVEL_L = 1;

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

const at = (qr, r, c) => qr.modules[r * qr.size + c];

function readFormatInfo(qr) {
  const size = qr.size;
  let bits = 0;
  for (let i = 0; i < 15; i++) {
    let bit;
    if (i < 6) bit = at(qr, i, 8);
    else if (i < 8) bit = at(qr, i + 1, 8);
    else bit = at(qr, size - 15 + i, 8);
    if (bit) bits |= 1 << i;
  }
  return bits;
}

function readVersionInfo(qr) {
  const size = qr.size;
  let bits = 0;
  for (let i = 0; i < 18; i++) {
    const r = Math.floor(i / 3);
    const c = (i % 3) + size - 11;
    if (at(qr, r, c)) bits |= 1 << i;
  }
  return bits;
}

test("picks the smallest version that fits the payload", () => {
  const cases = [
    [1, 21],
    [17, 21],
    [18, 25],
    [100, 37],
    [145, 45],
    [192, 49],
    [230, 53],
    [271, 57]
  ];
  for (const [len, size] of cases) {
    assert.equal(encodeQr("x".repeat(len)).size, size, `len=${len}`);
  }
  assert.throws(() => encodeQr("x".repeat(272)), /内容过长/);
});

test("finder, separator, timing and dark module patterns are correct", () => {
  for (const len of [1, 40, 100, 200]) {
    const qr = encodeQr("x".repeat(len));
    const size = qr.size;

    for (const [row, col] of [
      [0, 0],
      [0, size - 7],
      [size - 7, 0]
    ]) {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const expected = r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
          assert.equal(Boolean(at(qr, row + r, col + c)), expected, `finder ${row},${col} @${r},${c}`);
        }
      }
    }

    for (let i = 8; i < size - 8; i++) {
      assert.equal(Boolean(at(qr, 6, i)), i % 2 === 0, "horizontal timing");
      assert.equal(Boolean(at(qr, i, 6)), i % 2 === 0, "vertical timing");
    }

    assert.equal(at(qr, size - 8, 8), 1, "dark module");
  }
});

test("format info decodes back to error-correction level L and the used mask", () => {
  const expected = new Map();
  for (let mask = 0; mask < 8; mask++) expected.set(bchFormat((EC_LEVEL_L << 3) | mask), mask);

  for (const len of [1, 25, 60, 120, 180, 240]) {
    const qr = encodeQr("y".repeat(len));
    const mask = expected.get(readFormatInfo(qr));
    assert.notEqual(mask, undefined, "format info must decode");
    assert.equal(mask, qr.mask, "format info mask must match the rendered mask");
  }
});

test("version info is present and correct for version >= 7", () => {
  for (const [len, version] of [
    [145, 7],
    [190, 8],
    [230, 9],
    [271, 10]
  ]) {
    const qr = encodeQr("z".repeat(len));
    assert.equal(qr.size, 17 + version * 4);
    const bits = readVersionInfo(qr);
    assert.equal(bits, bchVersion(version), `version info for v${version}`);

    // mirrored copy in the bottom-left corner must agree
    let mirrored = 0;
    for (let i = 0; i < 18; i++) {
      const c = Math.floor(i / 3);
      const r = (i % 3) + qr.size - 11;
      if (at(qr, r, c)) mirrored |= 1 << i;
    }
    assert.equal(mirrored, bits);
  }
});

test("output is deterministic and respects the pinned mask", () => {
  const a = encodeQr("deterministic payload");
  const b = encodeQr("deterministic payload");
  assert.deepEqual(Array.from(a.modules), Array.from(b.modules));

  for (let mask = 0; mask < 8; mask++) {
    const pinned = encodeQr("deterministic payload", { mask });
    assert.equal(pinned.mask, mask);
    assert.notDeepEqual(Array.from(pinned.modules), Array.from(encodeQr("deterministic payload", { mask: (mask + 1) % 8 }).modules));
  }
});

test("SVG output is self-contained and sized correctly", () => {
  const svg = qrToSvg("otpauth://totp/test?secret=JBSWY3DPEHPK3PXP", { scale: 4, margin: 2 });
  assert.ok(svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\""));
  assert.ok(!svg.includes("http://") || svg.indexOf("http://www.w3.org/2000/svg") === svg.lastIndexOf("http://"));
  assert.ok(svg.includes("shape-rendering=\"crispEdges\""));
  assert.ok(svg.endsWith("</svg>"));

  const size = encodeQr("otpauth://totp/test?secret=JBSWY3DPEHPK3PXP").size;
  const dim = (size + 4) * 4;
  assert.ok(svg.includes(`width="${dim}" height="${dim}"`));
});
