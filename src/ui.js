// Embedded single-page application inspired by CDT-Management's emerald light/dark design system.

export function renderAppHtml() {
  return String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Aliyun CDT Tracker · 多账号流量与月费面板</title>
<style>
:root {
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color-scheme: light;
  --bg: #eceff3;
  --bg-1: rgba(11, 122, 88, 0.12);
  --bg-2: rgba(37, 99, 184, 0.09);
  --panel: rgba(255, 255, 255, 0.78);
  --panel-solid: #ffffff;
  --panel-soft: #f5f7fa;
  --ink: #101318;
  --ink-soft: #343b45;
  --muted: #555e6b;
  --line: rgba(19, 28, 41, 0.1);
  --line-strong: rgba(19, 28, 41, 0.18);
  --accent: #0b7a58;
  --accent-grad: linear-gradient(135deg, #0f8b63 0%, #0b7a58 50%, #0a6d6b 100%);
  --accent-soft: rgba(11, 122, 88, 0.11);
  --blue: #2563b8;
  --blue-soft: rgba(37, 99, 184, 0.11);
  --amber: #a86408;
  --amber-soft: rgba(168, 100, 8, 0.13);
  --red: #bd3645;
  --red-soft: rgba(189, 54, 69, 0.12);
  --violet: #6b4fbd;
  --violet-soft: rgba(107, 79, 189, 0.12);
  --shadow: 0 2px 6px rgba(16, 24, 40, 0.05), 0 12px 28px -16px rgba(16, 24, 40, 0.16);
  --radius: 16px;
  --mono: ui-monospace, "SF Mono", "JetBrains Mono", Consolas, monospace;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #080b0f;
  --bg-1: rgba(20, 190, 130, 0.14);
  --bg-2: rgba(56, 132, 255, 0.11);
  --panel: rgba(21, 26, 33, 0.76);
  --panel-solid: #14181e;
  --panel-soft: #1b212a;
  --ink: #e9eef5;
  --ink-soft: #c5ced9;
  --muted: #8b96a6;
  --line: rgba(255, 255, 255, 0.09);
  --line-strong: rgba(255, 255, 255, 0.17);
  --accent: #18a87a;
  --accent-grad: linear-gradient(135deg, #19b885 0%, #0e8e66 100%);
  --accent-soft: rgba(24, 168, 122, 0.15);
  --blue: #5b9bff;
  --blue-soft: rgba(91, 155, 255, 0.14);
  --amber: #e6a83a;
  --amber-soft: rgba(230, 168, 58, 0.15);
  --red: #ef6472;
  --red-soft: rgba(239, 100, 114, 0.15);
  --violet: #9e85f5;
  --violet-soft: rgba(158, 133, 245, 0.15);
  --shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  background:
    radial-gradient(900px 500px at 8% -10%, var(--bg-1), transparent 60%),
    radial-gradient(800px 500px at 92% 0%, var(--bg-2), transparent 60%),
    var(--bg);
  color: var(--ink);
  font-size: 13px;
  line-height: 1.5;
}
.hidden { display: none !important; }
.mono { font-family: var(--mono); font-size: 12px; }
.muted { color: var(--muted); }
.small { font-size: 12px; }

/* Auth Shell */
.auth-wrap {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.auth-card {
  width: 100%;
  max-width: 400px;
  background: var(--panel);
  backdrop-filter: blur(18px);
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 28px;
  box-shadow: var(--shadow);
}
.brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}
.brand-icon {
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: var(--accent-grad);
  display: grid;
  place-items: center;
  color: #fff;
  font-weight: 700;
  font-size: 15px;
  box-shadow: 0 6px 16px -6px rgba(11, 122, 88, 0.55);
}
.brand-title { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
.brand-sub { font-size: 12px; color: var(--muted); }

/* App Shell */
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--panel);
  backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--line);
}
.topbar-inner {
  max-width: 1160px;
  margin: 0 auto;
  padding: 10px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.nav-tabs {
  display: flex;
  gap: 4px;
  background: var(--panel-soft);
  padding: 4px;
  border-radius: 12px;
  border: 1px solid var(--line);
}
.nav-tab {
  border: none;
  background: transparent;
  color: var(--muted);
  padding: 6px 13px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s;
}
.nav-tab:hover { color: var(--ink); }
.nav-tab.active {
  background: var(--panel-solid);
  color: var(--accent);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  font-weight: 600;
}
.top-actions { display: flex; align-items: center; gap: 8px; }
.container {
  max-width: 1160px;
  margin: 0 auto;
  padding: 20px 18px 48px;
}

/* Buttons */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid var(--line-strong);
  background: var(--panel-solid);
  color: var(--ink);
  padding: 7px 13px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  flex: 0 0 auto;
  cursor: pointer;
  transition: all 0.15s;
}
.btn:hover { border-color: var(--accent); color: var(--accent); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary {
  background: var(--accent-grad);
  border-color: transparent;
  color: #fff !important;
  box-shadow: 0 4px 12px -4px rgba(11, 122, 88, 0.5);
}
.btn-primary:hover { filter: brightness(1.06); }
.btn-danger { color: var(--red); border-color: rgba(189, 54, 69, 0.3); }
.btn-danger:hover { background: var(--red-soft); border-color: var(--red); color: var(--red); }
.btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }

/* Cards & Grid */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.card {
  background: var(--panel);
  backdrop-filter: blur(14px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 16px 18px;
  box-shadow: var(--shadow);
}
.kpi-label { font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; align-items: center; }
.kpi-val { font-size: 24px; font-weight: 700; margin: 6px 0 4px; letter-spacing: -0.02em; }
.kpi-sub { font-size: 12px; color: var(--muted); }

.inst-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.inst-card {
  background: var(--panel);
  backdrop-filter: blur(14px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 18px;
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.inst-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.inst-name { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
.inst-meta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }

/* Pills & Badges */
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.pill-green { background: var(--accent-soft); color: var(--accent); }
.pill-blue { background: var(--blue-soft); color: var(--blue); }
.pill-amber { background: var(--amber-soft); color: var(--amber); }
.pill-red { background: var(--red-soft); color: var(--red); }
.pill-violet { background: var(--violet-soft); color: var(--violet); }
.pill-gray { background: var(--panel-soft); color: var(--muted); border: 1px solid var(--line); }
.dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }

/* Progress bars */
.bar-wrap { margin-top: 4px; }
.bar-head { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 5px; }
.bar-track {
  height: 7px;
  background: var(--panel-soft);
  border-radius: 999px;
  overflow: hidden;
  border: 1px solid var(--line);
}
.bar-fill { height: 100%; border-radius: 999px; background: var(--accent); transition: width 0.3s; }
.bar-fill.warn { background: var(--amber); }
.bar-fill.danger { background: var(--red); }

/* 24h Window Bar */
.win-bar {
  position: relative;
  height: 12px;
  border-radius: 6px;
  background: var(--panel-soft);
  border: 1px solid var(--line);
  overflow: hidden;
}
.win-active {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--accent-grad);
  opacity: 0.82;
}
.win-now {
  position: absolute;
  top: -2px;
  bottom: -2px;
  width: 2px;
  background: var(--ink);
  z-index: 2;
}
.win-ticks {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--muted);
  margin-top: 3px;
  font-family: var(--mono);
}

.cost-box {
  background: var(--panel-soft);
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 10px 12px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.cost-cell-label { font-size: 11px; color: var(--muted); }
.cost-cell-val { font-size: 14px; font-weight: 700; margin-top: 2px; }

.inst-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--line);
}

/* Forms & Modal */
.field { margin-bottom: 12px; }
.field label { display: block; font-size: 12px; font-weight: 600; color: var(--ink-soft); margin-bottom: 5px; }
.input, select {
  width: 100%;
  padding: 8px 11px;
  border-radius: 10px;
  border: 1px solid var(--line-strong);
  background: var(--panel-solid);
  color: var(--ink);
  font-size: 13px;
  outline: none;
}
.input:focus, select:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.check-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  cursor: pointer;
  margin-bottom: 8px;
}
.check-row input { width: 15px; height: 15px; accent-color: var(--accent); }

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(8, 12, 18, 0.56);
  backdrop-filter: blur(6px);
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.modal {
  width: 100%;
  max-width: 620px;
  max-height: 90vh;
  overflow-y: auto;
  background: var(--panel-solid);
  border: 1px solid var(--line-strong);
  border-radius: 20px;
  padding: 22px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
}
.modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
}
.modal-title { font-size: 16px; font-weight: 700; }
.preview-box {
  background: var(--accent-soft);
  border: 1px solid rgba(11, 122, 88, 0.25);
  border-radius: 12px;
  padding: 11px 14px;
  margin: 12px 0;
  font-size: 12px;
  color: var(--ink);
}

