/**
 * Offline render checks for the Egern widget script.
 *
 * Runs `cdt-tracker.js` against a fake `ctx` and a fixed payload, so layout
 * geometry can be verified without an iPhone:
 *   - every element the root or a row positions has an explicit height, which is
 *     what keeps rows from overlapping on device;
 *   - total height stays inside the widget's inner height for each family;
 *   - padding-carrying boxes do not declare their own height;
 *   - the two medium cards and the three large metric cards have equal size;
 *   - no output string contains NaN/Infinity/undefined;
 *   - a `date` node is not used, because the Home Screen extension does not
 *     reserve width for it inside a row.
 *
 * Usage: node egern/render-check.mjs
 */

const SCRIPT = new URL("./cdt-tracker.js", import.meta.url);
const { default: render } = await import(SCRIPT.href);

const NOW = new Date().toISOString();
const INNER = { systemSmall: 127, systemMedium: 127, systemLarge: 317, systemExtraLarge: 460 };

function payload(overrides = {}) {
  return {
    ok: true,
    summary: {
      totalInstances: 2,
      runningCount: 1,
      stoppedCount: 1,
      totalEstimatedUsd: 0.9021,
      remainingBudgetUsd: 0.0979,
      monthlyBudgetUsd: 1,
    },
    trafficScopes: [
      {
        id: "t1", pool: "international", label: "海外 CDT 流量池", credentialHint: "Zuim",
        trafficGB: 0.459, quotaGB: 200, thresholdGB: 180, quotaConflict: false, thresholdConflict: false,
        instanceCount: 1, trafficUpdatedAt: NOW, hasError: false,
      },
      {
        id: "t2", pool: "international", label: "海外 CDT 流量池", credentialHint: "AkDb",
        trafficGB: 0.595, quotaGB: 200, thresholdGB: 180, quotaConflict: false, thresholdConflict: false,
        instanceCount: 1, trafficUpdatedAt: NOW, hasError: false,
      },
    ],
    instances: [
      {
        id: "a", instanceId: "i-aaa", name: "阿里云香港（国际站）", regionId: "cn-hongkong", enabled: true,
        trafficScopeId: "t1", trafficPool: "international", quotaGB: 200, thresholdGB: 180,
        state: { status: "Running", trafficGB: 0.459, trafficUpdatedAt: NOW, checkedAt: NOW, hasError: false },
        cost: { estimatedMonthlyUsd: 0.3721 },
      },
      {
        id: "b", instanceId: "i-bbb", name: "阿里云香港（国内站）", regionId: "cn-hongkong", enabled: true,
        trafficScopeId: "t2", trafficPool: "international", quotaGB: 200, thresholdGB: 180,
        state: { status: "Stopped", trafficGB: 0.595, trafficUpdatedAt: NOW, checkedAt: NOW, hasError: false },
        cost: { estimatedMonthlyUsd: 0.5304 },
      },
    ],
    ...overrides,
  };
}

function ctxFor(family, data, env = {}) {
  return {
    widgetFamily: family,
    env: { CDT_TRACKER_BASE_URL: "https://cdt.example.com", CDT_TRACKER_READ_TOKEN: "token", ...env },
    http: {
      get: async () => {
        if (data instanceof Error) throw data;
        if (typeof data === "number") return new Response("{}", { status: data });
        return new Response(JSON.stringify(data), { status: 200 });
      },
    },
  };
}

let failures = 0;
function check(label, ok, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
}

function kids(node) {
  return Array.isArray(node?.children) ? node.children : [];
}

function totalHeight(node) {
  const gap = typeof node?.gap === "number" ? node.gap : 0;
  const list = kids(node);
  return list.reduce((sum, child) => sum + (typeof child.height === "number" ? child.height : 0), 0) +
    gap * Math.max(0, list.length - 1);
}

