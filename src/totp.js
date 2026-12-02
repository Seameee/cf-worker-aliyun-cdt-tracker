// TOTP (RFC 6238) + single-use recovery codes.
// Zero dependencies: Web Crypto only, so the same code runs in Workers and Node.

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW = 1;
export const RECOVERY_CODE_COUNT = 10;

const encoder = new TextEncoder();

export function base32Encode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < arr.length; i++) {
    buffer = (buffer << 8) | arr[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str || "")
    .toUpperCase()
    .replace(/[\s\-_=]/g, "");
  let buffer = 0;
  let bits = 0;
  const out = [];
  for (const ch of clean) {
    const val = BASE32_ALPHABET.indexOf(ch);
    if (val === -1) throw new Error("非法的 Base32 字符");
    buffer = (buffer << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function generateTotpSecret(byteLength = 20) {
  return base32Encode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

function counterBytes(counter) {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setBigUint64(0, BigInt(counter), false);
  return new Uint8Array(buf);
}

export async function hotp(secretBytes, counter, digits = TOTP_DIGITS) {
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counterBytes(counter)));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary =
    ((mac[offset] & 0x7f) << 24) |
    ((mac[offset + 1] & 0xff) << 16) |
    ((mac[offset + 2] & 0xff) << 8) |
    (mac[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export async function totpAt(secret, seconds, { step = TOTP_STEP_SECONDS, digits = TOTP_DIGITS } = {}) {
  const bytes = typeof secret === "string" ? base32Decode(secret) : secret;
  return hotp(bytes, Math.floor(seconds / step), digits);
}

function safeEqual(a, b) {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

export function currentStep(seconds, step = TOTP_STEP_SECONDS) {
  return Math.floor(seconds / step);
}

// Verifies a 6-digit code within +/- `window` steps.
// Returns { valid, step } so the caller can persist `step` for replay protection.
export async function verifyTotp(
  secret,
  code,
  { at = Math.floor(Date.now() / 1000), window = TOTP_WINDOW, digits = TOTP_DIGITS, step = TOTP_STEP_SECONDS } = {}
) {
  const normalized = String(code || "").replace(/\s/g, "");
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return { valid: false, step: 0 };
  const bytes = typeof secret === "string" ? base32Decode(secret) : secret;
  const base = Math.floor(at / step);
  for (let drift = -window; drift <= window; drift++) {
    const candidate = base + drift;
    if (candidate < 0) continue;
    if (safeEqual(await hotp(bytes, candidate, digits), normalized)) {
      return { valid: true, step: candidate };
    }
  }
  return { valid: false, step: 0 };
}

export function buildOtpAuthUri({ secret, account = "admin", issuer = "Aliyun CDT Tracker" }) {
  const label = `${issuer}:${account}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS)
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

export function formatSecretGrouped(secret) {
  return String(secret || "").replace(/(.{4})/g, "$1 ").trim();
}

// --- Recovery codes ---
// 80 bits of entropy per code, formatted XXXX-XXXX-XXXX-XXXX.
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const raw = base32Encode(crypto.getRandomValues(new Uint8Array(10))).slice(0, 16);
    codes.push(raw.match(/.{4}/g).join("-"));
  }
  return codes;
}

export function normalizeRecoveryCode(code) {
  return String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export async function hashRecoveryCode(code) {
  const normalized = normalizeRecoveryCode(code);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`cdt-recovery:${normalized}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
