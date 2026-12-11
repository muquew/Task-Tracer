# 架构与职责

Task Tracer 6.0.0 是浏览器本地优先的静态 PWA：React 19 + Vite + TypeScript 构建，产物为纯静态文件，没有后端服务。数据在 IndexedDB，与 5.3.0 完全兼容（同一数据库、同一备份格式），重写只换界面与代码结构，不换数据。

## 技术栈

| 层 | 选型 | 说明 |
| --- | --- | --- |
| UI | React 19 + TypeScript | 函数组件 + hooks；视图懒加载（Settings / Library / Editor 独立 chunk） |
| 构建 | Vite 7 | `npm run build` = `tsc -b && vite build`，产物 `dist/` |
| 状态 | Zustand 5 | 四个 store：tasks / ui / theme / toast，见下 |
| 动效 | Motion 12 | `MotionConfig reducedMotion="user"` 全局尊重系统偏好 |
| 无障碍原语 | Radix（Dialog / DropdownMenu / Popover） | 焦点管理、Esc、aria 由原语保证，不手写 |
| 样式 | CSS Modules + design tokens | 无 CSS 框架；token 集中在 `src/styles/tokens.css` |
| 存储 | IndexedDB（原生 API 封装） | `TaskTrackerDB` v2，见「数据层契约」 |
| 测试 | Vitest（单元） | `src/**/*.test.ts`，node 环境，fake-indexeddb |
| 托管 | Vercel 静态站点 | 合并 `main` 自动部署；安全响应头在 `vercel.json` |

运行时依赖只有 react / react-dom / zustand / motion / 三个 Radix 包。字体 Geist 自托管在 `public/fonts/`，无任何第三方网络请求。

## 模块地图

```text
src/
  main.tsx            入口：挂载 App、MotionConfig
  App.tsx             外壳：路由切换、全局快捷键、SW 消息监听、存储不可用横幅
  domain/             纯逻辑，无 DOM / 无存储 / 无全局状态
    task-input.ts     快速记录语法、搜索语法、名称/标签规范化
    task-dates.ts     本地日期、时区、DST 墙钟语义
    dates.ts          日期工具
    recurrence.ts     重复规则推进
    reminders.ts      提醒调度引擎（偏移/重复/稍后/错过窗口）
    library.ts        任务库筛选、排序、简报统计模型
    settings.ts       备份新鲜度、诊断报告模型
  data/               持久化层，兼容面（见下）
    types.ts          Task / SavedView 等存储类型 —— 兼容契约本身
    repository.ts     IndexedDB 连接、事务、revision 并发、恢复点
    backup.ts         备份 2.4 编解码、导入预览/合并准备
    normalize.ts      存储数据规范化、项目重命名引用
    saved-views.ts    保存视图规范化与容量规则
    checksum.ts       备份完整性校验和（FNV-1a）
  store/              Zustand stores（应用层状态与动作编排）
    tasks.ts          任务快照、全部写动作、导入/恢复/提醒投递、跨标签刷新
    ui.ts             路由（today/library/project/settings）、编辑器、命令面板开关
    theme.ts          light/dark/system，localStorage `theme`（与 v5 同键）
    toast.ts          单一 live region 的提示队列
  views/              整页视图
    TodayView.tsx     今日计划 + 候选 + 简报栏（旧 Review 并入此处）
    LibraryView.tsx   任务库：列表/日历、搜索、筛选、批量、保存视图
    CalendarView.tsx  月历形态
    ProjectView.tsx   单个项目页（经侧栏进入；无旧 Projects 总览页）
    SettingsView.tsx  设置：外观/数据/体验/清理/帮助五页签
  components/         跨视图组件
    Sidebar / Rail / CaptureBar / Palette（命令面板）/ Editor /
    TaskRow / ChooseTasks（计划模式）/ FocusView / Toast / Menu / Sheet / icons
  i18n/               ui.ts 中英字符串表（单一来源）与语言解析
  styles/             tokens.css（设计 token）+ global.css
  dev/                开发夹具（rich-fixture.json 等，不进生产包逻辑）
public/               manifest.json、图标、字体、历史下载包、robots/sitemap
docs/                 本文档与截图资产（docs/assets/）
```

依赖方向：`views/components → store → data/domain`。`domain/` 是纯函数：当前时间、已知项目/标签名、时区都由调用者显式传入，模块加载时不访问页面或存储，因此可直接单元测试。`data/` 不认识 React；`store/tasks.ts` 是唯一同时握有 repository 与 UI 状态的编排层。视图只读 store 的快照与动作，不直接碰 IndexedDB。

