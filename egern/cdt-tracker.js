const DASHBOARD_URL_FALLBACK = "https://github.com/agczsz/cf-worker-aliyun-cdt-tracker";
const REFRESH_MINUTES = 30;
const REQUEST_TIMEOUT_MS = 8000;

/* Inner heights below are the widget height minus 2 * root padding (14). */
const INNER_HEIGHT = { small: 127, medium: 127, large: 317, extraLarge: 460 };

const PALETTE = {
  backgroundTop: { light: "#F4F7F4", dark: "#10191A" },
  backgroundBottom: { light: "#E9F0EC", dark: "#142322" },
  surface: { light: "#FFFFFF", dark: "#1B2927" },
  primary: { light: "#172522", dark: "#F2F7F4" },
  secondary: { light: "#63736E", dark: "#A7B7B0" },
  accent: { light: "#087B61", dark: "#6FE0BB" },
  gold: { light: "#88642D", dark: "#E5C58D" },
  track: { light: "#DDE8E2", dark: "#344943" },
  warning: { light: "#956015", dark: "#F0C276" },
  danger: { light: "#A94142", dark: "#FF9992" },
  muted: { light: "#77847E", dark: "#83958D" },
};

/*
 * Geometry contract for this widget:
 *  - every element placed by the root or by a row has an explicit `height`,
 *    because a nested stack's intrinsic height is not always reported to its
 *    parent (on device that showed up as rows overlapping each other);
 *  - a box that carries `padding` and a background is therefore wrapped in a
 *    fixed-height row, and the box itself declares no height, so its own
 *    padding handling cannot shift its siblings;
 *  - nested boxes contain leaf nodes only, so no height has to be inferred.
 */

function text(value, size, weight = "regular", color = PALETTE.primary, extra = {}) {
  return {
    type: "text",
    text: String(value),
    font: { size, weight },
    textColor: color,
    maxLines: 1,
    minScale: 0.7,
    ...extra,
  };
}

function systemText(value, size, weight = "regular", extra = {}) {
  return {
    type: "text",
    text: String(value),
    font: { size, weight },
    maxLines: 1,
    minScale: 0.7,
    ...extra,
  };
}

function stack(direction, children, gap = 0, extra = {}) {
  return {
    type: "stack",
    direction,
    alignItems: direction === "row" ? "center" : "start",
    children,
    gap,
    ...extra,
  };
}

function row(children, gap = 0, extra = {}) {
  return stack("row", children, gap, extra);
}

function column(children, gap = 0, extra = {}) {
  return stack("column", children, gap, extra);
}

function spacer() {
  return { type: "spacer" };
}

function symbol(name, color, size = 12) {
  return {
    type: "image",
    src: `sf-symbol:${name}`,
    color,
    width: size,
    height: size,
  };
}

