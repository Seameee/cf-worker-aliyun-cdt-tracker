// WebAuthn / Passkey support (registration + assertion) for Cloudflare Workers.
// Implements the subset of the spec a first-party RP needs: CBOR decoding of
// attestation objects, COSE -> JWK conversion, and signature verification.
// Attestation statements are intentionally not validated (we request
// `attestation: "none"`); the credential key itself is always verified.

const encoder = new TextEncoder();

// ---------------------------------------------------------------- base64url

export function b64uEncode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function b64uDecode(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = s + "=".repeat((4 - (s.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concat(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

// Accepts either raw bytes or the base64url strings the browser sends us.
function toBytes(value, field = "字段") {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string" && value.length > 0) return b64uDecode(value);
  throw new Error(`${field} 不是合法的二进制数据`);
}

async function sha256(data) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ------------------------------------------------------------------- CBOR

/**
 * Decodes one CBOR item. Returns [value, nextOffset].
 * Supports the major types used by WebAuthn: uint/negint, byte/text strings,
 * arrays, maps, tags and floats. Indefinite lengths are handled for strings,
 * arrays and maps.
 */
export function decodeCbor(bytes, offset = 0) {
  if (offset >= bytes.length) throw new Error("CBOR: 数据截断");
  const initial = bytes[offset];
  const major = initial >> 5;
  let additional = initial & 0x1f;
  let cursor = offset + 1;

  let value;
  if (additional < 24) {
    value = additional;
  } else if (additional === 24) {
    value = bytes[cursor];
    cursor += 1;
  } else if (additional === 25) {
    value = (bytes[cursor] << 8) | bytes[cursor + 1];
    cursor += 2;
  } else if (additional === 26) {
    value = ((bytes[cursor] << 24) | (bytes[cursor + 1] << 16) | (bytes[cursor + 2] << 8) | bytes[cursor + 3]) >>> 0;
    cursor += 4;
  } else if (additional === 27) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + cursor, 8);
    value = Number(view.getBigUint64(0, false));
    cursor += 8;
  } else if (additional === 31) {
    value = null; // indefinite length
  } else {
    throw new Error("CBOR: 保留的附加信息 " + additional);
  }

  switch (major) {
    case 0:
      return [value, cursor];
    case 1:
      return [-1 - value, cursor];
    case 2: {
      if (additional === 31) {
        const chunks = [];
        while (bytes[cursor] !== 0xff) {
          const [chunk, next] = decodeCbor(bytes, cursor);
          chunks.push(chunk);
          cursor = next;
        }
        return [concat(...chunks), cursor + 1];
      }
      return [bytes.subarray(cursor, cursor + value), cursor + value];
    }
    case 3: {
      if (additional === 31) {
        let text = "";
        while (bytes[cursor] !== 0xff) {
          const [chunk, next] = decodeCbor(bytes, cursor);
          text += new TextDecoder().decode(chunk);
          cursor = next;
        }
        return [text, cursor + 1];
      }
      return [new TextDecoder().decode(bytes.subarray(cursor, cursor + value)), cursor + value];
    }
    case 4: {
      const items = [];
      if (additional === 31) {
        while (bytes[cursor] !== 0xff) {
          const [item, next] = decodeCbor(bytes, cursor);
          items.push(item);
          cursor = next;
        }
        return [items, cursor + 1];
      }
      for (let i = 0; i < value; i++) {
        const [item, next] = decodeCbor(bytes, cursor);
        items.push(item);
        cursor = next;
      }
      return [items, cursor];
    }
    case 5: {
      const map = new Map();
      if (additional === 31) {
        while (bytes[cursor] !== 0xff) {
          const [k, nextKey] = decodeCbor(bytes, cursor);
          const [v, nextVal] = decodeCbor(bytes, nextKey);
          map.set(k, v);
          cursor = nextVal;
        }
        return [map, cursor + 1];
      }
      for (let i = 0; i < value; i++) {
        const [k, nextKey] = decodeCbor(bytes, cursor);
        const [v, nextVal] = decodeCbor(bytes, nextKey);
        map.set(k, v);
        cursor = nextVal;
      }
      return [map, cursor];
    }
    case 6: {
      const [, next] = decodeCbor(bytes, cursor); // drop tag, keep content
      return decodeCbor(bytes, next);
    }
    case 7: {
      if (additional === 20) return [false, cursor];
      if (additional === 21) return [true, cursor];
      if (additional === 22) return [null, cursor];
      if (additional === 23) return [undefined, cursor];
      if (additional === 25) return [0, cursor + 2];
      if (additional === 26) return [0, cursor + 4];
      if (additional === 27) return [0, cursor + 8];
      return [null, cursor];
    }
    default:
      throw new Error("CBOR: 未知主类型");
  }
}

// ---------------------------------------------------------------- COSE/JWK

// Only the algorithms this RP advertises are accepted, so a client cannot
// downgrade to a curve/algorithm combination we never asked for.
const COSE_ALGS = {
  "-7": { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256", kind: "EC" },
  "-257": { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", kind: "RSA" }
};

function coseToJwk(cose) {
  if (!(cose instanceof Map)) throw new Error("COSE: 公钥不是 CBOR map");
  const kty = cose.get(1);
  const alg = cose.get(3);
  const meta = COSE_ALGS[String(alg)];
  if (!meta) throw new Error(`COSE: 不接受该签名算法 (${alg})`);

  if (kty === 2) {
    if (meta.kind !== "EC") throw new Error("COSE: kty 与 alg 不一致");
    const crv = cose.get(-1);
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (crv !== 1) throw new Error("COSE: 只支持 P-256 曲线");
    if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) throw new Error("COSE: 缺少 EC 坐标");
    if (x.length !== 32 || y.length !== 32) throw new Error("COSE: EC 坐标长度异常");
    return {
      alg: Number(alg),
      keyParams: { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" },
      jwk: { kty: "EC", crv: "P-256", x: b64uEncode(x), y: b64uEncode(y), ext: true }
    };
  }

  if (kty === 3) {
    if (meta.kind !== "RSA") throw new Error("COSE: kty 与 alg 不一致");
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) throw new Error("COSE: 缺少 RSA 参数");
    if (n.length < 256) throw new Error("COSE: RSA 模长过短");
    return {
      alg: Number(alg),
      keyParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      jwk: { kty: "RSA", n: b64uEncode(n), e: b64uEncode(e), ext: true }
    };
  }

  throw new Error("COSE: 不支持的密钥类型 " + kty);
}

// --------------------------------------------------------- DER -> raw (ECDSA)
// WebCrypto expects IEEE-P1363 (r||s) but WebAuthn signatures are DER encoded.
function derToRaw(der, size) {
  if (!(der instanceof Uint8Array) || der.length < 8 || der.length > 2 * size + 8) {
    throw new Error("签名 DER 长度异常");
  }
  if (der[0] !== 0x30) throw new Error("签名 DER 格式错误");
  let offset = 2;
  if (der[1] & 0x80) {
    const lengthBytes = der[1] & 0x7f;
    if (lengthBytes === 0 || lengthBytes > 2) throw new Error("签名 DER 长度异常");
    offset = 2 + lengthBytes;
  }
  if (offset + 2 > der.length) throw new Error("签名 DER 截断");
  if (der[offset] !== 0x02) throw new Error("签名 DER 格式错误");
  const rLen = der[offset + 1];
  if (offset + 2 + rLen > der.length) throw new Error("签名 DER 截断");
  let r = der.subarray(offset + 2, offset + 2 + rLen);
  offset = offset + 2 + rLen;
  if (offset + 2 > der.length) throw new Error("签名 DER 截断");
  if (der[offset] !== 0x02) throw new Error("签名 DER 格式错误");
  const sLen = der[offset + 1];
  if (offset + 2 + sLen > der.length) throw new Error("签名 DER 截断");
  let s = der.subarray(offset + 2, offset + 2 + sLen);

  const raw = new Uint8Array(size * 2);
  const stripLeadingZeros = (buf) => {
    let i = 0;
    while (i < buf.length - 1 && buf[i] === 0) i++;
    return buf.subarray(i);
  };
  r = stripLeadingZeros(r);
  s = stripLeadingZeros(s);
  if (r.length > size || s.length > size) throw new Error("签名长度异常");
  raw.set(r, size - r.length);
  raw.set(s, size * 2 - s.length);
  return raw;
}

async function verifySignature({ keyParams, jwk, signature, data, alg }) {
  const key = await crypto.subtle.importKey("jwk", jwk, keyParams, false, ["verify"]);
  let sig = signature;
  if (keyParams.name === "ECDSA") {
    const size = keyParams.namedCurve === "P-256" ? 32 : keyParams.namedCurve === "P-384" ? 48 : 66;
    sig = derToRaw(signature, size);
  }
  let params = { name: keyParams.name };
  if (keyParams.name === "ECDSA") params = { name: "ECDSA", hash: keyParams.hash };
  if (keyParams.name === "RSA-PSS") params = { name: "RSA-PSS", saltLength: 32 };
  if (keyParams.name === "RSASSA-PKCS1-v1_5") params = { name: "RSASSA-PKCS1-v1_5" };
  void alg;
  return crypto.subtle.verify(params, key, sig, data);
}

// ------------------------------------------------------------- authData

function parseAuthData(authData) {
  if (authData.length < 37) throw new Error("authData 长度不足");
  const rpIdHash = authData.subarray(0, 32);
  const flags = authData[32];
  const signCount = new DataView(authData.buffer, authData.byteOffset + 33, 4).getUint32(0, false);
  const result = {
    rpIdHash,
    up: Boolean(flags & 0x01),
    uv: Boolean(flags & 0x04),
    be: Boolean(flags & 0x08),
    bs: Boolean(flags & 0x10),
    at: Boolean(flags & 0x40),
    ed: Boolean(flags & 0x80),
    signCount
  };
  if (result.at) {
    if (authData.length < 55) throw new Error("authData 缺少 attestedCredentialData");
    const aaguid = authData.subarray(37, 53);
    const credIdLen = (authData[53] << 8) | authData[54];
    const credId = authData.subarray(55, 55 + credIdLen);
    const [cose] = decodeCbor(authData, 55 + credIdLen);
    result.aaguid = aaguid;
    result.credentialId = credId;
    result.cose = cose;
  }
  return result;
}

function parseClientData(clientDataJSON) {
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(toBytes(clientDataJSON, "clientDataJSON")));
  } catch {
    throw new Error("clientDataJSON 不是合法 JSON");
  }
  return parsed;
}

// ------------------------------------------------------------- public API

export function expectedOrigin(url) {
  return `${url.protocol}//${url.host}`;
}

export function relyingPartyId(url) {
  return url.hostname;
}

/**
 * Verifies a registration (navigator.credentials.create) response.
 * @returns {{credentialId: string, jwk: object, keyParams: object, alg: number, signCount: number, transports: string[]}}
 */
export async function verifyRegistration({
  rpId,
  origin,
  challenge,
  clientDataJSON,
  attestationObject,
  transports,
  requireUserVerification = true
}) {
  const clientData = parseClientData(clientDataJSON);
  if (clientData.type !== "webauthn.create") throw new Error("clientData.type 不是 webauthn.create");
  if (clientData.challenge !== challenge) throw new Error("challenge 不匹配");
  if (clientData.origin !== origin) throw new Error("origin 不匹配");
  if (clientData.crossOrigin) throw new Error("不支持跨域注册");

  const [attestation] = decodeCbor(toBytes(attestationObject, "attestationObject"));
  if (!(attestation instanceof Map)) throw new Error("attestationObject 解析失败");
  const fmt = attestation.get("fmt");
  const authDataBytes = attestation.get("authData");
  if (!(authDataBytes instanceof Uint8Array)) throw new Error("attestationObject 缺少 authData");

  const authData = parseAuthData(authDataBytes);
  if (!authData.up) throw new Error("注册未完成用户在场验证 (UP)");
  if (requireUserVerification && !authData.uv) {
    throw new Error("注册未完成用户验证 (UV)，请使用支持 PIN / 生物识别的验证器");
  }
  if (!authData.at) throw new Error("authData 缺少凭证数据");
  if (!equalBytes(authData.rpIdHash, await sha256(encoder.encode(rpId)))) {
    throw new Error("rpIdHash 与当前域名不匹配（Passkey 只能在本域名下使用）");
  }

  const { jwk, keyParams, alg } = coseToJwk(authData.cose);
  // Fail fast: a key we cannot import is useless later.
  await crypto.subtle.importKey("jwk", jwk, keyParams, false, ["verify"]);

  return {
    credentialId: b64uEncode(authData.credentialId),
    jwk,
    keyParams,
    alg,
    signCount: authData.signCount,
    aaguid: b64uEncode(authData.aaguid || new Uint8Array(16)),
    transports: Array.isArray(transports) ? transports.filter((t) => typeof t === "string").slice(0, 4) : [],
    fmt: String(fmt || "none"),
    backupEligible: authData.be,
    backupState: authData.bs
  };
}

/**
 * Verifies an assertion (navigator.credentials.get) response.
 * @returns {{signCount: number, userVerified: boolean}}
 */
export async function verifyAssertion({
  rpId,
  origin,
  challenge,
  clientDataJSON,
  authenticatorData,
  signature,
  jwk,
  keyParams,
  storedSignCount = 0,
  requireUserVerification = true
}) {
  const clientData = parseClientData(clientDataJSON);
  if (clientData.type !== "webauthn.get") throw new Error("clientData.type 不是 webauthn.get");
  if (clientData.challenge !== challenge) throw new Error("challenge 不匹配");
  if (clientData.origin !== origin) throw new Error("origin 不匹配");
  if (clientData.crossOrigin) throw new Error("不支持跨域认证");

  const authDataBytes = toBytes(authenticatorData, "authenticatorData");
  const authData = parseAuthData(authDataBytes);
  if (!authData.up) throw new Error("认证未完成用户在场验证 (UP)");
  if (requireUserVerification && !authData.uv) {
    throw new Error("认证未完成用户验证 (UV)，请启用设备的屏幕锁 / 指纹 / PIN");
  }
  if (!equalBytes(authData.rpIdHash, await sha256(encoder.encode(rpId)))) {
    throw new Error("rpIdHash 与当前域名不匹配");
  }

  const clientDataHash = await sha256(toBytes(clientDataJSON, "clientDataJSON"));
  const signed = concat(toBytes(authenticatorData, "authenticatorData"), clientDataHash);
  const ok = await verifySignature({ keyParams, jwk, signature: toBytes(signature, "signature"), data: signed, alg: 0 });
  if (!ok) throw new Error("Passkey 签名校验失败");

  // Once an authenticator has proven it maintains a counter, a zero or repeated
  // value means the credential may have been cloned (syncable passkeys legitimately
  // always report 0, so a stored 0 stays permissive).
  if (storedSignCount > 0 && authData.signCount <= storedSignCount) {
    throw new Error("检测到 Passkey 签名计数器回退，凭据可能已被克隆");
  }

  return { signCount: authData.signCount, userVerified: authData.uv };
}

export function randomChallenge(bytes = 32) {
  return b64uEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Decodes and parses the clientDataJSON the browser sent us. */
export function readClientData(clientDataJSON) {
  return parseClientData(clientDataJSON);
}
