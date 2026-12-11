# 架构与职责

Task Tracer 6.0.0 是浏览器本地优先的静态 PWA：React 19 + Vite + TypeScript 构建，产物为纯静态文件，没有后端服务。数据在 IndexedDB，与 5.3.0 完全兼容（同一数据库、同一备份格式），重写只换界面与代码结构，不换数据。

```mermaid
flowchart LR
    subgraph UI["Views & components"]
        Today[Today] --- Library[Library / Calendar] --- Project[Project pages]
        Palette[Command palette] --- Editor[Editor] --- Settings[Settings]
    end
    UI --> Store["Zustand stores<br/>tasks · ui · theme · toast"]
    Store --> Domain["domain/<br/>capture & search grammar · dates · recurrence · reminders"]
    Store --> Data["data/<br/>IndexedDB repository · backup 2.4 · saved views"]
    Data --> IDB[("IndexedDB<br/>TaskTrackerDB v2")]
    SW["Service worker<br/>precache · offline shell · update prompt"] -.-> UI
```

## 技术栈

| 层 | 选型 | 说明 |
| --- | --- | --- |
| UI | React 19 + TypeScript | 函数组件 + hooks；视图懒加载（Settings / Library / Editor 独立 chunk） |
| 构建 | Vite 7 | `npm run build` = `tsc -b && vite build`，产物 `dist/` |
| 状态 | Zustand 5 | 四个 store：tasks / ui / theme / toast，见下 |
| 动效 | Motion 12 | `MotionConfig reducedMotion="user"` 全局尊重系统偏好 |
| 无障碍原语 | Radix（Dialog / DropdownMenu） | 焦点管理、Esc、aria 由原语保证，不手写 |
| 样式 | CSS Modules + design tokens | 无 CSS 框架；token 集中在 `src/styles/tokens.css` |
| 存储 | IndexedDB（原生 API 封装） | `TaskTrackerDB` v2，见「数据层契约」 |
| 测试 | Vitest（单元） | `src/**/*.test.ts`，node 环境，fake-indexeddb |
| 托管 | Vercel 静态站点 | 合并 `main` 自动部署；安全响应头在 `vercel.json` |

运行时依赖只有 react / react-dom / zustand / motion / Radix 原语包。字体 Geist 自托管在 `public/fonts/`，无任何第三方网络请求。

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
docs/                 本文档、data-format.md、development.md 与截图资产（docs/assets/）
```

依赖方向：`views/components → store → data/domain`。`domain/` 是纯函数：当前时间、已知项目/标签名、时区都由调用者显式传入，模块加载时不访问页面或存储，因此可直接单元测试。`data/` 不认识 React；`store/tasks.ts` 是唯一同时握有 repository 与 UI 状态的编排层。视图只读 store 的快照与动作，不直接碰 IndexedDB。

信息架构（6.0.0）：Today（计划＋执行＋简报栏）/ Library（列表＋日历）/ 项目页（侧栏）/ 命令面板 ⌘K / 设置页。旧 Projects 总览、Review 独立页、Timeline 已移除；Review 的内容（近七天完成、按日下钻）就是 Today 简报栏。

## 数据层契约（红线）

与 5.3.0 的兼容面有三项：IndexedDB（`TaskTrackerDB` v2，`tasks`/`config` 两 store）、Task 记录字段集（未知字段原样 round-trip）、备份格式 2.4（JSON 信封 + FNV-1a 校验和；保存视图独立文件，CSV 仅报表）。写入契约（双 store 单事务、`expectedRevision` 把关、revision 恰好 +1、冲突零写入）、恢复点规则（≤10 个、间隔 ≥5 分钟、破坏性操作前强制）与导入语义（预览零写入、合并逐冲突、替换先快照、整体可撤销）同属红线。完整契约见 [data-format.md](data-format.md)；任何改动必须有显式迁移方案并经 Jason 批准。

## 设计系统

视觉基准 v3（已批准 mockup）：Apple 方向，暖纸底 + 墨色文字 + 单一松绿 accent（`--accent: #1f5c4d`，深色 `#6fcea6`），玻璃材质（`--glass` / `--glass2` + 高光边 `--edge` / `--spec`），细颗粒噪点（`--grain-opacity`），发丝线分隔（`--hair`）。全部 token 在 `src/styles/tokens.css`，深色主题以 `:root[data-theme='dark']` 覆盖同一组变量；组件 CSS Modules 只引用 token，不写死颜色。项目色板 `--proj-0..7` 按项目名确定性分配。旧版 accent 皮肤（iris/ocean/berry）不再实现：存储中的旧值只读保留、镜像到 `data-accent`，用户显式选择松绿前不覆盖。

字体栈：系统字体优先（SF Pro / PingFang SC 等），Geist 自托管兜底。圆角、阴影、kbd 样式均为 token。动效以 spring 为主，`prefers-reduced-motion` 时全局关闭；forced-colors 下有专门的焦点与复选框规则。

文案纪律（见 AGENTS.md）：界面只呈现帮助完成当前任务的信息，不写业务规则式说明文字；规则通过控件限制、字段校验、提交前确认与失败反馈体现。

## PWA 与离线

`public/manifest.json` 声明 standalone 安装、图标、截图、快速记录快捷方式（`?capture=1`）与 share target（GET `title/text/url`）。应用侧已预留 service worker 接口：通知点击经 `task-tracer:notification-click` postMessage 回到页面聚焦并打开编辑器；提醒投递优先走 SW registration 的 `showNotification`，无 SW 时退回 `Notification` 构造器。

Service Worker 源模板 `public/sw.js`，构建时 `scripts/build-sw.mjs` 扫描 `dist/` 生成 precache 清单与版本哈希写入 `dist/sw.js`：原子预缓存、导航回退外壳、哈希资源跨旧缓存精确命中（旧标签页离线不混字节）、`CLIENT_VERSION` 握手、用户确认后才 `SKIP_WAITING`，有未保存草稿/捕获文本时拒绝刷新；`notificationclick` 聚焦已有窗口并投递 `task-tracer:notification-click`。注册与更新/安装提示在 `src/pwa/`。CSP 在 `vercel.json`：`script-src 'self'` 无内联哈希（预绘制主题脚本外置为 `public/theme-init.js`）。

提醒的诚实边界：纯本地应用没有可靠的后台闹钟。提醒引擎（`domain/reminders.ts`）在应用运行时调度，投递前经 repository 条件写去重；应用完全关闭期间到期的提醒不保证送达，普通首次提醒有 30 分钟错过窗口，snooze 到期必发。

## 构建与部署

生产站点 https://todo.muquew.com/ 由 Vercel 托管，合并到 `main` 即自动部署（合并等于发布）；`vercel.json` 的安全响应头必须保留。命令、测试策略、截图资产与发布流程见 [development.md](development.md)。
