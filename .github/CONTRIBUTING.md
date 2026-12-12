# Contributing

Task Tracer 6.3.0：React 19 + Vite + TypeScript PWA。需要 Node.js ^20.19.0 或 >=22.12.0（Vite 7 的 engines；CI 用 22）。

数据契约见 [docs/data-format.md](../docs/data-format.md)，版本记录见 [docs/changelog.md](../docs/changelog.md)。

文档命名统一：根目录只放 `README.md`、`README_zh_cn.md` 与 `LICENSE`；`docs/` 内使用小写 kebab-case（`data-format.md`），中文镜像加 `_zh_cn` 后缀；贡献与模板文件放在 `.github/`。

## 开发环境 / 命令

```bash
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | Vite 开发服务器 |
| `npm run build` | 类型检查 + Vite 构建 + Service Worker 生成到 `dist/` |
| `npm run preview` | 本地预览生产构建 |
| `npm run check` | 类型（src/e2e/scripts）、lint（含 scripts/ 与 type-checked 规则）、单元测试、5.3.0 备份往返证明、脚本探针（`test:scripts`） |
| `npm run test:coverage` | 单元测试 + 覆盖率门禁（阈值在 vite.config.ts，略低于实测） |
| `npm run test:e2e` | Playwright 行为套件：Chromium / Firefox / WebKit / mobile |
| `npm run test:a11y` | axe 无障碍审计，serious/critical 为门禁 |
| `npm run build:icons` | 由单一 SVG 源生成 favicon 与 PWA 图标 |
| `npm run build:social` | 生成 GitHub social preview（logo + 名称 + 一句话） |
| `npm run build:hero` | 生成 README hero（明/暗对角分割）；先 `npm run build` 并起 preview（`npx vite preview --port 4179`），或传 baseUrl |
| `npm run build:screenshots` | 重新生成 PWA 安装截图 `public/screenshots/`（5 张，中英 + 移动端；`task-list-en.jpg` 同时是 OG/Twitter 图）；先 `npm run build`，脚本自起 preview |
| `npm run frame:screenshots` | 给 README 截图烘焙圆角/描边与浮动留白（docs/assets/；默认不含 hero，hero 由 `build:hero` 自带画框） |
| `npm run build:release` | 生产构建 + 便携 ZIP 与 SHA-256 到 `release/` |
| `npm run version:sync` | 以 `package.json` 为准同步全部版本引用并校验 |
| `npm run release:prepare -- x.y.z` | 升版、同步版本、把 changelog 的 Unreleased 段转成该版本段（条目原样保留，上方留新的空 Unreleased）并跑 `check` |

首次跑 E2E 前执行 `npx playwright install chromium firefox webkit`。交付前至少 `npm run check` 与 `npm run build` 全绿；界面变更还要走查中英双语、键盘与窄屏。

## 架构与分层

静态 PWA；数据存于 IndexedDB，与 5.3.0 共用同一数据库和备份格式（承诺与契约见 data-format）。技术栈：React 19、TypeScript、Vite、Zustand、Motion、Radix Dialog/DropdownMenu、CSS Modules + design tokens、原生 IndexedDB、Vitest + Playwright、Vercel 静态托管。Geist 字体自托管。

依赖方向：`views/components → store → data/domain`。

- `src/domain/`：纯逻辑（记录/搜索语法、日期、重复、提醒、任务库模型）与共享记录类型 `types.ts`（Task/SavedView 等；data 与 domain 共用同一定义，依赖单向 data → domain，domain 不导入 data）。无 DOM、存储和全局状态；当前时间、已知名称与时区显式传入。新规则放这里并配单元测试。
- `src/data/`：IndexedDB repository、备份 2.4 编解码、normalize、保存视图。不依赖 React，是数据兼容面。
- `src/store/`：Zustand 状态与动作编排。任务 store 由 `store/tasks.ts` 组装切片：`task-core`（变更）、`task-lifecycle`（载入/偏好/撤销/清理）、`task-transfer`（备份/导入/恢复点/诊断），`task-state`/`task-types` 定形状，`task-session`/`task-io` 管会话与 repository 连接，`selectors` 为纯派生。另有独立小 store：`theme`（主题变体）、`ui`（路由/浮层/帮助锚点）、`toast`、`project-colors`。不依赖 React、views/components 与 pwa（eslint 分层规则强制，pwa 同理不依赖 views/components 与 data 值导入）。
- `src/shortcuts.ts`：快捷键单一注册表——绑定（App/TaskRow）、帮助表、菜单与 tooltip 提示都读它，改键只改这里；`Mod` 在 Apple 平台显示 ⌘、其余显示 Ctrl。
- `src/local-storage.ts`：唯一可直接访问 localStorage 的模块（eslint `no-restricted-globals` 强制，测试除外，`public/theme-init.js` 为首帧例外）；主题/accent、偏好、编辑器草稿、跨标签 ping 都走 `readLocal/writeLocal/removeLocal`。键清单见 data-format。
- `src/views/`、`src/components/`：只读 store 快照并调用动作；不直接访问 IndexedDB，不接收整个应用 state。
- `src/i18n/ui.ts`：中英字符串单一来源，`en` 以 `zh` 类型为准；组件不写死界面文案，新文案同批补齐 aria、placeholder、toast 与备份文案。
- `src/styles/tokens.css`：全部设计 token；组件 CSS Modules 只引用 token，不写死颜色。
- `public/`：manifest、图标、字体、安装截图与 Service Worker 模板。便携 ZIP 只作 GitHub Release asset，绝不提交。

信息架构固定为 Today / Library（项目是库内筛选，无独立项目页）/ 命令面板 / 设置（通用 / 提醒 / 数据 / 帮助与关于四页）。不要恢复 Projects 总览、独立 Review、Timeline 或保存视图界面（数据兼容保留，见 data-format）。

PWA：`public/manifest.json` 提供 standalone 安装、图标、截图、`?capture=1` 快捷方式与 share target。`scripts/build-sw.mjs` 把 precache 清单与版本哈希写入 `dist/sw.js`；更新只在用户确认后激活，有未保存草稿时拒绝。提醒引擎在应用运行时调度并以条件写去重；应用完全关闭时不保证投递。自托管使用独立 HTTPS origin，保留 `vercel.json` 安全头；换 origin 或端口即是新工作区。

设计基准：Apple 方向、暖纸底、墨色文字、玻璃材质、细颗粒；accent 五色（pine/amber/indigo/rose/slate，明暗双 scheme，旧值归一为 pine），主题 system/light/dark 加 paper（暖纸）/night（夜蓝）/contrast（高对比）变体，对比度由 `tokens.test` 钉住。图标为 day-arc 家族（Today/加入今日/Focus/回库四态）加同风格通用图标，带微动画并尊重 reduced-motion。截图是视觉对照；可见变更后按生产构建、合成数据重新生成受影响的全部表面：`docs/assets/`（hero 走 `build:hero`，其余走 `frame:screenshots`）、`public/screenshots/` 安装截图（`build:screenshots`，含 OG 图 `task-list-en.jpg`），logo/名称/tagline 变更时再跑 `build:social` 并在仓库 Settings 上传 social preview。尊重 `prefers-reduced-motion` 与 forced-colors；焦点必须可见，弹窗关闭后焦点回触发元素；交互元素使用真实按钮/输入框或 Radix primitive，不手写焦点陷阱。

Logo 单一事实源是 `public/fav/task-tracer.svg`。修改后运行 `npm run build:icons`，同步 `src/components/icons.tsx` 的 `LogoIcon`，生成文件与 SVG 一并提交。Social preview 只含 logo、名称与一句话，由 `npm run build:social` 生成，不随图标脚本覆盖。

## 测试门禁

- 单元测试覆盖 domain 与 data：编解码往返、normalize、repository 事务/revision/恢复点。
- E2E 使用生产构建与语义定位器，固定 zh-CN / Asia/Tokyo，每例新上下文。
- a11y 双门禁：`eslint-plugin-jsx-a11y` recommended 静态检查随 lint 跑（覆盖 axe 看不到的未渲染分支；combobox activedescendant、roving tabindex、用户触发对话框的 autoFocus 等既定模式逐行 disable 并注明理由）；axe 套件拦截 serious/critical 实测问题，覆盖主要界面、中英、明暗与移动端。
- 覆盖率门禁：`npm run test:coverage`；阈值与实测基线只记在 `vite.config.ts` 的 coverage 配置注释里（本文不复述数字，避免漂移），同一计量方式下只升不降；计量方式变化（如 vitest 大版本更换覆盖率计数）时重定基线并在注释里注明。
- CI（`checks.yml`）在 push/PR 时运行版本一致性、类型、lint、单元+覆盖率门禁、往返、构建、E2E 与 a11y；`release.yml` 以 `workflow_call` 复用同一套 checks 作为发版门禁（外加标签/版本/main 祖先校验）。Dependabot 每月分组提 npm 与 GitHub Actions 更新 PR（minor/patch 分组、major 单独评估、open PR 上限 3/2，不自动合并）；暂缓的 major（eslint 10 被 eslint-plugin-jsx-a11y 的 peer 范围挡住、typescript 7 超出 typescript-eslint 的 peer 范围）以 ignore 记录在 `.github/dependabot.yml`，阻塞解除后移除。
- `src/data/fixtures/` 是合成的 5.3.0 夹具，必须零差异往返；不得改夹具来迁就失败。只用一次性 profile 与合成数据，真实个人备份不得进仓库。

## 工作方式

- 本地按完成的能力块提交（Conventional Commits），批量推送；未经维护者批准，绝不推送或合并 `main`。Vercel 自动部署 `main` 到 https://todo.muquew.com/，推 main 即网站更新。
- 正式发版先运行 `npm run release:prepare -- x.y.z`，补完 `docs/changelog.md` 该版本说明并提交；维护者批准推送后打 `v<x.y.z>` 标签。推标签即发版：release workflow 校验标签与 `package.json` 一致且在 main 上、复用 checks.yml 全套门禁（含覆盖率/E2E/a11y）、构建便携 ZIP 与 SHA-256，以 changelog 对应段为 notes，先以 draft 换好 notes 与附件再发布 GitHub Release。ZIP 只作 Release asset，不提交、不覆盖已发布附件。
- 版本以 `package.json` 为唯一来源。`npm run version:sync` 同步 `package-lock.json`、诊断常量与本文版本头，并要求 changelog 已有当前版本段；CI 以 `--check` 拦截漂移。
- 发布后确认 Vercel 部署成功，在线验证新版本、既有本地数据、快速记录与备份导出。
- 设计决策先出候选再定案：重要或难逆转的界面、品牌与方案选择，至少给出三个真正不同的候选，写明可核查的验收标准，挑刺迭代后再应用；主观门面（LOGO、README、social preview）须经维护者选定。琐碎可逆改动直接做。
- 编辑分配：每条信息只有一个家——README 只讲是什么/长什么样/怎么开始，功能教育在应用内帮助，数据承诺在 data-format，开发与工作方式在本文，social preview 与各描述字段各一句话。同一卖点不在多个表面复述。
- 双语原生写作：中英文各自成文，不逐字直译；同一概念全项目只用一个词，按下表。英文不堆名词短语，中文不用翻译腔（「进行/予以/基于/通过…来实现」一律改口语动词）；按钮用动词，空状态说人话，错误信息先说发生了什么、再说怎么办。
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
- 页面必须干净：直接露出的文字只帮用户使用当前界面——核心内容、数值单位、空状态/缺失提示。底层逻辑、使用说明与限制条件收进说明页或文档讲一次，不在每页念叨；区块确需解释时，标题旁放小图标链到说明章节，不多加一句话。
- 小字/次要信息不牺牲主界面排版：用最轻形式呈现；辅助内容导致异常折行、布局撑变形或全宽横滚，就换更轻形式或收进开关（折叠）之后。
- 视觉改动必须预览实看：桌面全宽与手机宽度都要看，中英分别检查，不以自动化测试通过代替。
- 不改写已发布 Git 历史；凭据、私有会话与个人数据不得进入源码、测试报告或站点。

### 数据红线

未经显式迁移方案并经维护者批准，不得：

- 改 `TaskTrackerDB` 名称/版本（v2）、store（`tasks`/`config`）、keyPath 或 config 键；
- 删除、重命名或改变 `src/domain/types.ts` 中 Task 字段语义；未知字段必须原样 round-trip；
- 改备份格式 2.4、校验和或包含/排除范围（保存视图与偏好不进任务备份；保存视图仅保留数据兼容，无界面入口）；
- 弱化写入契约：双 store 单事务、`expectedRevision` 把关、提交后 revision 恰好 +1、冲突或非法输入零写入、恢复点规则；
- 改日期语义：本地截止日期时间 + 存储时区、DST 处理、重复从上次保存的本地日期时间推进。

## AI 协作红线

- 只写可核查事实，不写填充套话。页面只呈现帮助用户完成当前任务、理解当前数据或决定下一步的信息。
- 业务规则通过控件限制、字段校验、提交前确认与失败反馈体现，不以常驻说明文字堆在页面、面板、表单或弹窗中。
- 删除重复标题、重复按钮含义、实现细节与对当前操作无帮助的解释。
- 修改界面后实际走查中英双语、键盘与窄屏；不得只以自动化测试通过代替界面审查。
- 遵守上文分层、数据红线、测试门禁与发布批准规则；重要设计先出候选，不先应用再汇报。

<a id="security"></a>

## 安全报告

数据边界见 [docs/data-format.md](../docs/data-format.md)。

关注范围：任务文本、导入备份、`?add=` 与 share target 带来的 XSS/HTML 注入；伪造备份在导入时破坏既有数据；保存视图虽已无界面入口，其存量数据与 1.0/1.1 文件解析代码仍在，伪造的保存视图数据/文件不得破坏既有数据或绕过校验；Service Worker/缓存投毒；点击劫持；随包依赖漏洞；任何本地数据外泄。现有防线包括严格 CSP 与安全头、导入前预览与校验和、事务写入与乐观并发、破坏性操作前恢复点、导入/恢复/删除可撤销。

不在范围：已解锁设备或浏览器 profile 的攻击者、浏览器/操作系统漏洞、清除站点数据导致的数据丢失。备份校验和只是完整性检查，不是签名；备份是明文 JSON，持有文件即可读取。

请通过 GitHub **Security → Report a vulnerability** 私下报告；不可用时开 issue 请求私密渠道且不披露细节。附版本、浏览器/操作系统、影响与最小合成复现。不要公开个人备份、凭据或未脱敏诊断。

## 贡献许可

Task Tracer 为个人非商业软件，见 [LICENSE](../LICENSE)；商业使用须事先取得 muquew 书面许可。提交贡献即同意其可按项目相同许可分发。第三方声明见 [docs/third-party-notices.md](../docs/third-party-notices.md)，并随便携 ZIP 分发。
