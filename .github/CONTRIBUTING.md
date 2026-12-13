# Contributing

Task Tracer 6.3.0。React 19 + Vite 8 + TypeScript 的本地优先 PWA，数据只存浏览器 IndexedDB，没有后端、没有账号。

先读两份文档：数据承诺与格式在 [docs/data-format.md](../docs/data-format.md)，版本记录在 [docs/changelog.md](../docs/changelog.md)。本文只讲怎么开发、怎么发版、哪些线不能碰。

## 快速开始

需要 Node.js ^22.12.0、^24.0.0 或 >=26.0.0（Vitest 5 的要求最严，CI 用 22）。

```bash
npm ci
npm run dev
```

首次跑 E2E 前装浏览器：`npx playwright install chromium firefox webkit`。

交付前 `npm run check` 和 `npm run build` 必须全绿。改了界面，还要自己走查中英、键盘、窄屏——测试绿不等于界面对。

## 命令

| 命令 | 干什么 |
| --- | --- |
| `npm run dev` | 开发服务器 |
| `npm run build` | 类型检查 + 构建 + 生成 Service Worker 到 `dist/` |
| `npm run preview` | 本地看生产构建 |
| `npm run check` | 类型（src/e2e/scripts）、lint、单元测试、5.3.0 备份往返证明、脚本测试 |
| `npm run test:coverage` | 单元测试 + 覆盖率门禁（阈值在 `vite.config.ts`） |
| `npm run test:e2e` | Playwright 行为套件：Chromium / Firefox / WebKit / mobile |
| `npm run test:a11y` | axe 无障碍审计，serious/critical 拦截 |
| `npm run build:icons` | 从单一 SVG 源生成 favicon 与 PWA 图标 |
| `npm run build:social` | 生成 GitHub social preview（logo + 名称 + 一句话） |
| `npm run build:hero` | 生成 README hero；先 `npm run build` 并起 preview（`npx vite preview --port 4179`），或传 baseUrl |
| `node scripts/build-readme-screenshots.mjs` | 生成 README 章节图（全幅现界面）；同上先起 preview |
| `npm run frame:screenshots` | 给已有 README 截图补圆角/描边/留白（默认不含 hero） |
| `npm run build:screenshots` | 生成 PWA 安装截图 `public/screenshots/`（5 张；`task-list-en.jpg` 兼作 OG 图）；脚本自起 preview |
| `npm run build:release` | 生产构建 + 便携 ZIP 与 SHA-256 到 `release/` |
| `npm run version:sync` | 以 `package.json` 为准同步全部版本引用 |
| `npm run release:prepare -- x.y.z` | 升版、同步版本、changelog 的 Unreleased 转为该版本段、跑 `check` |

## 架构与红线

信息架构就三处：Today、Library（项目是库内筛选，没有独立项目页）、命令面板，外加设置（通用 / 提醒 / 数据 / 帮助与关于）。不要恢复 Projects 总览、独立 Review、Timeline、保存视图界面——保存视图只保留数据兼容。

依赖方向单向：`views/components → store → data/domain`，eslint 分层规则强制。

- `src/domain/` 纯逻辑：记录/搜索语法、日期、重复、提醒、任务库模型，共享类型在 `types.ts`。不碰 DOM、存储、全局状态；当前时间、已知名称、时区都显式传入。新规则放这里，配单元测试。
- `src/data/` 数据兼容面：IndexedDB repository、备份 2.4 编解码、normalize、保存视图。不依赖 React。
- `src/store/` Zustand 状态与动作。任务 store 由 `tasks.ts` 组装切片（core/lifecycle/transfer/state/types/session/io/selectors）；另有 `theme`、`ui`、`toast`、`project-colors` 小 store。不依赖 React、views/components、pwa。
- `src/shortcuts.ts` 快捷键单一注册表：绑定、帮助表、菜单提示都读它，改键只改这里。`Mod` 在 Apple 平台显示 ⌘，其余 Ctrl。
- `src/local-storage.ts` 唯一能直接碰 localStorage 的模块（eslint 强制；`public/theme-init.js` 首帧例外）。键清单见 data-format。
- `src/views/`、`src/components/` 只读 store 快照、调用动作；不直接碰 IndexedDB，不接收整个应用 state。
- `src/i18n/ui.ts` 中英字符串单一来源，`en` 以 `zh` 类型为准。组件不写死文案；新文案同批补 aria、placeholder、toast、备份文案。
- `src/styles/tokens.css` 全部设计 token；组件 CSS Modules 只引用 token，不写死颜色。
- `public/` manifest、图标、字体、安装截图、Service Worker 模板。便携 ZIP 只作 Release asset，绝不提交。

技术栈：Zustand、Motion、Radix Dialog/DropdownMenu、CSS Modules + tokens、原生 IndexedDB、Vitest 5 + Playwright、Vercel 静态托管，Geist 字体自托管。