信息架构（6.0.0）：Today（计划＋执行＋简报栏）/ Library（列表＋日历）/ 项目页（侧栏）/ 命令面板 ⌘K / 设置页。旧 Projects 总览、Review 独立页、Timeline 已移除；Review 的内容（近七天完成、按日下钻）就是 Today 简报栏。

## 数据层契约（红线）

以下三项是与 5.3.0 的兼容面，改动即破坏用户数据，任何修改必须有显式迁移方案并经 Jason 批准：

1. **IndexedDB**：库名 `TaskTrackerDB`，版本 2；object store `tasks`（keyPath `id`，`dueDate` 索引）与 `config`（keyPath `key`）。打开时只做 create-if-missing，不升版本、不迁移。`config` 键：`taskRevision`、`recoveryHistory`、`savedViews`、`language`、`notifications_enabled`、`lastBackupAt`、`lastTaskBackup`。
2. **Task 记录形状**：`src/data/types.ts` 的字段集（29 个任务字段，含 `focusDate` 今日计划、`dueLocalDate/Time/TimeZone` 本地截止语义、重复与提醒字段、归档与完成时间）。未知字段须原样 round-trip，不得丢弃。
3. **备份格式 2.4**：JSON 信封 + FNV-1a 校验和；6.0.0 导出可被 5.3.0 导入，反之亦然。保存视图是独立 JSON 文件，不进任务备份。CSV 只是报表，不可恢复。

### 并发与事务

- 每次任务写入在一个覆盖 `tasks` + `config` 两 store 的 readwrite 事务内完成，由 `taskRevision` 乐观并发计数把关：调用者（store 层）持有自己观察到的 revision 并以 `expectedRevision` 传入；不匹配则抛 `TaskConflictError` 且零写入。提交成功 revision 恰好 +1。
- 原子性：任务变更与其相关 config（恢复点、备份元数据、保存视图）必须在同一事务。读取快照时 tasks 与 revision 在同一 readonly 事务内取，保证配对。
- 跨标签页：靠 focus / visibility / 30 秒轮询检测 revision 或保存视图变化后重载；不做 storage 事件即时同步，打开中的编辑器不实时更新（已知取舍）。

### 恢复点（checkpoints）

写入前可对旧任务集打检查点存入 `recoveryHistory`：历史为空、距上次 ≥5 分钟（`RECOVERY_INTERVAL_MS = 300000`）、或调用者强制（导入替换、恢复、清空等破坏性操作前）时生成；最多保留 10 个（`RECOVERY_LIMIT`）。恢复某个恢复点前先强制生成当前检查点，因此恢复本身可逆。恢复点与任务同库存储，清除站点数据时一并消失——它不是外部备份。

### 导入语义

导入先预览（数量、来源版本、重复 ID、文件内重名、校验和状态），零写入；替换模式先下载当前快照再执行，合并模式逐冲突 keep/skip/replace；校验和不通过须显式确认风险；预览后 revision 若已变化（stale approval），必须重新预览确认。导入整体可撤销。

## 设计系统

视觉基准 v3（已批准 mockup）：Apple 方向，暖纸底 + 墨色文字 + 单一松绿 accent（`--accent: #1f5c4d`，深色 `#6fcea6`），玻璃材质（`--glass` / `--glass2` + 高光边 `--edge` / `--spec`），细颗粒噪点（`--grain-opacity`），发丝线分隔（`--hair`）。全部 token 在 `src/styles/tokens.css`，深色主题以 `:root[data-theme='dark']` 覆盖同一组变量；组件 CSS Modules 只引用 token，不写死颜色。项目色板 `--proj-0..7` 按项目名确定性分配。旧版 accent 皮肤（iris/ocean/berry）不再实现：存储中的旧值只读保留、镜像到 `data-accent`，用户显式选择松绿前不覆盖。

字体栈：系统字体优先（SF Pro / PingFang SC 等），Geist 自托管兜底。圆角、阴影、kbd 样式均为 token。动效以 spring 为主，`prefers-reduced-motion` 时全局关闭；forced-colors 下有专门的焦点与复选框规则。

文案纪律（见 AGENTS.md）：界面只呈现帮助完成当前任务的信息，不写业务规则式说明文字；规则通过控件限制、字段校验、提交前确认与失败反馈体现。

