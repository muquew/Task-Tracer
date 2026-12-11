# 数据格式与兼容契约

Task Tracer 6.0.0 与 5.3.0 共用同一数据库与同一备份格式：重写只换界面与代码结构，不换数据。本文档是这条兼容面的完整说明；改动其中任何一项都会破坏用户升级路径，必须有显式迁移方案并经 Jason 批准（见 [CONTRIBUTING.md](../.github/CONTRIBUTING.md) 红线）。

## 存储：IndexedDB

- 数据库名 `TaskTrackerDB`，版本 2；打开时只做 create-if-missing，不升版本、不迁移。
- Object store：`tasks`（keyPath `id`，`dueDate` 索引）与 `config`（keyPath `key`）。
- `config` 键：`taskRevision`、`recoveryHistory`、`savedViews`、`language`、`notifications_enabled`、`lastBackupAt`、`lastTaskBackup`。
- 主题偏好在 localStorage `theme` 键（与 v5 同键）；其余偏好随语言等存于 `config`。
- 数据按 origin 隔离：不同域名、端口、浏览器配置是互不相通的独立工作区。清除站点数据会把任务、恢复点与偏好一并删除。

## Task 记录

字段集定义在 `src/data/types.ts`（29 个任务字段 + 2 个 6.0.0 可选字段），是兼容契约本身。要点：

- 项目是纯名称字符串（`project`，空串 = 未分配），没有项目实体；标签是字符串数组。
- 截止语义是本地墙钟：`dueLocalDate` / `dueLocalTime` / `dueTimeZone`（IANA 时区）为源，`dueAt` / `dueDate` 是其精确时刻镜像。DST 跳变（不存在／重复的墙钟时间）有确定性处理。
- 重复：`repeatType` / `repeatInterval`（1–365 天）/ `repeatWeekdays` / `repeatPaused` 及链字段；完成时从上次保存的本地日期时间推进，保持时区。每月重复的锚点日存可选字段 `repeatAnchorDay`（1–31，缺席 = 由截止日推导），短月份钳制后回到锚点日（1月31日 → 2月28日 → 3月31日）；手动改截止日或重复类型时重新锚定。
- 提醒：`reminderOffset`（截止前分钟数，-1 = 关）、`reminderRepeat`、`snoozedUntil`、`lastReminderAt`，及可选字段 `reminderRepeatCount`（已投递的重复次数，缺席 = 0）。重复提醒上限 10 次且不晚于截止后 24 小时；稍后（snooze）投递重置计数。
- 今日计划是 `focusDate`（设备本地日期）；完成／归档各有布尔 + 时间戳。
- **未知字段原样 round-trip**：存储记录中不认识的字段不得丢弃，导出时原样带出。两个 6.0.0 可选字段缺席时不写出，5.3.0 备份往返零差异；5.3.0 读 6.0.0 记录时忽略它们（导入白名单会丢弃，锚点/计数随之重置，不影响任务本身）。

## 任务备份文件（格式 2.4）

Settings → Data 导出的 JSON 信封（`src/data/backup.ts`，`BACKUP_FILE_VERSION = '2.4'`）：

```jsonc
{
  "version": "2.4",
  "type": "backup",              // 或 "emergency-backup" / "pre-import-backup"
  "exportId": "backup-20261211053700-px6p2jsh",
  "date": "2026-12-11T05:37:00.103Z",
  "app": "Task Tracer",
  "schema": {
    "version": "2.4",
    "storage": "indexeddb",      // 紧急备份为 "memory-fallback"
    "includes": ["tasks", "subtasks", "projects", "tags", "localDueDates",
                 "exactDueInstants", "reminders", "repeatRules",
                 "completionDates", "archiveState", "todayPlan"]
  },
  "versionNotes": ["…", "…"],    // 本地化文案，参与校验和
  "tasks": [ /* Task 记录数组 */ ],
  "checksum": "…"                // FNV-1a-32，见下
}
```

- **校验和**：FNV-1a-32 over 稳定序列化（键排序）的整个信封（忽略 `checksum` 字段本身），实现在 `src/data/checksum.ts`。它是完整性校验，不是签名——能发现损坏与误改，不能防伪造。
- **包含**：全部任务（含子任务、项目、标签、本地截止日期、提醒、重复规则、完成日期、归档状态、今日计划）。
- **不包含**：保存视图（独立文件，见下）、外观偏好、恢复历史、语言与主题。
- **文件名**：`task-tracer_<mode>_<timestamp>.json`。
- 6.0.0 导出的备份可被 5.3.0 导入，反之亦然；更旧的导出文件经兼容规则仍可导入（导入器读 `tasks` 数组，裸数组信封亦可）。

### 导入语义

导入先预览、零写入：数量、来源版本、重复 ID、文件内重名、校验和状态（valid / invalid / missing / unavailable）。校验和不通过不直接拒绝，但替换模式需显式确认风险。两种执行方式：

- **合并**：逐冲突选择 keep / skip / replace；
- **替换**：执行前先下载当前数据的快照备份（`pre-import-backup`）。

预览后若数据 revision 已变化（stale approval），必须重新预览确认。导入整体可撤销。

## 保存视图文件（格式 1.1）

独立 JSON（`SAVED_VIEWS_FILE_VERSION = '1.1'`，上限 1 MiB、最多 12 个视图）：信封字段恰为 `app` / `type` / `version` / `date` / `savedViews` / `checksum`，校验和必须验证通过，每个视图恰 7 个字段且类型合法，否则整文件拒绝（严格校验，与任务备份的宽容导入不同）。

## CSV 报表

Settings → Data 的 CSV 导出只是报表（供表格软件查看），**不可恢复任务**，不参与任何兼容承诺。

## 写入契约

- 每次任务写入在一个覆盖 `tasks` + `config` 两 store 的 readwrite 事务内完成；任务变更与其相关 config（恢复点、备份元数据、保存视图）同事务提交。
- 乐观并发：调用者以 `expectedRevision` 传入自己观察到的 `taskRevision`；不匹配抛 `TaskConflictError` 且零写入。提交成功 revision 恰好 +1。非法输入同样零写入。
- 读取快照时 tasks 与 revision 在同一 readonly 事务内取，保证配对。
- 跨标签页：靠 focus / visibility / 30 秒轮询检测 revision 或保存视图变化后重载；打开中的编辑器不实时更新（已知取舍）。

## 恢复点（checkpoints）

写入前可对旧任务集打检查点存入 `recoveryHistory`：历史为空、距上次 ≥5 分钟（`RECOVERY_INTERVAL_MS = 300000`）、或调用者强制（导入替换、恢复、清空等破坏性操作前）时生成；最多保留 10 个（`RECOVERY_LIMIT`）。恢复某个恢复点前先强制生成当前检查点，因此恢复本身可逆。恢复点与任务同库存储，清除站点数据时一并消失——它不是外部备份，外部备份只有导出的 JSON 文件。

## 备份新鲜度

`lastBackupAt` / `lastTaskBackup` 记录最近一次任务备份导出；当最新改动未被导出覆盖（7 天规则）时，界面给出「需要备份」提示。紧急备份是存储不可用时从内存快照导出的抢救文件，恢复存储后应尽快导入并重新正式导出。