/* Events */
.event-row {
  display: flex;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid var(--line);
  align-items: flex-start;
}
.event-row:last-child { border-bottom: none; }
.event-time { width: 135px; flex-shrink: 0; font-family: var(--mono); font-size: 11px; color: var(--muted); }

/* Toast */
.toast {
  position: fixed;
  bottom: 22px;
  right: 22px;
  z-index: 90;
  background: var(--panel-solid);
  border: 1px solid var(--line-strong);
  color: var(--ink);
  padding: 10px 16px;
  border-radius: 12px;
  box-shadow: var(--shadow);
  font-size: 13px;
  font-weight: 500;
}
.toast.ok { border-left: 4px solid var(--accent); }
.toast.err { border-left: 4px solid var(--red); }

.banner {
  background: var(--amber-soft);
  border: 1px solid rgba(168, 100, 8, 0.28);
  color: var(--ink);
  border-radius: 13px;
  padding: 11px 15px;
  margin-bottom: 16px;
  font-size: 13px;
}

/* Security settings (TOTP / Passkey) */
.sec-block {
  border-top: 1px solid var(--line);
  padding: 16px 0 6px;
}
.sec-block:first-of-type { border-top: none; padding-top: 4px; }
.sec-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.sec-title { font-size: 13.5px; font-weight: 700; color: var(--ink); }
.sec-desc { font-size: 12px; color: var(--muted); margin-top: 3px; }
.qr-wrap {
  display: inline-block;
  padding: 10px;
  background: #fff;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  line-height: 0;
}
.qr-wrap svg { width: 168px; height: 168px; display: block; }
.code-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 16px;
  font-family: var(--mono);
  font-size: 13px;
  margin: 10px 0;
}
.recovery-panel {
  background: var(--amber-soft);
  border: 1px solid rgba(168, 100, 8, 0.3);
  border-radius: 12px;
  padding: 14px;
}
.link-btn {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: var(--accent);
  cursor: pointer;
  text-decoration: underline;
}

@media (max-width: 900px) {
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .inst-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .kpi-grid { grid-template-columns: 1fr; }
  .form-grid { grid-template-columns: 1fr; }
  .cost-box { grid-template-columns: 1fr 1fr; }
}
</style>
</head>
<body>

<!-- AUTH VIEW -->
<div id="authView" class="auth-wrap hidden">
  <div class="auth-card">
    <div class="brand-row">
      <div class="brand-icon">CDT</div>
      <div>
        <div class="brand-title">Aliyun CDT Tracker</div>
        <div class="brand-sub" id="authSub">登录管理面板</div>
      </div>
    </div>
    <form id="authForm">
      <div class="field" id="authUserWrap">
        <label>管理员用户名</label>
        <input class="input" id="authUser" autocomplete="username" required placeholder="例如 admin" />
      </div>
      <div class="field" id="authPassWrap">
        <label>密码</label>
        <input class="input" id="authPass" type="password" autocomplete="current-password" required placeholder="至少 6 位" />
      </div>
      <div class="field hidden" id="authConfirmWrap">
        <label>确认密码</label>
        <input class="input" id="authPass2" type="password" autocomplete="new-password" placeholder="再次输入密码" />
      </div>
      <div class="field hidden" id="authTotpWrap">
        <label>动态验证码</label>
        <input
          class="input"
          id="authTotp"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          placeholder="6 位数字"
          data-1p-ignore
          data-bwignore
          data-lpignore="true"
          data-protonpass-ignore="true"
          data-dashlane-ignore="true"
          data-form-type="other"
        />
        <div class="small muted" style="margin-top:6px;">
          验证器 App 中的 6 位码 ·
          <button type="button" class="link-btn" id="authUseRecovery">使用恢复码</button> ·
          <button type="button" class="link-btn" id="authBackToPassword">重新输入密码</button>
        </div>
      </div>
      <div class="field hidden" id="authRecoveryWrap">
        <label>一次性恢复码</label>
        <input
          class="input"
          id="authRecovery"
          autocomplete="one-time-code"
          placeholder="XXXX-XXXX-XXXX-XXXX"
          data-1p-ignore
          data-bwignore
          data-lpignore="true"
          data-protonpass-ignore="true"
          data-dashlane-ignore="true"
          data-form-type="other"
        />
        <div class="small muted" style="margin-top:6px;">
          每枚恢复码只能使用一次 ·
          <button type="button" class="link-btn" id="authUseTotp">改用动态验证码</button> ·
          <button type="button" class="link-btn" id="authBackToPassword2">重新输入密码</button>
        </div>
      </div>
      <div id="authErr" class="small" style="color:var(--red);margin-bottom:10px;"></div>
      <button class="btn btn-primary" style="width:100%;padding:10px;" type="submit" id="authBtn">登录</button>
    </form>
    <button class="btn hidden" id="btnPasskeyLogin" style="width:100%;padding:10px;margin-top:10px;">🔐 使用 Passkey 登录</button>
    <div class="small muted hidden" id="passkeyHint" style="margin-top:10px;text-align:center;"></div>
  </div>
</div>

