// Aliyun OpenAPI client (ECS, CDT, BSS) using Web Crypto HMAC-SHA1 RPC signing.

import { poolOf } from "./store.js";

const API_VERSION = {
  cdt: "2021-08-13",
  ecs: "2014-05-26",
  bss: "2017-12-14"
};

const BSS_DOMAINS = {
  china: "business.aliyuncs.com",
  international: "business.ap-southeast-1.aliyuncs.com"
};

const SITE_ERROR_HINTS = ["AuthSiteFail", "NotApplicable", "site matches", "AuthPrincipal"];

function percentEncode(str) {
  return encodeURIComponent(str)
    .replace(/!/g, "%21")
    .replace(/'/g, "%27")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\*/g, "%2A")
    .replace(/%7E/g, "~");
}

async function hmacSha1Base64(key, data) {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data));
  let binary = "";
  const bytes = new Uint8Array(sig);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

async function signRpc(params, accessKeySecret, method = "POST") {
  const canonical = Object.keys(params)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(String(params[k]))}`)
    .join("&");
  const stringToSign = `${method.toUpperCase()}&${percentEncode("/")}&${percentEncode(canonical)}`;
  return hmacSha1Base64(`${accessKeySecret}&`, stringToSign);
}

function redactError(text) {
  return String(text || "")
    .replace(/\b(Signature|AccessKeyId|AccessKeySecret|SignatureNonce)=([^&\s'"]+)/gi, "$1=***")
    .slice(0, 260);
}

export async function requestAliyun(creds, domain, params) {
  const method = "POST";
  const finalParams = {
    ...params,
    AccessKeyId: creds.accessKeyId,
    Format: "JSON",
    SignatureMethod: "HMAC-SHA1",
    SignatureVersion: "1.0",
    SignatureNonce: crypto.randomUUID(),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z")
  };
  finalParams.Signature = await signRpc(finalParams, creds.accessKeySecret, method);
  const queryString = Object.keys(finalParams)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(String(finalParams[k]))}`)
    .join("&");

  const res = await fetch(`https://${domain}/?${queryString}`, { method });
  const text = await res.text();
  if (!res.ok) {
    let parsedMsg = text;
    try {
      const j = JSON.parse(text);
      if (j.Code || j.Message) parsedMsg = `${j.Code || res.status}: ${j.Message || text}`;
    } catch {
      // keep raw text
    }
    throw new Error(redactError(`Aliyun API (${domain}) ${res.status} - ${parsedMsg}`));
  }
  return JSON.parse(text);
}

// --- ECS ---
export async function getInstanceInfo(inst) {
  const domain = `ecs.${inst.regionId}.aliyuncs.com`;
  const data = await requestAliyun(inst, domain, {
    Action: "DescribeInstances",
    Version: API_VERSION.ecs,
    RegionId: inst.regionId,
    InstanceIds: JSON.stringify([inst.instanceId])
  });
  const list = data?.Instances?.Instance || [];
  if (list.length === 0) {
    throw new Error(`ECS 实例不存在或已释放: ${inst.instanceId} (${inst.regionId})`);
  }
  const item = list[0];
  const eip = item?.EipAddress?.IpAddress || "";
  const pubList = item?.PublicIpAddress?.IpAddress || [];
  const publicIp = eip || (Array.isArray(pubList) ? pubList[0] : "") || "";

  return {
    status: String(item.Status || "Unknown"),
    stoppedMode: String(item.StoppedMode || ""),
    publicIp: String(publicIp),
    regionId: String(item.RegionId || inst.regionId),
    instanceName: String(item.InstanceName || ""),
    instanceType: String(item.InstanceType || ""),
    cpu: Number(item.Cpu || 0),
    memoryMB: Number(item.Memory || 0),
    chargeType: String(item.InstanceChargeType || ""),
    spotStrategy: String(item.SpotStrategy || "")
  };
}

export async function startEcsInstance(inst) {
  const domain = `ecs.${inst.regionId}.aliyuncs.com`;
  return requestAliyun(inst, domain, {
    Action: "StartInstance",
    Version: API_VERSION.ecs,
    RegionId: inst.regionId,
    InstanceId: inst.instanceId
  });
}

export async function stopEcsInstance(inst, mode = "StopCharging", fallback = true) {
  const domain = `ecs.${inst.regionId}.aliyuncs.com`;
  const targetMode = mode === "KeepCharging" ? "KeepCharging" : "StopCharging";
  try {
    await requestAliyun(inst, domain, {
      Action: "StopInstance",
      Version: API_VERSION.ecs,
      RegionId: inst.regionId,
      InstanceId: inst.instanceId,
      ForceStop: "false",
      StoppedMode: targetMode
    });
    return targetMode;
  } catch (err) {
    if (fallback && targetMode === "StopCharging") {
      await requestAliyun(inst, domain, {
        Action: "StopInstance",
        Version: API_VERSION.ecs,
        RegionId: inst.regionId,
        InstanceId: inst.instanceId,
        ForceStop: "false",
        StoppedMode: "KeepCharging"
      });
      return "KeepCharging";
    }
    throw err;
  }
}

