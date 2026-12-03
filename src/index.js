// Cloudflare Worker entrypoint for Aliyun CDT Tracker Pro.
// Handles scheduled cron reconciliation, authenticated REST API, and embedded dashboard SPA.

import {
  hashPassword,
  verifyPassword,
  issueSessionToken,
  verifySessionToken,
  parseCookie,
  buildSessionCookie,
  issueSignedPayload,
  verifySignedPayload,
  encryptSecret,
  decryptSecret,
  timingSafeStringEqual
} from "./crypto.js";
import {
  getAuth,
  saveAuth,
  normalizeAuth,
  describeSecurity,
  findPasskey,
  getSettings,
  saveSettings,
  poolOf,
  listInstancesRaw,
  listInstancesDecrypted,
  sanitizeInstanceForClient,
  upsertInstance,
  deleteInstance,
  getStates,
  saveStates,
  getEvents,
  appendEvent
} from "./store.js";
import { startEcsInstance, stopEcsInstance } from "./aliyun.js";
import {
  getLocalTimeParts,
  estimateInstanceCost,
  reconcileAll,
  reconcileInstance,
  sendWebhook
} from "./monitor.js";
import { renderAppHtml } from "./ui.js";
import {
  generateTotpSecret,
  verifyTotp,
  buildOtpAuthUri,
  formatSecretGrouped,
  generateRecoveryCodes,
  hashRecoveryCode
} from "./totp.js";
import { qrToSvg } from "./qr.js";
import {
  b64uEncode,
  readClientData,
  randomChallenge,
  verifyRegistration,
  verifyAssertion,
  expectedOrigin,
  relyingPartyId
} from "./webauthn.js";

function json(data, init = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(init.headers || {})
    }
  });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function getSessionUser(request, env) {
  const auth = await getAuth(env);
  if (!auth) return { auth: null, user: null };

  // Optional Bearer token for automation scripts, enabled by the API_TOKEN secret.
  // A static token must not silently defeat a second factor, so it stops working
  // once TOTP or a passkey is configured unless the operator opts in explicitly.
  const authHeader = request.headers.get("authorization") || "";
  if (env.API_TOKEN && authHeader.startsWith("Bearer ")) {
    const mfaActive = Boolean(auth.totp?.enabled) || (Array.isArray(auth.passkeys) && auth.passkeys.length > 0);
    const allowBypass = String(env.API_TOKEN_BYPASS_MFA || "").toLowerCase() === "true";
    if (mfaActive && !allowBypass) {
      return { auth, user: null, reason: "api_token_mfa" };
    }
    if (timingSafeStringEqual(authHeader.slice(7), env.API_TOKEN)) {
      return { auth, user: auth.username };
    }
  }

  const token = parseCookie(request, "cdt_session");
  if (!token) return { auth, user: null };
  const user = await verifySessionToken(env, token, auth.epoch || 0);
  return { auth, user };
}

function isHttps(request) {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return true;
  }
}

// --- Second-factor / WebAuthn helpers ---

const CHALLENGE_TTL_SECONDS = 300;
const PENDING_TTL_SECONDS = 300;
const USED_CHALLENGES_KEY = "sys:used_challenges";

async function issueSession(env, auth, request, extra = {}) {
  const token = await issueSessionToken(env, auth.username, auth.epoch || 0);
  return json(
    { ok: true, username: auth.username, ...extra },
    { headers: { "set-cookie": buildSessionCookie(token, { secure: isHttps(request) }) } }
  );
}

// A WebAuthn challenge must be raw bytes the browser can decode (base64url), so the
// signed proof travels separately instead of being embedded in the challenge string.
async function issueChallenge(env, type) {
  const challenge = randomChallenge(32);
  const state = await issueSignedPayload(
    env,
    { k: "chal", t: type, n: challenge },
    CHALLENGE_TTL_SECONDS
  );
  return { challenge, state };
}

// WebAuthn challenges are stateless (HMAC signed). A used nonce is remembered for a
// short while so a captured assertion cannot be replayed. Only successful logins
// write to KV, so this cannot be used to burn the free-tier write quota.
async function challengeAlreadyUsed(env, challengePayload) {
  if (!env.STATE) return false;
  const raw = await env.STATE.get(USED_CHALLENGES_KEY);
  return String(raw || "")
    .split(",")
    .filter(Boolean)
    .includes(challengePayload.n);
}

async function markChallengeUsed(env, challengePayload) {
  if (!env.STATE) return;
  const raw = await env.STATE.get(USED_CHALLENGES_KEY);
  const list = String(raw || "").split(",").filter(Boolean);
  if (!list.includes(challengePayload.n)) list.push(challengePayload.n);
  while (list.length > 40) list.shift();
  await env.STATE.put(USED_CHALLENGES_KEY, list.join(","));
}

async function consumeChallenge(env, stateToken, expectedChallenge, expectedType) {
  const payload = await verifySignedPayload(env, stateToken);
  if (!payload || payload.k !== "chal" || payload.t !== expectedType || !payload.n) return null;
  if (payload.n !== String(expectedChallenge || "")) return null;
  if (await challengeAlreadyUsed(env, payload)) return null;
  return payload;
}

async function requirePassword(auth, body) {
  const password = String(body?.password || "");
  if (!password) return "请输入当前密码";
  if (!(await verifyPassword(password, auth.passwordHash))) return "当前密码不正确";
  return "";
}