function finiteNumber(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function amount(value, digits = 1) {
  const number = finiteNumber(value);
  return number === null ? "—" : number.toFixed(digits);
}

function money(value) {
  const number = finiteNumber(value);
  return number === null ? "—" : `$${number.toFixed(2)}`;
}

function percentage(used, quota) {
  const usage = finiteNumber(used);
  const limit = finiteNumber(quota);
  if (usage === null || limit === null || limit <= 0) return null;
  return (usage / limit) * 100;
}

function clampedFraction(value) {
  const number = finiteNumber(value);
  if (number === null) return 0;
  return Math.max(0, Math.min(1, number / 100));
}

function bar(percent, tint, height = 5) {
  const fraction = clampedFraction(percent);
  const segments = [];
  if (fraction > 0) {
    segments.push(stack("row", [], 0, { flex: fraction, height, backgroundColor: tint }));
  }
  if (fraction < 1) {
    segments.push(stack("row", [], 0, { flex: 1 - fraction, height, backgroundColor: PALETTE.track }));
  }
  return stack("row", segments, 0, { height, borderRadius: height / 2 });
}

function validIso(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

/**
 * Sampling age as plain text.
 *
 * A `date` node with format `relative` is documented, but the Home Screen
 * widget extension did not reserve a width for it: inside a row it collapsed
 * against its neighbour and the flexible spacer next to it stopped expanding,
 * so the timestamp sat right beside the threshold text. A computed string
 * renders identically in the gallery preview and on the Home Screen, and it
 * also avoids the second-by-second "1 分钟 42 秒" noise.
 */
function ageLabel(iso, now) {
  const valid = validIso(iso);
  if (valid === null) return "尚未采样";
  const seconds = Math.max(0, Math.floor((now.getTime() - Date.parse(valid)) / 1000));
  if (seconds < 60) return "刚刚";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function instanceState(instance) {
  const state = instance && typeof instance.state === "object" ? instance.state : {};
  const traffic = finiteNumber(state.trafficGB);
  const quota = finiteNumber(instance?.quotaGB);
  const threshold = finiteNumber(instance?.thresholdGB);
  const usedPercent = percentage(traffic, quota);
  const status = typeof state.status === "string" ? state.status : "Unknown";

  let label = "未知";
  let tint = PALETTE.muted;
  if (instance?.enabled === false) {
    label = "已停用";
  } else if (state.hasError) {
    label = "需检查";
    tint = PALETTE.warning;
  } else if (status === "Running") {
    label = "运行中";
    tint = PALETTE.accent;
  } else if (status === "Starting") {
    label = "启动中";
    tint = PALETTE.warning;
  } else if (status === "Stopping") {
    label = "停止中";
    tint = PALETTE.warning;
  } else if (status === "Stopped") {
    label = "已停止";
  }

  return {
    status,
    pool: instance?.trafficPool,
    label,
    tint,
    traffic,
    quota,
    threshold,
    usedPercent,
    updatedAt: validIso(state.trafficUpdatedAt),
  };
}

function poolName(pool) {
  return pool === "china" ? "国内流量池" : "海外流量池";
}

function normalizeBaseUrl(raw) {
  const value = String(raw || "").trim();
  if (value === "") return { error: "请在模块设置中填写 Worker 地址" };
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?\/?$/.test(value)) {
    return { error: "Worker 地址须为 HTTPS 域名，且不能带路径或凭据" };
  }
  return { baseUrl: value.replace(/\/+$/, "") };
}

function root(children, baseUrl, now, gap) {
  return {
    type: "widget",
    padding: 14,
    gap,
    backgroundGradient: {
      type: "linear",
      colors: [PALETTE.backgroundTop, PALETTE.backgroundBottom],
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 1, y: 1 },
    },
    url: baseUrl || DASHBOARD_URL_FALLBACK,
    refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
    children,
  };
}

function headerRow(trailing, trailingColor = PALETTE.accent) {
  return row([
    symbol("chart.bar.xaxis", PALETTE.accent, 13),
    text("ALIYUN · CDT", 11, "bold", PALETTE.primary),
    spacer(),
    text(trailing, 10, "semibold", trailingColor),
  ], 6, { height: 16 });
}

function errorWidget(title, message, detail, baseUrl, now, family) {
  const refresh = new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString();
  const tapUrl = baseUrl || DASHBOARD_URL_FALLBACK;

  if (family === "accessoryInline") {
    return {
      type: "widget",
      url: tapUrl,
      refreshAfter: refresh,
      children: [systemText(`${title} · ${message}`, "caption1", "medium")],
    };
  }
  if (family === "accessoryCircular") {
    return {
      type: "widget",
      url: tapUrl,
      refreshAfter: refresh,
      children: [systemText("CDT", "caption1", "semibold", { textAlign: "center" })],
    };
  }
  if (family === "accessoryRectangular") {
    return {
      type: "widget",
      url: tapUrl,
      refreshAfter: refresh,
      children: [
        systemText(title, "caption1", "semibold"),
        systemText(message, "caption2", "medium"),
      ],
    };
  }

  const children = [
    headerRow("连接状态", PALETTE.warning),
    text(`${title}\n${message}`, "subheadline", "medium", PALETTE.primary, { maxLines: 3 }),
  ];
  if (detail) children.push(text(detail, "caption2", "regular", PALETTE.secondary, { maxLines: 2 }));
  return root(children, baseUrl, now, 7);
}

/* -------------------------------- shared -------------------------------- */

function statusLineFor(instance) {
  const s = instanceState(instance);
  if (s.usedPercent === null) return `${poolName(s.pool)} · ${s.label}`;
  return `${poolName(s.pool)} · 已用 ${amount(s.usedPercent, 0)}%`;
}

/** Traffic card: name, big reading, pool + percentage. Height is explicit. */
function heroCard(instance, height) {
  const s = instanceState(instance);
  const quotaLabel = s.quota === null ? "未设上限" : `${amount(s.quota, 0)} GB`;
  const hero = s.traffic === null ? "—" : amount(s.traffic, 1);
  return column([
    text(instance?.name || "ECS 实例", 11, "medium", PALETTE.secondary),
    row([
      text(hero, 25, "bold", PALETTE.primary, { minScale: 0.6 }),
      text(`/ ${quotaLabel}`, 10, "medium", PALETTE.secondary),
    ], 4, { height: 26, alignItems: "end" }),
    text(statusLineFor(instance), 10, "semibold", s.tint),
  ], 3, {
    flex: 1,
    height,
    padding: [0, 10, 0, 10],
    backgroundColor: PALETTE.surface,
    borderRadius: 14,
  });
}

/** Cost card, sized by the caller so it matches the traffic card exactly. */
function estimateCard(instance, summary, height) {
  return column([
    text("本月预估", 10, "medium", PALETTE.secondary),
    text(money(instance?.cost?.estimatedMonthlyUsd), 17, "semibold", PALETTE.gold, { minScale: 0.6 }),
    text(`账户 ${money(summary.totalEstimatedUsd)}`, 9, "medium", PALETTE.secondary),
  ], 2, {
    flex: 1,
    height,
    padding: [0, 10, 0, 10],
    backgroundColor: PALETTE.surface,
    borderRadius: 14,
  });
}

function metricCard(label, value, color) {
  return column([
    text(label, 10, "medium", PALETTE.secondary),
    text(value, 15, "semibold", color, { minScale: 0.6 }),
  ], 2, {
    flex: 1,
    height: 40,
    padding: [0, 9, 0, 9],
    backgroundColor: PALETTE.surface,
    borderRadius: 12,
  });
}

/* -------------------------------- small -------------------------------- */

function smallLayout(instance, baseUrl, now) {
  const s = instanceState(instance);
  const thresholdLine = s.threshold === null
    ? "保护线未设"
    : `保护线 ${amount(s.threshold, 0)} GB`;

  return root([
    headerRow(s.label, s.tint),
    row([heroCard(instance, 66)], 0, { height: 66 }),
    bar(s.usedPercent, s.tint, 5),
    row([
      text(thresholdLine, 9, "medium", PALETTE.secondary, { minScale: 0.6 }),
      spacer(),
      text(`预估 ${money(instance?.cost?.estimatedMonthlyUsd)}`, 9, "semibold", PALETTE.gold),
    ], 6, { height: 14 }),
  ], baseUrl, now, 6);
}

/* ------------------------------- medium ------------------------------- */

function mediumLayout(instance, summary, baseUrl, now) {
  const s = instanceState(instance);
  const running = `${summary.runningCount || 0}/${summary.totalInstances || 0} 运行`;
  const thresholdLine = s.threshold === null
    ? "保护线未设"
    : `保护线 ${amount(s.threshold, 0)} GB`;

  return root([
    headerRow(running, PALETTE.accent),
    row([
      heroCard(instance, 64),
      estimateCard(instance, summary, 64),
    ], 8, { height: 64 }),
    bar(s.usedPercent, s.tint, 6),
    row([
      text(thresholdLine, 9, "medium", PALETTE.secondary, { minScale: 0.6 }),
      spacer(),
      text(ageLabel(s.updatedAt, now), 9, "medium", PALETTE.secondary),
    ], 6, { height: 14 }),
  ], baseUrl, now, 7);
}

/* -------------------------------- large -------------------------------- */

function poolCard(scope, now) {
  const percent = percentage(scope.trafficGB, scope.quotaGB);
  let tint = PALETTE.accent;
  if (scope.hasError) tint = PALETTE.warning;
  else if (scope.thresholdGB !== null && percent !== null && scope.trafficGB >= scope.thresholdGB) {
    tint = PALETTE.danger;
  }

  let quotaText = "未设上限";
  if (scope.quotaConflict) quotaText = "多种上限";
  else if (scope.quotaGB !== null) quotaText = `${amount(scope.quotaGB, 0)} GB`;

  let usageText = "等待采样";
  if (scope.trafficGB !== null) usageText = `${amount(scope.trafficGB, 1)} / ${quotaText}`;

  let note = `${scope.instanceCount} 台实例`;
  if (scope.hasError) note = "部分实例采集异常";
  else if (scope.thresholdConflict) note = `${scope.instanceCount} 台 · 阈值各自配置`;
  if (typeof scope.credentialHint === "string" && scope.credentialHint !== "") {
    note = `${note} · AK …${scope.credentialHint}`;
  }

  return column([
    row([
      text(scope.label, 11, "semibold", PALETTE.primary),
      spacer(),
      text(usageText, 11, "semibold", tint),
    ], 6, { height: 15 }),
    bar(percent, tint, 4),
    row([
      text(note, 9, "regular", PALETTE.secondary, { minScale: 0.6 }),
      spacer(),
      text(ageLabel(scope.trafficUpdatedAt, now), 9, "regular", PALETTE.secondary),
    ], 6, { height: 12 }),
  ], 4, {
    padding: [6, 9, 6, 9],
    backgroundColor: PALETTE.surface,
    borderRadius: 12,
  });
}

function instanceRow(instance) {
  const s = instanceState(instance);
  let dotColor = PALETTE.warning;
  if (instance?.enabled === false || s.status === "Stopped") dotColor = PALETTE.muted;
  else if (s.status === "Running") dotColor = PALETTE.accent;

  return row([
    symbol(s.status === "Running" ? "circle.fill" : "circle.dashed", dotColor, 8),
    text(instance?.name || "ECS 实例", 11, "semibold", PALETTE.primary, { flex: 1 }),
    text(`${s.label} · ${money(instance?.cost?.estimatedMonthlyUsd)}`, 9, "medium", PALETTE.secondary),
  ], 6, {
    height: 26,
    padding: [0, 9, 0, 9],
    backgroundColor: PALETTE.surface,
    borderRadius: 9,
  });
}

function sectionRow(title, trailing) {
  return row([
    text(title, 12, "semibold", PALETTE.primary),
    spacer(),
    text(trailing, 9, "medium", PALETTE.secondary),
  ], 6, { height: 15 });
}

function largeLayout(instances, scopes, summary, baseUrl, now, family) {
  const wide = family === "systemExtraLarge";
  const budget = wide ? INNER_HEIGHT.extraLarge : INNER_HEIGHT.large;
  const gap = 5;

  const entries = [
    { height: 16, node: headerRow(`${summary.runningCount || 0}/${summary.totalInstances || 0} 运行`, PALETTE.accent) },
    {
      height: 44,
      node: row([
        metricCard("月费预估", money(summary.totalEstimatedUsd), PALETTE.gold),
        metricCard("预算余量", money(summary.remainingBudgetUsd), PALETTE.accent),
        metricCard("ECS 数量", String(summary.totalInstances || 0), PALETTE.primary),
      ], 7, { height: 44 }),
    },
    { height: 15, node: sectionRow("CDT 流量池", "同 AK + 池合并") },
  ];

  const poolEntries = (scopes.length === 0 ? [] : scopes).slice(0, wide ? 4 : 3).map((scope) => ({
    height: 56,
    node: row([poolCard(scope, now)], 0, { height: 56 }),
  }));
  if (poolEntries.length === 0) {
    poolEntries.push({ height: 18, node: text("尚无 CDT 流量数据", 10, "medium", PALETTE.secondary) });
  }

  const instanceEntries = (instances.length === 0 ? [] : instances).slice(0, wide ? 6 : 4).map((instance) => ({
    height: 26,
    node: instanceRow(instance),
  }));
  if (instanceEntries.length === 0) {
    instanceEntries.push({ height: 18, node: text("尚无 ECS 实例", 10, "medium", PALETTE.secondary) });
  }

  entries.push(...poolEntries);
  entries.push({ height: 15, node: sectionRow("ECS 实例", `预算 ${money(summary.monthlyBudgetUsd)}`) });
  entries.push(...instanceEntries);

  // Drop trailing rows that would not fit instead of letting them clip.
  const totalHeight = (list) => list.reduce((sum, entry) => sum + entry.height, 0) + gap * Math.max(0, list.length - 1);
  while (entries.length > 5 && totalHeight(entries) > budget) entries.pop();

  return root(entries.map((entry) => entry.node), baseUrl, now, gap);
}

/* ----------------------------- lock screen ----------------------------- */

function lockScreenLayout(instance, family, baseUrl, now) {
  const s = instanceState(instance);
  const percent = s.usedPercent;
  const refresh = new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString();
  const tapUrl = baseUrl || DASHBOARD_URL_FALLBACK;

  if (family === "accessoryInline") {
    const value = percent === null ? "用量待采样" : `${amount(percent, 0)}%`;
    return {
      type: "widget",
      url: tapUrl,
      refreshAfter: refresh,
      children: [systemText(`CDT ${value} · ${s.label}`, "caption1", "medium")],
    };
  }

  if (family === "accessoryCircular") {
    const value = percent === null ? "CDT" : `${amount(percent, 0)}%`;
    return {
      type: "widget",
      url: tapUrl,
      refreshAfter: refresh,
      children: [
        systemText(value, "headline", "bold", { textAlign: "center" }),
        systemText(s.label, "caption2", "medium", { textAlign: "center" }),
      ],
    };
  }

  let usageText = "等待采样";
  if (s.traffic !== null) {
    const quotaText = s.quota === null ? "—" : amount(s.quota, 0);
    usageText = `${amount(s.traffic, 1)} / ${quotaText} GB`;
  }
  const percentText = percent === null ? "配额未设置" : `已用 ${amount(percent, 0)}%`;

  return {
    type: "widget",
    url: tapUrl,
    refreshAfter: refresh,
    children: [
      systemText(`${s.label} · ${usageText}`, "caption1", "semibold"),
      systemText(percentText, "caption2", "medium"),
    ],
  };
}

/* -------------------------------- entry -------------------------------- */

/**
 * Pick the instance to feature when the widget-level selector is empty.
 *
 * An explicit CDT_TRACKER_INSTANCE_ID always wins. Otherwise a running (or
 * starting) instance is preferred over list order, so the small and medium
 * widgets follow the machine that is actually up. When nothing is running the
 * first enabled instance is used, matching the previous behaviour.
 */
function selectInstance(instances, selector) {
  const key = String(selector || "").trim().toLowerCase();
  if (key !== "") {
    return instances.find((instance) => [instance.id, instance.instanceId, instance.name]
      .some((value) => String(value || "").trim().toLowerCase() === key)) || null;
  }
  const isUp = (instance) => instance?.state?.status === "Running" || instance?.state?.status === "Starting";
  const enabled = instances.filter((instance) => instance.enabled !== false);
  return enabled.find(isUp) || enabled[0] || instances[0] || null;
}

async function fetchWidgetData(ctx, baseUrl) {
  const token = String(ctx.env.CDT_TRACKER_READ_TOKEN || "").trim();
  if (token === "") {
    return { error: "请在模块设置中填写只读组件 Token", detail: "Worker 需单独配置 WIDGET_API_TOKEN" };
  }

  let response;
  try {
    response = await ctx.http.get(`${baseUrl}/api/widget`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      timeout: REQUEST_TIMEOUT_MS,
      credentials: "omit",
      redirect: "error",
    });
  } catch {
    return { error: "连接 Worker 失败", detail: "请检查 Worker 地址、网络与 TLS 状态" };
  }

  if (response.status === 401) {
    return { error: "只读 Token 无效", detail: "请核对 WIDGET_API_TOKEN 与模块设置" };
  }
  if (response.status === 503) {
    return { error: "Worker 尚未启用组件接口", detail: "请部署包含 /api/widget 的版本并设置 WIDGET_API_TOKEN" };
  }
  if (response.status < 200 || response.status >= 300) {
    return { error: `Worker 返回 HTTP ${response.status}`, detail: "打开组件查看设置与部署状态" };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return { error: "Worker 返回的数据无法解析", detail: "请更新 Worker 与 Egern 模块" };
  }
  if (payload?.ok !== true || !Array.isArray(payload.instances) || !Array.isArray(payload.trafficScopes) || !payload.summary) {
    return { error: "Worker 返回的数据格式不完整", detail: "请更新 Worker 与 Egern 模块" };
  }
  return { payload };
}

