import { test } from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { base32Decode } from "../src/totp.js";
import { totpAt } from "../src/totp.js";
import { b64uDecode, b64uEncode } from "../src/webauthn.js";

const BASE = "https://panel.example.workers.dev";

function makeEnv() {
  const store = new Map();
  return {
    MASTER_KEY: "unit-test-master-key",
    STATE: {
      async get(key) {
        return store.has(key) ? store.get(key) : null;
      },
      async put(key, value) {
        store.set(key, String(value));
      },
      async delete(key) {
        store.delete(key);
      }
    },
    __store: store
  };
}

async function call(env, path, { method = "GET", body, cookie } = {}) {
  const headers = {};
  const withBody = body !== undefined && method !== "GET" && method !== "HEAD";
  if (withBody) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const res = await worker.fetch(
    new Request(BASE + path, {
      method,
      headers,
      body: withBody ? JSON.stringify(body) : undefined
    }),
    env
  );
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  const setCookie = res.headers.get("set-cookie") || "";
  const match = /cdt_session=([^;]*)/.exec(setCookie);
  return { status: res.status, data, cookie: match ? `cdt_session=${match[1]}` : "" };
}

async function setupAdmin(env, username = "admin", password = "sup3r-secret-pass") {
  const res = await call(env, "/api/auth/setup", { method: "POST", body: { username, password } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.cookie;
}

async function enableTotp(env, cookie) {
  const start = await call(env, "/api/security/totp/setup", { method: "POST", cookie });
  assert.equal(start.status, 200, JSON.stringify(start.data));
  const secret = start.data.secret;
  const code = await totpAt(secret, Math.floor(Date.now() / 1000) + 30);
  const res = await call(env, "/api/security/totp/enable", { method: "POST", cookie, body: { code } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return { secret, recoveryCodes: res.data.recoveryCodes };
}

test("unauthenticated access to protected endpoints is rejected", async () => {
  const env = makeEnv();
  for (const path of ["/api/overview", "/api/security", "/api/settings", "/api/instances"]) {
    const res = await call(env, path, { method: path === "/api/instances" ? "POST" : "GET", body: {} });
    assert.equal(res.status, 401, path);
  }
});

test("setup can only happen once", async () => {
  const env = makeEnv();
  await setupAdmin(env);
  const again = await call(env, "/api/auth/setup", {
    method: "POST",
    body: { username: "evil", password: "another-password" }
  });
  assert.equal(again.status, 400);
  assert.match(again.data.error, /已初始化/);
});

test("status never leaks secrets, only whether MFA is configured", async () => {
  const env = makeEnv();
  await setupAdmin(env);
  const res = await call(env, "/api/auth/status");
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.mfa, { totp: false, passkey: false });
  assert.equal(res.data.authenticated, false);
  assert.equal(JSON.stringify(res.data).includes("passwordHash"), false);
});

test("TOTP enrolment requires a valid code and yields recovery codes", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);

  const start = await call(env, "/api/security/totp/setup", { method: "POST", cookie });
  assert.equal(start.status, 200);
  assert.equal(start.data.secret.length, 32);
  assert.match(start.data.qr, /^<svg [^>]*>.*<\/svg>$/s);
  assert.ok(start.data.otpauth.startsWith("otpauth://totp/"));

  const wrong = await call(env, "/api/security/totp/enable", {
    method: "POST",
    cookie,
    body: { code: "000000" }
  });
  assert.equal(wrong.status, 400);

  const securityBefore = await call(env, "/api/security", { cookie });
  assert.equal(securityBefore.data.security.totpEnabled, false);

  const secret = start.data.secret;
  const code = await totpAt(secret, Math.floor(Date.now() / 1000) + 30);
  const enabled = await call(env, "/api/security/totp/enable", { method: "POST", cookie, body: { code } });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
  assert.equal(enabled.data.recoveryCodes.length, 10);

  const securityAfter = await call(env, "/api/security", { cookie });
  assert.equal(securityAfter.data.security.totpEnabled, true);
  assert.equal(securityAfter.data.security.recoveryCodesRemaining, 10);
  // the raw secret must never be served again
  assert.equal(JSON.stringify(securityAfter.data).includes(secret), false);
});

test("login requires the second factor and rejects replayed codes", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const { secret } = await enableTotp(env, cookie);

  const noFactor = await call(env, "/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "sup3r-secret-pass" }
  });
  assert.equal(noFactor.status, 200);
  assert.equal(noFactor.data.mfa, "totp");
  assert.ok(noFactor.data.pending);
  assert.equal(noFactor.cookie, "", "no session cookie before the second factor");

  const wrong = await call(env, "/api/auth/totp", {
    method: "POST",
    body: { pending: noFactor.data.pending, code: "123456" }
  });
  assert.equal(wrong.status, 401);

  const tampered = await call(env, "/api/auth/totp", {
    method: "POST",
    body: { pending: noFactor.data.pending.slice(0, -3) + "abc", code: "123456" }
  });
  assert.equal(tampered.status, 401);
  assert.match(tampered.data.error, /过期/);

  const step = Math.floor(Date.now() / 1000) + 30;
  const good = await call(env, "/api/auth/totp", {
    method: "POST",
    body: { pending: noFactor.data.pending, code: await totpAt(secret, step) }
  });
  assert.equal(good.status, 200, JSON.stringify(good.data));
  assert.ok(good.cookie.startsWith("cdt_session="));

  const overview = await call(env, "/api/overview", { cookie: good.cookie });
  assert.equal(overview.status, 200);

  // the very same code must not be accepted twice
  const login2 = await call(env, "/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "sup3r-secret-pass" }
  });
  const replay = await call(env, "/api/auth/totp", {
    method: "POST",
    body: { pending: login2.data.pending, code: await totpAt(secret, step) }
  });
  assert.equal(replay.status, 401);
  assert.match(replay.data.error, /已被使用/);
});

