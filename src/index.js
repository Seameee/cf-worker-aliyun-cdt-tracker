// Cloudflare Worker entrypoint for Aliyun CDT Tracker Pro.
// Handles scheduled cron reconciliation, authenticated REST API, and embedded dashboard SPA.

import {
  hashPassword,
  verifyPassword,
  issueSessionToken,
  verifySessionToken,
  parseCookie,
  buildSessionCookie
} from "./crypto.js";
import {
  getAuth,
  saveAuth,
  getSettings,
  saveSettings,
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

  // Support optional Bearer token for automation scripts if API_TOKEN env secret is set
  const authHeader = request.headers.get("authorization") || "";
  if (env.API_TOKEN && authHeader === `Bearer ${env.API_TOKEN}`) {
    return { auth, user: auth.username };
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

export default {
  async scheduled(event, env, ctx) {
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
        return json({
          ok: true,
          initialized: Boolean(auth),
          authenticated: Boolean(user),
          username: user || ""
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
        const auth = await getAuth(env);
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
        const token = await issueSessionToken(env, auth.username, auth.epoch || 0);
        return json(
          { ok: true, username: auth.username },
          { headers: { "set-cookie": buildSessionCookie(token, { secure: isHttps(request) }) } }
        );
      }

      if (path === "/api/auth/logout" && method === "POST") {
        return json(
          { ok: true },
          { headers: { "set-cookie": buildSessionCookie("", { secure: isHttps(request), maxAge: 0 }) } }
        );
      }

      // --- Authenticated Endpoints ---
      const { auth, user } = await getSessionUser(request, env);
      if (!user) {
        return json({ ok: false, error: "未登录或会话已过期" }, { status: 401 });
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