PWA：manifest 提供 standalone 安装、图标、截图、`?capture=1` 快捷方式与 share target。`scripts/build-sw.mjs` 把 precache 清单与版本哈希写进 `dist/sw.js`；更新只在用户确认后激活，有未保存草稿时拒绝。提醒在应用运行时调度、条件写去重；应用完全关闭不保证投递。自托管用独立 HTTPS origin 并保留 `vercel.json` 安全头；换 origin 或端口就是新工作区，数据不互通。

设计基准：Apple 方向、暖纸底、墨色文字、玻璃材质、细颗粒。accent 五色（pine/amber/indigo/rose/slate，明暗双 scheme，旧值归一为 pine）；主题 system/light/dark 加 paper/night/contrast 变体，对比度由 `tokens.test` 钉住。图标是 day-arc 家族（Today/加入今日/Focus/回库四态）加同风格通用图标，带微动画，尊重 reduced-motion 与 forced-colors。焦点必须可见，弹窗关闭后焦点回触发元素；交互元素用真实按钮/输入框或 Radix primitive，不手写焦点陷阱。

Logo 单一事实源 `public/fav/task-tracer.svg`。改完跑 `npm run build:icons`，同步 `src/components/icons.tsx` 的 `LogoIcon`，生成文件与 SVG 一并提交。Social preview 只含 logo、名称、一句话，`build:social` 生成后在仓库 Settings 上传。

可见变更后，截图按生产构建 + 合成数据重新生成受影响的表面：`docs/assets/`（hero 走 `build:hero`，章节图走 `build-readme-screenshots.mjs`）、`public/screenshots/`（`build:screenshots`）；logo/名称/tagline 变了再跑 `build:social` 并上传。

### 数据红线

没有显式迁移方案并经维护者批准，下面这些一律不许动：

- `TaskTrackerDB` 名称/版本（v2）、store（`tasks`/`config`）、keyPath、config 键；
- `src/domain/types.ts` 里 Task 字段的语义（删、改名、改义都不行）；未知字段原样 round-trip；
- 备份格式 2.4、校验和、包含/排除范围（保存视图与偏好不进任务备份）；
- 写入契约：双 store 单事务、`expectedRevision` 把关、提交后 revision 恰好 +1、冲突或非法输入零写入、恢复点规则；
- 日期语义：本地截止日期时间 + 存储时区、DST、重复从上次保存的本地日期时间推进。

## 测试与 CI

- 单元测试覆盖 domain 与 data：编解码往返、normalize、repository 事务/revision/恢复点。
- E2E 用生产构建与语义定位器，固定 zh-CN / Asia/Tokyo，每例新上下文。
- 无障碍双门禁：`eslint-plugin-jsx-a11y` recommended 随 lint 跑（管未渲染分支；combobox activedescendant、roving tabindex、用户触发对话框的 autoFocus 等既定模式逐行 disable 并写理由）；axe 套件拦截 serious/critical，覆盖主要界面、中英、明暗、移动端。
- 覆盖率阈值与基线只记在 `vite.config.ts` 注释里，本文不复述数字。同一计量方式只升不降；计量方式变了（如 vitest 大版本换计数）就重定基线并在注释里注明。
- `src/data/fixtures/` 是合成的 5.3.0 夹具，必须零差异往返；不许改夹具迁就失败。只用一次性 profile 与合成数据，真实个人备份不进仓库。
- CI：`checks.yml` 在 push/PR 时跑版本一致性、类型、lint、单元+覆盖率、往返、构建、E2E、a11y。`release.yml` 以 `workflow_call` 复用同一套 checks 做发版门禁，外加标签/版本/main 祖先校验。
- Dependabot 每月分组提更新（minor/patch 分组、major 单独评估、open PR 上限 3/2、不自动合并）。暂缓的 major 以 ignore 记在 `.github/dependabot.yml` 并写明阻塞：eslint 10 被 eslint-plugin-jsx-a11y 的 peer 范围挡住，typescript 7 超出 typescript-eslint 的 peer 范围，motion 15 是破坏性大版本、自动 PR 过不了 CI，需专门迁移（动画遍布全应用）而非顺手升。阻塞解除/迁移完成就移除 ignore。

## 发版

推 main = 网站更新（Vercel 自动部署 https://todo.muquew.com/）。推标签 = 正式发版。没有第三条路。

1. `npm run release:prepare -- x.y.z`，补完 changelog 该版本说明，提交。
2. 维护者批准推送后打 `v<x.y.z>` 标签并推送。
3. release workflow 校验标签与 `package.json` 一致且在 main 上，复用 checks 全套门禁，构建便携 ZIP 与 SHA-256，以 changelog 对应段为 notes，先 draft 换好 notes 与附件再发布 Release。ZIP 不提交、不覆盖已发布附件。
4. 发布后确认 Vercel 部署成功，在线验新版本、既有本地数据、快速记录、备份导出。

