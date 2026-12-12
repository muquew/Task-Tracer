# 数据格式与兼容契约

Task Tracer 没有账号、服务器与同步。任务只存于当前浏览器、当前 origin 的 IndexedDB，应用离线可用，静态资源全部自托管、不发第三方请求；数据离开设备的唯一方式是用户自己导出的备份文件。

当前版本与 5.3.0 共用同一数据库与备份格式。改动本文任何一项须有显式迁移方案并经维护者批准，见 [CONTRIBUTING.md](../.github/CONTRIBUTING.md) 数据红线。

## IndexedDB 存储

- 数据库 `TaskTrackerDB` v2；打开时只 create-if-missing，不升版本、不迁移。按 origin 隔离，清除站点数据会删除任务、恢复点与偏好。
- Store：`tasks`（keyPath `id`，`dueDate` 索引）、`config`（keyPath `key`）。
- `config` 键：`taskRevision`、`recoveryHistory`、`savedViews`、`language`、`notifications_enabled`、`lastBackupAt`、`lastTaskBackup`。

## localStorage 键（设备本地偏好，不进备份）

| 键 | 值 |
| --- | --- |
| `theme` | `system`（缺席默认）/ `light` / `dark` / `paper` / `night` / `contrast`；`system` 按系统偏好解析为 light/dark，paper/contrast 属浅色、night 属深色。非法值按 `system` 处理。 |
| `accent` | `pine`（默认）/ `amber` / `indigo` / `rose` / `slate`；旧值（如 5.x 的 iris/ocean/berry）归一为 `pine`。 |
| `language` | `zh-CN` / `en`，是 IndexedDB `language` config 的镜像（防重载竞态）；以 config 为准。 |
| `reminderSound` / `reminderVibration` | 字符串 `'true'`/`'false'`；仅显式 `'true'` 为开，缺席为关。 |
| `projectColors` | JSON 对象：项目名 → 调色板下标 0–7；缺席项目用哈希色。非法条目丢弃。 |
| `returnedNote` | JSON `{date, count, seen}`：当日未完成任务回到任务库的提示。 |
| `onboarding-done` | `'1'` 表示首跑引导已看过/跳过。 |
| `task-tracer-editor-draft` | 编辑器未保存草稿 JSON；保存/放弃后删除。 |
| `task-tracer-install-prompt` | JSON `{until, kind}`：安装横幅冷却记录。 |
| `task-tracer-data-ping` | `revision:timestamp`，跨标签页变更通知（BroadcastChannel 的兜底）。 |

清除站点数据会一并删除以上全部键与 IndexedDB；换 origin/端口即新工作区，偏好不迁移。

## Task 记录

字段集见 `src/domain/types.ts`（29 字段 + 可选字段）。

- 项目是名称字符串（空串 = 无项目），无项目实体；标签是字符串数组。
- 截止以本地墙钟为准：`dueLocalDate` / `dueLocalTime` / `dueTimeZone` 为源，`dueAt` / `dueDate` 为精确时刻镜像；DST 不存在/重复墙钟有确定性处理。
- 重复字段含 `repeatType`、`repeatInterval`（1–365 天）、`repeatWeekdays`、`repeatPaused` 与链字段；完成时从上次保存的本地日期时间推进。月重复锚点 `repeatAnchorDay`（1–31，缺席时由截止日推导）使短月钳制后回到锚点日；改截止日或重复类型时重新锚定。
- 提醒字段含 `reminderOffset`（截止前分钟，-1 = 关；新任务仅在截止带明确时间时默认 15，仅日期（23:59 约定）默认关，避免 23:44 提醒）、`reminderRepeat`、`snoozedUntil`、`lastReminderAt`、`reminderRepeatCount`（缺席 = 0），以及单任务声音/振动开关 `reminderSound` / `reminderVibration`（仅存 `true`，缺席 = 关；全局开关在 localStorage，默认关、仅显式存为 `true` 才开）。重复提醒上限 10 次且不晚于截止后 24 小时；snooze 重置计数，并把计划 `focusDate` 推迟到 snooze 目标的本地日期。
- 今天的计划为设备本地日期 `focusDate`；完成/归档各有布尔与时间戳。过期计划在跨日时回到任务库（`focusDate` 清空），原计划日记入可选字段 `returnedFromFocusDate`（缺席 = 未被退回），使挑选面板能把「之前安排过」的任务排在最前；重新计划/取消计划时清除。
- 未知字段原样 round-trip。可选字段缺席时不写出；5.3.0 读取时忽略它们。

