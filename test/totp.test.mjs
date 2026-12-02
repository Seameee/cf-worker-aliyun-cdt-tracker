import { test } from "node:test";
import assert from "node:assert/strict";

import {
  base32Encode,
  base32Decode,
  hotp,
  totpAt,
  verifyTotp,
  generateTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
  buildOtpAuthUri,
  RECOVERY_CODE_COUNT
} from "../src/totp.js";

// RFC 6238 Appendix B test vectors (SHA-1, secret "12345678901234567890").
const RFC_SECRET = base32Encode(new TextEncoder().encode("12345678901234567890"));

test("base32 encode/decode round-trips", () => {
  assert.equal(RFC_SECRET, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  // lower case, spaces and dashes are tolerated (what users paste)
  assert.deepEqual(base32Decode("gezd gnbv-gy3t"), base32Decode("GEZDGNBVGY3T"));
  assert.throws(() => base32Decode("!!!!"));
});

test("HOTP/TOTP matches the RFC 6238 vectors (6 and 8 digits)", async () => {
  const vectors = [
    [59, "287082", "94287082"],
    [1111111109, "081804", "07081804"],
    [1111111111, "050471", "14050471"],
    [1234567890, "005924", "89005924"],
    [2000000000, "279037", "69279037"],
    [20000000000, "353130", "65353130"]
  ];
  for (const [t, six, eight] of vectors) {
    assert.equal(await totpAt(RFC_SECRET, t), six, `T=${t}`);
    assert.equal(await totpAt(RFC_SECRET, t, { digits: 8 }), eight, `T=${t} (8 digits)`);
  }
  const bytes = base32Decode(RFC_SECRET);
  assert.equal(await hotp(bytes, Math.floor(1111111109 / 30)), "081804");
});

test("verifyTotp honours the +/-1 window and rejects everything else", async () => {
  const now = 1700000000;
  const code = await totpAt(RFC_SECRET, now);
  assert.equal((await verifyTotp(RFC_SECRET, code, { at: now })).valid, true);
  assert.equal((await verifyTotp(RFC_SECRET, code, { at: now + 30 })).valid, true);
  assert.equal((await verifyTotp(RFC_SECRET, code, { at: now - 30 })).valid, true);
  assert.equal((await verifyTotp(RFC_SECRET, code, { at: now + 60 })).valid, false);
  assert.equal((await verifyTotp(RFC_SECRET, "12345", { at: now })).valid, false);
  assert.equal((await verifyTotp(RFC_SECRET, "abcdef", { at: now })).valid, false);
  assert.equal((await verifyTotp(RFC_SECRET, "", { at: now })).valid, false);

  // the returned step lets callers implement replay protection
  const result = await verifyTotp(RFC_SECRET, code, { at: now });
  assert.equal(result.step, Math.floor(now / 30));
});

test("generateTotpSecret produces 160-bit base32 secrets", () => {
  const a = generateTotpSecret();
  const b = generateTotpSecret();
  assert.equal(a.length, 32);
  assert.match(a, /^[A-Z2-7]{32}$/);
  assert.notEqual(a, b);
  assert.equal(base32Decode(a).length, 20);
});

test("otpauth URI carries the parameters authenticator apps expect", () => {
  const uri = buildOtpAuthUri({ secret: RFC_SECRET, account: "admin", issuer: "Aliyun CDT Tracker" });
  assert.ok(uri.startsWith("otpauth://totp/Aliyun%20CDT%20Tracker%3Aadmin?"));
  const params = new URL(uri).searchParams;
  assert.equal(params.get("secret"), RFC_SECRET);
  assert.equal(params.get("issuer"), "Aliyun CDT Tracker");
  assert.equal(params.get("algorithm"), "SHA1");
  assert.equal(params.get("digits"), "6");
  assert.equal(params.get("period"), "30");
});

test("recovery codes are unique, well formed and hash consistently", async () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, RECOVERY_CODE_COUNT);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) assert.match(code, /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);

  const normalized = normalizeRecoveryCode(codes[0]);
  assert.equal(normalized.length, 16);
  assert.equal(normalizeRecoveryCode(codes[0].toLowerCase()), normalized);
  assert.equal(normalizeRecoveryCode(codes[0].replace(/-/g, " ")), normalized);

  const hash = await hashRecoveryCode(codes[0]);
  assert.equal(hash.length, 64);
  assert.equal(await hashRecoveryCode(codes[0].toLowerCase()), hash);
  assert.equal(await hashRecoveryCode(codes[1]), (await hashRecoveryCode(codes[1])));
  assert.notEqual(await hashRecoveryCode(codes[1]), hash);
});
