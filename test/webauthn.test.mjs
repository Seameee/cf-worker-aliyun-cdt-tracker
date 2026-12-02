import { test } from "node:test";
import assert from "node:assert/strict";

import {
  b64uEncode,
  b64uDecode,
  decodeCbor,
  verifyRegistration,
  verifyAssertion,
  readClientData
} from "../src/webauthn.js";

const enc = new TextEncoder();
const RP_ID = "panel.example.workers.dev";
const ORIGIN = "https://panel.example.workers.dev";

// --- minimal CBOR writer, only what a fake authenticator needs ---
const head = (major, n) => {
  if (n < 24) return Uint8Array.from([(major << 5) | n]);
  if (n < 256) return Uint8Array.from([(major << 5) | 24, n]);
  return Uint8Array.from([(major << 5) | 25, n >> 8, n & 0xff]);
};
const cat = (...parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
};
const cborText = (s) => cat(head(3, enc.encode(s).length), enc.encode(s));
const cborBytes = (b) => cat(head(2, b.length), b);
const cborInt = (i) => (i >= 0 ? head(0, i) : head(1, -1 - i));

function derInt(bytes) {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  let value = bytes.subarray(i);
  if (value[0] & 0x80) value = cat(Uint8Array.from([0]), value);
  return cat(Uint8Array.from([0x02, value.length]), value);
}

function rawToDer(raw) {
  const half = raw.length / 2;
  const seq = cat(derInt(raw.subarray(0, half)), derInt(raw.subarray(half)));
  return cat(Uint8Array.from([0x30, seq.length]), seq);
}

async function makeAuthenticator({ signCount = 0, flags = 0x45 } = {}) {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify"
  ]);
  const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const cose = cat(
    Uint8Array.from([0xa5]),
    cborInt(1),
    cborInt(2),
    cborInt(3),
    cborInt(-7),
    cborInt(-1),
    cborInt(1),
    cborInt(-2),
    cborBytes(b64uDecode(jwk.x)),
    cborInt(-3),
    cborBytes(b64uDecode(jwk.y))
  );
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const rpIdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(RP_ID)));
  const authData = cat(
    rpIdHash,
    Uint8Array.from([flags]),
    Uint8Array.from([(signCount >>> 24) & 0xff, (signCount >>> 16) & 0xff, (signCount >>> 8) & 0xff, signCount & 0xff]),
    new Uint8Array(16),
    Uint8Array.from([0, credentialId.length]),
    credentialId,
    cose
  );
  return { keyPair, jwk, credentialId, rpIdHash, authData };
}

function registrationAttestation(authData) {
  return cat(
    Uint8Array.from([0xa3]),
    cborText("fmt"),
    cborText("none"),
    cborText("attStmt"),
    Uint8Array.from([0xa0]),
    cborText("authData"),
    cborBytes(authData)
  );
}

const clientData = (type, challenge, origin = ORIGIN, extra = {}) =>
  enc.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...extra }));

test("decodeCbor handles the WebAuthn structures", () => {
  const value = cat(
    Uint8Array.from([0xa2]),
    cborText("fmt"),
    cborText("none"),
    cborInt(-7),
    cborBytes(Uint8Array.from([1, 2, 3]))
  );
  const [map] = decodeCbor(value);
  assert.ok(map instanceof Map);
  assert.equal(map.get("fmt"), "none");
  assert.deepEqual(Array.from(map.get(-7)), [1, 2, 3]);

  const [arr] = decodeCbor(cat(Uint8Array.from([0x83]), cborInt(1), cborInt(2), cborInt(3)));
  assert.deepEqual(arr, [1, 2, 3]);

  assert.throws(() => decodeCbor(new Uint8Array([0xa2, 0x01])), /截断/);
});

test("base64url round-trips without padding characters", () => {
  const bytes = crypto.getRandomValues(new Uint8Array(37));
  const encoded = b64uEncode(bytes);
  assert.ok(!/[+/=]/.test(encoded));
  assert.deepEqual(b64uDecode(encoded), bytes);
  assert.deepEqual(b64uDecode(b64uEncode(Uint8Array.from([0, 255]))), Uint8Array.from([0, 255]));
});