// --- CDT ---
export async function getCdtTrafficGB(inst) {
  const domain = "cdt.aliyuncs.com";
  const details = [];
  let nextToken = "";
  let complete = false;

  for (let page = 0; page < 5; page++) {
    const params = {
      Action: "ListCdtInternetTraffic",
      Version: API_VERSION.cdt
    };
    if (nextToken) params.NextToken = nextToken;
    const data = await requestAliyun(inst, domain, params);
    const payload = data?.Data && typeof data.Data === "object" ? data.Data : data;
    const rows =
      payload?.TrafficDetails?.TrafficDetail ||
      payload?.TrafficDetails ||
      [];
    if (Array.isArray(rows)) details.push(...rows);
    nextToken = String(data?.NextToken || payload?.NextToken || "").trim();
    if (!nextToken) {
      complete = true;
      break;
    }
  }

  const pool = poolOf(inst.regionId);
  let poolBytes = 0;
  let totalBytes = 0;
  let matchedRegionRows = 0;

  for (const row of details) {
    const bytes = Number(row?.Traffic ?? row?.TrafficBytes ?? row?.Bytes ?? 0);
    if (!Number.isFinite(bytes)) continue;
    totalBytes += bytes;
    const rowRegion = String(row?.BusinessRegionId || row?.RegionId || "").trim();
    if (rowRegion && poolOf(rowRegion) === pool) {
      poolBytes += bytes;
      matchedRegionRows += 1;
    }
  }

  // If API returned rows with BusinessRegionId, use pool-filtered total; otherwise fall back to totalBytes
  const effectiveBytes = matchedRegionRows > 0 ? poolBytes : (details.length > 0 ? totalBytes : 0);
  return {
    trafficGB: Number((effectiveBytes / 1024 ** 3).toFixed(3)),
    pool,
    complete,
    rowCount: details.length
  };
}

// --- BSS (Billing & Balance) ---
function looksLikeSiteError(err) {
  const msg = String(err?.message || err || "");
  return SITE_ERROR_HINTS.some((hint) => msg.includes(hint));
}

async function bssWithSiteFallback(inst, action, params = {}) {
  const primarySite = inst.site === "china" ? "china" : "international";
  const secondarySite = primarySite === "china" ? "international" : "china";
  try {
    const data = await requestAliyun(inst, BSS_DOMAINS[primarySite], {
      Action: action,
      Version: API_VERSION.bss,
      ...params
    });
    return { data, site: primarySite };
  } catch (err) {
    if (!looksLikeSiteError(err)) throw err;
    const data = await requestAliyun(inst, BSS_DOMAINS[secondarySite], {
      Action: action,
      Version: API_VERSION.bss,
      ...params
    });
    return { data, site: secondarySite };
  }
}

export async function getInstanceBill(inst, billingCycle) {
  let total = 0;
  let currency = "";
  let site = inst.site || "international";
  let nextToken = "";

  for (let page = 0; page < 10; page++) {
    const params = {
      BillingCycle: billingCycle,
      InstanceID: inst.instanceId,
      Granularity: "MONTHLY",
      MaxResults: "300"
    };
    if (nextToken) params.NextToken = nextToken;
    const res = await bssWithSiteFallback(inst, "DescribeInstanceBill", params);
    site = res.site;
    const payload = res.data?.Data || {};
    let items = payload.Items || [];
    if (items && !Array.isArray(items) && Array.isArray(items.Item)) {
      items = items.Item;
    }
    if (Array.isArray(items)) {
      for (const item of items) {
        const amt = Number(item?.PretaxAmount ?? 0);
        if (Number.isFinite(amt)) total += amt;
        if (!currency && item?.Currency) currency = String(item.Currency);
      }
    }
    nextToken = String(payload.NextToken || "");
    if (!nextToken) break;
  }

  return {
    monthlyCost: Number(total.toFixed(4)),
    currency: currency || (site === "china" ? "CNY" : "USD"),
    site
  };
}

export async function getAccountBalance(inst) {
  const res = await bssWithSiteFallback(inst, "QueryAccountBalance");
  const payload = res.data?.Data || {};
  const amount = Number(String(payload.AvailableAmount ?? "0").replace(/,/g, ""));
  return {
    balance: Number.isFinite(amount) ? Number(amount.toFixed(2)) : 0,
    currency: String(payload.Currency || (res.site === "china" ? "CNY" : "USD")),
    site: res.site
  };
}