<!-- MAIN APP VIEW -->
<div id="appView" class="hidden">
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand-row" style="margin:0;">
        <div class="brand-icon" style="width:32px;height:32px;font-size:13px;">CDT</div>
        <div>
          <div class="brand-title" style="font-size:15px;">Aliyun CDT Tracker</div>
          <div class="brand-sub" id="clockLabel">--</div>
        </div>
      </div>
      <nav class="nav-tabs">
        <button class="nav-tab active" data-tab="overview">运行概览</button>
        <button class="nav-tab" data-tab="instances">多账号管理</button>
        <button class="nav-tab" data-tab="events">巡检日志</button>
        <button class="nav-tab" data-tab="settings">系统设置</button>
      </nav>
      <div class="top-actions">
        <button class="btn btn-primary btn-sm" id="btnSyncAll">立即同步</button>
        <button class="btn btn-sm" id="btnTheme" title="切换主题">🌓</button>
        <button class="btn btn-sm" id="btnLogout">退出</button>
      </div>
    </div>
  </header>

  <main class="container">
    <!-- OVERVIEW TAB -->
    <section id="tab-overview">
      <div id="budgetBanner" class="banner hidden"></div>
      <div class="kpi-grid" id="kpiGrid"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <h3 style="margin:0;font-size:15px;">实例监控与夜间省电状态</h3>
        <button class="btn btn-sm" id="btnQuickAdd">+ 添加账号/实例</button>
      </div>
      <div class="inst-grid" id="overviewCards"></div>
    </section>

    <!-- INSTANCES TAB -->
    <section id="tab-instances" class="hidden">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:15px;">多账号 / ECS 实例列表</h3>
            <div class="small muted">支持为每台实例独立配置阿里云 AK/SK、CDT 流量阈值、夜间节省停机时段与月费预算</div>
          </div>
          <button class="btn btn-primary btn-sm" id="btnAddInst">+ 添加账号/实例</button>
        </div>
        <div id="instancesTable"></div>
      </div>
    </section>

    <!-- EVENTS TAB -->
    <section id="tab-events" class="hidden">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="margin:0;font-size:15px;">巡检与启停事件日志</h3>
          <button class="btn btn-sm btn-danger" id="btnClearEvents">清空日志</button>
        </div>
        <div id="eventsList"></div>
      </div>
    </section>

    <!-- SETTINGS TAB -->
    <section id="tab-settings" class="hidden">
      <div class="inst-grid">
        <div class="card">
          <h3 style="margin:0 0 14px;font-size:15px;">预算、时区与通知设置</h3>
          <form id="settingsForm">
            <div class="form-grid">
              <div class="field">
                <label>全局月费预算上限 (USD)</label>
                <input class="input" type="number" step="0.01" min="0" id="setBudget" />
              </div>
              <div class="field">
                <label>美元/人民币汇率 (CNY)</label>
                <input class="input" type="number" step="0.01" min="1" id="setRate" />
              </div>
            </div>
            <div class="field">
              <label>时区 (用于夜间停机与月初重置)</label>
              <input class="input" id="setTz" placeholder="Asia/Shanghai" />
            </div>
            <label class="check-row"><input type="checkbox" id="setBudgetGuard" /> 启用全局预算熔断（实测账单达到单机预算时自动节省停机）</label>
            <label class="check-row"><input type="checkbox" id="setBilling" /> 启用阿里云 BSS 账单与余额查询（需 AliyunBSSReadOnlyAccess）</label>
            <label class="check-row"><input type="checkbox" id="setWebhookOn" /> 启用 Webhook 告警推送</label>
            <div class="field">
              <label>自定义 Webhook URL（留空则沿用 Worker 内置环境变量 / Relay）</label>
              <input class="input" id="setWebhookUrl" placeholder="https://..." />
            </div>
            <div style="display:flex;gap:8px;">
              <button class="btn btn-primary" type="submit">保存设置</button>
              <button class="btn" type="button" id="btnTestWebhook">发送测试通知</button>
            </div>
          </form>
        </div>

        <div class="card">
          <h3 style="margin:0 0 14px;font-size:15px;">修改管理员密码</h3>
          <form id="passForm">
            <div class="field">
              <label>当前密码</label>
              <input class="input" type="password" id="oldPass" required />
            </div>
            <div class="field">
              <label>新密码（至少 6 位）</label>
              <input class="input" type="password" id="newPass" required />
            </div>
            <button class="btn btn-primary" type="submit">更新密码</button>
          </form>
          <div style="margin-top:20px;padding-top:14px;border-top:1px solid var(--line);" class="small muted">
            <b>安全说明：</b>AccessKey Secret 使用 AES-GCM-256 加密存储在 Cloudflare KV 中，面板与 API 永不明文回显。
          </div>
        </div>

        <div class="card" style="grid-column:1/-1;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <h3 style="margin:0;font-size:15px;">账户安全 · 两步验证</h3>
              <div class="small muted" style="margin-top:4px;">面板可以启停云主机与修改账单阈值，强烈建议至少启用一种第二因素。</div>
            </div>
            <span class="pill pill-gray" id="secSummary">—</span>
          </div>

          <!-- TOTP -->
          <div class="sec-block">
            <div class="sec-head">
              <div>
                <div class="sec-title">动态验证码 (TOTP)</div>
                <div class="sec-desc" id="totpState">—</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="btn btn-sm btn-primary hidden" id="btnTotpStart">启用</button>
                <button class="btn btn-sm hidden" id="btnTotpRegen">重新生成恢复码</button>
                <button class="btn btn-sm btn-danger hidden" id="btnTotpDisable">关闭</button>
              </div>
            </div>

            <div id="totpSetup" class="hidden" style="margin-top:14px;">
              <div class="qr-wrap" id="totpQr"></div>
              <div class="small" style="margin:10px 0 12px;">
                用验证器 App（Google Authenticator / 1Password / Aegis 等）扫码；若无法扫码，手动输入密钥：
                <code id="totpSecret" style="font-family:var(--mono);"></code>
              </div>
              <div style="display:flex;gap:8px;align-items:center;max-width:440px;">
                <input
                  class="input"
                  id="totpEnableCode"
                  inputmode="numeric"
                  maxlength="6"
                  placeholder="输入 6 位验证码"
                  style="flex:1;min-width:0;"
                  data-1p-ignore
                  data-bwignore
                  data-lpignore="true"
                />
                <button class="btn btn-primary" id="btnTotpEnable">启用</button>
                <button class="btn" id="btnTotpSetupCancel">取消</button>
              </div>
              <div class="small" id="totpSetupErr" style="color:var(--red);margin-top:6px;"></div>
            </div>

            <div id="secConfirm" class="hidden" style="margin-top:14px;max-width:380px;">
              <div class="small muted" id="secConfirmHint" style="margin-bottom:8px;"></div>
              <input class="input" type="password" id="secPassword" autocomplete="current-password" placeholder="当前密码" style="margin-bottom:8px;" />
              <input class="input hidden" id="secCode" inputmode="numeric" maxlength="6" placeholder="6 位动态验证码" style="margin-bottom:8px;" />
              <div style="display:flex;gap:8px;">
                <button class="btn btn-danger" id="btnSecConfirm">确认</button>
                <button class="btn" id="btnSecCancel">取消</button>
              </div>
            </div>

            <div id="recoveryBox" class="hidden" style="margin-top:14px;"></div>
          </div>

          <!-- Passkey -->
          <div class="sec-block">
            <div class="sec-head">
              <div>
                <div class="sec-title">Passkey 快捷登录</div>
                <div class="sec-desc" id="passkeyState">—</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input class="input" id="passkeyName" placeholder="设备名称（可留空）" style="width:170px;" />
                <button class="btn btn-sm btn-primary" id="btnPasskeyAdd">添加 Passkey</button>
                <button class="btn btn-sm btn-danger hidden" id="btnPasskeyReset">重置绑定</button>
              </div>
            </div>
            <div id="passkeyList" style="margin-top:10px;"></div>
            <div class="small muted" style="margin-top:10px;">
              Passkey 与当前域名绑定（<code id="passkeyOrigin" style="font-family:var(--mono);">—</code>），换域名后需重新绑定；
              它不依赖密码，也不产生可被窃取的共享密钥。
            </div>
          </div>
        </div>
      </div>
    </section>
  </main>
</div>

<!-- INSTANCE MODAL -->
<div id="instModal" class="modal-backdrop hidden">
  <div class="modal">
    <div class="modal-head">
      <div class="modal-title" id="modalTitle">添加账号 / 实例</div>
      <button class="btn btn-sm" id="btnCloseModal">关闭</button>
    </div>
    <form id="instForm">
      <input type="hidden" id="fId" />
      <div class="form-grid">
        <div class="field">
          <label>实例别名</label>
          <input class="input" id="fName" required placeholder="例如 东京节点 / 香港节点" />
        </div>
        <div class="field">
          <label>阿里云站点</label>
          <select id="fSite">
            <option value="international">国际站 (Alibaba Cloud · USD)</option>
            <option value="china">中国站 (阿里云 · CNY)</option>
          </select>
        </div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>地域 RegionId</label>
          <input class="input" id="fRegion" list="regionPresets" required placeholder="ap-northeast-1" />
          <datalist id="regionPresets">
            <option value="ap-northeast-1">日本（东京）</option>
            <option value="cn-hongkong">中国香港</option>
            <option value="ap-southeast-1">新加坡</option>
            <option value="us-west-1">美国（硅谷）</option>
            <option value="us-east-1">美国（弗吉尼亚）</option>
            <option value="eu-central-1">德国（法兰克福）</option>
            <option value="cn-hangzhou">华东1（杭州）</option>
            <option value="cn-shanghai">华东2（上海）</option>
            <option value="cn-shenzhen">华南1（深圳）</option>
          </datalist>
        </div>
        <div class="field">
          <label>ECS 实例 ID</label>
          <input class="input mono" id="fInstanceId" required placeholder="i-xxxxxxxxxxxx" />
        </div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>AccessKey ID</label>
          <input class="input mono" id="fAk" required placeholder="LTAI5t..." />
        </div>
        <div class="field">
          <label>AccessKey Secret <span class="muted" id="fSkHint"></span></label>
          <input class="input mono" type="password" id="fSk" placeholder="编辑时留空表示不修改" />
        </div>
      </div>

      <div class="form-grid">
        <div class="field">
          <label>CDT 流量包配额 (GB)</label>
          <input class="input" type="number" id="fQuota" value="200" min="1" />
        </div>
        <div class="field">
          <label>超限自动停机阈值 (GB)</label>
          <input class="input" type="number" id="fThreshold" value="180" min="1" />
        </div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>流量告警水位 (GB, 逗号分隔)</label>
          <input class="input" id="fAlerts" value="100,180" />
        </div>
        <div class="field">
          <label>停机模式</label>
          <select id="fStopMode">
            <option value="StopCharging">节省停机 (StopCharging · 推荐省钱)</option>
            <option value="KeepCharging">普通停机 (KeepCharging)</option>
          </select>
        </div>
      </div>

      <div style="border-top:1px solid var(--line);margin:12px 0;padding-top:12px;">
        <label class="check-row"><input type="checkbox" id="fNightStop" checked /> <b>启用晚上自动节省停机（运行窗口）</b></label>
        <div class="form-grid">
          <div class="field">
            <label>每日开机时间 (窗口开始)</label>
            <input class="input" type="time" id="fStart" value="08:00" />
          </div>
          <div class="field">
            <label>每日夜间节省停机时间 (窗口结束)</label>
            <input class="input" type="time" id="fEnd" value="23:00" />
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>备用小时单价 (USD/h · 有 BSS 时自动按实测算)</label>
            <input class="input" type="number" step="0.0001" min="0" id="fHourly" value="0.0006" />
          </div>
          <div class="field">
            <label>停机固定月费 (云盘等, USD/月)</label>
            <input class="input" type="number" step="0.01" min="0" id="fFixed" value="0" />
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>单机月费预算上限 (USD)</label>
            <input class="input" type="number" step="0.01" min="0" id="fBudget" value="0.25" />
          </div>
          <div class="field" style="padding-top:22px;">
            <label class="check-row"><input type="checkbox" id="fKeepalive" checked /> 运行窗口内掉线自动拉起</label>
          </div>
        </div>
        <label class="check-row"><input type="checkbox" id="fTrafficStop" checked /> CDT 流量达到阈值时自动节省停机</label>
        <label class="check-row"><input type="checkbox" id="fBudgetGuard" checked /> 实测月费达到预算上限时自动节省停机</label>
        <label class="check-row"><input type="checkbox" id="fEnabled" checked /> 启用此实例的自动巡检</label>
      </div>

      <div class="preview-box" id="costPreview">月费试算加载中...</div>

      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button class="btn" type="button" id="btnCancelModal">取消</button>
        <button class="btn btn-primary" type="submit">保存实例</button>
      </div>
    </form>
  </div>