test("registration verifies and yields a usable credential key", async () => {
  const auth = await makeAuthenticator();
  const challenge = "reg-challenge-1";
  const cd = clientData("webauthn.create", challenge);

  const result = await verifyRegistration({
    rpId: RP_ID,
    origin: ORIGIN,
    challenge,
    clientDataJSON: b64uEncode(cd),
    attestationObject: b64uEncode(registrationAttestation(auth.authData)),
    transports: ["internal", "hybrid"]
  });

  assert.equal(result.credentialId, b64uEncode(auth.credentialId));
  assert.equal(result.alg, -7);
  assert.equal(result.jwk.crv, "P-256");
  assert.equal(result.jwk.x, auth.jwk.x);
  assert.equal(result.jwk.y, auth.jwk.y);
  assert.deepEqual(result.transports, ["internal", "hybrid"]);
});

test("registration rejects tampering and wrong domains", async () => {
  const auth = await makeAuthenticator();
  const challenge = "reg-challenge-2";
  const attestationObject = b64uEncode(registrationAttestation(auth.authData));
  const base = {
    rpId: RP_ID,
    origin: ORIGIN,
    challenge,
    clientDataJSON: b64uEncode(clientData("webauthn.create", challenge)),
    attestationObject
  };

  await assert.rejects(verifyRegistration({ ...base, challenge: "other" }), /challenge/);
  await assert.rejects(verifyRegistration({ ...base, origin: "https://evil.example" }), /origin/);
  await assert.rejects(verifyRegistration({ ...base, rpId: "evil.workers.dev" }), /rpIdHash/);
  await assert.rejects(
    verifyRegistration({ ...base, clientDataJSON: b64uEncode(clientData("webauthn.get", challenge)) }),
    /webauthn.create/
  );
  await assert.rejects(
    verifyRegistration({ ...base, clientDataJSON: b64uEncode(Uint8Array.from([1, 2, 3])) }),
    /JSON/
  );
});

test("assertion verifies the signature over authData||clientDataHash", async () => {
  const auth = await makeAuthenticator({ flags: 0x05 });
  const challenge = "auth-challenge-1";
  const cd = clientData("webauthn.get", challenge);
  const cdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", cd));
  const assertionData = cat(auth.rpIdHash, Uint8Array.from([0x05]), Uint8Array.from([0, 0, 0, 1]));
  const rawSignature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, auth.keyPair.privateKey, cat(assertionData, cdHash))
  );

  const result = await verifyAssertion({
    rpId: RP_ID,
    origin: ORIGIN,
    challenge,
    clientDataJSON: b64uEncode(cd),
    authenticatorData: assertionData,
    signature: rawToDer(rawSignature),
    jwk: auth.jwk,
    keyParams: { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" },
    storedSignCount: 0
  });
  assert.equal(result.signCount, 1);
  assert.equal(result.userVerified, true);
});