## 任务备份（格式 2.4）

Settings → Data 导出 JSON 信封（`src/data/backup.ts`）：`version`/`schema.version` 为 `2.4`，含 `type`（`backup` / `emergency-backup` / `pre-import-backup`）、`exportId`、`date`、`app`、`schema`、`versionNotes`、`tasks`、`checksum`。文件名为 `task-tracer_<mode>_<timestamp>.json`。

- 校验和为 FNV-1a-32，覆盖稳定序列化（键排序）后的整个信封（忽略 `checksum` 本身）。它只校验完整性（意外损坏与截断），不提供真实性或防篡改保证，不是签名。备份是明文 JSON。
- 包含全部任务及子任务、项目、标签、本地截止、提醒、重复、完成/归档状态与今天的计划；不含保存视图、外观偏好、恢复历史、语言与主题。
- 当前版本与 5.3.0 可互导；更旧文件经兼容规则仍可导入，裸 `tasks` 数组信封亦可。
- 导入先预览、零写入，展示数量、来源版本、重复 ID、文件内重名与校验和状态。校验和不通过不直接拒绝，替换模式须显式确认风险。合并时同名任务两者都保留；替换前先下载当前数据快照。预览后 revision 已变化必须重新预览。导入整体可撤销。

## 保存视图（格式 1.0 / 1.1，仅数据兼容，无界面）

保存视图已无界面入口（侧栏、任务库、设置与导入/导出均已移除），但数据字段保留 round-trip 兼容：`savedViews` config 键照常读写（载入、撤销、项目重命名、清除全部数据），旧数据不丢失。独立 JSON 文件格式的代码级解析/序列化保留（无任何用户界面入口，任务备份也不包含它）：上限 1 MiB、最多 12 个，信封恰含 `app` / `type` / `version` / `date` / `savedViews` / `checksum`，校验和必须通过（同为 FNV-1a 文件校验，非真实性保证），每视图恰 7 字段且类型合法，否则整文件拒绝。`1.0` 的 `projectFilter` 是字符串，`1.1` 是对象（`{kind: 'all'|'unassigned'|'project', name?}`）；解析接受两者并归一为对象形，序列化只写 `1.1`。旧 `viewMode` 值 `timeline` / `stats` 读取时归一化为 `list`。

## 写入、恢复点与备份新旧

- 每次任务写入在覆盖 `tasks` + `config` 的单 readwrite 事务内完成，相关 config 同事务提交。调用者传 `expectedRevision`；不匹配抛 `TaskConflictError` 且零写入，成功后 revision 恰好 +1，非法输入同样零写入。快照读取在同一 readonly 事务内配对 tasks 与 revision。
- 跨标签页靠 focus / visibility / 30 秒轮询检测 revision 变化后重载；打开中的编辑器不实时更新。
- 恢复点存 `recoveryHistory`：历史为空、距上次 ≥5 分钟或破坏性操作前强制生成；最多 10 个。恢复前先生成当前检查点，恢复可逆。与任务同库，不是外部备份。
- `lastBackupAt` / `lastTaskBackup` 记录最近导出；界面只按天数提示（上次备份 X 天前；从未备份或满 7 天时提醒）。紧急备份是存储不可用时从内存导出的紧急文件，恢复后应导入并重新正式导出。
