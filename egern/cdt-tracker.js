const DASHBOARD_URL_FALLBACK = "https://github.com/agczsz/cf-worker-aliyun-cdt-tracker";
const REFRESH_MINUTES = 30;
const REQUEST_TIMEOUT_MS = 8000;

const PALETTE = {
  backgroundTop: { light: "#F4F7F4", dark: "#10191A" },
  backgroundBottom: { light: "#E9F0EC", dark: "#142322" },
  surface: { light: "#FFFFFF", dark: "#1B2927" },
  surfaceRaised: { light: "#F5F8F6", dark: "#223330" },
  primary: { light: "#172522", dark: "#F2F7F4" },
  secondary: { light: "#63736E", dark: "#A7B7B0" },
  accent: { light: "#087B61", dark: "#6FE0BB" },
  gold: { light: "#88642D", dark: "#E5C58D" },
  track: { light: "#DDE8E2", dark: "#344943" },
  warning: { light: "#956015", dark: "#F0C276" },
  danger: { light: "#A94142", dark: "#FF9992" },
  muted: { light: "#77847E", dark: "#83958D" },
};

function text(value, size, weight = "regular", color = PALETTE.primary, extra = {}) {
  return {
    type: "text",
    text: String(value),
    font: { size, weight },
    textColor: color,
    maxLines: 1,
    minScale: 0.72,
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

function spacer() {
  return { type: "spacer" };
}

function symbol(name, color, size = 14) {
  return {
    type: "image",
    src: `sf-symbol:${name}`,
    color,
    width: size,
    height: size,
  };
}

function systemText(value, size, weight = "regular", extra = {}) {
  return {
    type: "text",
    text: String(value),
    font: { size, weight },
    maxLines: 1,
    minScale: 0.72,
    ...extra,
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

function progressBar(value, tint = PALETTE.accent, height = 6) {
  const fraction = clampedFraction(value);
  const children = [];
  if (fraction > 0) {
    children.push(stack("row", [], 0, {
      flex: fraction,
      height,
      backgroundColor: tint,
    }));
  }
  if (fraction < 1) {
    children.push(stack("row", [], 0, {
      flex: 1 - fraction,
      height,
      backgroundColor: PALETTE.track,
    }));
  }
  return stack("row", children, 0, { height, borderRadius: height / 2 });
}

function validIso(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function relativeDate(value) {
  const iso = validIso(value);
  if (iso === null) return null;
  return {
    type: "date",
    date: iso,
    format: "relative",
    font: { size: "caption2" },
    textColor: PALETTE.secondary,
  };
}

function instanceState(instance) {
  const state = instance?.state && typeof instance.state === "object" ? instance.state : {};
  const traffic = finiteNumber(state.trafficGB);
  const quota = finiteNumber(instance.quotaGB);
  const threshold = finiteNumber(instance.thresholdGB);
  const usedPercent = percentage(traffic, quota);
  const status = typeof state.status === "string" ? state.status : "Unknown";
  const error = Boolean(state.hasError);

  let label = "未知";
  let tint = PALETTE.muted;
  if (instance.enabled === false) {
    label = "已停用";
    tint = PALETTE.muted;
  } else if (error) {
    label = "需检查";
    tint = PALETTE.warning;
  } else if (threshold !== null && traffic !== null && traffic >= threshold) {
    label = "已达阈值";
    tint = PALETTE.danger;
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
    tint = PALETTE.muted;
  }

  return {
    status,
    pool: instance.trafficPool,
    label,
    tint,
    traffic,
    quota,
    threshold,
    usedPercent,
    trafficUpdatedAt: validIso(state.trafficUpdatedAt),
    checkedAt: validIso(state.checkedAt),
    hasError: error,
  };
}

function normalizeBaseUrl(raw) {
  const value = String(raw || "").trim();
  if (value === "") return { error: "请在模块设置中填写 Worker 地址" };
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?\/?$/.test(value)) {
    return { error: "Worker 地址须为 HTTPS 域名，且不能带路径或凭据" };
  }
  return { baseUrl: value.replace(/\/+$/, "") };
}

function root(children, baseUrl, now) {
  return {
    type: "widget",
    padding: 15,
    gap: 9,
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

function errorWidget(title, message, detail, baseUrl, now, family) {
  if (family === "accessoryInline") {
    return {
      type: "widget",
      url: baseUrl || DASHBOARD_URL_FALLBACK,
      refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
      children: [systemText(`${title} · ${message}`, "caption1", "medium")],
    };
  }
  if (family === "accessoryCircular") {
    return {
      type: "widget",
      url: baseUrl || DASHBOARD_URL_FALLBACK,
      refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
      children: [systemText("CDT", "caption1", "semibold", { textAlign: "center" })],
    };
  }
  if (family === "accessoryRectangular") {
    return {
      type: "widget",
      url: baseUrl || DASHBOARD_URL_FALLBACK,
      refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
      children: [
        systemText(title, "caption1", "semibold"),
        systemText(message, "caption2", "medium"),
      ],
    };
  }
  const children = [
    brandHeader("连接状态", false),
    spacer(),
    text(title, "headline", "semibold", PALETTE.primary, { maxLines: 2 }),
    text(message, "subheadline", "medium", PALETTE.warning, { maxLines: 2 }),
  ];
  if (detail) children.push(text(detail, "caption2", "regular", PALETTE.secondary, { maxLines: 3 }));
  return root(children, baseUrl, now);
}

function brandHeader(trailing, compact = true) {
  const right = trailing
    ? text(trailing, "caption2", "semibold", PALETTE.accent, { textAlign: "right" })
    : spacer();
  return stack("row", [
    symbol("chart.bar.xaxis", PALETTE.accent, 16),
    stack("column", [
      text("ALIYUN  /  CDT", compact ? 11 : 12, "bold", PALETTE.primary),
      text("EDGE MONITOR", 8, "medium", PALETTE.secondary),
    ], 1),
    spacer(),
    right,
  ], 7);
}

function trafficReading(state, compact = false) {
  const used = state.traffic === null ? "—" : amount(state.traffic, 1);
  const limit = state.quota === null ? "未设上限" : `${amount(state.quota, 0)} GB`;
  return stack("row", [
    text(used, compact ? 31 : 37, "bold", PALETTE.primary, { minScale: 0.62 }),
    stack("column", [
      text(state.pool === "china" ? "国内 CDT 池" : "海外 CDT 池", "caption2", "medium", PALETTE.secondary),
      text(`/ ${limit}`, "caption1", "medium", PALETTE.secondary),
      ...(state.usedPercent === null
        ? []
        : [text(`${amount(state.usedPercent, 0)}%`, "caption2", "semibold", state.tint)]),
    ], 2),
  ], 7);
}

function smallLayout(instance, summary, baseUrl, now) {
  const state = instanceState(instance);
  const percent = state.usedPercent;
  return root([
    brandHeader(state.label),
    stack("column", [
      text(instance.name || "CDT 实例", "caption1", "medium", PALETTE.secondary),
      trafficReading(state, true),
    ], 3, { backgroundColor: PALETTE.surface, borderRadius: 16, padding: [10, 12, 9, 12] }),
    progressBar(percent, state.tint, 6),
    stack("row", [
      symbol(state.status === "Running" ? "bolt.fill" : "server.rack", state.tint, 12),
      text(state.label, "caption1", "semibold", state.tint),
      spacer(),
      text(percent === null ? "—" : `${amount(percent, 0)}%`, "caption1", "semibold", PALETTE.primary),
    ], 5),
    stack("row", [
      text("月费预估", "caption2", "medium", PALETTE.secondary),
      spacer(),
      text(money(instance.cost?.estimatedMonthlyUsd), "caption1", "semibold", PALETTE.gold),
    ]),
  ], baseUrl, now);
}

function metricCard(title, value, icon, tint = PALETTE.accent) {
  return stack("column", [
    stack("row", [symbol(icon, tint, 12), text(title, "caption2", "medium", PALETTE.secondary)], 5),
    text(value, "headline", "semibold", tint, { minScale: 0.7 }),
  ], 5, {
    flex: 1,
    backgroundColor: PALETTE.surface,
    borderRadius: 14,
    padding: [9, 10, 9, 10],
  });
}

function mediumLayout(instance, summary, baseUrl, now) {
  const state = instanceState(instance);
  const overall = `${summary.runningCount || 0}/${summary.totalInstances || 0} 运行`;
  return root([
    brandHeader(overall),
    stack("row", [
      stack("column", [
        text(instance.name || "CDT 实例", "caption1", "medium", PALETTE.secondary),
        trafficReading(state),
      ], 4, { flex: 1 }),
      metricCard("本月预估", money(instance.cost?.estimatedMonthlyUsd), "chart.line.uptrend.xyaxis", PALETTE.gold),
    ], 9),
    progressBar(state.usedPercent, state.tint, 7),
    stack("row", [
      symbol(state.status === "Running" ? "checkmark.circle.fill" : "circle.dashed", state.tint, 12),
      text(state.label, "caption1", "semibold", state.tint),
      spacer(),
      text(state.threshold === null ? "阈值未设" : `保护线 ${amount(state.threshold, 0)} GB`, "caption2", "medium", PALETTE.secondary),
    ], 5),
    stack("row", [
      text(`账户预估 ${money(summary.totalEstimatedUsd)}`, "caption2", "medium", PALETTE.secondary),
      spacer(),
      relativeDate(state.trafficUpdatedAt) || text("等待采样", "caption2", "regular", PALETTE.secondary),
    ]),
  ], baseUrl, now);
}

function trafficScopeCard(scope) {
  const percent = percentage(scope.trafficGB, scope.quotaGB);
  let tint = PALETTE.accent;
  if (scope.hasError) tint = PALETTE.warning;
  else if (scope.thresholdGB !== null && percent !== null && scope.trafficGB >= scope.thresholdGB) {
    tint = PALETTE.danger;
  }

  let quotaLabel = "未设上限";
  if (scope.quotaConflict) quotaLabel = "多种上限";
  else if (scope.quotaGB !== null) quotaLabel = `${amount(scope.quotaGB, 0)} GB`;

  let usageLabel = "等待采样";
  if (scope.trafficGB !== null) usageLabel = `${amount(scope.trafficGB, 1)} / ${quotaLabel}`;

  let footnote = `${scope.instanceCount} 台实例`;
  if (scope.hasError) footnote = "部分实例采集异常";
  else if (scope.thresholdConflict) footnote = `${scope.instanceCount} 台实例 · 阈值各自配置`;

  return stack("column", [
    stack("row", [
      text(scope.label, "caption1", "semibold", PALETTE.primary),
      spacer(),
      text(usageLabel, "caption1", "semibold", tint),
    ], 6),
    progressBar(percent, tint, 4),
    stack("row", [
      text(footnote, "caption2", "regular", PALETTE.secondary),
      spacer(),
      ...(scope.trafficUpdatedAt ? [relativeDate(scope.trafficUpdatedAt)] : []),
    ], 4),
  ], 5, { backgroundColor: PALETTE.surface, borderRadius: 12, padding: [7, 9, 7, 9] });
}
function instanceCard(instance) {
  const state = instanceState(instance);
  let statusColor = PALETTE.warning;
  if (instance.enabled === false || state.status === "Stopped") statusColor = PALETTE.muted;
  else if (state.status === "Running") statusColor = PALETTE.accent;

  const symbolName = state.status === "Running" ? "circle.fill" : "circle.dashed";
  return stack("column", [
    stack("row", [
      symbol(symbolName, statusColor, 8),
      text(instance.name || "ECS 实例", "caption1", "semibold", PALETTE.primary, { flex: 1 }),
      text(state.label, "caption1", "medium", statusColor),
    ], 7),
    stack("row", [
      text(instance.regionId || "ECS", "caption2", "regular", PALETTE.secondary),
      spacer(),
      text(`月费 ${money(instance.cost?.estimatedMonthlyUsd)}`, "caption2", "semibold", PALETTE.gold),
    ]),
  ], 5, { backgroundColor: PALETTE.surface, borderRadius: 12, padding: [7, 9, 7, 9] });
}

function largeLayout(instances, trafficScopes, summary, baseUrl, now, family) {
  const visibleLimit = family === "systemExtraLarge" ? 8 : 4;
  const visibleInstances = instances.slice(0, visibleLimit);
  const visibleScopes = trafficScopes.slice(0, visibleLimit);
  const scopeRows = visibleScopes.length > 0
    ? visibleScopes.map(trafficScopeCard)
    : [text("尚无 CDT 流量池数据", "caption1", "medium", PALETTE.secondary)];
  const instanceRows = visibleInstances.length > 0
    ? visibleInstances.map(instanceCard)
    : [text("尚无 ECS 实例", "caption1", "medium", PALETTE.secondary)];

  const children = [
    brandHeader(`${summary.runningCount || 0} 台运行`),
    stack("row", [
      metricCard("月费预估", money(summary.totalEstimatedUsd), "chart.line.uptrend.xyaxis", PALETTE.gold),
      metricCard("预算余量", money(summary.remainingBudgetUsd), "wallet.bifold", PALETTE.accent),
      metricCard("ECS 数量", String(summary.totalInstances || 0), "server.rack", PALETTE.primary),
    ], 8),
    stack("row", [
      text("CDT 账户流量池", "headline", "semibold", PALETTE.primary),
      spacer(),
      text("同 AccessKey + 流量池合并", "caption2", "medium", PALETTE.secondary),
    ]),
    stack("column", scopeRows, 6),
    stack("row", [
      text("ECS 实例", "headline", "semibold", PALETTE.primary),
      spacer(),
      text(`预算 ${money(summary.monthlyBudgetUsd)}`, "caption2", "medium", PALETTE.secondary),
    ]),
    stack("column", instanceRows, 6),
  ];
  if (trafficScopes.length > visibleScopes.length) {
    children.push(text(`另有 ${trafficScopes.length - visibleScopes.length} 个流量池`, "caption2", "regular", PALETTE.secondary));
  }
  if (instances.length > visibleInstances.length) {
    children.push(text(`另有 ${instances.length - visibleInstances.length} 台 ECS · 可在组件设置中固定实例`, "caption2", "regular", PALETTE.secondary));
  }
  return root(children, baseUrl, now);
}

function lockScreenLayout(instance, family, baseUrl, now) {
  const state = instanceState(instance);
  const percent = state.usedPercent;
  if (family === "accessoryInline") {
    let value = "用量待采样";
    if (percent !== null) value = `${amount(percent, 0)}%`;
    return {
      type: "widget",
      url: baseUrl || DASHBOARD_URL_FALLBACK,
      refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
      children: [systemText(`CDT ${value} · ${state.label}`, "caption1", "medium")],
    };
  }

  if (family === "accessoryCircular") {
    let value = "CDT";
    if (percent !== null) value = `${amount(percent, 0)}%`;
    const status = state.status === "Running" ? "运行" : state.label;
    return {
      type: "widget",
      url: baseUrl || DASHBOARD_URL_FALLBACK,
      refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
      children: [
        stack("column", [
          systemText(value, "headline", "bold", { textAlign: "center" }),
          systemText(status, "caption2", "medium", { textAlign: "center" }),
        ], 1),
      ],
    };
  }

  let usageText = "等待首次采样";
  if (state.traffic !== null) {
    let quotaText = "—";
    if (state.quota !== null) quotaText = amount(state.quota, 0);
    usageText = `${amount(state.traffic, 1)} / ${quotaText} GB`;
  }
  let percentText = "配额未设置";
  if (percent !== null) percentText = `已用 ${amount(percent, 0)}%`;

  return {
    type: "widget",
    url: baseUrl || DASHBOARD_URL_FALLBACK,
    refreshAfter: new Date(now.getTime() + REFRESH_MINUTES * 60_000).toISOString(),
    children: [
      stack("row", [
        { type: "image", src: "sf-symbol:chart.bar.xaxis", width: 14, height: 14 },
        systemText("CDT 用量", "caption1", "semibold"),
        spacer(),
        systemText(state.label, "caption2", "medium"),
      ], 6),
      systemText(usageText, "headline", "semibold"),
      systemText(percentText, "caption2", "medium"),
      stack("row", [
        systemText("本月预估", "caption2", "medium"),
        spacer(),
        systemText(money(instance.cost?.estimatedMonthlyUsd), "caption1", "semibold"),
      ]),
    ],
  };
}
function selectInstance(instances, selector) {
  const key = String(selector || "").trim().toLowerCase();
  if (key !== "") {
    return instances.find((instance) => [instance.id, instance.instanceId, instance.name]
      .some((value) => String(value || "").trim().toLowerCase() === key)) || null;
  }
  return instances.find((instance) => instance.enabled !== false) || instances[0] || null;
}

async function fetchWidgetData(ctx, baseUrl) {
  const token = String(ctx.env.CDT_TRACKER_READ_TOKEN || "").trim();
  if (token === "") return { error: "请在模块设置中填写只读组件 Token", detail: "Worker 需单独配置 WIDGET_API_TOKEN" };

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
    return errorWidget("尚无监控实例", "请先在 Tracker 面板添加 ECS 实例", "小组件只读取状态，不会执行云端操作", baseUrl, now, family);
  }

  const selected = selectInstance(instances, ctx.env.CDT_TRACKER_INSTANCE_ID);
  if (String(ctx.env.CDT_TRACKER_INSTANCE_ID || "").trim() !== "" && selected === null) {
    return errorWidget("没有匹配的实例", "请核对组件设置中的实例 ID", "支持 ECS 实例 ID、实例名称或面板内部 ID", baseUrl, now, family);
  }

  if (family.startsWith("accessory")) {
    return lockScreenLayout(selected || instances[0], family, baseUrl, now);
  }
  if (family === "systemSmall") {
    return smallLayout(selected || instances[0], payload.summary, baseUrl, now);
  }
  if (family === "systemLarge" || family === "systemExtraLarge") {
    const hasSelection = String(ctx.env.CDT_TRACKER_INSTANCE_ID || "").trim() !== "";
    const visibleInstances = hasSelection ? [selected] : instances;
    const visibleScopes = hasSelection
      ? payload.trafficScopes.filter((scope) => scope.id === selected.trafficScopeId)
      : payload.trafficScopes;
    return largeLayout(visibleInstances, visibleScopes, payload.summary, baseUrl, now, family);
  }
  return mediumLayout(selected || instances[0], payload.summary, baseUrl, now);
}