test("assertion rejects replay-ish and forged responses", async () => {
  const auth = await makeAuthenticator({ flags: 0x05 });
  const challenge = "auth-challenge-2";
  const cd = clientData("webauthn.get", challenge);
  const cdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", cd));
  const assertionData = cat(auth.rpIdHash, Uint8Array.from([0x05]), Uint8Array.from([0, 0, 0, 2]));
  const signature = rawToDer(
    new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, auth.keyPair.privateKey, cat(assertionData, cdHash))
    )
  );
  const base = {
    rpId: RP_ID,
    origin: ORIGIN,
    challenge,
    clientDataJSON: b64uEncode(cd),
    authenticatorData: assertionData,
    signature,
    jwk: auth.jwk,
    keyParams: { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" }
  };

  // tampered signature
  const bad = Uint8Array.from(signature);
  bad[bad.length - 1] ^= 0xff;
  await assert.rejects(verifyAssertion({ ...base, signature: bad }), /签名/);

  // tampered authenticator data (signature no longer covers it)
  const tampered = cat(auth.rpIdHash, Uint8Array.from([0x05]), Uint8Array.from([0, 0, 0, 3]));
  await assert.rejects(verifyAssertion({ ...base, authenticatorData: tampered }), /签名/);

  // counter regression signals a cloned authenticator
  await assert.rejects(verifyAssertion({ ...base, storedSignCount: 9 }), /克隆/);

  // user-presence flag missing
  const noUp = cat(auth.rpIdHash, Uint8Array.from([0x00]), Uint8Array.from([0, 0, 0, 2]));
  await assert.rejects(verifyAssertion({ ...base, authenticatorData: noUp }), /用户在场/);

  // presence without user verification must not be enough (a bare touch is not a
  // second factor for a panel that can stop cloud servers)
  const noUv = cat(auth.rpIdHash, Uint8Array.from([0x01]), Uint8Array.from([0, 0, 0, 2]));
  await assert.rejects(verifyAssertion({ ...base, authenticatorData: noUv }), /用户验证/);
  // ...unless the relying party explicitly opted out (the signature has to cover
  // the exact authData being verified, hence a dedicated one here)
  const noUvSig = rawToDer(
    new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, auth.keyPair.privateKey, cat(noUv, cdHash))
    )
  );
  const noUvResult = await verifyAssertion({
    ...base,
    authenticatorData: noUv,
    signature: noUvSig,
    requireUserVerification: false,
    storedSignCount: 0
  });
  assert.equal(noUvResult.userVerified, false);

  // a credential that once reported a counter must never report 0 again
  const zeroCounter = cat(auth.rpIdHash, Uint8Array.from([0x05]), Uint8Array.from([0, 0, 0, 0]));
  const zeroCdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", cd));
  const zeroSig = rawToDer(
    new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, auth.keyPair.privateKey, cat(zeroCounter, zeroCdHash))
    )
  );
  await assert.rejects(
    verifyAssertion({ ...base, authenticatorData: zeroCounter, signature: zeroSig, storedSignCount: 3 }),
    /克隆/
  );

  // wrong RP id
  await assert.rejects(verifyAssertion({ ...base, rpId: "other.workers.dev" }), /rpIdHash/);
});

test("COSE keys outside the advertised algorithms are refused", async () => {
  // Same shape as a real credential, but signed with an algorithm this RP never
  // asked for (EdDSA = -8) and, separately, a P-384 key under ES256.
  const build = async (algValue, crvValue, coordLen) => {
    const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const x = b64uDecode(jwk.x);
    const y = b64uDecode(jwk.y);
    const pad = (b) => {
      if (b.length === coordLen) return b;
      if (b.length > coordLen) return b.subarray(0, coordLen);
      const out = new Uint8Array(coordLen);
      out.set(b, coordLen - b.length);
      return out;
    };
    const cose = cat(
      Uint8Array.from([0xa5]),
      cborInt(1),
      cborInt(2),
      cborInt(3),
      cborInt(algValue),
      cborInt(-1),
      cborInt(crvValue),
      cborInt(-2),
      cborBytes(pad(x)),
      cborInt(-3),
      cborBytes(pad(y))
    );
    const credentialId = crypto.getRandomValues(new Uint8Array(16));
    const rpIdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(RP_ID)));
    const authData = cat(
      rpIdHash,
      Uint8Array.from([0x45]),
      Uint8Array.from([0, 0, 0, 0]),
      new Uint8Array(16),
      Uint8Array.from([0, credentialId.length]),
      credentialId,
      cose
    );
    const challenge = "alg-challenge";
    return verifyRegistration({
      rpId: RP_ID,
      origin: ORIGIN,
      challenge,
      clientDataJSON: b64uEncode(clientData("webauthn.create", challenge)),
      attestationObject: b64uEncode(registrationAttestation(authData))
    });
  };

  await assert.rejects(build(-8, 1, 32), /签名算法/);
  await assert.rejects(build(-7, 2, 32), /P-256/);
  await assert.rejects(build(-7, 1, 16), /坐标长度/);
});

test("readClientData parses what the browser sends", () => {
  const cd = readClientData(b64uEncode(clientData("webauthn.get", "abc")));
  assert.equal(cd.type, "webauthn.get");
  assert.equal(cd.challenge, "abc");
  assert.equal(cd.crossOrigin, false);
});