test("wrong password never reveals whether TOTP is enabled", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  await enableTotp(env, cookie);

  const res = await call(env, "/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "nope-nope-nope" }
  });
  assert.equal(res.status, 401);
  assert.equal(res.data.mfa, undefined);
  assert.equal(res.data.pending, undefined);
});

test("recovery codes are single use", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const { recoveryCodes } = await enableTotp(env, cookie);

  const login = await call(env, "/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "sup3r-secret-pass" }
  });
  const used = await call(env, "/api/auth/recovery", {
    method: "POST",
    body: { pending: login.data.pending, code: recoveryCodes[0] }
  });
  assert.equal(used.status, 200, JSON.stringify(used.data));
  assert.equal(used.data.recoveryCodesRemaining, 9);
  assert.ok(used.cookie);

  const login2 = await call(env, "/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "sup3r-secret-pass" }
  });
  const reuse = await call(env, "/api/auth/recovery", {
    method: "POST",
    body: { pending: login2.data.pending, code: recoveryCodes[0] }
  });
  assert.equal(reuse.status, 401);
});

test("disabling TOTP requires password + live code", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const { secret } = await enableTotp(env, cookie);

  const noPassword = await call(env, "/api/security/totp/disable", {
    method: "POST",
    cookie,
    body: { password: "", code: await totpAt(secret, Math.floor(Date.now() / 1000) + 30) }
  });
  assert.equal(noPassword.status, 400);

  const wrongCode = await call(env, "/api/security/totp/disable", {
    method: "POST",
    cookie,
    body: { password: "sup3r-secret-pass", code: "000000" }
  });
  assert.equal(wrongCode.status, 400);

  const ok = await call(env, "/api/security/totp/disable", {
    method: "POST",
    cookie,
    body: { password: "sup3r-secret-pass", code: await totpAt(secret, Math.floor(Date.now() / 1000) + 30) }
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));

  const security = await call(env, "/api/security", { cookie });
  assert.equal(security.data.security.totpEnabled, false);
  assert.equal(security.data.security.recoveryCodesRemaining, 0);
});

test("a lost phone can be rotated out with a recovery code", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const { recoveryCodes } = await enableTotp(env, cookie);

  const wrong = await call(env, "/api/security/totp/disable", {
    method: "POST",
    cookie,
    body: { password: "sup3r-secret-pass", code: "NOT-A-CODE" }
  });
  assert.equal(wrong.status, 400);

  const disabled = await call(env, "/api/security/totp/disable", {
    method: "POST",
    cookie,
    body: { password: "sup3r-secret-pass", code: recoveryCodes[0] }
  });
  assert.equal(disabled.status, 200, JSON.stringify(disabled.data));
  assert.equal(disabled.data.usedRecoveryCode, true);

  const security = await call(env, "/api/security", { cookie });
  assert.equal(security.data.security.totpEnabled, false);
});