function walk(node, path, visit) {
  if (Array.isArray(node)) {
    node.forEach((child, index) => walk(child, `${path}[${index}]`, visit));
    return;
  }
  if (!node || typeof node !== "object") return;
  visit(node, path);
  for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`, visit);
}

function allStrings(node, out = []) {
  if (typeof node === "string") out.push(node);
  else if (Array.isArray(node)) node.forEach((value) => allStrings(value, out));
  else if (node && typeof node === "object") Object.values(node).forEach((value) => allStrings(value, out));
  return out;
}

/* ------------------------------ home screen ------------------------------ */

for (const family of Object.keys(INNER)) {
  const node = await render(ctxFor(family, payload()));
  const list = kids(node);
  const missing = list.filter((child) => typeof child.height !== "number");
  const total = totalHeight(node);
  check(`${family}: widget root`, node?.type === "widget");
  check(`${family}: every root child has height`, missing.length === 0, missing.map((c) => c.type).join(","));
  check(`${family}: fits inner height`, total <= INNER[family], `${total}/${INNER[family]}`);

  const padded = [];
  walk(node, family, (element, path) => {
    if (element.type !== "stack" || typeof element.height !== "number" || !element.padding) return;
    const pad = Array.isArray(element.padding)
      ? [element.padding[0] || 0, element.padding[2] || 0]
      : [element.padding, element.padding];
    if (pad[0] > 0 || pad[1] > 0) padded.push(path);
  });
  check(`${family}: no fixed height on vertically padded box`, padded.length === 0, padded.join(","));

  const banned = allStrings(node).filter((value) => /NaN|Infinity|undefined/.test(value));
  check(`${family}: no NaN/Infinity/undefined`, banned.length === 0, banned.slice(0, 3).join("|"));

  let dateNodes = 0;
  walk(node, family, (element) => {
    if (element.type === "date") dateNodes += 1;
  });
  check(`${family}: no live date node`, dateNodes === 0);
}

/* ------------------------------ card sizing ------------------------------ */

const medium = await render(ctxFor("systemMedium", payload()));
const mediumRow = kids(medium)[1];
const [leftCard, rightCard] = kids(mediumRow);
check("medium: traffic + cost cards", kids(mediumRow).length === 2);
check("medium: equal card height", leftCard?.height === rightCard?.height, `${leftCard?.height}/${rightCard?.height}`);
check("medium: equal card flex", leftCard?.flex === 1 && rightCard?.flex === 1, `${leftCard?.flex}/${rightCard?.flex}`);
check("medium: equal card padding",
  JSON.stringify(leftCard?.padding) === JSON.stringify(rightCard?.padding),
  `${JSON.stringify(leftCard?.padding)}/${JSON.stringify(rightCard?.padding)}`);
check("medium: row height covers cards", (mediumRow?.height || 0) >= (leftCard?.height || 0),
  `${mediumRow?.height}/${leftCard?.height}`);

const mediumText = JSON.stringify(medium);
for (const expected of ["海外流量池", "已用 0%", "保护线 180 GB", "账户 $0.90"]) {
  check(`medium: shows ${expected}`, mediumText.includes(expected));
}

const large = await render(ctxFor("systemLarge", payload()));
const metricRow = kids(large)[1];
const metricCards = kids(metricRow);
check("large: three metric cards", metricCards.length === 3);
check("large: metric cards equal",
  metricCards.every((card) => card.height === metricCards[0].height && card.flex === metricCards[0].flex),
  metricCards.map((card) => `${card.height}/${card.flex}`).join(" "));
check("large: metric row covers cards", (metricRow?.height || 0) >= (metricCards[0]?.height || 0),
  `${metricRow?.height}/${metricCards[0]?.height}`);

const smallText = JSON.stringify(await render(ctxFor("systemSmall", payload())));
for (const expected of ["海外流量池", "已用 0%", "保护线 180 GB", "预估 $0.37"]) {
  check(`small: shows ${expected}`, smallText.includes(expected));
}

/* -------------------------------- robust -------------------------------- */

for (const family of ["systemSmall", "systemMedium", "systemLarge"]) {
  for (const [label, data] of [["network error", new Error("boom")], ["HTTP 401", 401], ["empty", payload({ instances: [], trafficScopes: [] })]]) {
    const node = await render(ctxFor(family, data));
    check(`${family}: ${label} still renders a widget`, node?.type === "widget");
  }
}

const many = payload({
  summary: { totalInstances: 7, runningCount: 3, totalEstimatedUsd: 1.5, remainingBudgetUsd: 0, monthlyBudgetUsd: 2 },
  trafficScopes: Array.from({ length: 5 }, (_, i) => ({
    id: `t${i}`, pool: i % 2 ? "china" : "international", label: "池", credentialHint: `h${i}`,
    trafficGB: null, quotaGB: null, thresholdGB: null, quotaConflict: true, thresholdConflict: true,
    instanceCount: 1, trafficUpdatedAt: null, hasError: i === 2,
  })),
  instances: Array.from({ length: 7 }, (_, i) => ({
    id: `i${i}`, instanceId: `i-x${i}`, name: `实例 ${i}`, regionId: "cn-hongkong", enabled: i !== 3,
    trafficScopeId: `t${i % 5}`, trafficPool: "international", quotaGB: null, thresholdGB: null,
    state: { status: ["Running", "Stopped", "Pending", "Unknown"][i % 4], trafficGB: null, trafficUpdatedAt: null, hasError: i === 5 },
    cost: { estimatedMonthlyUsd: null },
  })),
});
for (const family of Object.keys(INNER)) {
  const node = await render(ctxFor(family, many));
  const total = totalHeight(node);
  check(`${family}: many instances trimmed to fit`, total <= INNER[family], `${total}/${INNER[family]}`);
  const banned = allStrings(node).filter((value) => /NaN|Infinity|undefined/.test(value));
  check(`${family}: many instances stay clean`, banned.length === 0, banned.slice(0, 3).join("|"));
}

const unknown = await render(ctxFor("systemHuge", payload()));
check("unknown family degrades to a widget", unknown?.type === "widget");

const noEnv = await render({ widgetFamily: "systemSmall", env: {}, http: ctxFor("systemSmall", payload()).http });
check("missing env still renders a widget", noEnv?.type === "widget");

const picked = await render(ctxFor("systemLarge", payload(), { CDT_TRACKER_INSTANCE_ID: "i-aaa" }));
const pickedRows = kids(picked).filter((child) => child.height === 26);
check("instance selector shows one instance row", pickedRows.length === 1, `rows=${pickedRows.length}`);

/* ------------------------- default instance choice ------------------------- */

/** Build a payload where only the listed indexes are Running. */
function payloadWithStatus(statuses) {
  const base = payload();
  return payload({
    summary: {
      ...base.summary,
      runningCount: statuses.filter((status) => status === "Running").length,
      stoppedCount: statuses.filter((status) => status === "Stopped").length,
    },
    instances: base.instances.map((instance, index) => ({
      ...instance,
      state: { ...instance.state, status: statuses[index] ?? "Stopped" },
    })),
  });
}

const featured = async (family, statuses, env = {}) =>
  JSON.stringify(await render(ctxFor(family, payloadWithStatus(statuses), env)));

// The reported case: first instance stopped, second instance running.
for (const family of ["systemSmall", "systemMedium"]) {
  const text = await featured(family, ["Stopped", "Running"]);
  check(`${family}: features the running instance`, text.includes("（国内站）") && !text.includes("（国际站）"));
}

// The medium header keeps the fleet count while the card follows the running box.
const mediumRunning = await featured("systemMedium", ["Stopped", "Running"]);
check("systemMedium: header still counts 1/2 running", mediumRunning.includes("1/2 运行"));

// Nothing running: fall back to the first enabled instance.
for (const family of ["systemSmall", "systemMedium"]) {
  const text = await featured(family, ["Stopped", "Stopped"]);
  check(`${family}: falls back to the first instance`, text.includes("（国际站）"));
}

// A starting instance also counts as "current".
const starting = await featured("systemMedium", ["Stopped", "Starting"]);
check("systemMedium: treats Starting as current", starting.includes("（国内站）"));

// An explicit selector still overrides the running instance.
const overridden = await featured("systemMedium", ["Stopped", "Running"], { CDT_TRACKER_INSTANCE_ID: "i-aaa" });
check("systemMedium: explicit selector overrides running", overridden.includes("（国际站）"));

// A disabled running instance must not win over an enabled stopped one.
const disabledRunning = payload({
  summary: { totalInstances: 2, runningCount: 1, stoppedCount: 1, totalEstimatedUsd: 0.9, remainingBudgetUsd: 0.1, monthlyBudgetUsd: 1 },
  instances: [
    { ...payload().instances[0] },
    { ...payload().instances[1], enabled: false, state: { ...payload().instances[1].state, status: "Running" } },
  ],
});
const disabledText = JSON.stringify(await render(ctxFor("systemMedium", disabledRunning)));
check("systemMedium: disabled instance never featured", disabledText.includes("（国际站）"));

/* ------------------------------ lock screen ------------------------------ */

for (const family of ["accessoryCircular", "accessoryRectangular", "accessoryInline"]) {
  const node = await render(ctxFor(family, payload()));
  let coloured = 0;
  walk(node, family, (element) => {
    if (element.type === "text" && element.textColor) coloured += 1;
  });
  check(`${family}: renders without explicit colours`, node?.type === "widget" && coloured === 0, `coloured=${coloured}`);
}

console.log(failures === 0 ? "RESULT: PASS" : `RESULT: ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
