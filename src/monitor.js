// Core monitoring, night economical stop, monthly cost estimation, budget guard, and notifications.

import {
  getInstanceInfo,
  getCdtTrafficGB,
  startEcsInstance,
  stopEcsInstance,
  getInstanceBill,
  getAccountBalance
} from "./aliyun.js";
import {
  getSettings,
  listInstancesDecrypted,
  getStates,
  saveStates,
  appendEvent
} from "./store.js";

const BILLING_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// --- Timezone & Window helpers ---
export function getLocalTimeParts(timeZone, date = new Date()) {
  const tz = timeZone || "Asia/Shanghai";
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
    const parts = {};
    for (const p of fmt.formatToParts(date)) {
      if (p.type !== "literal") parts[p.type] = p.value;
    }
    const year = Number(parts.year);
    const month = Number(parts.month);
    const day = Number(parts.day);
    const hour = Number(parts.hour) % 24;
    const minute = Number(parts.minute);
    const daysInMonth = new Date(year, month, 0).getDate();
    return {
      year,
      month,
      day,
      hour,
      minute,
      daysInMonth,
      minuteOfDay: hour * 60 + minute,
      period: `${parts.year}-${parts.month}`,
      hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
    };
  } catch {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hour = date.getUTCHours();
    const minute = date.getUTCMinutes();
    const daysInMonth = new Date(year, month, 0).getDate();
    return {
      year,
      month,
      day,
      hour,
      minute,
      daysInMonth,
      minuteOfDay: hour * 60 + minute,
      period: `${year}-${String(month).padStart(2, "0")}`,
      hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
    };
  }
}

export function hhmmToMinutes(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || "").trim());
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function evaluateActiveWindow(inst, timeParts) {
  if (!inst.nightStopEnabled) {
    return {
      inWindow: true,
      dailyActiveHours: 24,
      dailyStoppedHours: 0,
      summary: "全天运行 (24h)"
    };
  }
  const start = hhmmToMinutes(inst.activeStartTime);
  const end = hhmmToMinutes(inst.activeEndTime);
  if (start < 0 || end < 0 || start === end) {
    return {
      inWindow: true,
      dailyActiveHours: 24,
      dailyStoppedHours: 0,
      summary: "全天运行 (24h)"
    };
  }
  const nowMin = timeParts.minuteOfDay;
  let inWindow;
  let activeMinutes;
  let endLabel = inst.activeEndTime;

  if (end > start) {
    inWindow = nowMin >= start && nowMin < end;
    activeMinutes = end - start;
  } else {
    // Overnight window, e.g., 20:00 -> 06:00 or 08:00 -> 00:00
    inWindow = nowMin >= start || nowMin < end;
    activeMinutes = 24 * 60 - start + end;
    endLabel = end === 0 ? "24:00" : `次日 ${inst.activeEndTime}`;
  }

  const dailyActiveHours = Number((activeMinutes / 60).toFixed(2));
  const dailyStoppedHours = Number((24 - dailyActiveHours).toFixed(2));
  return {
    inWindow,
    dailyActiveHours,
    dailyStoppedHours,
    summary: `${inst.activeStartTime}–${endLabel} (${dailyActiveHours}h/天)`
  };
}

// --- Monthly Cost Estimation ---
export function convertToUsd(amount, currency, usdToCnyRate = 7.25) {
  const val = Number(amount);
  if (!Number.isFinite(val)) return 0;
  if (String(currency || "").toUpperCase() === "CNY") {
    return val / (Number(usdToCnyRate) || 7.25);
  }
  return val;
}