</div>

<div id="toast" class="toast hidden"></div>

<script>
const $ = (id) => document.getElementById(id);
let state = {
  overview: null,
  authInit: false,
  tab: "overview",
  mfa: { stage: "password", pending: "" },
  mfaAvailable: { totp: false, passkey: false },
  security: null,
  secAction: null
};

// Theme
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  localStorage.setItem("cdt_theme", t);
}
applyTheme(localStorage.getItem("cdt_theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
$("btnTheme").onclick = () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");

function toast(msg, type = "ok") {
  const el = $("toast");
  el.textContent = msg;
  el.className = "toast " + type;
  el.classList.remove("hidden");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(opts.headers || {}) },
    ...opts
  });
  const data = await res.json().catch(() => ({ ok: false, error: "响应解析失败" }));
  if (!res.ok || data.ok === false) {
    // Unauthenticated on a normal endpoint means the session died: reset the login view.
    // MFA/login endpoints return 401 for "wrong code", which must not reset the flow.
    const authFlowPaths = [
      "/api/auth/login",
      "/api/auth/setup",
      "/api/auth/totp",
      "/api/auth/recovery",
      "/api/auth/passkey/options",
      "/api/auth/passkey/verify",
      "/api/auth/status"
    ];
    if (res.status === 401 && !authFlowPaths.includes(path)) {
      showAuth(true);
    }
    const err = new Error(data.error || ("HTTP " + res.status));
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return data;
}

// --- base64url helpers for WebAuthn ---
function bufToB64u(buf) {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64uToBuf(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function serializeCredential(cred) {
  const response = cred.response || {};
  const out = {
    id: cred.id,
    rawId: bufToB64u(cred.rawId),
    type: cred.type,
    clientDataJSON: bufToB64u(response.clientDataJSON)
  };
  if (response.attestationObject) out.attestationObject = bufToB64u(response.attestationObject);
  if (response.authenticatorData) out.authenticatorData = bufToB64u(response.authenticatorData);
  if (response.signature) out.signature = bufToB64u(response.signature);
  if (response.userHandle) out.userHandle = bufToB64u(response.userHandle);
  try {
    if (typeof response.getTransports === "function") out.transports = response.getTransports();
  } catch {
    // Firefox may throw here; transports are optional
  }
  return out;
}

function passkeySupported() {
  return Boolean(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
}

function showAuth(initialized) {
  state.authInit = initialized;
  state.mfa = { stage: "password", pending: "" };
  $("appView").classList.add("hidden");
  $("authView").classList.remove("hidden");
  $("authErr").textContent = "";
  $("authTotpWrap").classList.add("hidden");
  $("authRecoveryWrap").classList.add("hidden");
  $("authUserWrap").classList.remove("hidden");
  $("authPassWrap").classList.remove("hidden");
  $("authTotp").value = "";
  $("authRecovery").value = "";
  $("authPass").required = true;
  $("authBtn").textContent = initialized ? "登录" : "创建并登录";
  $("passkeyHint").textContent = "";
  if (!initialized) {
    $("authSub").textContent = "首次使用 · 创建管理员账号";
    $("authConfirmWrap").classList.remove("hidden");
    $("btnPasskeyLogin").classList.add("hidden");
    $("passkeyHint").classList.add("hidden");
  } else {
    $("authSub").textContent = "登录管理面板";
    $("authConfirmWrap").classList.add("hidden");
    const canPasskey = Boolean(state.mfaAvailable.passkey) && passkeySupported();
    $("btnPasskeyLogin").classList.toggle("hidden", !canPasskey);
    if (state.mfaAvailable.passkey && !passkeySupported()) {
      $("passkeyHint").textContent = "当前浏览器不支持 Passkey，请使用密码登录";
      $("passkeyHint").classList.remove("hidden");
    } else {
      $("passkeyHint").classList.add("hidden");
    }
  }
}

async function enterApp() {
  $("authPass").value = "";
  $("authPass2").value = "";
  $("authTotp").value = "";
  $("authRecovery").value = "";
  $("authErr").textContent = "";
  state.mfa = { stage: "password", pending: "" };
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  await loadOverview();
  loadSecurity().catch(() => {});
}

$("authUseRecovery").onclick = () => {
  state.mfa.stage = "recovery";
  $("authTotpWrap").classList.add("hidden");
  $("authRecoveryWrap").classList.remove("hidden");
  $("authBtn").textContent = "使用恢复码登录";
  $("authRecovery").focus();
};

$("authUseTotp").onclick = () => {
  state.mfa.stage = "totp";
  $("authRecoveryWrap").classList.add("hidden");
  $("authTotpWrap").classList.remove("hidden");
  $("authBtn").textContent = "验证并登录";
  $("authTotp").focus();
};

function backToPassword() {
  state.mfa = { stage: "password", pending: "" };
  $("authTotpWrap").classList.add("hidden");
  $("authRecoveryWrap").classList.add("hidden");
  $("authUserWrap").classList.remove("hidden");
  $("authPassWrap").classList.remove("hidden");
  $("authTotp").value = "";
  $("authRecovery").value = "";
  $("authUser").required = true;
  $("authPass").required = true;
  $("authSub").textContent = "登录管理面板";
  $("authBtn").textContent = "登录";
  $("authPass").focus();
}

$("authBackToPassword").onclick = backToPassword;
$("authBackToPassword2").onclick = backToPassword;

$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  $("authErr").textContent = "";
  const username = $("authUser").value.trim();
  const password = $("authPass").value;

  if (!state.authInit) {
    if (password !== $("authPass2").value) {
      $("authErr").textContent = "两次输入的密码不一致";
      return;
    }
    try {
      await api("/api/auth/setup", { method: "POST", body: JSON.stringify({ username, password }) });
      await enterApp();
    } catch (err) {
      $("authErr").textContent = err.message;
    }
    return;
  }

  try {
    if (state.mfa.stage === "password") {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      if (res.mfa === "totp") {
        state.mfa = { stage: "totp", pending: res.pending };
        // At the second-factor step the password fields are irrelevant: hiding them
        // keeps third-party password managers from attaching their inline icon to a
        // field that has moved, which used to leave it floating outside the card.
        $("authUserWrap").classList.add("hidden");
        $("authPassWrap").classList.add("hidden");
        $("authUser").required = false;
        $("authPass").required = false;
        $("authTotpWrap").classList.remove("hidden");
        $("authRecoveryWrap").classList.add("hidden");
        $("authBtn").textContent = "验证并登录";
        $("authSub").textContent = "两步验证";
        $("authTotp").focus();
        return;
      }
      await enterApp();
      return;
    }

    if (state.mfa.stage === "recovery") {
      const res = await api("/api/auth/recovery", {
        method: "POST",
        body: JSON.stringify({ pending: state.mfa.pending, code: $("authRecovery").value.trim() })
      });
      await enterApp();
      if (typeof res.recoveryCodesRemaining === "number") {
        toast("已使用恢复码登录，剩余 " + res.recoveryCodesRemaining + " 个");
      }
      return;
    }

    await api("/api/auth/totp", {
      method: "POST",
      body: JSON.stringify({ pending: state.mfa.pending, code: $("authTotp").value.trim() })
    });
    await enterApp();
  } catch (err) {
    $("authErr").textContent = err.message;
  }
};

$("btnPasskeyLogin").onclick = async () => {
  $("authErr").textContent = "";
  const btn = $("btnPasskeyLogin");
  btn.disabled = true;
  try {
    const res = await api("/api/auth/passkey/options", { method: "POST" });
    const publicKey = { ...res.options.publicKey };
    publicKey.challenge = b64uToBuf(publicKey.challenge);
    publicKey.allowCredentials = (publicKey.allowCredentials || []).map((c) => ({
      ...c,
      id: b64uToBuf(c.id)
    }));
    const credential = await navigator.credentials.get({ publicKey });
    await api("/api/auth/passkey/verify", {
      method: "POST",
      body: JSON.stringify({
        challengeState: res.challengeState,
        credential: serializeCredential(credential)
      })
    });
    await enterApp();
  } catch (err) {
    if (err && err.name === "NotAllowedError") {
      $("authErr").textContent = "Passkey 验证被取消或超时";
    } else {
      $("authErr").textContent = err.message || "Passkey 登录失败";
    }
  } finally {
    btn.disabled = false;
  }
};

async function refreshAuthFlags() {
  try {
    const s = await api("/api/auth/status");
    state.mfaAvailable = {
      totp: Boolean(s.mfa && s.mfa.totp),
      passkey: Boolean(s.mfa && s.mfa.passkey)
    };
    state.authInit = Boolean(s.initialized);
  } catch {
    // keep whatever we had; the password form still works
  }
}

$("btnLogout").onclick = async () => {
  await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  await refreshAuthFlags();
  showAuth(state.authInit);
};

// Tabs
document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.onclick = () => {
    state.tab = btn.dataset.tab;
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b === btn));
    ["overview", "instances", "events", "settings"].forEach((t) => {
      $("tab-" + t).classList.toggle("hidden", t !== state.tab);
    });
    if (state.tab === "settings") loadSecurity().catch(() => {});
  };
});

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function statusPill(inst) {
  const st = inst.state || {};
  const s = st.status || "Unknown";
  if (st.trafficStopPeriod && st.trafficStopPeriod === state.overview?.now?.period) {
    return '<span class="pill pill-red"><span class="dot"></span>流量熔断停机</span>';
  }
  if (st.budgetStopPeriod && st.budgetStopPeriod === state.overview?.now?.period) {
    return '<span class="pill pill-amber"><span class="dot"></span>预算熔断停机</span>';
  }
  if (s === "Running") return '<span class="pill pill-green"><span class="dot"></span>运行中</span>';
  if (s === "Starting") return '<span class="pill pill-blue"><span class="dot"></span>开机中</span>';
  if (s === "Stopping") return '<span class="pill pill-amber"><span class="dot"></span>停机中</span>';
  if (s === "Stopped") {
    const mode = st.stoppedMode === "StopCharging" ? "节省停机" : "已停机";
    return '<span class="pill pill-gray"><span class="dot"></span>' + mode + '</span>';
  }
  return '<span class="pill pill-gray">' + esc(s) + '</span>';
}