export default async function (ctx) {
  const now = new Date();
  const family = ctx.widgetFamily || "systemMedium";
  const baseResult = normalizeBaseUrl(ctx.env.CDT_TRACKER_BASE_URL);
  const baseUrl = baseResult.baseUrl || null;
  if (baseResult.error) {
    return errorWidget("需要设置 Worker 地址", baseResult.error, "例如 https://your-tracker.workers.dev", baseUrl, now, family);
  }

  const result = await fetchWidgetData(ctx, baseUrl);
  if (result.error) {
    return errorWidget("CDT Tracker 暂不可用", result.error, result.detail, baseUrl, now, family);
  }

  const payload = result.payload;
  const instances = payload.instances;
  if (instances.length === 0) {
    return errorWidget("尚无监控实例", "请先在 Tracker 面板添加 ECS 实例", "小组件只读取状态", baseUrl, now, family);
  }

  const selector = String(ctx.env.CDT_TRACKER_INSTANCE_ID || "").trim();
  const selected = selectInstance(instances, selector);
  if (selector !== "" && selected === null) {
    return errorWidget("没有匹配的实例", "请核对组件设置中的实例 ID", "支持 ECS 实例 ID、名称或面板 ID", baseUrl, now, family);
  }

  if (family.startsWith("accessory")) {
    return lockScreenLayout(selected || instances[0], family, baseUrl, now);
  }
  if (family === "systemSmall") {
    return smallLayout(selected || instances[0], baseUrl, now);
  }
  if (family === "systemLarge" || family === "systemExtraLarge") {
    const visibleInstances = selector !== "" ? [selected] : instances;
    const visibleScopes = selector !== ""
      ? payload.trafficScopes.filter((scope) => scope.id === selected.trafficScopeId)
      : payload.trafficScopes;
    return largeLayout(visibleInstances, visibleScopes, payload.summary, baseUrl, now, family);
  }
  return mediumLayout(selected || instances[0], payload.summary, baseUrl, now);
}
