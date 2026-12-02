// KV persistence layer for auth, settings, multi-account instances, runtime state, and events.

import { encryptSecret, decryptSecret, maskSecret } from "./crypto.js";

const KEY_AUTH = "sys:auth";
const KEY_SETTINGS = "sys:settings";
const KEY_INSTANCES = "sys:instances";
const KEY_STATES = "sys:states";
const KEY_EVENTS = "sys:events";

export const DEFAULT_SETTINGS = {
  timezone: "Asia/Shanghai",
  monthlyBudgetUsd: 0.5,
  budgetGuardEnabled: true,
  billingEnabled: true,
  webhookUrl: "",
  webhookEnabled: true,
  defaultNightStopEnabled: true,
  defaultStartTime: "08:00",
  defaultEndTime: "23:00",
  usdToCnyRate: 7.25
};

async function kvGetJson(env, key, fallback) {
  if (!env.STATE) return fallback;
  const raw = await env.STATE.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function kvPutJson(env, key, value) {
  if (!env.STATE) return;
  await env.STATE.put(key, JSON.stringify(value));
}

// --- Auth ---
export async function getAuth(env) {
  return kvGetJson(env, KEY_AUTH, null);
}

export async function saveAuth(env, auth) {
  await kvPutJson(env, KEY_AUTH, auth);
}

// Normalises the security-related parts of the admin record so older deployments
// (which only stored username/passwordHash/epoch) keep working unchanged.
export function normalizeAuth(auth) {
  if (!auth) return null;
  return {
    ...auth,
    epoch: Number(auth.epoch || 0),
    totp: auth.totp && typeof auth.totp === "object" ? auth.totp : null,
    recovery: auth.recovery && typeof auth.recovery === "object" ? auth.recovery : null,
    passkeys: Array.isArray(auth.passkeys) ? auth.passkeys : [],
    webauthn: auth.webauthn && typeof auth.webauthn === "object" ? auth.webauthn : null
  };
}

// Client-safe summary of the second-factor configuration.
export function describeSecurity(auth) {
  const passkeys = Array.isArray(auth?.passkeys) ? auth.passkeys : [];
  return {
    totpEnabled: Boolean(auth?.totp?.enabled),
    totpEnabledAt: auth?.totp?.enabled ? auth.totp.enabledAt || "" : "",
    recoveryCodesRemaining: Array.isArray(auth?.recovery?.hashes) ? auth.recovery.hashes.length : 0,
    passkeyCount: passkeys.length,
    passkeys: passkeys.map((p) => ({
      id: p.id,
      name: p.name || "Passkey",
      createdAt: p.createdAt || "",
      lastUsedAt: p.lastUsedAt || "",
      signCount: Number(p.signCount || 0),
      backupEligible: Boolean(p.backupEligible)
    })),
    webauthnBound: auth?.webauthn ? { rpId: auth.webauthn.rpId, origin: auth.webauthn.origin } : null
  };
}

export function findPasskey(auth, id) {
  const list = Array.isArray(auth?.passkeys) ? auth.passkeys : [];
  return list.find((p) => p.id === id) || null;
}

// --- Settings ---
export async function getSettings(env) {
  const stored = await kvGetJson(env, KEY_SETTINGS, {});
  return {
    ...DEFAULT_SETTINGS,
    timezone: env.TRAFFIC_RESET_TIMEZONE || DEFAULT_SETTINGS.timezone,
    ...stored
  };
}

export async function saveSettings(env, patch) {
  const current = await getSettings(env);
  const next = { ...current, ...patch };
  await kvPutJson(env, KEY_SETTINGS, next);
  return next;
}

// --- Instances (Multi-Account) ---
export function poolOf(regionId) {
  const r = String(regionId || "").trim();
  if (r.startsWith("cn-hongkong")) return "international";
  if (r.startsWith("cn-")) return "china";
  return "international";
}

export function defaultQuotaForRegion(regionId) {
  return poolOf(regionId) === "china" ? 20 : 200;
}

export function normalizeInstanceInput(input, existing = null) {
  const regionId = String(input.regionId ?? existing?.regionId ?? "ap-northeast-1").trim();
  const defaultQuota = defaultQuotaForRegion(regionId);
  const quotaGB = clampNumber(input.quotaGB ?? existing?.quotaGB, 1, 10000, defaultQuota);
  const thresholdGB = clampNumber(
    input.thresholdGB ?? existing?.thresholdGB,
    1,
    quotaGB,
    Math.min(quotaGB, defaultQuota === 20 ? 18 : 180)
  );
  const alertLevels = parseAlertLevels(
    input.alertLevelsGB ?? existing?.alertLevelsGB ?? (defaultQuota === 20 ? [10, 18] : [100, 180])
  );
  const site = input.site === "china" ? "china" : (existing?.site || "international");
  const stoppedMode = input.stoppedMode === "KeepCharging" ? "KeepCharging" : "StopCharging";

  return {
    id: existing?.id || input.id || `inst_${crypto.randomUUID().slice(0, 8)}`,
    name: String(input.name ?? existing?.name ?? regionId).trim() || regionId,
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : (existing?.enabled ?? true),
    site,
    regionId,
    instanceId: String(input.instanceId ?? existing?.instanceId ?? "").trim(),
    accessKeyId: String(input.accessKeyId ?? existing?.accessKeyId ?? "").trim(),
    accessKeySecretEnc: existing?.accessKeySecretEnc || "",
    quotaGB,
    thresholdGB,
    stopOnTrafficThreshold:
      input.stopOnTrafficThreshold !== undefined
        ? Boolean(input.stopOnTrafficThreshold)
        : (existing?.stopOnTrafficThreshold ?? true),
    alertLevelsGB: alertLevels,
    stoppedMode,
    keepaliveEnabled:
      input.keepaliveEnabled !== undefined
        ? Boolean(input.keepaliveEnabled)
        : (existing?.keepaliveEnabled ?? true),
    nightStopEnabled:
      input.nightStopEnabled !== undefined
        ? Boolean(input.nightStopEnabled)
        : (existing?.nightStopEnabled ?? true),
    activeStartTime: validateHHMM(input.activeStartTime ?? existing?.activeStartTime, "08:00"),
    activeEndTime: validateHHMM(input.activeEndTime ?? existing?.activeEndTime, "23:00"),
    hourlyPriceUsd: clampNumber(input.hourlyPriceUsd ?? existing?.hourlyPriceUsd, 0, 10, 0.0006),
    fixedMonthlyUsd: clampNumber(input.fixedMonthlyUsd ?? existing?.fixedMonthlyUsd, 0, 100, 0.0),
    monthlyBudgetUsd: clampNumber(input.monthlyBudgetUsd ?? existing?.monthlyBudgetUsd, 0, 1000, 0.25),
    budgetGuardEnabled:
      input.budgetGuardEnabled !== undefined
        ? Boolean(input.budgetGuardEnabled)
        : (existing?.budgetGuardEnabled ?? true),
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function validateHHMM(val, fallback) {
  const s = String(val || "").trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return s;
  return fallback;
}

export function parseAlertLevels(raw) {
  if (Array.isArray(raw)) {
    return raw.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  }
  return String(raw || "")
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
}

export async function listInstancesRaw(env) {
  const list = await kvGetJson(env, KEY_INSTANCES, null);
  if (Array.isArray(list)) return list;
  // Auto-migrate legacy single-instance env config if KV list doesn't exist yet
  if (env.ACCESS_KEY_ID && env.ACCESS_KEY_SECRET && env.ECS_INSTANCE_ID && env.REGION_ID) {
    const enc = await encryptSecret(env, env.ACCESS_KEY_SECRET);
    const migrated = normalizeInstanceInput({
      id: "inst_default",
      name: `${env.REGION_ID} 默认节点`,
      site: "international",
      regionId: env.REGION_ID,
      instanceId: env.ECS_INSTANCE_ID,
      accessKeyId: env.ACCESS_KEY_ID,
      thresholdGB: Number(env.TRAFFIC_THRESHOLD_GB) || 180,
      alertLevelsGB: env.TRAFFIC_ALERT_LEVELS_GB || "100,180",
      stopOnTrafficThreshold: String(env.STOP_ON_TRAFFIC_THRESHOLD ?? "true").toLowerCase() !== "false",
      nightStopEnabled: true,
      activeStartTime: "08:00",
      activeEndTime: "23:00",
      hourlyPriceUsd: 0.0006,
      monthlyBudgetUsd: 0.25
    });
    migrated.accessKeySecretEnc = enc;
    await kvPutJson(env, KEY_INSTANCES, [migrated]);
    return [migrated];
  }
  return [];
}

export async function listInstancesDecrypted(env) {
  const rawList = await listInstancesRaw(env);
  const result = [];
  for (const inst of rawList) {
    let secret = "";
    try {
      secret = await decryptSecret(env, inst.accessKeySecretEnc);
    } catch {
      secret = "";
    }
    result.push({ ...inst, accessKeySecret: secret });
  }
  return result;
}

export async function sanitizeInstanceForClient(inst) {
  const { accessKeySecretEnc, accessKeySecret, ...safe } = inst;
  return {
    ...safe,
    accessKeyIdMasked: maskSecret(inst.accessKeyId),
    hasSecret: Boolean(accessKeySecretEnc || accessKeySecret)
  };
}

export async function upsertInstance(env, input) {
  const list = await listInstancesRaw(env);
  const existingIdx = input.id ? list.findIndex((x) => x.id === input.id) : -1;
  const existing = existingIdx >= 0 ? list[existingIdx] : null;
  const next = normalizeInstanceInput(input, existing);
  if (!next.instanceId || !next.regionId || !next.accessKeyId) {
    throw new Error("请填写完整的地域、实例 ID 和 AccessKey ID");
  }
  if (input.accessKeySecret && String(input.accessKeySecret).trim()) {
    next.accessKeySecretEnc = await encryptSecret(env, String(input.accessKeySecret).trim());
  } else if (!existing?.accessKeySecretEnc) {
    throw new Error("新建实例必须填写 AccessKey Secret");
  }
  if (existingIdx >= 0) {
    list[existingIdx] = next;
  } else {
    list.push(next);
  }
  await kvPutJson(env, KEY_INSTANCES, list);
  return next;
}

export async function deleteInstance(env, id) {
  const list = await listInstancesRaw(env);
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return false;
  await kvPutJson(env, KEY_INSTANCES, next);
  const states = await getStates(env);
  delete states[id];
  await saveStates(env, states);
  return true;
}

// --- Runtime States ---
export async function getStates(env) {
  return kvGetJson(env, KEY_STATES, {});
}

export async function saveStates(env, states) {
  await kvPutJson(env, KEY_STATES, states);
}

// --- Events Log (Ring buffer of last 100 events) ---
export async function getEvents(env) {
  return kvGetJson(env, KEY_EVENTS, []);
}

export async function appendEvent(env, event) {
  const list = await getEvents(env);
  const entry = {
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    level: event.level || "info", // info | ok | warn | error
    kind: event.kind || "system",
    instanceId: event.instanceId || "",
    instanceName: event.instanceName || "",
    title: event.title || "",
    detail: event.detail || ""
  };
  list.unshift(entry);
  if (list.length > 100) list.length = 100;
  await kvPutJson(env, KEY_EVENTS, list);
  return entry;
}