test("signed payloads reject tampering and are domain separated from sessions", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const { issueSignedPayload, verifySignedPayload, issueSessionToken, verifySessionToken } = await import(
    "../src/crypto.js"
  );

  const payload = await issueSignedPayload(env, { k: "test", n: "abc" }, 60);
  const parsed = await verifySignedPayload(env, payload);
  assert.equal(parsed.k, "test");

  const [body, sig] = payload.split(".");
  assert.equal(await verifySignedPayload(env, body + "." + sig.slice(0, -2) + "xx"), null);

  const session = await issueSessionToken(env, "admin", 1);
  assert.equal(await verifySignedPayload(env, session), null, "session token is not a signed payload token");
  assert.equal(await verifySessionToken(env, payload, 0), null, "payload token is not a session token");
  assert.equal(await verifySessionToken(env, session, 1), "admin");
  assert.equal(await verifySessionToken(env, session, 2), null);

  void cookie;
});

// ---------------------------------------------------------------- passkeys

const CBOR = {
  head(major, n) {
    if (n < 24) return Uint8Array.from([(major << 5) | n]);
    if (n < 256) return Uint8Array.from([(major << 5) | 24, n]);
    return Uint8Array.from([(major << 5) | 25, n >> 8, n & 0xff]);
  },
  cat(...parts) {
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  },
  text(s) {
    const bytes = new TextEncoder().encode(s);
    return CBOR.cat(CBOR.head(3, bytes.length), bytes);
  },
  bytes(b) {
    return CBOR.cat(CBOR.head(2, b.length), b);
  },
  int(i) {
    return i >= 0 ? CBOR.head(0, i) : CBOR.head(1, -1 - i);
  }
};

async function fakeAuthenticator(rpId) {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const cose = CBOR.cat(
    Uint8Array.from([0xa5]),
    CBOR.int(1),
    CBOR.int(2),
    CBOR.int(3),
    CBOR.int(-7),
    CBOR.int(-1),
    CBOR.int(1),
    CBOR.int(-2),
    CBOR.bytes(b64uDecode(jwk.x)),
    CBOR.int(-3),
    CBOR.bytes(b64uDecode(jwk.y))
  );
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const rpIdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)));
  return { keyPair, credentialId, rpIdHash, cose };
}

function derInt(bytes) {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  let value = bytes.subarray(i);
  if (value[0] & 0x80) value = CBOR.cat(Uint8Array.from([0]), value);
  return CBOR.cat(Uint8Array.from([0x02, value.length]), value);
}

function rawToDer(raw) {
  const half = raw.length / 2;
  const seq = CBOR.cat(derInt(raw.subarray(0, half)), derInt(raw.subarray(half)));
  return CBOR.cat(Uint8Array.from([0x30, seq.length]), seq);
}

const jsonB64u = (value) => b64uEncode(new TextEncoder().encode(JSON.stringify(value)));