export function estimateInstanceCost(inst, state, settings, timeParts) {
  const win = evaluateActiveWindow(inst, timeParts);
  const daysInMonth = timeParts.daysInMonth || 30;
  const fallbackHourly = Number(inst.hourlyPriceUsd ?? 0.0006);
  const fixed = Number(inst.fixedMonthlyUsd ?? 0);
  const rate = Number(settings.usdToCnyRate || 7.25);

  const elapsedHours = Math.max(
    1,
    (timeParts.day - 1) * 24 + timeParts.hour + timeParts.minute / 60
  );
  const elapsedDays = elapsedHours / 24;
  const remainingDays = Math.max(0, daysInMonth - elapsedDays);

  // Real BSS bill in USD (directly from Aliyun DescribeInstanceBill)
  const hasBssBill =
    state?.billingCycle === timeParts.period &&
    state?.monthlyCost !== null &&
    state?.monthlyCost !== undefined &&
    Number.isFinite(Number(state.monthlyCost));

  const actualUsd = hasBssBill
    ? convertToUsd(state.monthlyCost, state.currency, rate)
    : 0;

  // Derive real hourly burn rate from BSS whenever available; fall back to configured price only if no BSS data
  let effectiveHourlyUsd = fallbackHourly;
  let rateSource = "manual";
  if (hasBssBill && actualUsd > 0) {
    // On day 1 before night-stop has cycled, elapsedHours approximates actual run hours;
    // later in the month, scale by active window ratio if nightStopEnabled.
    const estimatedElapsedRunHours =
      timeParts.day <= 1 || !inst.nightStopEnabled
        ? elapsedHours
        : Math.max(1, elapsedDays * win.dailyActiveHours);
    effectiveHourlyUsd = Math.max(0, (actualUsd - fixed * (elapsedDays / daysInMonth)) / estimatedElapsedRunHours);
    rateSource = "bss";
  }

  let estimatedMonthlyUsd;
  let full24hMonthlyUsd;
  if (hasBssBill) {
    // Real BSS spend so far + remaining days projected at real BSS hourly rate
    estimatedMonthlyUsd = actualUsd + effectiveHourlyUsd * remainingDays * win.dailyActiveHours;
    full24hMonthlyUsd = actualUsd + effectiveHourlyUsd * remainingDays * 24;
  } else {
    estimatedMonthlyUsd = win.dailyActiveHours * daysInMonth * fallbackHourly + fixed;
    full24hMonthlyUsd = 24 * daysInMonth * fallbackHourly + fixed;
  }

  const savedMonthlyUsd = Math.max(0, full24hMonthlyUsd - estimatedMonthlyUsd);
  const savedPercent = full24hMonthlyUsd > 0 ? (savedMonthlyUsd / full24hMonthlyUsd) * 100 : 0;

  const budgetUsd = Number(inst.monthlyBudgetUsd ?? 0.25);
  const budgetRatio = budgetUsd > 0 ? estimatedMonthlyUsd / budgetUsd : 0;

  let recommendedMaxHours = 24;
  if (effectiveHourlyUsd > 0 && budgetUsd > 0) {
    const computeBudget = Math.max(0, budgetUsd - fixed);
    recommendedMaxHours = Math.min(24, Number((computeBudget / (daysInMonth * effectiveHourlyUsd)).toFixed(1)));
  }

  return {
    window: win,
    daysInMonth,
    elapsedDays: Number(elapsedDays.toFixed(2)),
    hasBssBill,
    rateSource,
    effectiveHourlyUsd: Number(effectiveHourlyUsd.toFixed(6)),
    actualUsd: Number(actualUsd.toFixed(4)),
    actualRaw: hasBssBill ? Number(state.monthlyCost) : null,
    currency: state?.currency || "USD",
    full24hMonthlyUsd: Number(full24hMonthlyUsd.toFixed(4)),
    savedMonthlyUsd: Number(savedMonthlyUsd.toFixed(4)),
    savedPercent: Number(savedPercent.toFixed(1)),
    estimatedMonthlyUsd: Number(estimatedMonthlyUsd.toFixed(4)),
    budgetUsd,
    budgetRatio: Number(budgetRatio.toFixed(3)),
    recommendedMaxHours
  };
}