function renderWindowBar(inst, nowMin) {
  let segs = "";
  if (!inst.nightStopEnabled) {
    segs = '<div class="win-active" style="left:0%;width:100%;"></div>';
  } else {
    const toMin = (v) => { const [h, m] = String(v || "00:00").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
    const s = toMin(inst.activeStartTime);
    const e = toMin(inst.activeEndTime);
    if (s === e) {
      segs = '<div class="win-active" style="left:0%;width:100%;"></div>';
    } else if (e > s) {
      segs = '<div class="win-active" style="left:' + (s / 14.4).toFixed(2) + '%;width:' + ((e - s) / 14.4).toFixed(2) + '%;"></div>';
    } else {
      segs = '<div class="win-active" style="left:' + (s / 14.4).toFixed(2) + '%;width:' + ((1440 - s) / 14.4).toFixed(2) + '%;"></div>'
           + '<div class="win-active" style="left:0%;width:' + (e / 14.4).toFixed(2) + '%;"></div>';
    }
  }
  const nowPct = Math.min(100, Math.max(0, (nowMin / 14.4))).toFixed(2);
  return '<div class="win-bar">' + segs + '<div class="win-now" style="left:' + nowPct + '%;" title="当前时间"></div></div>'
       + '<div class="win-ticks"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>';
}

function renderOverview(data) {
  state.overview = data;
  const s = data.summary;
  $("clockLabel").textContent = data.now.period + "-" + String(data.now.day).padStart(2, "0") + " " + data.now.hhmm + " · " + data.now.timezone;

  // Budget banner if approaching/exceeding $0.50
  const banner = $("budgetBanner");
  if (s.totalEstimatedUsd > s.monthlyBudgetUsd) {
    banner.classList.remove("hidden");
    banner.innerHTML = '<b>月费预警：</b>当前全部实例预计月费 <b>$' + s.totalEstimatedUsd.toFixed(3) + '</b>，超出目标预算 <b>$' + s.monthlyBudgetUsd.toFixed(2) + '</b>。建议缩短夜间运行窗口（提前节省停机）以将费用压回 $' + s.monthlyBudgetUsd.toFixed(2) + ' 以内。';
  } else {
    banner.classList.add("hidden");
  }

  const budgetPct = Math.min(100, Math.round((s.budgetRatio || 0) * 100));
  const budgetClass = budgetPct >= 95 ? "danger" : budgetPct >= 75 ? "warn" : "";

  $("kpiGrid").innerHTML =
    '<div class="card">'
      + '<div class="kpi-label"><span>在线实例</span><span class="pill pill-green">自动巡检</span></div>'
      + '<div class="kpi-val">' + s.runningCount + ' <span class="small muted">/ ' + s.totalInstances + ' 台</span></div>'
      + '<div class="kpi-sub">已停机 ' + s.stoppedCount + ' 台 · Cron 每 10 分钟</div>'
    + '</div>'
    + '<div class="card">'
      + '<div class="kpi-label"><span>本月总 CDT 流量</span><span class="pill pill-blue">' + esc(data.now.period) + '</span></div>'
      + '<div class="kpi-val">' + s.totalTrafficGB.toFixed(2) + ' <span class="small muted">GB</span></div>'
      + '<div class="kpi-sub">按账号流量池自动统计与熔断</div>'
    + '</div>'
    + '<div class="card">'
      + '<div class="kpi-label"><span>本月实时费用 / 全月预估</span><span class="pill ' + (budgetPct >= 95 ? "pill-red" : budgetPct >= 75 ? "pill-amber" : "pill-green") + '">预算 $' + s.monthlyBudgetUsd.toFixed(2) + '</span></div>'
      + '<div class="kpi-val">$' + s.totalActualUsd.toFixed(4) + ' <span class="small muted">→ 预计 $' + s.totalEstimatedUsd.toFixed(3) + '</span></div>'
      + '<div class="bar-track" style="margin:4px 0;"><div class="bar-fill ' + budgetClass + '" style="width:' + budgetPct + '%"></div></div>'
      + '<div class="kpi-sub">阿里云 BSS 实时账单 · 剩余预算 $' + s.remainingBudgetUsd.toFixed(3) + '</div>'
    + '</div>'
    + '<div class="card">'
      + '<div class="kpi-label"><span>夜间节省停机</span><span class="pill pill-violet">省钱模式</span></div>'
      + '<div class="kpi-val">-$' + s.totalSavedUsd.toFixed(3) + '</div>'
      + '<div class="kpi-sub">相比 24h 全天运行节省 <b>' + s.savedPercent + '%</b> (全天 $' + s.totalFull24hUsd.toFixed(3) + ')</div>'
    + '</div>';

  // Instance Cards
  if (!data.instances.length) {
    $("overviewCards").innerHTML = '<div class="card" style="grid-column:1/-1;text-align:center;padding:32px;">暂无实例，点击右上角「+ 添加账号/实例」开始监控。</div>';
  } else {
    $("overviewCards").innerHTML = data.instances.map((inst) => {
      const st = inst.state || {};
      const c = inst.cost;
      const used = Number(st.trafficGB || 0);
      const pct = Math.min(100, Math.round((used / (inst.quotaGB || 200)) * 100));
      const tCls = used >= inst.thresholdGB ? "danger" : used >= inst.thresholdGB * 0.8 ? "warn" : "";
      const errHtml = st.lastError ? '<div class="small" style="color:var(--red);">⚠ ' + esc(st.lastError) + '</div>' : '';
      const billNote = c.hasBssBill
        ? 'BSS 实测 (~$' + Number(c.effectiveHourlyUsd || 0).toFixed(4) + '/h)'
        : '待同步 BSS';
      const estNote = c.rateSource === "bss"
        ? '按 BSS 实测外推 · 上限 $' + c.budgetUsd.toFixed(2)
        : '按备用单价 · 上限 $' + c.budgetUsd.toFixed(2);
      const balHtml = st.balance !== undefined && st.balance !== null
        ? ' · 余额 ' + esc(st.currency || "") + ' ' + Number(st.balance).toFixed(2)
        : '';

      return '<div class="inst-card">'
        + '<div class="inst-head">'
          + '<div>'
            + '<div class="inst-name">' + esc(inst.name) + ' ' + statusPill(inst) + '</div>'
            + '<div class="inst-meta">'
              + '<span class="pill pill-gray mono">' + esc(inst.regionId) + '</span>'
              + '<span class="pill pill-gray mono">' + esc(inst.instanceId) + '</span>'
              + (st.publicIp ? '<span class="pill pill-blue mono" style="cursor:pointer;" onclick="navigator.clipboard?.writeText(\'' + esc(st.publicIp) + '\');toast(\'已复制 IP\')">IP ' + esc(st.publicIp) + '</span>' : '')
            + '</div>'
          + '</div>'
          + '<span class="small muted">' + (c.window.inWindow ? "窗口内" : "夜间休眠中") + '</span>'
        + '</div>'
        + errHtml
        + '<div class="bar-wrap">'
          + '<div class="bar-head"><span>CDT 流量（阈值 ' + inst.thresholdGB + ' GB）</span><span class="mono"><b>' + used.toFixed(2) + '</b> / ' + inst.quotaGB + ' GB</span></div>'
          + '<div class="bar-track"><div class="bar-fill ' + tCls + '" style="width:' + pct + '%"></div></div>'
        + '</div>'
        + '<div class="cost-box">'
          + '<div><div class="cost-cell-label">本月实时账单 (BSS)</div><div class="cost-cell-val">$' + c.actualUsd.toFixed(4) + '</div><div class="small muted">' + billNote + '</div></div>'
          + '<div><div class="cost-cell-label">预计全月费用</div><div class="cost-cell-val" style="color:' + (c.estimatedMonthlyUsd > c.budgetUsd ? 'var(--red)' : 'var(--accent)') + '">$' + c.estimatedMonthlyUsd.toFixed(3) + '</div><div class="small muted">' + estNote + '</div></div>'
          + '<div><div class="cost-cell-label">夜间省电</div><div class="cost-cell-val">-' + c.savedPercent + '%</div><div class="small muted">省 $' + c.savedMonthlyUsd.toFixed(3) + '/月</div></div>'
        + '</div>'
        + '<div>'
          + '<div class="bar-head"><span>运行窗口：' + esc(c.window.summary) + '</span><span class="small muted">停机模式：' + (inst.stoppedMode === "StopCharging" ? "节省停机" : "普通") + esc(balHtml) + '</span></div>'
          + renderWindowBar(inst, data.now.minuteOfDay)
        + '</div>'
        + '<div class="inst-actions">'
          + '<button class="btn btn-sm" onclick="doAction(\'' + esc(inst.id) + '\',\'start\')">开机</button>'
          + '<button class="btn btn-sm" onclick="doAction(\'' + esc(inst.id) + '\',\'stop\')">节省停机</button>'
          + '<button class="btn btn-sm" onclick="doAction(\'' + esc(inst.id) + '\',\'sync\')">立即同步</button>'
          + '<button class="btn btn-sm" style="margin-left:auto;" onclick="openModal(\'' + esc(inst.id) + '\')">编辑配置</button>'
        + '</div>'
      + '</div>';
    }).join("");
  }

  // Instances management table
  $("instancesTable").innerHTML = !data.instances.length
    ? '<div class="muted" style="padding:20px;text-align:center;">暂无实例</div>'
    : data.instances.map((inst) =>
      '<div class="event-row" style="align-items:center;justify-content:space-between;flex-wrap:wrap;">'
        + '<div>'
          + '<div style="font-weight:700;">' + esc(inst.name) + ' ' + statusPill(inst) + (inst.enabled ? '' : ' <span class="pill pill-gray">已停用</span>') + '</div>'
          + '<div class="small muted mono" style="margin-top:3px;">'
            + esc(inst.regionId) + ' · ' + esc(inst.instanceId) + ' · AK ' + esc(inst.accessKeyIdMasked)
            + ' · 窗口 ' + (inst.nightStopEnabled ? (inst.activeStartTime + '-' + inst.activeEndTime) : '全天')
            + ' · 预算 $' + Number(inst.monthlyBudgetUsd || 0).toFixed(2)
          + '</div>'
        + '</div>'
        + '<div style="display:flex;gap:8px;">'
          + '<button class="btn btn-sm" onclick="openModal(\'' + esc(inst.id) + '\')">编辑</button>'
          + '<button class="btn btn-sm btn-danger" onclick="delInstance(\'' + esc(inst.id) + '\',\'' + esc(inst.name) + '\')">删除</button>'
        + '</div>'
      + '</div>'
    ).join("");

  // Events
  $("eventsList").innerHTML = !(data.events || []).length
    ? '<div class="muted" style="padding:20px;text-align:center;">暂无日志记录</div>'
    : data.events.map((ev) => {
      const cls = ev.level === "error" ? "pill-red" : ev.level === "warn" ? "pill-amber" : ev.level === "ok" ? "pill-green" : "pill-blue";
      const t = (ev.ts || "").replace("T", " ").slice(0, 19);
      return '<div class="event-row">'
        + '<div class="event-time">' + esc(t) + '</div>'
        + '<div style="flex:1;">'
          + '<span class="pill ' + cls + '" style="margin-right:6px;">' + esc(ev.instanceName || ev.kind) + '</span>'
          + '<b>' + esc(ev.title) + '</b>'
          + (ev.detail ? '<div class="small muted" style="margin-top:2px;">' + esc(ev.detail) + '</div>' : '')
        + '</div>'
      + '</div>';
    }).join("");

  // Settings form
  const cfg = data.settings;
  $("setBudget").value = cfg.monthlyBudgetUsd;
  $("setRate").value = cfg.usdToCnyRate;
  $("setTz").value = cfg.timezone;
  $("setBudgetGuard").checked = !!cfg.budgetGuardEnabled;
  $("setBilling").checked = !!cfg.billingEnabled;
  $("setWebhookOn").checked = !!cfg.webhookEnabled;
  $("setWebhookUrl").value = cfg.webhookUrl || "";
}

async function loadOverview() {
  const data = await api("/api/overview");
  renderOverview(data);
}

window.doAction = async (id, action) => {
  try {
    toast(action === "sync" ? "正在同步实例状态与账单..." : "指令发送中...");
    await api("/api/instances/" + encodeURIComponent(id) + "/action", {
      method: "POST",
      body: JSON.stringify({ action })
    });
    toast("操作成功");
    await loadOverview();
  } catch (err) {
    toast(err.message, "err");
  }
};

window.delInstance = async (id, name) => {
  if (!confirm("确定要删除实例「" + name + "」吗？")) return;
  try {
    await api("/api/instances/" + encodeURIComponent(id), { method: "DELETE" });
    toast("已删除");
    await loadOverview();
  } catch (err) {
    toast(err.message, "err");
  }
};

// Modal & Live Cost Calculator
function updateCostPreview() {
  const night = $("fNightStop").checked;
  const hourly = Number($("fHourly").value || 0);
  const fixed = Number($("fFixed").value || 0);
  const budget = Number($("fBudget").value || 0);
  let activeHours = 24;
  if (night) {
    const [sh, sm] = ($("fStart").value || "08:00").split(":").map(Number);
    const [eh, em] = ($("fEnd").value || "23:00").split(":").map(Number);
    const s = sh * 60 + sm, e = eh * 60 + em;
    if (s !== e) activeHours = (e > s ? (e - s) : (1440 - s + e)) / 60;
  }
  const days = 30;
  const est = activeHours * days * hourly + fixed;
  const full = 24 * days * hourly + fixed;
  const saved = Math.max(0, full - est);
  const pct = full > 0 ? ((saved / full) * 100).toFixed(1) : "0.0";
  const ok = budget <= 0 || est <= budget;
  $("costPreview").innerHTML =
    '<b>实时月费预估（按 30 天）：</b>每日运行 <b>' + activeHours.toFixed(1) + 'h</b> / 夜间节省停机 <b>' + (24 - activeHours).toFixed(1) + 'h</b><br>'
    + '预计月费：<b style="color:' + (ok ? 'var(--accent)' : 'var(--red)') + '">$' + est.toFixed(3) + ' USD</b>'
    + '（24h 全天约 $' + full.toFixed(3) + '，夜间省电立省 <b>$' + saved.toFixed(3) + ' / ' + pct + '%</b>）'
    + (ok ? ' · 符合单机预算' : ' · ⚠ 超出单机预算 $' + budget.toFixed(2));
}

["fNightStop", "fStart", "fEnd", "fHourly", "fFixed", "fBudget"].forEach((id) => {
  $(id).addEventListener("input", updateCostPreview);
  $(id).addEventListener("change", updateCostPreview);
});

window.openModal = (id = "") => {
  const inst = id ? (state.overview?.instances || []).find((x) => x.id === id) : null;
  $("modalTitle").textContent = inst ? "编辑实例配置" : "添加阿里云账号 / 实例";
  $("fId").value = inst?.id || "";
  $("fName").value = inst?.name || "";
  $("fSite").value = inst?.site || "international";
  $("fRegion").value = inst?.regionId || "ap-northeast-1";
  $("fInstanceId").value = inst?.instanceId || "";
  $("fAk").value = inst?.accessKeyId || "";
  $("fSk").value = "";
  $("fSkHint").textContent = inst ? "（已加密保存，留空不修改）" : "（必填）";
  $("fQuota").value = inst?.quotaGB ?? 200;
  $("fThreshold").value = inst?.thresholdGB ?? 180;
  $("fAlerts").value = (inst?.alertLevelsGB || [100, 180]).join(",");
  $("fStopMode").value = inst?.stoppedMode || "StopCharging";
  $("fNightStop").checked = inst ? !!inst.nightStopEnabled : true;
  $("fStart").value = inst?.activeStartTime || "08:00";
  $("fEnd").value = inst?.activeEndTime || "23:00";
  $("fHourly").value = inst?.hourlyPriceUsd ?? 0.0006;
  $("fFixed").value = inst?.fixedMonthlyUsd ?? 0;
  $("fBudget").value = inst?.monthlyBudgetUsd ?? 0.25;
  $("fKeepalive").checked = inst ? !!inst.keepaliveEnabled : true;
  $("fTrafficStop").checked = inst ? !!inst.stopOnTrafficThreshold : true;
  $("fBudgetGuard").checked = inst ? !!inst.budgetGuardEnabled : true;
  $("fEnabled").checked = inst ? !!inst.enabled : true;
  updateCostPreview();
  $("instModal").classList.remove("hidden");
};

const closeModal = () => $("instModal").classList.add("hidden");
$("btnCloseModal").onclick = closeModal;
$("btnCancelModal").onclick = closeModal;
$("btnAddInst").onclick = () => openModal("");
$("btnQuickAdd").onclick = () => openModal("");

$("instForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("/api/instances", {
      method: "POST",
      body: JSON.stringify({
        id: $("fId").value || undefined,
        name: $("fName").value.trim(),
        site: $("fSite").value,
        regionId: $("fRegion").value.trim(),
        instanceId: $("fInstanceId").value.trim(),
        accessKeyId: $("fAk").value.trim(),
        accessKeySecret: $("fSk").value.trim() || undefined,
        quotaGB: Number($("fQuota").value),
        thresholdGB: Number($("fThreshold").value),
        alertLevelsGB: $("fAlerts").value,
        stoppedMode: $("fStopMode").value,
        nightStopEnabled: $("fNightStop").checked,
        activeStartTime: $("fStart").value,
        activeEndTime: $("fEnd").value,
        hourlyPriceUsd: Number($("fHourly").value),
        fixedMonthlyUsd: Number($("fFixed").value),
        monthlyBudgetUsd: Number($("fBudget").value),
        keepaliveEnabled: $("fKeepalive").checked,
        stopOnTrafficThreshold: $("fTrafficStop").checked,
        budgetGuardEnabled: $("fBudgetGuard").checked,
        enabled: $("fEnabled").checked
      })
    });
    closeModal();
    toast("实例已保存");
    await loadOverview();
  } catch (err) {
    toast(err.message, "err");
  }
};