test("passkey registration and passwordless login work end to end", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const rpId = "panel.example.workers.dev";
  const origin = BASE;

  const options = await call(env, "/api/security/passkey/options", { method: "POST", cookie });
  assert.equal(options.status, 200, JSON.stringify(options.data));
  const pk = options.data.options.publicKey;
  assert.equal(pk.rp.id, rpId);
  assert.equal(pk.attestation, "none");
  assert.ok(pk.challenge);
  assert.deepEqual(
    pk.pubKeyCredParams.map((p) => p.alg),
    [-7, -257]
  );

  const auth = await fakeAuthenticator(rpId);
  const clientDataJSON = jsonB64u({
    type: "webauthn.create",
    challenge: pk.challenge,
    origin,
    crossOrigin: false
  });
  const authData = CBOR.cat(
    auth.rpIdHash,
    Uint8Array.from([0x45]),
    Uint8Array.from([0, 0, 0, 0]),
    new Uint8Array(16),
    Uint8Array.from([0, auth.credentialId.length]),
    auth.credentialId,
    auth.cose
  );
  const attestationObject = CBOR.cat(
    Uint8Array.from([0xa3]),
    CBOR.text("fmt"),
    CBOR.text("none"),
    CBOR.text("attStmt"),
    Uint8Array.from([0xa0]),
    CBOR.text("authData"),
    CBOR.bytes(authData)
  );

  const registered = await call(env, "/api/security/passkey", {
    method: "POST",
    cookie,
    body: {
      name: "测试设备",
      password: "sup3r-secret-pass",
      challengeState: options.data.challengeState,
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON,
        attestationObject: b64uEncode(attestationObject),
        transports: ["internal"]
      }
    }
  });
  assert.equal(registered.status, 200, JSON.stringify(registered.data));
  assert.equal(registered.data.security.passkeyCount, 1);
  assert.equal(JSON.stringify(registered.data).includes("jwk"), false, "public key must not leak to the client");

  // replaying the same registration challenge must fail
  const replay = await call(env, "/api/security/passkey", {
    method: "POST",
    cookie,
    body: {
      name: "dup",
      password: "sup3r-secret-pass",
      challengeState: options.data.challengeState,
      credential: { id: b64uEncode(auth.credentialId), clientDataJSON, attestationObject: b64uEncode(attestationObject) }
    }
  });
  assert.equal(replay.status, 400);

  // logout, then sign in with the passkey only
  await call(env, "/api/auth/logout", { method: "POST", cookie });
  const loginOptions = await call(env, "/api/auth/passkey/options", { method: "POST" });
  assert.equal(loginOptions.status, 200, JSON.stringify(loginOptions.data));
  assert.equal(loginOptions.data.options.publicKey.allowCredentials.length, 1);

  const challenge = loginOptions.data.options.publicKey.challenge;
  const cd = jsonB64u({ type: "webauthn.get", challenge, origin, crossOrigin: false });
  const cdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge, origin, crossOrigin: false })))
  );
  const assertionData = CBOR.cat(auth.rpIdHash, Uint8Array.from([0x05]), Uint8Array.from([0, 0, 0, 1]));
  const signature = rawToDer(
    new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        auth.keyPair.privateKey,
        CBOR.cat(assertionData, cdHash)
      )
    )
  );

  const verified = await call(env, "/api/auth/passkey/verify", {
    method: "POST",
    body: {
      challengeState: loginOptions.data.challengeState,
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON: cd,
        authenticatorData: b64uEncode(assertionData),
        signature: b64uEncode(signature)
      }
    }
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  assert.ok(verified.cookie);

  const protectedCall = await call(env, "/api/overview", { cookie: verified.cookie });
  assert.equal(protectedCall.status, 200);

  // the assertion challenge must not be replayable
  const replayAssertion = await call(env, "/api/auth/passkey/verify", {
    method: "POST",
    body: {
      challengeState: loginOptions.data.challengeState,
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON: cd,
        authenticatorData: b64uEncode(assertionData),
        signature: b64uEncode(signature)
      }
    }
  });
  assert.equal(replayAssertion.status, 401);
});

