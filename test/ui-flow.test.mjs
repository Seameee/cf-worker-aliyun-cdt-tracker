// Behavioural smoke test for the embedded dashboard script.
// The panel is a single template literal of HTML + <script>, so nothing type-checks
// the browser side. This runs the real script against a tiny DOM stub and drives the
// security panel, catching handler-wiring mistakes that a syntax check cannot see.
import { test } from "node:test";
import assert from "node:assert/strict";

import { renderAppHtml } from "../src/ui.js";

function initialClasses(html) {
  // Seed the stub with the classes the markup actually ships, so "is this hidden?"
  // assertions reflect the real starting state instead of a guess.
  const map = new Map();
  for (const tag of html.split("<").slice(1)) {
    const idMatch = /\bid="([^"]+)"/.exec(tag);
    if (!idMatch) continue;
    const classMatch = /\bclass="([^"]*)"/.exec(tag);
    map.set(idMatch[1], new Set(classMatch ? classMatch[1].split(/\s+/).filter(Boolean) : []));
  }
  return map;
}

function makeDom(html) {
  const elements = new Map();
  const seeded = initialClasses(html);
  const makeEl = (id) => {
    const classes = new Set(seeded.get(id) || []);
    const el = {
      id,
      value: "",
      checked: false,
      disabled: false,
      textContent: "",
      innerHTML: "",
      _classes: classes,
      _handlers: {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        }
      },
      addEventListener(name, fn) {
        this._handlers[name] = fn;
      },
      focus() {},
      click() {
        if (typeof this.onclick === "function") return this.onclick({ preventDefault() {} });
        return undefined;
      }
    };
    el.style = {};
    el.hidden = false;
    return el;
  };

  const document = {
    documentElement: {
      _attrs: {},
      setAttribute(k, v) {
        this._attrs[k] = v;
      },
      getAttribute(k) {
        return this._attrs[k] === undefined ? "light" : this._attrs[k];
      }
    },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };

  const window = {
    PublicKeyCredential: function PublicKeyCredential() {},
    prompt() {}
  };

  return { document, window, elements };
}

function overviewPayload() {
  return {
    ok: true,
    username: "admin",
    now: { iso: "2026-01-01T00:00:00.000Z", minuteOfDay: 600, hhmm: "10:00", timezone: "Asia/Shanghai", period: "2026-01" },
    settings: { timezone: "Asia/Shanghai", monthlyBudgetUsd: 0.5 },
    summary: {
      totalInstances: 0,
      runningCount: 0,
      stoppedCount: 0,
      totalTrafficGB: 0,
      totalActualUsd: 0,
      totalEstimatedUsd: 0,
      totalFull24hUsd: 0,
      totalSavedUsd: 0,
      savedPercent: 0,
      monthlyBudgetUsd: 0.5,
      budgetRatio: 0,
      remainingBudgetUsd: 0.5
    },
    instances: [],
    events: []
  };
}

async function runDashboard({ authenticated = true } = {}) {
  const html = renderAppHtml();
  const source = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const { document, window, elements } = makeDom(html);
  const calls = [];

  const securityState = {
    totpEnabled: true,
    totpEnabledAt: "2026-01-01T00:00:00.000Z",
    recoveryCodesRemaining: 3,
    passkeyCount: 1,
    passkeys: [
      { id: "cred-1", name: "手机", createdAt: "2026-01-01T00:00:00.000Z", lastUsedAt: "" }
    ],
    webauthnBound: { rpId: "panel.example.workers.dev", origin: "https://panel.example.workers.dev" }
  };

  const respond = (path) => {
    if (path === "/api/auth/status") {
      return { ok: true, initialized: true, authenticated, username: "admin", mfa: { totp: true, passkey: true } };
    }
    if (path === "/api/overview") return overviewPayload();
    if (path === "/api/security") {
      return { ok: true, security: securityState, currentOrigin: "https://panel.example.workers.dev", currentRpId: "panel.example.workers.dev" };
    }
    if (path === "/api/security/totp/disable") {
      securityState.totpEnabled = false;
      securityState.recoveryCodesRemaining = 0;
      return { ok: true };
    }
    if (path === "/api/security/recovery/regenerate") {
      return { ok: true, recoveryCodes: ["AAAA-BBBB-CCCC-DDDD", "EEEE-FFFF-GGGG-HHHH"] };
    }
    if (path === "/api/security/passkey/remove") {
      securityState.passkeys = [];
      securityState.passkeyCount = 0;
      return { ok: true, security: securityState };
    }
    if (path === "/api/security/totp/setup") {
      return { ok: true, secret: "JBSWY3DPEHPK3PXP", secretGrouped: "JBSW Y3DP EHPK 3PXP", otpauth: "otpauth://totp/x", qr: "<svg></svg>" };
    }
    if (path === "/api/security/totp/enable") {
      return { ok: true, recoveryCodes: ["1111-2222-3333-4444"] };
    }
    return { ok: true };
  };

  const fetchMock = async (path, opts = {}) => {
    calls.push({ path, method: (opts && opts.method) || "GET", body: opts && opts.body });
    const data = respond(path);
    return {
      ok: true,
      status: 200,
      async json() {
        return data;
      },
      async text() {
        return JSON.stringify(data);
      }
    };
  };

  const factory = new Function(
    "document",
    "window",
    "localStorage",
    "matchMedia",
    "fetch",
    "navigator",
    "confirm",
    "setTimeout",
    "clearTimeout",
    "console",
    source + "\nreturn { state: state };"
  );

  const api = factory(
    document,
    window,
    { getItem: () => "light", setItem() {} },
    () => ({ matches: false }),
    fetchMock,
    { credentials: { create: async () => ({}), get: async () => ({}) }, clipboard: null },
    () => true,
    setTimeout,
    clearTimeout,
    console
  );

  // let the bootstrap IIFE finish
  await new Promise((r) => setTimeout(r, 30));
  // ids are created lazily by the dashboard, so always go through the document
  const el = (id) => document.getElementById(id);
  return { elements, el, calls, api, document };
}