$("btnSyncAll").onclick = async () => {
  $("btnSyncAll").disabled = true;
  try {
    toast("正在巡检全部实例...");
    await api("/api/sync", { method: "POST" });
    toast("巡检完成");
    await loadOverview();
  } catch (err) {
    toast(err.message, "err");
  } finally {
    $("btnSyncAll").disabled = false;
  }
};

$("settingsForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify({
        monthlyBudgetUsd: Number($("setBudget").value),
        usdToCnyRate: Number($("setRate").value),
        timezone: $("setTz").value.trim(),
        budgetGuardEnabled: $("setBudgetGuard").checked,
        billingEnabled: $("setBilling").checked,
        webhookEnabled: $("setWebhookOn").checked,
        webhookUrl: $("setWebhookUrl").value.trim()
      })
    });
    toast("设置已保存");
    await loadOverview();
  } catch (err) {
    toast(err.message, "err");
  }
};

$("btnTestWebhook").onclick = async () => {
  try {
    await api("/api/webhook/test", { method: "POST" });
    toast("测试通知已发送");
  } catch (err) {
    toast(err.message, "err");
  }
};

$("passForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ oldPassword: $("oldPass").value, newPassword: $("newPass").value })
    });
    $("oldPass").value = "";
    $("newPass").value = "";
    toast("管理员密码已更新");
  } catch (err) {
    toast(err.message, "err");
  }
};