test("the WebAuthn challenge is raw base64url, bound to a signed state", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);

  const options = await call(env, "/api/security/passkey/options", { method: "POST", cookie });
  const challenge = options.data.challenge;

  // Must be decodable by the browser's atob path and carry real entropy.
  assert.equal(typeof challenge, "string");
  assert.ok(!challenge.includes("."), "challenge must not embed the signed state");
  assert.match(challenge, /^[A-Za-z0-9_-]+$/);
  assert.equal(b64uDecode(challenge).length, 32);
  // canonical encoding => the browser's re-encode in clientDataJSON is byte-identical
  assert.equal(b64uEncode(b64uDecode(challenge)), challenge);
  assert.notEqual(options.data.challengeState, challenge);

  const auth = await fakeAuthenticator("panel.example.workers.dev");
  const authData = CBOR.cat(
    auth.rpIdHash,
    Uint8Array.from([0x45]),
    Uint8Array.from([0, 0, 0, 0]),
    new Uint8Array(16),
    Uint8Array.from([0, auth.credentialId.length]),
    auth.credentialId,
    auth.cose
  );
  const attestationObject = b64uEncode(
    CBOR.cat(
      Uint8Array.from([0xa3]),
      CBOR.text("fmt"),
      CBOR.text("none"),
      CBOR.text("attStmt"),
      Uint8Array.from([0xa0]),
      CBOR.text("authData"),
      CBOR.bytes(authData)
    )
  );

  const withoutState = await call(env, "/api/security/passkey", {
    method: "POST",
    cookie,
    body: {
      password: "sup3r-secret-pass",
      name: "x",
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON: jsonB64u({ type: "webauthn.create", challenge, origin: BASE }),
        attestationObject
      }
    }
  });
  assert.equal(withoutState.status, 400);
  assert.match(withoutState.data.error, /challenge/);

  // A signed state for a different challenge must not be reusable either.
  const other = await call(env, "/api/security/passkey/options", { method: "POST", cookie });
  const mismatched = await call(env, "/api/security/passkey", {
    method: "POST",
    cookie,
    body: {
      password: "sup3r-secret-pass",
      name: "x",
      challengeState: other.data.challengeState,
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON: jsonB64u({ type: "webauthn.create", challenge, origin: BASE }),
        attestationObject
      }
    }
  });
  assert.equal(mismatched.status, 400);
  assert.match(mismatched.data.error, /challenge/);

  const security = await call(env, "/api/security", { cookie });
  assert.equal(security.data.security.passkeyCount, 0);
});

test("a stolen session cannot bind an attacker passkey without the password", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);

  const options = await call(env, "/api/security/passkey/options", { method: "POST", cookie });
  const pk = options.data.options.publicKey;
  const auth = await fakeAuthenticator("panel.example.workers.dev");
  const authData = CBOR.cat(
    auth.rpIdHash,
    Uint8Array.from([0x45]),
    Uint8Array.from([0, 0, 0, 0]),
    new Uint8Array(16),
    Uint8Array.from([0, auth.credentialId.length]),
    auth.credentialId,
    auth.cose
  );
  const attestationObject = CBOR.cat(
    Uint8Array.from([0xa3]),
    CBOR.text("fmt"),
    CBOR.text("none"),
    CBOR.text("attStmt"),
    Uint8Array.from([0xa0]),
    CBOR.text("authData"),
    CBOR.bytes(authData)
  );
  const credential = {
    id: b64uEncode(auth.credentialId),
    clientDataJSON: jsonB64u({
      type: "webauthn.create",
      challenge: pk.challenge,
      origin: BASE,
      crossOrigin: false
    }),
    attestationObject: b64uEncode(attestationObject)
  };

  for (const password of [undefined, "", "wrong-password"]) {
    const res = await call(env, "/api/security/passkey", {
      method: "POST",
      cookie,
      body: { name: "attacker", password, credential }
    });
    assert.equal(res.status, 400, `password=${JSON.stringify(password)}`);
    assert.match(res.data.error, /密码/);
  }

  const security = await call(env, "/api/security", { cookie });
  assert.equal(security.data.security.passkeyCount, 0);
});

test("passkey removal keeps the account from losing every second factor", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);
  const rpId = "panel.example.workers.dev";

  const options = await call(env, "/api/security/passkey/options", { method: "POST", cookie });
  const pk = options.data.options.publicKey;
  const auth = await fakeAuthenticator(rpId);
  const authData = CBOR.cat(
    auth.rpIdHash,
    Uint8Array.from([0x45]),
    Uint8Array.from([0, 0, 0, 0]),
    new Uint8Array(16),
    Uint8Array.from([0, auth.credentialId.length]),
    auth.credentialId,
    auth.cose
  );
  const attestationObject = CBOR.cat(
    Uint8Array.from([0xa3]),
    CBOR.text("fmt"),
    CBOR.text("none"),
    CBOR.text("attStmt"),
    Uint8Array.from([0xa0]),
    CBOR.text("authData"),
    CBOR.bytes(authData)
  );
  const registered = await call(env, "/api/security/passkey", {
    method: "POST",
    cookie,
    body: {
      name: "only-one",
      password: "sup3r-secret-pass",
      challengeState: options.data.challengeState,
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON: jsonB64u({
          type: "webauthn.create",
          challenge: pk.challenge,
          origin: BASE,
          crossOrigin: false
        }),
        attestationObject: b64uEncode(attestationObject)
      }
    }
  });
  assert.equal(registered.status, 200, JSON.stringify(registered.data));

  const blocked = await call(env, "/api/security/passkey/remove", {
    method: "POST",
    cookie,
    body: { id: b64uEncode(auth.credentialId), password: "sup3r-secret-pass" }
  });
  assert.equal(blocked.status, 400);
  assert.match(blocked.data.error, /TOTP/);

  // after enabling TOTP the last passkey may be removed
  const { secret } = await enableTotp(env, cookie);
  const removed = await call(env, "/api/security/passkey/remove", {
    method: "POST",
    cookie,
    body: {
      id: b64uEncode(auth.credentialId),
      password: "sup3r-secret-pass"
    }
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  assert.equal(removed.data.security.passkeyCount, 0);
  void secret;
});

