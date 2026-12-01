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

---

### 🔑 阿里云 RAM 权限建议
为保障监控、节省停机与实时账单功能正常使用，建议给对应的 RAM 子账号授予以下权限：
- `AliyunECSFullAccess`：查询实例状态、自动开机、执行节省停机（`StopCharging`）
- `AliyunCDTReadOnlyAccess`：读取当月 CDT 公网流量明细
- `AliyunBSSReadOnlyAccess`：读取本月实时账单与账户余额（可选，不给则自动按配置单价估算）