$("btnClearEvents").onclick = async () => {
  if (!confirm("确定清空所有事件日志吗？")) return;
  await api("/api/events", { method: "DELETE" });
  toast("日志已清空");
  await loadOverview();
};

// ---------------------------------------------------------------- 账户安全（TOTP / Passkey）

async function loadSecurity() {
  const data = await api("/api/security");
  state.security = data.security;
  // Keep the login page in sync: after enabling TOTP / binding a passkey the user
  // may log out in this very session, and the passkey button must already be there.
  state.mfaAvailable = {
    totp: Boolean(data.security && data.security.totpEnabled),
    passkey: Boolean(data.security && data.security.passkeyCount)
  };
  renderSecurity(data);
}

function renderSecurity(data) {
  const sec = data.security || {};
  const totals = [];
  if (sec.totpEnabled) totals.push("TOTP");
  if (sec.passkeyCount) totals.push("Passkey × " + sec.passkeyCount);
  $("secSummary").textContent = totals.length ? "已启用 " + totals.join(" + ") : "未启用两步验证";
  $("secSummary").className = "pill " + (totals.length ? "pill-green" : "pill-amber");

  $("totpState").textContent = sec.totpEnabled
    ? "已启用" + (sec.totpEnabledAt ? " · " + sec.totpEnabledAt.slice(0, 10) : "") +
      " · 恢复码剩余 " + sec.recoveryCodesRemaining + " 个"
    : "未启用。启用后密码 + 动态验证码双因子登录。";
  $("btnTotpStart").classList.toggle("hidden", Boolean(sec.totpEnabled));
  $("btnTotpDisable").classList.toggle("hidden", !sec.totpEnabled);
  $("btnTotpRegen").classList.toggle("hidden", !sec.totpEnabled);

  $("passkeyState").textContent = sec.passkeyCount
    ? "已绑定 " + sec.passkeyCount + " 个 Passkey，可无密码登录"
    : "未绑定。绑定后可用指纹 / 面部 / 安全密钥直接登录。";
  $("passkeyOrigin").textContent = sec.webauthnBound ? sec.webauthnBound.origin : data.currentOrigin || "—";
  $("btnPasskeyReset").classList.toggle("hidden", !sec.passkeyCount);

  const list = sec.passkeys || [];
  $("passkeyList").innerHTML = list.length
    ? list
        .map(function (p) {
          return (
            '<div class="event-row" style="align-items:center;justify-content:space-between;">' +
            "<div><b>" + esc(p.name) + "</b>" +
            '<span class="small muted" style="margin-left:8px;">绑定于 ' + esc((p.createdAt || "").slice(0, 10)) +
            (p.lastUsedAt ? " · 最近使用 " + esc(p.lastUsedAt.slice(0, 10)) : " · 尚未使用") +
            (p.backupEligible ? " · 可同步" : "") + "</span></div>" +
            '<button class="btn btn-sm btn-danger" onclick="removePasskey(\'' + esc(p.id) + "')\">删除</button>" +
            "</div>"
          );
        })
        .join("")
    : '<div class="small muted">还没有绑定任何 Passkey。</div>';
}