test("passkey endpoints refuse cross-origin/rp mismatches", async () => {
  const env = makeEnv();
  const cookie = await setupAdmin(env);

  const options = await call(env, "/api/security/passkey/options", { method: "POST", cookie });
  const pk = options.data.options.publicKey;
  const auth = await fakeAuthenticator("panel.example.workers.dev");
  const authData = CBOR.cat(
    auth.rpIdHash,
    Uint8Array.from([0x45]),
    Uint8Array.from([0, 0, 0, 0]),
    new Uint8Array(16),
    Uint8Array.from([0, auth.credentialId.length]),
    auth.credentialId,
    auth.cose
  );
  const attestationObject = CBOR.cat(
    Uint8Array.from([0xa3]),
    CBOR.text("fmt"),
    CBOR.text("none"),
    CBOR.text("attStmt"),
    Uint8Array.from([0xa0]),
    CBOR.text("authData"),
    CBOR.bytes(authData)
  );

  const badOrigin = await call(env, "/api/security/passkey", {
    method: "POST",
    cookie,
    body: {
      name: "x",
      password: "sup3r-secret-pass",
      challengeState: options.data.challengeState,
      credential: {
        id: b64uEncode(auth.credentialId),
        clientDataJSON: jsonB64u({
          type: "webauthn.create",
          challenge: pk.challenge,
          origin: "https://evil.example",
          crossOrigin: false
        }),
        attestationObject: b64uEncode(attestationObject)
      }
    }
  });
  assert.equal(badOrigin.status, 400);
  assert.match(badOrigin.data.error, /origin/);

  const security = await call(env, "/api/security", { cookie });
  assert.equal(security.data.security.passkeyCount, 0);
});

test("api token bearer auth still works alongside sessions", async () => {
  const env = makeEnv();
  env.API_TOKEN = "automation-token";
  await setupAdmin(env);

  const res = await worker.fetch(
    new Request(BASE + "/api/overview", { headers: { authorization: "Bearer automation-token" } }),
    env
  );
  assert.equal(res.status, 200);

  const bad = await worker.fetch(
    new Request(BASE + "/api/overview", { headers: { authorization: "Bearer nope" } }),
    env
  );
  assert.equal(bad.status, 401);
});

test("a static API token cannot silently bypass a second factor", async () => {
  const env = makeEnv();
  env.API_TOKEN = "automation-token";
  const cookie = await setupAdmin(env);

  const before = await worker.fetch(
    new Request(BASE + "/api/overview", { headers: { authorization: "Bearer automation-token" } }),
    env
  );
  assert.equal(before.status, 200, "works while no second factor is configured");

  await enableTotp(env, cookie);

  const blocked = await worker.fetch(
    new Request(BASE + "/api/overview", { headers: { authorization: "Bearer automation-token" } }),
    env
  );
  assert.equal(blocked.status, 401);
  const body = await blocked.json();
  assert.match(body.error, /API_TOKEN_BYPASS_MFA/);

  // still fine when the operator explicitly accepts the trade-off
  env.API_TOKEN_BYPASS_MFA = "true";
  const allowed = await worker.fetch(
    new Request(BASE + "/api/overview", { headers: { authorization: "Bearer automation-token" } }),
    env
  );
  assert.equal(allowed.status, 200);

  // ...and a wrong token stays wrong
  const wrong = await worker.fetch(
    new Request(BASE + "/api/overview", { headers: { authorization: "Bearer nope" } }),
    env
  );
  assert.equal(wrong.status, 401);
});

void base32Decode;
