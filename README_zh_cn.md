<div align="center">

# Task Tracer

**一个完全活在浏览器里的本地优先任务规划工具——没有账号、没有服务器、没有同步。你的任务永不离开你的设备。**

[![Release checks](https://github.com/muquew/Task-Tracer/actions/workflows/checks.yml/badge.svg)](https://github.com/muquew/Task-Tracer/actions/workflows/checks.yml)
[![版本](https://img.shields.io/badge/version-6.0.0-1f5c4d)](CHANGELOG.md)
[![许可](https://img.shields.io/badge/license-personal%20non--commercial-1f5c4d)](LICENSE)
[![PWA](https://img.shields.io/badge/PWA-installable%20%C2%B7%20offline-1f5c4d)](#离线与安装)
[![本地优先](https://img.shields.io/badge/data-IndexedDB%20on--device-1f5c4d)](#你的数据)

[打开应用](https://todo.muquew.com/) · [下载便携 ZIP](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip) · [更新日志](CHANGELOG.md) · [English](README.md)

<img src="docs/assets/hero.webp" alt="Task Tracer 今天视图，浅色与深色主题" width="100%">

</div>

## 为什么本地优先

大多数任务应用是把你自己的清单租回给你：一个账号、一份订阅、一台可能关停或改条款的服务器。Task Tracer 是一个静态网页应用。加载一次后完全离线可用，全部数据保存在你设备上的 IndexedDB 中，不携带你的数据发出任何网络请求——没有统计、没有账号、没有可供泄漏、出售或丢失的服务器副本。代价也直说：没有跨设备同步，备份是你自己导出的文件。换来的是，五年后打开的这个应用，依然读得懂你今天写下的数据。

6.0.0 是 5.x 的彻底重写（React 19 + Vite + TypeScript），全新设计——暖纸底、墨色文字、单一松绿 accent、玻璃材质——但数据库与备份格式与旧版完全相同。升级不丢数据，见[你的数据](#你的数据)。

## 快速开始

**直接使用：** 打开 [todo.muquew.com](https://todo.muquew.com/) 开始输入即可。从浏览器菜单安装为 PWA，可获得独立窗口、离线使用与系统分享菜单记录。

**自己运行**（Node.js 22+）：

```bash
git clone https://github.com/muquew/Task-Tracer.git
cd Task-Tracer
npm ci
npm run dev
```

**便携 ZIP：** 下载 [task-tracer-6.0.0.zip](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip)（[SHA-256](https://todo.muquew.com/downloads/task-tracer-6.0.0.zip.sha256)），解压后用 HTTP 服务该目录——直接以文件方式打开 `index.html` 不可用：

```bash
python3 -m http.server 8080 --bind 127.0.0.1   # 然后打开 http://127.0.0.1:8080/
```

注意：每个 origin（域名 + 端口）是独立的工作区、独立的数据；在它们之间搬运任务靠 JSON 备份导出／导入。

## 功能巡览

### 今天——计划一天，看清简报

「今天」是计划 + 执行 + 简报栏：按时段分组的今日计划、一键加入的候选任务（今天到期、已逾期、此前计划未完成）、「下一件」卡片，以及显示进度、逾期数、明天负载与近七天完成情况的简报。把任务移出今日计划不会删除它、也不改它的截止日期。

<img src="docs/assets/today-light.webp" alt="今天视图：计划、下一件卡片与简报栏" width="100%">

### 任务库——全部任务，列表或日历

搜索、筛选、批量操作、归档与保存视图（最多 12 个，固定在侧栏）。月历按截止日期展示同一批任务。

| 任务库列表 | 月历 |
| --- | --- |
| <img src="docs/assets/library.webp" alt="按项目分组的任务库"> | <img src="docs/assets/calendar.webp" alt="任务库月历"> |

每个项目一页，从侧栏进入——没有需要维护的独立总览页。

### 编辑器与命令面板

编辑器涵盖描述、子任务（拖拽或键盘排序）、项目、带已有标签建议的标签、带时区的截止日期时间、重复与提醒。命令面板（`Ctrl/Cmd+P` 或 `Cmd+K`）可跳转视图、项目、保存视图与常用动作。

| 任务编辑器 | 命令面板 |
| --- | --- |
| <img src="docs/assets/editor.webp" alt="任务编辑器"> | <img src="docs/assets/palette.webp" alt="命令面板"> |

### 专注与设置

专注是一个安静的单任务界面——完成、推迟或离开，没有计时器。设置（`Ctrl+M`）分外观、数据、体验、清理、帮助五页；备份、导入、恢复点与存储状态都在「数据」页。

| 专注 | 设置 → 数据 |
| --- | --- |
| <img src="docs/assets/focus.webp" alt="专注视图"> | <img src="docs/assets/settings.webp" alt="设置数据页：备份与恢复"> |

### 深色主题与移动端

浅色／深色／跟随系统主题，中英双语界面（切换语言永不改写你的任务文字），移动端底部栏与编辑器抽屉、滑动操作（右滑完成、左滑稍后／删除），并尊重 `prefers-reduced-motion` 与 forced-colors。

| 深色主题 | 移动端 |
| --- | --- |
| <img src="docs/assets/today-dark.webp" alt="深色主题的今天视图"> | <img src="docs/assets/mobile-today.webp" alt="移动端今天视图" width="260"> |

## 快速记录

一行输入，日期、时间、`#标签`、`/项目` 会从标题中解析出来，中英文皆可：

```text
明天 20:00 阅读 #学习 /个人
tomorrow 20:00 Read chapter 4 #study /Personal
周三 交报告 /"个人 学习" #"深度 工作"
12/25 09:00 订机票
```

- 日期词（今天／明天／昨天、`today` / `tomorrow`）、星期词（周三＝含今天在内的最近一个该星期；本周三／下周三指本周／下周）、无年份日期（`12/25`、`12月25日` → 今天或之后最近一次）都在提交时刻计算。不存在的日期（2/30）保留在标题里作为普通文字；只写时间＝今天该时刻。
- `#标签` 与 `/项目` 按已有名称最长匹配，已在用的多词名称不用加引号；新建多词名称用引号包围：`/"个人 学习"`。
- 记录栏先展示解析结果标签；点**详情**（或 `Ctrl+I`）把解析字段带入完整编辑器，取消后原始输入原样保留。
- URL 记录（供启动器与快捷方式）：`?capture=1` 聚焦记录栏，`?add=文字` 预填，`?add=文字&save=1` 直接创建。安装为 PWA 后，系统分享菜单可预填标题／正文／链接。

在「今天」创建的任务自动加入今日计划；在任务库或项目页创建的不会。

## 搜索

普通词匹配标题、描述、子任务、标签与项目（多词为 AND）。限定词可自由组合：

```text
project:"个人 学习" tag:"深度 工作"
due:today        due:tomorrow     due:overdue     due:none     due:2026-12-25
status:active    status:completed status:archived status:no-deadline
status:urgent    status:warning
completed:week   completed:2026-12-11
```

`completed:week` 覆盖含今天在内的近七个本地日历日，包含已归档的完成记录。`p:` 是 `project:` 的短别名。保存视图把一组搜索 + 筛选固定在侧栏，并以独立 JSON 文件导出／导入，不进任务备份。

## 重复与提醒

- **重复：** 每天、每周（选定星期）、每月、每月最后一天，或自定义每 N 天（1–365），可暂停。完成重复任务时，从它上次保存的本地日期时间推进，并保持其时区。每月重复在短月份里保持锚点日：1月31日 → 2月28日 → 3月31日。
- **提醒：** 截止前（或后）偏移、可选重复提醒（上限 10 次，且不超过截止后 24 小时——任务还在，只是不再催）、可稍后（重置重复预算）。投递方式为应用内提示，加上经授权的系统通知、提示音与振动——均可在设置中逐项开关。
- **诚实的边界：** 应用完全关闭时提醒不保证送达。浏览器不给纯本地网页应用可靠的后台闹钟；时间关键的提醒请保持应用打开，或安装并近期使用过。

## 键盘

| 按键 | 动作 |
| --- | --- |
| `Ctrl/Cmd+P` 或 `Cmd+K` | 命令面板 |
| `Ctrl+K` | 聚焦任务库搜索（可见时） |
| `Ctrl+I` | 记录详情／新建任务编辑器 |
| `Ctrl+M` | 设置 |
| `Ctrl/Cmd+Z` | 撤销上一个动作 |
| `j` / `k` 或 `↑` / `↓` | 在任务行间移动 |
| 行上 `Enter` / `Space` | 编辑／完成 |
| `Esc` | 关闭弹窗、面板或设置 |

每个动作——完成、编辑、稍后、删除、导入、恢复——都可从提示条或 `Ctrl/Cmd+Z` 撤销。

## 你的数据

- **存储：** 全部数据保存在当前浏览器配置与 origin 的 IndexedDB（`TaskTrackerDB`，schema v2）中，不发送到任何地方。换浏览器、换配置、换域名或端口，就是另一个独立的空工作区。
- **备份（设置 → 数据）：** 任务备份 JSON（格式 2.4，带 FNV-1a 完整性校验和）、保存视图 JSON、CSV 报表。任务 JSON 不包含保存视图、外观偏好与恢复历史；CSV 不能恢复任务。新鲜度指示会提示你最近的改动是否已被导出的备份覆盖（7 天规则）。
- **导入：** 先预览（数量、来源版本、重复 ID、校验和状态），再合并（逐冲突保留／跳过／替换）或整体替换——替换前会先下载当前数据快照。导入本身可撤销。
- **恢复点：** 最多 10 个本地任务集检查点，写入前生成（至多每 5 分钟一次，破坏性操作前强制生成）。恢复某个恢复点本身也可逆。它们与任务同存于浏览器存储，不能替代导出的备份文件。
- **从 5.x 升级：** 6.0.0 与 5.3.0 读写同一数据库、同一备份格式（2.4）。在同一 origin 打开新版，任务、保存视图、语言与主题都已就位——无需迁移，6.0.0 的备份也能导回 5.3.0。
- **诚实的边界：** 清除站点数据、结束无痕会话或浏览器清理存储，会把任务、恢复点与偏好一并删除。清除浏览器数据、换设备或降级之前，先导出备份。格式细节：[docs/data-format.md](docs/data-format.md)。

## 离线与安装

在线访问一次后，应用外壳由 service worker 缓存，之后完全离线可用。在浏览器／系统支持时可安装为 PWA（独立窗口、分享目标、快速记录快捷方式）。更新在应用内提示，永不在未保存的编辑草稿或待提交记录文字之上强制刷新。

## 架构

静态 PWA，没有后端。运行时依赖只有 React、Zustand、Motion 与 Radix 原语；字体自托管，应用不发出任何第三方请求。

```mermaid
flowchart LR
    subgraph UI["视图与组件"]
        Today[今天] --- Library[任务库 / 日历] --- Project[项目页]
        Palette[命令面板] --- Editor[编辑器] --- Settings[设置]
    end
    UI --> Store["Zustand stores<br/>tasks · ui · theme · toast"]
    Store --> Domain["domain/<br/>记录与搜索语法 · 日期 · 重复 · 提醒"]
    Store --> Data["data/<br/>IndexedDB repository · 备份 2.4 · 保存视图"]
    Data --> IDB[("IndexedDB<br/>TaskTrackerDB v2")]
    SW["Service worker<br/>预缓存 · 离线外壳 · 更新提示"] -.-> UI
```

`domain/` 是无 DOM、无存储的纯逻辑；`data/` 是与 5.3.0 共享的兼容面；视图只渲染 store 快照，永不直接触碰 IndexedDB。完整地图与契约：[docs/architecture.md](docs/architecture.md)。

## 开发

需要 Node.js 22+。搭建、规则与数据兼容红线见 [docs/development.md](docs/development.md) 与 [CONTRIBUTING.md](CONTRIBUTING.md)。

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | Vite 开发服务器（HMR） |
| `npm run build` | 类型检查 + 生产构建到 `dist/`（含 service worker） |
| `npm run preview` | 本地预览生产构建 |
| `npm test` | Vitest 单元测试 |
| `npm run test:e2e` | Playwright 行为套件（Chromium；先 `npx playwright install chromium`） |
| `npm run test:a11y` | axe-core 无障碍审计，serious/critical 为门 |
| `npm run test:roundtrip` | 5.3.0 夹具导入 → store → 导出，零字段差异 |
| `npm run check` | 类型检查 + lint + 单元测试 + round-trip 证明 |
| `npm run build:release` | 生产构建 + 带 SHA-256 的便携 ZIP |

生产站点（[todo.muquew.com](https://todo.muquew.com/)）托管于 Vercel；合并到 `main` 即自动部署，合并等于发布。自托管：把生产构建放在独立的 HTTPS origin 上，并保留 `vercel.json`（或等效的安全响应头）；service worker、manifest、图标与字体必须放在一起。

## 常见问题

**手机和电脑之间有同步吗？**
没有——这正是它的立场，也是它的代价。没有账号、没有服务器，自然无从同步。换设备时在一台导出 JSON 备份、另一台导入即可；之后每台设备是各自独立的工作区。

**应用关掉时提醒还会响吗？**
不保证。纯本地网页应用在浏览器里没有可靠的后台闹钟。应用打开时提醒会投递（提示条，加上经授权的系统通知、提示音、振动）；已安装且近期使用过的 PWA 也可能投递，但关键事项不要依赖它。

**我的数据安全吗？**
它永不离开你的设备，应用在本地也层层设防：带乐观并发检查的事务写入、最多 10 个恢复检查点、带校验和验证的导入预览、破坏性动作可撤销。它扛不住的是你（或浏览器）清除站点数据——恢复点存在同一处存储里。请定期导出 JSON 备份；当最近改动未被备份覆盖时，应用会给出新鲜度提示。

**支持哪些浏览器？**
任何支持 IndexedDB 与 service worker 的现代常青浏览器。自动化行为与无障碍套件在 Chromium 中运行；PWA 安装取决于浏览器／系统（iOS 上用「分享 → 添加到主屏幕」）。

**我用的是 5.x，升级会丢东西吗？**
不会。6.0.0 在同一 origin 使用与 5.3.0 相同的数据库与备份格式——任务、保存视图、语言与主题无迁移直接延续，备份双向可导。被移除的界面（项目总览、独立回顾、时间线）只是界面变化；「回顾」的内容就是「今天」的简报栏。

**可以商用或给团队自托管吗？**
个人非商业使用免费，包括为自己自托管。商业使用——销售、打包进商业产品、或作为付费服务的一部分运行——需事先取得 muquew 的书面许可。见 [LICENSE](LICENSE)。

## 反馈与许可

- [报告问题或提出建议](https://github.com/muquew/Task-Tracer/issues/new/choose)：请附应用版本、浏览器／系统与复现步骤，并使用示例任务。设置 → 帮助可导出诊断报告（仅版本与存储状态，不含任务内容）——分享前请先检查，永不要发布个人备份。
- 安全问题：见 [SECURITY.md](SECURITY.md)。
- [LICENSE](LICENSE)：个人非商业使用。商业使用需事先取得 **muquew** 的书面许可。分发许可副本时请保留 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
