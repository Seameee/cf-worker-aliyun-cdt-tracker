// Web Crypto utilities for Cloudflare Workers:
// - PBKDF2-SHA256 password hashing
// - AES-GCM-256 secret encryption (master key stored in KV or derived from env)
// - HMAC-SHA256 stateless signed session cookies

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const PBKDF2_ITERATIONS = 100000;
const SESSION_TTL_SECONDS = 7 * 24 * 3600;

export function toBase64(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

export function fromBase64(str) {
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function toBase64Url(bytes) {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  return fromBase64(padded);
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// Constant-time comparison for secrets that arrive as strings (API tokens).
export function timingSafeStringEqual(a, b) {
  const x = encoder.encode(String(a ?? ""));
  const y = encoder.encode(String(b ?? ""));
  if (x.length !== y.length) return false;
  return timingSafeEqual(x, y);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || "").split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
    const iterations = Number(parts[1]);
    const salt = fromBase64(parts[2]);
    const expected = fromBase64(parts[3]);
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      keyMaterial,
      256
    );
    return timingSafeEqual(expected, new Uint8Array(bits));
  } catch {
    return false;
  }
}

export async function getOrCreateMasterKeyBytes(env) {
  if (env.MASTER_KEY) {
    const raw = await crypto.subtle.digest("SHA-256", encoder.encode(String(env.MASTER_KEY)));
    return new Uint8Array(raw);
  }
  if (!env.STATE) {
    throw new Error("KV namespace STATE is not bound");
  }
  const existing = await env.STATE.get("sys:master_key");
  if (existing) {
    return fromBase64(existing);
  }
  const generated = crypto.getRandomValues(new Uint8Array(32));
  await env.STATE.put("sys:master_key", toBase64(generated));
  return generated;
}

export async function encryptSecret(env, plaintext) {
  if (!plaintext) return "";
  const keyBytes = await getOrCreateMasterKeyBytes(env);
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(plaintext));
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ct), iv.length);
  return `v1:${toBase64(combined)}`;
}

export async function decryptSecret(env, stored) {
  if (!stored) return "";
  if (!String(stored).startsWith("v1:")) return String(stored);
  const keyBytes = await getOrCreateMasterKeyBytes(env);
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const raw = fromBase64(String(stored).slice(3));
  const iv = raw.slice(0, 12);
  const ct = raw.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return decoder.decode(pt);
}

export function maskSecret(value) {
  const s = String(value || "");
  if (!s) return "";
  if (s.length <= 8) return "*".repeat(s.length);
  return `${s.slice(0, 4)}******${s.slice(-4)}`;
}

async function signHmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, dataBytes);
  return new Uint8Array(sig);
}

export async function issueSessionToken(env, username, epoch = 0) {
  const keyBytes = await getOrCreateMasterKeyBytes(env);
  const payload = JSON.stringify({
    u: username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    e: Number(epoch || 0)
  });
  const payloadBytes = encoder.encode(payload);
  const sig = await signHmacSha256(keyBytes, payloadBytes);
  return `${toBase64Url(payloadBytes)}.${toBase64Url(sig)}`;
}

export async function verifySessionToken(env, token, expectedEpoch = 0) {
  if (!token || !token.includes(".")) return null;
  try {
    const [bodyB64, sigB64] = token.split(".", 2);
    const payloadBytes = fromBase64Url(bodyB64);
    const sigBytes = fromBase64Url(sigB64);
    const keyBytes = await getOrCreateMasterKeyBytes(env);
    const expectedSig = await signHmacSha256(keyBytes, payloadBytes);
    if (!timingSafeEqual(sigBytes, expectedSig)) return null;
    const data = JSON.parse(decoder.decode(payloadBytes));
    if (!data || typeof data.u !== "string") return null;
    if (Number(data.exp || 0) < Math.floor(Date.now() / 1000)) return null;
    if (Number(data.e || 0) !== Number(expectedEpoch || 0)) return null;
    return data.u;
  } catch {
    return null;
  }
}

// Short-lived, signed, purpose-scoped tokens (MFA step-up, pending login, WebAuthn
// challenges). Signed with a domain-separated HMAC so a token can never be replayed
// as a session cookie or in another flow.
const TOKEN_DOMAIN = "cdt-token-v1:";

function concatBytes(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export async function issueSignedPayload(env, payload, ttlSeconds) {
  const keyBytes = await getOrCreateMasterKeyBytes(env);
  const body = JSON.stringify({
    ...payload,
    exp: Math.floor(Date.now() / 1000) + Math.max(30, Number(ttlSeconds) || 300)
  });
  const bodyBytes = encoder.encode(body);
  const sig = await signHmacSha256(keyBytes, concatBytes(encoder.encode(TOKEN_DOMAIN), bodyBytes));
  return `${toBase64Url(bodyBytes)}.${toBase64Url(sig)}`;
}

export async function verifySignedPayload(env, token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  try {
    const [bodyB64, sigB64] = token.split(".", 2);
    const bodyBytes = fromBase64Url(bodyB64);
    const sigBytes = fromBase64Url(sigB64);
    const keyBytes = await getOrCreateMasterKeyBytes(env);
    const expected = await signHmacSha256(keyBytes, concatBytes(encoder.encode(TOKEN_DOMAIN), bodyBytes));
    if (!timingSafeEqual(sigBytes, expected)) return null;
    const data = JSON.parse(decoder.decode(bodyBytes));
    if (!data || typeof data !== "object") return null;
    if (Number(data.exp || 0) < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return "";
}

export function buildSessionCookie(token, { secure = true, maxAge = SESSION_TTL_SECONDS } = {}) {
  const attrs = [
    `cdt_session=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}