版本以 `package.json` 为唯一来源。`version:sync` 同步 lockfile、诊断常量与本文版本头，并要求 changelog 已有当前版本段；CI 以 `--check` 拦漂移。

## 双语与文案

中英文各自成文，不逐字直译。英文不堆名词短语；中文不用翻译腔（「进行/予以/基于/通过…来实现」改口语动词）。按钮用动词，空状态说人话，错误先说发生了什么、再说怎么办。

同一概念全项目只用一个词：

| 概念 | 中文 | English |
| --- | --- | --- |
| 桌面 | 今天 | Today |
| 仓库 | 任务库 | Library |
| 加入今天 | 加入今天 / 移出今天 | Add to today / Remove from today |
| 计划日期 | 计划日期（日历上称「计划」） | Planned date (Planned on the calendar) |
| 截止 | 截止日期（日历上称「截止」） | Due date (Due on the calendar) |
| 逾期 | 已逾期（搜索别名含旧词「已过期」） | Overdue |
| 完成状态 | 未完成 / 已完成 | Open / Done |
| 记录 | 快速记录 | Quick add |
| 挑选 | 为今天挑选 | Choose for today |
| 专注 | 专注 / 开始专注 | Focus / Start focus |
| 回顾 | 回顾（不用「简报」） | Review (not "brief") |
| 今日概览 | 今日概览 | Today at a glance |
| 声音与振动 | 声音与振动（不用「响铃」作开关名） | Sound & vibration |
| 恢复点 | 恢复点 | Recovery point |
| 文件校验 | 文件校验（不用「完整性校验」） | File check |
| 无项目 | 无项目（搜索别名含旧词「未分组」） | No project |
| 设置 | 设置（不用「设置与数据」） | Settings |

页面必须干净：露出来的文字只帮用户用当前界面——核心内容、数值单位、空状态/缺失提示。逻辑、说明、限制收进说明页讲一次，不在每页念叨；区块确需解释，标题旁放小图标链到说明章节，不多加一句话。次要信息不牺牲排版：用最轻形式；会造成异常折行、布局撑变形、全宽横滚，就换更轻形式或收进折叠开关。

每条信息只有一个家：README 讲是什么/长什么样/怎么开始，功能教育在应用内帮助，数据承诺在 data-format，开发与工作方式在本文，social preview 与各描述字段各一句话。同一卖点不在多个表面复述。

文档命名：根目录只放 `README.md`、`README_zh_cn.md`、`LICENSE`；`docs/` 内小写 kebab-case，中文镜像加 `_zh_cn` 后缀；贡献与模板文件放 `.github/`。

## 工作方法

- 本地按完成的能力块提交（Conventional Commits），批量推送。未经维护者批准，不推送、不合并 `main`。
- 重要或难逆转的决定（界面、品牌、方案）先出至少三个真正不同的候选，写明可核查的验收标准，挑刺迭代后再定；主观门面（LOGO、README、social preview）须维护者选定。琐碎可逆改动直接做。
- 视觉改动必须预览实看：桌面全宽与手机宽度，中英分别检查。
- 不改写已发布 Git 历史。凭据、私有会话、个人数据不进源码、测试报告、站点。
- AI 协作同此：只写可核查事实，遵守分层、数据红线、测试门禁、干净页面与发布批准；重要设计先出候选，不先应用再汇报。

<a id="security"></a>

## 安全报告

数据边界见 [docs/data-format.md](../docs/data-format.md)。

关注范围：任务文本、导入备份、`?add=` 与 share target 的 XSS/HTML 注入；伪造备份导入时破坏既有数据；保存视图存量数据与 1.0/1.1 文件解析（界面入口已无，代码仍在）不得破坏数据或绕过校验；Service Worker/缓存投毒；点击劫持；随包依赖漏洞；本地数据外泄。现有防线：严格 CSP 与安全头、导入前预览与校验和、事务写入与乐观并发、破坏性操作前恢复点、导入/恢复/删除可撤销。

不在范围：已解锁设备或浏览器 profile 的攻击者、浏览器/操作系统漏洞、清站点数据导致的数据丢失。备份校验和只是完整性检查，不是签名；备份是明文 JSON，持有文件即可读。

通过 GitHub **Security → Report a vulnerability** 私下报告；不可用时开 issue 请求私密渠道，不披露细节。附版本、浏览器/操作系统、影响、最小合成复现。不公开个人备份、凭据、未脱敏诊断。

## 贡献许可

Task Tracer 以 [AGPL-3.0-or-later](../LICENSE) 开源。提交贡献即同意其按相同许可分发（inbound = outbound）。Task Tracer 名称与 logo 不在 AGPL 授权范围内：fork 可以改代码，不能用原名与 logo 冒充官方版本。fork 修改后自行部署的，须把设置页的源代码链接改到自己修改版的源码（AGPL 第 13 条）。第三方声明见 [docs/third-party-notices.md](../docs/third-party-notices.md)，并随便携 ZIP 分发。
