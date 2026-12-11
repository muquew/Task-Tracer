# 数据格式与兼容契约

Task Tracer 没有账号、服务器与同步。任务只存于当前浏览器、当前 origin 的 IndexedDB，应用离线可用，静态资源全部自托管、不发第三方请求；数据离开设备的唯一方式是用户自己导出的备份文件。

当前版本与 5.3.0 共用同一数据库与备份格式。改动本文任何一项须有显式迁移方案并经维护者批准，见 [CONTRIBUTING.md](../.github/CONTRIBUTING.md) 数据红线。

## IndexedDB 存储

- 数据库 `TaskTrackerDB` v2；打开时只 create-if-missing，不升版本、不迁移。按 origin 隔离，清除站点数据会删除任务、恢复点与偏好。
- Store：`tasks`（keyPath `id`，`dueDate` 索引）、`config`（keyPath `key`）。
- `config` 键：`taskRevision`、`recoveryHistory`、`savedViews`、`language`、`notifications_enabled`、`lastBackupAt`、`lastTaskBackup`。主题在 localStorage `theme` 键。

## Task 记录

字段集见 `src/domain/types.ts`（29 字段 + 可选字段）。

- 项目是名称字符串（空串 = 未分配），无项目实体；标签是字符串数组。
- 截止以本地墙钟为准：`dueLocalDate` / `dueLocalTime` / `dueTimeZone` 为源，`dueAt` / `dueDate` 为精确时刻镜像；DST 不存在/重复墙钟有确定性处理。
- 重复字段含 `repeatType`、`repeatInterval`（1–365 天）、`repeatWeekdays`、`repeatPaused` 与链字段；完成时从上次保存的本地日期时间推进。月重复锚点 `repeatAnchorDay`（1–31，缺席时由截止日推导）使短月钳制后回到锚点日；改截止日或重复类型时重新锚定。
- 提醒字段含 `reminderOffset`（截止前分钟，-1 = 关；带截止的新任务默认 15）、`reminderRepeat`、`snoozedUntil`、`lastReminderAt`、`reminderRepeatCount`（缺席 = 0），以及单任务声音/振动 opt-in `reminderSound` / `reminderVibration`（仅存 `true`，缺席 = 关；全局开关在 localStorage，默认关、仅显式存为 `true` 才开）。重复提醒上限 10 次且不晚于截止后 24 小时；snooze 重置计数，并把计划 `focusDate` 推迟到 snooze 目标的本地日期。
- 今日计划为设备本地日期 `focusDate`；完成/归档各有布尔与时间戳。
- 未知字段原样 round-trip。可选字段缺席时不写出；5.3.0 读取时忽略它们。

## 任务备份（格式 2.4）

Settings → Data 导出 JSON 信封（`src/data/backup.ts`）：`version`/`schema.version` 为 `2.4`，含 `type`（`backup` / `emergency-backup` / `pre-import-backup`）、`exportId`、`date`、`app`、`schema`、`versionNotes`、`tasks`、`checksum`。文件名为 `task-tracer_<mode>_<timestamp>.json`。

- 校验和为 FNV-1a-32，覆盖稳定序列化（键排序）后的整个信封（忽略 `checksum` 本身）。它只校验完整性（意外损坏与截断），不提供真实性或防篡改保证，不是签名。备份是明文 JSON。
- 包含全部任务及子任务、项目、标签、本地截止、提醒、重复、完成/归档状态与今日计划；不含保存视图、外观偏好、恢复历史、语言与主题。
- 当前版本与 5.3.0 可互导；更旧文件经兼容规则仍可导入，裸 `tasks` 数组信封亦可。
- 导入先预览、零写入，展示数量、来源版本、重复 ID、文件内重名与校验和状态。校验和不通过不直接拒绝，替换模式须显式确认风险。合并时同名任务两者都保留；替换前先下载当前数据快照。预览后 revision 已变化必须重新预览。导入整体可撤销。

## 保存视图（格式 1.1，仅数据兼容）

保存视图已无界面入口（侧栏、任务库、设置与导入/导出均已移除），但数据字段保留 round-trip 兼容：`savedViews` config 键照常读写（载入、撤销、项目重命名、清除全部数据），旧数据不丢失。独立 JSON 格式（上限 1 MiB、最多 12 个）仍可解析与再导出：信封恰含 `app` / `type` / `version` / `date` / `savedViews` / `checksum`，校验和必须通过（同为 FNV-1a 完整性校验，非真实性保证），每视图恰 7 字段且类型合法，否则整文件拒绝；旧 `viewMode` 值 `timeline` / `stats` 读取时归一化为 `list`。

## 写入、恢复点与备份新鲜度

- 每次任务写入在覆盖 `tasks` + `config` 的单 readwrite 事务内完成，相关 config 同事务提交。调用者传 `expectedRevision`；不匹配抛 `TaskConflictError` 且零写入，成功后 revision 恰好 +1，非法输入同样零写入。快照读取在同一 readonly 事务内配对 tasks 与 revision。
- 跨标签页靠 focus / visibility / 30 秒轮询检测 revision 变化后重载；打开中的编辑器不实时更新。
- 恢复点存 `recoveryHistory`：历史为空、距上次 ≥5 分钟或破坏性操作前强制生成；最多 10 个。恢复前先生成当前检查点，恢复可逆。与任务同库，不是外部备份。
- `lastBackupAt` / `lastTaskBackup` 记录最近导出；界面只按天数提示（上次备份 X 天前，从未备份或满 7 天时提醒），不再按 revision 判定。紧急备份是存储不可用时从内存导出的抢救文件，恢复后应导入并重新正式导出。
