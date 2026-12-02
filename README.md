# Aliyun CDT Tracker (Cloudflare Workers 版)

**运行在 Cloudflare Workers 上的阿里云 CDT 流量监控、多账号管理、夜间自动节省停机与月费预算熔断面板。**

### 🌟 核心特色与架构
本项目参考 [cdt-management](https://github.com/BeacherZ/cdt-management) 的交互设计与核心理念，针对 **Cloudflare Workers + KV** 无服务器架构进行了全面重构，专注**零运维稳定运行**与**账单绝对安全**：

- **Serverless 零运维高可用**：直接托管在 Cloudflare 全球边缘网络，**无需购买或维护任何本地/海外 VPS**，告别 Docker 容器挂掉、宿主机重启掉线、被扫端口等烦恼，Cron 每 10 分钟准时巡检。
- **不怕流量被刷、不刷爆账单**：对比原项目 VPS 部署方式，本系统把**流量保护 + 预算熔断 + 夜间节省停机**三道防线直接放到 Cloudflare Workers 上执行。哪怕机器被恶意刷流量、或者费用接近预设上限（如 **\$0.50/月**），边缘节点也会第一时间下发 `StopCharging`（节省停机），**绝不让账单刷没整个房子**。
- **多账号 / 多实例统一托管**：支持在网页端随时新增、编辑、删除多个阿里云账号与 ECS 实例（国际站 / 中国站自动识别），每台独立配置 AK/SK、CDT 流量池配额（国内 20GB / 海外含香港 200GB）与停机阈值。
- **阿里云 BSS 实时账单 + 月费预估**：直接对接阿里云 `DescribeInstanceBill` 与 `QueryAccountBalance`，面板实时展示本月已用费用、实测小时费率、全月费用外推预估以及夜间省电比例。
- **夜间自动节省停机（`StopCharging`）**：支持为每台实例设置每日运行窗口（支持跨天时段，如 `08:00–23:00`），窗口外自动执行节省停机（不收计算规格费），窗口内自动保活拉起。
- **独立认证与加密存储**：首次访问引导创建管理员账号，密码采用 `PBKDF2-SHA256` 加盐哈希，所有阿里云 `AccessKey Secret` 使用 `AES-GCM-256` 加密后存入 Cloudflare KV，前端与接口永不明文回显。
- **两步验证（TOTP + Passkey）**：面板可以启停云主机，所以登录支持追加第二因素——标准 TOTP（Google Authenticator / 1Password / Aegis 等，面板内嵌二维码，无第三方 CDN）与 Passkey（指纹 / 面部 / 硬件安全密钥，WebAuthn）。TOTP 绑定完成时一次性下发 10 枚恢复码。

### 🎯 定位与受众说明
- **适合人群**：适合使用阿里云 **CDT（200GB/20GB 免费流量包）+ 抢占式/按量 ECS**、希望**把每月机器费用死死压在 \$0.50 以内**、又不想专门开一台额外 VPS 来跑监控面板的折腾党与轻量用户。
- **架构取舍**：受限于 Cloudflare Workers 无状态运行时，本项目去除了原版依赖本地 SQLite 与常驻线程的复杂调度（如高频 5 秒轮询与 Cloudflare DDNS），保留了最核心、最刚需的**多账号面板、流量熔断、夜间节省停机、BSS 实时对账与 Webhook 告警**。**纯 Workers + KV 免费额度即可稳稳跑满全年，零额外服务器成本。**

---

### 🚀 快速部署

#### 1. 克隆并安装 Wrangler
```bash
git clone https://github.com/agczsz/cf-worker-aliyun-cdt-tracker.git
cd cf-worker-aliyun-cdt-tracker
npm install -g wrangler
wrangler login
```

#### 2. 创建 KV 命名空间并修改配置
```bash
wrangler kv namespace create STATE
```
将返回的 `id` 填入 `wrangler.jsonc` 中的 `kv_namespaces[0].id`（如不需要企业微信中继，可删掉 `services` 中的 `WEBHOOK_RELAY` 绑定）。

#### 3. 一键发布到 Cloudflare
```bash
wrangler deploy
```
发布完成后访问你的 `*.workers.dev` 域名（或绑定自己的自定义域名），首次打开页面会引导创建管理员账号，登录后即可在面板中添加阿里云账号与实例。

#### 4. （强烈建议）启用两步验证
登录后进入 **系统设置 → 账户安全**：

- **TOTP**：点「启用」→ 用验证器 App 扫描面板内嵌的二维码（无法扫码时可手动输入下方 Base32 密钥）→ 输入一次 6 位验证码 → **立即保存弹出的 10 枚一次性恢复码**。之后每次密码登录都需要动态码。
- **Passkey**：点「添加 Passkey」，用系统指纹 / 面部 / 安全密钥完成注册。绑定后可用「🔐 使用 Passkey 登录」免密码登录。

> ⚠️ **Passkey 绑定在域名上（RP ID = 当前访问域名）**。`xxx.workers.dev` 和你的自定义域名是两个域，各自独立；换域名后原 Passkey 会失效并提示重置。建议先把自定义域名定下来再绑定 Passkey（或直接用 TOTP）。
>
> ⚠️ **Passkey 必须用域名（或 `localhost`）访问**。WebAuthn 的 RP ID 只能取域名，用裸 IP（如 `https://1.2.3.4`）打开面板时浏览器会直接拒绝注册（提示 RP ID 不是可注册域名），此时请改用域名，或先只用 TOTP。
>
> 🔑 **恢复码只能用一次**，且只在生成时显示一次。手机丢失时：用「密码 + 恢复码」登录 → 在安全设置里用恢复码关闭 TOTP → 重新绑定新设备并生成新恢复码。
>
> 🆘 **完全失联的兜底**：如果密码、恢复码、Passkey 全部丢失，可在本地执行
> `wrangler kv key delete --namespace-id <你的KV_ID> sys:auth`
> 清掉管理员凭据后重新初始化（实例与 AK 配置存在 `sys:instances`，不会被一起清掉）。

---

### 🔑 阿里云 RAM 权限建议
为保障监控、节省停机与实时账单功能正常使用，建议给对应的 RAM 子账号授予以下权限：
- `AliyunECSFullAccess`：查询实例状态、自动开机、执行节省停机（`StopCharging`）
- `AliyunCDTReadOnlyAccess`：读取当月 CDT 公网流量明细
- `AliyunBSSReadOnlyAccess`：读取本月实时账单与账户余额（可选，不给则自动按配置单价估算）

> 🔒 **最小权限建议**：面板本身只需要「查询实例 / 开机 / 停机」，并不需要创建或删除实例。更安全的做法是自建自定义策略，把 Action 限制为 `ecs:DescribeInstances`、`ecs:StartInstance`、`ecs:StopInstance`，并把 Resource 限定为你那几台实例的 ARN，而不是直接给 `AliyunECSFullAccess`。

---

### 🔐 安全模型说明

| 项目 | 实现 |
| --- | --- |
| 密码存储 | PBKDF2-SHA256，100000 次迭代，16 字节随机盐 |
| 会话 | HMAC-SHA256 签名的无状态 cookie（`HttpOnly` / `SameSite=Lax` / `Secure`，7 天）；改密码时递增 `epoch` 使所有旧会话立即失效 |
| TOTP | RFC 6238，SHA-1 / 30 秒 / 6 位，验码接受 ±1 步时钟漂移；**同一验证码只能用一次**（记录 `lastStep`）；密钥以 AES-GCM 加密存 KV |
| 恢复码 | 10 枚 × 80 bit 随机，仅 SHA-256 哈希入库，用掉即删 |
| Passkey | WebAuthn：注册/断言均校验 `origin` + `rpIdHash` + `challenge`；签名由 WebCrypto 验签；只接受 `ES256`(P-256) / `RS256` 两种算法；`userVerification` 强制为 `required`（光碰一下安全密钥不够，要过指纹/ PIN）；`signCount` 回退视为凭据被克隆并拒登 |
| challenge | HMAC 签名（与 session 密钥做域分隔）、5 分钟有效、用过的 nonce 记入 KV 并拒一次 |
| 敏感操作 | 关闭两步验证 / 重置 Passkey / 删除 Passkey / 添加 Passkey / 重新生成恢复码 均需重新输入当前密码（防止被盗 session 挂自己的凭据做持久化） |
| API_TOKEN | 启用 TOTP 或 Passkey 后**自动失效**；确需机器学习/自动化访问时，显式设置 `API_TOKEN_BYPASS_MFA=true` 才恢复（意味着你接受静态 token 绕过第二因素） |

已知取舍：
- **不校验 attestation**（注册时请求 `attestation: "none"`）。这是自建单管理员面板的常见做法，代价是无法验证「这是不是我买的那款硬件密钥」；凭据公钥本身仍可靠验签。
- **没有登录失败限速**（Cloudflare Workers 无状态，计数器要么花 KV 写配额、要么不可靠）。请使用足够强的密码；面板暴露在公网时，强烈建议再加一层 **Cloudflare Access**（Zero Trust）把整个 Worker 挡在身份网关后面。
- **challenge 的“一次性”不是强一致的**：用过的 nonce 记在 KV，而 KV 跨数据中心是最终一致的（秒级），理论上同一断言在极短窗口内从不同接入点可重放。要彻底消除得引入 Durable Object；当前判定为可接受风险（攻击者需要先拿到一条真实断言）。
- TOTP 密钥与恢复码哈希存在同一条 KV 记录里，与 AK 加密主密钥同库（未设置 `MASTER_KEY` 时主密钥也在这个库）。若能读到你 Cloudflare 账号的 KV，请视为这些凭据都已泄露。

---

### 🧪 本地开发与测试

```bash
npx wrangler dev     # 本地起一个 Worker（KV 用本地模拟）
npm test             # 42 项测试：TOTP RFC 6238 向量 / QR 结构 / WebAuthn 端到端 / 认证接口 / 内嵌前端行为
npm run check:ui     # 检查内嵌前端的元素引用与模板完整性
```

测试不依赖任何 npm 包（只用 `node:test`），零安装即可跑。`test/ui-flow.test.mjs` 用最小 DOM stub 真实驱动内嵌的前端脚本，能抓到“按钮到底打到哪个接口”这类前端接线错误。