// --- Webhook Notifications ---
export async function sendWebhook(env, settings, message) {
  if (!settings.webhookEnabled) return false;
  const targetUrl = settings.webhookUrl || env.WEBHOOK_URL;
  if (!targetUrl) return false;

  const payload = {
    title: message.title,
    content: message.content,
    timestamp: new Date().toISOString()
  };

  const req = new Request(targetUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });

  const useRelay = !settings.webhookUrl && env.WEBHOOK_RELAY;
  const res = useRelay ? await env.WEBHOOK_RELAY.fetch(req) : await fetch(req);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Webhook error: ${res.status} - ${text.slice(0, 120)}`);
  }
  return true;
}

// --- Reconcile Single Instance ---
export async function reconcileInstance(env, inst, state, settings, options = {}) {
  const timeParts = getLocalTimeParts(settings.timezone);
  const nextState = {
    ...(state || {}),
    lastCheckedAt: new Date().toISOString(),
    lastError: ""
  };
  const actions = [];

  if (!inst.enabled) {
    nextState.lastAction = "disabled";
    return { state: nextState, actions, cost: estimateInstanceCost(inst, nextState, settings, timeParts) };
  }

  // 1. Fetch ECS info & CDT traffic in parallel
  const [ecsRes, cdtRes] = await Promise.allSettled([
    getInstanceInfo(inst),
    getCdtTrafficGB(inst)
  ]);

  if (ecsRes.status === "rejected") {
    const msg = ecsRes.reason?.message || String(ecsRes.reason);
    nextState.lastError = msg;
    await appendEvent(env, {
      level: "error",
      kind: "sync_error",
      instanceId: inst.instanceId,
      instanceName: inst.name,
      title: `实例状态查询失败`,
      detail: msg
    });
    return { state: nextState, actions: ["error"], cost: estimateInstanceCost(inst, nextState, settings, timeParts) };
  }

  const info = ecsRes.value;
  nextState.status = info.status;
  nextState.stoppedMode = info.stoppedMode;
  nextState.publicIp = info.publicIp;
  nextState.instanceType = info.instanceType;
  nextState.cpu = info.cpu;
  nextState.memoryMB = info.memoryMB;
  nextState.chargeType = info.chargeType;
  nextState.spotStrategy = info.spotStrategy;

  let trafficGB = Number(nextState.trafficGB || 0);
  if (cdtRes.status === "fulfilled") {
    trafficGB = cdtRes.value.trafficGB;
    nextState.trafficGB = trafficGB;
    nextState.trafficPool = cdtRes.value.pool;
    nextState.trafficUpdatedAt = new Date().toISOString();
  } else {
    nextState.trafficError = cdtRes.reason?.message || String(cdtRes.reason);
  }

  // 2. Refresh BSS Billing & Balance (respecting 30m TTL unless forceBilling)
  const nowMs = Date.now();
  const lastBillMs = nextState.billingUpdatedAt ? Date.parse(nextState.billingUpdatedAt) : 0;
  if (settings.billingEnabled && (options.forceBilling || nowMs - lastBillMs >= BILLING_CACHE_TTL_MS)) {
    const [billRes, balRes] = await Promise.allSettled([
      getInstanceBill(inst, timeParts.period),
      getAccountBalance(inst)
    ]);
    const billErrors = [];
    if (billRes.status === "fulfilled") {
      nextState.monthlyCost = billRes.value.monthlyCost;
      nextState.currency = billRes.value.currency;
      nextState.billingCycle = timeParts.period;
      nextState.detectedSite = billRes.value.site;
    } else {
      billErrors.push(billRes.reason?.message || String(billRes.reason));
    }
    if (balRes.status === "fulfilled") {
      nextState.balance = balRes.value.balance;
      nextState.currency = nextState.currency || balRes.value.currency;
      nextState.detectedSite = nextState.detectedSite || balRes.value.site;
    } else {
      billErrors.push(balRes.reason?.message || String(balRes.reason));
    }
    nextState.billingError = billErrors.join(" ; ");
    nextState.billingUpdatedAt = new Date().toISOString();
  }

  const cost = estimateInstanceCost(inst, nextState, settings, timeParts);

  // 3. Traffic alert notifications (reset automatically on new month)
  if (nextState.alertPeriod !== timeParts.period) {
    nextState.alertPeriod = timeParts.period;
    nextState.alertsSent = [];
  }
  const alertsSent = new Set(Array.isArray(nextState.alertsSent) ? nextState.alertsSent : []);
  for (const level of inst.alertLevelsGB || []) {
    if (trafficGB >= level && !alertsSent.has(level)) {
      try {
        await sendWebhook(env, settings, {
          title: `[${inst.name}] CDT 流量达到 ${level} GB`,
          content: [
            `实例: ${inst.name} (${inst.instanceId})`,
            `地域: ${inst.regionId}`,
            `已用流量: ${trafficGB.toFixed(2)} GB / ${inst.quotaGB} GB`,
            `告警水位: ${level} GB`
          ].join("\n")
        });
      } catch {
        // don't fail monitor on webhook error
      }
      alertsSent.add(level);
      actions.push(`alert-${level}gb`);
      await appendEvent(env, {
        level: "warn",
        kind: "traffic_alert",
        instanceId: inst.instanceId,
        instanceName: inst.name,
        title: `CDT 流量触发 ${level} GB 告警`,
        detail: `当前已用 ${trafficGB.toFixed(2)} GB`
      });
    }
  }
  nextState.alertsSent = Array.from(alertsSent);

  // Clear previous month's locks
  if (nextState.trafficStopPeriod && nextState.trafficStopPeriod !== timeParts.period) {
    nextState.trafficStopPeriod = "";
  }
  if (nextState.budgetStopPeriod && nextState.budgetStopPeriod !== timeParts.period) {
    nextState.budgetStopPeriod = "";
  }

  let effectiveStatus = info.status;

  // 4. Priority 1: Traffic Threshold Guard
  if (inst.stopOnTrafficThreshold && trafficGB >= inst.thresholdGB) {
    nextState.trafficStopPeriod = timeParts.period;
    if (info.status === "Running" || info.status === "Starting") {
      const actualMode = await stopEcsInstance(inst, inst.stoppedMode, true);
      effectiveStatus = "Stopping";
      nextState.stoppedMode = actualMode;
      actions.push("traffic-stop");
      await appendEvent(env, {
        level: "warn",
        kind: "traffic_stop",
        instanceId: inst.instanceId,
        instanceName: inst.name,
        title: `流量超限，已执行${actualMode === "StopCharging" ? "节省停机" : "停机"}`,
        detail: `已用 ${trafficGB.toFixed(2)} GB ≥ 阈值 ${inst.thresholdGB} GB`
      });
      await sendWebhook(env, settings, {
        title: `[${inst.name}] CDT 流量超限自动节省停机`,
        content: [
          `实例: ${inst.name} (${inst.instanceId})`,
          `地域: ${inst.regionId}`,
          `已用流量: ${trafficGB.toFixed(2)} GB`,
          `停机阈值: ${inst.thresholdGB} GB`,
          `停机模式: ${actualMode}`
        ].join("\n")
      }).catch(() => {});
    } else {
      actions.push("hold-traffic-limit");
    }
  }
  // 5. Priority 2: Monthly Budget Guard ($0.50 control)
  else if (
    settings.budgetGuardEnabled &&
    inst.budgetGuardEnabled &&
    inst.monthlyBudgetUsd > 0 &&
    cost.hasBssBill &&
    cost.actualUsd >= inst.monthlyBudgetUsd
  ) {
    nextState.budgetStopPeriod = timeParts.period;
    if (info.status === "Running" || info.status === "Starting") {
      const actualMode = await stopEcsInstance(inst, "StopCharging", true);
      effectiveStatus = "Stopping";
      nextState.stoppedMode = actualMode;
      actions.push("budget-stop");
      await appendEvent(env, {
        level: "warn",
        kind: "budget_stop",
        instanceId: inst.instanceId,
        instanceName: inst.name,
        title: `费用触达月预算上限，已节省停机`,
        detail: `本月已用 $${cost.actualUsd.toFixed(3)} ≥ 预算 $${inst.monthlyBudgetUsd.toFixed(2)}`
      });
      await sendWebhook(env, settings, {
        title: `[${inst.name}] 月费触达预算上限自动节省停机`,
        content: [
          `实例: ${inst.name} (${inst.instanceId})`,
          `本月已用: $${cost.actualUsd.toFixed(3)} USD`,
          `预算上限: $${inst.monthlyBudgetUsd.toFixed(2)} USD`,
          `停机模式: ${actualMode}`
        ].join("\n")
      }).catch(() => {});
    } else {
      actions.push("hold-budget-limit");
    }
  }
  // 6. Priority 3: Night Economical Stop (Outside Active Window)
  else if (inst.nightStopEnabled && !cost.window.inWindow) {
    if (info.status === "Running" || info.status === "Starting") {
      const actualMode = await stopEcsInstance(inst, inst.stoppedMode || "StopCharging", true);
      effectiveStatus = "Stopping";
      nextState.stoppedMode = actualMode;
      actions.push("night-stop");
      await appendEvent(env, {
        level: "info",
        kind: "night_stop",
        instanceId: inst.instanceId,
        instanceName: inst.name,
        title: `进入夜间休眠时段，自动${actualMode === "StopCharging" ? "节省停机" : "停机"}`,
        detail: `当前 ${timeParts.hhmm}，运行窗口 ${cost.window.summary}`
      });
    } else {
      actions.push("night-sleeping");
    }
  }
  // 7. Priority 4: Active Window Keepalive
  else if (inst.keepaliveEnabled && cost.window.inWindow) {
    const locked =
      nextState.trafficStopPeriod === timeParts.period ||
      nextState.budgetStopPeriod === timeParts.period;
    if (locked) {
      actions.push("hold-locked");
    } else if (info.status === "Stopped") {
      await startEcsInstance(inst);
      effectiveStatus = "Starting";
      actions.push("auto-start");
      await appendEvent(env, {
        level: "ok",
        kind: "auto_start",
        instanceId: inst.instanceId,
        instanceName: inst.name,
        title: `运行窗口内自动开机`,
        detail: `当前 ${timeParts.hhmm}，流量 ${trafficGB.toFixed(2)} GB (${options.source || "cron"})`
      });
    }
  }

  nextState.status = effectiveStatus;
  nextState.lastAction = actions.join(",") || "ok";
  return { state: nextState, actions, cost };
}

export async function reconcileAll(env, options = {}) {
  const settings = await getSettings(env);
  const instances = await listInstancesDecrypted(env);
  const states = await getStates(env);
  const results = [];

  for (const inst of instances) {
    try {
      const res = await reconcileInstance(env, inst, states[inst.id], settings, options);
      states[inst.id] = res.state;
      results.push({
        id: inst.id,
        name: inst.name,
        instanceId: inst.instanceId,
        regionId: inst.regionId,
        status: res.state.status,
        stoppedMode: res.state.stoppedMode,
        trafficGB: res.state.trafficGB ?? 0,
        actions: res.actions,
        cost: res.cost,
        error: res.state.lastError || ""
      });
    } catch (err) {
      const msg = err?.message || String(err);
      states[inst.id] = {
        ...(states[inst.id] || {}),
        lastCheckedAt: new Date().toISOString(),
        lastError: msg
      };
      results.push({
        id: inst.id,
        name: inst.name,
        instanceId: inst.instanceId,
        error: msg
      });
    }
  }

  await saveStates(env, states);
  return {
    ok: true,
    source: options.source || "manual",
    checkedAt: new Date().toISOString(),
    count: results.length,
    results
  };
}
