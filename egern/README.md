# Aliyun CDT Tracker · Egern 小组件

用 Egern 的原生 Widget DSL 查看 Cloudflare Worker 中的阿里云 CDT 用量、ECS 状态与月费估算。采用墨绿、石墨和暖金配色，自动适配 iOS 浅色与深色外观。

## 安装

组件使用 Worker 的独立只读接口 `GET /api/widget`。不要把通用管理凭据 `API_TOKEN` 放进 Egern。

1. 在 Worker 部署包含 `/api/widget` 的版本。
2. 生成一枚专用随机 token，并在 Worker 项目目录执行：

   ```sh
   npx wrangler secret put WIDGET_API_TOKEN
   ```

   按 Wrangler 提示粘贴 token。该 token 只允许读取组件所需摘要，不会访问管理接口；启用 TOTP 或 Passkey 时也不需要关闭 MFA 或设置 `API_TOKEN_BYPASS_MFA`。
3. 在 Egern 的 **工具 → 模块 → +** 中添加 fork 上的模块地址：

   ```text
   https://raw.githubusercontent.com/Seameee/cf-worker-aliyun-cdt-tracker/feature/egern-cdt-widget/egern/cdt-tracker.yaml
   ```

   模块与脚本都从你的 fork 分支加载，更新这条专用分支即可发布组件改动。
4. 在模块设置中填写：

   | 变量 | 填写内容 |
   | --- | --- |
   | `CDT_TRACKER_BASE_URL` | Worker 的 HTTPS 域名，例如 `https://your-tracker.workers.dev`；不要带路径 |
   | `CDT_TRACKER_READ_TOKEN` | 与 Worker Secret `WIDGET_API_TOKEN` 相同的值 |
   | `CDT_TRACKER_INSTANCE_ID` | 可选；ECS 实例 ID、实例名称或面板内部 ID。留空时优先显示运行中（或启动中）的实例，没有运行中的才回退到第一个启用实例 |

5. 打开 Egern **分析 → 小组件画廊**，添加 `Aliyun CDT Tracker`；桌面小组件可选小号、中号、大号，锁屏可选圆形、矩形或内联。

组件脚本位于 [`cdt-tracker.js`](./cdt-tracker.js)，模块模板位于 [`cdt-tracker.yaml`](./cdt-tracker.yaml)。模块与脚本都从你的 fork 分支加载，更新这条专用分支即可发布组件改动。

## 显示内容

- **小号**：所选实例关联的国内/海外 CDT 池流量、该实例配置的配额与阈值、ECS 状态和月费估算。
- **中号**：同一实例的用量、保护阈值、费用估算，以及总体运行数量。
- **大号 / iPad 超大号**：按 AccessKey 与国内/海外流量池合并 CDT 用量，再列出各 ECS 状态与费用。最多分别展示 4 / 8 个流量池和 ECS；也可填写实例变量只看一台。
- **锁屏**：只显示百分比、状态、流量及月费，不显示实例 ID。

组件每次运行只执行一次 `GET /api/widget`，不调用 `/api/sync`、实例启停或其他写接口。`refreshAfter` 请求系统约 30 分钟后刷新数据，实际更新时间由 iOS 调度；模块的 `update_interval: 86400` 用于检查脚本文件更新，两者互不影响。
## 开发与自检

布局有两处实测坑，改动时注意：

- **根节点和每一行都显式写 `height`**。Egern 不总是把内层 `stack` 的固有高度回传给父容器，靠自动测量的行会互相压叠。
- **不要在行内使用 `date` 节点把时间靠右**。桌面小组件扩展不会为它预留宽度，旁边的 `spacer` 也不再撑开，时间会紧贴在左侧文本后面；脚本改成自己算出「3 分钟前」这类文本，桌面与 App 内显示一致。

改完运行离线自检（不需要真机）：

```sh
node egern/render-check.mjs
```

它会用假 `ctx` 跑全部尺寸，检查显式高度、总高是否超出可用高度、中号两卡与大号三卡是否等大、异常数据是否仍能渲染，以及是否误用了 `date` 节点。

> 桌面小组件与 App 内预览各自缓存脚本。`update_interval` 为 24 小时，改版后想立刻看到效果，删掉模块再按同一地址重新添加最稳。


## 数据口径与安全

- 大号视图按完全相同的 AccessKey + 国内/海外流量池合并用量，避免同一凭据下多台 ECS 重复显示池累计值。若同一阿里云账号使用了不同 AccessKey，Worker 当前没有账号 UID 映射，无法判断这些凭据是否属于同一账号；组件会分别列出，不把它们强行合并。
- Worker 当前把流量字段命名为 `trafficGB`，并按 `1024³` 将字节换算后展示；组件沿用 Worker 返回的数值与 GB 标签，不自行重算。
- 月费预估来自 Worker 的 `estimatedMonthlyUsd`，可能基于 BSS 账单推算，也可能使用实例配置单价；它是预测值。已产生账单金额与月费预测在 Worker API 中分开提供。
- `/api/widget` 只返回组件需要的实例状态、CDT 用量、阈值、费用摘要和总体预算；不返回 AccessKey、加密后的 Secret、Webhook URL、管理设置或巡检事件。
- `WIDGET_API_TOKEN` 与管理员 `API_TOKEN` 是两枚独立凭据。把只读 token 填在 Egern 本地配置中后，也要避免把含 Env 的 Profile 分享给他人。

[MIT License](../LICENSE)
