# 项目修改规范

Task Tracer 6.0.0：React 19 + Vite + TypeScript 本地优先 PWA，无后端。以下规则适用于本仓库所有页面、面板、表单、弹窗、界面文案与文档。

## 文案纪律

- 不要在页面上写业务规则约束，不要写对于用户体验而言没有用的废话文案。文档同样适用：只写可核查的事实，不写填充式套话。
- 页面只呈现能帮助用户完成当前任务、理解当前数据或决定下一步操作的信息。
- 业务规则应通过控件限制、字段级校验、提交前确认和失败反馈体现，不得以常驻说明文字堆在页面、面板、表单或弹窗中。
- 重复标题、重复按钮含义、实现细节、接口约束和对当前操作没有帮助的解释一律删除。
- 修改界面后须实际走查操作流程（中英双语、键盘、窄屏），审查文案是否有助于当前任务；不得只以自动化测试通过代替界面审查。

## 目录与模块职责

按 `.github/CONTRIBUTING.md`「Architecture」的当前边界修改代码：

- `src/domain/` 纯逻辑（记录/搜索语法、日期、重复、提醒、任务库模型）：无 DOM、无存储、无应用全局状态；当前时间、已知名称、时区通过显式参数提供。
- `src/data/` 持久化层（IndexedDB repository、备份 2.4、normalize、saved views）：不认识 React，是数据兼容面。
- `src/store/` Zustand stores 与动作编排；只有 `store/tasks.ts` 同时握有 repository 与 UI 状态。
- `src/views/`、`src/components/` 只读 store 快照、调用 store 动作；不直接访问 IndexedDB，不接收整个应用 state。
- `src/i18n/` 中英字符串表；组件内不写死界面文案，新文案 zh + en 同批补齐（含 aria、placeholder、toast、备份文件内文案）。
- `src/styles/tokens.css` 是全部设计 token；组件 CSS Modules 只引用 token，不写死颜色。
- `public/` 为 manifest、图标、字体与安装截图；便携 ZIP 只作为 GitHub Release asset 发布，绝不提交进仓库。
- 信息架构：Today（计划＋执行＋简报栏）/ Library（列表＋日历）/ 项目页（侧栏进入）/ 命令面板 / 设置页。旧 Projects 总览、Review 独立页、Timeline 已移除，不要恢复。

## 数据兼容红线

6.0.0 与 5.3.0 共用同一数据库与备份格式。未经显式迁移方案并经 Jason 批准，不得：

- 改 `TaskTrackerDB` 名称/版本（v2）、store（`tasks`/`config`）、keyPath 或 config 键。
- 删除、重命名或改变 `src/data/types.ts` 中任何 Task 字段语义；未知字段必须原样 round-trip。
- 改备份格式 2.4、其校验和或包含/排除范围（保存视图与偏好不进任务备份，CSV 仅报表）。
- 弱化写入契约：双 store 单事务、`expectedRevision` 把关、提交后 revision 恰好 +1、冲突或非法输入零写入、恢复点规则（≤10 个、间隔 ≥5 分钟、破坏性操作前强制）。
- 改日期语义：本地截止日期时间 + 存储时区、DST 跳变处理、重复从上次保存的本地日期时间推进。

导入/恢复测试用一次性 profile 与合成数据；真实个人备份不得提交进仓库。

## 设计基准

视觉基准 v3：Apple 方向，暖纸底、墨色文字、单一松绿 accent、玻璃材质、细颗粒。token 在 `src/styles/tokens.css`，深色主题覆盖同一组变量。`docs/assets/` 截图为 Today / Library / 命令面板 / 编辑器 / 移动端（浅色＋深色）的对照基准；偏离基准的界面改动需 Jason 确认，可见变更后重新生成对应截图。尊重 `prefers-reduced-motion` 与 forced-colors；焦点必须可见，弹窗关闭后焦点回触发元素。

## 工作与交付

- 本地提交每个完成的能力块（Conventional Commits）；推送批量进行。
- **未经 Jason 批准，绝不推送或合并 `main`。** Vercel 自动部署 `main` 到 https://todo.muquew.com/，合并即发布。批准合并后确认部署成功并在线验证：新版本加载、本地数据完好、快速记录与备份导出可用。
- 不改写 Git 发布历史，不覆盖已发布的 Release asset；私有会话与凭据不得进入源码、测试报告或站点。
- 版本号、`package.json` 与 `docs/CHANGELOG.md` 条目保持一致。

## 测试命令

```bash
npm ci
npm run dev          # Vite 开发服务器
npm run build        # tsc -b && vite build
npm run preview      # 预览生产构建
npm test             # Vitest 单元测试
npm run typecheck
npm run lint
```

交付前 typecheck / lint / test / build 全绿，并完成界面走查。`npm run test:e2e` 运行 Playwright 行为套件；`npm run test:a11y` 运行 axe 无障碍审计（serious/critical 为门，CI 同步）；`npm run check` 为 typecheck+lint+单元测试+5.3.0 round-trip 证明（`npm run test:roundtrip`）。
