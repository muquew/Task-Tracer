# 开发指南

Task Tracer 6.0.0：React 19 + Vite + TypeScript 本地优先 PWA，无后端。需要 Node.js 22+（CI 使用 Node 22）。

```bash
npm ci
npm run dev        # Vite 开发服务器（HMR）
```

开发模式下，空的 Today 页会出现「导入示例数据（开发）」按钮，一键载入 `src/dev/` 的合成夹具（不进生产包逻辑）。导入／恢复类测试一律用一次性浏览器 profile 与合成数据，真实个人备份不得提交进仓库。

## 命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | Vite 开发服务器（HMR） |
| `npm run build` | `tsc -b && vite build` + `scripts/build-sw.mjs` 生成 service worker → `dist/` |
| `npm run preview` | 本地预览生产构建 |
| `npm test` | Vitest 单元测试（`src/**/*.test.ts`，node 环境，fake-indexeddb） |
| `npm run test:watch` | Vitest watch 模式 |
| `npm run typecheck` | `tsc -b --noEmit` + e2e 配置类型检查 |
| `npm run lint` | ESLint 全仓 |
| `npm run test:e2e` | Playwright 行为套件（Chromium；先 `npx playwright install chromium`） |
| `npm run test:a11y` | axe-core 无障碍审计，serious/critical 为门（同需 Chromium） |
| `npm run test:roundtrip` | 5.3.0 夹具导入 → store → 导出，零字段差异 |
| `npm run check` | typecheck + lint + 单元测试 + round-trip 证明 |
| `npm run build:zip` | 把已有 `dist/` 打成确定性 ZIP + SHA-256 |
| `npm run build:release` | `npm run build` + 便携 ZIP（产物 `public/downloads/task-tracer-<version>.zip`） |

交付前 `npm run check` 与 `npm run build` 全绿，并实际走查界面（中英双语、键盘、窄屏）——自动化通过不代替走查。CI（`.github/workflows/checks.yml`）在 push / PR 时跑 typecheck、lint、单元测试、round-trip、build，以及 Playwright e2e + axe 审计。

## 代码地图

模块职责与依赖方向见 [architecture.md](architecture.md)；数据兼容契约见 [data-format.md](data-format.md)；贡献规则与红线见 [../CONTRIBUTING.md](../CONTRIBUTING.md)。一句话版：

- `src/domain/` 纯逻辑（记录／搜索语法、日期、重复、提醒、任务库模型）：无 DOM、无存储、无全局状态，当前时间与已知名称显式传参，新规则在此加并配单元测试。
- `src/data/` 持久化层（IndexedDB repository、备份 2.4、normalize、saved views）：不认识 React，是兼容面。
- `src/store/` Zustand stores 与动作编排；只有 `store/tasks.ts` 同时握有 repository 与 UI 状态。
- `src/views/`、`src/components/` 只读 store 快照、调用 store 动作；不直接访问 IndexedDB。
- `src/i18n/ui.ts` 中英字符串表（单一来源，`en` 以 `zh` 为类型基准）；组件内不写死界面文案，新文案 zh + en 同批补齐（含 aria、placeholder、toast）。
- `src/styles/tokens.css` 全部设计 token；组件 CSS Modules 只引用 token，不写死颜色。
- `public/` manifest、图标、字体、历史下载包；已发布下载字节与校验和不得覆盖。

## 测试策略

- **单元（Vitest）**：domain 纯逻辑（语法、日期与 DST、重复、提醒、筛选、备份新鲜度）与 data 层（备份编解码 round-trip、normalize、repository 事务／revision／恢复点）。
- **数据兼容夹具**：`src/data/fixtures/` 的 5.3.0 备份导入后零差异 round-trip 是契约，`npm run test:roundtrip` 已纳入 `check` 与 CI；改 data 层必须保持其绿。
- **行为 e2e（Playwright）**：`e2e/` 语义定位（role/label/placeholder），覆盖捕获语法、完成／重复／撤销、今日计划、搜索／批量、编辑器草稿恢复、夹具导入导出往返、保存视图、主题／语言、离线持久化。
- **无障碍**：焦点可见、skip link、roving tabindex、单一 toast live region、Radix 原语保证焦点管理；axe 审计扫 Today/Library/Settings/Editor/Palette × 中英明暗抽样 + 移动端，serious/critical 为门。

## 截图资产

`docs/assets/` 是 README 的截图集（hero + Today/Library/Calendar/Editor/Palette/Focus/Settings/移动端，WebP）。界面可见变更后重新生成对应截图：用生产构建（`npm run build && npm run preview`）、英文界面、合成示例数据，桌面 1440×900、移动 390×844，导出 WebP（质量约 80，单图目标 <100 KB，hero <500 KB）。

## 构建与部署

生产站点 https://todo.muquew.com/ 由 Vercel 托管：**合并到 `main` 即自动部署，合并等于发布，未经 Jason 批准不得推送／合并 `main`。** `vercel.json` 携带安全响应头（CSP、Referrer-Policy、X-Content-Type-Options、X-Frame-Options、Permissions-Policy 等），部署时必须保留；其 buildCommand 为 `npm run build && node scripts/build-sw.mjs`，outputDirectory 为 `dist`。

自托管：把生产构建放在独立的 HTTPS origin 上；service worker、manifest、图标与字体必须放在一起，换域名或端口即新工作区（靠 JSON 备份迁移）。

## 发布流程

1. 本地分支／本地提交，每个完成的能力块一个提交（Conventional Commits）。
2. 版本号、`package.json` 与 [CHANGELOG.md](../CHANGELOG.md) 条目保持一致。
3. `npm run build:release` 生成便携 ZIP + SHA-256 到 `public/downloads/`；永不覆盖已发布下载的字节与校验和，不改写已发布 git 历史。
4. Jason 批准合并后：确认 Vercel 部署成功，打开生产站点验证新版本加载、本地数据完好、快速记录与备份导出可用。