## PWA 与离线

`public/manifest.json` 声明 standalone 安装、图标、截图、快速记录快捷方式（`?capture=1`）与 share target（GET `title/text/url`）。应用侧已预留 service worker 接口：通知点击经 `task-tracer:notification-click` postMessage 回到页面聚焦并打开编辑器；提醒投递优先走 SW registration 的 `showNotification`，无 SW 时退回 `Notification` 构造器。

Service Worker 源模板 `public/sw.js`，构建时 `scripts/build-sw.mjs` 扫描 `dist/` 生成 precache 清单与版本哈希写入 `dist/sw.js`：原子预缓存、导航回退外壳、哈希资源跨旧缓存精确命中（旧标签页离线不混字节）、`CLIENT_VERSION` 握手、用户确认后才 `SKIP_WAITING`，有未保存草稿/捕获文本时拒绝刷新；`notificationclick` 聚焦已有窗口并投递 `task-tracer:notification-click`。注册与更新/安装提示在 `src/pwa/`。CSP 在 `vercel.json`：`script-src 'self'` 无内联哈希（预绘制主题脚本外置为 `public/theme-init.js`）。

提醒的诚实边界：纯本地应用没有可靠的后台闹钟。提醒引擎（`domain/reminders.ts`）在应用运行时调度，投递前经 repository 条件写去重；应用完全关闭期间到期的提醒不保证送达，普通首次提醒有 30 分钟错过窗口，snooze 到期必发。

## 构建与部署

```bash
npm ci
npm run dev        # Vite 开发服务器（HMR）
npm run build      # tsc -b && vite build → dist/
npm run preview    # 本地预览生产构建
```

生产站点 https://todo.muquew.com/ 由 Vercel 托管：**合并到 `main` 即自动部署**，合并等于发布，未经 Jason 批准不得推送/合并 `main`。`vercel.json` 携带安全响应头（CSP、Referrer-Policy、X-Content-Type-Options、X-Frame-Options、Permissions-Policy），部署时必须保留。`vercel.json`：buildCommand `npm run build && node scripts/build-sw.mjs`，outputDirectory `dist`。

便携包：生产构建打成 ZIP + SHA-256 供下载，解压后用任意静态 HTTP 服务即可运行；不同 origin 是独立工作区，靠 JSON 备份迁移。历史版本 ZIP 存放在 `public/downloads/`（4.15.1–5.3.0），不覆盖已发布字节与校验和。打包命令 `npm run build:release`（构建 + `scripts/build-zip.mjs` 确定性 ZIP），产物 `public/downloads/task-tracer-6.0.0.zip` + `.sha256`，包内含独立 `vercel.json` 与 `integrity.json`。

## 测试策略

- **单元测试（Vitest）**：`src/**/*.test.ts`，覆盖 domain 纯逻辑（记录/搜索语法、日期与 DST、重复、提醒、库筛选、设置/新鲜度）与 data 层（备份编解码 round-trip、normalize、repository 事务/revision/恢复点，fake-indexeddb）。`npm test` 全量跑，`npm run typecheck` 与 `npm run lint` 为静态门。
- **数据兼容夹具**：5.3.0 备份夹具（`src/data/fixtures/`，来源见该目录 README）导入后零差异 round-trip 是 Phase 0 定下的契约；`npm run test:roundtrip` 已纳入 `npm run check` 与 CI，改 data 层必须保持其绿。
- **行为/e2e 测试**：`npm run test:e2e`（Playwright Chromium，`e2e/`，语义定位）覆盖捕获语法、完成/重复/撤销、今日计划、任务库搜索/批量、编辑器草稿恢复、5.3.0 夹具导入导出往返、保存视图、主题/语言、离线持久化。
- **无障碍**：焦点可见、skip link、roving tabindex（设置页签）、单一 toast live region、aria 由 Radix 原语保证；改界面须中英双语 + 键盘 + 窄屏实际走查，自动化通过不代替走查。axe-core 审计已脚本化：`npm run test:a11y`（`e2e/a11y.spec.ts`，CI e2e job 内一步）扫 Today/Library/Settings/Editor/Palette × zh 明暗 + en 明暗抽样 + 移动端 Today 明暗，serious/critical 为门。
- 导入/恢复/浏览器测试一律用一次性 profile 与合成数据，禁止拿真实备份做测试夹具提交进仓库。