async function decryptTotpSecret(env, auth) {
  const stored = auth?.totp?.secretEnc;
  if (!stored) throw new Error("TOTP 密钥不存在");
  return decryptSecret(env, stored);
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      reconcileAll(env, { source: "cron" }).catch((err) => {
        console.error("Scheduled reconcile failed:", err);
      })
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    try {
      // Serve SPA on root
      if (method === "GET" && (path === "/" || path === "/index.html")) {
        return new Response(renderAppHtml(), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store"
          }
        });
      }

      // --- Public Auth Endpoints ---
      if (path === "/api/auth/status" && method === "GET") {
        const { auth, user } = await getSessionUser(request, env);
        const safeAuth = normalizeAuth(auth);
        return json({
          ok: true,
          initialized: Boolean(auth),
          authenticated: Boolean(user),
          username: user || "",
          // Only booleans are exposed: enough for the login page to pick the right
          // flow without telling an anonymous visitor anything sensitive.
          mfa: {
            totp: Boolean(safeAuth?.totp?.enabled),
            passkey: (safeAuth?.passkeys || []).length > 0
          }
        });
      }

      if (path === "/api/auth/setup" && method === "POST") {
        const existing = await getAuth(env);
        if (existing) {
          return json({ ok: false, error: "管理员已初始化，请直接登录" }, { status: 400 });
        }
        const body = await readBody(request);
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        if (username.length < 2 || username.length > 32) {
          return json({ ok: false, error: "用户名长度需在 2–32 个字符之间" }, { status: 400 });
        }
        if (password.length < 6) {
          return json({ ok: false, error: "密码长度至少 6 位" }, { status: 400 });
        }
        const passwordHash = await hashPassword(password);
        const auth = {
          username,
          passwordHash,
          epoch: 1,
          createdAt: new Date().toISOString()
        };
        await saveAuth(env, auth);
        await appendEvent(env, {
          level: "ok",
          kind: "auth",
          title: `管理员 ${username} 初始化完成`
        });
        const token = await issueSessionToken(env, username, auth.epoch);
        return json(
          { ok: true, username },
          { headers: { "set-cookie": buildSessionCookie(token, { secure: isHttps(request) }) } }
        );
      }

      if (path === "/api/auth/login" && method === "POST") {
        const auth = normalizeAuth(await getAuth(env));
        if (!auth) {
          return json({ ok: false, error: "尚未初始化管理员账号" }, { status: 400 });
        }
        const body = await readBody(request);
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const valid =
          username === auth.username && (await verifyPassword(password, auth.passwordHash));
        if (!valid) {
          return json({ ok: false, error: "用户名或密码错误" }, { status: 401 });
        }

        // Second factor required: issue a short-lived pending token instead of a session.
        if (auth.totp?.enabled) {
          const inlineCode = String(body.totp || "").trim();
          if (!inlineCode) {
            const pending = await issueSignedPayload(
              env,
              { k: "mfa", u: auth.username, e: auth.epoch || 0 },
              PENDING_TTL_SECONDS
            );
            return json({ ok: true, mfa: "totp", pending });
          }
          const result = await verifyTotp(await decryptTotpSecret(env, auth), inlineCode);
          if (!result.valid) {
            return json({ ok: false, error: "动态验证码不正确", mfa: "totp" }, { status: 401 });
          }
          if (auth.totp.lastStep && result.step <= Number(auth.totp.lastStep)) {
            return json(
              { ok: false, error: "该验证码已被使用，请等待下一个验证码", mfa: "totp" },
              { status: 401 }
            );
          }
          auth.totp.lastStep = result.step;
          auth.updatedAt = new Date().toISOString();
          await saveAuth(env, auth);
        }

        return issueSession(env, auth, request);
      }

      // --- Second factor verification (password already verified) ---
      if (path === "/api/auth/totp" && method === "POST") {
        const body = await readBody(request);
        const pending = await verifySignedPayload(env, String(body.pending || ""));
        if (!pending || pending.k !== "mfa") {
          return json({ ok: false, error: "登录状态已过期，请重新输入密码" }, { status: 401 });
        }
        const auth = normalizeAuth(await getAuth(env));
        if (!auth || Number(pending.e || 0) !== Number(auth.epoch || 0)) {
          return json({ ok: false, error: "登录状态已过期，请重新输入密码" }, { status: 401 });
        }
        if (!auth.totp?.enabled) {
          return json({ ok: false, error: "该账号未启用两步验证" }, { status: 400 });
        }
        const result = await verifyTotp(await decryptTotpSecret(env, auth), String(body.code || ""));
        if (!result.valid) {
          return json({ ok: false, error: "动态验证码不正确" }, { status: 401 });
        }
        if (auth.totp.lastStep && result.step <= Number(auth.totp.lastStep)) {
          return json({ ok: false, error: "该验证码已被使用，请等待下一个验证码" }, { status: 401 });
        }
        auth.totp.lastStep = result.step;
        auth.updatedAt = new Date().toISOString();
        await saveAuth(env, auth);
        await appendEvent(env, { level: "ok", kind: "auth", title: "管理员通过 TOTP 两步验证登录" });
        return issueSession(env, auth, request);
      }

      if (path === "/api/auth/recovery" && method === "POST") {
        const body = await readBody(request);
        const pending = await verifySignedPayload(env, String(body.pending || ""));
        if (!pending || pending.k !== "mfa") {
          return json({ ok: false, error: "登录状态已过期，请重新输入密码" }, { status: 401 });
        }
        const auth = normalizeAuth(await getAuth(env));
        if (!auth || Number(pending.e || 0) !== Number(auth.epoch || 0)) {
          return json({ ok: false, error: "登录状态已过期，请重新输入密码" }, { status: 401 });
        }
        const hashes = Array.isArray(auth.recovery?.hashes) ? auth.recovery.hashes : [];
        if (!hashes.length) {
          return json({ ok: false, error: "未启用恢复码" }, { status: 400 });
        }
        const candidate = await hashRecoveryCode(body.code);
        const index = hashes.indexOf(candidate);
        if (index === -1) {
          return json({ ok: false, error: "恢复码无效或已被使用" }, { status: 401 });
        }
        hashes.splice(index, 1);
        auth.recovery = { ...auth.recovery, hashes };
        auth.updatedAt = new Date().toISOString();
        await saveAuth(env, auth);
        await appendEvent(env, {
          level: "warn",
          kind: "auth",
          title: "管理员使用恢复码登录",
          detail: `剩余恢复码 ${hashes.length} 个`
        });
        return issueSession(env, auth, request, { recoveryCodesRemaining: hashes.length });
      }

      // --- Passkey (WebAuthn) login ---
      if (path === "/api/auth/passkey/options" && method === "POST") {
        const auth = normalizeAuth(await getAuth(env));
        if (!auth) return json({ ok: false, error: "尚未初始化管理员账号" }, { status: 400 });
        const passkeys = auth.passkeys || [];
        if (!passkeys.length) {
          return json({ ok: false, error: "尚未绑定任何 Passkey" }, { status: 400 });
        }
        const { challenge, state } = await issueChallenge(env, "auth");
        return json({
          ok: true,
          challenge,
          challengeState: state,
          options: {
            publicKey: {
              challenge,
              rpId: relyingPartyId(url),
              timeout: 60000,
              userVerification: "required",
              allowCredentials: passkeys.map((p) => ({
                type: "public-key",
                id: p.id,
                ...(Array.isArray(p.transports) && p.transports.length
                  ? { transports: p.transports }
                  : {})
              }))
            }
          }
        });
      }

      if (path === "/api/auth/passkey/verify" && method === "POST") {
        const auth = normalizeAuth(await getAuth(env));
        if (!auth) return json({ ok: false, error: "尚未初始化管理员账号" }, { status: 400 });
        const body = await readBody(request);
        const credential = body.credential || body;

        let clientData;
        try {
          clientData = readClientData(credential.clientDataJSON);
        } catch (err) {
          return json({ ok: false, error: err.message }, { status: 400 });
        }
        const challengePayload = await consumeChallenge(
          env,
          String(body.challengeState || ""),
          String(clientData.challenge || ""),
          "auth"
        );
        if (!challengePayload) {
          return json({ ok: false, error: "challenge 无效或已过期，请重新尝试" }, { status: 401 });
        }

        const passkey = findPasskey(auth, String(credential.id || ""));
        if (!passkey) return json({ ok: false, error: "找不到对应的 Passkey" }, { status: 401 });

        const bound = auth.webauthn;
        const origin = expectedOrigin(url);
        const rpId = relyingPartyId(url);
        if (bound && (bound.origin !== origin || bound.rpId !== rpId)) {
          return json(
            {
              ok: false,
              error: `Passkey 已绑定到 ${bound.origin}，当前域名不匹配。请用密码登录后重置 Passkey。`
            },
            { status: 401 }
          );
        }

        try {
          const result = await verifyAssertion({
            rpId,
            origin,
            challenge: String(clientData.challenge || ""),
            clientDataJSON: credential.clientDataJSON,
            authenticatorData: credential.authenticatorData,
            signature: credential.signature,
            jwk: passkey.jwk,
            keyParams: passkey.keyParams,
            storedSignCount: Number(passkey.signCount || 0)
          });
          passkey.signCount = Math.max(Number(passkey.signCount || 0), result.signCount);
          passkey.lastUsedAt = new Date().toISOString();
          auth.updatedAt = new Date().toISOString();
          await saveAuth(env, auth);
          await markChallengeUsed(env, challengePayload);
          await appendEvent(env, {
            level: "ok",
            kind: "auth",
            title: `管理员通过 Passkey「${passkey.name || "Passkey"}」登录`
          });
          return issueSession(env, auth, request);
        } catch (err) {
          return json({ ok: false, error: err.message || "Passkey 验证失败" }, { status: 401 });
        }
      }

      if (path === "/api/auth/logout" && method === "POST") {
        return json(
          { ok: true },
          { headers: { "set-cookie": buildSessionCookie("", { secure: isHttps(request), maxAge: 0 }) } }
        );
      }

      // --- Read-only Egern Widget API ---
      // This dedicated token can read the compact widget payload only. It is
      // separate from API_TOKEN, which authenticates the full admin API.
      if (path === "/api/widget") {
        if (method !== "GET") {
          return json({ ok: false, error: "Method not allowed" }, { status: 405, headers: { allow: "GET" } });
        }

        const expectedToken = String(env.WIDGET_API_TOKEN || "");
        if (!expectedToken) {
          return json({ ok: false, error: "Widget API is not configured" }, { status: 503 });
        }
        const authHeader = request.headers.get("authorization") || "";
        const suppliedToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
        if (!suppliedToken || !timingSafeStringEqual(suppliedToken, expectedToken)) {
          return json({ ok: false, error: "Unauthorized" }, { status: 401 });
        }

        const [settings, rawInstances, states] = await Promise.all([
          getSettings(env),
          listInstancesRaw(env),
          getStates(env)
        ]);
        const timeParts = getLocalTimeParts(settings.timezone);
        const items = [];
        const trafficScopes = [];
        const trafficScopeIndexes = new Map();
        let runningCount = 0;
        let stoppedCount = 0;
        let totalEstimatedUsd = 0;
        let totalActualUsd = 0;
        let totalSavedUsd = 0;
        let totalFull24hUsd = 0;

        for (const inst of rawInstances) {
          const state = states[inst.id] && typeof states[inst.id] === "object" ? states[inst.id] : {};
          const cost = estimateInstanceCost(inst, state, settings, timeParts);
          if (state.status === "Running" || state.status === "Starting") runningCount += 1;
          else if (state.status === "Stopped" || state.status === "Stopping") stoppedCount += 1;
          totalEstimatedUsd += cost.estimatedMonthlyUsd;
          totalActualUsd += cost.actualUsd;
          totalSavedUsd += cost.savedMonthlyUsd;
          totalFull24hUsd += cost.full24hMonthlyUsd;

          const pool = state.trafficPool === "china" || state.trafficPool === "international"
            ? state.trafficPool
            : poolOf(inst.regionId);
          const scopeKey = `${String(inst.accessKeyId || "")}\u0000${pool}`;
          let scopeIndex = trafficScopeIndexes.get(scopeKey);
          const traffic = state.trafficGB;
          let trafficValue = traffic !== null && traffic !== undefined && Number.isFinite(Number(traffic))
            ? Number(traffic)
            : null;
          const quota = inst.quotaGB;
          const quotaValue = quota !== null && quota !== undefined && Number.isFinite(Number(quota))
            ? Number(quota)
            : null;
          const threshold = inst.thresholdGB;
          const thresholdValue = threshold !== null && threshold !== undefined && Number.isFinite(Number(threshold))
            ? Number(threshold)
            : null;
          const observedAt = typeof state.trafficUpdatedAt === "string" && Number.isFinite(Date.parse(state.trafficUpdatedAt))
            ? state.trafficUpdatedAt
            : null;
          if (observedAt === null) trafficValue = null;

          if (scopeIndex === undefined) {
            scopeIndex = trafficScopes.length;
            trafficScopeIndexes.set(scopeKey, scopeIndex);
            trafficScopes.push({
              id: `traffic-${scopeIndex + 1}`,
              pool,
              label: pool === "china" ? "国内 CDT 流量池" : "海外 CDT 流量池",
              credentialHint: String(inst.accessKeyId || "").slice(-4),
              trafficGB: trafficValue,
              quotaGB: quotaValue,
              thresholdGB: thresholdValue,
              quotaConflict: false,
              thresholdConflict: false,
              instanceCount: 0,
              trafficUpdatedAt: observedAt,
              hasError: Boolean(state.lastError || state.trafficError)
            });
          }

          const trafficScope = trafficScopes[scopeIndex];
          trafficScope.instanceCount += 1;
          if (trafficScope.quotaGB !== quotaValue) {
            trafficScope.quotaGB = null;
            trafficScope.quotaConflict = true;
          }
          if (trafficScope.thresholdGB !== thresholdValue) {
            trafficScope.thresholdGB = null;
            trafficScope.thresholdConflict = true;
          }
          const currentTime = trafficScope.trafficUpdatedAt ? Date.parse(trafficScope.trafficUpdatedAt) : -1;
          const candidateTime = observedAt ? Date.parse(observedAt) : -1;
          if (trafficValue !== null && (trafficScope.trafficGB === null || candidateTime > currentTime)) {
            trafficScope.trafficGB = trafficValue;
            trafficScope.trafficUpdatedAt = observedAt;
            trafficScope.hasError = Boolean(state.lastError || state.trafficError);
          }
          trafficScope.hasError = trafficScope.hasError || Boolean(state.lastError || state.trafficError);

          items.push({
            id: String(inst.id || ""),
            instanceId: String(inst.instanceId || ""),
            name: String(inst.name || inst.regionId || "ECS"),
            regionId: String(inst.regionId || ""),
            enabled: inst.enabled !== false,
            trafficScopeId: trafficScope.id,
            trafficPool: pool,
            quotaGB: quotaValue,
            thresholdGB: thresholdValue,
            state: {
              status: ["Running", "Stopped", "Starting", "Stopping", "Pending"].includes(state.status) ? state.status : "Unknown",
              trafficGB: trafficValue,
              trafficUpdatedAt: observedAt,
              checkedAt: typeof state.lastCheckedAt === "string" ? state.lastCheckedAt : null,
              hasError: Boolean(state.lastError || state.trafficError || state.billingError)
            },
            cost: {
              actualUsd: cost.actualUsd,
              estimatedMonthlyUsd: cost.estimatedMonthlyUsd,
              budgetUsd: cost.budgetUsd,
              budgetRatio: cost.budgetRatio,
              savedPercent: cost.savedPercent,
              hasBssBill: cost.hasBssBill,
              currency: cost.currency,
              rateSource: cost.rateSource
            }
          });
        }

        const monthlyBudgetUsd = Number(settings.monthlyBudgetUsd || 0.5);
        const budgetRatio = monthlyBudgetUsd > 0 ? totalEstimatedUsd / monthlyBudgetUsd : 0;
        return json({
          ok: true,
          now: {
            iso: new Date().toISOString(),
            period: timeParts.period,
            hhmm: timeParts.hhmm,
            timezone: settings.timezone
          },
          summary: {
            totalInstances: items.length,
            runningCount,
            stoppedCount,
            totalActualUsd: Number(totalActualUsd.toFixed(4)),
            totalEstimatedUsd: Number(totalEstimatedUsd.toFixed(4)),
            totalSavedUsd: Number(totalSavedUsd.toFixed(4)),
            savedPercent: totalFull24hUsd > 0 ? Number(((totalSavedUsd / totalFull24hUsd) * 100).toFixed(1)) : 0,
            monthlyBudgetUsd,
            budgetRatio: Number(budgetRatio.toFixed(3)),
            remainingBudgetUsd: Number(Math.max(0, monthlyBudgetUsd - totalEstimatedUsd).toFixed(4))
          },
          instances: items,
          trafficScopes
        });
      }

      // --- Authenticated Endpoints ---
      const { auth, user, reason } = await getSessionUser(request, env);
      if (!user) {
        return json(
          {
            ok: false,
            error:
              reason === "api_token_mfa"
                ? "已启用两步验证，API_TOKEN 已被禁用；如确需自动化访问，请显式设置环境变量 API_TOKEN_BYPASS_MFA=true"
                : "未登录或会话已过期"
          },
          { status: 401 }
        );
      }

      if (path === "/api/auth/password" && method === "POST") {
        const body = await readBody(request);
        const oldPassword = String(body.oldPassword || "");
        const newPassword = String(body.newPassword || "");
        if (!(await verifyPassword(oldPassword, auth.passwordHash))) {
          return json({ ok: false, error: "原密码不正确" }, { status: 400 });
        }
        if (newPassword.length < 6) {
          return json({ ok: false, error: "新密码长度至少 6 位" }, { status: 400 });
        }
        auth.passwordHash = await hashPassword(newPassword);
        auth.epoch = Number(auth.epoch || 1) + 1;
        auth.updatedAt = new Date().toISOString();
        await saveAuth(env, auth);
        const token = await issueSessionToken(env, auth.username, auth.epoch);
        return json(
          { ok: true },
          { headers: { "set-cookie": buildSessionCookie(token, { secure: isHttps(request) }) } }
        );
      }

      // --- Security settings: TOTP + Passkey ---
      if (path === "/api/security" && method === "GET") {
        const current = normalizeAuth(auth);
        return json({
          ok: true,
          security: describeSecurity(current),
          currentOrigin: expectedOrigin(url),
          currentRpId: relyingPartyId(url)
        });
      }

      // Step 1: generate a (not yet active) TOTP secret and its enrolment QR code.
      if (path === "/api/security/totp/setup" && method === "POST") {
        const current = normalizeAuth(auth);
        if (current.totp?.enabled) {
          return json({ ok: false, error: "两步验证已启用，请先关闭后再重新绑定" }, { status: 400 });
        }
        const secret = generateTotpSecret();
        current.totp = {
          enabled: false,
          pendingSecretEnc: await encryptSecret(env, secret),
          pendingCreatedAt: new Date().toISOString()
        };
        current.updatedAt = new Date().toISOString();
        await saveAuth(env, current);

        const uri = buildOtpAuthUri({ secret, account: current.username });
        return json({
          ok: true,
          secret,
          secretGrouped: formatSecretGrouped(secret),
          otpauth: uri,
          qr: qrToSvg(uri)
        });
      }

      // Step 2: prove the authenticator works, then activate TOTP + issue recovery codes.
      if (path === "/api/security/totp/enable" && method === "POST") {
        const current = normalizeAuth(auth);
        const body = await readBody(request);
        if (current.totp?.enabled) {
          return json({ ok: false, error: "两步验证已启用" }, { status: 400 });
        }
        const pendingEnc = current.totp?.pendingSecretEnc;
        if (!pendingEnc) {
          return json({ ok: false, error: "请先获取绑定二维码" }, { status: 400 });
        }
        const secret = await decryptSecret(env, pendingEnc);
        const result = await verifyTotp(secret, String(body.code || ""));
        if (!result.valid) {
          return json({ ok: false, error: "验证码不正确，请确认手机时间准确后重试" }, { status: 400 });
        }

        const codes = generateRecoveryCodes();
        const hashes = [];
        for (const code of codes) hashes.push(await hashRecoveryCode(code));

        current.totp = {
          enabled: true,
          secretEnc: pendingEnc,
          enabledAt: new Date().toISOString(),
          lastStep: 0
        };
        current.recovery = { hashes, generatedAt: new Date().toISOString() };
        current.updatedAt = new Date().toISOString();
        await saveAuth(env, current);
        await appendEvent(env, {
          level: "ok",
          kind: "auth",
          title: "管理员启用 TOTP 两步验证",
          detail: `生成 ${codes.length} 个一次性恢复码`
        });
        return json({ ok: true, recoveryCodes: codes });
      }

      // Disabling a second factor always requires the password plus a live code.
      // A one-time recovery code is also accepted so that losing the phone does not
      // leave the account permanently stuck with a factor it can no longer prove.
      if (path === "/api/security/totp/disable" && method === "POST") {
        const current = normalizeAuth(auth);
        const body = await readBody(request);
        const passwordError = await requirePassword(current, body);
        if (passwordError) return json({ ok: false, error: passwordError }, { status: 400 });
        if (!current.totp?.enabled) {
          return json({ ok: false, error: "尚未启用两步验证" }, { status: 400 });
        }

        const code = String(body.code || "");
        const secret = await decryptTotpSecret(env, current);
        const totpResult = await verifyTotp(secret, code);
        let verified = totpResult.valid;
        let usedRecoveryCode = false;
        if (!verified) {
          const hashes = Array.isArray(current.recovery?.hashes) ? current.recovery.hashes : [];
          const index = hashes.indexOf(await hashRecoveryCode(code));
          if (index !== -1) {
            hashes.splice(index, 1);
            current.recovery = { ...current.recovery, hashes };
            verified = true;
            usedRecoveryCode = true;
          }
        }
        if (!verified) {
          return json({ ok: false, error: "动态验证码或恢复码不正确" }, { status: 400 });
        }

        current.totp = null;
        current.recovery = null;
        current.updatedAt = new Date().toISOString();
        await saveAuth(env, current);
        await appendEvent(env, {
          level: "warn",
          kind: "auth",
          title: "管理员关闭 TOTP 两步验证",
          detail: usedRecoveryCode ? "通过一次性恢复码验证" : ""
        });
        return json({ ok: true, usedRecoveryCode });
      }

      if (path === "/api/security/recovery/regenerate" && method === "POST") {
        const current = normalizeAuth(auth);
        const body = await readBody(request);
        const passwordError = await requirePassword(current, body);
        if (passwordError) return json({ ok: false, error: passwordError }, { status: 400 });
        if (!current.totp?.enabled) {
          return json({ ok: false, error: "尚未启用两步验证" }, { status: 400 });
        }
        const result = await verifyTotp(await decryptTotpSecret(env, current), String(body.code || ""));
        if (!result.valid) {
          const hashes = Array.isArray(current.recovery?.hashes) ? current.recovery.hashes : [];
          const index = hashes.indexOf(await hashRecoveryCode(String(body.code || "")));
          if (index === -1) {
            return json({ ok: false, error: "动态验证码或恢复码不正确" }, { status: 400 });
          }
        }
        const codes = generateRecoveryCodes();
        const hashes = [];
        for (const code of codes) hashes.push(await hashRecoveryCode(code));
        current.recovery = { hashes, generatedAt: new Date().toISOString() };
        current.updatedAt = new Date().toISOString();
        await saveAuth(env, current);
        await appendEvent(env, {
          level: "warn",
          kind: "auth",
          title: "重新生成恢复码",
          detail: "旧恢复码全部作废"
        });
        return json({ ok: true, recoveryCodes: codes });
      }

      // --- Passkey management ---
      if (path === "/api/security/passkey/options" && method === "POST") {
        const current = normalizeAuth(auth);
        const origin = expectedOrigin(url);
        const rpId = relyingPartyId(url);
        if (current.webauthn && (current.webauthn.origin !== origin || current.webauthn.rpId !== rpId)) {
          return json(
            {
              ok: false,
              error: `Passkey 已绑定到 ${current.webauthn.origin}，当前域名不匹配。请先重置 Passkey 绑定。`
            },
            { status: 400 }
          );
        }
        const { challenge, state } = await issueChallenge(env, "reg");
        const userId = new Uint8Array(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`cdt:${current.username}`))
        ).slice(0, 16);
        return json({
          ok: true,
          challenge,
          challengeState: state,
          options: {
            publicKey: {
              challenge,
              rp: { name: "Aliyun CDT Tracker", id: rpId },
              user: {
                id: b64uEncode(userId),
                name: current.username,
                displayName: current.username
              },
              pubKeyCredParams: [
                { type: "public-key", alg: -7 },
                { type: "public-key", alg: -257 }
              ],
              timeout: 120000,
              attestation: "none",
              authenticatorSelection: {
                residentKey: "preferred",
                userVerification: "required"
              },
              excludeCredentials: (current.passkeys || []).map((p) => ({
                type: "public-key",
                id: p.id,
                ...(Array.isArray(p.transports) && p.transports.length ? { transports: p.transports } : {})
              }))
            }
          }
        });
      }

      if (path === "/api/security/passkey" && method === "POST") {
        const current = normalizeAuth(auth);
        const body = await readBody(request);
        const credential = body.credential || {};
        const origin = expectedOrigin(url);
        const rpId = relyingPartyId(url);

        // Binding a new credential is a persistence primitive: a stolen session alone
        // must not be enough to add an attacker-controlled passkey.
        const passwordError = await requirePassword(current, body);
        if (passwordError) return json({ ok: false, error: passwordError }, { status: 400 });

        let clientData;
        try {
          clientData = readClientData(credential.clientDataJSON);
        } catch (err) {
          return json({ ok: false, error: err.message }, { status: 400 });
        }
        const challengePayload = await consumeChallenge(
          env,
          String(body.challengeState || ""),
          String(clientData.challenge || ""),
          "reg"
        );
        if (!challengePayload) {
          return json({ ok: false, error: "challenge 无效或已过期，请重新尝试" }, { status: 400 });
        }
        if (current.webauthn && (current.webauthn.origin !== origin || current.webauthn.rpId !== rpId)) {
          return json(
            { ok: false, error: `Passkey 已绑定到 ${current.webauthn.origin}，当前域名不匹配` },
            { status: 400 }
          );
        }

        try {
          const verified = await verifyRegistration({
            rpId,
            origin,
            challenge: String(clientData.challenge || ""),
            clientDataJSON: credential.clientDataJSON,
            attestationObject: credential.attestationObject,
            transports: credential.transports
          });
          if (findPasskey(current, verified.credentialId)) {
            return json({ ok: false, error: "该 Passkey 已绑定过了" }, { status: 400 });
          }
          const passkeys = current.passkeys || [];
          if (passkeys.length >= 8) {
            return json({ ok: false, error: "最多绑定 8 个 Passkey" }, { status: 400 });
          }
          passkeys.push({
            id: verified.credentialId,
            name: String(body.name || "").trim().slice(0, 32) || "Passkey",
            jwk: verified.jwk,
            keyParams: verified.keyParams,
            alg: verified.alg,
            signCount: verified.signCount,
            transports: verified.transports,
            backupEligible: verified.backupEligible,
            aaguid: verified.aaguid,
            createdAt: new Date().toISOString(),
            lastUsedAt: ""
          });
          current.passkeys = passkeys;
          current.webauthn = { rpId, origin };
          current.updatedAt = new Date().toISOString();
          await saveAuth(env, current);
          await markChallengeUsed(env, challengePayload);
          await appendEvent(env, {
            level: "ok",
            kind: "auth",
            title: "绑定新的 Passkey",
            detail: passkeys[passkeys.length - 1].name
          });
          return json({ ok: true, security: describeSecurity(current) });
        } catch (err) {
          return json({ ok: false, error: err.message || "Passkey 绑定失败" }, { status: 400 });
        }
      }

      if (path === "/api/security/passkey/remove" && method === "POST") {
        const current = normalizeAuth(auth);
        const body = await readBody(request);
        const passwordError = await requirePassword(current, body);
        if (passwordError) return json({ ok: false, error: passwordError }, { status: 400 });
        const id = String(body.id || "");
        const remaining = (current.passkeys || []).filter((p) => p.id !== id);
        if (remaining.length === (current.passkeys || []).length) {
          return json({ ok: false, error: "Passkey 不存在" }, { status: 404 });
        }
        if (!remaining.length && current.totp?.enabled !== true) {
          return json(
            { ok: false, error: "删除最后一个 Passkey 前请先启用 TOTP，否则会失去全部两步验证" },
            { status: 400 }
          );
        }
        current.passkeys = remaining;
        if (!remaining.length) current.webauthn = null;
        current.updatedAt = new Date().toISOString();
        await saveAuth(env, current);
        await appendEvent(env, { level: "warn", kind: "auth", title: "删除 Passkey" });
        return json({ ok: true, security: describeSecurity(current) });
      }

      // Escape hatch when the panel domain changed and the credentials no longer match.
      if (path === "/api/security/passkey/reset" && method === "POST") {
        const current = normalizeAuth(auth);
        const body = await readBody(request);
        const passwordError = await requirePassword(current, body);
        if (passwordError) return json({ ok: false, error: passwordError }, { status: 400 });
        current.passkeys = [];
        current.webauthn = null;
        current.updatedAt = new Date().toISOString();
        await saveAuth(env, current);
        await appendEvent(env, { level: "warn", kind: "auth", title: "重置全部 Passkey 绑定" });
        return json({ ok: true, security: describeSecurity(current) });
      }

      // Overview dashboard payload
      if (path === "/api/overview" && method === "GET") {
        const [settings, rawInstances, states, events] = await Promise.all([
          getSettings(env),
          listInstancesRaw(env),
          getStates(env),
          getEvents(env)
        ]);
        const timeParts = getLocalTimeParts(settings.timezone);
        const items = [];
        let runningCount = 0;
        let stoppedCount = 0;
        let totalTrafficGB = 0;
        let totalEstimatedUsd = 0;
        let totalActualUsd = 0;
        let totalSavedUsd = 0;
        let totalFull24hUsd = 0;

        for (const inst of rawInstances) {
          const safe = await sanitizeInstanceForClient(inst);
          const st = states[inst.id] || {};
          const cost = estimateInstanceCost(inst, st, settings, timeParts);
          if (st.status === "Running" || st.status === "Starting") runningCount += 1;
          else if (st.status === "Stopped" || st.status === "Stopping") stoppedCount += 1;
          totalTrafficGB += Number(st.trafficGB || 0);
          totalEstimatedUsd += cost.estimatedMonthlyUsd;
          totalActualUsd += cost.actualUsd;
          totalSavedUsd += cost.savedMonthlyUsd;
          totalFull24hUsd += cost.full24hMonthlyUsd;
          items.push({ ...safe, state: st, cost });
        }

        const globalBudget = Number(settings.monthlyBudgetUsd || 0.5);
        const budgetRatio = globalBudget > 0 ? totalEstimatedUsd / globalBudget : 0;

        return json({
          ok: true,
          username: user,
          now: {
            iso: new Date().toISOString(),
            ...timeParts,
            timezone: settings.timezone
          },
          settings: {
            ...settings,
            hasEnvWebhook: Boolean(env.WEBHOOK_URL)
          },
          summary: {
            totalInstances: items.length,
            runningCount,
            stoppedCount,
            totalTrafficGB: Number(totalTrafficGB.toFixed(2)),
            totalActualUsd: Number(totalActualUsd.toFixed(4)),
            totalEstimatedUsd: Number(totalEstimatedUsd.toFixed(4)),
            totalFull24hUsd: Number(totalFull24hUsd.toFixed(4)),
            totalSavedUsd: Number(totalSavedUsd.toFixed(4)),
            savedPercent:
              totalFull24hUsd > 0
                ? Number(((totalSavedUsd / totalFull24hUsd) * 100).toFixed(1))
                : 0,
            monthlyBudgetUsd: globalBudget,
            budgetRatio: Number(budgetRatio.toFixed(3)),
            remainingBudgetUsd: Number(Math.max(0, globalBudget - totalEstimatedUsd).toFixed(4))
          },
          instances: items,
          events: events.slice(0, 50)
        });
      }

      // Create / update instance
      if (path === "/api/instances" && method === "POST") {
        const body = await readBody(request);
        const saved = await upsertInstance(env, body);
        await appendEvent(env, {
          level: "info",
          kind: "config",
          instanceId: saved.instanceId,
          instanceName: saved.name,
          title: body.id ? "更新实例配置" : "新增账号/实例",
          detail: `${saved.regionId} · 阈值 ${saved.thresholdGB}GB · 窗口 ${
            saved.nightStopEnabled ? `${saved.activeStartTime}-${saved.activeEndTime}` : "全天"
          }`
        });
        return json({ ok: true, instance: await sanitizeInstanceForClient(saved) });
      }

      // Instance-specific routes: /api/instances/:id and /api/instances/:id/action
      const instMatch = /^\/api\/instances\/([^/]+)(\/action)?$/.exec(path);
      if (instMatch) {
        const id = decodeURIComponent(instMatch[1]);
        const isAction = Boolean(instMatch[2]);

        if (!isAction && method === "DELETE") {
          const deleted = await deleteInstance(env, id);
          if (!deleted) return json({ ok: false, error: "实例不存在" }, { status: 404 });
          await appendEvent(env, {
            level: "info",
            kind: "config",
            title: "删除实例",
            detail: `ID: ${id}`
          });
          return json({ ok: true });
        }

        if (isAction && method === "POST") {
          const body = await readBody(request);
          const action = String(body.action || "");
          const list = await listInstancesDecrypted(env);
          const inst = list.find((x) => x.id === id);
          if (!inst) return json({ ok: false, error: "实例不存在" }, { status: 404 });

          const settings = await getSettings(env);
          const states = await getStates(env);

          if (action === "start") {
            await startEcsInstance(inst);
            states[inst.id] = { ...(states[inst.id] || {}), status: "Starting", lastAction: "manual-start" };
            await saveStates(env, states);
            await appendEvent(env, {
              level: "ok",
              kind: "manual",
              instanceId: inst.instanceId,
              instanceName: inst.name,
              title: "手动开机指令已下发"
            });
            return json({ ok: true, status: "Starting" });
          }

          if (action === "stop") {
            const mode = body.mode === "KeepCharging" ? "KeepCharging" : (inst.stoppedMode || "StopCharging");
            const actualMode = await stopEcsInstance(inst, mode, true);
            states[inst.id] = {
              ...(states[inst.id] || {}),
              status: "Stopping",
              stoppedMode: actualMode,
              lastAction: "manual-stop"
            };
            await saveStates(env, states);
            await appendEvent(env, {
              level: "info",
              kind: "manual",
              instanceId: inst.instanceId,
              instanceName: inst.name,
              title: `手动${actualMode === "StopCharging" ? "节省停机" : "停机"}指令已下发`
            });
            return json({ ok: true, status: "Stopping", stoppedMode: actualMode });
          }

          if (action === "sync") {
            const res = await reconcileInstance(env, inst, states[inst.id], settings, {
              source: "manual",
              forceBilling: true
            });
            states[inst.id] = res.state;
            await saveStates(env, states);
            return json({ ok: true, state: res.state, actions: res.actions, cost: res.cost });
          }

          return json({ ok: false, error: "未知操作类型" }, { status: 400 });
        }
      }

      // Sync all instances
      if ((path === "/api/sync" && method === "POST") || path === "/check") {
        const result = await reconcileAll(env, { source: "manual", forceBilling: true });
        return json(result);
      }

      // Settings
      if (path === "/api/settings" && method === "GET") {
        const settings = await getSettings(env);
        return json({ ok: true, settings });
      }
      if (path === "/api/settings" && method === "PUT") {
        const body = await readBody(request);
        const next = await saveSettings(env, {
          timezone: String(body.timezone || "Asia/Shanghai"),
          monthlyBudgetUsd: Math.max(0, Number(body.monthlyBudgetUsd ?? 0.5)),
          budgetGuardEnabled: Boolean(body.budgetGuardEnabled),
          billingEnabled: Boolean(body.billingEnabled),
          webhookEnabled: Boolean(body.webhookEnabled),
          webhookUrl: String(body.webhookUrl || "").trim(),
          usdToCnyRate: Math.max(1, Number(body.usdToCnyRate || 7.25))
        });
        await appendEvent(env, {
          level: "info",
          kind: "settings",
          title: "更新系统设置",
          detail: `全局月预算 $${next.monthlyBudgetUsd.toFixed(2)} · 时区 ${next.timezone}`
        });
        return json({ ok: true, settings: next });
      }

      // Webhook test / legacy notify-traffic
      if ((path === "/api/webhook/test" && method === "POST") || path === "/notify-traffic") {
        const settings = await getSettings(env);
        const rawInstances = await listInstancesRaw(env);
        const states = await getStates(env);
        const lines = rawInstances.map((inst) => {
          const st = states[inst.id] || {};
          return `• ${inst.name} (${inst.regionId}): ${st.status || "未知"} | CDT ${Number(
            st.trafficGB || 0
          ).toFixed(2)}/${inst.quotaGB} GB`;
        });
        const sent = await sendWebhook(env, { ...settings, webhookEnabled: true }, {
          title: "Aliyun CDT Tracker 状态汇总",
          content: lines.length > 0 ? lines.join("\n") : "当前暂无已配置实例"
        });
        return json({ ok: true, webhookSent: sent });
      }

      // Events clear
      if (path === "/api/events" && method === "DELETE") {
        await env.STATE.put("sys:events", "[]");
        return json({ ok: true });
      }

      return json({ ok: false, error: "Not Found" }, { status: 404 });
    } catch (err) {
      console.error("Worker error:", err);
      return json({ ok: false, error: err?.message || String(err) }, { status: 500 });
    }
  }
};