test("dashboard boots with an authenticated session and renders the security panel", async () => {
  const { el, elements, calls } = await runDashboard();

  assert.ok(calls.some((c) => c.path === "/api/auth/status"));
  assert.ok(calls.some((c) => c.path === "/api/overview"));
  assert.ok(calls.some((c) => c.path === "/api/security"));

  assert.equal(el("appView").classList.contains("hidden"), false);
  assert.equal(el("authView").classList.contains("hidden"), true);
  assert.match(el("secSummary").textContent, /TOTP/);
  assert.match(el("totpState").textContent, /已启用/);
  assert.match(el("passkeyList").innerHTML, /手机/);
  // the last passkey may not be removed while it is the only second factor
  assert.equal(el("btnPasskeyReset").classList.contains("hidden"), false);
});

test("disabling TOTP goes through the password confirmation and hits the right endpoint", async () => {
  const { el, elements, calls } = await runDashboard();

  el("btnTotpDisable").click();
  assert.equal(el("secConfirm").classList.contains("hidden"), false, "confirm box opens");
  assert.equal(el("secCode").classList.contains("hidden"), false, "code field is required");
  assert.match(el("secConfirmHint").textContent, /密码/);

  el("secPassword").value = "sup3r-secret-pass";
  el("secCode").value = "123456";
  await el("btnSecConfirm").click();
  await new Promise((r) => setTimeout(r, 10));

  const call = calls.filter((c) => c.path === "/api/security/totp/disable").pop();
  assert.ok(call, "disable endpoint called");
  assert.equal(call.method, "POST");
  const body = JSON.parse(call.body);
  assert.equal(body.password, "sup3r-secret-pass");
  assert.equal(body.code, "123456");
  assert.equal(el("secConfirm").classList.contains("hidden"), true, "confirm box closes");
});

test("regenerating recovery codes renders the new codes once", async () => {
  const { el, elements, calls } = await runDashboard();

  el("btnTotpRegen").click();
  el("secPassword").value = "pw";
  el("secCode").value = "654321";
  await el("btnSecConfirm").click();
  await new Promise((r) => setTimeout(r, 10));

  assert.ok(calls.some((c) => c.path === "/api/security/recovery/regenerate"));
  assert.equal(el("recoveryBox").classList.contains("hidden"), false);
  assert.match(el("recoveryBox").innerHTML, /AAAA-BBBB-CCCC-DDDD/);
});

test("resetting passkeys carries the password and needs no TOTP code", async () => {
  const { el, calls } = await runDashboard();

  el("btnPasskeyReset").click();
  assert.equal(el("secCode").classList.contains("hidden"), true, "no TOTP code needed");

  el("secPassword").value = "pw";
  await el("btnSecConfirm").click();
  await new Promise((r) => setTimeout(r, 10));

  const call = calls.filter((c) => c.path === "/api/security/passkey/reset").pop();
  assert.ok(call, "reset endpoint called");
  assert.equal(JSON.parse(call.body).password, "pw");
});

test("the TOTP enrolment flow shows the QR, then the recovery codes", async () => {
  const { el, elements, calls } = await runDashboard();

  await el("btnTotpStart").click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(calls.some((c) => c.path === "/api/security/totp/setup"));
  assert.equal(el("totpQr").innerHTML, "<svg></svg>");
  assert.equal(el("totpSecret").textContent, "JBSW Y3DP EHPK 3PXP");
  assert.equal(el("totpSetup").classList.contains("hidden"), false);

  el("totpEnableCode").value = "123456";
  await el("btnTotpEnable").click();
  await new Promise((r) => setTimeout(r, 15));

  const call = calls.filter((c) => c.path === "/api/security/totp/enable").pop();
  assert.ok(call, "enable endpoint called");
  assert.equal(JSON.parse(call.body).code, "123456");
  assert.match(el("recoveryBox").innerHTML, /1111-2222-3333-4444/);
});

test("unauthenticated boot shows the login form with the passkey button", async () => {
  const { el } = await runDashboard({ authenticated: false });

  assert.equal(el("authView").classList.contains("hidden"), false);
  assert.equal(el("appView").classList.contains("hidden"), true);
  assert.equal(el("btnPasskeyLogin").classList.contains("hidden"), false);
  assert.equal(el("authTotpWrap").classList.contains("hidden"), true);
});