function showRecoveryCodes(codes) {
  const box = $("recoveryBox");
  box.innerHTML =
    '<div class="recovery-panel">' +
    '<div style="font-weight:700;margin-bottom:6px;">一次性恢复码（仅显示这一次）</div>' +
    '<div class="small">手机丢失时用它 + 密码登录。每枚只能用一次，请立即剥存到密码管理器或打印保存。</div>' +
    '<div class="code-grid">' +
    codes.map(function (c) { return "<code>" + esc(c) + "</code>"; }).join("") +
    "</div>" +
    '<div style="display:flex;gap:8px;">' +
    '<button class="btn btn-sm" id="btnCopyRecovery">复制全部</button>' +
    '<button class="btn btn-sm btn-primary" id="btnHideRecovery">我已保存</button>' +
    "</div></div>";
  box.classList.remove("hidden");
  $("btnCopyRecovery").onclick = function () {
    const text = codes.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("已复制到剪贴板"); });
    } else {
      window.prompt("手动复制恢复码", text);
    }
  };
  $("btnHideRecovery").onclick = function () {
    codes.length = 0;
    box.innerHTML = "";
    box.classList.add("hidden");
  };
}

function hideSecConfirm() {
  $("secConfirm").classList.add("hidden");
  $("secPassword").value = "";
  $("secCode").value = "";
  state.secAction = null;
}

function askSecConfirm(action, hint, needCode) {
  state.secAction = typeof action === "string" ? { type: action } : action;
  $("secConfirmHint").textContent = hint;
  $("secCode").classList.toggle("hidden", !needCode);
  $("secPassword").value = "";
  $("secCode").value = "";
  $("secConfirm").classList.remove("hidden");
  $("secPassword").focus();
}

$("btnTotpStart").onclick = async function () {
  $("btnTotpStart").disabled = true;
  try {
    const data = await api("/api/security/totp/setup", { method: "POST" });
    $("totpQr").innerHTML = data.qr;
    $("totpSecret").textContent = data.secretGrouped;
    $("totpEnableCode").value = "";
    $("totpSetupErr").textContent = "";
    $("totpSetup").classList.remove("hidden");
    $("btnTotpStart").classList.add("hidden");
    $("totpEnableCode").focus();
  } catch (err) {
    toast(err.message, "err");
  } finally {
    $("btnTotpStart").disabled = false;
  }
};

$("btnTotpSetupCancel").onclick = function () {
  $("totpSetup").classList.add("hidden");
  $("totpQr").innerHTML = "";
  $("btnTotpStart").classList.remove("hidden");
};

$("btnTotpEnable").onclick = async function () {
  const code = $("totpEnableCode").value.trim();
  if (!/^\d{6}$/.test(code)) {
    $("totpSetupErr").textContent = "请输入 6 位数字验证码";
    return;
  }
  $("btnTotpEnable").disabled = true;
  try {
    const data = await api("/api/security/totp/enable", { method: "POST", body: JSON.stringify({ code: code }) });
    $("totpSetup").classList.add("hidden");
    $("totpQr").innerHTML = "";
    toast("两步验证已启用");
    showRecoveryCodes(data.recoveryCodes || []);
    await loadSecurity();
  } catch (err) {
    $("totpSetupErr").textContent = err.message;
  } finally {
    $("btnTotpEnable").disabled = false;
  }
};

$("btnTotpDisable").onclick = function () {
  askSecConfirm("totp-disable", "关闭后登录只剩密码。请输入当前密码与动态验证码。", true);
};

$("btnTotpRegen").onclick = function () {
  askSecConfirm("totp-regen", "旧恢复码会全部作废。请输入当前密码与动态验证码。", true);
};

$("btnPasskeyReset").onclick = function () {
  askSecConfirm("passkey-reset", "将删除全部 Passkey 与域名绑定（改域名后需要重建）。请输入当前密码。", false);
};

$("btnSecCancel").onclick = hideSecConfirm;

$("btnSecConfirm").onclick = async function () {
  const action = state.secAction;
  if (!action) return;
  const password = $("secPassword").value;

  // Adding a passkey starts a WebAuthn ceremony, so hand off to its own flow.
  if (action.type === "passkey-add") {
    if (!password) {
      toast("请输入当前密码", "err");
      return;
    }
    hideSecConfirm();
    await startPasskeyRegistration(password);
    return;
  }

  const payload = { password: password };
  if (action.type === "totp-disable" || action.type === "totp-regen") {
    payload.code = $("secCode").value.trim();
  }
  if (action.type === "passkey-remove") payload.id = action.id;

  const endpoints = {
    "totp-disable": "/api/security/totp/disable",
    "totp-regen": "/api/security/recovery/regenerate",
    "passkey-remove": "/api/security/passkey/remove",
    "passkey-reset": "/api/security/passkey/reset"
  };
  $("btnSecConfirm").disabled = true;
  try {
    const data = await api(endpoints[action.type], { method: "POST", body: JSON.stringify(payload) });
    hideSecConfirm();
    if (action.type === "totp-regen") {
      toast("新的恢复码已生成");
      showRecoveryCodes(data.recoveryCodes || []);
    } else if (action.type === "totp-disable") {
      toast("两步验证已关闭");
      $("recoveryBox").classList.add("hidden");
    } else {
      toast("已更新 Passkey");
    }
    await loadSecurity();
  } catch (err) {
    toast(err.message, "err");
  } finally {
    $("btnSecConfirm").disabled = false;
  }
};

$("btnPasskeyAdd").onclick = function () {
  if (!passkeySupported()) {
    toast("当前浏览器不支持 Passkey", "err");
    return;
  }
  askSecConfirm("passkey-add", "添加 Passkey 需要先确认当前密码。", false);
};

async function startPasskeyRegistration(password) {
  $("btnPasskeyAdd").disabled = true;
  try {
    const res = await api("/api/security/passkey/options", { method: "POST" });
    const publicKey = { ...res.options.publicKey };
    publicKey.challenge = b64uToBuf(publicKey.challenge);
    publicKey.user = { ...publicKey.user, id: b64uToBuf(publicKey.user.id) };
    publicKey.excludeCredentials = (publicKey.excludeCredentials || []).map(function (c) {
      return { ...c, id: b64uToBuf(c.id) };
    });
    const credential = await navigator.credentials.create({ publicKey });
    await api("/api/security/passkey", {
      method: "POST",
      body: JSON.stringify({
        name: $("passkeyName").value.trim(),
        password: password,
        challengeState: res.challengeState,
        credential: serializeCredential(credential)
      })
    });
    $("passkeyName").value = "";
    toast("Passkey 已绑定");
    await loadSecurity();
  } catch (err) {
    if (err && err.name === "NotAllowedError") {
      toast("已取消或超时", "err");
    } else if (err && err.name === "InvalidStateError") {
      toast("该设备已绑定过了", "err");
    } else {
      toast(err.message || "Passkey 绑定失败", "err");
    }
  } finally {
    $("btnPasskeyAdd").disabled = false;
  }
};

window.removePasskey = function (id) {
  askSecConfirm({ type: "passkey-remove", id: id }, "删除该 Passkey 需要确认当前密码。", false);
};

// Bootstrap
(async () => {
  try {
    const status = await api("/api/auth/status");
    state.mfaAvailable = {
      totp: Boolean(status.mfa && status.mfa.totp),
      passkey: Boolean(status.mfa && status.mfa.passkey)
    };
    if (!status.authenticated) {
      showAuth(status.initialized);
    } else {
      $("appView").classList.remove("hidden");
      await loadOverview();
      loadSecurity().catch(function () {});
    }
  } catch (err) {
    showAuth(true);
  }
})();
</script>
</body>
</html>`;
}
